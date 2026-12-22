// KAI-095: the first-run walkthrough, ported from Focus Queue's tour
// (ECCFocusQueue Sources/FocusQueueCore/Walkthrough.swift). Setup cards come
// first; then each step spotlights one live control. A step with a goal
// finishes on its own when the user does it; every step can still be
// skipped with Next. Pure data and logic: the overlay lives in
// Walkthrough.tsx, and tests import this file from dist.
import type { ListState } from "../load.js";
import { readStored, writeStored } from "../storage.js";

export type WalkthroughStep =
  | "welcome" | "coordinator" | "agents" | "github"
  | "project" | "newTask" | "launchAgent" | "workModes" | "moreOptions" | "help";

export type WalkthroughGoal = "projectCreated" | "taskCreated" | "agentLaunched";

export type StepSpec = {
  title: string;
  message: string;
  /** CSS selector of the control to spotlight; absent for a centered card. */
  target?: string;
  /** Tried when target matches nothing on screen, such as the first card's control when none is selected. */
  orTarget?: string;
  /** The step points into the task queue, which the tour opens (Review, for one, starts with it closed). */
  inQueue?: boolean;
  goal?: WalkthroughGoal;
  /** Shown when the target is not on screen, such as before any task exists. */
  fallback?: string;
  /**
   * The step's control opens a sheet (New Project, New Task, New Agent). While that sheet is
   * open the spotlight moves onto it, so the form the user fills in is never dimmed.
   */
  followsSheet?: boolean;
  /** The callout's line while that sheet is open. */
  sheetHint?: string;
};

/** The open sheet a sheet-following step spotlights (queue/Sheets.tsx). */
export const SHEET_SELECTOR = ".fq-sheet";

/** What a spotlight step rings: the open sheet when the step follows one, else its control. */
export function spotlightSelectors(spec: StepSpec): string[] {
  if (spec.target === undefined) return [];
  const targets = spec.orTarget === undefined ? [spec.target] : [spec.target, spec.orTarget];
  return spec.followsSheet === true ? [SHEET_SELECTOR, ...targets] : targets;
}

export const STEPS: readonly WalkthroughStep[] = [
  "welcome", "coordinator", "agents", "github",
  "project", "newTask", "launchAgent", "workModes", "moreOptions", "help",
];

const CARD_FALLBACK = "Create a task to see this on its card.";

export const STEP_SPECS: Readonly<Record<WalkthroughStep, StepSpec>> = {
  welcome: {
    title: "Welcome to Kairos",
    message: "One place to run several coding agents at once. Each task has its own plan, workspace and terminals, and Kairos tells you when an agent needs you.",
  },
  coordinator: {
    title: "Kairos runs a background service",
    message: "The Kairos service keeps your projects, tasks, and agent terminals alive. It runs on its own, so quitting the app stops nothing and agents keep working.",
  },
  agents: {
    title: "Agents run in built-in terminals",
    message: "Kairos starts each provider's own command-line tool, so agents use the subscription you already have. Sign in to at least one below.",
  },
  github: {
    title: "Connect GitHub (optional)",
    message: "Kairos uses it to create and clone your repositories and to open pull requests. Everything else works without it: press Next to skip.",
  },
  project: {
    title: "Create your first project",
    message: "A project ties tasks to one or more Git repositories. Open the project menu and choose New project….",
    target: ".fq-project-header",
    inQueue: true,
    goal: "projectCreated",
    followsSheet: true,
    sheetHint: "Name the project, pick its repository, and say what it is for. Press Create project on the last step and the tour moves on."
  },
  newTask: {
    title: "Add a task",
    message: "Click New task and describe the work. A prompt that names an open task (“Continue KAI-012”) joins it; anything else becomes a new task with an agent started on it.",
    target: ".fq-tab-add",
    inQueue: true,
    goal: "taskCreated",
    fallback: "Create a project first; New task turns on once one exists.",
    followsSheet: true,
    sheetHint: "Write the prompt and press ⌘Return to launch an agent with it. Options holds the title, priority, and when to start.",
  },
  launchAgent: {
    title: "Add an agent to a task",
    message: "Select a task, then click New agent to add one more agent to it. It shares the task's plan and repository but works in its own Git worktree and terminal, so a task's agents never collide.",
    target: ".fq-new-agent",
    // New agent shows on the selected card; with none selected, the top card is lit until one is.
    orTarget: ".fq-card",
    inQueue: true,
    goal: "agentLaunched",
    fallback: CARD_FALLBACK,
    followsSheet: true,
    sheetHint: "Write the agent's prompt and pick its provider, model, and effort, then press ⌘Return. Rename it later from its ⋯ menu.",
  },
  workModes: {
    title: "Supervise, then review",
    message: "Supervise shows each task's lead agent. When one needs you, the toolbar says so; click it to see that agent. Double-click a pane to see all of a task's agents. Review shows a task's changes. When an agent makes a mockup, a Prototype tab appears beside it.",
    target: ".wb-mode-switcher",
    // On a narrow toolbar the switch folds into its menu.
    orTarget: ".wb-mode-menu",
  },
  moreOptions: {
    title: "Task actions live in the ⋯ menu",
    message: "Select a task and open its ⋯ menu to complete it, change its priority, pin it, or archive it.",
    // The selected card's ⋯, else the top card's (queue.css shows every card's ⋯ during this step).
    target: ".fq-card.selected .fq-card-titlerow > .fq-more",
    orTarget: ".fq-card .fq-card-titlerow > .fq-more",
    inQueue: true,
    fallback: CARD_FALLBACK,
  },
  help: {
    title: "Find anything",
    message: "View options, here, arranges the panes and replays this tour. The list menu beside New task shows completed and archived tasks. ⌘K searches everything: the commands below, tasks, agents, and open panels.",
    target: ".view-menu",
  },
};

