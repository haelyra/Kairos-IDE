// KAI-107: the Supervise multiplexer panel. Agent terminals side by side,
// Mobile counterpart: mobile/SessionGrid.tsx, the Agent tab's pinch-out grid (KAI-186).
// each its own kairosd session view (TerminalView, its own writer lease):
//   tasks level: each task's lead agent; a tile's header opens the task;
//   agents level: every agent of that task, with a back button in the toolbar.
// More than six tiles become pages shown as tabs, so at most six terminals
// attach at once. Navigation lives in the workbench controller; every call
// here is a user action, and status changes never move focus (M14 rule B).
// KAI-123 (the maintainer, 2026-12-03): at most two bars above the tiles. The counts
// and the back button sit in the window toolbar (SuperviseSummary), and the
// page tabs take the row of Dockview's tab strip, which Supervise hides.
//
// KAI-125: tmux-style layouts (supervise/layout.ts). Tiles are positioned
// siblings keyed by agent, so a moved pane keeps its terminal mounted. A pane
// dragged by its header shows an overlay preview: the other panes' boxes
// slide to where they would land and the dragged pane's box marks its spot.
// The real terminals move once, on drop, so a hover never resizes a PTY. The
// View menu picks a page's layout (SuperviseViewMenu). Each pane's resolve
// button ends the agent (supervise/resolve.ts); at the tasks level a
// double-click on a pane's header opens its task, like the header's button.
// KAI-127: status, count bubble, and page dot take the shared status colors,
// and the focused pane of a shown multiplexer marks its agent's finished turn viewed.
// KAI-165 (the maintainer, 2026-12-07): the pane the QChat Orchestrator is looking at
// wears the Orchestrator's color and an "Orchestrator" chip while its turn names
// that agent, its session, or its task (qchat/model.ts: the looking store, fed by
// the QChat panel's and the notifier's own polls; this panel sends no request).
// KAI-175 (the maintainer, 2026-12-08): inside a task, a double-click on a pane zooms it
// to fill the multiplexer, as if the task had only that agent; the toolbar's
// "‹ Agents" button (or a double-click on the zoomed pane's header) brings the
// grid back on the page the user left. The zoomed pane keeps its terminal.
// KAI-220 (the maintainer, 2026-12-15): each pane has the agent's Pause or Play (agent-run.ts), on its
// provider glyph (KAI-231), as the first item of its menu, and large in the body of a pane whose agent has ended.
import { ChevronLeftIcon, EllipsisIcon, SearchIcon } from "lucide-react";
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type CSSProperties, type PointerEvent as ReactPointerEvent } from "react";
import { formatAge, formatStateAge, formatStatus, joinDisplayParts, statusTone, type StatusTone } from "@kairos/domain/format-status";
import { useBridge, type KairosBridge } from "../bridge.js";
import { detectPlatform, formatShortcut, RESERVED_SHORTCUTS } from "../commands/keyboard.js";
import { RUN_WORD, runAgent, runControl, runFailure, useRunState } from "../agent-run.js"; // KAI-220
import { RoleBadge, isOrchestrator, roleMenuItems, useRoleDropClass } from "../agent-role.js"; // KAI-236
import { pausedCause, pausedText } from "../session-end-cause.js";
import { useListState, useNow } from "../hooks.js";
import { AgentNoticeLines, useAgentNotices } from "../agent-notices.js";
import type { TerminalViewHandle } from "../TerminalView.js";
import { AgentTerminal } from "../chat/AgentTerminal.js"; // KAI-299: Settings › Appearance › Agent view
import { useChatFileLinkOpener } from "../chat/useChatFileLink.js"; // KAI-338
import { useMarkViewed } from "../viewed.js";
import type { ListModel, ListState } from "../load.js";
import type { QueueAgent } from "../api/tasks.js";
import { agentTitle } from "../queue/AgentRow.js";
import { ProviderGlyph, RunIcon } from "../queue/glyphs.js";
import { agentDevice, runsOnText, useThisDeviceLabel } from "../device-origin.js"; // KAI-300
import { HostBadge } from "../peer-host.js";
import { agentGlyphKey, agentLabel, type AgentTaskContext } from "../queue/agent-labels.js";
import { Button, ConfirmStrip, MenuButton, StatusDot, Tab, TabList, Tabs, focusIsLost, refocusIfLost, type MenuItem } from "../ui/index.js";
import { uiTone } from "../mobile/common.js";
import { NewTaskForm } from "../queue/Sheets.js";
import { ProjectWizard } from "../queue/ProjectWizard.js";
import type { ControllerSnapshot, WorkbenchController } from "../workbench/controller.js";
import { useWorkbenchIntents, type WorkbenchIntents } from "../workbench/intents.js";
import { useWorkbenchServices } from "../workbench/services.js";
import { ViewMenu } from "../shell/ViewMenu.js";
import { useViewPrefs } from "../shell/view-prefs.js";
import { getLooking, subscribeLooking, type OrchestratorLooking } from "../qchat/model.js";
import { lookedAt, settleNav, superviseAgents, superviseScreen, superviseTasks, tileGlance, zoomScreen, type SuperviseLevel, type SuperviseTile } from "./model.js";
import {
  PRESET_LABELS, PRESETS, autoLayout, applyDrop, dropCaption, dropTarget, layoutOrder, layoutTree, leafRects, pageKey, reconcile,
  type DropTarget, type PaneLayout, type Rect,
} from "./layout.js";
import { describeResolve, otherLiveAgents, resolveItems, resolveMenu, type ResolvePlan } from "./resolve.js";
import { resolveSteps } from "./resolve-steps.js";
import { plural } from "../format.js";

// KAI-296: the steps moved beside the queue's agent rows, which resolve agents too.
export { resolveSteps };

/**
 * The window's status line, across every task whatever the screen shows: how many agents work.
 * What asks for the user (needs you, ready for review) is the count button before it (nextAsking),
 * so it is not repeated. Nothing is said when nothing works or asks: the normal case is not marked,
 * and the agent count is inventory, which nothing in the toolbar acts on.
 */
