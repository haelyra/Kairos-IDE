// M15 section 6: the agent header over the terminal view. Mobile counterpart:
// mobile/AgentScreen.tsx (mobile/parity.ts) wraps this pane; keep both working. Identity, stage,
// the shared formatStatus line with source and age ticking once a second,
// open attention records with Answer (the terminal) and Dismiss, the latest completion, daemon
// state, and the actions of section 6.3 under the command rule (section 6.5).
// The header re-reads agent.get and task.get after every load restart
// (section 6.4). Status changes never move keyboard focus (section 6.6).
import { useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import type { AttentionRecord, StatusView } from "@kairos/ksp/ksp";
import { attentionRecordWord, attentionTone, formatStateAge, formatStatus, joinDisplayParts, statusTone } from "@kairos/domain/format-status";
import { agentSummary } from "@kairos/domain/notifications";
import type { KairosBridge } from "./bridge.js";
import { runCommand, type CommandPhase } from "./commands.js";
import { useNow } from "./hooks.js";
import { sendFeedback, StatusMarkerPopover } from "./StatusMarker.js";
import { AgentNotices } from "./agent-notices.js";
import { EllipsisIcon } from "lucide-react";
import type { TerminalViewHandle } from "./TerminalView.js";
import { AgentModel } from "./agent-state.js";
import { completionLabel } from "./completion.js";
import { fieldLabel, relaunchFlags, relaunchPlan, relaunchRuntime, rememberField, rememberedField } from "./launch-options.js";
import type { ListModel } from "./load.js";
import { useMarkViewed } from "./viewed.js";
import { endCauseText, loadEndCause, pausedCause, pausedText, type SessionEndCause } from "./session-end-cause.js";
import { RUN_WORD, resumableRuntime, runAgent, runControl, runFailure, useRunState } from "./agent-run.js"; // KAI-220
import { HostBadge, hostStateText, hostTagOf, ownerBlocked } from "./peer-host.js"; // KAI-193 L5
import { agentLabel, agentOwnTitle } from "./queue/agent-labels.js";
import { Badge, Banner, Button, ConfirmStrip, MenuButton, Spinner, TextInput, focusIsLost, menuGroups, refocusIfLost, type MenuItem } from "./ui/index.js";
import { useAgentActions } from "./agent-actions.js"; // KAI-335
import { resolvesHere } from "./supervise/resolve.js";
import { AgentTerminal, chatSupported } from "./chat/AgentTerminal.js"; // KAI-299
import { useChatPrefs, type AgentView } from "./chat/chat-prefs.js";
import { useChatFileLinkOpener } from "./chat/useChatFileLink.js"; // KAI-338
import { useWorkbenchIntents } from "./workbench/intents.js";
import { remoteHost } from "@kairos/domain/host";

const RESUMABLE = new Set(["sleeping", "failed", "cancelled"]);
const TERMINATE_GRACE_MS = 5_000; // M15 section 8
/** After a terminate's grace, how long to wait before the degraded-mode list re-read. */
const LIST_SETTLE_MS = 1_000;

function ActionButton(props: {
  label: string;
  /** A tooltip for what the short label leaves out. */
  title?: string;
  progressLabel: string;
  disabled?: boolean;
  variant?: "secondary" | "ghost";
  onRun: (onPhase: (p: CommandPhase) => void) => Promise<CommandPhase>;
}) {
  const [phase, setPhase] = useState<CommandPhase | null>(null);
  const locked = useRef(false);
  const busy = phase?.phase === "running" || phase?.phase === "review";
  const run = () => {
    if (locked.current) return;
    locked.current = true;
    void props.onRun(setPhase).then((result) => {
      if (result.phase !== "review") locked.current = false;
    }).catch((error: unknown) => {
      locked.current = false;
      setPhase({ phase: "failed", message: (error as Error).message });
    });
  };
  return (
    <span className="action">
      <Button size="sm" variant={props.variant ?? "secondary"} tooltip={props.title} disabled={busy || props.disabled === true} icon={phase?.phase === "running" ? <Spinner /> : undefined} onClick={run}>
        {phase?.phase === "running" ? phase.label : phase?.phase === "review" ? "Needs a human" : props.label}
      </Button>
      {phase?.phase === "failed" ? <span className="mark-error" role="alert">{phase.message}</span> : null}
    </span>
  );
}

/** KAI-099: these relaunch the installed CLI; only another command needs typing. */
const RELAUNCHES_INSTALLED_CLI: ReadonlySet<string> = new Set(["codex", "kimi", "claude", "copilot", "gemini", "antigravity", "openrouter", "grok", "opencode"]);

export function AgentPane(props: { bridge: KairosBridge; agentId: string; loads: ListModel; stateModel?: AgentModel; onTerminalHandle?: (handle: TerminalViewHandle | null) => void; visible?: boolean; active?: boolean }) {
  const { bridge, agentId } = props;
  const model = useMemo(() => props.stateModel ?? new AgentModel(props.loads, agentId), [props.stateModel, props.loads, agentId]);
  const state = useSyncExternalStore((notify) => model.subscribe(notify), () => model.current, () => model.current);
  const { vm, error } = state;
  const [markerStatus, setMarkerStatus] = useState<StatusView | null>(null);
  const pane = useRef<HTMLDivElement>(null);
  // Answer goes where the agent's prompt is: in Chat view its first answer, else the chat box; in Terminal view the terminal.
  const answer = () => {
    const chat = pane.current?.querySelector<HTMLElement>(".agent-surface.chat-on");
    const target = chat?.querySelector<HTMLElement>(".chat-ask-option:not(:disabled)") ?? chat?.querySelector<HTMLElement>(".chat-composer textarea");
    if (target != null) target.focus();
    else terminalHandle.current?.focus();
  };
  const [resumeUnavailable, setResumeUnavailable] = useState<string | null>(null);
  // Relaunch's provider field, per provider; starts from what this device last launched with.
  const [relaunchFields, setRelaunchFields] = useState<Record<string, string>>({});
  const terminalHandle = useRef<TerminalViewHandle | null>(null);
  // KAI-299: this pane's Chat or Terminal view; null follows Settings › Appearance › Agent view.
  const chatDefaults = useChatPrefs();
  const [paneView, setPaneView] = useState<AgentView | null>(null);
  // KAI-338: clickable file links in the Chat view open in Review (or prompt outside Kairos roots).
  const intents = useWorkbenchIntents();
  const fileLinks = useChatFileLinkOpener(bridge, intents, {
    agent_id: agentId,
    ...(vm?.agent.task_id !== undefined ? { task_id: vm.agent.task_id } : {}),
    ...(vm?.task.project_id !== undefined ? { project_id: vm.task.project_id } : {}),
  });
  const now = useNow();
  const status = vm?.agent.status == null ? null : state.stale ? { ...vm.agent.status, stale: true } : vm.agent.status;
  // The agent's attention records: its own, else the task's records naming it.
  const records = vm === null ? [] : vm.agent.attention ?? vm.task.attention?.filter((record) => record["agent_id"] === agentId) ?? [];
  // KAI-127: the visible, active agent panel is the agent the user is looking at.
  useMarkViewed(bridge, records, props.visible !== false && props.active === true);
  const shown = useRef(status);
  useLayoutEffect(() => { shown.current = status; });
  // Terminate, from the menu: asking (no phase), running, or failed. It belongs to the runtime it names, so
  // a pane that switches agents, or an agent that starts again, drops it.
  const [end, setEnd] = useState<{ runtime: string; phase: CommandPhase | null } | null>(null);
  const openMarker = () => { if (shown.current !== null) setMarkerStatus(structuredClone(shown.current)); };

  useEffect(() => {
    model.start();
    return () => model.dispose();
  }, [model]);

  const load = () => model.refresh();
  // KAI-335: the agent's actions, in the menu its status and its ⋯ button open.
  const actions = useAgentActions(bridge, props.loads, model, () => { void load(); });
  // The status line and ⋯ are off while an action runs, so focus can drop to the page: give it back to the menu.
  const wasResolving = useRef(false);
  useEffect(() => {
    if (actions.resolving !== null) { wasResolving.current = true; return; }
    if (!wasResolving.current) return;
    wasResolving.current = false;
    const frame = refocusIfLost(() => pane.current?.querySelector<HTMLElement>(".header [aria-haspopup='menu']:not(:disabled)"));
    return () => cancelAnimationFrame(frame);
  }, [actions.resolving]);
  const [markFailed, setMarkFailed] = useState(false);
  // Keyboard focus returns to the terminal after a mark (M15 section 6.2), unless it went somewhere on purpose.
  const focusTerminal = () => requestAnimationFrame(() => { if (focusIsLost()) terminalHandle.current?.focus(); });
  const markRight = async () => {
    if (shown.current === null) return;
    try {
      await sendFeedback(bridge, { agent_id: agentId, verdict: "right", correct: null, note: null, surface: "header", shown: shown.current });
      setMarkFailed(false);
    } catch { setMarkFailed(true); } finally { terminalHandle.current?.focus(); }
  };
  const run = useRunState(bridge, agentId);

  // KAI-156: an ended runtime may have been ended by kairosd for idle (--exit-when-idle / --exit-when-done).
  const [endCause, setEndCause] = useState<{ key: string; cause: SessionEndCause | null } | null>(null);
  // KAI-220: kairosd clears `runtime` once a session ends, so the status names the ended one.
  const endedRuntime = vm === null ? null : resumableRuntime(vm.agent);
  const endedTask = vm?.agent.task_id ?? null;
  const endedSession = endedRuntime?.session_id ?? null;
  const endedEpoch = endedRuntime?.runtime_epoch ?? null;
  const endedKey = endedSession !== null && vm?.agent.status != null && (vm.agent.status.ended != null || ["sleeping", "cancelled", "failed"].includes(vm.agent.status.state))
    ? `${endedSession}/${String(endedEpoch)}` : null;
  useEffect(() => {
    if (endedKey === null || endedTask === null || endedSession === null || endedEpoch === null) return;
    const gone = new AbortController();
    loadEndCause((type, body) => bridge.ksp.call(type, body), endedTask, { session_id: endedSession, runtime_epoch: endedEpoch })
      .then((cause) => { if (!gone.signal.aborted) setEndCause({ key: endedKey, cause }); })
      .catch(() => { /* The line is a courtesy; the status line still shows the state. */ });
    return () => { gone.abort(); };
  }, [bridge, endedKey, endedTask, endedSession, endedEpoch]);

  // ⌘⇧S opens the marker while the view has focus (M15 section 6.2).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.metaKey && e.shiftKey && e.key.toLowerCase() === "s" && e.target instanceof Node && pane.current?.contains(e.target)) {
        e.preventDefault();
        openMarker();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (error !== null && vm === null) return <div className="pane">{state.gone === true ? <div className="pane-empty">{error}</div> : <Banner tone="danger">The agent could not load: {error}</Banner>}</div>;
  if (vm === null) return <div className="pane"><div className="pane-empty">Loading…</div></div>;

  const { agent, task } = vm;
  const stage = (agent as Record<string, unknown>)["stage"] as string | undefined;
  const runtime = agent.runtime;
  const runtimeKey = runtime === null ? null : `${runtime.session_id}/${runtime.runtime_epoch}`;
  const openAttention = records.filter((r) => r["resolved_at"] == null);
  const ended = status?.ended ?? null;
  const completion = completionLabel(status, agent.latest_completion, now);
  // KAI-193 L5 (M21 section 8): another Mac's agent. Its actions go to the owner, off while it is offline.
  const host = hostTagOf(agent);
  const blocked = ownerBlocked(agent, now);

  const acknowledge = (record: AttentionRecord, onPhase: (p: CommandPhase) => void) =>
    runCommand({
      type: "attention.set",
      progressLabel: "Dismissing…",
      call: (type, body) => bridge.ksp.call(type, body),
      body: (commandId) => ({ command_id: commandId, op: "acknowledge", attention_id: record["attention_id"] }),
      onPhase: (p) => {
        onPhase(p);
        if (p.phase === "done") void load();
      },
    });

  const terminate = (onPhase: (p: CommandPhase) => void) =>
    runCommand({
      type: "session.terminate",
      progressLabel: "Terminating…",
      call: (type, body) => bridge.ksp.call(type, body),
      body: (commandId) => ({ command_id: commandId, ...runtime, grace_ms: TERMINATE_GRACE_MS }),
      onPhase: (p) => {
        onPhase(p);
        if (p.phase === "done") {
          void load();
          // Degraded mode only: the list row re-reads now and after the grace, when the ended state lands.
          props.loads.commandSucceeded(agent.task_id, TERMINATE_GRACE_MS + LIST_SETTLE_MS);
        }
      },
    });

  const resume = (onPhase: (p: CommandPhase) => void) =>
    runCommand({
      type: "session.resume",
      progressLabel: "Resuming…",
      call: (type, body) => bridge.ksp.call(type, body),
      body: (commandId) => ({ command_id: commandId, session_id: runtime?.session_id }),
      onPhase: (p) => {
        onPhase(p);
        if (p.phase === "failed" && p.message.includes("E_RESUME_NOT_AVAILABLE")) setResumeUnavailable(runtimeKey);
        if (p.phase === "done") { void load(); props.loads.commandSucceeded(agent.task_id); }
      },
    });

  // Relaunch (M15 section 6.3, aligned to M8 section 6.3): see relaunchPlan.
  // An orphaned or ended generic agent may no longer carry `runtime`, but its
  // status names the last session; session.resume reruns that session's
  // recorded argv. If kairosd refuses (E_RESUME_NOT_AVAILABLE, for example a
  // launch that never spawned), the pane falls back to the command field.
  const { runtime: resumable, key: lastRuntimeKey } = relaunchRuntime(agent, resumeUnavailable);
  const relaunchViaResume = agent.provider === "generic" && resumable !== null;
  const relaunchField = relaunchViaResume || RELAUNCHES_INSTALLED_CLI.has(agent.provider) ? "" : relaunchFields[agent.provider] ?? rememberedField(agent.provider);
  const relaunch = (onPhase: (p: CommandPhase) => void): Promise<CommandPhase> => {
    const plan = relaunchPlan({ provider: agent.provider, taskId: agent.task_id, agentId, runtime: agent.provider === "generic" ? resumable : runtime, field: relaunchField, flags: relaunchFlags(agent.provider) });
    if (!plan.ok) {
      const failed: CommandPhase = { phase: "failed", message: plan.message };
      onPhase(failed);
      return Promise.resolve(failed);
    }
    if (!plan.viaResume) rememberField(agent.provider, relaunchField);
    return runCommand({
      type: plan.type,
      progressLabel: "Relaunching…",
      call: (type, body) => bridge.ksp.call(type, body),
      body: (commandId) => plan.body(commandId, terminalHandle.current?.dimensions() ?? { cols: 80, rows: 24 }),
      onPhase: (p) => {
        onPhase(p);
        if (p.phase === "failed" && plan.viaResume && p.message.includes("E_RESUME_NOT_AVAILABLE")) setResumeUnavailable(lastRuntimeKey);
        if (p.phase === "done") { void load(); props.loads.commandSucceeded(agent.task_id); }
      },
    });
  };

  // KAI-220: Pause and Play, sharing the agent row's command.
  const control = runControl(agent, bridge, run);
  const runError = runFailure(agent, bridge, run);
  const paused = pausedCause(agent);
  const toggleRun = () => {
    if (control === null || control.busy || control.blocked !== null) return;
    void runAgent(bridge, agent, control.action, () => { void load(); props.loads.refreshTask(agent.task_id); });
  };

  const canRestart = status !== null && (RESUMABLE.has(status.state) || ended !== null);
  const cannotResume = agent.provider === "generic" || runtime === null || (runtimeKey !== null && resumeUnavailable === runtimeKey);
  const showResume = canRestart && !cannotResume && control === null;
  const showRelaunch = canRestart && (cannotResume || control?.blocked != null) && (control === null || control.blocked !== null || runError !== null);

  const ending = end !== null && end.runtime === runtimeKey ? end : null;
  const endBusy = ending?.phase?.phase === "running" || ending?.phase?.phase === "review";
  const canEnd = runtime !== null && ended === null;
  const runEnd = () => {
    if (runtimeKey === null) return;
    const settle = (phase: CommandPhase) => setEnd((was) => was?.runtime !== runtimeKey ? was : phase.phase === "done" ? null : { runtime: runtimeKey, phase });
    void terminate(settle).catch((error: unknown) => settle({ phase: "failed", message: (error as Error).message }));
  };

  const chatView = runtime !== null && chatSupported(agent.provider);
  const menuItems = (): MenuItem[] => menuGroups(
    actions.items(control, toggleRun, now),
    status === null ? [] : [
      { label: "Status wrong?", onSelect: openMarker },
      { label: "Status is right", onSelect: () => void markRight() },
    ],
    // KAI-299: this pane's Chat or Terminal view (Settings › Appearance › Agent view sets the default).
    !chatView ? [] : [
      { kind: "section", label: "View" },
      { kind: "radio", group: "view", label: "Chat", checked: (paneView ?? chatDefaults.view) === "chat", onSelect: () => setPaneView("chat") },
      { kind: "radio", group: "view", label: "Terminal", checked: (paneView ?? chatDefaults.view) === "terminal", onSelect: () => setPaneView("terminal") },
    ],
    !canEnd || runtimeKey === null ? [] : [{ label: "Terminate session…", danger: true, disabled: endBusy, onSelect: () => { actions.keep(); setEnd({ runtime: runtimeKey, phase: null }); } }],
  );
  // The status line opens the menu when there is a status or something to do; ⋯ also when there is only the view.
  const hasActions = status !== null || resolvesHere(bridge, agent) || control !== null || canEnd;
  const { resolving } = actions;

  const ownTitle = agentOwnTitle(agent); // for the screen-reader heading; the tab shows it
  const endText = endCause !== null && endCause.key === endedKey ? endCauseText(endCause.cause) : null;
  const statusText = resolving ?? (ending?.phase?.phase === "running" ? ending.phase.label : ending?.phase?.phase === "review" ? "Needs a human" : null) ?? control?.note ?? (paused !== null ? pausedText(paused, now) : status === null ? "status unknown" : formatStateAge(status, now, records));
  // Looks like text: the status itself opens the agent's menu, by a click or a right-click.
  const statusLine = !hasActions || (status === null && host !== null) ? null : (
    <MenuButton variant="text" contextMenu className={`status-line tone-${statusTone(status, records)}`} ariaLabel={`${statusText}. Agent options`} disabled={resolving !== null}
      title={`${status === null ? statusText : formatStatus(status, now, undefined, records)}\nClick for this agent's options`} items={menuItems} label={statusText} />
  );

  return (
    <div className="pane" ref={pane}>
      <AgentNotices agent={ended === null ? agent : agent.messages_waiting === undefined ? {} : { messages_waiting: agent.messages_waiting }} />
      {error !== null ? <Banner role="alert" tone="danger">Header refresh failed: {error}</Banner> : null}
      <div className="header">
        <div className="header-top">
          {/* The task is in the window's top bar and the agent on this pane's tab (or the picker above it),
              so the header shows neither again: it starts with the agent's CLI and model, then its state.
              Screen readers still get a heading that names both. */}
          <div className="header-title">
            <h2 className="ui-visually-hidden">{joinDisplayParts([ownTitle ?? agentLabel(agent), task.title])}</h2>
            <span className="header-cli">{agentLabel(agent)}</span>
            {statusLine === null ? (host !== null
              ? <span className="muted">{hostStateText(host, now) === null ? `no state from ${host.label} yet` : `last reported: ${hostStateText(host, now)}`}</span>
              : <span className="muted">status unknown</span>) : null}
            {statusLine !== null || markerStatus !== null ? (
              // The marker opens below the status line it corrects.
              <span className="status-line-wrap">
                {statusLine}
                {markerStatus !== null ? (
                  <StatusMarkerPopover
                    bridge={bridge}
                    agentId={agentId}
                    surface="header"
                    shown={markerStatus}
                    onClose={() => {
                      setMarkerStatus(null);
                      focusTerminal();
                    }}
                  />
                ) : null}
              </span>
            ) : null}
            {stage !== undefined ? <Badge>{stage}</Badge> : null}
            {host !== null ? <HostBadge tag={host} now={now} /> : null}
            {endText !== null ? <span className="muted" data-end-cause={endCause?.cause?.reason}>{endText}</span> : null}
            {completion !== null ? <span className="muted">{completion.text}</span> : null}
          </div>
          <div className="header-actions">
            {/* A button only for a next step (Play, Restart, Resume, Relaunch); Pause and Terminate are in the menu. */}
            {control !== null && control.action !== "pause" ? (
              <span className="action">
                <Button size="sm" disabled={control.busy || control.blocked !== null} aria-busy={control.busy} tooltip={control.title} icon={control.busy ? <Spinner /> : undefined} onClick={toggleRun}>
                  {control.busy ? control.label : RUN_WORD[control.action]}
                </Button>
                {control.blocked !== null ? <span className="muted">{control.blocked}</span> : null}
              </span>
            ) : null}
            {runError !== null ? <span className="mark-error" role="alert">{runError}</span> : null}
            {showResume ? <ActionButton label="Resume" progressLabel="Resuming…" onRun={resume} /> : null}
            {showRelaunch ? (
              <span className="action">
                <ActionButton label="Relaunch" title="Start it again in a fresh conversation" progressLabel="Relaunching…" onRun={relaunch} />
                {relaunchViaResume || RELAUNCHES_INSTALLED_CLI.has(agent.provider) ? null : (
                  <TextInput className="launch-field" aria-label={fieldLabel(agent.provider)} title={fieldLabel(agent.provider)} placeholder={fieldLabel(agent.provider)}
                    value={relaunchField} spellCheck={false}
                    onChange={(e) => { const value = e.target.value; setRelaunchFields((fields) => ({ ...fields, [agent.provider]: value })); }} />
                )}
                {agent.provider === "generic" ? <span className="muted">no conversation continuity</span> : null}
              </span>
            ) : null}
          </div>
          {/* The agent's menu; in a narrow pane it moves up to the title's row (app.css). */}
          {hasActions || chatView ? (
            <MenuButton variant="ghost" size="sm" iconOnly align="end" ariaLabel="Agent options" title="Agent options" label={<EllipsisIcon />} disabled={resolving !== null} items={menuItems} />
          ) : null}
        </div>
        {actions.pending !== null ? (
          <ConfirmStrip message={actions.pending.confirm} action={actions.pending.label} danger={actions.pending.danger} onKeep={actions.keep} onConfirm={actions.confirm} />
        ) : null}
        {ending !== null && ending.phase === null && canEnd && actions.pending === null ? (
          <ConfirmStrip message="Terminate this session? The agent stays in the task, and you can start it again." action="Terminate" danger onKeep={() => setEnd(null)} onConfirm={runEnd} />
        ) : null}
        {ending?.phase?.phase === "failed" ? (
          <div className="row">
            <span className="mark-error" role="alert">{ending.phase.message}</span>
            <Button variant="link" onClick={() => setEnd(null)}>Dismiss</Button>
          </div>
        ) : null}
        {actions.error !== null ? (
          <div className="row">
            <span className="mark-error" role="alert">{actions.error}</span>
            <Button variant="link" onClick={actions.clearError}>Dismiss</Button>
          </div>
        ) : null}
        {markFailed ? <div className="row"><span className="mark-error" role="alert">Mark not saved</span></div> : null}
        {openAttention.map((record) => (
          <div className={`attention-item tone-${attentionTone(record)}`} key={String(record["attention_id"])}>
            {/* The status line above already says the state, so the row gives the agent's own words; the word only when it has none. */}
            {agentSummary(record) !== null ? <span className="attention-summary">{agentSummary(record)}</span> : <span className="attention-word">{attentionRecordWord(record)}</span>}
            {/* The agent waits in its terminal, so answering is typing there; Dismiss only clears the notice. */}
            <span className="attention-actions">
              {runtime !== null ? <Button size="sm" variant="primary" tooltip="Go to the agent's prompt" onClick={answer}>Answer</Button> : null}
              <ActionButton variant="ghost" label={record["acknowledged_at"] == null ? "Dismiss" : "Dismissed"} title="Clear this notice. The agent keeps waiting for an answer." disabled={record["acknowledged_at"] != null || blocked !== null} progressLabel="Dismissing…" onRun={(onPhase) => acknowledge(record, onPhase)} />
            </span>
            {blocked !== null ? <span className="muted">{blocked}</span> : null}
          </div>
        ))}
      </div>
      {runtime !== null ? (
        <AgentTerminal
          provider={agent.provider}
          view={paneView ?? chatDefaults.view}
          busy={status !== null && statusTone(status, records) === "working"}
          bridge={bridge}
          viewKey={runtime}
          visible={props.visible !== false}
          onExit={() => { void load(); }}
          onOpenFileLink={fileLinks.onOpenFileLink}
          fileLinkNotice={fileLinks.fileLinkNotice}
          onShowTerminal={() => setPaneView("terminal")}
          handleRef={(h) => {
            terminalHandle.current = h;
            props.onTerminalHandle?.(h);
          }}
        />
      ) : host !== null ? (
        <div className="pane-empty fq-host-note">{blocked ?? `This agent runs on ${host.label}. Its terminal opens on ${host.label}; this ${remoteHost()} shows the state ${host.label} last sent.`}</div>
      ) : (
        <div className="pane-empty">{status !== null ? formatStateAge(status, now, records) : "No runtime"}</div>
      )}
    </div>
  );
}