/** IDs the walkthrough compares against the values from when a step began. */
export type WalkthroughSnapshot = { projects: readonly string[]; tasks: readonly string[]; agents: readonly string[] };

export function snapshotOf(state: Pick<ListState, "projects" | "tasks">): WalkthroughSnapshot {
  return {
    projects: state.projects.map((p) => p.project_id),
    tasks: state.tasks.map((t) => t.task_id),
    agents: state.tasks.flatMap((t) => (t.agents ?? []).map((a) => a.agent_id)),
  };
}

export type WalkthroughProgress = { index: number; baseline: WalkthroughSnapshot };

export const startProgress = (snapshot: WalkthroughSnapshot): WalkthroughProgress => ({ index: 0, baseline: snapshot });
export const stepOf = (progress: WalkthroughProgress): WalkthroughStep => STEPS[progress.index] ?? "welcome";
export const isFirst = (progress: WalkthroughProgress): boolean => progress.index === 0;
export const isLast = (progress: WalkthroughProgress): boolean => progress.index === STEPS.length - 1;

/**
 * True when the current step's goal is met: an ID appeared that was not there
 * when the step began. IDs, not counts, so switching projects (which swaps
 * the task list) never fakes a new task.
 */
export function isGoalMet(progress: WalkthroughProgress, now: WalkthroughSnapshot): boolean {
  const goal = STEP_SPECS[stepOf(progress)].goal;
  if (goal === undefined) return false;
  const key = goal === "projectCreated" ? "projects" : goal === "taskCreated" ? "tasks" : "agents";
  const before = new Set(progress.baseline[key]);
  return now[key].some((id) => !before.has(id));
}

/** The next step, or null on the last step, where the walkthrough ends instead. */
export function next(progress: WalkthroughProgress, now: WalkthroughSnapshot): WalkthroughProgress | null {
  return isLast(progress) ? null : { index: progress.index + 1, baseline: now };
}

export function back(progress: WalkthroughProgress, now: WalkthroughSnapshot): WalkthroughProgress {
  return isFirst(progress) ? progress : { index: progress.index - 1, baseline: now };
}

// --- Persistence ------------------------------------------------------------
// Per-viewer conveniences in the webview's localStorage; every access is
// guarded because the store can be missing or throw.

export const COMPLETED_KEY = "kairos.walkthrough.completedAt";
export const APPEARANCE_KEY = "kairos.appearance";
/** Window event that tells mounted New Agent buttons the default provider changed (walkthrough Agents step). */
export const PROFILE_EVENT = "kairos:launch-profile";