export function workingSummary(tasks: ListState["tasks"]): string {
  // KAI-125: agents that have panes (a resolved agent whose session ended has left).
  const working = superviseTasks(tasks).flatMap((task) => superviseAgents(task).filter((agent) => tileGlance({ key: agent.agent_id, task, agent }).tone === "working")).length;
  return working > 0 ? `${working} working` : "";
}

function askingParts(needYou: number, toReview: number): string[] {
  return [...(needYou > 0 ? [`${needYou} need${needYou === 1 ? "s" : ""} you`] : []), ...(toReview > 0 ? [`${toReview} to review`] : [])];
}

/** Supervise with no agents: the new-task composer for the selected project, or the way to the first project. */
function StartWork(props: { bridge: KairosBridge; model: ListModel; list: ListState; onNewProject: () => void }) {
  const project = props.list.projects.find((p) => p.project_id === props.list.selectedProjectId) ?? null;
  // Each hand-off starts a fresh form: a launch that opens no pane here (no agent, a scheduled start,
  // another Mac) must not leave the sent prompt in the box.
  const [sent, setSent] = useState(0);
  return project === null ? (
    <section className="sv-empty" aria-labelledby="sv-empty-title">
      <h2 id="sv-empty-title">Start with a project</h2>
      <p className="muted">A project is a folder or Git repository. Describe a task in it, and an agent works on it here.</p>
      <Button variant="primary" onClick={props.onNewProject}>New project</Button>
    </section>
  ) : (
    <section className="sv-start" aria-labelledby="sv-start-title">
      <h2 id="sv-start-title">New task in {project.name}</h2>
      <NewTaskForm key={`${project.project_id}:${sent}`} inline bridge={props.bridge} model={props.model} projectId={project.project_id} projectName={project.name} onClose={() => setSent((n) => n + 1)} />
    </section>
  );
}

/**
 * Every agent that asks for the user, in the order the summary button visits them: what needs the
 * user (a question, an approval, a block, a failure) first, then what is ready for review, each in
 * queue order. `after` is the agent shown now; the next one follows it, wrapping around.
 */
export function nextAsking(tasks: ListState["tasks"], after: string | null): { taskId: string; agentId: string; index: number; count: number; label: string } | null {
  const all = superviseTasks(tasks).flatMap((task) => superviseAgents(task).map((agent) => ({ task, agent, tone: tileGlance({ key: agent.agent_id, task, agent }).tone })));
  const needYou = all.filter((a) => a.tone === "needs-you" || a.tone === "error");
  const toReview = all.filter((a) => a.tone === "review");
  const asking = [...needYou, ...toReview];
  if (asking.length === 0) return null;
  const at = asking.findIndex((a) => a.agent.agent_id === after);
  // The agent shown no longer asks (the user just answered it): go on from its place in the queue, not from the top.
  const place = at === -1 && after !== null ? all.findIndex((a) => a.agent.agent_id === after) : -1;
  // Among what needs the user while any is left, else among what waits for review.
  const onward = place === -1 ? -1 : asking.findIndex((a) => (a.tone === "review") === (needYou.length === 0) && all.indexOf(a) > place);
  const index = place === -1 ? (at + 1) % asking.length : Math.max(0, onward);
  return { taskId: asking[index]!.task.task_id, agentId: asking[index]!.agent.agent_id, index, count: asking.length, label: joinDisplayParts(askingParts(needYou.length, toReview.length)) };
}

function useNav(controller: WorkbenchController): ControllerSnapshot {
  return useSyncExternalStore(
    useCallback((notify: () => void) => controller.subscribe(() => notify()), [controller]),
    () => controller.current, () => controller.current,
  );
}

/** Opens that next agent in Supervise. Through the app's intent, not the controller's: it also closes a page (Settings, Schedule) over the work. */
export function showNextAsking(tasks: ListState["tasks"], intents: Pick<WorkbenchIntents, "setMode">, controller: WorkbenchController, keyboard?: { from: unknown }): void {
  const next = nextAsking(tasks, controller.current.focusAgentId);
  if (next === null) return;
  intents.setMode("supervise");
  controller.superviseShowAgent(next.taskId, next.agentId, keyboard);
}

/**
 * KAI-123: Supervise's place in the window toolbar, at its left: inside a task, a back button and
 * the task's title; while loading or searching, what the screen holds. Nothing at the top level.
 */
export function SuperviseSummary() {
  const { model, controller } = useWorkbenchServices();
  const list = useListState(model);
  const wb = useNav(controller);
  const { panesPerPage } = useViewPrefs();
  const searching = wb.superviseSearch.query.trim() !== "";
  const screen = zoomScreen(superviseScreen(wb.supervise, list.tasks, panesPerPage, wb.superviseSearch, list.stale), wb.superviseZoom, searching);
  const loading = list.phase === "loading" || list.phase === "idle";
  const zoomedAgent = screen.zoomed ? screen.tiles[0]?.agent ?? null : null;
  // Where the user is: the way back and the task shown, or what the screen holds while loading or
  // searching. What needs the user, app-wide, is NeedsYou at the toolbar's right.
  if (screen.level === "agents" && screen.task !== null) {
    return (
      <span className="sv-summary">
        {zoomedAgent !== null ? (
          <Button variant="ghost" size="sm" className="sv-back" icon={<ChevronLeftIcon />} tooltip="Back to every agent of this task" onClick={() => controller.superviseBack()}>Agents</Button>
        ) : (
          <Button variant="ghost" size="sm" className="sv-back" icon={<ChevronLeftIcon />} tooltip="Back to every task's lead agent" onClick={() => controller.superviseBack()}>Tasks</Button>
        )}
        {/* A zoomed pane names its agent in its own header, so the toolbar names only the task. */}
        <span className="sv-task" title={screen.task.title}>{screen.task.title}</span>
      </span>
    );
  }
  if (!loading && !searching) return null;
  return (
    <span className="sv-summary">
      <span className="sv-counts" role={searching ? "status" : undefined}>
        {loading ? "Loading tasks…" : plural(screen.total, "matching agent")}
      </span>
    </span>
  );
}

