// KAI-236: a task's orchestrator, shown and moved by the user. The agent that holds the role wears an
// icon in its queue row and its Supervise pane. Drag the icon onto another agent of the task to hand the
// role over, click it to see who has been told and to hand over or remove it, or use the agent menus.
// kairosd moves the role in one agent.update (`role`, `role_from`), types the built-in orchestrator
// prompt into the agent that got it, and tells the task's other open agents, each when it next waits for
// input (`role_notice` until then). Not the QChat Orchestrator, whose color and chip mean "looking here".
// The drag uses pointer events, as Supervise's panes do: Tauri takes HTML5 drops over the webview.
import { NetworkIcon } from "lucide-react";
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type PointerEvent as ReactPointerEvent } from "react";
import { createPortal } from "react-dom";
import type { KairosBridge } from "./bridge.js";
import type { ListModel } from "./load.js";
import type { QueueAgent, QueueTask } from "./api/tasks.js";
import { hostTagOf } from "./peer-host.js";
import { agentDisplayTitle, agentGlyphKey } from "./queue/agent-labels.js";
import { ProviderGlyph } from "./queue/glyphs.js";
import { Button, Popover, PopoverAnchor, PopoverContent, type MenuItem } from "./ui/index.js";
import { runAgentUpdate } from "./queue/task-commands.js";
import { isArchivedAgent, isLive } from "./supervise/model.js";

/** Give `to` the role, taking it from `from` when one hands it over; `to` null only takes it away. */
export type RoleMove = { to: QueueAgent | null; from: QueueAgent | null };

export const isOrchestrator = (agent: QueueAgent): boolean => agent.role === "orchestrator";

/** agent.update is local only (`remote_access: null`), so a paired phone and the demo show the role but never move it. */
export function mayAppoint(bridge: KairosBridge): boolean {
  const b = bridge as { demo?: unknown; control?: { onState?: unknown } };
  return b.demo !== true && typeof b.control?.onState !== "function";
}

/** kairosd gives no role to a shell (typed text would run as a command), and none of another Mac's agents while it is offline. */
export function takesRole(agent: QueueAgent): boolean {
  const host = hostTagOf(agent);
  return agent.provider !== "generic" && (agent.resolution ?? null) === null && (host === null || host.online);
}

const taskOf = (model: ListModel, taskId: string): QueueTask | null =>
  ([...model.current.tasks, ...(model.current.closedTasks ?? [])] as QueueTask[]).find((task) => task.task_id === taskId) ?? null;

const nameIn = (agent: QueueAgent, task: QueueTask | null): string =>
  agentDisplayTitle(agent, task === null ? undefined : { title: task.title, summary: task.summary ?? null, agentCount: task.agents?.length ?? 0 });

/** The other agents of this agent's task, on its Mac, that can hold the role. */
export function rolePeers(task: QueueTask | null, agent: QueueAgent): QueueAgent[] {
  const host = hostTagOf(agent)?.host_id ?? null;
  return ((task?.agents ?? []) as QueueAgent[]).filter((a) => a.agent_id !== agent.agent_id && takesRole(a) && (hostTagOf(a)?.host_id ?? null) === host);
}

const clip = (text: string): string => (text.length > 40 ? `${text.slice(0, 39).trimEnd()}…` : text);

/** The role's entries in an agent's menus. Several agents may hold it, so each holder is a separate hand-over. */
export function roleChoices(task: QueueTask | null, agent: QueueAgent): { label: string; move: RoleMove }[] {
  if (!takesRole(agent)) return [];
  if (isOrchestrator(agent)) return [{ label: "Remove lead agent role", move: { to: null, from: agent } }];
  const holders = rolePeers(task, agent).filter(isOrchestrator);
  if (holders.length === 0) return [{ label: "Make lead agent", move: { to: agent, from: null } }];
  return holders.map((from) => ({ label: `Make lead agent instead of ${clip(nameIn(from, task))}`, move: { to: agent, from } }));
}

export function roleMenuItems(bridge: KairosBridge, model: ListModel | undefined, agent: QueueAgent): MenuItem[] {
  if (model === undefined || !mayAppoint(bridge)) return [];
  return roleChoices(taskOf(model, agent.task_id), agent).map(({ label, move }) => ({ label, onSelect: () => void moveRole(bridge, model, move) }));
}

// One drag and one result at a time for the window; the rows, the panes, and the layer below read them.
export type RoleDrag = { from: QueueAgent; task: QueueTask | null; targets: ReadonlySet<string>; over: string | null; x: number; y: number };
type RoleState = { drag: RoleDrag | null; note: { text: string; failed: boolean } | null };
let state: RoleState = { drag: null, note: null };
const listeners = new Set<() => void>();
const put = (next: Partial<RoleState>) => { state = { ...state, ...next }; for (const listener of listeners) listener(); };
const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };
export const roleState = (): RoleState => state;

