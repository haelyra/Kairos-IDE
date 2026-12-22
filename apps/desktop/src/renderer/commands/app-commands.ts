// KAI-091 lane 10: the app's commands and their enabled rules. The host supplies actions
// and reads a FocusContext at keydown (or when the palette opened); this file only decides.
// Rules (M14 focus rules, decision B): app shortcuts wait while a modal sheet is open;
// while the palette is open only Cmd+K (close) is live; Cmd+W closes a panel only when
// the focused panel is not a terminal, or that terminal does not hold the input lease.
import { detectPlatform, RESERVED_SHORTCUTS } from "./keyboard.js";
import { CommandRegistry, type CommandSpec } from "./registry.js";
import type { TaskMapView } from "../taskmap/model.js";
import type { WorkMode } from "../workbench/intents.js";

export type FocusContext = {
  /** Keyboard focus is inside a terminal view. */
  terminalFocused: boolean;
  /** That terminal holds the writer lease, so its keys reach the agent's PTY. */
  terminalHasLease: boolean;
  /** The workbench's active panel, if any. */
  activePanelId: string | null;
  /** A modal sheet (New Task, New Project) is open. */
  modalOpen: boolean;
  paletteOpen: boolean;
  /** A project is selected, so New Task has somewhere to go. */
  hasProject: boolean;
  /** KAI-325: the Process page is open, so the palette offers Close Process instead of Open Process. */
  processOpen?: boolean;
  /** KAI-128: the Schedule page is open, so the palette offers Close schedule instead of Open schedule. */
  scheduleOpen?: boolean;
  /** KAI-130 QChat port: Queue chat is open beside the queue, so the palette offers Close Queue chat. */
  qchatSideOpen?: boolean;
  /** KAI-231: Settings › General › Experimental is on, so the Queue chat command exists. */
  experimental?: boolean;
  /** Supervise is up: its agents grid is the mode itself, not a pane Cmd+W closes. */
  supervising?: boolean;
};

export const IDLE_CONTEXT: FocusContext = { terminalFocused: false, terminalHasLease: false, activePanelId: null, modalOpen: false, paletteOpen: false, hasProject: false };

export type AppActions = {
  togglePalette(): void;
  setMode(mode: WorkMode): void;
  newTask(): void;
  toggleRail(): void;
  closePanel(panelId: string): void;
  resetLayout(): void;
  toggleInspector(): void;
  /** KAI-119 (outline 3.4): open the compact queue window. Absent on hosts without windows. */
  openCompactQueue?(): void;
  /** KAI-325: opens the Process page on its last tab, or closes it. */
  toggleProcess?(): void;
  /** Shows the next agent that needs the user (the toolbar's "N need you"), in Supervise. */
  showNextAsking?(): void;
  /** KAI-127: opens the Settings page over the workbench (⌘,, the macOS convention). */
  openSettings?(): void;
  /** KAI-130: opens a task map view (dependency tree, Kanban board, grid list, board by device) over the workbench. */
  openTaskMap?(view: TaskMapView): void;
  /** KAI-128: opens or closes the Schedule page (Focus Queue's toggleSchedule). */
  toggleSchedule?(): void;
  /** KAI-130 QChat port: opens or closes the Queue chat side panel (Focus Queue's side-by-side Queue chat). */
  toggleQChat?(): void;
};

const TASK_MAP_COMMANDS: readonly { view: TaskMapView; title: string; keywords: string }[] = [
  { view: "tree", title: "Show task tree", keywords: "task map dependency tree graph dependencies waits on prerequisites" },
  { view: "board", title: "Show task board", keywords: "task map kanban columns status board" },

  { view: "grid", title: "Show task grid", keywords: "task map grid list cards" },
  { view: "devices", title: "Show tasks by device", keywords: "task map kanban board devices macs cluster nodes computers hosts" },
];

const free = (ctx: FocusContext): boolean => !ctx.modalOpen && !ctx.paletteOpen;

/** Commands for experimental features: off, and left out of the palette, until Experimental is on. */
export const EXPERIMENTAL_COMMANDS: ReadonlySet<string> = new Set(["qchat.toggle"]);

/** Whether the palette lists a command in this context. */
export const commandShown = (spec: Pick<CommandSpec<FocusContext>, "id">, ctx: FocusContext): boolean =>
  !EXPERIMENTAL_COMMANDS.has(spec.id) || ctx.experimental === true;

/** Cmd+W's rule: a panel is active outside Supervise, and keyboard focus is not in a terminal that holds input. */
export const canClosePanel = (ctx: FocusContext): boolean =>
  ctx.activePanelId !== null && ctx.supervising !== true && !ctx.modalOpen && !(ctx.terminalFocused && ctx.terminalHasLease);

const MODE_COMMANDS: readonly { mode: WorkMode; title: string }[] = [
  { mode: "supervise", title: "Supervise mode" },
  { mode: "review", title: "Review mode" },
  { mode: "prototype", title: "Prototype mode" },
];