/**
 * The toolbar's status, the same in every mode and at every level, so a count never reads as the
 * shown task's: what asks for the user, as the button that goes to it (in Supervise, with that
 * agent open), then how many agents work. Nothing when nothing asks or works.
 */
export function NeedsYou() {
  const { model, controller } = useWorkbenchServices();
  const intents = useWorkbenchIntents();
  const list = useListState(model);
  const wb = useNav(controller);
  if (list.phase === "loading" || list.phase === "idle") return null;
  const next = nextAsking(list.tasks, wb.focusAgentId);
  const working = workingSummary(list.tasks);
  if (next === null && working === "") return null;
  return (
    <span className="sv-status">
      {next !== null ? (
        <Button variant="ghost" size="sm" className="sv-next" tooltip={`Show the next agent that asks for you, ${next.index + 1} of ${next.count} (${formatShortcut(RESERVED_SHORTCUTS["attention.next"]!, detectPlatform())})`}
          // The button keeps the keyboard: a second Return on it would answer the agent's prompt instead.
          onClick={() => showNextAsking(list.tasks, intents, controller)}>{next.label}</Button>
      ) : null}
      {working !== "" ? <span className="sv-counts">{working}</span> : null}
    </span>
  );
}

/** Pixels a pointer moves with the button held before a press becomes a drag. */
export const DRAG_THRESHOLD_PX = 6;

const pct = (n: number): string => `${(n * 100).toFixed(4)}%`;

/** A pane's box inside the stage, 2px in from its layout rect so neighbours sit 4px apart. */
export function placeStyle(r: Rect): CSSProperties {
  return { left: `calc(${pct(r.x)} + 2px)`, top: `calc(${pct(r.y)} + 2px)`, width: `calc(${pct(r.w)} - 4px)`, height: `calc(${pct(r.h)} - 4px)` };
}

const FULL: Rect = { x: 0, y: 0, w: 1, h: 1 };

/** A double-click on these keeps its own meaning and does not open the pane's task. */
export function opensNothing(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest("button, input, textarea, select, a, [role='menu'], [role='alertdialog'], [role='dialog']") !== null;
}

/**
 * Whether a press here may start dragging the pane. Controls keep their presses, except the
 * task's name: it fills the header, so the header would have little left to grab. A drag from
 * it captures the pointer only once it moves, so a plain click still opens the task.
 */
export function pressStartsDrag(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false;
  const control = target.closest("button, input, textarea, select, a, [role='menu'], [role='alertdialog']");
  return control === null || control.classList.contains("sv-tile-open");
}

/** The task context the queue names an agent with (queue/agent-labels.ts). */
const taskContext = (task: { title: string; agents?: readonly unknown[] }): AgentTaskContext =>
  ({ title: task.title, agentCount: task.agents?.length ?? 0 });

/** The tooltip on a pane's name: what dragging the header and double-clicking the pane do. */
export function headTitle(level: SuperviseLevel, canDrag: boolean, zoomed = false): string | undefined {
  const drag = canDrag ? "Drag to move this pane: onto a pane to swap or split it, to a side or corner to change the layout" : null;
  const open = level === "tasks" ? "Click the name or double-click the pane to show this task's agents"
    : zoomed ? "Double-click this header to show every agent of the task again"
    : "Double-click the pane to show this agent alone";
  const parts = [drag, open].filter((part): part is string => part !== null);
  return parts.length === 0 ? undefined : parts.join(". ");
}

/**
 * KAI-125: the View menu's Page layout submenu for the Supervise page on screen: the tmux
 * presets (checked when the page follows one) and a reset to queue order. The submenu row
 * names the current layout. None for a page of one pane, which has nothing to arrange.
 */
export function layoutMenuItems(layout: PaneLayout, ids: readonly string[], set: (layout: PaneLayout) => void): MenuItem[] {
  if (ids.length < 2) return [];
  const custom = layout.preset === "custom";
  return [{
    kind: "submenu", label: "Page layout", hint: custom ? "Custom" : PRESET_LABELS[layout.preset],
    items: [
      ...(custom ? [{ kind: "note" as const, label: "Custom: a pane was dropped on another's edge." }] : []),
      ...PRESETS.map((p): MenuItem => ({ kind: "radio", group: "layout", label: PRESET_LABELS[p], checked: p === layout.preset, onSelect: () => set({ preset: p, order: layoutOrder(layout) }) })),
      { kind: "separator" },
      { label: "Reset to queue order", onSelect: () => set(autoLayout(ids)) },
    ],
  }];
}

/** KAI-124's View menu with the current Supervise page's layout section (rendered in Supervise mode). */
export function SuperviseViewMenu(props: { appItems?: () => MenuItem[] }) {
  const { model, controller } = useWorkbenchServices();
  const list = useListState(model);
  const wb = useNav(controller);
  const layouts = controller.superviseLayouts;
  useSyncExternalStore(
    useCallback((notify: () => void) => layouts.subscribe(notify), [layouts]),
    () => layouts.current, () => layouts.current,
  );
  const { panesPerPage } = useViewPrefs();
  const searching = wb.superviseSearch.query.trim() !== "";
  // KAI-175: a zoomed pane is a page of one, which has nothing to arrange.
  const screen = zoomScreen(superviseScreen(wb.supervise, list.tasks, panesPerPage, wb.superviseSearch, list.stale), wb.superviseZoom, searching);
  const key = `${searching ? "search:" : ""}${pageKey(screen.task?.task_id ?? null, screen.page)}`;
  const ids = screen.tiles.map((tile) => tile.key);
  const layout = reconcile(layouts.get(key), ids);
  return <ViewMenu panes extraItems={() => layoutMenuItems(layout, ids, (next) => layouts.set(key, next))} {...(props.appItems !== undefined ? { appItems: props.appItems } : {})} />;
}

type DragHandlers = {
  down: (key: string, event: ReactPointerEvent<HTMLElement>) => void;
  move: (event: ReactPointerEvent<HTMLElement>) => void;
  up: (event: ReactPointerEvent<HTMLElement>) => void;
  cancel: (event: ReactPointerEvent<HTMLElement>) => void;
};