export type KeyValue = { getItem(key: string): string | null; setItem(key: string, value: string): void };

export function shouldAutoStart(storage: KeyValue | null): boolean {
  try {
    return storage !== null && storage.getItem(COMPLETED_KEY) === null;
  } catch {
    return false;
  }
}

export function markCompleted(storage: KeyValue | null, at: Date = new Date()): void {
  writeStored(COMPLETED_KEY, at.toISOString(), storage);
}

export type Appearance = "system" | "light" | "dark";

export function storedAppearance(storage: KeyValue | null): Appearance {
  const value = readStored(APPEARANCE_KEY, storage);
  return value === "light" || value === "dark" ? value : "system";
}

/** Applies an appearance through tokens.css's data-theme switch on <html>. */
export function applyAppearance(appearance: Appearance, root: { setAttribute(n: string, v: string): void; removeAttribute(n: string): void } | null): void {
  if (root === null) return;
  if (appearance === "system") root.removeAttribute("data-theme");
  else root.setAttribute("data-theme", appearance);
}

export function saveAppearance(storage: KeyValue | null, appearance: Appearance): void {
  writeStored(APPEARANCE_KEY, appearance, storage);
}

// --- Spotlight geometry -----------------------------------------------------

export type Rect = { left: number; top: number; width: number; height: number };

/** Pads the control and drops it when it is off screen or too small, so the callout explains instead. */
export function visibleHole(rect: Rect | null, viewport: { width: number; height: number }, pad = 6): Rect | null {
  if (rect === null || rect.width === 0 || rect.height === 0) return null;
  const left = Math.max(0, rect.left - pad);
  const top = Math.max(0, rect.top - pad);
  const right = Math.min(viewport.width, rect.left + rect.width + pad);
  const bottom = Math.min(viewport.height, rect.top + rect.height + pad);
  if (right - left < 16 || bottom - top < 16) return null;
  return { left, top, width: right - left, height: bottom - top };
}

export type CalloutSide = "below" | "above" | "right" | "left";
export type CalloutPlacement = { left: number; top: number; side: CalloutSide; below: boolean; arrowX: number; arrowY: number };

/**
 * Where the callout card goes, so it never covers the hole: below or above when the card fits
 * there (the roomier side first), else beside it. A hole too large for any side, such as a tall
 * sheet in a small window, keeps the roomier of below and above, clamped inside the window.
 */
export function calloutPlacement(hole: Rect, viewport: { width: number; height: number }, card: { width: number; height: number }, margin = 14): CalloutPlacement {
  const gap = 12;
  const roomBelow = viewport.height - (hole.top + hole.height);
  const roomAbove = hole.top;
  const roomRight = viewport.width - (hole.left + hole.width);
  const roomLeft = hole.left;
  const fitsV = (room: number) => room >= card.height + gap + margin;
  const fitsH = (room: number) => room >= card.width + gap + margin;
  const vertical: CalloutSide[] = roomBelow >= roomAbove ? ["below", "above"] : ["above", "below"];
  const side: CalloutSide =
    vertical.find((s) => fitsV(s === "below" ? roomBelow : roomAbove))
    ?? (fitsH(roomRight) ? "right" : fitsH(roomLeft) ? "left" : vertical[0]!);
  const clampX = (x: number) => Math.min(Math.max(x, margin), Math.max(margin, viewport.width - card.width - margin));
  const clampY = (y: number) => Math.min(Math.max(y, margin), Math.max(margin, viewport.height - card.height - margin));
  const centerX = hole.left + hole.width / 2;
  const centerY = hole.top + hole.height / 2;
  let left: number;
  let top: number;
  if (side === "below" || side === "above") {
    left = clampX(centerX - card.width / 2);
    top = clampY(side === "below" ? hole.top + hole.height + gap : hole.top - gap - card.height);
  } else {
    left = side === "right" ? hole.left + hole.width + gap : hole.left - gap - card.width;
    top = clampY(centerY - card.height / 2);
  }
  const arrowX = Math.min(Math.max(centerX - left, 22), card.width - 22);
  const arrowY = Math.min(Math.max(centerY - top, 22), card.height - 22);
  return { left, top, side, below: side === "below", arrowX, arrowY };
}
