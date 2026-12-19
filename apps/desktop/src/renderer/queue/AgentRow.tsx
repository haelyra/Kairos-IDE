// An agent row inside a task card (M16 section 4.2): CLI glyph, title,
// stage, the KAI-104 label line (CLI · model · effort), scope, and live
// activity phrase (rules in agent-labels.ts), status pill with source and age from the shared formatter, open
// attention as count plus newest kind, completion, and the M15 status marker
// ("Status wrong?" / "Status is right", surface "sidebar"). Clicking opens the
// agent through WorkbenchIntents; attention styles the row but never selects
// or opens it (M16 section 6). KAI-296: the row's right-click and its ⋯ button
// open one menu, which for an agent of this Mac adds the Supervise pane's agent
// and task actions (Agent done, Archive agent, Complete task, …; supervise/resolve.ts).
import { createPortal } from "react-dom";
import { EllipsisIcon } from "lucide-react";
import { useRef, useState, type MouseEvent as ReactMouseEvent } from "react";
import type { AgentView, AttentionRecord, StatusView } from "@kairos/ksp/ksp";
import { attentionCounts, attentionRecordWord, attentionTone, formatStateAge, formatStatus, joinDisplayParts, leadAttention, statusTone, type StatusTone } from "@kairos/domain/format-status";
import type { KairosBridge } from "../bridge.js";
import { completionLabel, completionTone } from "../completion.js";
import { useNow } from "../hooks.js";
import { sendFeedback, StatusMarkerPopover } from "../StatusMarker.js";
import type { ListModel } from "../load.js";
import { AGENT_DESCRIPTION_MAX, AGENT_TITLE_MAX, type QueueAgent, type QueueTask } from "../api/tasks.js";
import { Button, ConfirmStrip, ContextMenuArea, MenuButton, focusIsLost, useFocusAfterEdit, type MenuItem } from "../ui/index.js";
import { otherLiveAgents, resolveFailure, resolveItems, resolveMenu, runResolve, type ResolvePlan } from "../supervise/resolve.js";
import { resolveSteps } from "../supervise/resolve-steps.js";
import { resumeRevision, runAgentUpdate } from "./task-commands.js";
import { ProviderGlyph, RunIcon, StateMark } from "./glyphs.js";
import { RUN_WORD, runAgent, runControl, runFailure, useRunState } from "../agent-run.js"; // KAI-220
import { RoleBadge, isOrchestrator, roleMenuItems, useRoleDropClass } from "../agent-role.js"; // KAI-236
import { pausedCause, pausedText } from "../session-end-cause.js";
import { HostBadge, hostStateText, hostTagOf } from "../peer-host.js"; // KAI-193 L5
import { agentDevice, runsOnText, useThisDeviceLabel } from "../device-origin.js"; // KAI-300
import { agentActivity, agentDisplayTitle, agentGlyphKey, agentLabel, agentLabelParts, agentScope, type AgentTaskContext } from "./agent-labels.js";
import { composing } from "../commands/keyboard.js";

/**
 * KAI-127: the status colors come from the shared rule in @kairos/domain (statusTone), re-exported
 * here so the compact queue and Supervise keep importing it beside the row.
 */
export { statusTone };

export type AttentionSummary = { text: string; tone: StatusTone };

/**
 * What an agent that needs you is asking, in its own words: the summary of its most urgent open
 * attention record ("Approve running pnpm run ci:quick."). Null unless the row's tone says it
 * needs the user, so a finished turn's note never reads as a request.
 */
export function agentAsk(tone: StatusTone, records: readonly AttentionRecord[] | undefined): string | null {
  if (tone !== "needs-you" && tone !== "error") return null;
  const summary = leadAttention((records ?? []).filter(attentionCounts))?.summary;
  return typeof summary === "string" && summary.trim() !== "" ? summary.trim() : null;
}

/**
 * The open-attention badge: how many records still call for the user, and the most urgent one's word
 * in the status line's words (KAI-105/KAI-118's attentionWord), so the badge never reads
 * "waiting_input" beside a pill that says "idle" — one agent, one status wording. KAI-127: a finished
 * turn the user has viewed no longer counts, and the badge takes its lead record's color (error, then
 * needs-you, then review).
 */