/** KAI-165: the Orchestrator's current look, from the window's looking store. */
function useOrchestratorLooking(): OrchestratorLooking | null {
  return useSyncExternalStore(subscribeLooking, getLooking, getLooking);
}

function Tile(props: {
  bridge: KairosBridge;
  model: ListModel;
  tile: SuperviseTile;
  level: SuperviseLevel;
  focused: boolean;
  /** KAI-165: the Orchestrator's color while it looks at this pane, else null. */
  orchestrator: string | null;
  stale: boolean;
  now: number;
  place: Rect;
  canDrag: boolean;
  dragging: boolean;
  drag: DragHandlers;
  resolving: string | null;
  onResolve: (tile: SuperviseTile, plan: ResolvePlan) => void;
  onOpenTask: (taskId: string) => void;
  /** KAI-175: this pane fills the multiplexer (agents level). */
  zoomed: boolean;
  onZoom: (agentId: string) => void;
  onUnzoom: () => void;
  onFocusAgent: (agentId: string) => void;
  /** ⌘J opened this pane: it takes the keyboard from this element once it can. */
  keyboard: { from: unknown } | null;
  onTerminalHandle: (agentId: string, handle: TerminalViewHandle | null) => void;
  /** False while the multiplexer's tab is hidden: its terminals release WebGL (M15 section 5.2). */
  visible: boolean;
}) {
  const { tile, now, onTerminalHandle } = props;
  const { agent, task } = tile;
  const status = agent.status == null ? null : props.stale ? { ...agent.status, stale: true } : agent.status;
  // KAI-127: the records decide ready for review (unread) or idle (viewed) for a finished turn.
  // KAI-220: the command, then the pause, name themselves; kairosd's state for a pause is the plain "sleeping".
  const run = useRunState(props.bridge, agent.agent_id);
  const control = runControl(agent, props.bridge, run);
  const runError = runFailure(agent, props.bridge, run);
  const toggleRun = () => {
    if (control === null || control.busy || control.blocked !== null) return;
    void runAgent(props.bridge, agent, control.action, () => props.model.refreshTask(agent.task_id));
  };
  const paused = pausedCause(agent);
  const statusText = control?.note != null ? control.note : paused !== null ? pausedText(paused, now) : status === null ? "status unknown" : formatStateAge(status, now, tile.records);
  const fullStatus = status === null ? statusText : formatStatus(status, now, undefined, tile.records);
  const glance = tileGlance(tile, props.stale);
  // KAI-300: the computer the agent runs on. Another Mac's agent names it beside the state; every state's tooltip names it.
  const device = agentDevice(agent, useThisDeviceLabel());
  // An unnamed agent is named as the queue names it: a lone agent by its task's title.
  const context = taskContext(task);
  const name = agentTitle(agent, context);
  // A task's pane shows its lead agent's terminal (KAI-220) but the most urgent state among its agents.
  // When that state is another agent's and differs from the one shown, the header names that agent.
  const stateOwner = glance.agent !== null && glance.agent.agent_id !== agent.agent_id
    && tileGlance({ key: agent.agent_id, task, agent }, props.stale).tone !== glance.tone ? agentTitle(glance.agent, context) : null;
  const agentId = agent.agent_id;
  const notices = useAgentNotices(props.model, agent);
  // KAI-127: the focused tile of a shown multiplexer is the agent the user is looking at.
  useMarkViewed(props.bridge, tile.records, props.visible && props.focused);
  const pane = useRef<HTMLElement | null>(null);
  const [terminal, setTerminal] = useState<TerminalViewHandle | null>(null);
  const handleRef = useCallback((h: TerminalViewHandle | null) => { setTerminal(h); onTerminalHandle(agentId, h); }, [onTerminalHandle, agentId]);
  const { controller } = useWorkbenchServices();
  const { keyboard } = props;
  const hasTerminal = agent.runtime !== null;
  useEffect(() => {
    if (keyboard === null || (hasTerminal && terminal === null)) return;
    // Someone who moved on while the terminal was opening keeps the keyboard where they put it.
    if (focusIsLost() || document.activeElement === keyboard.from) {
      if (terminal !== null) terminal.focus();
      else pane.current?.querySelector<HTMLElement>(".sv-play:not(:disabled), .sv-more")?.focus();
    }
    controller.superviseKeyboardDone();
  }, [controller, keyboard, hasTerminal, terminal]);
  const [pending, setPending] = useState<ResolvePlan | null>(null);
  const plans = resolveMenu(task, agent as QueueAgent, name, now);
  const request = (plan: ResolvePlan) => {
    if (plan.confirm !== null) setPending(plan);
    else props.onResolve(tile, plan);
  };
  // KAI-236: the role in both menus, its icon in the strip below the terminal, and the pane as a place to drop it.
  const roleItems = roleMenuItems(props.bridge, props.model, agent as QueueAgent);
  // KAI-338: clickable file links in Supervise Chat tiles open in Review (or prompt outside Kairos roots).
  const intents = useWorkbenchIntents();
  const fileLinks = useChatFileLinkOpener(props.bridge, intents, {
    agent_id: agentId,
    task_id: task.task_id,
    ...(task.project_id !== undefined ? { project_id: task.project_id } : {}),
  });
  const orchestrates = isOrchestrator(agent as QueueAgent);
  const roleDrop = useRoleDropClass(agentId).trim();
  const needsYou = glance.tone === "needs-you" || glance.tone === "error";
  // Inside a task, the pane's menu does what a double-click on it does: one agent fills the grid, and back.
  // A pane alone on its page (canDrag false) has nothing to fill.
  const viewItems: MenuItem[] = props.level !== "agents" ? []
    : props.zoomed ? [{ label: "Show every agent", onSelect: props.onUnzoom }, { kind: "separator" }]
    : props.canDrag ? [{ label: "Show alone", onSelect: () => props.onZoom(agentId) }, { kind: "separator" }]
    : [];
  // The ⋯ menu's items. KAI-335: the state opens the same menu, by a click or a right-click.
  const menuItems = (): MenuItem[] => [...viewItems, ...resolveItems({ plans, roleItems, othersLive: otherLiveAgents(task, agent as QueueAgent), control, onRun: toggleRun, onRequest: request })];
  // What the state says: the running action, the command's note, or the state and its age; a task's pane
  // names the agent whose state it shows when that is not its own.
  const stateWords = props.resolving ?? control?.note ?? joinDisplayParts([glance.word, ...(glance.since === null ? [] : [formatAge(now - glance.since)])]);
  const stateOf = props.resolving === null && (control?.note ?? null) === null ? stateOwner : null;
  const classes = ["sv-tile", roleDrop, props.focused ? "focused" : "", needsYou ? `needs-you tone-${glance.tone}` : "", props.dragging ? "dragging" : ""].filter((c) => c !== "").join(" ");
  const style = props.orchestrator === null ? placeStyle(props.place) : { ...placeStyle(props.place), "--sv-orchestrator": props.orchestrator } as CSSProperties;
  const head = props.canDrag ? {
    onPointerDown: (e: ReactPointerEvent<HTMLElement>) => props.drag.down(tile.key, e),
    onPointerMove: props.drag.move,
    onPointerUp: props.drag.up,
    onPointerCancel: props.drag.cancel,
  } : {};
  return (
    <section ref={pane} className={classes} data-agent={agentId} data-pane={tile.key} aria-label={joinDisplayParts([task.title, name])} style={style}
      // A click picks the tile even when it is already highlighted (KAI-121: the rail
      // then shows its task again); focus from the keyboard picks it when it is not.
      onPointerDownCapture={() => props.onFocusAgent(agentId)}
      onFocusCapture={() => { if (!props.focused) props.onFocusAgent(agentId); }}
      // the maintainer (2026-12-03): at the tasks level a double-click anywhere on the pane, its
      // terminal included, opens the task's agents like the header's button. The capture
      // phase sees it before the terminal does. Buttons, menus, and the confirm strip keep
      // their own clicks. KAI-175: inside a task the same double-click zooms the pane to
      // fill the multiplexer. A zoomed pane restores the grid only from its header, so a
      // terminal double-click there selects a word.
      onDoubleClickCapture={(e) => {
        if (opensNothing(e.target)) return;
        if (props.level === "tasks") props.onOpenTask(task.task_id);
        else if (!props.zoomed) props.onZoom(agentId);
        else if (e.target instanceof Element && e.target.closest(".sv-tile-head") !== null) props.onUnzoom();
      }}>
      {/* One row: the agent's icon (its Pause or Play button), the name, the state with its age, and a menu
          for everything else. At the tasks level the name opens the task's agents. */}
      {/* The header is the drag handle. Its hint sits on the name, not on the header, where it would
          also show over the buttons and menu inside it. */}
      <header className={`sv-tile-head${props.canDrag ? " draggable" : ""}`} {...head}>
        {control === null ? <span className="sv-glyph" title={joinDisplayParts([name, agentLabel(agent)])}><ProviderGlyph provider={agentGlyphKey(agent)} /></span> : (
          <button type="button" className={`sv-run sv-run-icon${control.busy ? " busy" : ""}`} disabled={control.busy || control.blocked !== null} aria-busy={control.busy}
            title={joinDisplayParts([name, agentLabel(agent), control.title])}
            aria-label={control.busy ? `${control.label} ${name}` : `${RUN_WORD[control.action]} agent ${name}`}
            onPointerDown={(e) => e.stopPropagation()} onClick={(e) => { e.stopPropagation(); toggleRun(); }}>
            <span className="sv-run-glyph"><ProviderGlyph provider={agentGlyphKey(agent)} /></span>
            <span className="sv-run-action"><RunIcon action={control.action} /></span>
          </button>
        )}
        {props.level === "tasks" ? (
          <button type="button" className="sv-tile-name sv-tile-open" title={headTitle(props.level, props.canDrag, props.zoomed)} onClick={() => props.onOpenTask(task.task_id)}>
            <span className="sv-tile-title">{tile.key === task.task_id || name === task.title ? task.title : `${task.title} › ${name}`}</span>
            {tile.agentCount !== null && tile.agentCount > 1 ? <span className="sv-count">{tile.agentCount} agents</span> : null}
          </button>
        ) : <span className="sv-tile-name" title={headTitle(props.level, props.canDrag, props.zoomed)}>{name}</span>}
        {props.orchestrator !== null ? <span className="sv-orchestrator" title={`The Orchestrator is looking at this ${props.level === "tasks" ? "task" : "agent"}`}>Orchestrator</span> : null}
        {device.host !== null ? <HostBadge tag={device.host} now={now} className="sv-device" /> : null}
        <MenuButton variant="text" contextMenu className={`sv-state tone-${glance.tone}`} align="end" disabled={props.resolving !== null}
          ariaLabel={`${stateOf === null ? stateWords : `${stateOf} ${stateWords}`}. Agent options for ${name}`}
          title={`${stateOwner === null ? fullStatus : `${stateOwner}: ${glance.word}`}\n${runsOnText(device)}\nClick for this agent's options`} items={menuItems}
          label={<>{stateOf !== null ? <span className="sv-state-agent">{stateOf}</span> : null}{stateWords}</>} />
        <MenuButton variant="ghost" size="sm" iconOnly className="sv-more" align="end" ariaLabel={`Agent options for ${name}`} title="Agent options" label={<EllipsisIcon />} disabled={props.resolving !== null}
          items={menuItems} />
        {runError !== null ? <div className="sv-run-error" role="alert">{runError}</div> : null}
        {pending !== null ? (
          // The strip is inside the draggable header: a press on it is not the start of a drag.
          <div className="sv-confirm" onPointerDown={(e) => e.stopPropagation()}>
            <ConfirmStrip message={pending.confirm} action={pending.label} danger={pending.danger}
              returnTo={() => document.querySelector<HTMLElement>(`[data-pane="${CSS.escape(tile.key)}"] .sv-more`)}
              onKeep={() => setPending(null)} onConfirm={() => { setPending(null); props.onResolve(tile, pending); }} />
          </div>
        ) : null}
      </header>
      <div className="sv-tile-body">
        {agent.runtime !== null ? (
          <AgentTerminal provider={agent.provider} busy={statusTone(status, tile.records) === "working"} compact
            bridge={props.bridge} viewKey={agent.runtime} handleRef={handleRef} visible={props.visible} over={<AgentNoticeLines agent={notices} />}
            onOpenFileLink={fileLinks.onOpenFileLink} fileLinkNotice={fileLinks.fileLinkNotice} />
        ) : (
          <div className="pane-empty">
            <span>{status !== null ? statusText : "No runtime"}</span>
            {control !== null && control.action !== "pause" ? <Button variant="secondary" className="sv-play" disabled={control.busy || control.blocked !== null} onClick={toggleRun}><RunIcon action={control.action} /> {control.busy ? control.label : RUN_WORD[control.action]}</Button> : null}
            {control?.blocked != null ? <span className="sv-play-why">{control.blocked}</span> : null}
          </div>
        )}
      </div>
      {orchestrates ? (
        // The orchestrator's role badge sits in its own strip, so it never covers the terminal's last line.
        <footer className="sv-tile-foot"><RoleBadge bridge={props.bridge} model={props.model} agent={agent as QueueAgent} label /></footer>
      ) : null}
    </section>
  );
}