/** The class an agent's row or pane wears while the icon is dragged: it can take the role, or it is under the pointer. */
export function roleDropClass(drag: RoleDrag | null, agentId: string): string {
  if (drag === null || !drag.targets.has(agentId)) return "";
  return drag.over === agentId ? " role-target role-over" : " role-target";
}
export function useRoleDropClass(agentId: string): string {
  const read = () => roleDropClass(state.drag, agentId);
  return useSyncExternalStore(subscribe, read, read);
}

/** What a drop here would do, in the words beside the pointer. */
export function roleDragText(drag: RoleDrag): string {
  if (drag.targets.size === 0) return "No other agent of this task can take the role";
  if (drag.over === null) return "Drop on another agent of this task";
  const to = (drag.task?.agents ?? []).find((a) => a.agent_id === drag.over) as QueueAgent | undefined;
  return to !== undefined && drag.targets.has(to.agent_id) ? `Make ${clip(nameIn(to, drag.task))} the lead agent`
    : to === undefined ? "The role stays within its task" : to.agent_id === drag.from.agent_id ? "Drop on another agent of this task" : "This agent cannot take the role";
}

/** Sends one role change and reports it: what happened, or why it did not. */
export async function moveRole(bridge: KairosBridge, model: ListModel, move: RoleMove): Promise<boolean> {
  const agent = move.to ?? move.from;
  if (agent === null) return false;
  const task = taskOf(model, agent.task_id);
  // The revision the list holds now, not the one a menu or a drag started with: the change names the whole role.
  const latest = ((task?.agents ?? []) as QueueAgent[]).find((a) => a.agent_id === agent.agent_id) ?? agent;
  const outcome = await runAgentUpdate(bridge, model, latest, move.to === null ? { role: "engineering" } : { role: "orchestrator", ...(move.from === null ? {} : { role_from: move.from.agent_id }) }, latest.revision ?? 0, undefined, "Appointing…");
  if (!outcome.ok) {
    put({ note: { failed: true, text: `The lead agent did not change. ${outcome.message}` } });
    return false;
  }
  // The event stream brings this too; a degraded one would leave the old holder's icon up.
  if (move.to !== null && move.from !== null) model.refreshAgent(move.from.agent_id);
  const who = nameIn(latest, task);
  put({ note: { failed: false, text: move.to === null ? `${who} is no longer the lead agent. Kairos tells the task's agents as each next waits for input.` : `${who} is now the lead agent. Kairos tells it and the task's other agents as each next waits for input.` } });
  return true;
}

/** Pixels the pointer moves before a press on the icon becomes a drag, as Supervise's panes. */
const DRAG_PX = 6;
const agentAt = (x: number, y: number): string | null => {
  const at = document.elementFromPoint(x, y)?.closest("[data-agent-id], [data-agent]") ?? null;
  return at === null ? null : at.getAttribute("data-agent-id") ?? at.getAttribute("data-agent");
};

type PressEvent = Pick<ReactPointerEvent<HTMLElement>, "button" | "pointerId" | "clientX" | "clientY" | "currentTarget" | "stopPropagation">;

/**
 * The icon's drag. `drop` gets the agent it was dropped on, only when that agent can take the role.
 * `dragged` says whether the press that just ended was a drag, so its click opens nothing.
 */
