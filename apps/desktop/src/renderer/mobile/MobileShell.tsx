// The mobile layout: one screen at a time with a bottom tab bar, one tab per
// desktop viewer (parity.ts). App.tsx renders it in place of the sidebar and
// agent pane when chooseLayout() answers "mobile". Selection state (the open
// agent) is the same state the desktop layout keeps, owned by App.
// KAI-186 (the maintainer, 2026-12-10): five tabs. Files became Review (the selected task's changes, then
// the file browser); the old Review and the Process tabs are gone. On the Agent tab a pinch in shows
// the task's sessions (SessionGrid), and the Orchestrator opens from there read-only.
// The top bar is the screen title, the project picker (a native select), and icon buttons from ui/;
// the tab bar's items stay plain buttons (mobile.css gives them a focus ring).
// KAI-158 (the maintainer, 2026-12-18): no top bar on the Agent tab, whose screens name their task
// themselves, and the Settings gear is on the Tasks tab only.
import { CalendarClockIcon, ChevronDownIcon, SettingsIcon } from "lucide-react";
import { useRef, useState } from "react";
import type { KairosBridge } from "../bridge.js";
import { useListState } from "../hooks.js";
import type { ListModel } from "../load.js";
import type { TerminalViewHandle } from "../TerminalView.js";
import { AgentScreen } from "./AgentScreen.js";
import { TabIcon } from "./common.js";
import { Badge, IconButton, MenuButton, type MenuItem } from "../ui/index.js";
import { demoMessage } from "./demo-bridge.js";
import type { DraftData } from "./draft-sources.js";
import type { MobileTab } from "./parity.js";
import { PlansScreen } from "./PlansScreen.js";
import { PrototypeScreen } from "./PrototypeScreen.js";
import { ReviewScreen } from "./ReviewScreen.js";
import { sessionTaskOf } from "./review-model.js";
import { OrchestratorView, SessionGrid } from "./SessionGrid.js";
import { SettingsScreen, type ConnectionInfo } from "./SettingsScreen.js";
import { ScheduleScreen } from "./ScheduleScreen.js";
import { accessReason, allows, useDeviceAccess } from "./device-access.js";
import { scheduleModelFor } from "../schedule/model.js";
import { useScheduleSnapshot } from "../schedule/entry.js";
import { openAttentionCount, openAttentionTone, TasksScreen } from "./TasksScreen.js";
import { readStored, writeStored } from "../storage.js";

const TAB_KEY = "kairos.mobileTab";

export const MOBILE_TABS: readonly { tab: MobileTab; label: string }[] = [
  { tab: "tasks", label: "Tasks" },
  { tab: "agent", label: "Agent" },
  { tab: "review", label: "Review" },
  // "Docs", as on the Mac: plans, the library, and outputs are all a task's documents.
  { tab: "plans", label: "Docs" },
  { tab: "prototype", label: "Prototype" },
];

function rememberedTab(): MobileTab {
  const stored = readStored(TAB_KEY);
  const saved = stored === "files" ? "review" : stored; // KAI-186: Files became Review.
  return MOBILE_TABS.some((t) => t.tab === saved) ? (saved as MobileTab) : "tasks";
}

/** The top bar's project menu: one choice per project, the open one checked (KAI-114). */
export function phoneProjectItems(projects: readonly { project_id: string; name: string }[], selectedId: string | null, select: (projectId: string) => void): MenuItem[] {
  return projects.map((p): MenuItem => ({ kind: "radio", group: "project", label: p.name, checked: p.project_id === selectedId, onSelect: () => select(p.project_id) }));
}