type DragState = { key: string; pointerId: number; startX: number; startY: number; x: number; y: number; active: boolean; drop: DropTarget | null };

const sameDrop = (a: DropTarget | null, b: DropTarget | null): boolean => JSON.stringify(a) === JSON.stringify(b);

/** KAI-127: what a page tab's dot means, in its color's words. */
function dotTitle(tone: StatusTone | null): string {
  switch (tone) {
    case "error": return "An agent on this page has an error";
    case "review": return "An agent on this page is ready for review";
    default: return "An agent on this page needs you";
  }
}

/** Agent search, in the tab row: shown when the agents span more than one page, or while a search is active. */
export function AgentSearch(props: { query: string; onQuery: (query: string) => void }) {
  const [open, setOpen] = useState(props.query !== "");
  const input = useRef<HTMLInputElement | null>(null);
  const button = useRef<HTMLButtonElement | null>(null);
  const inputId = useId();
  const expanded = open || props.query !== "";
  useEffect(() => { if (open) input.current?.focus(); }, [open]);
  const close = () => {
    props.onQuery("");
    setOpen(false);
    button.current?.focus();
  };
  return (
    <div className="sv-search" onKeyDown={(event) => {
      if (event.key === "Escape") { event.preventDefault(); event.stopPropagation(); close(); }
    }}>
      <button ref={button} type="button" className="sv-search-toggle" aria-label="Search agents" title="Search agents by keywords, activity, or work state"
        aria-expanded={expanded} aria-controls={expanded ? inputId : undefined} onClick={() => expanded ? close() : setOpen(true)}><SearchIcon /></button>
      {expanded ? (
        <>
          <input ref={input} id={inputId} type="search" aria-label="Search agents by keywords or work state" placeholder="Search agents, activity, status…"
            title="Match names, descriptions, task keywords, and states such as blocked, needs help, or ready for review"
            autoComplete="off" spellCheck={false} value={props.query} onChange={(event) => props.onQuery(event.target.value)} />
          <button type="button" className="sv-search-clear" aria-label={props.query === "" ? "Close agent search" : "Clear agent search"}
            title={props.query === "" ? "Close search (Escape)" : "Clear search"} onClick={() => {
              if (props.query === "") close();
              else { props.onQuery(""); input.current?.focus(); }
            }}>×</button>
        </>
      ) : null}
    </div>
  );
}

