// KAI-091 app composition: the AppShell with the Focus Queue-style queue rail
// on the left, the M14 Dockview workbench in the content slot, a toolbar
// with the work-mode switcher, and a status bar with coordinator state.
// The load contract order is M16 section 3.1 step 1: onEvent registers before
// anything else, then beginLoad. The window never waits on the daemon (M13
// section 8). The rail opens things only through WorkbenchIntents. On a phone
// the app renders the mobile shell instead (mobile/MobileShell.tsx, KAI-097),
// which keeps one screen per viewer.
import { isAppProject } from "@kairos/domain/project-rules";
import { useCallback, useEffect, useEffectEvent, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { BridgeContext, hostBridge, type DaemonStatus, type KairosBridge } from "./bridge.js";
import { ListModel, type ListState } from "./load.js";
import { joinDisplayParts } from "@kairos/domain/format-status";
import { PlacementList } from "./queue/PlacementList.js";
import { QueueRail } from "./queue/QueueRail.js";
import { QChatSidePanel, type QChatDock, type QChatDockDrag } from "./qchat/QChatPanel.js"; // KAI-130 QChat port
import { WorkbenchIntentsContext, type WorkbenchIntents } from "./workbench/intents.js";
import { terminalDimensions, type TerminalViewHandle } from "./TerminalView.js";
import { AppShell } from "./shell/AppShell.js";
import { useViewPrefs, viewPrefs } from "./shell/view-prefs.js";
import { Button, lastInputWasPointer, layerOpen, useMediaQuery, type MenuItem } from "./ui/index.js";
import { ShellToolbar } from "./shell/ShellToolbar.js";
import { ViewMenu } from "./shell/ViewMenu.js";
import { StatusBar } from "./shell/StatusBar.js";
import { UsageMeters } from "./usage-limits/UsageMeters.js"; // KAI-173
import { useModelCatalog } from "./model-catalog.js"; // KAI-242
import { projectProviders } from "./usage-limits/model.js";
import { Inspector } from "./shell/Inspector.js";
import { railClosed, railFloatsIn, railForMode, railInMode, railOpened, railToggled, taskBadgeShownIn, type RailState } from "./shell/rail-visibility.js";
import { PROJECT_REVIEW_CHAT_IDLE, inProjectReview, projectReviewChatClosed, projectReviewChatStep, qchatShownSide, type ProjectReviewChat } from "./shell/rail-visibility.js"; // KAI-298
import { badgeProject, badgeTask, badgeTaskById } from "./shell/TaskBadge.js";
import { ScopePicker } from "./shell/ScopePicker.js"; // KAI-241
import { SELECTED_AGENT_KEY, WorkbenchController } from "./workbench/controller.js";
import { browserStorage, readStored, writeStored } from "./storage.js";
import { WorkbenchServicesContext, type WorkbenchServices } from "./workbench/services.js";
import { ModeSwitcher, Workbench, useControllerSnapshot } from "./workbench/Workbench.js";
import { REVIEW_PLAN_PATH, resolveProjectPlan } from "./workbench/modes.js";
import { hideOtherVaults } from "./vault/index.js"; // KAI-298
import { statFiles } from "./api/files.js";
import { awaitingCount, listCanvases } from "./canvas/model.js";
import { NeedsYou, SuperviseSummary, SuperviseViewMenu } from "./supervise/SupervisePanel.js";
import { Walkthrough } from "./walkthrough/Walkthrough.js";
import { markCompleted, shouldAutoStart } from "./walkthrough/steps.js";
import { CommandHost } from "./commands/CommandHost.js";
import { chooseLayout, NARROW_WINDOW_QUERY, type Layout } from "./layout.js";
import { MobileShell } from "./mobile/MobileShell.js";
import type { ConnectionInfo } from "./mobile/SettingsScreen.js";
import { isDemoBridge } from "./mobile/demo-bridge.js";
import { allows, deviceAccess } from "./mobile/device-access.js";
import { AppearanceSyncController } from "./theme/appearance-sync.js";
import { DeviceSettingsReporter } from "./mobile/device-settings.js";
import { demoDrafts } from "./mobile/demo-data.js";
import type { DraftData } from "./mobile/draft-sources.js";
import { RemotePanel } from "./remote/RemotePanel.js";
import { RemotePill } from "./remote/RemotePill.js";
import { RemoteStore } from "./remote/store.js";
import { SyncStore } from "./devices-sync/store.js"; // KAI-193 L4: Devices and sync
import { SyncPill } from "./devices-sync/SyncPill.js";
import { setThisDeviceLabel } from "./device-origin.js"; // KAI-300
import { UpdatesStore } from "./updates/store.js"; // KAI-195: owed drains
import { UPDATES_CARD_ID, UpdatesPill } from "./updates/UpdatesCard.js";
import { saveSettingsTab } from "./settings/model.js";
import { SettingsPage } from "./settings/SettingsPage.js"; // KAI-127
import { LostSavesNotice } from "./settings/device/LostSavesNotice.js";
import { TaskMapPage } from "./taskmap/TaskMapPage.js"; // KAI-130
import type { TaskMapView } from "./taskmap/model.js";
import { OsNotifier, clickTarget, noticeTarget } from "./notifications/os-notifier.js";
import { OrchestratorNotifier } from "./notifications/orchestrator-notifier.js";
// KAI-128: Focus Queue's Schedule panel, a page over the workbench like the task map.
import { SchedulePage } from "./schedule/SchedulePage.js";
import { scheduleModelFor } from "./schedule/model.js";
import { openReportsSettings, useScheduleSnapshot } from "./schedule/entry.js";
import type { QueueTask } from "./api/tasks.js";
import { leadAgent } from "./supervise/model.js";
import { taskHandle, taskOfAgent } from "./queue/queue-view.js";
import { requestReveal, revealAnywhere } from "./development/context.js";

import { RoleLayer } from "./agent-role.js";
import { detectPlatform, formatShortcut, RESERVED_SHORTCUTS } from "./commands/keyboard.js";

/** One main window until M13 adds more; the layout payload records it (M14). */
export const MAIN_WINDOW_ID = "main";

function DaemonGate(props: { bridge: KairosBridge; onReady: () => void }) {
  const { bridge, onReady } = props;
  const [status, setStatus] = useState<DaemonStatus | null>(null);
  useEffect(() => {
    let cancelled = false;
    void bridge.daemon.status().then((s) => {
      if (cancelled) return;
      setStatus(s);
      if (s.state === "ready") onReady();
    }).catch((error: unknown) => {
      if (!cancelled) setStatus({ state: "failed", remediation: (error as Error).message });
    });
    return () => {
      cancelled = true;
    };
  }, [bridge, onReady]);
  if (status === null || status.state === "starting" || status.state === "recovering") {
    return <div className="pane-empty">Kairos service starting…</div>;
  }
  if (status.state !== "ready") {
    return (
      <div className="pane-empty">
        <div className="daemon-failed">
          <h2>Kairos service unavailable</h2>
          <p className="muted">{status.remediation ?? "The Kairos service is not running."}</p>
          <Button variant="primary" onClick={() => {
            setStatus({ state: "starting", remediation: null });
            void bridge.daemon.ensureStarted().then((s) => {
              setStatus(s);
              if (s.state === "ready") onReady();
            }).catch((error: unknown) => setStatus({ state: "failed", remediation: (error as Error).message }));
          }}>
            Retry
          </Button>
        </div>
      </div>
    );
  }
  return null;
}

/** The task that owns an agent, from the loaded list (agent rows carry task_id). */
export function taskForAgent(state: ListState, agentId: string): string | null {
  for (const task of state.tasks) {
    if (task.agents?.some((a) => a.agent_id === agentId)) return task.task_id;
  }
  return null;
}

/**
 * The status bar says nothing while the list is current; it speaks up only when something is wrong.
 * Loading says nothing (the bar would appear and vanish at every launch and reconnect, moving the
 * workbench), and a list kept current by polling says so only while the rail, whose header says
 * "Not live", is hidden.
 */
export function coordinatorProblem(state: ListState, railShown = true): string | null {
  if (state.phase === "failed" || state.stale) return coordinatorLine(state);
  // With the rail hidden, nothing else says the list is no longer live.
  if (!railShown && state.phase === "ready" && !state.subscriptionActive) return coordinatorLine(state);
  return null;
}

/** The status bar's coordinator line: daemon ready plus the list load phase. */
export function coordinatorLine(state: ListState): string {
  if (state.phase === "failed") return `Could not load tasks: ${state.error ?? "unknown error"}`;
  if (state.phase === "loading" || state.phase === "idle") return "Kairos service ready · loading tasks…";
  const live = state.subscriptionActive ? "live" : "polling after changes";
  const count = `${state.tasks.length} open task${state.tasks.length === 1 ? "" : "s"}`;
  // M20-C14: separators come from the shared joinDisplayParts, never a local template.
  return joinDisplayParts(["Kairos service ready", count, live, ...(state.stale ? ["stale"] : [])]);
}

/**
 * The size a launch asks for: the first terminal that is on screen (a hidden
 * Dockview tab measures 2x1, which would start the PTY unusably small), else
 * the workbench area.
 */
export function launchDimensions(handles: Iterable<{ dimensions(): { cols: number; rows: number } }>, fallback: () => { cols: number; rows: number }): { cols: number; rows: number } {
  for (const handle of handles) {
    const dims = handle.dimensions();
    if (dims.cols > 2 && dims.rows > 1) return dims;
  }
  return fallback();
}

export function App(props: { bridge?: KairosBridge; layout?: Layout; drafts?: DraftData; mobileConnection?: ConnectionInfo | null }) {
  const bridge = useMemo(() => props.bridge ?? hostBridge(), [props.bridge]);
  const layout = useMemo(() => props.layout ?? chooseLayout(), [props.layout]);
  // Draft screens (parity.ts status "draft") show demo data until their mobile sources go live.
  // Made-up content for the phone's unbuilt screens (Files, Plan, Evidence, prototypes) is for the
  // demo only; a real build shows those parts once they read real data.
  const drafts = useMemo(() => props.drafts ?? (isDemoBridge(bridge) ? demoDrafts() : null), [props.drafts, bridge]);
  const model = useMemo(() => new ListModel(bridge), [bridge]);
  const [daemonReady, setDaemonReady] = useState(false);
  const onReady = useCallback(() => setDaemonReady(true), []);
  useModelCatalog(bridge, daemonReady);
  // KAI-094 strategy section 4: the Remote access pill (queue rail footer) and panel (a sheet over the workbench).
  const remote = useMemo(() => new RemoteStore(bridge), [bridge]);
  const [remoteOpen, setRemoteOpen] = useState(false);
  // KAI-193 L4 (M21 section 10): the sync pill in the title bar and Settings › Devices share one store.
  const sync = useMemo(() => new SyncStore(bridge), [bridge]);
  // KAI-195: the updates pill and Settings › General › Updates share one store.
  const updates = useMemo(() => new UpdatesStore(bridge), [bridge]);
  const [settingsSeq, setSettingsSeq] = useState(0);
  // KAI-127: Focus Queue's Settings page covers the workbench, like Remote access.
  const [settingsOpen, setSettingsOpen] = useState(false);
  // KAI-130: the task map (dependency tree, Kanban board, grid list) also covers the workbench.
  const [taskMapView, setTaskMapView] = useState<TaskMapView | null>(null);
  // KAI-128: the Schedule page. Its open state lives in the shared schedule model, so the rail toggle,
  // the header link, the Process board's card, and the palette all show and flip the same state.
  const schedule = useMemo(() => scheduleModelFor(bridge), [bridge]);
  const scheduleSnap = useScheduleSnapshot(schedule);
  const scheduleOpen = scheduleSnap.pageOpen && layout !== "mobile";
  const openTaskMap = useCallback((view: TaskMapView | null) => { setRemoteOpen(false); setSettingsOpen(false); schedule.setPageOpen(false); setTaskMapView(view); }, [schedule]);
  const closeTaskMap = useCallback(() => setTaskMapView(null), []);
  const openSettings = useCallback(() => { setRemoteOpen(false); setTaskMapView(null); schedule.setPageOpen(false); setSettingsOpen(true); }, [schedule]);
  // Settings opens at its Updates card, not the top of General: the pill is about that card.
  const [settingsSection, setSettingsSection] = useState<string | undefined>(undefined);
  const closeSettings = useCallback(() => setSettingsOpen(false), []);
  // Every way out of Settings forgets the section, so the next opening starts at the top.
  if (!settingsOpen && settingsSection !== undefined) setSettingsSection(undefined);
  // The pill opens Settings on Devices, remounting the page if it is already open on another tab.
  const openDevices = useCallback(() => { saveSettingsTab(browserStorage(), "devices"); setSettingsSeq((n) => n + 1); openSettings(); }, [openSettings]);
  // The updates pill opens Settings on General, where Updates is the first card.
  const openUpdates = useCallback(() => { saveSettingsTab(browserStorage(), "general"); setSettingsSection(UPDATES_CARD_ID); setSettingsSeq((n) => n + 1); openSettings(); }, [openSettings]);
  const openRemote = useCallback(() => { schedule.setPageOpen(false); setRemoteOpen(true); }, [schedule]);
  const openReportSettings = useCallback(() => openReportsSettings(browserStorage(), openSettings), [openSettings]);
  const openSchedule = useCallback(() => { setRemoteOpen(false); setSettingsOpen(false); setTaskMapView(null); schedule.setPageOpen(true); }, [schedule]);
  const closeSchedule = useCallback(() => schedule.setPageOpen(false), [schedule]);
  const toggleSchedule = useCallback(() => (schedule.current.pageOpen ? closeSchedule() : openSchedule()), [schedule, openSchedule, closeSchedule]);
  // The Process board's card opens the page through the model directly; opening it closes the others.
  // The close runs in the model's listener (an external event), not during render or an effect body.
  useEffect(() => schedule.subscribe(() => {
    if (!schedule.current.pageOpen) return;
    setRemoteOpen(false); setSettingsOpen(false); setTaskMapView(null);
  }), [schedule]);
  const listState = useSyncExternalStore(
    useCallback((notify: () => void) => model.subscribe(() => notify()), [model]),
    () => model.current, () => model.current,
  );

  // Terminal handles per open agent panel: the rail restores focus to the
  // terminal the user last worked in, and launches size to it.
  const terminals = useRef(new Map<string, TerminalViewHandle>());
  const onTerminalHandle = useCallback((agentId: string, handle: TerminalViewHandle | null) => {
    if (handle === null) terminals.current.delete(agentId);
    else terminals.current.set(agentId, handle);
  }, []);

  const storage = useMemo(() => browserStorage(), []);
  const controller = useMemo(() => {
    const initialAgentId = readStored(SELECTED_AGENT_KEY, storage);
    return new WorkbenchController({
      windowId: MAIN_WINDOW_ID,
      storage,
      initialAgentId,
      taskForAgent: (agentId) => taskForAgent(model.current, agentId),
      // Before the list loads, the template asks the daemon which task owns the agent.
      resolveTask: async (agentId) => {
        const res = await bridge.ksp.call("agent.get", { agent_id: agentId }) as { agent?: { task_id?: unknown } };
        return typeof res.agent?.task_id === "string" ? res.agent.task_id : null;
      },
      // KAI-122 lane F: entering Review opens the task's plan.md only when the file is there.
      planExists: async (taskId) => {
        // One frame first: Review's render (the queue rail closes with the switch) has committed
        // before the plan's column is fitted, however fast the lookup answers.
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        const [stat] = await statFiles(bridge, { kind: "task", task_id: taskId }, [REVIEW_PLAN_PATH]);
        return stat?.exists === true && stat.kind !== "dir";
      },
      // KAI-298: entering Review's project view opens the project's central plan or master plan.
      projectPlan: async (projectId) => {
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
        return resolveProjectPlan(projectId, (root, paths) => statFiles(bridge, root, paths));
      },
      // KAI-241: with no task picked, Review shows the rail's project; All has no repository to show.
      currentProject: () => {
        const { phase, selectedProjectId } = model.current;
        return phase === "ready" && !isAppProject(selectedProjectId) ? selectedProjectId : null;
      },
      onLog: (entry) => console.info(`[workbench] ${entry}`),
    });
  }, [bridge, model, storage]);
  useEffect(() => () => controller.dispose(), [controller]);

  // KAI-241: a Review with nothing to show fills with the project once the list loads, and a project
  // view follows the rail to another project.
  const railProject = listState.phase === "ready" && !isAppProject(listState.selectedProjectId) ? listState.selectedProjectId : null;
  useEffect(() => controller.projectShown(railProject), [controller, railProject]);
  // KAI-298: a value revealed in another project's vault hides when the rail switches projects, and
  // every revealed value hides when the window does.
  useEffect(() => hideOtherVaults(bridge, railProject), [bridge, railProject]);
  useEffect(() => {
    if (typeof document === "undefined") return;
    const onHide = () => { if (document.visibilityState === "hidden") hideOtherVaults(bridge, null); };
    document.addEventListener("visibilitychange", onHide);
    return () => document.removeEventListener("visibilitychange", onHide);
  }, [bridge]);

  // KAI-095 first-run walkthrough: starts once the first list load lands, so
  // its goal steps compare against real projects and tasks; View options
  // › Replay tour replays it. The desktop's appearance applies before the first render (main.tsx imports
  // theme/appearance-boot.ts); the phone applies its own theme (mobile/entry.tsx), so App sets none.
  // null until the user opens or closes it: then a first run shows it once the list is ready.
  const [tourChoice, setTourOpen] = useState<boolean | null>(null);
  const tourAuto = useMemo(() => shouldAutoStart(storage), [storage]);
  const tourOpen = tourChoice ?? (tourAuto && listState.phase === "ready");
  const finishTour = useCallback(() => { setTourOpen(false); markCompleted(storage); }, [storage]);
  const wb = useControllerSnapshot(controller);

  // KAI-087 shell state: the redesign moves these into persisted view preferences.
  // KAI-122: the queue rail follows the work mode (shell/rail-visibility.ts). Whatever changes
  // the mode (switcher, palette, shortcut, a restored layout) lands in wb.mode, so the reset
  // happens here during render, before the shell paints with the old mode's rail.
  const [railState, setRailState] = useState<RailState>(() => railForMode(wb.mode));
  const rail = railInMode(railState, wb.mode);
  if (rail !== railState) setRailState(rail);
  const sidebarVisible = rail.visible;
  const [inspectorVisible, setInspectorVisible] = useState(false);
  // KAI-231: one open flag; the qchatSide preference puts the chat over the queue rail or in the
  // inspector column, so changing it (Settings, a drag) moves an open chat.
  const [qchatWanted, setQChatOpen] = useState(false);
  const { qchatSide: qchatPreference, experimental } = useViewPrefs();
  // Queue chat is experimental: turning experimental features off closes it, wherever it was docked,
  // and turning them on again does not reopen it.
  const qchatOpen = experimental && qchatWanted;
  const [seenExperimental, setSeenExperimental] = useState(experimental);
  if (seenExperimental !== experimental) {
    setSeenExperimental(experimental);
    if (!experimental) setQChatOpen(false);
  }
  // KAI-298: entering Project Review opens QChat's App Assistant / Orchestrator pane on the right-hand
  // side whatever side the chat docks on; closing or dragging it holds until they leave Project Review.
  // With experimental features off there is no Queue chat, so Project Review opens without it.
  const [projectChat, setProjectChat] = useState<ProjectReviewChat>(PROJECT_REVIEW_CHAT_IDLE);
  const projectReview = experimental && inProjectReview(wb.mode, wb.shownProjectId);
  if (projectChat.inReview !== projectReview) {
    const step = projectReviewChatStep(projectChat, projectReview, qchatOpen);
    setProjectChat(step.state);
    if (step.openRail) setRailState(railOpened(rail, wb.mode));
    if (step.chatOpen !== null) setQChatOpen(step.chatOpen);
  }
  const qchatSide = qchatShownSide(qchatPreference, projectChat);
  /** Opening or closing QChat by the user: a close ends Project Review's right-side override. */
  const setChatOpen = useCallback((open: boolean) => {
    setQChatOpen(open);
    if (!open) setProjectChat(projectReviewChatClosed);
  }, []);
  const [seenQChatSide, setSeenQChatSide] = useState(qchatSide);
  if (seenQChatSide !== qchatSide) {
    setSeenQChatSide(qchatSide);
    // A chat moved to the left shows even where the mode had closed the rail.
    if (qchatOpen && qchatSide === "left") setRailState(railOpened(rail, wb.mode));
  }
  const qchatRight = qchatOpen && qchatSide === "right";
  // In Supervise on a narrow window the queue rail and the right column (task details, Queue chat
  // docked right) take turns, so the work between them keeps room: the right column hides the rail
  // while it is open, and the rail comes back when it closes. Review and Prototype float the rail
  // over the work instead (railFloatsIn, below), which takes no width, so there they never take turns.
  const narrowWindow = useMediaQuery(NARROW_WINDOW_QUERY);
  const rightOpen = qchatRight || inspectorVisible;
  const sidebarShown = sidebarVisible && !(narrowWindow && rightOpen && !railFloatsIn(wb.mode, narrowWindow));
  const qchatShown = qchatRight || (qchatOpen && sidebarShown);
  // In Review and Prototype the rail floats over the work on a narrow window (railFloatsIn). A pick
  // in it closes it; a task chosen with the pointer is a pick, one moved to with j/k is not.
  const railFloats = sidebarShown && railFloatsIn(wb.mode, narrowWindow);
  const floatingRail = useRef(false);
  useLayoutEffect(() => { floatingRail.current = railFloats; }, [railFloats]);
  const closeFloatingRail = useCallback(() => {
    // The mode now: a mode change right after (⌘J, ⌘1) must not close the next mode's rail.
    const mode = controller.current.mode;
    if (floatingRail.current) setRailState((state) => railClosed(state, mode));
  }, [controller]);
  const [qchatDrag, setQChatDrag] = useState<QChatDockDrag | null>(null);
  // KAI-298: docking by drag is the user's choice of side, so it ends Project Review's right-side override.
  const qchatDock: QChatDock = useMemo(() => ({
    onDrag: setQChatDrag,
    onDock: (side) => {
      viewPrefs.update({ qchatSide: side });
      setProjectChat(projectReviewChatClosed);
      setQChatOpen(true);
      if (side === "left") setRailState((state) => railOpened(state, controller.current.mode));
    },
  }), [controller]);
  const toggleSidebar = useCallback(() => {
    if (narrowWindow && rightOpen && !railFloatsIn(controller.current.mode, narrowWindow)) {
      // The rail asked for: the right column gives up the room.
      setQChatOpen((open) => (qchatRight ? false : open));
      setInspectorVisible(false);
      setRailState((state) => railOpened(state, controller.current.mode));
      return;
    }
    setRailState((state) => railToggled(state, controller.current.mode));
    // A rail that opens over the work takes the focus, so Escape reaches it (a terminal or the chat
    // under it would keep the key) and Tab moves through it. ⌘F's search field keeps the focus it takes.
    if (!sidebarShown && railFloatsIn(controller.current.mode, narrowWindow)) {
      requestAnimationFrame(() => {
        const rail = document.querySelector<HTMLElement>(".shell-sidebar.floating");
        // The tour's callout (a dialog) keeps its focus on Next while it shows the queue.
        if (rail === null || rail.contains(document.activeElement) || document.querySelector("[role=dialog]") !== null) return;
        (rail.querySelector<HTMLElement>(".fq-card.selected .task-title") ?? rail.querySelector<HTMLElement>(".task-title") ?? rail.querySelector<HTMLElement>(".fq-views"))?.focus();
      });
    }
  }, [controller, narrowWindow, rightOpen, qchatRight, sidebarShown]);
  // With Queue chat beside the queue, the inspector button brings the task details back.
  const toggleInspector = useCallback(() => {
    if (qchatRight) { setChatOpen(false); setInspectorVisible(true); return; }
    setInspectorVisible((v) => !v);
  }, [qchatRight, setChatOpen]);
  const toggleQChat = useCallback(() => {
    setChatOpen(!qchatShown);
    if (!qchatShown && qchatSide === "left") setRailState((state) => railOpened(state, controller.current.mode));
  }, [qchatShown, qchatSide, controller, setChatOpen]);
  // KAI-203: the usage meters show the open project's providers; null under All or no project.
  const usageProviders = useMemo(() => (listState.selectedProjectId == null || isAppProject(listState.selectedProjectId) ? null : projectProviders(listState.tasks)),
    [listState.selectedProjectId, listState.tasks]);
  const shownProject = listState.projects.find((p) => p.project_id === listState.selectedProjectId) ?? null;
  // KAI-122 lane D: the task badge opens the rail (never closes it), to switch tasks in one click.
  const openRail = useCallback(() => setRailState((state) => railOpened(state, controller.current.mode)), [controller]);
  // The tour shows the queue for its queue steps: on a narrow Supervise window that closes the right column too.
  const revealRail = useRef(() => {});
  useLayoutEffect(() => { revealRail.current = () => { if (!sidebarShown) toggleSidebar(); }; });
  const showQueue = useCallback(() => revealRail.current(), []);
  // ⌘F opens the rail's search, and the rail first when it is hidden (Review hides it), unless an
  // editor or a field has focus (the editor has its own find). A component key, not a reserved one
  // (commands/README.md): in an editor, ⌘F stays the editor's find.
  const [railSearch, setRailSearch] = useState(false);
  const findInRail = useEffectEvent(() => {
    if (!sidebarShown) toggleSidebar();
    // Queue chat over the rail hides the search row: searching leaves the chat first.
    if (qchatOpen && qchatSide === "left") setQChatOpen(false);
    setRailSearch(true);
    // A field that is already open takes focus now; a new one takes it as it mounts (autoFocus).
    document.querySelector<HTMLInputElement>(".queue-rail .fq-search input")?.focus();
  });
  useEffect(() => {
    if (layout === "mobile") return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.shiftKey || event.altKey || event.key.toLowerCase() !== "f") return;
      const target = event.target instanceof Element ? event.target : null;
      if (target !== null && target.closest("input, textarea, select, [contenteditable], .cm-editor") !== null) return;
      if (layerOpen()) return;
      event.preventDefault();
      findInRail();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [layout]);
  // It names the agent the mode's hierarchy shows (Review's Changes list, Prototype's workspace
  // tree), so it always matches that list; picking another agent retargets both together.
  // KAI-179: Review of an agentless task names that task (shownTaskId).
  // KAI-183: Review's project layout names the project instead.
  const reviewedTask = useMemo(() => badgeTask(listState, wb.shownAgentId) ?? badgeTaskById(listState, wb.shownTaskId) ?? badgeProject(listState, wb.shownProjectId),
    [listState, wb.shownAgentId, wb.shownTaskId, wb.shownProjectId]);

  // Task details while the rail has no selection (a restart with the rail closed): the task
  // the toolbar names, from the open agent, else the task Review shows.
  const inspectorAgent = wb.selectedAgentId ?? wb.shownAgentId;
  const inspectorFallback = (inspectorAgent === null ? null : taskOfAgent(listState.tasks, listState.closedTasks ?? [], inspectorAgent)?.task_id) ?? wb.shownTaskId;

  // M16 section 3.1 step 1: the listener registers before beginLoad.
  useEffect(() => {
    if (!daemonReady) return;
    const off = bridge.ksp.onEvent((msg) => model.handleMessage(msg));
    void model.load();
    return () => { off(); model.dispose(); };
  }, [bridge, model, daemonReady]);

  // KAI-128: the schedule model follows kairosd for the app's life (the header count, the page, the phone).
  useEffect(() => { if (daemonReady) schedule.attach(model); }, [schedule, model, daemonReady]);

  // KAI-161: Desktop <-> Mobile Appearance sync through kairosd's settings.json and live settings.changed events.
  useEffect(() => {
    if (!daemonReady || isDemoBridge(bridge)) return;
    const syncer = new AppearanceSyncController({
      bridge,
      role: layout === "mobile" ? "mobile" : "desktop",
      canWrite: () => layout !== "mobile" || allows(deviceAccess(bridge), "operate"),
    });
    void syncer.start();
    return () => syncer.dispose();
  }, [bridge, daemonReady, layout]);

  // KAI-306: a paired phone reports its own settings to the Mac and applies what the Mac changed.
  useEffect(() => {
    if (!daemonReady || deviceAccess(bridge).kind !== "remote") return;
    const reporter = new DeviceSettingsReporter({ bridge });
    reporter.start();
    return () => reporter.dispose();
  }, [bridge, daemonReady]);

  // The Prototype tab's queue count: canvases whose agent is parked awaiting the user (canvas
  // presence "listening"). Event-driven, never clock-driven (F3): on load, on every task/agent
  // event (an agent that just opened a canvas reports status right after), and on entering
  // Prototype mode. The badge refreshes outside the mode too, so the count is obvious from anywhere.
  // `any` says the project has a canvas at all, which is what shows the Prototype tab.
  const [canvases, setCanvases] = useState({ awaiting: 0, any: false });
  useEffect(() => {
    if (!daemonReady) return; // the phone reads it too: it shows its Prototype tab the same way
    const flags = { stopped: false, inFlight: false, again: false };
    const refresh = async (): Promise<void> => {
      if (flags.inFlight) { flags.again = true; return; }
      flags.inFlight = true;
      try {
        const sessions = await listCanvases(bridge);
        if (!flags.stopped) setCanvases({ awaiting: awaitingCount(sessions), any: sessions.length > 0 });
      } catch {
        // A daemon without canvases keeps the last count; the panel itself reports the error.
      } finally {
        flags.inFlight = false;
        if (flags.again && !flags.stopped) { flags.again = false; void refresh(); }
      }
    };
    void refresh();
    const off = model.onEvent(() => { void refresh(); });
    return () => { flags.stopped = true; off(); };
  }, [bridge, model, daemonReady, layout, wb.mode]);

  // KAI-094: one remote.status read once the daemon is ready, then remote.state pushes. The phone has no panel.
  useEffect(() => (daemonReady && layout !== "mobile" ? remote.start() : undefined), [remote, daemonReady, layout]);
  useEffect(() => (daemonReady && layout !== "mobile" ? sync.start() : undefined), [sync, daemonReady, layout]);
  // KAI-300: this Mac's name for the device each agent runs on, from the same store's peer.list.
  useEffect(() => {
    setThisDeviceLabel(sync.current.peers?.label);
    return sync.subscribe((view) => setThisDeviceLabel(view.peers?.label));
  }, [sync]);
  // A matched join request (notification click or the host banner's Review) opens Settings › Devices.
  useEffect(() => (daemonReady && layout !== "mobile" ? updates.start() : undefined), [updates, daemonReady, layout]);
  useEffect(() => sync.setOpener(openDevices), [sync, openDevices]);

  const focusedTerminal = (): TerminalViewHandle | undefined => {
    const id = controller.current.selectedAgentId;
    return id !== null ? terminals.current.get(id) : undefined;
  };

  const dimensions = () => {
    const focused = focusedTerminal();
    return launchDimensions(focused !== undefined ? [focused, ...terminals.current.values()] : [...terminals.current.values()], () => {
      const host = typeof document === "undefined" ? null : document.querySelector<HTMLElement>(".wb-host");
      return host === null || host.clientWidth === 0 ? { cols: 80, rows: 24 } : terminalDimensions(host);
    });
  };

  // WorkbenchIntents: the rail's only way into the workbench. Every call is a
  // user action; agent output and attention never reach these (M14 focus rules).
  // Each one also closes the Remote access sheet (KAI-094) and the Settings page (KAI-127), so the
  // workbench shows what was picked.
  const showWorkbench = useCallback(() => { setRemoteOpen(false); setSettingsOpen(false); setTaskMapView(null); schedule.setPageOpen(false); closeFloatingRail(); }, [schedule, closeFloatingRail]);
  const intents: WorkbenchIntents = useMemo(() => ({
    openAgent: (agentId) => { showWorkbench(); controller.openAgent(agentId); },
    openDocument: (root, path, title) => { showWorkbench(); controller.openDocument(root, path, title); },
    openFiles: (root, title) => { showWorkbench(); controller.openFiles(root, title); },
    setMode: (mode) => { showWorkbench(); controller.setMode(mode); },
    openEditor: (root, path, title) => { showWorkbench(); controller.openEditor(root, path, title); },
    openEvidence: (taskId, title) => { showWorkbench(); controller.openEvidence(taskId, title); },
    openLibrary: (taskId, title) => { showWorkbench(); controller.openLibrary(taskId, title); }, // KAI-115
    // KAI-091 lane 9: Review mode's changed files and diffs.
    openChanges: (agentId) => { showWorkbench(); controller.openChanges(agentId); },
    openDiff: (agentId, path, oldPath) => { showWorkbench(); controller.openDiff(agentId, path, oldPath ?? null); },
    // KAI-221: Review's "Edit files": a changed file opens editable, its changed lines marked.
    editFile: (agentId, path) => { showWorkbench(); controller.editFile(agentId, path); },
    // KAI-110 lane 4: the full-screen Process view, guidelines, and the project map.
    openDevelopment: () => { showWorkbench(); controller.openDevelopment(); },
    openGuideline: (name) => { showWorkbench(); controller.openGuideline(name); },
    openProjectMap: () => { showWorkbench(); controller.openProjectMap(); },
    // KAI-183: Settings' project files open in Review's project layout.
    openProjectDocument: (projectId, path, title) => { showWorkbench(); controller.openProjectDocument(projectId, path, title); },
    // KAI-241: the project's own view in Review: its main branch, worktree and docs.
    selectProject: (projectId) => { setSettingsOpen(false); controller.selectProject(projectId); },
    openProject: (projectId) => { showWorkbench(); controller.openProject(projectId); },
    // KAI-298: the project's full Vault Manager, beside Review's project tabs.
    openProjectVault: (projectId) => { showWorkbench(); controller.openProjectVault(projectId); },
    // KAI-121: a selected task card highlights its agent in the multiplexer.
    selectTask: (taskId, agentId, options) => { setSettingsOpen(false); if (options?.pick === true && lastInputWasPointer()) closeFloatingRail(); controller.selectTask(taskId, agentId); },
    // KAI-295: a task named in Settings shows in the sidebar; Settings stays open.
    revealTask: (taskId) => {
      setRailState((state) => railOpened(state, controller.current.mode));
      void revealAnywhere(bridge, model, taskId).catch((error: unknown) => console.info(`[settings] task ${taskId} not shown: ${(error as Error).message}`));
    },
  }), [bridge, controller, model, showWorkbench, closeFloatingRail]);
  // The View menu's last section: the window's own actions.
  const appViewItems = (): MenuItem[] => {
    const noProcess = listState.selectedProjectId == null || isAppProject(listState.selectedProjectId);
    return [
      // The task details column is occasional, so it is a View menu item, not a toolbar button.
      { label: "Task details", checked: inspectorVisible && !qchatRight, onSelect: toggleInspector },
      { label: "Reset layout", onSelect: () => controller.resetLayout() },
      ...(experimental ? [{ label: "Process view", hint: noProcess ? "Pick a project" : formatShortcut(RESERVED_SHORTCUTS["process.open"]!, detectPlatform()), disabled: noProcess, onSelect: () => intents.openDevelopment?.() }] : []),
      { label: "Replay tour", onSelect: () => setTourOpen(true) },
    ];
  };


  // KAI-118, M20 native notifications: the desktop claims and shows banners for attention.raised
  // events (never a focus change); a clicked banner selects its task's project and opens the agent,
  // which is the user's own act. The phone has no OS channel (companion push is post-MVP).
  useEffect(() => {
    if (!daemonReady || layout === "mobile" || bridge.notifications === undefined) return;
    const notifier = new OsNotifier({ bridge, log: (line) => console.info(`[notify] ${line}`) });
    const offEvents = model.onEvent((msg) => notifier.handle(msg));
    // KAI-154: "Orchestrator needs you" banners, polled only while Watch agents is on.
    const orchestrator = new OrchestratorNotifier({ bridge, log: (line) => console.info(`[notify] ${line}`) });
    orchestrator.start();
    const offClicks = bridge.notifications.onClick((click) => {
      // KAI-193 L4: a host record with no task may be a Mac asking to join (reason peer_join): open
      // Settings › Devices on its approval sheet. Otherwise the targets below.
      const join = click.task_id == null && click.agent_id == null ? sync.requestApproval(click.attention_id).catch(() => false) : Promise.resolve(false);
      void join.then((approving) => approving ? null
        // KAI-156: a kairos notify banner with an attached file opens that file.
        : noticeTarget(bridge, click.attention_id, click.task_id).catch(() => null).then(async (notice) => {
        if (notice === null) return false;
        if (notice.projectId !== null && notice.projectId !== model.current.selectedProjectId) await model.selectProject(notice.projectId);
        intents.openDocument({ kind: "task", task_id: notice.taskId }, notice.path, notice.name);
        return true;
      }).then((opened) => opened ? null : clickTarget(bridge, click.agent_id, click.task_id)).then(async (target) => {
        if (target === null) return;
        if (target.projectId !== null && target.projectId !== model.current.selectedProjectId) await model.selectProject(target.projectId);
        intents.openAgent(target.agentId);
      })).catch((error: unknown) => console.info(`[notify] click not opened: ${(error as Error).message}`));
    });
    return () => { offEvents(); offClicks(); notifier.flush(); orchestrator.stop(); };
  }, [bridge, model, daemonReady, layout, intents, sync]);

  // KAI-154: a Needs-you card's Open agent, as a clicked banner opens it: its project first.
  const openAgentAnywhere = useCallback((agentId: string) => {
    void clickTarget(bridge, agentId, null).then(async (target) => {
      if (target === null) return;
      if (target.projectId !== null && target.projectId !== model.current.selectedProjectId) await model.selectProject(target.projectId);
      intents.openAgent(target.agentId);
    }).catch((error: unknown) => console.info(`[qchat] agent not opened: ${(error as Error).message}`));
  }, [bridge, model, intents]);

  // KAI-128: the Schedule page's Open task, as the task map's open: the lead agent, else the task's
  // plan, and the rail shows the task. A task outside the shown project switches to its project first.
  const openScheduledTask = useCallback((taskId: string) => {
    schedule.setPageOpen(false);
    void (async () => {
      const shown = model.current;
      let task: QueueTask | null = shown.tasks.find((t) => t.task_id === taskId) ?? shown.closedTasks?.find((t) => t.task_id === taskId) ?? null;
      if (task === null) {
        try {
          const res = await bridge.ksp.call("task.get", { task_id: taskId }) as { task?: QueueTask };
          task = res.task ?? null;
        } catch (error) {
          console.info(`[schedule] task ${taskId} not opened: ${(error as Error).message}`);
          return;
        }
        if (task === null) return;
        if (task.project_id !== model.current.selectedProjectId) await model.selectProject(task.project_id);
      }
      const lead = leadAgent(task.agents ?? []);
      if (lead !== null) intents.openAgent(lead.agent_id);
      else intents.openDocument({ kind: "task", task_id: task.task_id }, "plan.md", `${taskHandle(task)} plan`);
      if (typeof task.key === "string" && task.key !== "") requestReveal(task.key);
    })();
  }, [bridge, model, intents, schedule]);
  // KAI-241: a task picked in the title's search: its lead agent in the current mode, else (no agent
  // yet) Review on the task itself. The rail selects it too.
  const openReviewTask = useCallback((taskId: string) => {
    const { tasks, closedTasks } = model.current;
    const task = tasks.find((t) => t.task_id === taskId) ?? closedTasks?.find((t) => t.task_id === taskId);
    if (task === undefined) return;
    const lead = leadAgent(task.agents ?? []);
    if (lead !== null) intents.openAgent(lead.agent_id);
    else { intents.selectTask?.(taskId, null); intents.setMode("review"); }
    if (typeof task.key === "string" && task.key !== "") requestReveal(task.key);
  }, [model, intents]);
  const scheduleProjects = useMemo(() => listState.projects.map((p) => ({ id: p.project_id, name: p.name })), [listState.projects]);

  const services: WorkbenchServices = useMemo(() => ({ model, controller, onTerminalHandle }), [model, controller, onTerminalHandle]);

  // KAI-097 mobile shell: one agent screen at a time. The workbench controller
  // selects only among mounted Dockview panels, so the phone keeps its own
  // selection under the same preference key.
  const [mobileAgent, setMobileAgent] = useState<string | null>(() => readStored(SELECTED_AGENT_KEY, storage));
  const openMobileAgent = useCallback((agentId: string) => {
    setMobileAgent(agentId);
    writeStored(SELECTED_AGENT_KEY, agentId, storage); // A lost preference only means the user selects again (M15 section 2).
  }, [storage]);
  const closeMobileAgent = useCallback(() => {
    setMobileAgent(null);
    try { storage?.removeItem(SELECTED_AGENT_KEY); } catch { /* Selection is a preference. */ }
  }, [storage]);
  const mobileTerminal = useCallback((handle: TerminalViewHandle | null) => {
    if (mobileAgent !== null) onTerminalHandle(mobileAgent, handle);
  }, [mobileAgent, onTerminalHandle]);

  return (
    <BridgeContext.Provider value={bridge}>
      <WorkbenchIntentsContext.Provider value={intents}>
      <WorkbenchServicesContext.Provider value={services}>
      <div className={layout === "mobile" ? "app mobile" : "app"}>
        {daemonReady && layout === "mobile" ? (
          <MobileShell bridge={bridge} model={model} selectedAgentId={mobileAgent} onOpenAgent={openMobileAgent} onCloseAgent={closeMobileAgent}
            onTerminalHandle={mobileTerminal} drafts={drafts} prototype={canvases.any} demo={isDemoBridge(bridge)} connection={props.mobileConnection ?? null} />
        ) : daemonReady ? (
          <AppShell
            sidebarVisible={sidebarShown}
            sidebarFloating={railFloats} onDismissSidebar={closeFloatingRail}
            qchatDrag={qchatDrag}
            sidebar={<QueueRail bridge={bridge} model={model} intents={intents} selectedAgentId={wb.selectedAgentId} selectionSeq={wb.pickSeq} dimensions={dimensions}
              footer={<RemotePill store={remote} onOpen={openRemote} />}
              onOpenSettings={openSettings} taskMapView={taskMapView} onTaskMapView={openTaskMap}
              scheduleOpen={scheduleOpen} onToggleSchedule={toggleSchedule} onOpenSchedule={openSchedule} scheduledCount={scheduleSnap.scheduledCount}
              searchRequested={railSearch} onSearchHandled={() => setRailSearch(false)} qchatOpen={qchatOpen} {...(experimental ? { onQChatOpen: setChatOpen } : {})} qchatDock={qchatDock} onReviewJoin={(id) => sync.requestApproval(id)}
              qchatSide={qchatSide} />}
            toolbar={
              <>
                {/* The mode switch names the mode, so the toolbar has no separate title. Layout, Process (an
                    experimental feature) and the walkthrough live in the View menu. */}
                <ShellToolbar
                  badge={taskBadgeShownIn(wb.mode) ? <ScopePicker task={reviewedTask} mode={wb.mode} list={listState} current={reviewedTask?.taskId || wb.shownProjectId}
                    onPickTask={openReviewTask} onPickProject={(id) => intents.openProject?.(id)} onOpenQueue={openRail} onOpen={() => void model.expandClosed()} /> : undefined}
                  detail={wb.mode === "supervise" ? <SuperviseSummary /> : undefined}
                  pills={<><UpdatesPill store={updates} onOpen={openUpdates} /><SyncPill store={sync} onOpen={openDevices} /></>}
                  status={<NeedsYou />}
                  viewMenu={wb.mode === "supervise" ? <SuperviseViewMenu appItems={appViewItems} /> : <ViewMenu appItems={appViewItems} />} sidebarVisible={sidebarShown} onToggleSidebar={toggleSidebar} />
                <ModeSwitcher mode={wb.mode} onMode={intents.setMode} badges={{ prototype: canvases.awaiting }} prototype={canvases.any} />
              </>
            }
            content={
              <>
                <Workbench controller={controller} />
                {remoteOpen ? (
                  <div className="remote-sheet">
                    <RemotePanel store={remote} projects={listState.projects} onClose={() => setRemoteOpen(false)} />
                  </div>
                ) : null}
                {taskMapView !== null ? <TaskMapPage bridge={bridge} model={model} intents={intents} view={taskMapView} onView={openTaskMap} onClose={closeTaskMap} /> : null}
                {settingsOpen ? <SettingsPage key={settingsSeq} bridge={bridge} model={model} intents={intents} onClose={closeSettings}
                  sync={sync} updates={updates} section={settingsSection} openRemote={() => { setSettingsOpen(false); openRemote(); }} /> : null}
                {scheduleOpen ? (
                  <SchedulePage data={scheduleSnap.data} actions={schedule.actions} projects={scheduleProjects} selectedProjectId={listState.selectedProjectId ?? null}
                    openTask={openScheduledTask} close={closeSchedule} openReportSettings={openReportSettings} />
                ) : null}
              </>
            }
            inspector={qchatRight
              ? <QChatSidePanel bridge={bridge} projects={listState.projects} onSelectProject={(id) => { void model.selectProject(id); }} projectId={isAppProject(listState.selectedProjectId) ? null : listState.selectedProjectId ?? null} projectName={isAppProject(listState.selectedProjectId) ? null : shownProject?.name ?? null} onClose={() => setChatOpen(false)} dock={qchatDock} onOpenAgent={openAgentAnywhere}
                  {...(projectChat.rightChat ? { preferMode: "assistant" as const, preferSeq: projectChat.assistantSeq } : {})} />
              : inspectorVisible ? <Inspector agentTask={{ model, taskId: inspectorFallback }} railShown={sidebarVisible} /> : undefined}
            statusBar={<StatusBar left={coordinatorProblem(listState, sidebarShown)} center={daemonReady ? <UsageMeters bridge={bridge} events={model} activeProviders={usageProviders} /> : null} />}
          />
        ) : (
          <div className="pane">
            <DaemonGate bridge={bridge} onReady={onReady} />
          </div>
        )}
        {/* KAI-091 lane 10: the command registry and Cmd+K palette (M14 focus rules B). */}
        {daemonReady && layout !== "mobile" ? <CommandHost bridge={bridge} model={model} controller={controller} intents={intents} listState={listState} toggleRail={toggleSidebar} toggleInspector={toggleInspector} openSettings={openSettings} openTaskMap={openTaskMap}
          scheduleOpen={scheduleOpen} toggleSchedule={toggleSchedule} qchatSideOpen={qchatShown} toggleQChat={toggleQChat} /> : null}
        {daemonReady && layout !== "mobile" ? <RoleLayer /> : null}{/* KAI-236 */}
        {layout !== "mobile" ? <LostSavesNotice /> : null}{/* KAI-306 */}
        {/* KAI-239: with the queue rail hidden, launches still being placed show over the workbench. */}
        {daemonReady && layout !== "mobile" && !sidebarShown ? <PlacementList bridge={bridge} floating /> : null}
        {daemonReady && layout !== "mobile" && tourOpen ? <Walkthrough bridge={bridge} state={listState} storage={storage} onFinish={finishTour} onShowQueue={showQueue} /> : null}
      </div>
      </WorkbenchServicesContext.Provider>
      </WorkbenchIntentsContext.Provider>
    </BridgeContext.Provider>
  );
}
