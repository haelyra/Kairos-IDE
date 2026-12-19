// KAI-091 lane 3 (M16, outline 3.4): the Focus Queue-style queue rail. It
// reads through ListModel (subscribe, then snapshot; no polling, M16-C4) and
// opens things only through WorkbenchIntents. Every action uses IDs, never
// labels (M16-C1). Attention styles a card or row but never selects, opens,
// scrolls to, or reorders it, and no event moves focus (M16 section 6, M14
// decision B); only user actions do.
import { ArrowLeftIcon, ListFilterIcon, PlusIcon, SearchIcon } from "lucide-react";
import { isAppProject } from "@kairos/domain/project-rules";
import { Fragment, useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import type { KairosBridge } from "../bridge.js";
import type { QueueTask, TaskChanges } from "../api/tasks.js";
import { useListState } from "../hooks.js";
import type { ListModel } from "../load.js";
import type { WorkbenchIntents } from "../workbench/intents.js";
import { centerRailCard, revealRailCard } from "./center-scroll.js";
import { OPEN_PAGES, shouldFocusScrollTop } from "./focus-scroll.js";
import { HostBanner } from "./HostBanner.js";
import { SlotsBanner } from "./SessionSlots.js";
import { Banner, Button, MenuButton, VisuallyHidden, focusIsLost, layerOpen, type MenuItem } from "../ui/index.js";
import { orderKeyFor, type Placement } from "./order-key.js";
import { ProjectHeader } from "./ProjectHeader.js";
import { archivedTasks, availableSortModes, cardProjectName, closedSortFor, canReorder, isOpenStatus, neighbors, resolvedSort, SORT_LABELS, taskOfAgent, unarchived, revealForAgent, taskHandle, agentToHighlight, visibleTasks, type SortMode } from "./queue-view.js";
import { useScopedSort } from "./scoped-sort.js";
// KAI-110 lane 4: Phase order and the development hooks on cards. The Process
// view itself opens full-screen from the toolbar button beside the mode
// switcher (the maintainer, 2026-12-02).
import { phaseGroup, phaseGroupTitle } from "@kairos/domain/development";
import { onReveal } from "../development/context.js";
import { developmentFor, useDevelopment } from "../development/model.js";
import { PhaseHeading, type CardDevelopment } from "../development/queue-hooks.js";
import { NewProjectSheet, NewTaskSheet, PromptDraftEntry } from "./Sheets.js";
import type { TaskPromptDraft } from "./task-drafts.js";
import { runTaskUpdate } from "./task-commands.js";
import { noteSheetClosed, publishSelection, sheetJustClosed } from "./selection.js";
import { markTaskNoticesViewed } from "./NoticeList.js";
import { PlacementList } from "./PlacementList.js"; // KAI-239
import { TaskCard, type CardMove } from "./TaskCard.js";
// KAI-130: the task map views (dependency tree, Kanban board, grid list) open over the workbench.
import { TASK_MAP_LABELS, TASK_MAP_VIEWS, type TaskMapView } from "../taskmap/model.js";
// KAI-128: Focus Queue's Schedule panel opens over the workbench too.
// KAI-129: Focus Queue's capacity panel sits under the header, above the tabs, when Settings turns it on.
import { CapacityPanel } from "../capacity/CapacityPanel.js";
import { useViewPrefs, type QChatSide } from "../shell/view-prefs.js";
import type { QChatMode } from "@kairos/domain/qchat";
// KAI-130 QChat port: Focus Queue's QChat tab beside Focus and Completed.
import { QChatGrip, QChatPanel, useQChatDockDrag, type QChatDock } from "../qchat/QChatPanel.js";
import { clickTarget } from "../notifications/os-notifier.js";
import { detectPlatform, formatShortcut, RESERVED_SHORTCUTS } from "../commands/keyboard.js";

/** How long the Undo line stays after a task is completed or archived from its menu. */
const UNDO_MS = 8000;

export type QueueRailProps = {
  bridge: KairosBridge;
  model: ListModel;
  intents: WorkbenchIntents;
  selectedAgentId: string | null;
  /** KAI-121: the workbench's tile-pick counter (ControllerSnapshot.pickSeq); a change re-shows the selected agent's task. */
  selectionSeq?: number;
  dimensions?: () => { cols: number; rows: number };
  /** ⌘F asked for the rail's search (App.tsx): the field shows until it closes, which calls onSearchHandled. */
  searchRequested?: boolean;
  onSearchHandled?: () => void;
  /** KAI-094: a strip pinned to the rail's bottom (the Remote access pill). Hidden while collapsed. */
  footer?: ReactNode;
  /** KAI-127: opens the full Settings page over the workbench. Without it the header shows no Settings button. */
  onOpenSettings?: () => void;
  /** KAI-130: the task map view open over the workbench, if any. */
  taskMapView?: TaskMapView | null;
  /** KAI-130: opens a task map view (null closes it). Without it the rail shows no Tree · Board · Grid row. */
  onTaskMapView?: (view: TaskMapView | null) => void;
  /** KAI-128: the Schedule page is open over the workbench. */
  scheduleOpen?: boolean;
  /** KAI-128: opens or closes the Schedule page. Without it the rail shows no Schedule toggle or "· N scheduled" link. */
  onToggleSchedule?: () => void;
  /** KAI-128: opens the Schedule page (the header link never closes it). */
  onOpenSchedule?: () => void;
  /** KAI-128: pending launches plus pending or claimed resumes, for the header link. */
  scheduledCount?: number;
  /** KAI-231: QChat is open. The qchatSide view preference says where: over this rail, or in the right side panel. */
  qchatOpen?: boolean;
  /** Opens or closes QChat. Without it the rail shows no QChat tab. */
  onQChatOpen?: (open: boolean) => void;
  /** KAI-231: dragging QChat's header to the right side. Without it the header does not drag. */
  qchatDock?: QChatDock;
  /** KAI-298: the side QChat shows on now, when the app overrides the preference (Project Review puts it left). */
  qchatSide?: QChatSide;
  /** KAI-298: the QChat mode to show once per new seq (Project Review's App Assistant). */
  qchatPreferMode?: QChatMode;
  qchatPreferSeq?: number;
  /** KAI-193 L5: Review on a Mac's join request (SyncStore.requestApproval). Without it the banner shows no Review. */
  onReviewJoin?: (attentionId: string) => Promise<boolean>;
};

type Tab = "focus" | "completed" | "archived";

/**
 * The views of the whole project in the rail's View menu: Tree, Board, Grid, Schedule (with the count
 * of scheduled launches), and Queue chat. An entry whose handler is missing (the phone, older hosts)
 * is left out; with none, the list is empty.
 */
export function railViewItems(o: {
  taskMapView: TaskMapView | null; onTaskMapView?: (view: TaskMapView | null) => void; hasProject: boolean;
  scheduleOpen: boolean; onToggleSchedule?: () => void; scheduledCount?: number;
  qchatOpen: boolean; onQChat?: () => void;
}): MenuItem[] {
  return [
    ...(o.onTaskMapView === undefined ? [] : TASK_MAP_VIEWS.map((view): MenuItem => ({
      label: TASK_MAP_LABELS[view], checked: o.taskMapView === view, disabled: !o.hasProject,
      onSelect: () => o.onTaskMapView!(o.taskMapView === view ? null : view),
    }))),
    ...(o.onToggleSchedule === undefined ? [] : [{ label: "Schedule", checked: o.scheduleOpen, ...((o.scheduledCount ?? 0) > 0 ? { hint: `${o.scheduledCount} scheduled` } : {}), onSelect: o.onToggleSchedule }]),
    ...(o.onQChat === undefined ? [] : [{ label: "Queue chat", checked: o.qchatOpen, onSelect: o.onQChat }]),
  ];
}

export function QueueRail(props: QueueRailProps) {
  const { bridge, model, intents } = props;
  const state = useListState(model);
  const { capacityPanel, qchatSide: preferredSide } = useViewPrefs();
  const qchatSide = props.qchatSide ?? preferredSide; // KAI-298: Project Review docks the chat right.
  // KAI-231: the app owns one open flag and the preference owns the side, so switching sides moves an open chat.
  const chatLeft = props.qchatOpen === true && qchatSide === "left";
  const chatRight = props.qchatOpen === true && qchatSide === "right";
  const chatDrag = useQChatDockDrag("left", props.qchatDock);
  const [listTab, setTab] = useState<Tab>("focus");
  const [query, setQuery] = useState("");
  // Search is out of sight until ⌘F or the View menu asks for it, and stays while it holds a query.
  const [searching, setSearching] = useState(false);
  // ⌘F is handled by the app (App.tsx), which opens the rail first when it is hidden; its request
  // shows the field until the field is closed.
  const searchShown = searching || query !== "" || props.searchRequested === true;
  const searchRef = useRef<HTMLInputElement | null>(null);
  // An open field takes focus now; a new one takes it as it mounts (autoFocus), so no keystroke is lost.
  // Queue chat over the rail hides the search row, so searching leaves the chat first (the field's autoFocus
  // then takes focus as it appears).
  const openSearch = () => { if (chatLeft) props.onQChatOpen?.(false); setSearching(true); searchRef.current?.focus(); };
  // Escape unmounts the search field, so focus goes to the selected card's title (j/k keep working
  // from there), else to List options, never to the page.
  // Focus that left with a closed control goes to the selected card, else the list's views menu.
  const refocusRail = () => requestAnimationFrame(() => {
    const rail = railRef.current;
    if (rail === null || !focusIsLost()) return;
    (rail.querySelector<HTMLElement>(".fq-card.selected .task-title") ?? rail.querySelector<HTMLElement>(".fq-views"))?.focus();
  });
  const closeSearch = () => { setQuery(""); setSearching(false); props.onSearchHandled?.(); refocusRail(); };
  // A rail that goes away (a pick in the floating rail, ⌘B) takes its search with it: the request ends too,
  // so the next rail does not open on an empty field that takes the focus.
  const searchHandled = useRef(props.onSearchHandled);
  useLayoutEffect(() => { searchHandled.current = props.onSearchHandled; });
  useEffect(() => () => searchHandled.current?.(), []);
  const [sort, setSort] = useScopedSort(state.selectedProjectId);
  const [sheet, setSheet] = useState<null | "task" | "project" | "repository">(null);
  const closeSheet = () => { setSheet(null); noteSheetClosed(); };
  const [initialDraft, setInitialDraft] = useState<TaskPromptDraft | null>(null);
  const openTask = (draft: TaskPromptDraft | null = null) => { setInitialDraft(draft); setSheet("task"); };
  const [dragging, setDragging] = useState<string | null>(null);
  const [dropAt, setDropAt] = useState<null | { id: string; position: "before" | "after" }>(null);
  const [railMessage, setRailMessage] = useState<string | null>(null);
  // The last task completed or archived from its menu, which one click puts back. It clears itself after a while.
  const [left, setLeft] = useState<null | { task: QueueTask; word: string; undo: TaskChanges }>(null);
  // The countdown waits while the pointer or keyboard focus is on the line, so it never disappears
  // from under someone about to press Undo (WCAG 2.2.1); it starts again in full on leave.
  const [undoHeld, setUndoHeld] = useState(false);
  const [heldFor, setHeldFor] = useState(left);
  if (heldFor !== left) { setHeldFor(left); setUndoHeld(false); }
  useEffect(() => {
    if (left === null || undoHeld) return;
    const timer = setTimeout(() => setLeft(null), UNDO_MS);
    return () => clearTimeout(timer);
  }, [left, undoHeld]);
  const undoLeft = () => {
    if (left === null) return;
    const { task, undo } = left;
    setLeft(null);
    // Undo applies to the task as it is now: its revision may have moved since it left the list.
    void (async () => {
      const now = await (bridge.ksp.call("task.get", { task_id: task.task_id }) as Promise<{ task?: QueueTask }>).then((r) => r.task ?? task, () => task);
      const outcome = await runTaskUpdate(bridge, model, now, undo, "Undoing…");
      if (!outcome.ok) { setRailMessage(outcome.message); return; }
      // The keyboard goes to the task it brought back, from the Undo button (gone with its line) or
      // from the card that took focus when the task left.
      requestAnimationFrame(() => {
        if (focusIsLost() || document.activeElement?.closest(".fq-card") != null) railRef.current?.querySelector<HTMLElement>(`.fq-card[data-task-id="${CSS.escape(task.task_id)}"] .task-title`)?.focus();
      });
    })();
  };
  // U undoes while the line shows, unless a field, an editor or a terminal has focus. Not ⌘Z: the
  // app's Edit menu takes that for text fields before the page sees it.
  const undoKey = useEffectEvent((event: KeyboardEvent) => {
    if (left === null || event.defaultPrevented || event.shiftKey || event.altKey || event.metaKey || event.ctrlKey || event.key.toLowerCase() !== "u") return;
    const target = event.target instanceof Element ? event.target : null;
    if (target?.closest("input, textarea, select, [contenteditable], .cm-editor") != null || layerOpen()) return;
    event.preventDefault();
    undoLeft();
  });
  useEffect(() => {
    if (left === null) return;
    const onKeyDown = (event: KeyboardEvent) => undoKey(event);
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [left]);
  // The inspected task: the card the user last clicked, else the open agent's task.
  const [clickedTaskId, setClickedTaskId] = useState<string | null>(null);
  const agentTaskId = props.selectedAgentId === null ? null
    : taskOfAgent(state.tasks, state.closedTasks ?? [], props.selectedAgentId)?.task_id ?? null;
  const inspectedTaskId = clickedTaskId ?? agentTaskId;
  // A click on a card below the selected one leaves the selected one open until the pointer leaves
  // the list: closing it would move the clicked card up under the pointer, and a double-click to
  // rename would land on another card.
  const [lingerId, setLingerId] = useState<string | null>(null);
  useEffect(() => { publishSelection({ model, taskId: inspectedTaskId }); }, [model, inspectedTaskId]);
  // After a sheet closes with focus nowhere, the keyboard comes back to the selected card (selection.ts).
  useEffect(() => {
    if (sheet !== null || !sheetJustClosed()) return;
    const frame = requestAnimationFrame(() => {
      if (focusIsLost()) railRef.current?.querySelector<HTMLElement>(".fq-card.selected .task-title")?.focus({ preventScroll: true });
    });
    return () => cancelAnimationFrame(frame);
  }, [sheet, inspectedTaskId]);
  const project = state.projects.find((p) => p.project_id === state.selectedProjectId) ?? null;
  const tab = chatLeft ? "qchat" : listTab;
  // KAI-154: a QChat Needs-you card's Open agent: the agent's project first, then the agent.
  const openAgentAnywhere = useCallback((agentId: string) => {
    const knownTask = taskOfAgent(model.current.tasks, model.current.closedTasks ?? [], agentId);
    if (knownTask !== undefined) markTaskNoticesViewed(bridge, knownTask);
    void clickTarget(bridge, agentId, null).then(async (target) => {
      if (target === null) return;
      if (target.projectId !== null && target.projectId !== model.current.selectedProjectId) await model.selectProject(target.projectId);
      intents.openAgent(target.agentId);
    }).catch(() => { /* The agent is gone; the card stays until dismissed. */ });
  }, [bridge, model, intents]);
  const dev = useMemo(() => developmentFor(bridge, model), [bridge, model]);
  const devState = useDevelopment(dev);
  // The shown project's process when it is enabled: Phase order, phase headings, and the card hooks use it.
  const phaseProcess = devState.data?.process?.enabled === true && devState.projectId === state.selectedProjectId ? devState.data.process : null;
  const shownSort = resolvedSort(sort, phaseProcess !== null);
  // Completed and Archived have no queue or phase order: they show the most recently updated first.
  const closedSort: SortMode = closedSortFor(shownSort);
  // KAI-119: archived tasks leave Focus and Completed; reorder keys come from the visible open tasks only.
  const openTasks = useMemo(() => unarchived(state.tasks), [state.tasks]);
  const focusList = useMemo(() => visibleTasks(openTasks, query, shownSort, phaseProcess), [openTasks, query, shownSort, phaseProcess]);
  const completedList = useMemo(() => (state.closedTasks === null ? [] : visibleTasks(unarchived(state.closedTasks), query, closedSort)), [state.closedTasks, query, closedSort]);
  const archivedList = useMemo(() => archivedTasks(state.tasks, state.closedTasks, query, closedSort), [state.tasks, state.closedTasks, query, closedSort]);
  const reorder = tab === "focus" && canReorder(shownSort, query);
  const cardDevelopment: CardDevelopment | null = useMemo(() => (phaseProcess === null ? null : { process: phaseProcess, dev, openTasks: focusList }), [phaseProcess, dev, focusList]);
  // KAI-168: the card to center after the next render (n makes a repeat pick a new request);
  // one centering at a time, and a newer pick, or unmounting, stops the last.
  const [scrollTo, setScrollTo] = useState<{ taskId: string; n: number } | null>(null);
  const railRef = useRef<HTMLDivElement | null>(null);
  const stopCentering = useRef<() => void>(() => {});
  const centerCard = useCallback((taskId: string) => {
    stopCentering.current();
    stopCentering.current = centerRailCard(railRef.current, taskId);
  }, []);
  useEffect(() => () => stopCentering.current(), []);
  // A task chip in the Process surfaces shows its task here: Focus, Completed or Archived, selected, scrolled to.
  useEffect(() => onReveal((key) => {
    const upper = key.toUpperCase();
    // The model's own lists: a reveal right after a project switch comes before this rail has drawn them.
    const { tasks, closedTasks } = model.current;
    const open = tasks.find((t) => t.key?.toUpperCase() === upper);
    const closedTask = open === undefined ? (closedTasks ?? []).find((t) => t.key?.toUpperCase() === upper) : undefined;
    const task = open ?? closedTask;
    if (task === undefined) { setRailMessage(`${upper} is not among this project's loaded tasks.`); return; }
    setTab(task.archived === true ? "archived" : open !== undefined ? "focus" : "completed");
    setQuery("");
    setClickedTaskId(task.task_id);
    setScrollTo((last) => ({ taskId: task.task_id, n: (last?.n ?? 0) + 1 }));
  }), [model]);

  // KAI-121: the agent the user selects beside the rail (a multiplexer tile, the
  // open agent panel) shows its task here: selected (over an earlier card
  // click), on its tab, scrolled to, never reordered. Only a new selection or a
  // fresh tile pick (selectionSeq) moves the view. A selection that drops while
  // its tile is off screen and then returns (list events moving tiles between
  // pages) does not, so task-list events never scroll the rail (M16 section 6).
  const selectionSeq = props.selectionSeq ?? 0;
  const [seenPick, setSeenPick] = useState<{ agentId: string | null; seq: number }>({ agentId: chatLeft ? props.selectedAgentId : null, seq: selectionSeq });
  const pickedAgent = props.selectedAgentId;
  if (pickedAgent !== null && (pickedAgent !== seenPick.agentId || selectionSeq !== seenPick.seq)) {
    setSeenPick({ agentId: pickedAgent, seq: selectionSeq });
    const reveal = revealForAgent(state.tasks, state.closedTasks, pickedAgent);
    if (reveal !== null) {
      setClickedTaskId(null);
      setTab(reveal.tab);
      const shownList = reveal.tab === "focus" ? focusList : reveal.tab === "completed" ? completedList : archivedList;
      if (!shownList.some((t) => t.task_id === reveal.taskId)) setQuery("");
      setScrollTo({ taskId: reveal.taskId, n: (scrollTo?.n ?? 0) + 1 });
    }
  }
  // After the render that switched tabs: center the card, following it while cards around it resize (KAI-168).
  const leaveChat = useEffectEvent(() => { if (chatLeft) props.onQChatOpen?.(false); });
  useLayoutEffect(() => {
    if (scrollTo === null) return;
    leaveChat(); // A chat over the queue gives way to the revealed card.
    centerCard(scrollTo.taskId);
  }, [scrollTo, centerCard]);
  // KAI-231: ArrowUp on Focus returns to the top of the queue, unless something else owns the key (focus-scroll.ts).
  useEffect(() => {
    if (tab !== "focus") return;
    const onKeyDown = (event: KeyboardEvent) => {
      const rail = railRef.current;
      if (event.key !== "ArrowUp" || rail === null) return;
      const located = (node: EventTarget | null) => (node instanceof Element && node !== document.body && node !== document.documentElement ? node : null);
      if (!shouldFocusScrollTop(event, {
        tab, scrollTop: rail.scrollTop, target: located(event.target), active: located(document.activeElement),
        modalOpen: layerOpen(), pageOpen: document.querySelector(OPEN_PAGES) !== null,
      })) return;
      event.preventDefault();
      if (event.repeat) return; // The first press is already scrolling.
      stopCentering.current();
      rail.scrollTo({ top: 0, behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [tab]);
  // With focus on a task's title: ArrowDown or J selects the next task, ArrowUp or K the one above,
  // and Enter opens its agent (the one that needs the user, else the one shown for the task).
  const onListKeyDown = (event: ReactKeyboardEvent<HTMLDivElement>) => {
    const target = event.target instanceof HTMLElement ? event.target : null;
    if (target === null || !target.classList.contains("task-title") || event.metaKey || event.ctrlKey || event.altKey) return;
    const at = list.findIndex((t) => t.task_id === target.closest<HTMLElement>("[data-task-id]")?.dataset["taskId"]);
    if (at < 0) return;
    const step = event.key === "ArrowDown" || event.key === "j" ? 1 : event.key === "ArrowUp" || event.key === "k" ? -1 : 0;
    if (step !== 0) {
      const next = list[at + step];
      event.preventDefault();
      event.stopPropagation();
      if (next === undefined) return;
      setLingerId(null);
      selectCard(next.task_id);
      railRef.current?.querySelector<HTMLElement>(`[data-task-id="${CSS.escape(next.task_id)}"] .task-title`)?.focus();
      return;
    }
    if (event.key === "Enter") {
      const agentId = agentToHighlight(state.tasks, list[at]!.task_id, null);
      if (agentId === null) return;
      event.preventDefault();
      intents.openAgent(agentId);
    }
  };
  // KAI-121: selecting a card highlights its agent in the multiplexer (the other direction).
  const selectCard = (taskId: string, pick = false) => {
    setClickedTaskId(taskId);
    // The selected card opens (summary, actions); near the bottom edge it would open out of sight.
    revealRailCard(railRef.current, taskId);
    const knownTask = [...state.tasks, ...(state.closedTasks ?? [])].find((t) => t.task_id === taskId);
    if (knownTask !== undefined) markTaskNoticesViewed(bridge, knownTask);
    // KAI-179: a task with no agent to highlight is still the user's pick, so Review shows it.
    intents.selectTask?.(taskId, agentToHighlight(state.tasks, taskId, props.selectedAgentId), { pick });
  };

  const openCompleted = () => { setTab("completed"); void model.expandClosed(); };
  const openArchived = () => { setTab("archived"); void model.expandClosed(); };
  // On the left, the tab puts the chat over the queue (Back returns to Focus). On the right, it toggles
  // the side panel and the queue stays.
  const pickQChat = () => { if (qchatSide === "left") setTab("focus"); props.onQChatOpen?.(!chatRight); };
  // Views of the whole project open over the workbench; picking the open one again returns to it.
  // One List options menu holds which tasks to list, their order, the project views, and search (⌘F).
  const viewMenu = (): MenuItem[] => {
    const views = railViewItems({
      ...(props.onTaskMapView !== undefined ? { onTaskMapView: props.onTaskMapView } : {}), taskMapView: props.taskMapView ?? null, hasProject: project !== null,
      ...(props.onToggleSchedule !== undefined ? { onToggleSchedule: props.onToggleSchedule } : {}), scheduleOpen: props.scheduleOpen === true, scheduledCount: capacityPanel ? 0 : props.scheduledCount ?? 0,
      ...(props.onQChatOpen !== undefined ? { onQChat: pickQChat } : {}), qchatOpen: tab === "qchat" || chatRight,
    });
    return [
      { kind: "section", label: "Show" },
      { kind: "radio", group: "show", label: "Open tasks", checked: tab === "focus", onSelect: () => setTab("focus") },
      { kind: "radio", group: "show", label: "Completed", checked: tab === "completed", onSelect: openCompleted },
      { kind: "radio", group: "show", label: "Archived", checked: tab === "archived", onSelect: openArchived },
      ...(tab === "focus" ? [
        { kind: "section" as const, label: "Order" },
        ...availableSortModes(phaseProcess !== null).map((mode): MenuItem => ({ kind: "radio", group: "order", label: SORT_LABELS[mode], checked: mode === shownSort, onSelect: () => setSort(mode) })),
      ] : []),
      ...(views.length > 0 ? [{ kind: "section" as const, label: "Views" }, ...views] : []),
      { kind: "separator" },
      { label: "Search tasks", hint: formatShortcut({ key: "f" }, detectPlatform()), onSelect: () => openSearch() },
    ];
  };
  // A load (refresh, reconnect, reload_required, project switch) resets the
  // Completed list to "not loaded"; reload it while that tab is showing. A
  // failure waits for Retry instead of looping.
  useEffect(() => {
    if ((tab === "completed" || tab === "archived") && state.phase === "ready" && state.closedTasks === null && state.closedError === null) void model.expandClosed();
  }, [tab, state.phase, state.closedTasks, state.closedError, model]);
  const keyFor = (taskId: string) => (placement: Placement) => orderKeyFor(openTasks, taskId, placement);
  const drop = (targetId: string, position: "before" | "after", movedId: string) => {
    const moved = movedId !== "" ? movedId : dragging;
    setDragging(null); setDropAt(null);
    if (moved === null || moved === targetId) return;
    const task = openTasks.find((t) => t.task_id === moved);
    if (task === undefined) return;
    let key: string | null;
    try { key = orderKeyFor(openTasks, moved, { kind: position, targetId }); } catch (error) { setRailMessage((error as Error).message); return; }
    if (key === null) return;
    setRailMessage(null);
    void runTaskUpdate(bridge, model, task, { order_key: key }, "Moving…").then((outcome) => { if (!outcome.ok) setRailMessage(outcome.message); });
  };

  const list = tab === "focus" ? focusList : tab === "completed" ? completedList : tab === "archived" ? archivedList : [];
  // Notices sit under the header: the project name and New task stay where the hand expects them
  // when a notice comes and goes.
  const notices = <>
    {state.phase === "failed" ? <Banner tone="danger" actions={<Button variant="link" onClick={() => void model.load()}>Retry</Button>}>Kairos could not load your tasks: {state.error}</Banner> : null}
    {state.stale && state.phase !== "failed" ? (
      <Banner tone="warning" actions={state.phase === "ready" && !state.subscriptionActive ? <Button variant="link" onClick={() => void model.load()}>Retry updates</Button> : null}>
        {state.phase === "loading" ? "Reconnecting… The list may be out of date." : "Live updates paused. The list may be out of date."}
      </Banner>
    ) : null}
    <HostBanner bridge={bridge} records={state.hostRecords} onReviewJoin={props.onReviewJoin} />
    <SlotsBanner slots={state.hostSlots} />
  </>;
  return (
    <div ref={railRef} className={`queue-rail${state.stale ? " stale" : ""}`}>
      {tab === "qchat" ? (
        // KAI-165 (the maintainer, 2026-12-07): Queue chat takes the whole rail, from its very top. The project header, the
        // tab row and the task-map views give way to one bar: Back returns to the queue (Focus). KAI-231: dragging
        // the bar to the right docks the chat there.
        <div className={`fq-tabs fq-qchat-top${props.qchatDock !== undefined ? " qchat-draggable" : ""}`} {...chatDrag}>
          <Button variant="ghost" size="sm" className="fq-back" icon={<ArrowLeftIcon />} aria-label="Back to the task queue" title="Back to the task queue" onClick={() => { setTab("focus"); props.onQChatOpen?.(false); }}>Back</Button>
          {props.qchatDock !== undefined ? <QChatGrip from="left" /> : null}
          <span className="fq-qchat-title">Queue chat{project !== null ? <span className="fq-qchat-project"> · {project.name}</span> : null}</span>
        </div>
      ) : (
      <ProjectHeader state={state} onSelectProject={(id) => {
        // KAI-241: picking a project, the shown one included, points Review at its main branch. All has none.
        if (!isAppProject(id)) intents.selectProject?.(id);
        setClickedTaskId(null);
        if (id === state.selectedProjectId) return;
        setTab("focus"); void model.selectProject(id);
      }} onNewProject={() => setSheet("project")} onAddRepository={() => setSheet("repository")} {...(props.onOpenSettings !== undefined ? { onSettings: props.onOpenSettings } : {})}>
        <PromptDraftEntry key={project?.project_id ?? "no-project"} projectId={project?.project_id ?? null} onChoose={openTask}>
          {(drafts) => (
            <Button {...drafts.aria} className="fq-tab-add" size="sm" icon={<PlusIcon />} tooltip={project === null ? "Create a project first" : `New task (${formatShortcut(RESERVED_SHORTCUTS["task.new"]!, detectPlatform())})`}
              tooltipSuppressed={drafts.showing} disabled={project === null} onClick={() => openTask()}
              {...(project === null ? { "aria-describedby": "fq-tab-add-why" } : {})}>New task</Button>
          )}
        </PromptDraftEntry>
        {/* A disabled button takes no focus or hover, so its tooltip never shows; screen readers read this. */}
        {project === null ? <VisuallyHidden id="fq-tab-add-why">Create a project first</VisuallyHidden> : null}
        <MenuButton variant="ghost" size="sm" iconOnly className="fq-views" align="end" ariaLabel="List options" title="List options" label={<ListFilterIcon />} items={viewMenu} />
      </ProjectHeader>
      )}
      {/* One place in the tree for every tab: switching to Queue chat keeps a notice's state (an
          Acknowledge in flight stays disabled). */}
      {notices}
      {tab === "qchat" ? null : <>
      {/* With the panel on, the "· N scheduled" link moves back into it, where Focus Queue shows it. */}
      {capacityPanel ? <CapacityPanel bridge={bridge} scheduledCount={props.scheduledCount ?? 0} onOpenSchedule={props.onOpenSchedule} /> : null}
      {/* Off the default list, one line says which list this is and the way back. */}
      {tab === "completed" || tab === "archived" ? (
        <div className="fq-list-heading">
          <span>{tab === "completed" ? "Completed tasks" : "Archived tasks"}</span>
          <Button variant="link" onClick={() => setTab("focus")}>Show open tasks</Button>
        </div>
      ) : null}
      </>}
      {tab === "qchat" ? (
        <QChatPanel bridge={bridge} target={{ kind: "central", projectId: isAppProject(state.selectedProjectId) ? null : state.selectedProjectId }}
          projects={state.projects} onSelectProject={(id) => { setClickedTaskId(null); void model.selectProject(id); }} projectName={isAppProject(state.selectedProjectId) ? null : project?.name ?? null} onOpenAgent={openAgentAnywhere}
          preferMode={props.qchatPreferMode} preferSeq={props.qchatPreferSeq} />
      ) : <>
      {searchShown ? (
        <div className="fq-search-row">
          <label className="fq-search">
            <SearchIcon />
            <input ref={searchRef} autoFocus type="search" value={query} placeholder={tab === "focus" ? "Search tasks…" : tab === "completed" ? "Search completed…" : "Search archived…"} aria-label="Search tasks by title, key, or summary"
              onChange={(e) => setQuery(e.target.value)} onBlur={() => { if (query === "") { setSearching(false); props.onSearchHandled?.(); } }}
              onKeyDown={(e) => { if (e.key === "Escape") { e.preventDefault(); closeSearch(); } }} spellCheck={false} />
            {/* Mounted with the field, so the first count is announced too, not only later ones. */}
            <span className="fq-search-count" aria-live="polite">{query.trim() === "" ? "" : list.length === 1 ? "1 match" : `${list.length} matches`}</span>
          </label>
        </div>
      ) : null}
      {railMessage !== null ? <div className="fq-card-message" role="status">{railMessage} <Button variant="link" onClick={() => { setRailMessage(null); refocusRail(); }}>Dismiss</Button></div> : null}
      <div className="fq-list" onKeyDown={onListKeyDown} onPointerLeave={() => setLingerId(null)}>
        {list.map((task, index) => {
          const move: CardMove | undefined = tab === "focus" && reorder ? { keyFor: keyFor(task.task_id), ...neighbors(list, index) } : undefined;
          // Phase order: a heading opens each phase group (Focus Queue QueueTicketList).
          const group = tab === "focus" && shownSort === "phase" && phaseProcess !== null ? phaseGroup(task.key ?? task.task_id, phaseProcess) : null;
          const above = index > 0 && group !== null ? phaseGroup(list[index - 1]!.key ?? list[index - 1]!.task_id, phaseProcess!) : null;
          const heading = group !== null && (above === null || phaseGroupTitle(above) !== phaseGroupTitle(group))
            ? <PhaseHeading title={phaseGroupTitle(group)} count={list.filter((t) => phaseGroupTitle(phaseGroup(t.key ?? t.task_id, phaseProcess!)) === phaseGroupTitle(group)).length} /> : null;
          return (
            <Fragment key={task.task_id}>
            {heading}
            <TaskCard
              key={task.task_id}
              {...(tab === "archived" ? {} : { onLeft: setLeft })}
              bridge={bridge}
              model={model}
              task={task}
              intents={intents}
              selectedAgentId={props.selectedAgentId}
              stale={state.stale}
              closed={tab === "completed" || (tab === "archived" && !isOpenStatus(task.status))}
              projectName={cardProjectName(task, state.selectedProjectId, state.projects)}
              selected={task.task_id === inspectedTaskId}
              lingers={task.task_id === lingerId && task.task_id !== inspectedTaskId}
              onSelect={(pick) => {
                // A second click on the selected card (a double-click's) keeps what lingers.
                const from = list.findIndex((t) => t.task_id === inspectedTaskId);
                if (from !== index) setLingerId(from >= 0 && from < index ? inspectedTaskId : null);
                selectCard(task.task_id, pick);
              }}
              {...(move !== undefined ? { move } : {})}
              drag={{
                enabled: reorder,
                hint: dropAt !== null && dropAt.id === task.task_id && dragging !== task.task_id ? dropAt.position : null,
                onStart: (id) => { setDragging(id); setRailMessage(null); },
                onOver: (id, position) => { if (dropAt?.id !== id || dropAt.position !== position) setDropAt({ id, position }); },
                onDrop: drop,
                onEnd: () => { setDragging(null); setDropAt(null); },
              }}
              dimensions={props.dimensions}
              development={tab === "focus" ? cardDevelopment : null}
            />
            </Fragment>
          );
        })}
        {state.phase === "ready" && state.projects.length === 0 ? (
          <div className="fq-empty-state">
            <p>No projects yet.</p>
            <Button variant="primary" onClick={() => setSheet("project")}>New project</Button>
          </div>
        ) : null}
        {state.phase === "ready" && project !== null && list.length === 0 ? (
          <div className="fq-empty-state">
            {query.trim() !== "" ? <p>No tasks match “{query.trim()}”.</p>
              : tab === "focus" ? <><p>No open tasks in {project.name}.</p><PromptDraftEntry key={project.project_id} projectId={project.project_id} onChoose={openTask}><Button variant="primary" onClick={() => openTask()}>New task</Button></PromptDraftEntry></>
              : state.closedError !== null ? <><p>{state.closedError}</p><Button variant="primary" onClick={() => void model.expandClosed()}>Retry</Button></>
              : state.closedTasks === null ? <p>Loading {tab === "archived" ? "archived" : "completed"} tasks…</p>
              : tab === "archived" ? <p>No archived tasks. Archive a task from its ⋯ menu to take it out of the open and completed lists.</p> : <p>No completed tasks yet.</p>}
          </div>
        ) : null}
        {state.phase === "loading" ? <div className="muted fq-loading">Loading…</div> : null}
      </div>
      </>}
      {/* KAI-239: the footer stays in view while the rail scrolls, so a launch's question or failure is never scrolled away, and its rows move none of the controls above. */}
      {/* The Undo line after Complete, Archive or Cancel sits there too: always in view, and its coming and going moves no card. */}
      {/* Mounted before its text, so a screen reader announces each change. */}
      <VisuallyHidden role="status">{left !== null ? `${left.word} ${taskHandle(left.task)}. Press U to undo.` : ""}</VisuallyHidden>
      {props.footer !== undefined || left !== null ? (
        <div className="rail-footer">
          {left !== null ? (
            <div className="fq-undo" onPointerEnter={() => setUndoHeld(true)} onPointerLeave={() => setUndoHeld(false)}
              onFocus={() => setUndoHeld(true)} onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setUndoHeld(false); }}>
              {left.word} {taskHandle(left.task)} <Button variant="link" onClick={undoLeft} tooltip="Undo (U)">Undo</Button>
            </div>
          ) : null}
          <PlacementList bridge={bridge} />{props.footer}
        </div>
      ) : <PlacementList bridge={bridge} />}
      {sheet === "task" && project !== null ? <NewTaskSheet key={project.project_id} bridge={bridge} model={model} projectId={project.project_id} projectName={project.name} initialDraft={initialDraft} onClose={closeSheet} onLaunched={(id) => intents.openAgent(id)} dimensions={props.dimensions} scheduledCount={props.scheduledCount ?? 0} /> : null}
      {sheet === "project" ? <NewProjectSheet bridge={bridge} model={model} onClose={closeSheet} /> : null}
      {sheet === "repository" && project !== null ? <NewProjectSheet bridge={bridge} model={model} existing={project} onClose={closeSheet} /> : null}
    </div>
  );
}