export function SupervisePanel(props: { visible?: boolean }) {
  const bridge = useBridge();
  const { model, controller, onTerminalHandle } = useWorkbenchServices();
  const list = useListState(model);
  const wb = useNav(controller);
  const layouts = controller.superviseLayouts;
  useSyncExternalStore(
    useCallback((notify: () => void) => layouts.subscribe(notify), [layouts]),
    () => layouts.current, () => layouts.current,
  );
  const now = useNow();
  const looking = useOrchestratorLooking();
  // KAI-124: the View menu's panes-per-page limit; changing it re-pages, and settleNav clamps the page.
  const { panesPerPage } = useViewPrefs();
  const searching = wb.superviseSearch.query.trim() !== "";
  const screen = zoomScreen(superviseScreen(wb.supervise, list.tasks, panesPerPage, wb.superviseSearch, list.stale), wb.superviseZoom, searching);
  // A drag may begin on the task's name; the click that ends it does not open the task.
  const dragEndedAt = useRef(-Infinity);
  const onOpenTask = useCallback((taskId: string) => {
    if (performance.now() - dragEndedAt.current > 400) controller.superviseOpenTask(taskId);
  }, [controller]);
  const onZoom = useCallback((agentId: string) => controller.superviseZoom(agentId), [controller]);
  const onUnzoom = useCallback(() => controller.superviseUnzoom(), [controller]);
  // KAI-175: a zoomed agent that left (resolved, archived) gives the grid back for good,
  // so the zoom cannot come back on its own if the agent reappears.
  const zoomLeft = list.phase === "ready" && !searching && wb.superviseZoom !== null && !screen.zoomed;
  useEffect(() => {
    if (zoomLeft) controller.superviseUnzoom();
  }, [controller, zoomLeft]);
  const onFocusAgent = useCallback((agentId: string) => controller.superviseFocusAgent(agentId), [controller]);
  const levelNoun = searching || screen.level === "agents" ? "Agents" : "Tasks";
  // Keep the state matching the screen once the list is loaded, so a later
  // list change cannot move the view by itself (settleNav).
  const settled = list.phase === "ready" ? settleNav(wb.supervise, searching ? superviseScreen(wb.supervise, list.tasks, panesPerPage) : screen) : null;
  useEffect(() => {
    if (settled !== null) controller.superviseSettle(wb.supervise, settled);
  }, [controller, wb.supervise, settled]);
  useEffect(() => {
    if (list.phase === "ready" && searching) controller.superviseSearchSettle(wb.superviseSearch, screen.page);
  }, [controller, list.phase, searching, wb.superviseSearch, screen.page]);
  // The rail highlights an agent only while one of these tiles shows it.
  const shownKey = screen.tiles.map((tile) => tile.agent.agent_id).join(" ");
  useEffect(() => {
    controller.superviseShown(shownKey === "" ? [] : shownKey.split(" "));
  }, [controller, shownKey]);
  useEffect(() => () => controller.superviseShown([]), [controller]);

  // KAI-125 layout: this page's saved arrangement, aligned with the panes on it now.
  const key = `${searching ? "search:" : ""}${pageKey(screen.task?.task_id ?? null, screen.page)}`;
  const ids = screen.tiles.map((tile) => tile.key);
  const stored = layouts.get(key);
  const layout = reconcile(stored, ids);
  const rects = leafRects(layoutTree(layout));
  const titleOf = (id: string): string => {
    const tile = screen.tiles.find((t) => t.key === id);
    return tile === undefined ? "this pane" : screen.level === "tasks" ? tile.task.title : agentTitle(tile.agent);
  };

  // Drag: refs hold the live pointer so a move does not re-render the terminals;
  // state changes only when the drop target does.
  const stage = useRef<HTMLDivElement | null>(null);
  const ghost = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<DragState | null>(null);
  const [drag, setDrag] = useState<{ key: string; drop: DropTarget | null } | null>(null);
  const latest = useRef({ layout, ids, key, stored });
  // The handlers read the page as last drawn; the write lands after render, before any pointer event.
  useLayoutEffect(() => { latest.current = { layout, ids, key, stored }; });
  // The ghost sits in the stage (absolute), so a transformed ancestor cannot misplace it.
  const moveGhost = () => {
    const d = dragRef.current;
    const box = stage.current?.getBoundingClientRect();
    if (d !== null && ghost.current !== null && box !== undefined) ghost.current.style.transform = `translate(${d.x - box.left + 14}px, ${d.y - box.top + 14}px)`;
  };
  useLayoutEffect(moveGhost, [drag]);
  const endDrag = useCallback(() => {
    dragRef.current = null;
    setDrag(null);
  }, []);
  // Made once: the handlers read refs only, so every tile gets the same functions.
  const [handlers] = useState<DragHandlers>(() => ({
    down: (paneKey, event) => {
      if (event.button !== 0 || latest.current.ids.length < 2 || !pressStartsDrag(event.target)) return;
      dragRef.current = { key: paneKey, pointerId: event.pointerId, startX: event.clientX, startY: event.clientY, x: event.clientX, y: event.clientY, active: false, drop: null };
    },
    move: (event) => {
      const d = dragRef.current;
      if (d === null || d.pointerId !== event.pointerId) return;
      // The press ended outside the header, where its pointerup was not heard.
      if (event.buttons === 0) { dragRef.current = null; return; }
      d.x = event.clientX;
      d.y = event.clientY;
      if (!d.active) {
        if (Math.hypot(d.x - d.startX, d.y - d.startY) < DRAG_THRESHOLD_PX) return;
        d.active = true;
        // Captured only now: a click on the task's name (no move) still reaches its button.
        try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* capture is a convenience */ }
        setDrag({ key: d.key, drop: null });
      }
      moveGhost();
      const box = stage.current?.getBoundingClientRect();
      if (box === undefined) return;
      const target = dropTarget(layoutTree(latest.current.layout), d.key, d.x - box.left, d.y - box.top, box.width, box.height);
      // Null only for a degenerate grid; the last target then stays, so the preview does not flicker.
      if (target !== null && !sameDrop(target, d.drop)) {
        d.drop = target;
        setDrag({ key: d.key, drop: target });
      }
    },
    up: (event) => {
      const d = dragRef.current;
      if (d === null || d.pointerId !== event.pointerId) return;
      try { event.currentTarget.releasePointerCapture(event.pointerId); } catch { /* already released */ }
      if (d.active) dragEndedAt.current = performance.now();
      if (d.active && d.drop !== null && d.drop.kind !== "stay") {
        const { stored: saved, ids: panes, key: page } = latest.current;
        layouts.set(page, applyDrop(saved, panes, d.key, d.drop));
      }
      dragRef.current = null;
      setDrag(null);
    },
    cancel: () => {
      dragRef.current = null;
      setDrag(null);
    },
  }));
  // Escape cancels a drag; leaving the page (navigation, tab) does too.
  useEffect(() => {
    if (drag === null) return;
    const escape = (event: KeyboardEvent) => { if (event.key === "Escape") { event.preventDefault(); endDrag(); } };
    window.addEventListener("keydown", escape, true);
    return () => window.removeEventListener("keydown", escape, true);
  }, [drag, endDrag]);
  useEffect(() => { if (dragRef.current !== null) endDrag(); }, [key, endDrag]);
  const preview: PaneLayout | null = drag === null ? null : drag.drop === null ? layout : applyDrop(stored, ids, drag.key, drag.drop);
  const previewRects = preview === null ? null : leafRects(layoutTree(preview));

  // Resolve: progress per agent while it runs; a failure toasts over the grid, since a resolved pane leaves.
  const [resolving, setResolving] = useState<Record<string, string>>({});
  const [failures, setFailures] = useState<{ id: number; text: string }[]>([]);
  // A dismissed failure leaves; the keyboard goes to the next one's Dismiss, else to the focused pane's menu.
  const dismissFailure = (button: HTMLElement) => {
    const item = button.closest(".sv-failure");
    const sibling = item?.nextElementSibling ?? item?.previousElementSibling ?? null;
    const grid = button.closest(".sv-grid");
    const target = sibling?.querySelector<HTMLElement>("button") ?? grid?.querySelector<HTMLElement>(".sv-tile.focused .sv-more") ?? grid?.querySelector<HTMLElement>(".sv-tile .sv-more") ?? null;
    refocusIfLost(() => target);
  };
  const failureSeq = useRef(0);
  const onResolve = useCallback((tile: SuperviseTile, plan: ResolvePlan) => {
    const agent = tile.agent as QueueAgent;
    const agentId = agent.agent_id;
    const name = agentTitle(agent, taskContext(tile.task));
    setResolving((current) => ({ ...current, [agentId]: plan.progress }));
    void describeResolve(plan, tile.task, agent, resolveSteps(bridge, model), name).then((failure) => {
      setResolving((current) => {
        const rest = { ...current };
        delete rest[agentId];
        return rest;
      });
      if (failure !== null) {
        failureSeq.current += 1;
        const id = failureSeq.current;
        setFailures((current) => [...current.slice(-2), { id, text: failure }]);
      }
    });
  }, [bridge, model]);

  // With nothing running, handing work off is the next step, so the composer is the screen. A reload of
  // the same project's list (a lost connection) keeps it, with what the user has typed.
  const [startShownFor, setStartShownFor] = useState<string | null | undefined>(undefined); // the project's ID; undefined: not shown
  const starting = screen.tiles.length === 0 && !searching && screen.level === "tasks"
    && (list.phase === "ready" || startShownFor === list.selectedProjectId);
  const startFor = starting ? list.selectedProjectId : undefined;
  if (startShownFor !== startFor) setStartShownFor(startFor);
  const [wizard, setWizard] = useState(false);

  const preset = layout.preset;
  const gridId = useId();

  return (
    <div className="sv">
      {/* The row appears once the agents fill more than one page: then its tabs and search find
          what is off screen. On one page every agent is already in view, and ⌘K still finds them.
          Every page shows in the one grid, so the tabs control it and there is no panel per tab;
          a page mounts its terminals, so Enter or Space turns to the focused tab (manual). */}
      {screen.tabs.length > 1 || wb.superviseSearch.query !== "" ? (
        <Tabs className="sv-tab-row" activationMode="manual" value={String(screen.page)} onValueChange={(page) => controller.supervisePage(Number(page))}>
          <AgentSearch query={wb.superviseSearch.query} onQuery={(query) => controller.superviseQuery(query)} />
          {screen.tabs.length > 1 ? (
            <TabList className="sv-tabs" aria-label={`${levelNoun} pages`}>
              {screen.tabs.map((tab) => (
                <Tab key={tab.index} value={String(tab.index)} aria-controls={gridId}>
                  {tab.label}
                  {/* The dot is read as words, so a screen reader hears which page has an agent waiting. */}
                  {tab.attention ? <StatusDot tone={uiTone(tab.attentionTone ?? "needs-you")} label={`, ${dotTitle(tab.attentionTone)}`} /> : null}
                </Tab>
              ))}
            </TabList>
          ) : null}
        </Tabs>
      ) : null}
      {screen.tiles.length === 0 ? (
        starting ? <StartWork bridge={bridge} model={model} list={list} onNewProject={() => setWizard(true)} /> : (
        <div className="sv-empty">
          {list.phase === "loading" || list.phase === "idle" ? <p>Loading tasks…</p>
            : list.phase === "failed" && !searching ? <><p className="muted">Kairos could not load your tasks.</p><Button onClick={() => void model.load()}>Retry</Button></> : (
            <>
              <p>{searching ? "No agents match your search." : "No task has agents yet."}</p>
              <p className="muted">{searching ? "Try another keyword or work state, or clear search to show all agents." : "Start an agent from a task in the queue; its terminal appears here beside the others."}</p>
            </>
          )}
        </div>)
      ) : (
        <div className={`sv-grid${drag !== null ? " dragging" : ""}`} data-layout={preset} id={gridId}>
          <div className="sv-stage" ref={stage}>
            {screen.tiles.map((tile) => (
              // Keyed by agent and never re-parented: a moved pane and the lead's
              // terminal opening its task keep their view (no reattach, no lease churn).
              <Tile key={tile.agent.agent_id} bridge={bridge} model={model} tile={tile} level={screen.level} focused={wb.focusAgentId === tile.agent.agent_id}
                orchestrator={looking !== null && lookedAt(tile, screen.level, looking) ? looking.color : null}
                stale={list.stale} now={now} place={screen.zoomed ? FULL : rects.get(tile.key) ?? FULL} canDrag={ids.length > 1} dragging={drag?.key === tile.key} drag={handlers}
                resolving={resolving[tile.agent.agent_id] ?? null} onResolve={onResolve}
                onOpenTask={onOpenTask} zoomed={screen.zoomed} onZoom={onZoom} onUnzoom={onUnzoom} onFocusAgent={onFocusAgent} keyboard={wb.superviseKeyboard?.agentId === tile.agent.agent_id ? wb.superviseKeyboard : null} onTerminalHandle={onTerminalHandle} visible={props.visible !== false} />
            ))}
            {previewRects !== null && drag !== null ? (
              <div className="sv-preview" aria-hidden="true">
                {ids.map((id) => (
                  <div key={id} className={`sv-preview-box${id === drag.key ? " landing" : ""}`} style={placeStyle(previewRects.get(id) ?? FULL)}>
                    <span className="sv-preview-label">{titleOf(id)}</span>
                  </div>
                ))}
              </div>
            ) : null}
            {drag !== null ? (
              <>
                {/* Near the top the pointer and its ghost would cover the caption, so it moves to the bottom. */}
                <div className={`sv-drop-caption${(drag.drop?.kind === "side" && drag.drop.side === "top") || (drag.drop?.kind === "corner" && drag.drop.corner.startsWith("top")) ? " at-bottom" : ""}`} role="status">
                  {dropCaption(drag.drop, titleOf)}
                </div>
                <div className="sv-ghost" ref={ghost} aria-hidden="true">{titleOf(drag.key)}</div>
              </>
            ) : null}
            {/* A resolved pane leaves, so its failure shows over the grid until dismissed (no extra bar, KAI-123). */}
            {failures.length > 0 ? (
              <div className="sv-failures" role="status">
                {failures.map((failure) => (
                  <div key={failure.id} className="sv-failure">
                    <span>{failure.text}</span>
                    <Button variant="link" onClick={(e) => { dismissFailure(e.currentTarget); setFailures((current) => current.filter((f) => f.id !== failure.id)); }}>Dismiss</Button>
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        </div>
      )}
      {/* Beside the screen, not in it: the project exists before the wizard's last step, and the
          switch to the composer must not close it. */}
      {wizard ? <ProjectWizard bridge={bridge} model={model} onClose={() => setWizard(false)} /> : null}
    </div>
  );
}