export function MobileShell(props: {
  bridge: KairosBridge;
  model: ListModel;
  selectedAgentId: string | null;
  onOpenAgent: (agentId: string) => void;
  onCloseAgent: () => void;
  onTerminalHandle?: (handle: TerminalViewHandle | null) => void;
  /** Draft-screen data; the demo build passes demoDrafts(), a real build null. */
  drafts: DraftData | null;
  /** True once the project has a canvas (App reads canvas.list, as for the Mac's Prototype mode). */
  prototype?: boolean;
  /** True on the demo bridge: actions are disabled and a banner says so. */
  demo: boolean;
  initialTab?: MobileTab;
  /** Settings > Connection: the native app's pairing and link; null elsewhere (KAI-111). */
  connection?: ConnectionInfo | null;
  initialSettings?: boolean;
  /** KAI-128: open on the Schedule screen (tests). */
  initialSchedule?: boolean;
  /** KAI-186: open the Agent tab on its session grid (tests). */
  initialSessions?: boolean;
}) {
  const state = useListState(props.model);
  const [tab, setTabState] = useState<MobileTab>(() => props.initialTab ?? rememberedTab());
  const [settings, setSettings] = useState(props.initialSettings === true);
  // KAI-128: the Schedule screen opens from the Tasks tab's top-bar button, over the Tasks tab.
  const [scheduleShown, setSchedule] = useState(props.initialSchedule === true);
  const scheduleModel = scheduleModelFor(props.bridge);
  const scheduleSnap = useScheduleSnapshot(scheduleModel);
  const device = useDeviceAccess(props.bridge);
  // KAI-114: Task files on a task card opens Plans for that task.
  const [contextTaskId, setContextTaskId] = useState<string | null>(null);
  const bodyRef = useRef<HTMLElement>(null);
  // KAI-186: the Agent tab's session grid, or a task's Orchestrator opened from it.
  const [sessions, setSessions] = useState<{ kind: "grid" } | { kind: "orchestrator"; key: string } | null>(props.initialSessions === true ? { kind: "grid" } : null);
  const setTab = (next: MobileTab) => {
    setSettings(false);
    setSchedule(false);
    setSessions(null);
    // KAI-122: every tab opens at its top, so leaving the agent view resets it.
    if (next !== tab && bodyRef.current !== null) bodyRef.current.scrollTop = 0;
    setTabState(next);
    writeStored(TAB_KEY, next);
  };
  const project = state.projects.find((p) => p.project_id === state.selectedProjectId)?.name ?? "Kairos";
  // KAI-114: on a tab, the project name is the title and the project switcher, as on the desktop.
  const canSwitch = state.projects.length > 1;
  const attention = openAttentionCount(props.model);
  const attentionTone = openAttentionTone(props.model); // KAI-127: the Tasks badge's color
  const sessionTask = sessionTaskOf(state.tasks, props.selectedAgentId);
  const libraryTask = (contextTaskId !== null && state.tasks.some((t) => t.task_id === contextTaskId) ? contextTaskId : null) ?? (state.tasks.find((t) => t.agents?.some((a) => a.agent_id === props.selectedAgentId)) ?? state.tasks[0])?.task_id ?? null; // KAI-115
  const schedule = scheduleShown && !settings && tab === "tasks";
  const scheduled = scheduleSnap.scheduledCount;
  const shownSessions = tab === "agent" && !settings && sessionTask !== null ? sessions : null;
  // KAI-158: an open agent, its sessions and its Orchestrator name their task themselves, so they get
  // no top bar; the Agent tab's list of agents, with none open, keeps the project's.
  const overAgent = tab === "agent" && !settings && props.selectedAgentId !== null;
  const [agentFrom, setAgentFrom] = useState<"Tasks" | "Agents">("Tasks");
  // Back to the Agent tab's list puts focus on the row of the agent just closed, not on the page.
  const backToList = () => {
    const id = props.selectedAgentId;
    props.onCloseAgent();
    requestAnimationFrame(() => {
      const row = id === null ? null : bodyRef.current?.querySelector<HTMLElement>(`.m-inbox [data-agent-id="${CSS.escape(id)}"] .agent-title`);
      (row ?? bodyRef.current?.querySelector<HTMLElement>(".m-inbox .agent-title"))?.focus({ preventScroll: false });
    });
  };
  const subScreen = settings || schedule;
  const title = settings ? "Settings" : "Schedule";

  let screen;
  if (settings) screen = <SettingsScreen connection={props.connection ?? null} bridge={props.demo ? null : props.bridge} model={props.model} onClose={() => setSettings(false)} />;
  else if (schedule) screen = <ScheduleScreen bridge={props.bridge} actionsEnabled={!props.demo && allows(device, "operate")} actionsNote={accessReason(device, "operate", "Cancelling a schedule")} />;
  else switch (tab) {
    case "tasks":
      screen = <TasksScreen bridge={props.bridge} model={props.model} selectedAgentId={props.selectedAgentId} onOpenAgent={(id) => { setContextTaskId(null); setAgentFrom("Tasks"); props.onOpenAgent(id); setTab("agent"); }}
        onOpenContext={(taskId) => { setContextTaskId(taskId); setTab("plans"); }} />;
      break;
    case "agent":
      if (shownSessions?.kind === "grid" && sessionTask !== null) {
        screen = <SessionGrid bridge={props.bridge} model={props.model} task={sessionTask} currentAgentId={props.selectedAgentId} onClose={() => setSessions(null)}
          onOpenAgent={(id) => { setSessions(null); props.onOpenAgent(id); }} onOpenOrchestrator={(key) => setSessions({ kind: "orchestrator", key })} />;
      } else if (shownSessions?.kind === "orchestrator" && sessionTask !== null) {
        screen = <OrchestratorView bridge={props.bridge} taskKey={shownSessions.key} taskTitle={sessionTask.title} onBack={() => setSessions({ kind: "grid" })} />;
      } else {
        // An agent opened from the Agent tab's list goes back to that list; one opened from Tasks, to Tasks.
        screen = <AgentScreen bridge={props.bridge} model={props.model} agentId={props.selectedAgentId} backTo={agentFrom}
          onBack={() => { if (agentFrom === "Agents") backToList(); else setTab("tasks"); }}
          onOpenAgent={(id) => { if (props.selectedAgentId === null) setAgentFrom("Agents"); props.onOpenAgent(id); }}
          onClose={() => { props.onCloseAgent(); setTab("tasks"); }} {...(props.onTerminalHandle === undefined ? {} : { onTerminalHandle: props.onTerminalHandle })}
          {...(sessionTask === null ? {} : { onZoomOut: () => setSessions({ kind: "grid" }) })} />;
      }
      break;
    case "review":
      screen = <ReviewScreen bridge={props.bridge} model={props.model} selectedAgentId={props.selectedAgentId} {...(props.drafts === null ? {} : { files: props.drafts.files, fileContents: props.drafts.fileContents })} />;
      break;
    case "plans":
      // KAI-115: the library reads live for the open agent's task (else the first task) off the demo bridge.
      // KAI-156 lane D: Outputs reads the same task; the demo bridge answers it with demo files.
      screen = <PlansScreen {...(props.drafts === null ? {} : { plans: props.drafts.plans, evidence: props.drafts.evidence, library: props.drafts.library })} live={props.demo || libraryTask === null ? null : { bridge: props.bridge, taskId: libraryTask }}
        outputs={libraryTask === null ? null : { bridge: props.bridge, taskId: libraryTask }} />;
      break;
    case "prototype":
      // KAI-119: the paired gateway serves the editable canvas frame.
      screen = <PrototypeScreen sessions={props.drafts?.canvases ?? []} actionsEnabled={!props.demo} {...(props.demo ? {} : { bridge: props.bridge, gatewayOrigin: props.connection?.paired?.gateway ?? null })} />;
      break;
  }

  return (
    <div className="m-shell" data-tab={settings ? "settings" : tab}>
      {overAgent ? null : <header className="m-top">
        {/* A screen opened over a tab (Settings, Schedule) is the title; a tab's title is the
            project, since the tab bar already names the tab. */}
        {subScreen ? <span className="m-top-title">{title}</span> : canSwitch ? (
          <MenuButton variant="ghost" className="m-top-title m-top-project" ariaLabel={`Project: ${project}. Switch project`}
            label={<><span>{project}</span><ChevronDownIcon /></>} items={() => phoneProjectItems(state.projects, state.selectedProjectId, (id) => void props.model.selectProject(id))} />
        ) : <span className="m-top-title">{project}</span>}
        <span className="m-top-gap" />
        {props.demo ? <Badge tone="warning" dot>Demo</Badge> : null}
        {tab === "tasks" && !settings ? (
          // A toggle: the pressed state says whether Schedule is open, so the name stays the same. The count follows the icon.
          <IconButton className="m-top-schedule" pressed={schedule} onClick={() => setSchedule((v) => !v)} tooltip="Schedule"
            label={scheduled > 0 ? `Schedule, ${scheduled} scheduled` : "Schedule"}
            icon={<><CalendarClockIcon />{scheduled > 0 ? <Badge>{scheduled}</Badge> : null}</>} />
        ) : null}
        {tab === "tasks" || settings ? <IconButton pressed={settings} icon={<SettingsIcon />} label="Settings" onClick={() => setSettings((v) => !v)} /> : null}
      </header>}
      {props.demo && (tab === "tasks" || tab === "agent") && !settings && !schedule ? <div className="m-demo">{demoMessage()}</div> : null}
      <main className="m-body" ref={bodyRef}>{screen}</main>
      <nav className="m-tabs" aria-label="Views">
        {/* As on the Mac, Prototype appears once an agent has opened a prototype (or while it is the open tab). */}
        {MOBILE_TABS.filter((t) => t.tab !== "prototype" || tab === "prototype" || props.prototype === true || (props.drafts?.canvases.length ?? 0) > 0).map((t) => (
          <button key={t.tab} type="button" className={t.tab === tab && !settings ? "on" : ""} aria-current={t.tab === tab && !settings ? "page" : undefined} onClick={() => { if (t.tab === tab) { setSchedule(false); if (tab === "agent" && props.selectedAgentId !== null && !settings) props.onCloseAgent(); } setTab(t.tab); }}>
            <TabIcon tab={t.tab} />
            <span>{t.label}</span>
            {/* What needs the user, on every screen: the count of open attention, in its status color. */}
            {t.tab === "tasks" && attention > 0 ? <span className={attentionTone !== null ? `m-badge tone-${attentionTone}` : "m-badge"}>{attention}</span> : null}
          </button>
        ))}
      </nav>
    </div>
  );
}
