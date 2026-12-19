// KAI-240: why messages do not reach an agent, in kairosd's own sentences: a person's unsent text holds
// them back (`messages_waiting`), or the agent runs without Kairos's hooks (`hooks_off`). One component
// for the agent pane, Supervise's panes and the phone. Only agent.get carries the two fields, so a view
// built from task rows reads them with useAgentNotices.
import { useEffect, useState, type ReactNode } from "react";
import type { AgentView } from "@kairos/ksp/ksp";
import { eventMeaning, type ListModel } from "./load.js";
import { Banner, Button } from "./ui/index.js";

export type Notices = Pick<AgentView, "messages_waiting" | "hooks_off">;

/** kairosd's sentence with its `command` shown as code, which can be selected and copied. */
const withCommand = (text: string) => text.split("`").map((part, i) => (i % 2 === 1 ? <code key={i} className="agent-notice-command">{part}</code> : part));

/**
 * Each notice once: its tone (both ask the user to act; an agent that gets no messages at all is a
 * failure), its text, and the attribute that names it.
 */
function noticeList(agent: Notices): { key: string; tone: "warning" | "danger"; text: ReactNode; data: Record<string, string | number> }[] {
  const { messages_waiting: waiting, hooks_off: off } = agent;
  return [
    ...(waiting === undefined ? [] : [{ key: "waiting", tone: "warning" as const, text: waiting.text, data: { "data-messages-waiting": waiting.count } }]),
    ...(off === undefined ? [] : [{ key: "hooks", tone: off.messages === "none" ? "danger" as const : "warning" as const, text: withCommand(off.text), data: { "data-hooks-off": off.messages } }]),
  ];
}

/** The notices in full, as banners. */
export function AgentNotices({ agent }: { agent: Notices }) {
  return <>{noticeList(agent).map((n) => <Banner key={n.key} tone={n.tone} role="status" {...n.data}>{n.text}</Banner>)}</>;
}

/** The same notices as one line each, laid over a terminal's top edge (TerminalView `over`); More shows all of it. */
export function AgentNoticeLines({ agent }: { agent: Notices }) {
  const [open, setOpen] = useState(false);
  const list = noticeList(agent);
  if (list.length === 0) return null;
  return (
    <div className={`agent-notice-lines${open ? " open" : ""}`}>
      <div className="agent-notice-texts">
        {list.map((n) => <p key={n.key} className={`agent-notice-line tone-${n.tone}`} role="status" {...n.data}>{n.text}</p>)}
      </div>
      <Button variant="link" size="sm" aria-expanded={open} aria-label={open ? "Show less of this notice" : "Show all of this notice"} onClick={(e) => { e.stopPropagation(); setOpen(!open); }}>{open ? "Less" : "More"}</Button>
    </div>
  );
}

/** A few words for a place with no room for a sentence (the phone's session grid). */
export function noticeWords(agent: Notices): string[] {
  const { messages_waiting: waiting, hooks_off: off } = agent;
  return [
    ...(waiting === undefined ? [] : [waiting.count === 1 ? "message waiting" : `${waiting.count} messages waiting`]),
    ...(off === undefined ? [] : [off.messages === "none" ? "gets no messages" : "messages may wait"]),
  ];
}

const NONE: Notices = {};
/** Events come in bursts; one read answers them all. */
const READ_AFTER_MS = 200;

/** Reads the notices of an agent with a live terminal, again after each event about it or its task's schedules. */
export function useAgentNotices(loads: ListModel, agent: Pick<AgentView, "agent_id" | "task_id" | "runtime">): Notices {
  const { agent_id: agentId, task_id: taskId, runtime } = agent;
  const key = runtime === null ? null : `${agentId}/${runtime.session_id}/${runtime.runtime_epoch}`;
  const [found, setFound] = useState<{ key: string; notices: Notices } | null>(null);
  useEffect(() => {
    if (key === null) return;
    let gone = false, reading = false, again = false, loadId: string | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const read = async () => {
      if (reading) { again = true; return; }
      reading = true;
      try {
        const { agent: view } = await loads.read("agent.get", { agent_id: agentId }) as unknown as { agent: AgentView };
        const { messages_waiting, hooks_off } = view;
        if (!gone) setFound({ key, notices: { ...(messages_waiting === undefined ? {} : { messages_waiting }), ...(hooks_off === undefined ? {} : { hooks_off }) } });
      } catch {
        // The last answer stays; the next event or load reads again.
      } finally {
        reading = false;
        if (again && !gone) { again = false; soon(); }
      }
    };
    const soon = () => { timer ??= setTimeout(() => { timer = null; void read(); }, READ_AFTER_MS); };
    const offs = [
      loads.onEvent((msg) => {
        const { type, body, payload } = eventMeaning(msg);
        if (payload["agent_id"] === agentId || body["aggregate_id"] === agentId || (type === "schedule.updated" && payload["task_id"] === taskId)) soon();
      }),
      loads.subscribe((state) => {
        if (state.loadId === loadId) return;
        loadId = state.loadId;
        if (loadId !== null) soon();
      }),
    ];
    return () => { gone = true; if (timer !== null) clearTimeout(timer); for (const off of offs) off(); };
  }, [loads, agentId, taskId, key]);
  return found !== null && found.key === key ? found.notices : NONE;
}