export function attentionSummary(records: readonly AttentionRecord[] | undefined): AttentionSummary | null {
  const counted = (records ?? []).filter(attentionCounts);
  const lead = leadAttention(counted);
  if (lead === null) return null;
  return { text: joinDisplayParts([String(counted.length), attentionRecordWord(lead)]), tone: attentionTone(lead) };
}

/**
 * The agent's main label (KAI-104): its title (KAI-091 lane 10 agent.update), else the task's
 * title when it is the task's only agent, else "<CLI> agent". A blank title counts as none.
 */
export const agentTitle = (agent: AgentView, task?: AgentTaskContext): string => agentDisplayTitle(agent, task);
/** The agent's one-line description, or null (KAI-091 lane 10). */
export const agentDescription = (agent: AgentView): string | null => {
  const description = (agent as Record<string, unknown>)["description"];
  return typeof description === "string" && description.trim() !== "" ? description : null;
};

type AgentEdit = { field: "title" | "description"; value: string; conflict: boolean };

export function AgentRow(props: {
  bridge: KairosBridge;
  agent: AgentView;
  selected: boolean;
  onOpen: () => void;
  stale?: boolean;
  /** With a model, the row offers Rename agent and Edit description (agent.update). */
  model?: ListModel | undefined;
  /** KAI-133: the condensed card's row: a state mark, the name, and one line with the status and what the agent is doing. */
  compact?: boolean | undefined;
  /** The owning task's title, summary, and agent count, for the title and scope fallbacks (KAI-104). */
  task?: AgentTaskContext | undefined;
  /** KAI-296: the owning task, which with a model adds the agent and task actions (Archive agent, Complete task, …) to the menu. */
  queueTask?: QueueTask | undefined;
}) {
  const { agent } = props;
  const named = agent as QueueAgent;
  const [edit, setEdit] = useState<AgentEdit | null>(null);
  const [editBusy, setEditBusy] = useState(false);
  const [editMessage, setEditMessage] = useState<string | null>(null);
  // The revision the edit started from (Lane 10 AgentView.revision; 0 before it lands).
  const editRevision = useRef(0);
  const finished = useRef(false);
  // KAI-193 L5: another Mac's agent (M21 section 8). Edits go to its owner as owner.agent_update,
  // so they are off while it is offline (the badge says "<Mac> offline").
  const host = hostTagOf(agent);
  const canEdit = props.model !== undefined && (host === null || host.online);
  // KAI-300: the computer the agent runs on, in the status tooltip; another Mac's agent also shows its badge.
  const device = agentDevice(agent, useThisDeviceLabel());
  const begin = (field: AgentEdit["field"]) => {
    if (!canEdit) return;
    finished.current = false;
    editRevision.current = named.revision ?? 0;
    setEditMessage(null);
    setEdit({ field, value: field === "title" ? (named.title ?? "") : (named.description ?? ""), conflict: false });
  };
  const save = async () => {
    if (edit === null || finished.current || props.model === undefined) return;
    finished.current = true;
    const value = edit.value.trim();
    setEdit(null);
    if (edit.field === "title" && value === "") return;
    const changes = edit.field === "title" ? { title: value } : { description: value === "" ? null : value };
    setEditBusy(true);
    const outcome = await runAgentUpdate(props.bridge, props.model, named, changes, editRevision.current);
    setEditBusy(false);
    if (outcome.ok) return;
    setEditMessage(outcome.message);
    const resume = resumeRevision(outcome, named.revision ?? 0);
    if (outcome.busy === true || resume !== null) {
      if (resume !== null) editRevision.current = resume;
      finished.current = false;
      setEdit({ field: edit.field, value, conflict: resume !== null });
    }
  };
  const cancel = () => { finished.current = true; setEdit(null); setEditMessage(null); };
  // A closed rename or scope editor gives focus back to the row's title, so j/k keep working.
  useFocusAfterEdit(edit !== null, () => document.querySelector<HTMLElement>(`.agent-row[data-agent-id="${CSS.escape(agent.agent_id)}"] .agent-title`));
  const now = useNow();
  const [marker, setMarker] = useState<null | { x: number; y: number; shown: StatusView }>(null);
  // The status the user saw when they opened the row's menu, and where, so "Status wrong?" judges that one.
  const opened = useRef<{ x: number; y: number; shown: StatusView } | null>(null);
  const [markError, setMarkError] = useState(false);
  const [pendingResolve, setPendingResolve] = useState<ResolvePlan | null>(null);
  const [resolving, setResolving] = useState<string | null>(null);
  const [resolveError, setResolveError] = useState<string | null>(null);
  const status = agent.status == null ? null : props.stale ? { ...agent.status, stale: true } : agent.status;
  // KAI-127: the records decide ready for review (unread) or idle (viewed) for a finished turn.
  const records = agent.attention;
  const attention = attentionSummary(records);
  const completion = completionLabel(status, agent.latest_completion, now);
  const stage = (agent as Record<string, unknown>)["stage"] as string | undefined;
  const title = agentTitle(agent, props.task);
  const [cliName, ...labelRest] = agentLabelParts(agent);
  const label = agentLabel(agent);
  const scope = agentScope(agent, props.task);
  const activity = agentActivity(agent, now, props.stale === true);
  // KAI-220: Pause while the agent is live, Play while it sleeps; the row and both menus share one command.
  const run = useRunState(props.bridge, agent.agent_id);
  const control = runControl(agent, props.bridge, run);
  const runError = runFailure(agent, props.bridge, run);
  const toggleRun = () => {
    if (control === null || control.busy || control.blocked !== null) return;
    void runAgent(props.bridge, agent, control.action, () => props.model?.refreshTask(agent.task_id)); // end_cause and runtime as they are once it answered
  };
  // Another Mac's agent shows the state its owner last sent, with its age; never a live status.
  const hostState = host === null ? null : hostStateText(host, now);
  // KAI-220: a running command and a pause name themselves; kairosd's state for a pause is the plain "sleeping".
  const paused = pausedCause(agent);
  const statusText = resolving !== null ? resolving : control?.note != null ? control.note : paused !== null ? pausedText(paused, now) : status === null ? (host === null ? "status unknown" : hostState === null ? `last state unknown (${host.label})` : `${hostState} (${host.label})`) : formatStateAge(status, now, records);
  // The source, activity, and markers stay in the tooltip (KAI-231).
  const fullStatus = status === null ? statusText : formatStatus(status, now, undefined, records);
  const tone = control?.note != null ? "idle" : statusTone(status, records);
  const ask = agentAsk(tone, records);
  // The status is a button: clicking it (or Enter) opens the "Status wrong?" form under it.
  const markStatus = (e: ReactMouseEvent<HTMLElement>) => {
    if (status === null) return;
    e.stopPropagation();
    if (marker !== null) { setMarker(null); return; } // a second click closes it
    const box = e.currentTarget.getBoundingClientRect();
    setMarker({ x: box.left, y: box.bottom + 4, shown: structuredClone(status) });
  };
  const statusPill = (title?: string) => (
    <button type="button" data-marker-trigger aria-haspopup="dialog" aria-label={`${statusText}. Mark the status wrong`} className={`status fq-status-pill tone-${tone}`} title={title} onClick={markStatus}>
      {statusText}
    </button>
  );
  const markNote = markError ? <span className="mark-error">Mark not saved</span> : null;

  // KAI-231: the provider glyph is the Pause or Play button. It shows the glyph at rest and the action
  // under the pointer, with keyboard focus, or while a command runs (queue.css), so the button takes no
  // room of its own. The wrapper also takes clicks on the disabled button, so none of them opens the agent.
  const glyph = <ProviderGlyph provider={agentGlyphKey(agent)} />;
  const agentIcon = control === null ? <span className="fq-agent-glyph">{glyph}</span> : (
    <span className="fq-agent-run-slot" onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
      <button type="button" className={`fq-agent-run${control.busy ? " busy" : ""}`} disabled={control.busy || control.blocked !== null} aria-busy={control.busy}
        aria-label={control.busy ? `${control.label} ${title}` : `${RUN_WORD[control.action]} agent ${title}`} title={control.title}
        onClick={toggleRun}>
        <span className="fq-run-glyph">{glyph}</span>
        <span className="fq-run-action"><RunIcon action={control.action} /></span>
      </button>
    </span>
  );
  const runErrorNote = runError === null ? null : <div className="fq-agent-run-error" role="alert">{runError}</div>;
  // KAI-236: the orchestrator's icon in the row's bottom right corner, the row as a place to drop it, and the role in both menus.
  const roleItems = canEdit ? roleMenuItems(props.bridge, props.model, named) : [];
  const roleBadge = <RoleBadge bridge={props.bridge} model={canEdit ? props.model : undefined} agent={named} />;
  const roleClass = `${isOrchestrator(named) ? " orchestrates" : ""}${useRoleDropClass(agent.agent_id)}`;
  // KAI-296: the Supervise pane's resolve actions, for an agent of this Mac (another Mac's session ends on its owner).
  const resolveTask = props.model !== undefined && props.queueTask !== undefined && host === null ? props.queueTask : null;
  const resolve = (plan: ResolvePlan) => {
    if (resolveTask === null || props.model === undefined) return;
    setResolveError(null);
    setResolving(plan.progress);
    void runResolve(plan, resolveTask, named, resolveSteps(props.bridge, props.model)).then((result) => {
      setResolving(null);
      if (!result.ok) setResolveError(resolveFailure(result, title));
    });
  };
  const requestResolve = (plan: ResolvePlan) => { if (plan.confirm !== null) setPendingResolve(plan); else resolve(plan); };
  const hasMenu = status !== null || canEdit || control !== null || resolveTask !== null;

  const markRight = async () => {
    if (status === null) return;
    try {
      await sendFeedback(props.bridge, { agent_id: agent.agent_id, verdict: "right", correct: null, note: null, surface: "sidebar", shown: opened.current?.shown ?? status });
      setMarkError(false);
    } catch {
      setMarkError(true);
    } finally { focusRow(); }
  };

  // The row's menu, from its ⋯ button or a right-click. "Status wrong?" opens its marker where the
  // right-click was, else under the row.
  const rowRef = useRef<HTMLDivElement>(null);
  // After the status form or "Status is right", focus stays on this row where the user acted:
  // its status, else its ⋯ button. Never the agent's terminal, where the next keys would reach the agent.
  const focusRow = () => {
    const row = rowRef.current;
    if (row === null || !row.isConnected) return;
    (row.querySelector<HTMLElement>("[data-marker-trigger]") ?? row.querySelector<HTMLElement>(".fq-more"))?.focus({ preventScroll: true });
  };
  // A Dismiss button removes itself; the keyboard stays on the row instead of starting over at the window's top.
  const dismissed = () => requestAnimationFrame(() => { if (focusIsLost()) focusRow(); });
  const markerAt = (): { x: number; y: number } => {
    if (opened.current !== null) return opened.current;
    const box = rowRef.current?.getBoundingClientRect();
    return { x: box?.left ?? 0, y: box?.bottom ?? 0 };
  };
  const editItems: MenuItem[] = canEdit ? [{ label: "Rename agent…", onSelect: () => begin("title") }, { label: "Edit scope…", onSelect: () => begin("description") }] : [];
  const statusItems: MenuItem[] = status === null ? [] : [
    { kind: "separator" },
    { label: "Status wrong?", onSelect: () => { const at = markerAt(); setMarker({ x: at.x, y: at.y, shown: opened.current?.shown ?? structuredClone(status) }); } },
    { label: "Status is right", onSelect: () => void markRight() },
  ];
  const rowMenuItems = (): MenuItem[] => resolveTask !== null && resolving === null
    ? [...resolveItems({ plans: resolveMenu(resolveTask, named, title, now), roleItems, othersLive: otherLiveAgents(resolveTask, named), control, onRun: toggleRun, onRequest: requestResolve, agentItems: editItems }), ...statusItems]
    : [
      ...(control === null ? [] : [
        { label: control.label, disabled: control.busy || control.blocked !== null, onSelect: toggleRun },
        ...(control.blocked === null ? [] : [{ kind: "note" as const, label: control.blocked }]),
      ]),
      ...editItems, ...roleItems, ...statusItems,
    ];
  // KAI-296: a resolve action that asks first, and one that failed, show under the row.
  const resolveNotes = (
    <>
      {pendingResolve !== null && pendingResolve.confirm !== null ? (
        <div className="fq-agent-confirm" onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
          <ConfirmStrip message={pendingResolve.confirm} action={pendingResolve.label} danger={pendingResolve.danger} returnTo={() => rowRef.current?.querySelector<HTMLElement>(".fq-more") ?? null}
            onKeep={() => setPendingResolve(null)} onConfirm={() => { const plan = pendingResolve; setPendingResolve(null); resolve(plan); }} />
        </div>
      ) : null}
      {resolveError !== null ? <div className="fq-agent-run-error" role="alert">{resolveError} <Button variant="link" onClick={(e) => { e.stopPropagation(); setResolveError(null); dismissed(); }}>Dismiss</Button></div> : null}
    </>
  );
  const rememberOpen = (e: ReactMouseEvent) => { opened.current = { x: e.clientX, y: e.clientY, shown: structuredClone(status ?? ({} as StatusView)) }; };
  // In a portal: the rail is a size container, which makes it the containing block of position: fixed,
  // and the floating rail sits under the toolbar, so viewport coordinates would land too low inside it.
  const popovers = marker !== null && status !== null && typeof document !== "undefined" ? createPortal(
    <div className="context-menu" style={{ left: marker.x, top: marker.y }} onClick={(event) => event.stopPropagation()}>
      <StatusMarkerPopover bridge={props.bridge} agentId={agent.agent_id} surface="sidebar" shown={marker.shown} onClose={() => { setMarker(null); focusRow(); }} />
    </div>, document.body) : null;
  const nameInput = (edit: AgentEdit) => (
    <input className="fq-agent-input" aria-label={edit.field === "title" ? "Agent name" : "Agent scope"} value={edit.value} autoFocus
      maxLength={edit.field === "title" ? AGENT_TITLE_MAX : AGENT_DESCRIPTION_MAX} placeholder={edit.field === "title" ? title : "This agent's scope in the task"}
      onClick={(e) => e.stopPropagation()} onChange={(e) => setEdit({ ...edit, value: e.target.value })} onBlur={() => void save()}
      onKeyDown={(e) => { e.stopPropagation(); if (composing(e.nativeEvent)) return; if (e.key === "Enter") void save(); else if (e.key === "Escape") cancel(); }} />
  );
  const moreMenu = (
    <MenuButton variant="ghost" size="sm" iconOnly className="fq-more" align="end" ariaLabel={`Agent options for ${title}`} title="Agent options"
      label={<EllipsisIcon />} disabled={editBusy} items={() => { opened.current = null; return rowMenuItems(); }} />
  );

  // The row inside a task card: a state mark (spinning while working, a dot when it needs you, a check
  // when it is ready for review), the agent's name, and one line saying what it is doing or waiting on.
  // Color goes only to states that ask something of the user; working stays quiet. Description edits
  // use the full row; a confirm and an error show under the name, so the row keeps its shape.
  const editNote = editMessage === null ? null : <div className="fq-card-message" role="status">{editMessage} <Button variant="link" onClick={(e) => { e.stopPropagation(); setEditMessage(null); dismissed(); }}>Dismiss</Button></div>;
  const compactRow = props.compact === true && (edit === null || (edit.field === "title" && !edit.conflict));
  if (compactRow) {
    return (
      <ContextMenuArea items={rowMenuItems} disabled={!hasMenu} onOpen={rememberOpen}>
      <div
        ref={rowRef}
        data-agent-id={agent.agent_id}
        className={`agent-row fq-agent compact tone-${tone}${roleClass}${props.selected ? " selected" : ""}${attention !== null ? " needs-attention" : ""}`}
        onClick={() => { if (edit === null) props.onOpen(); }}
      >
        <StateMark tone={tone} finished={status?.state === "completed"} />
        <div className="fq-agent-body">
          <div className="fq-agent-line">
            {edit !== null && edit.field === "title" ? nameInput(edit) : (
              // Plain rows: the agent's CLI and model, and its own scope (Edit scope…), are in the name's tooltip, not lines of their own.
              <button type="button" className="agent-title" title={[title, label, scope !== null && !scope.wholeTask ? scope.text : null, canEdit ? "Double-click to rename" : null].filter((line) => line !== null).join("\n")}
                onDoubleClick={(e) => { e.stopPropagation(); begin("title"); }}>{title}</button>
            )}
            {roleBadge}
          </div>
          <div className="fq-agent-sub" title={`${fullStatus}${activity !== null ? `\n${activity.tooltip}` : ""}\n${runsOnText(device)}\nClick the status to mark it wrong.`}>
            {statusPill()}
            {/* Another Mac's agent: where it runs is part of its status, so the name keeps the line. */}
            {host !== null ? <HostBadge tag={host} now={now} /> : null}
            {/* A reported completion is the latest news, so it takes the activity phrase's place. */}
            {completion !== null ? <span className={`fq-agent-doing${completion.attentionStyling ? ` tone-${completionTone(completion, records) ?? "idle"}` : ""}`}>{completion.text}</span>
              : activity !== null ? <span className="fq-agent-doing">{activity.text}</span> : null}
            {markNote}
          </div>
          {ask !== null ? <div className="fq-agent-ask">{ask}</div> : null}
          {runErrorNote}
          {resolveNotes}
          {editNote}
        </div>
        {/* The run button, then ⋯ last: every row's ⋯ (task and agent) shares one column at the right. */}
        {agentIcon}
        {hasMenu ? (
          <span className="fq-agent-more" onClick={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>{moreMenu}</span>
        ) : null}
        {popovers}
      </div>
      </ContextMenuArea>
    );
  }


  return (
    <ContextMenuArea items={rowMenuItems} disabled={!hasMenu} onOpen={rememberOpen}>
    <div
      ref={rowRef}
      data-agent-id={agent.agent_id}
      className={`agent-row fq-agent${roleClass}${props.selected ? " selected" : ""}${attention !== null ? " needs-attention" : ""}`}
      onClick={() => { if (edit === null) props.onOpen(); }}
    >
      {agentIcon}
      <div className="fq-agent-body">
        <div className="fq-agent-line">
          {edit !== null && edit.field === "title" ? nameInput(edit) : (
            <button type="button" className="agent-title" title={canEdit ? `${title}\nDouble-click to rename` : title} onDoubleClick={(e) => { e.stopPropagation(); begin("title"); }}>{title}</button>
          )}
          {stage !== undefined ? <span className="fq-badge stage" title={`Stage: ${stage}`}>{stage}</span> : null}
          {canEdit ? (
            <span className="fq-agent-more" onClick={(e) => e.stopPropagation()}>
              {moreMenu}
            </span>
          ) : null}
        </div>
        <div className="fq-agent-meta">
          <span className="fq-agent-label" title={label}><span className="fq-agent-cli">{cliName}</span>{labelRest.map((part) => ` · ${part}`).join("")}</span>
          {statusPill(`${fullStatus}\n${runsOnText(device)}\nStatus, source, and age. Click to mark it wrong.`)}
          {host !== null ? <HostBadge tag={host} now={now} /> : null}
          {completion !== null ? <span className={`fq-badge completion${completion.attentionStyling ? ` attention-styled tone-${completionTone(completion, records)}` : ""}`}>{completion.text}</span> : null}
          {markNote}
        </div>
        {runErrorNote}
        {resolveNotes}
        {edit !== null && edit.field === "description" ? nameInput(edit) : scope !== null ? (
          <div className={`fq-agent-desc${scope.wholeTask ? " whole-task" : ""}`} title={scope.wholeTask ? `Whole task: ${scope.text}` : scope.text}>
            {scope.wholeTask ? <span className="fq-agent-scope-tag">Whole task: </span> : null}{scope.text}
          </div>
        ) : null}
        {activity !== null ? (
          <div className={`fq-agent-activity ${activity.live ? "live" : "idle"}`} title={activity.tooltip}>
            <span className="fq-activity-dot" aria-hidden="true" />
            <span className="fq-activity-text">{activity.text}</span>
          </div>
        ) : null}
        {edit !== null && edit.conflict ? (
          <div className="fq-conflict-note" role="status">
            Changed elsewhere. Latest {edit.field === "title" ? "name" : "scope"}: “{(edit.field === "title" ? named.title : named.description) ?? "(none)"}”. Enter saves yours over it, Escape keeps the latest.
          </div>
        ) : editNote}
      </div>
      {roleBadge}
      {popovers}
    </div>
    </ContextMenuArea>
  );
}
