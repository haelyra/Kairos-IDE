// A task in the queue. One layout, built for scanning many tasks at once: the status circle,
// the title (double-click renames), one quiet meta line (key, and priority when it is not medium;
// the circle's fill shows status), then the task's agents, whose state is what asks for attention.
// The selected card adds its summary and actions (New agent, Files); the rest is in the ⋯ menu.
// KAI-172: archived agents (sleeping or cancelled for a while, or resolved) fold away.
// Every action uses IDs (M16-C1). Mutations go through
// task.update with the revision the user saw (task-commands.ts).
import { EllipsisIcon, FileDiffIcon, FolderIcon, PinIcon } from "lucide-react";
import { useLayoutEffect, useRef, useState, type DragEvent, type MouseEvent as ReactMouseEvent } from "react";
import { attentionCounts } from "@kairos/domain/format-status";
import type { KairosBridge } from "../bridge.js";
import type { ListModel } from "../load.js";
import type { QueueTask, TaskChanges } from "../api/tasks.js";
import type { WorkbenchIntents } from "../workbench/intents.js";
import { AgentRow, agentTitle } from "./AgentRow.js";
import { useNow } from "../hooks.js";
import { isArchivedAgent } from "../supervise/model.js";
import { useViewPrefs } from "../shell/view-prefs.js";
import { Button, ConfirmStrip, ContextMenuArea, FormActions, MenuButton, lastInputWasPointer, refocusIfLost, TextArea, TextInput, useFocusAfterEdit, type MenuItem } from "../ui/index.js";
import { DependenciesSheet, LinkStepSheet, StepChip, WaitsOnLine, type CardDevelopment } from "../development/queue-hooks.js"; // KAI-110 lane 4
import { NewAgentTrigger } from "./NewAgentButton.js";
import { NewAgentSheet } from "./Sheets.js";
import type { TaskPromptDraft } from "./task-drafts.js";
import { NoticeList, markTaskNoticesViewed, openNotices } from "./NoticeList.js"; // KAI-156
import type { Placement } from "./order-key.js";
import { formatCreatedDate, formatTimestamp, OPEN_STATUSES, PRIORITIES, priorityLabel, statusLabel, SUMMARY_PLACEHOLDER, taskHandle, taskPriority } from "./queue-view.js";
import { uuidV7Time } from "./agent-labels.js";
import { resumeRevision, useTaskUpdate } from "./task-commands.js";
import { TaskStatusGlyph } from "./glyphs.js";
import { composing } from "../commands/keyboard.js";

export const DRAG_TYPE = "application/x-kairos-task";

export type CardDrag = {
  enabled: boolean;
  hint: "before" | "after" | null;
  onStart: (taskId: string) => void;
  onOver: (taskId: string, position: "before" | "after") => void;
  /** movedId comes from the drag's dataTransfer, so a drop never depends on a pending state update. */
  onDrop: (targetId: string, position: "before" | "after", movedId: string) => void;
  onEnd: () => void;
};

export type CardMove = {
  /** The order_key for a placement, or null when the task is already there. Throws OrderKeyError. */
  keyFor: (placement: Placement) => string | null;
  prevId: string | null;
  nextId: string | null;
};

/**
 * A click that picks the card: on its head (status, title, key and meta line), not on a control there
 * (⋯), not in an edit or its conflict note, and not in a menu or sheet it opened, whose clicks React
 * passes up through the portal. The summary, actions, agents and confirm strips are not picks.
 */
function picksCard(event: ReactMouseEvent<HTMLElement>): boolean {
  const target = event.target instanceof Element ? event.target : null;
  if (target === null || !event.currentTarget.contains(target)) return false;
  if (target.closest(".fq-card-head") === null || target.closest(".fq-conflict-note") !== null) return false;
  const control = target.closest("button, a, input, textarea, select, [role=menuitem], [contenteditable]");
  return control === null || control.classList.contains("fq-title");
}