export function createRoleDrag(read: () => { agent: QueueAgent; task: QueueTask | null }, drop: (to: QueueAgent) => void, hit: (x: number, y: number) => string | null = agentAt) {
  let press: { id: number; x: number; y: number; active: boolean } | null = null;
  let dragged = false;
  const end = (): RoleDrag | null => {
    const drag = press?.active === true ? state.drag : null;
    if (press?.active === true) { window.removeEventListener("keydown", escape, true); put({ drag: null }); }
    press = null;
    return drag;
  };
  const escape = (event: KeyboardEvent) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    end();
  };
  const release = () => {
    const drag = end();
    if (drag === null || drag.over === null || !drag.targets.has(drag.over)) return;
    const to = ((read().task?.agents ?? drag.task?.agents ?? []) as QueueAgent[]).find((a) => a.agent_id === drag.over);
    if (to !== undefined) drop(to);
  };
  return {
    end,
    dragged: () => dragged,
    handlers: {
      onPointerDown(event: PressEvent) {
        event.stopPropagation();
        if (event.button !== 0) return;
        dragged = false;
        press = { id: event.pointerId, x: event.clientX, y: event.clientY, active: false };
        try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* capture is a convenience */ }
      },
      onPointerMove(event: PressEvent) {
        if (press === null || press.id !== event.pointerId) return;
        if (!press.active) {
          if (Math.hypot(event.clientX - press.x, event.clientY - press.y) < DRAG_PX) return;
          press.active = true;
          dragged = true;
          const { agent, task } = read();
          window.addEventListener("keydown", escape, true);
          put({ note: null, drag: { from: agent, task, targets: new Set(rolePeers(task, agent).map((a) => a.agent_id)), over: null, x: event.clientX, y: event.clientY } });
        }
        if (state.drag !== null) put({ drag: { ...state.drag, x: event.clientX, y: event.clientY, over: hit(event.clientX, event.clientY) } });
      },
      onPointerUp(event: PressEvent) { if (press?.id === event.pointerId) release(); },
      // With another button held, letting go of the left one sends no pointerup, only this.
      onMouseUp(event: { button: number }) { if (event.button === 0) release(); },
      onPointerCancel() { end(); },
      onLostPointerCapture() { end(); },
    },
  };
}

/** How the holder got the role: the user, or the launch rule that applied. */
export function roleOrigin(agent: QueueAgent): string {
  switch (agent.role_source) {
    case "appointed": return "You gave it the role.";
    case "explicit": return "It was launched as the lead agent.";
    case "placement": return "Kairos picked the role from its launch prompt.";
    case "prompt": return "Its launch prompt asked for other agents.";
    default: return "";
  }
}

/**
 * Whether an agent knows who orchestrates. Only an appointment is announced, so an orchestrator that got
 * the role at its launch makes no claim about the agents already running beside it.
 */
export function toldText(agent: QueueAgent, announced: boolean): string {
  if ((agent.role_notice ?? null) === null) return announced ? "Told" : "";
  return isLive(agent) ? "Not told yet" : "Not told yet: not running";
}

/** The card a click on the icon opens: who orchestrates, who has been told, and hand-over. Rendered in a popover; exported so tests render it. */
export function RoleCard(props: { bridge: KairosBridge; model: ListModel; agent: QueueAgent; onClose: () => void }) {
  const { agent } = props;
  const task = taskOf(props.model, agent.task_id);
  const name = nameIn(agent, task);
  const peers = rolePeers(task, agent).filter((a) => !isArchivedAgent(a));
  const announced = agent.role_source === "appointed";
  const send = (move: RoleMove) => { props.onClose(); void moveRole(props.bridge, props.model, move); };
  return (
    <>
      <div className="role-card-head"><NetworkIcon /> <strong>{name}</strong></div>
      <p>Leads {task?.key != null ? `${task.key}: ` : "this task: "}it assigns work to the task's other agents and checks it. {roleOrigin(agent)}</p>
      {(agent.role_notice ?? null) !== null ? <p className="role-card-own">Kairos gives it the lead agent prompt when it {isLive(agent) ? "next waits for input" : "runs again"}.</p> : null}
      <div className="role-card-section"><h4>Other agents</h4>
        {!announced && peers.some((peer) => !isOrchestrator(peer)) ? <Button size="sm" variant="ghost" tooltip="Kairos tells each of them which agent leads this task" onClick={() => send({ to: agent, from: null })}>Tell them</Button> : null}
      </div>
      {peers.length === 0 ? <p>None can take the role yet. Launch another agent on this task first.</p> : (
        <ul>
          {peers.map((peer) => {
            const told = isOrchestrator(peer) ? "Also a lead agent" : toldText(peer, announced);
            return (
              <li key={peer.agent_id}>
                <ProviderGlyph provider={agentGlyphKey(peer)} />
                <span className="role-card-agent"><span>{nameIn(peer, task)}</span>{told !== "" ? <small title={(peer.role_notice ?? null) === null ? undefined : `Kairos tells it when it ${isLive(peer) ? "next waits for input" : "runs again"}`}>{told}</small> : null}</span>
                <Button size="sm" aria-label={`Hand the lead agent role to ${nameIn(peer, task)}`} onClick={() => send({ to: peer, from: agent })}>Hand over</Button>
              </li>
            );
          })}
        </ul>
      )}
      <div className="role-card-foot">
        <span>{peers.length === 0 ? "" : "Or drag the icon onto an agent."}</span>
        <Button size="sm" variant="ghost" onClick={() => send({ to: null, from: agent })}>Remove role</Button>
      </div>
    </>
  );
}