export function appCommands(actions: AppActions): CommandSpec<FocusContext>[] {
  return [
    { id: "palette.toggle", title: "Command palette", group: "General", shortcut: RESERVED_SHORTCUTS["palette.toggle"]!, enabled: (ctx) => !ctx.modalOpen, run: () => actions.togglePalette() },
    ...MODE_COMMANDS.map(({ mode, title }): CommandSpec<FocusContext> => ({
      id: `mode.${mode}`, title, group: "Layout", keywords: "work mode layout template", shortcut: RESERVED_SHORTCUTS[`mode.${mode}`]!,
      enabled: free, run: () => actions.setMode(mode),
    })),
    { id: "task.new", title: "New task", group: "Task", keywords: "create add", shortcut: RESERVED_SHORTCUTS["task.new"]!, enabled: (ctx) => free(ctx) && ctx.hasProject, run: () => actions.newTask() },
    { id: "attention.next", title: "Next agent that needs you", group: "Task", keywords: "attention approval question review waiting asking jump inbox",
      // Off the Mac it is Ctrl+J, a terminal's newline (agent CLIs use it), so a focused terminal keeps it.
      shortcut: RESERVED_SHORTCUTS["attention.next"]!, enabled: (ctx) => free(ctx) && !(ctx.terminalFocused && detectPlatform() !== "mac"), run: () => actions.showNextAsking?.() },
    { id: "rail.toggle", title: "Toggle task queue", group: "View", keywords: "sidebar hide show tasks", shortcut: RESERVED_SHORTCUTS["rail.toggle"]!, enabled: free, run: () => actions.toggleRail() },
    {
      id: "panel.close", title: "Close pane", group: "View", keywords: "detach tab", shortcut: RESERVED_SHORTCUTS["panel.close"]!,
      enabled: (ctx) => canClosePanel(ctx) && !ctx.paletteOpen, run: (ctx) => { if (ctx.activePanelId !== null) actions.closePanel(ctx.activePanelId); },
    },
    { id: "layout.reset", title: "Reset layout", group: "Layout", keywords: "template default", enabled: free, run: () => actions.resetLayout() },
    { id: "inspector.toggle", title: "Toggle task details", group: "View", keywords: "details side", enabled: free, run: () => actions.toggleInspector() },
    ...(actions.openCompactQueue === undefined ? [] : [
      { id: "queue.compact", title: "Open compact queue window", group: "View", keywords: "mini floating always on top window queue", enabled: free, run: () => actions.openCompactQueue?.() } satisfies CommandSpec<FocusContext>,
    ]),
    // KAI-325: one page for the task map, the schedule and the development plan; it reopens on its last tab.
    { id: "process.open", title: "Open Process", group: "View", keywords: "process view task map tree board grid schedule devices development dev plan phase steps modules full screen close", shortcut: RESERVED_SHORTCUTS["process.open"]!,
      enabled: free, run: () => actions.toggleProcess?.() },
    ...(actions.openTaskMap === undefined ? [] : TASK_MAP_COMMANDS.map(({ view, title, keywords }): CommandSpec<FocusContext> => ({
      id: `taskmap.${view}`, title, group: "View", keywords, enabled: (ctx) => free(ctx) && ctx.hasProject, run: () => actions.openTaskMap?.(view),
    }))),
    // KAI-128: Focus Queue's Schedule row toggles the timeline; the palette names the way it goes
    // (commandTitle: "Open schedule", or "Close schedule" while the page is open).
    ...(actions.toggleSchedule === undefined ? [] : [
      { id: "schedule.toggle", title: "Open schedule", group: "View", keywords: "timeline scheduled launches timers repeats resumes reports retime close",
        enabled: free, run: () => actions.toggleSchedule?.() } satisfies CommandSpec<FocusContext>,
    ]),
    ...(actions.toggleQChat === undefined ? [] : [
      { id: "qchat.toggle", title: "Open Queue chat", group: "View", keywords: "qchat chat orchestrator agent ask side panel close experimental",
        enabled: (ctx) => ctx.experimental === true && free(ctx), run: () => actions.toggleQChat?.() } satisfies CommandSpec<FocusContext>,
    ]),
    { id: "settings.open", title: "Settings…", group: "General", keywords: "preferences options configure permissions default agent placement appearance",
      shortcut: RESERVED_SHORTCUTS["settings.open"]!, enabled: free, run: () => actions.openSettings?.() },
  ];
}

/** A command's title as the palette shows it in this context: a toggle names the way it goes. */
export function commandTitle(spec: Pick<CommandSpec<FocusContext>, "id" | "title">, ctx: FocusContext): string {
  if (spec.id === "process.open") return ctx.processOpen === true ? "Close Process" : "Open Process";
  if (spec.id === "schedule.toggle") return ctx.scheduleOpen === true ? "Close schedule" : "Open schedule";
  if (spec.id === "qchat.toggle") return ctx.qchatSideOpen === true ? "Close Queue chat" : "Open Queue chat";
  return spec.title;
}

export function appRegistry(actions: AppActions): CommandRegistry<FocusContext> {
  const registry = new CommandRegistry<FocusContext>();
  for (const spec of appCommands(actions)) registry.register(spec);
  return registry;
}