export function TaskCard(props: {
  bridge: KairosBridge;
  model: ListModel;
  task: QueueTask;
  intents: WorkbenchIntents;
  selectedAgentId: string | null;
  stale: boolean;
  closed?: boolean;
  /** The task the Inspector shows; styling only. */
  selected?: boolean;
  /** Keeps a card that just lost the selection open (summary, actions), so cards below it hold still. */
  lingers?: boolean;
  /** A user click anywhere on the card selects it for the Inspector. Never called by events. */
  /** pick: the click landed on the card itself, not on a control in it or a menu or sheet it opened. */
  onSelect?: (pick: boolean) => void;
  drag?: CardDrag;
  move?: CardMove;
  dimensions?: (() => { cols: number; rows: number }) | undefined;
  /** KAI-110 lane 4: the project's enabled development process (step chip, Waits on, Link to step…, Dependencies…). */
  development?: CardDevelopment | null;
  /** KAI-114 (phone): false hides "Open workspace files", which the phone cannot open yet. */
  workspaceFiles?: boolean;
  /** KAI-114 (phone): shown in place of New Agent when this device may not launch (the access reason). */
  newAgentNote?: string | null;
  /** KAI-187: the task's project, named while All shows every project's tasks; null or absent shows none. */
  projectName?: string | null;
  /** Completing or archiving moves the card out of the list; the rail offers to undo it. */
  onLeft?: (left: { task: QueueTask; word: string; undo: TaskChanges }) => void;
}) {
  const { task, intents } = props;
  const closed = props.closed === true;
  const { update, busy, message, setMessage } = useTaskUpdate(props.bridge, props.model, task);
  // KAI-231: Settings can hide notices; a hidden one is never marked viewed, so it does not auto-clear unseen.
  const { taskNotices } = useViewPrefs();
  const markNoticesViewed = () => { if (taskNotices) markTaskNoticesViewed(props.bridge, task); };
  const selected = props.selected === true;
  const open = selected || props.lingers === true;
  const [summaryOpen, setSummaryOpen] = useState(false);
  const [showArchived, setShowArchived] = useState(false);
  const [detailsOpen, setDetailsOpen] = useState(false);
  const [editingTitle, setEditingTitle] = useState<string | null>(null);
  const [editingSummary, setEditingSummary] = useState<string | null>(null);
  const [confirmCancel, setConfirmCancel] = useState(false);
  const [devSheet, setDevSheet] = useState<null | "link" | "dependencies">(null);
  // The New agent sheet lives on the card, not in its button: the button shows on the selected card
  // only, and the sheet must stay open while the selection moves (a launch elsewhere opening its agent).
  const [agentSheet, setAgentSheet] = useState<{ draft: TaskPromptDraft | null } | null>(null);
  const development = props.development != null && typeof task.key === "string" && task.key !== "" ? props.development : null;
  // One commit per rename: Enter or blur saves, Escape discards, and the
  // finished mark stops a blur during unmount from saving a second time.
  const titleFinished = useRef(false);
  // Each edit sends the revision it started from, so a change made elsewhere
  // while the user types is a conflict, never silently overwritten.
  const titleRevision = useRef(task.revision);
  const summaryRevision = useRef(task.revision);
  // After a conflict the editor reopens with the user's text and the fresh
  // revision, beside the latest saved version, so nothing typed is lost and
  // saving again is a deliberate choice.
  const [titleConflict, setTitleConflict] = useState(false);
  const [summaryConflict, setSummaryConflict] = useState(false);
  // A closed rename or summary editor gives focus back to the card's title, so j/k keep working.
  const cardRef = useRef<HTMLDivElement>(null);
  const titleRef = useRef<HTMLButtonElement>(null);
  const cardTitle = () => titleRef.current;
  useFocusAfterEdit(editingTitle !== null || editingSummary !== null, cardTitle);
  const beginRename = () => { titleFinished.current = false; titleRevision.current = task.revision; setTitleConflict(false); setEditingTitle(task.title); };
  const beginSummaryEdit = () => { summaryRevision.current = task.revision; setSummaryConflict(false); setEditingSummary(summary); };
  const priority = taskPriority(task);
  const handle = taskHandle(task);
  const agents = task.agents ?? [];
  // KAI-172: archived agents fold away. A minute's tick lets the auto-archive grace end on time;
  // the selected agent always stays in the list, so opening an archived one never hides it.
  const now = useNow(60_000);
  const archivedAgents = agents.filter((a) => a.agent_id !== props.selectedAgentId && isArchivedAgent(a, now));
  const activeAgents = archivedAgents.length === 0 ? agents : agents.filter((a) => !archivedAgents.includes(a));
  const listedAgents = showArchived ? agents : activeAgents;
  const summary = task.summary ?? "";
  // KAI-104: a lone agent takes the task's title and summary as its own label and scope.
  const agentContext = { title: task.title, agentCount: agents.length };
  // The brief shows three lines, so selecting a task with j/k moves the rows below it little. More
  // appears only when the text runs past them, measured as the rail's width changes.
  const summaryRef = useRef<HTMLParagraphElement>(null);
  const [summaryOverflows, setSummaryOverflows] = useState(false);
  // The summary's <p> unmounts while it is edited: measure again when it comes back.
  const summaryShown = editingSummary === null;
  useLayoutEffect(() => {
    const el = summaryRef.current;
    if (el === null || summaryOpen) return;
    const measure = () => setSummaryOverflows(el.scrollHeight > el.clientHeight + 1);
    measure();
    if (typeof ResizeObserver !== "function") return;
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [summary, summaryOpen, open, summaryShown]);
  const editing = editingTitle !== null || editingSummary !== null;

  const saveTitle = async () => {
    if (titleFinished.current) return;
    titleFinished.current = true;
    const next = (editingTitle ?? "").trim();
    setEditingTitle(null);
    setTitleConflict(false);
    if (next === "" || next === task.title) return;
    const outcome = await update({ title: next }, "Renaming…", titleRevision.current);
    if (outcome.ok) return;
    // Busy (nothing sent) or a conflict: keep the user's text open, not dropped.
    const resume = resumeRevision(outcome, task.revision);
    if (outcome.busy === true || resume !== null) {
      if (resume !== null) { titleRevision.current = resume; setTitleConflict(true); setMessage(null); }
      titleFinished.current = false;
      setEditingTitle(next);
    }
  };
  const saveSummary = async () => {
    const next = (editingSummary ?? "").trim();
    setEditingSummary(null);
    setSummaryConflict(false);
    if (next === summary.trim()) return;
    const outcome = await update({ summary: next === "" ? null : next }, "Saving summary…", summaryRevision.current);
    if (outcome.ok) return;
    const resume = resumeRevision(outcome, task.revision);
    if (outcome.busy === true || resume !== null) {
      if (resume !== null) { summaryRevision.current = resume; setSummaryConflict(true); setMessage(null); }
      setEditingSummary(next);
    }
  };
  const move = (placement: Placement) => {
    if (props.move === undefined) return;
    let key: string | null;
    try { key = props.move.keyFor(placement); } catch (error) { setMessage((error as Error).message); return; }
    if (key === null) return;
    void update({ order_key: key }, "Moving…").then((outcome) => {
      // Moving the card's node down the list takes focus with it: the keyboard stays on this card.
      if (outcome.ok) refocusIfLost(cardTitle);
    });
  };
  const openContext = () => { markNoticesViewed(); intents.openFiles({ kind: "task", task_id: task.task_id }, `${handle} files`); };
  // Changes that can take the card out of this list. With a word and its undo they report
  // themselves, so the rail can offer Undo (its line is in the rail's footer). Focus that would
  // leave with the card (a menu or confirm strip that closed) goes to this card's title if the card
  // is still listed, else the next card's (or the previous one's), so j/k keep working.
  const leave = async (changes: TaskChanges, label: string, word?: string, undo?: TaskChanges) => {
    const card = cardRef.current;
    const sibling = (from: Element | null | undefined, step: "nextElementSibling" | "previousElementSibling"): Element | null => {
      let el = from?.[step] ?? null;
      while (el !== null && !el.classList.contains("fq-card")) el = el[step];
      return el;
    };
    const neighbor = (sibling(card, "nextElementSibling") ?? sibling(card, "previousElementSibling"))?.querySelector<HTMLElement>(".task-title") ?? null;
    const outcome = await update(changes, label);
    if (!outcome.ok) return;
    if (word !== undefined && undo !== undefined) props.onLeft?.({ task: outcome.task ?? task, word, undo });
    refocusIfLost(() => (card?.isConnected === true ? titleRef.current : neighbor?.isConnected === true ? neighbor : null), { preventScroll: true, focusVisible: !lastInputWasPointer() });
  };
  const complete = () => closed
    ? void leave({ status: "backlog" }, "Reopening…")
    : void leave({ status: "resolved" }, "Completing…", "Completed", { status: task.status });

  const priorityItems = (): MenuItem[] => PRIORITIES.map((p) => ({ kind: "radio", group: "priority", label: priorityLabel(p), checked: p === priority, onSelect: () => { if (p !== priority) void update({ priority: p }, "Saving…"); } }));
  const statusItems = (): MenuItem[] => OPEN_STATUSES.map((s) => ({ kind: "radio", group: "status", label: statusLabel(s), checked: s === task.status, onSelect: () => { if (s !== task.status) void update({ status: s }, "Saving…"); } }));
  const moreItems = (): MenuItem[] => {
    const archiveItem: MenuItem = task.archived === true
      ? { label: "Unarchive", onSelect: () => void leave({ archived: false }, "Unarchiving…") }
      : { label: "Archive", onSelect: () => void leave({ archived: true }, "Archiving…", "Archived", { archived: false }) };
    if (closed) {
      return [
        { label: "Reopen", onSelect: complete },
        archiveItem,
        { kind: "separator" },
        { label: "Task files", onSelect: openContext },
        { label: detailsOpen ? "Hide details" : "View details", onSelect: () => setDetailsOpen((v) => !v) },
      ];
    }
    // The common actions first; the rest in submenus, so the menu fits on one screen.
    const moves = props.move;
    const items: MenuItem[] = [
      // The card shows New agent only while selected, so the menu offers it on every open card.
      ...(props.newAgentNote == null ? [{ label: "New agent…", onSelect: () => setAgentSheet({ draft: null }) }] : []),
      { label: "Mark as complete", onSelect: complete },
      { kind: "submenu", label: "Priority", hint: priorityLabel(priority), items: priorityItems },
      { kind: "submenu", label: "Status", hint: statusLabel(task.status), items: statusItems },
      { label: task.pinned === true ? "Unpin" : "Pin to top", onSelect: () => void update({ pinned: task.pinned !== true }, task.pinned === true ? "Unpinning…" : "Pinning…") },
      { label: "Rename…", onSelect: beginRename },
      { label: "Edit summary…", onSelect: beginSummaryEdit },
      { kind: "separator" },
      { label: "Task files", onSelect: openContext },
      { label: detailsOpen ? "Hide details" : "View details", onSelect: () => setDetailsOpen((v) => !v) },
      ...(archivedAgents.length > 0 || showArchived
        ? [{ label: showArchived ? "Hide archived agents" : "Show archived agents", hint: String(archivedAgents.length), onSelect: () => setShowArchived((v) => !v) }]
        : []),
      ...(development !== null ? [
        { label: "Link to step…", onSelect: () => setDevSheet("link") },
        { label: "Dependencies…", onSelect: () => setDevSheet("dependencies") },
      ] : []),
      ...(moves !== undefined && (moves.prevId !== null || moves.nextId !== null) ? [{
        kind: "submenu" as const, label: "Move", items: (): MenuItem[] => [
          ...(moves.prevId !== null ? [
            { label: "To top", onSelect: () => move({ kind: "top" }) },
            { label: "Up", onSelect: () => move({ kind: "before", targetId: moves.prevId! }) },
          ] : []),
          ...(moves.nextId !== null ? [
            { label: "Down", onSelect: () => move({ kind: "after", targetId: moves.nextId! }) },
            { label: "To bottom", onSelect: () => move({ kind: "bottom" }) },
          ] : []),
        ],
      }] : []),
      { kind: "separator" },
      archiveItem,
      { label: "Cancel task…", danger: true, onSelect: () => setConfirmCancel(true) },
    ];
    return items;
  };

  const drag = props.drag;
  const dragProps = drag === undefined || !drag.enabled || closed ? {} : {
    draggable: !editing && busy === null,
    onDragStart: (e: DragEvent<HTMLDivElement>) => {
      e.dataTransfer.setData(DRAG_TYPE, task.task_id);
      e.dataTransfer.effectAllowed = "move";
      drag.onStart(task.task_id);
    },
    onDragOver: (e: DragEvent<HTMLDivElement>) => {
      if (!e.dataTransfer.types.includes(DRAG_TYPE)) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      const rect = e.currentTarget.getBoundingClientRect();
      drag.onOver(task.task_id, e.clientY < rect.top + rect.height / 2 ? "before" : "after");
    },
    onDrop: (e: DragEvent<HTMLDivElement>) => {
      if (!e.dataTransfer.types.includes(DRAG_TYPE)) return;
      e.preventDefault();
      const rect = e.currentTarget.getBoundingClientRect();
      drag.onDrop(task.task_id, e.clientY < rect.top + rect.height / 2 ? "before" : "after", e.dataTransfer.getData(DRAG_TYPE));
    },
    onDragEnd: () => drag.onEnd(),
  };
  // KAI-127: a finished turn the user has viewed no longer marks the card.
  // KAI-172: only the agents the card lists mark it; archived ones count while shown.
  const openAttention = listedAgents.some((a) => (a.attention ?? []).some(attentionCounts)) || (taskNotices && openNotices(task).length > 0);

  // The summary: its editor while editing, otherwise the text on the selected card only. An unselected
  // card is one title and one meta line, so a long queue can be scanned without reading.
  const summaryBlock = editingSummary !== null ? (
    <div className="fq-summary-edit">
      {summaryConflict ? (
        <div className="fq-conflict-note" role="status">
          Changed elsewhere. Latest summary: “{summary === "" ? "(empty)" : summary.length > 160 ? `${summary.slice(0, 160)}…` : summary}”. Your text is kept below: Save writes it over that change, Keep theirs discards it.
        </div>
      ) : null}
      <TextArea aria-label="Task summary" value={editingSummary} placeholder={SUMMARY_PLACEHOLDER} maxLength={2000} rows={4} autoFocus
        onChange={(e) => setEditingSummary(e.target.value)} onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); setSummaryConflict(false); setEditingSummary(null); } else if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && !composing(e.nativeEvent)) void saveSummary(); }} />
      <FormActions>
        <Button size="sm" onClick={() => { setSummaryConflict(false); setEditingSummary(null); }}>{summaryConflict ? "Keep theirs" : "Cancel"}</Button>
        <Button size="sm" variant="primary" onClick={() => void saveSummary()}>Save</Button>
      </FormActions>
    </div>
  ) : open && summary !== "" ? (
    <div className="fq-summary-wrap">
      <p ref={summaryRef} className={`fq-summary${summaryOpen ? "" : " clamped"}`} onDoubleClick={() => { if (!closed) beginSummaryEdit(); }} title={closed ? undefined : "Double-click to edit"}>{summary}</p>
      {summaryOverflows || summaryOpen ? <Button variant="link" aria-expanded={summaryOpen} onClick={() => setSummaryOpen((v) => !v)}>{summaryOpen ? "Less" : "More"}</Button> : null}
    </div>
  ) : null;

  const showPriority = priority === "high" || priority === "critical";
  const createdIso = task.created_at ?? (() => { const ms = uuidV7Time(task.task_id); return ms === null ? null : new Date(ms).toISOString(); })();
  const createdShort = formatCreatedDate(createdIso, now);
  const created = createdShort === null ? null : { short: createdShort, full: formatTimestamp(createdIso) };
  // The card's actions show on the selected card only, so an unselected task is two lines, with or
  // without agents: a queue of forty tasks would otherwise repeat New agent on every idle one.
  const showActions = !closed && open;

  return (
    <div ref={cardRef}
      className={`task fq-card${closed ? " closed" : ""}${drag?.hint ? ` drop-${drag.hint}` : ""}${openAttention ? " needs-attention" : ""}${busy !== null ? " busy" : ""}${selected ? " selected" : ""}`}
      data-task-id={task.task_id}
      onClickCapture={(event) => props.onSelect?.(picksCard(event))}
      {...dragProps}
    >
      {/* A right-click opens the ⋯ menu's items. Not on the agents below, whose rows have their own menu,
          nor on the summary, which is text to select. */}
      <ContextMenuArea items={moreItems} disabled={editingTitle !== null}>
      <div className="fq-card-head">
        {/* Status only: a task is accepted in Review or from the ⋯ menu, never by one stray click. */}
        <TaskStatusGlyph className="fq-check" status={task.status} label={statusLabel(task.status)} />
        <div className="fq-card-main">
          <div className="fq-card-titlerow">
            {editingTitle !== null ? (
              <TextInput className="fq-title-input" aria-label="Task title" value={editingTitle} autoFocus maxLength={200}
                onChange={(e) => setEditingTitle(e.target.value)} onBlur={() => void saveTitle()}
                onKeyDown={(e) => { if (composing(e.nativeEvent)) return; if (e.key === "Enter") void saveTitle(); else if (e.key === "Escape") { e.stopPropagation(); titleFinished.current = true; setTitleConflict(false); setEditingTitle(null); } }} />
            ) : (
              <button ref={titleRef} type="button" className="task-title fq-title" aria-current={selected ? "true" : undefined} title={closed ? task.title : "Double-click to rename"} onDoubleClick={() => { if (!closed) beginRename(); }}>{task.title}</button>
            )}
            <MenuButton variant="ghost" size="sm" iconOnly className="fq-more" align="end" ariaLabel={`Task options for ${handle}`} title="Task options" label={<EllipsisIcon />} items={moreItems} />
          </div>
          {editingTitle !== null && titleConflict ? (
            <div className="fq-conflict-note" role="status">
              Changed elsewhere. Latest title: “{task.title}”. Your text is kept above: Enter saves it over that change, Escape keeps the latest.
            </div>
          ) : null}
          <div className="fq-meta">
            <span className={`fq-key priority-${priority}`}>{handle}</span>
            {props.projectName != null ? <span className="fq-meta-item" title={`Project: ${props.projectName}`}>{props.projectName}</span> : null}
            {/* Only a priority above the default is worth a word; the ⋯ menu changes it. */}
            {showPriority ? <span className="fq-meta-item">{priorityLabel(priority)}</span> : null}
            {/* Why it stays above tasks that need the user more. */}
            {task.pinned === true ? <span className="fq-pinned" role="img" aria-label="Pinned to the top" title="Pinned to the top"><PinIcon /></span> : null}
            {/* KAI-331: the selected card says how old the task is. */}
            {open && created !== null ? <span className="fq-meta-item" title={created.full}>Created {created.short}</span> : null}
            {development !== null && !closed ? <StepChip task={task} development={development} disabled={busy !== null} /> : null}
            {busy !== null ? <span className="fq-busy">{busy}</span> : null}
          </div>
          {development !== null && !closed ? <WaitsOnLine task={task} development={development} /> : null}
        </div>
      </div>
      </ContextMenuArea>
      {summaryBlock !== null ? <div className="fq-summary-full">{summaryBlock}</div> : null}
      {confirmCancel ? (
        <ConfirmStrip className="fq-confirm" message="Cancel this task? Its agents and files stay available." action="Cancel task" danger
          onKeep={() => setConfirmCancel(false)} onConfirm={() => { setConfirmCancel(false); void leave({ status: "cancelled" }, "Cancelling…", "Cancelled", { status: task.status }); }} />
      ) : null}
      {message !== null ? <div className="fq-card-message" role="status">{message} <Button variant="link" onClick={() => { setMessage(null); refocusIfLost(cardTitle, {}); }}>Dismiss</Button></div> : null}
      {devSheet === "link" && development !== null ? <LinkStepSheet task={task} development={development} onClose={() => setDevSheet(null)} /> : null}
      {agentSheet !== null ? <NewAgentSheet bridge={props.bridge} task={task} initialDraft={agentSheet.draft} onClose={() => setAgentSheet(null)} onLaunched={(id) => intents.openAgent(id)}
        onSucceeded={() => props.model.commandSucceeded(task.task_id)} dimensions={props.dimensions} /> : null}
      {devSheet === "dependencies" && development !== null ? <DependenciesSheet task={task} development={development} onClose={() => setDevSheet(null)} /> : null}
      {/* KAI-156: an agent's notice (a question, a result) shows on its task until dismissed. */}
      {taskNotices ? <NoticeList bridge={props.bridge} task={task} intents={intents} inlineFiles={props.workspaceFiles === false} cardTitle={cardTitle} /> : null}
      {!closed && listedAgents.length > 0 ? (
        <div className="fq-agents">
          {activeAgents.map((agent) => (
            <AgentRow key={agent.agent_id} bridge={props.bridge} model={props.model} agent={agent} selected={agent.agent_id === props.selectedAgentId} stale={props.stale}
              task={agentContext} queueTask={task} onOpen={() => { markNoticesViewed(); intents.openAgent(agent.agent_id); }} />
          ))}
          {showArchived && archivedAgents.length > 0 ? (
            <div className="fq-agents-archived" aria-label="Archived agents">
              {archivedAgents.map((agent) => (
                <AgentRow key={agent.agent_id} bridge={props.bridge} model={props.model} agent={agent} selected={false} stale={props.stale}
                  task={agentContext} queueTask={task} onOpen={() => { markNoticesViewed(); intents.openAgent(agent.agent_id); }} />
              ))}
            </div>
          ) : null}
        </div>
      ) : null}
      {showActions ? (
        <div className="fq-card-actions">
          {props.newAgentNote != null ? <span className="fq-access-note">New agent: {props.newAgentNote}</span> : (
            <NewAgentTrigger task={task} onOpen={(draft) => setAgentSheet({ draft })} />
          )}
          <Button size="sm" variant="ghost" icon={<FolderIcon />} title="Open this task's plan, log and evidence" onClick={openContext}>Files</Button>
          {/* KAI-220: the way back to an agent that ended a while ago; its row has Play. */}
          {archivedAgents.length > 0 ? (
            <Button variant="link" className="fq-show-archived" aria-expanded={showArchived} onClick={() => setShowArchived((v) => !v)}>
              {showArchived ? "Hide archived" : `${archivedAgents.length} archived`}
            </Button>
          ) : null}
        </div>
      ) : null}
      {detailsOpen ? (
        <div className="fq-details">
          <dl>
            <dt>Created</dt><dd>{formatTimestamp(task.created_at)}</dd>
            <dt>Updated</dt><dd>{formatTimestamp(task.updated_at)}</dd>
          </dl>
          {agents.map((agent) => (
            <div className="fq-detail-agent" key={agent.agent_id}>
              <span>{agentTitle(agent, agentContext)}</span>
              {props.workspaceFiles !== false ? (
                <Button size="sm" variant="ghost" icon={<FolderIcon />} onClick={() => intents.openFiles({ kind: "workspace", agent_id: agent.agent_id }, `${agentTitle(agent, agentContext)} workspace`)}>Workspace files</Button>
              ) : null}
              {intents.openChanges !== undefined ? (
                <Button size="sm" variant="ghost" icon={<FileDiffIcon />} onClick={() => intents.openChanges?.(agent.agent_id)}>Review changes</Button>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}