/** One icon's drag for as long as it is shown; hold() keeps it on the agent and list last rendered. */
function badgeDrag(bridge: KairosBridge, agent: QueueAgent, model: ListModel | undefined) {
  let now = { agent, model };
  const drag = createRoleDrag(
    () => ({ agent: now.agent, task: now.model === undefined ? null : taskOf(now.model, now.agent.task_id) }),
    (to) => { if (now.model !== undefined) void moveRole(bridge, now.model, { to, from: now.agent }); },
  );
  return { ...drag, hold(next: QueueAgent, list: ListModel | undefined) { now = { agent: next, model: list }; } };
}

/** The orchestrator's icon, or nothing for any other agent. `label` adds the words, where there is room. */
export function RoleBadge(props: { bridge: KairosBridge; model: ListModel | undefined; agent: QueueAgent; label?: boolean }) {
  const { agent, bridge, model } = props;
  const [drag] = useState(() => badgeDrag(bridge, agent, model));
  useLayoutEffect(() => { drag.hold(agent, model); });
  useEffect(() => () => { drag.end(); }, [drag]);
  const [open, setOpen] = useState(false);
  const icon = useRef<HTMLButtonElement | null>(null);
  if (!isOrchestrator(agent)) return null;
  const words = props.label === true ? <span className="role-badge-label">Lead agent</span> : null;
  if (model === undefined || !mayAppoint(bridge) || !takesRole(agent)) return <span className="role-badge" title="This agent leads its task"><NetworkIcon role="img" aria-label="Lead agent" />{words}</span>;
  return (
    // The card is a portal, but React still bubbles its events here: none of them may open the agent.
    <span className="role-badge-slot" onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()} onContextMenu={(e) => e.stopPropagation()}>
      <Popover open={open} onOpenChange={setOpen}>
        {/* The icon is a drag handle as well as the card's trigger, so it is a plain button the popover anchors to. */}
        <PopoverAnchor asChild>
          <button type="button" ref={icon} className="role-badge" aria-haspopup="dialog" aria-expanded={open} aria-label="Lead agent: details and hand over"
            title="Leads this task. Drag onto another agent to hand the role over, or click for details."
            // The task card is HTML5-draggable; without this, pressing the icon would drag the card.
            onMouseDown={(e) => e.preventDefault()}
            {...drag.handlers}
            onClick={() => { if (!drag.dragged()) setOpen(!open); }}>
            <NetworkIcon />{words}
          </button>
        </PopoverAnchor>
        <PopoverContent className="role-card" aria-label={`Lead agent of ${taskOf(model, agent.task_id)?.title ?? "this task"}`} align="end"
          // The icon's own click closes the card, so its press is not an outside one.
          onInteractOutside={(event) => { if (event.target instanceof Node && icon.current?.contains(event.target) === true) event.preventDefault(); }}
          // Back to the icon only when focus would otherwise be lost (Escape, a choice in the card);
          // a click into a terminal or field keeps its focus there.
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            const at = document.activeElement;
            if (at === null || at === document.body || at.closest(".role-card") !== null) icon.current?.focus();
          }}>
          <RoleCard bridge={bridge} model={model} agent={agent} onClose={() => setOpen(false)} />
        </PopoverContent>
      </Popover>
    </span>
  );
}

/** How long "X is now the orchestrator" stays; a failure stays until dismissed. */
const NOTE_MS = 6_000;

/** Mounted once: the words beside a dragged icon, and the result of the last change. */
export function RoleLayer() {
  const { drag, note } = useSyncExternalStore(subscribe, roleState, roleState);
  useEffect(() => {
    if (note === null || note.failed) return;
    const timer = setTimeout(() => { if (state.note === note) put({ note: null }); }, NOTE_MS);
    return () => clearTimeout(timer);
  }, [note]);
  if (typeof document === "undefined" || (drag === null && note === null)) return null;
  return createPortal(
    <>
      {drag !== null ? (
        <div className={`role-ghost${drag.over !== null && drag.targets.has(drag.over) ? " ok" : ""}`} role="status" style={{ transform: `translate(${Math.min(drag.x + 14, window.innerWidth - 270)}px, ${Math.min(drag.y + 14, window.innerHeight - 40)}px)` }}>
          <NetworkIcon /> {roleDragText(drag)}
        </div>
      ) : null}
      {note !== null ? (
        <div className={`role-note${note.failed ? " failed" : ""}`} role={note.failed ? "alert" : "status"}>
          <span>{note.text}</span>
          <Button variant="link" onClick={() => put({ note: null })}>Dismiss</Button>
        </div>
      ) : null}
    </>, document.body);
}
