// New Task, New Agent, and New Project sheets (Focus Queue's TaskCreatorView,
// TaskAgentCreatorSheet, and project sheet). New Task and New Agent only check their form: the press
// hands a job to the placement queue and closes the sheet (KAI-239), and placements.ts mints one
// command_id per command through runCommand. A new task's card appears from the task.created event,
// not a refetch loop; in degraded mode (no subscription) the model re-reads the one new task.
import { ChevronDownIcon, FileTextIcon, XIcon } from "lucide-react";
import { joinDisplayParts } from "@kairos/domain/format-status";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ComponentProps, type RefObject, type FormEvent, type KeyboardEvent as ReactKeyboardEvent, type ReactNode } from "react";
import type { KairosBridge } from "../bridge.js";
import { runCommand, type CommandPhase } from "../commands.js";
import type { ListModel } from "../load.js";
import type { TaskView } from "@kairos/ksp/ksp";
import {
  addRepositoryBody, AGENT_DESCRIPTION_MAX, AGENT_TITLE_MAX, createProjectBody,
  type TaskPriority,
} from "../api/tasks.js";
import {
  LAUNCH_PROFILE_ORDER, LAUNCH_PROFILES, PROFILE_CAPS, effortChoices, modelChoices, nodePlan,
  profilePlan, rememberChoices, rememberedChoices, rememberedProfile, rememberProfile, validChoices,
  PERMISSION_LABELS, PROVIDER_PERMISSION_MODES, PERMISSION_PROVIDERS, permissionProvider,
  type LaunchChoices, type LaunchProfile, type PermissionMode, type PermissionProvider, type ProfilePlan,
} from "../launch-options.js";
import { useFreshModels } from "../model-catalog.js"; // KAI-242
import { placementQueueFor } from "./placement-queue.js";
import { WorkspaceField, useWorkspaceChoice, workspaceChange } from "./workspace-choice.js";
import { createTaskJob, launchAgentJob, launchTaskJob, orchestratorPlan, scheduleTaskJob, type NewTaskRequest } from "./placements.js";
import { ProjectWizard } from "./ProjectWizard.js";
import { activityEnabled, loadCoreSettings, permissionSetting } from "../api/core-agents.js";
import { PRIORITIES, priorityLabel, SUMMARY_PLACEHOLDER } from "./queue-view.js";
import { OptionalCapacityPanel } from "../capacity/CapacityPanel.js"; // KAI-129
import {
  launchSchedule, localInputValue, parseLocalInput, REPEAT_AMOUNT_MAX, REPEAT_UNITS, scheduleProblem, unitLabel, type LaunchTiming, type RepeatUnit,
} from "./launch-schedule.js";
import { HoverIntent, TASK_DRAFT_AUTOSAVE_MS, TASK_DRAFT_CHANGE_EVENT, TaskDraftStore, type TaskPromptDraft } from "./task-drafts.js";
import { Button, Field, focusIsLost, FormActions, IconButton, MenuButton, Popover, PopoverAnchor, PopoverContent, Select, Switch, TextArea, TextInput, type MenuItem } from "../ui/index.js";
import { Sheet } from "./Sheet.js";
import { composing, detectPlatform } from "../commands/keyboard.js";
import { insertIntoField, useFileDropZone } from "../file-drop/useFileDrop.js"; // KAI-174
import { promptDropText } from "../file-drop/text.js";
import { choiceKey, LaunchDeviceField, launchTarget, rememberDevice, useLaunchDevices, type LaunchTarget } from "./LaunchDevices.js"; // KAI-190; KAI-193 L5 launchTarget; KAI-191 nodes
import { remoteHost } from "@kairos/domain/host";

/** Supervise's inline composer appears when the last agent ends; it takes focus only if nothing else has it, so it never interrupts typing elsewhere. */
const nothingFocused = (): boolean => typeof document === "undefined" || focusIsLost();

/**
 * Whether a key in a prompt box sends it: Cmd/Ctrl+Return. Return adds a line, since a
 * prompt often has several. The Return that commits an input-method composition never sends
 * (WKWebView reports it as keyCode 229 with isComposing false).
 */
export function sendsPrompt(event: Pick<ReactKeyboardEvent, "key" | "shiftKey" | "altKey" | "metaKey" | "ctrlKey"> & { nativeEvent: { isComposing?: boolean; keyCode?: number } }): boolean {
  if (event.key !== "Enter" || event.shiftKey || event.altKey || composing(event.nativeEvent)) return false;
  return event.metaKey || event.ctrlKey;
}

/**
 * KAI-239: a launch closes its sheet at once, then runs `work`, which hands the launch over and
 * unmounts the sheet. Unmounting re-renders the whole rail, which on a busy Mac took longer than the
 * 0.1 s the sheet may stay, so `work` waits for the frame after the sheet closed. The timer covers a
 * hidden window, which paints no frames.
 */
function useLeave(): { open: boolean; leave: Leave } {
  const [work, setWork] = useState<(() => void) | null>(null);
  useEffect(() => {
    if (work === null) return;
    let ran = false;
    const once = () => { if (!ran) { ran = true; work(); } };
    requestAnimationFrame(() => setTimeout(once, 0));
    setTimeout(once, 100);
  }, [work]);
  return { open: work === null, leave: (next) => setWork(() => next) };
}

/** How a form leaves after a launch: its sheet closes first (useLeave); the inline composer has nothing to close. */
type Leave = (work: () => void) => void;
const SheetLeave = createContext<Leave>((work) => work());

/** The sheet of a form that launches (New task, New agent), which leaves through it (SheetLeave). */
function LaunchSheet(props: ComponentProps<typeof Sheet>) {
  const { open, leave } = useLeave();
  return <SheetLeave.Provider value={leave}><Sheet {...props} open={open} /></SheetLeave.Provider>;
}

/** KAI-193 L5: Kimi takes its first prompt in its terminal, which opens on the Mac that runs it. */
export const remoteFirstPromptMessage = (name: string): string =>
  `Kimi takes its first prompt in its terminal, which opens on ${name}. Launch it on This ${remoteHost()}, or from ${name}.`;

const call = (bridge: KairosBridge) => (type: string, body: Record<string, unknown>) => bridge.ksp.call(type, body);

async function run(bridge: KairosBridge, type: string, label: string, body: (commandId: string) => Record<string, unknown>, onPhase: (p: CommandPhase) => void): Promise<CommandPhase> {
  return runCommand({ type, progressLabel: label, call: call(bridge), body, onPhase });
}

/**
 * KAI-174: a file dropped anywhere on a New task or New agent sheet goes into its prompt, as its
 * path, at the caret (the end when the prompt lacks focus). The agent reads the file itself.
 */
function usePromptDrop(sheet: RefObject<HTMLElement | null>, field: RefObject<HTMLTextAreaElement | null>, prompt: string, change: (next: string) => void): void {
  useFileDropZone(sheet, {
    label: "Add to the prompt",
    accepts: () => true,
    onDrop: (files) => insertIntoField(field.current, prompt, change, promptDropText(files)),
  });
}

function useTaskPromptDrafts(projectId: string, taskId: string | null = null, initialDraft?: TaskPromptDraft | null) {
  const initial = initialDraft?.project_id === projectId && (initialDraft.task_id ?? null) === taskId ? initialDraft : null;
  const store = useMemo(() => TaskDraftStore.browser(), []);
  const [prompt, setPrompt] = useState(initial?.prompt ?? "");
  // The sheet lists the other drafts, never the one being edited: choosing it would do nothing,
  // and the first save of a new prompt (blur on Cancel, autosave) must not insert a Drafts
  // button that shifts Cancel from under the pointer mid-click.
  const others = useCallback((id: string | null) => store.list(projectId, taskId).filter((draft) => draft.draft_id !== id), [store, projectId, taskId]);
  const [drafts, setDrafts] = useState(() => others(initial?.draft_id ?? null));
  const promptRef = useRef(initial?.prompt ?? "");
  const savedPrompt = useRef(initial?.prompt ?? "");
  const activeId = useRef<string | null>(initial?.draft_id ?? null);
  const submitted = useRef(false);

  const refresh = useCallback(() => setDrafts(others(activeId.current)), [others]);
  const save = useCallback((updateList = true) => {
    if (submitted.current) return;
    const text = promptRef.current;
    if (text.trim() === "") {
      if (activeId.current !== null) {
        store.remove(projectId, activeId.current);
        activeId.current = null;
        savedPrompt.current = "";
        if (updateList) refresh();
      }
      return;
    }
    if (activeId.current !== null && text === savedPrompt.current) return;
    const draft = store.put(projectId, activeId.current, text, Date.now(), taskId);
    if (draft === null) return;
    activeId.current = draft.draft_id;
    savedPrompt.current = text;
    if (updateList) refresh();
  }, [store, projectId, taskId, refresh]);

  useEffect(() => {
    const interval = window.setInterval(() => save(), TASK_DRAFT_AUTOSAVE_MS);
    const pageHide = () => save(false);
    const visibilityChange = () => { if (document.visibilityState === "hidden") save(false); };
    window.addEventListener("pagehide", pageHide);
    document.addEventListener("visibilitychange", visibilityChange);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("pagehide", pageHide);
      document.removeEventListener("visibilitychange", visibilityChange);
      save(false);
    };
  }, [save]);

  const change = useCallback((text: string) => {
    promptRef.current = text;
    setPrompt(text);
  }, []);
  const choose = useCallback((draft: TaskPromptDraft) => {
    save();
    activeId.current = draft.draft_id;
    promptRef.current = draft.prompt;
    savedPrompt.current = draft.prompt;
    setPrompt(draft.prompt);
    refresh();
  }, [save, refresh]);
  const remove = useCallback((draftId: string) => {
    store.remove(projectId, draftId);
    if (activeId.current === draftId) {
      activeId.current = null;
      promptRef.current = "";
      savedPrompt.current = "";
      setPrompt("");
    }
    refresh();
  }, [store, projectId, refresh]);
  /** Saves the prompt and gives its draft to the launch, which removes it once the launch succeeds (KAI-239). */
  const submit = useCallback(() => {
    save(false);
    submitted.current = true;
    return activeId.current === null ? null : { project_id: projectId, draft_id: activeId.current };
  }, [save, projectId]);

  return { prompt, drafts, change, save, choose, remove, submit };
}

/** The saved drafts, newest first: restore one, or delete it. Exported so tests render it (the popover is a portal). */
export function DraftList(props: { drafts: TaskPromptDraft[]; disabled: boolean; onChoose: (draft: TaskPromptDraft) => void; onRemove: (draftId: string) => void }) {
  return (
    <ul className="fq-draft-list" aria-label="Saved prompt drafts">
      {props.drafts.map((draft) => (
        <li key={draft.draft_id}>
          <button type="button" className="fq-draft-restore" title="Restore this prompt" onClick={() => props.onChoose(draft)} disabled={props.disabled}>
            <FileTextIcon />
            <span>{draft.prompt}</span>
          </button>
          <IconButton size="sm" icon={<XIcon />} label={`Delete draft: ${draft.prompt.trim().replace(/\s+/g, " ").slice(0, 60)}`} tooltip="Delete draft"
            onClick={() => props.onRemove(draft.draft_id)} disabled={props.disabled} />
        </li>
      ))}
    </ul>
  );
}

/**
 * KAI-153: a creation entry or sheet submit button with its saved prompt drafts in a popover below
 * it. Hovering the button (or the Drafts count) opens the drafts without taking focus; they stay
 * open while the pointer is on the button or the drafts, and close TASK_DRAFT_MENU_CLOSE_MS after
 * it leaves both (HoverIntent), so the pointer can travel from the button to a draft. Clicking
 * Drafts opens them with focus on the first draft. Escape or a press elsewhere closes them.
 */
function TaskCreateActions(props: { drafts: TaskPromptDraft[]; disabled: boolean; submitDisabled?: boolean; label?: string; children?: EntryButton; onChoose: (draft: TaskPromptDraft) => void; onRemove: (draftId: string) => void }) {
  const [open, setOpen] = useState(false);
  const anchor = useRef<HTMLDivElement | null>(null);
  const content = useRef<HTMLDivElement | null>(null);
  const intent = useMemo(() => new HoverIntent(setOpen), []);
  useEffect(() => () => intent.dispose(), [intent]);
  const hasDrafts = props.drafts.length > 0;
  useEffect(() => { if (!hasDrafts || props.disabled) intent.close(); }, [hasDrafts, props.disabled, intent]);
  // Set by a click on Drafts: the drafts take focus when they open (or at once, if hover opened them).
  const takeFocus = useRef(false);
  const show = () => { if (hasDrafts && !props.disabled) intent.enter(); };
  const openFromDrafts = () => {
    const first = content.current?.querySelector<HTMLElement>("button:not(:disabled)");
    if (first) first.focus(); else takeFocus.current = true;
    show();
  };
  const leave = () => intent.leave();
  const inAnchor = (target: EventTarget | null) => target instanceof Node && anchor.current?.contains(target) === true;
  return (
    <Popover open={open && hasDrafts} onOpenChange={(next) => { if (!next) intent.close(); }}>
      <PopoverAnchor asChild>
        <div className={`fq-task-create${props.children !== undefined ? " fq-draft-entry" : ""}`} ref={anchor}
          onPointerEnter={show} onPointerLeave={leave}
          // From the keyboard: tabbing to the button shows the drafts as hovering does; Down arrow moves into them.
          // Focus given back by a closing sheet (no element before it) does not: the drafts would cover what the launch opened.
          onFocus={(e) => { if (e.relatedTarget !== null && e.target instanceof HTMLElement && e.target.matches(":focus-visible")) show(); }}
          onBlur={(e) => { if (!(e.relatedTarget instanceof Node && (anchor.current?.contains(e.relatedTarget) || content.current?.contains(e.relatedTarget)))) leave(); }}
          onKeyDown={(e) => { if (e.key === "ArrowDown" && open && hasDrafts) { e.preventDefault(); openFromDrafts(); } }}
          onClick={(e) => { if (props.children !== undefined && e.currentTarget.contains(e.target as Node)) intent.close(); }}>
          <div className="fq-task-create-buttons">
            {hasDrafts && props.children === undefined ? <Button variant="ghost" className="fq-drafts-trigger" aria-expanded={open} aria-haspopup="dialog" disabled={props.disabled} onClick={openFromDrafts}>Drafts {props.drafts.length}</Button> : null}
            {(typeof props.children === "function" ? props.children({ showing: open && hasDrafts, aria: hasDrafts ? { "aria-haspopup": "dialog", "aria-expanded": open } : {} }) : props.children) ?? <Button type="submit" variant="primary" disabled={props.submitDisabled} tooltip={`${props.label} (${detectPlatform() === "mac" ? "⌘↩" : "Ctrl+Enter"})`} tooltipSuppressed={open && hasDrafts}>{props.label}</Button>}
          </div>
        </div>
      </PopoverAnchor>
      {/* An entry button (New task, New agent) sits at the left of the rail, the sheet's buttons at the right of their dialog. */}
      <PopoverContent ref={content} className="fq-draft-popover" align={props.children !== undefined ? "start" : "end"} aria-label="Saved prompt drafts"
        onPointerEnter={show} onPointerLeave={leave}
        // Hovering opens the drafts without moving focus out of the prompt.
        onOpenAutoFocus={(e) => { if (!takeFocus.current) e.preventDefault(); takeFocus.current = false; }}
        // The button and its Drafts count are part of the menu, not outside it.
        onInteractOutside={(e) => { if (inAnchor(e.target)) e.preventDefault(); }}
        // Back to the buttons only when closing would lose focus (Escape, a draft chosen or deleted).
        onCloseAutoFocus={(e) => {
          e.preventDefault();
          if (focusIsLost()) anchor.current?.querySelector<HTMLElement>("button:not(:disabled)")?.focus();
        }}>
        <DraftList drafts={props.drafts} disabled={props.disabled} onChoose={(draft) => { intent.close(); props.onChoose(draft); }} onRemove={props.onRemove} />
      </PopoverContent>
    </Popover>
  );
}

/** What an entry button needs from its drafts: whether they show (its tooltip stays off them), and the
 *  popup state to put on the button while there are drafts, for screen readers. */
type DraftsState = { showing: boolean; aria: { "aria-haspopup"?: "dialog"; "aria-expanded"?: boolean } };

/** The entry button, or a function of its drafts' state. */
type EntryButton = ReactNode | ((drafts: DraftsState) => ReactNode);

/** Draft recovery at the actual entry point, before a prompt sheet is open. Shared by Mac and phone. */
export function PromptDraftEntry(props: {
  projectId: string | null; taskId?: string; disabled?: boolean; onChoose: (draft: TaskPromptDraft) => void; children: EntryButton;
}) {
  const store = useMemo(() => TaskDraftStore.browser(), []);
  const taskId = props.taskId ?? null;
  const [drafts, setDrafts] = useState(() => store.list(props.projectId ?? "", taskId));
  useEffect(() => {
    const refresh = () => setDrafts(store.list(props.projectId ?? "", taskId));
    refresh();
    window.addEventListener(TASK_DRAFT_CHANGE_EVENT, refresh);
    window.addEventListener("storage", refresh);
    return () => {
      window.removeEventListener(TASK_DRAFT_CHANGE_EVENT, refresh);
      window.removeEventListener("storage", refresh);
    };
  }, [store, props.projectId, taskId]);
  return <TaskCreateActions drafts={drafts} disabled={props.disabled === true || props.projectId === null}
    onChoose={props.onChoose} onRemove={(id) => store.remove(props.projectId ?? "", id)}>{props.children}</TaskCreateActions>;
}

// KAI-239: the KAI-236 orchestrator helpers moved with the launch work into placements.ts.
export { announceOrchestrator, orchestratorPlan } from "./placements.js";

/**
 * Focus Queue's + New Task (TaskCreatorView.swift TaskCreatorSheet, KAI-099). The prompt is the
 * only required field. With "Launch an agent now" on, the sheet sends session.create with no
 * task_id and `placement { project_id, prompt }`: kairosd routes it (M8 section 3.6), adding the
 * agent to an open task the prompt names (`Continue KAI-012`) or creating `<PREFIX>-NNN` titled
 * from the prompt's first line, and provisions the agent's worktree, if it gets one (KAI-327). A new task then takes the
 * optional title, summary, and priority through task.update. With it off, task.create makes the
 * task from the same fields and the prompt becomes its summary.
 */
export type NewTaskProps = {
  bridge: KairosBridge; model: ListModel; projectId: string; projectName: string; onClose: () => void; onLaunched?: (agentId: string) => void; dimensions?: (() => { cols: number; rows: number }) | undefined;
  /**
   * False on a paired phone without Operate access (KAI-094 round 2): the same sheet creates the
   * task, and "Launch an agent now" is replaced by `launchNote` saying why. Default true.
   */
  canLaunch?: boolean;
  launchNote?: string | null;
  /** KAI-129: false hides the capacity panel (a paired phone cannot read the Mac's load). Default true; Settings still gates it. */
  capacity?: boolean;
  /** KAI-129: the capacity panel's "· N scheduled" count (plain text here, as in Focus Queue's task creator). */
  scheduledCount?: number;
  initialDraft?: TaskPromptDraft | null;
  /** KAI-190: false hides the Device box (a paired phone cannot read this Mac's tailnet). Default true. */
  devices?: boolean;
  /** Opens with Options expanded. Default false. */
  defaultOptionsOpen?: boolean;
  /** Shown in place, not in a sheet (Supervise with nothing running): no Cancel. Default false. */
  inline?: boolean;
};

export function NewTaskSheet(props: NewTaskProps) {
  return <LaunchSheet title={`New task in ${props.projectName}`} onClose={props.onClose} wide><NewTaskForm {...props} /></LaunchSheet>;
}

/** New Task's contents. Unmounting it (any close) saves the prompt as a draft (useTaskPromptDrafts). */
export function NewTaskForm(props: NewTaskProps) {
  const leave = useContext(SheetLeave);
  const canLaunch = props.canLaunch !== false;
  const taskDrafts = useTaskPromptDrafts(props.projectId, null, props.initialDraft);
  const prompt = taskDrafts.prompt;
  const [title, setTitle] = useState("");
  const [summary, setSummary] = useState("");
  const [priority, setPriority] = useState<TaskPriority | "auto">("auto");
  const [launchChoice, setLaunches] = useState(true);
  const launches = canLaunch && launchChoice;
  const launch = useLaunchChoices(props.bridge);
  // KAI-236: launch the agent as its task's orchestrator. A shell has no prompt to read, so it cannot be one.
  const [orchestratorChoice, setOrchestrator] = useState(false);
  const orchestrates = launches && orchestratorChoice && LAUNCH_PROFILES[launch.profile].provider !== "generic";
  // KAI-190: the Device box under the Agent box, read once when the launch form shows.
  const showDevices = props.devices !== false && launches;
  const devices = useLaunchDevices(props.bridge, showDevices, props.projectId);
  const workspace = useWorkspaceChoice(props.bridge, props.projectId, { active: launches, picker: props.devices !== false }); // KAI-327
  // KAI-128: Focus Queue's Start and Repeat (TaskCreatorView launchSchedule). Start defaults to now.
  const [start, setStart] = useState(() => localInputValue(Date.now()));
  const [repeats, setRepeats] = useState(false);
  const [repeatAmount, setRepeatAmount] = useState(1);
  const [repeatUnit, setRepeatUnit] = useState<RepeatUnit>("hours");
  // Date.now() may not run during render, so the timing is recomputed in each field's onChange;
  // submit recomputes it fresh, so a sheet left open across the start time still does the right thing.
  const timingFor = (startValue: string, repeatOn: boolean, amount: number, unit: RepeatUnit, launchOn: boolean): LaunchTiming | null =>
    (launchOn ? launchSchedule(parseLocalInput(startValue) ?? Date.now(), Date.now(), repeatOn ? { amount, unit } : null) : null);
  const [timing, setTiming] = useState<LaunchTiming | null>(() => timingFor(start, repeats, repeatAmount, repeatUnit, launches));
  const { extraction, activity, permissions } = useLaunchFeatures(props.bridge);
  const [message, setMessage] = useState<string | null>(null);
  const promptText = prompt.trim();
  const submitted = useRef(false);
  const formRef = useRef<HTMLFormElement | null>(null);

  /**
   * KAI-239: checks the form, hands the launch to the placement queue, and closes at once. Matching,
   * placement, and any question or failure go on in the queue's list (PlacementList.tsx).
   */
  const submit = (event?: FormEvent) => {
    event?.preventDefault();
    if (submitted.current) return;
    if (promptText === "") { setMessage("Enter a prompt; it names and routes the task."); return; }
    const when = timingFor(start, repeats, repeatAmount, repeatUnit, launches);
    // KAI-193 L5: the Device box's choice. Another Mac's launch, task fields, and prompt record go to it.
    const target = launchTarget(props.bridge, launches && showDevices ? devices : null);
    if (when !== null && target.remote) { setMessage(`Scheduled launches run on this ${remoteHost()}. Choose This ${remoteHost()}, or launch now on ${target.name}.`); return; }
    // Contract rule (KAI-128 addendum): a scheduled prompt never rides in provider_options. Its plan is built
    // with no prompt, so it carries neither start_args nor Kimi's firstPrompt; kairosd adds the prompt
    // from schedule.add's `prompt` when the launch fires.
    const planned = launches ? launch.plan(when === null ? promptText : "") : null;
    if (planned !== null && !planned.ok) { setMessage(planned.message); return; }
    const plan = planned === null ? null : workspace.apply(nodePlan(planned, target.remote ? undefined : target.node), target.remote); // KAI-191, KAI-327
    if (target.remote && plan?.firstPrompt !== undefined) { setMessage(remoteFirstPromptMessage(target.name)); return; }
    const problem = when === null ? null : scheduleProblem(when, promptText);
    if (problem !== null) { setMessage(problem); return; }
    submitted.current = true;
    if (plan !== null) {
      launch.remember();
      if (showDevices && devices.state.phase !== "hidden") rememberDevice(choiceKey(devices));
    }
    const request: NewTaskRequest = {
      bridge: props.bridge, model: props.model, projectId: props.projectId, projectName: props.projectName, prompt: promptText,
      fields: { title: title.trim(), summary: summary.trim(), priority: priority === "auto" ? undefined : priority },
      extraction: extraction.override, draft: taskDrafts.submit(),
    };
    const sent = plan === null ? null : orchestrates ? orchestratorPlan(plan) : plan; // KAI-236
    const job = sent === null ? createTaskJob(request)
      : when !== null ? scheduleTaskJob({ ...request, plan: sent, when })
      : launchTaskJob({ ...request, target, plan: sent, orchestrates, dims: props.dimensions?.() ?? { cols: 80, rows: 24 }, activity: activity.override, onLaunched: props.onLaunched });
    leave(() => { placementQueueFor(props.bridge).add(job); props.onClose(); });
  };
  const label = timing !== null ? "Schedule" : launches ? "Launch" : "Create task";
  const promptRef = useRef<HTMLTextAreaElement | null>(null);
  usePromptDrop(formRef, promptRef, prompt, taskDrafts.change);
  // Options that are not at their default are named on the Options button, so none is ever hidden.
  const shown = launchTarget(props.bridge, showDevices ? devices : null); // KAI-191: whose load the panel shows
  const remoteDevice = showDevices ? deviceChoiceName(devices) : null;
  const changed = [
    !launches && canLaunch ? "no agent" : null,
    orchestrates ? "lead agent" : null,
    remoteDevice !== null ? `on ${remoteDevice}` : null,
    launches ? workspaceChange(workspace, shown.remote) : null,
    timing !== null ? (repeats ? "repeats" : "scheduled") : null,
    title.trim() !== "" || summary.trim() !== "" ? "named" : null,
    extraction.override !== undefined ? (extraction.override ? "saves facts" : "no facts") : null,
    launches && activity.override !== undefined ? (activity.override ? "live status" : "no live status") : null,
  ].filter((part): part is string => part !== null);
  const [optionsOpen, setOptionsOpen] = useState(props.defaultOptionsOpen === true);
  const priorityText = priority === "auto" ? "Auto priority" : `${priorityLabel(priority)} priority`;
  return (
    <form ref={formRef} className="fq-composer" onSubmit={(e) => submit(e)} onKeyDown={(e) => { if (sendsPrompt(e)) { e.preventDefault(); submit(); } }}>
      <div className="fq-composer-box">
        {/* ⌘Return in any field hands the task off (the form's one handler); Return starts a new line. An IME composition keeps its Return. */}
        <textarea ref={promptRef} value={prompt} onChange={(e) => taskDrafts.change(e.target.value)} onBlur={() => taskDrafts.save()} aria-label="Task prompt" rows={5} autoFocus={props.inline !== true || nothingFocused()}
          placeholder="Fix the flaky login test. Done when it passes 20 runs in a row." />
        <div className="fq-composer-bar">
          {launches ? <AgentChip choices={launch} permissionDefaults={permissions} node={shown.remote ? undefined : shown.node} /> : null}
          <MenuButton variant="ghost" size="sm" label={<>{priorityText}<ChevronDownIcon size={12} /></>} ariaLabel={priorityText} title="Priority. Auto lets Kairos set it from the prompt."
            items={() => (["auto", ...PRIORITIES] as const).map((p): MenuItem => ({ kind: "radio", group: "priority", label: p === "auto" ? "Auto" : priorityLabel(p), checked: p === priority, onSelect: () => setPriority(p) }))} />
          <Button variant="ghost" size="sm" aria-expanded={optionsOpen} onClick={() => setOptionsOpen((v) => !v)}>
            {changed.length > 0 ? `Options: ${changed.join(", ")}` : "Options"}
          </Button>
        </div>
      </div>
      {optionsOpen ? (
        <div className="fq-composer-options">
          <TaskFieldsBlock title={title} summary={summary} onTitle={setTitle} onSummary={setSummary} />
          {canLaunch ? (
            <div className="fq-toggle-row">
              <Switch label="Start an agent" checked={launches}
                onCheckedChange={(on) => { setLaunches(on); setTiming(timingFor(start, repeats, repeatAmount, repeatUnit, canLaunch && on)); }} />
              <Switch label="Lead agent" checked={orchestrates} onCheckedChange={setOrchestrator}
                disabled={!launches || LAUNCH_PROFILES[launch.profile].provider === "generic"}
                description={launches && LAUNCH_PROFILES[launch.profile].provider === "generic" ? "A shell cannot lead a task." : "It starts and directs the task's other agents."} />
            </div>
          ) : props.launchNote != null ? <p className="muted fq-launch-note">{props.launchNote}</p> : null}
          {showDevices ? <LaunchDeviceField devices={devices} bridge={props.bridge} terminal={LAUNCH_PROFILES[launch.profile].provider === "generic"} /> : null}
          {launches ? <WorkspaceField choice={workspace} remote={shown.remote} /> : null}
          {launches ? (
            <StartRepeatFields start={start} onStart={(v) => { setStart(v); setTiming(timingFor(v, repeats, repeatAmount, repeatUnit, launches)); }}
              repeats={repeats} onRepeats={(v) => { setRepeats(v); setTiming(timingFor(start, v, repeatAmount, repeatUnit, launches)); }}
              amount={repeatAmount} onAmount={(v) => { setRepeatAmount(v); setTiming(timingFor(start, repeats, v, repeatUnit, launches)); }}
              unit={repeatUnit} onUnit={(v) => { setRepeatUnit(v); setTiming(timingFor(start, repeats, repeatAmount, v, launches)); }}
              scheduled={timing !== null} />
          ) : null}
          <AdvancedFeatures extraction={extraction} activity={launches ? activity : undefined} subject={launches ? "agent" : "task"} />
          {props.capacity !== false ? <OptionalCapacityPanel bridge={props.bridge} scheduledCount={props.scheduledCount ?? 0} {...capacitySubject(shown)} /> : null}
        </div>
      ) : null}
      {message !== null ? <div className="fq-card-message" role="status">{message}</div> : null}
      <FormActions>
        {props.inline === true ? null : <Button variant="ghost" onClick={props.onClose}>Cancel</Button>}
        <TaskCreateActions drafts={taskDrafts.drafts} disabled={false} submitDisabled={promptText === ""} label={label}
          onChoose={taskDrafts.choose} onRemove={taskDrafts.remove} />
      </FormActions>
    </form>
  );
}

/**
 * KAI-190: the optional title and summary, shown together. Blank fields are named from the prompt
 * by the task placement agent.
 */
export function TaskFieldsBlock(props: { title: string; summary: string; onTitle(v: string): void; onSummary(v: string): void; disabled?: boolean }) {
  return (
    <div className="fq-task-fields">
      <Field label="Title" hint="Optional. Left blank, Kairos names the task from the prompt.">
        {(id, describedBy) => <TextInput id={id} aria-describedby={describedBy} value={props.title} onChange={(e) => props.onTitle(e.target.value)} maxLength={200} disabled={props.disabled} />}
      </Field>
      <Field label="Summary" hint="Optional.">
        {(id, describedBy) => <TextArea id={id} aria-describedby={describedBy} value={props.summary} onChange={(e) => props.onSummary(e.target.value)} placeholder={SUMMARY_PLACEHOLDER} maxLength={2000} rows={2} disabled={props.disabled} />}
      </Field>
    </div>
  );
}

/**
 * KAI-128: Focus Queue's Start date-time and Repeat toggle with "Every N minutes|hours|days"
 * (TaskCreatorView.swift). The footer is Focus Queue's, with Kairos's coordinator in place of the app:
 * kairosd fires scheduled launches, so they run with the app closed.
 */
export function StartRepeatFields(props: {
  start: string; onStart: (value: string) => void; repeats: boolean; onRepeats: (on: boolean) => void;
  amount: number; onAmount: (n: number) => void; unit: RepeatUnit; onUnit: (unit: RepeatUnit) => void; scheduled: boolean; disabled?: boolean;
}) {
  return (
    <div className="fq-launch-fields fq-schedule-fields">
      <Field label="Start">
        {(id) => <TextInput type="datetime-local" id={id} value={props.start} onChange={(e) => { if (e.target.value !== "") props.onStart(e.target.value); }} disabled={props.disabled} />}
      </Field>
      <Switch label="Repeat" checked={props.repeats} onCheckedChange={props.onRepeats} disabled={props.disabled === true} />
      {props.repeats ? (
        <div className="fq-repeat-row">
          <span>Every</span>
          <TextInput type="number" aria-label="Repeat every" min={1} max={REPEAT_AMOUNT_MAX} step={1} value={props.amount} disabled={props.disabled}
            onChange={(e) => { const n = Math.floor(Number(e.target.value)); if (Number.isFinite(n)) props.onAmount(Math.min(REPEAT_AMOUNT_MAX, Math.max(1, n))); }} />
          <Select aria-label="Repeat unit" value={props.unit} onChange={(e) => props.onUnit(e.target.value as RepeatUnit)} disabled={props.disabled}>
            {REPEAT_UNITS.map((unit) => <option key={unit} value={unit}>{unitLabel(unit, props.amount)}</option>)}
          </Select>
        </div>
      ) : null}
      {props.scheduled ? <small className="muted">The task is created now. The agent starts at this time, even if Kairos is closed.</small> : null}
    </div>
  );
}

/** The Options button's name for a launch that is not on this Mac: the chosen node or other Mac, else null. */
const deviceChoiceName = (devices: ReturnType<typeof useLaunchDevices>): string | null =>
  (devices.state.phase === "hidden" ? null : devices.node != null ? devices.node.node : devices.selected.self ? null : devices.selected.name);

/** KAI-191: whose load the capacity panel shows for the sheet's choice. */
const capacitySubject = (target: LaunchTarget): { node?: string; otherMac?: string } =>
  (target.node !== undefined ? { node: target.node } : target.remote ? { otherMac: target.name } : {});

/**
 * One launch form's state: profile, model, effort, permissions, and the prompt toggle. KAI-184
 * (the maintainer, 2026-12-10): there is no Settings default agent. The form starts at the provider, model,
 * and effort this device last launched (per provider), else LAUNCH_START's concrete model, and a
 * launch saves them. Permissions are never remembered.
 */
export type LaunchChoicesState = {
  profile: LaunchProfile; choices: LaunchChoices;
  choose(profile: LaunchProfile): void; setChoices(choices: LaunchChoices): void;
  plan(prompt: string): ProfilePlan; remember(): void;
};
export function useLaunchChoices(bridge: KairosBridge): LaunchChoicesState {
  useFreshModels(bridge);
  const [profile, setProfile] = useState<LaunchProfile>(() => rememberedProfile());
  const [picked, setChoices] = useState<LaunchChoices>(() => rememberedChoices(profile));
  // KAI-242: the CLI's list can arrive while the form is open, so the form shows what a launch would run.
  const choices = validChoices(profile, picked);
  return {
    profile, choices,
    setChoices: (next) => setChoices(validChoices(profile, next)),
    // A provider switch keeps the form's prompt choice.
    choose: (next) => { setProfile(next); setChoices({ ...rememberedChoices(next), includePrompt: choices.includePrompt }); },
    plan: (prompt) => profilePlan(profile, choices, prompt),
    remember: () => { rememberProfile(profile); rememberChoices(profile, choices); },
  };
}

/**
 * The composer's agent chip: "Codex · GPT-6.1 Terra · medium", which opens one menu holding the
 * provider, model, effort, permissions and the prompt toggle. The defaults are what this device last
 * launched, so most launches never open it.
 */
export function AgentChip(props: { choices: LaunchChoicesState; disabled?: boolean; permissionDefaults?: Record<PermissionProvider, PermissionMode> | null; node?: string | undefined }) {
  const { profile, choices } = props.choices;
  const caps = PROFILE_CAPS[profile];
  const models = modelChoices(profile);
  const efforts = effortChoices(profile, choices.model);
  const set = (patch: Partial<LaunchChoices>) => props.choices.setChoices({ ...choices, ...patch });
  const permProvider = permissionProvider(profile);
  const permDefault = permProvider === null ? null : props.permissionDefaults?.[permProvider] ?? null;
  const modelLabel = models.find((m) => m.model === choices.model)?.label ?? null;
  // A permission mode other than the Settings default is named on the chip, so it is never hidden.
  const permissionLabel = permProvider !== null && choices.permissions ? PERMISSION_LABELS[permProvider][choices.permissions] ?? choices.permissions : null;
  const permissionDefaultLabel = permProvider === null || permDefault === null ? "Settings" : PERMISSION_LABELS[permProvider][permDefault] ?? permDefault;
  const label = joinDisplayParts([LAUNCH_PROFILES[profile].label, modelLabel, efforts.length > 0 ? choices.effort : null, permissionLabel].filter((part): part is string => part !== null && part !== ""));
  const items = (): MenuItem[] => [
    // One row per choice, showing its current value: a provider can have twenty models, and the note
    // below must stay on screen with them.
    { kind: "submenu", label: "Agent", hint: LAUNCH_PROFILES[profile].label, items: LAUNCH_PROFILE_ORDER.map((p) => ({ kind: "radio", group: "agent", label: LAUNCH_PROFILES[p].label, checked: p === profile, onSelect: () => props.choices.choose(p) })) },
    ...(models.length > 0 ? [{ kind: "submenu", label: "Model", ...(modelLabel === null ? {} : { hint: modelLabel }), items: models.map((m) => ({ kind: "radio", group: "model", label: m.label, checked: m.model === choices.model, onSelect: () => set({ model: m.model }) })) } as MenuItem] : []),
    ...(efforts.length > 0 ? [{ kind: "submenu", label: "Effort", ...(choices.effort === "" ? {} : { hint: choices.effort }), items: efforts.map((effort) => ({ kind: "radio", group: "effort", label: effort, checked: effort === choices.effort, onSelect: () => set({ effort }) })) } as MenuItem] : []),
    // A provider with one mode has nothing to choose; its note says what that mode does.
    ...(permProvider !== null && PROVIDER_PERMISSION_MODES[permProvider].length > 1 ? [{ kind: "submenu", label: "Permissions", hint: permissionLabel ?? permissionDefaultLabel, items: [
      { kind: "radio", group: "permissions", label: "Default", hint: permissionDefaultLabel, checked: !choices.permissions, onSelect: () => set({ permissions: "" }) },
      ...PROVIDER_PERMISSION_MODES[permProvider].map((mode) => ({ kind: "radio", group: "permissions", label: PERMISSION_LABELS[permProvider][mode] ?? mode, checked: choices.permissions === mode, onSelect: () => set({ permissions: mode }) })),
      // These are the provider's own rules; nothing here may suggest that Kairos confines the agent (docs/kairos-sandboxing.md).
      { kind: "note", label: `These are ${LAUNCH_PROFILES[profile].label}'s own modes. Kairos adds no sandbox.` },
    ] } as MenuItem] : []),
    ...(caps.prompt ? [{ kind: "separator" } as MenuItem, { label: "Start the agent with this prompt", checked: choices.includePrompt, onSelect: () => set({ includePrompt: !choices.includePrompt }) } as MenuItem] : []),
    // KAI-191: a shell launched for a cluster node is a login shell there.
    ...(profile === "shell" && props.node !== undefined ? [{ kind: "note", label: `Shell opens a login shell on ${props.node}; the prompt is not sent to it.` } as MenuItem]
      : caps.note !== undefined && caps.note !== null ? [{ kind: "note", label: caps.note } as MenuItem] : []),
  ];
  return <MenuButton variant="ghost" size="sm" label={<><span className="ui-button-label">{label}</span><ChevronDownIcon size={12} /></>} ariaLabel={`Agent: ${label}`} title="Agent, model, effort and permissions" items={items} disabled={props.disabled === true} />;
}

/**
 * Focus Queue's card New Agent sheet (TaskAgentCreatorSheet): the same prompt and launch options
 * as New Task, for one agent on this task, so placement is skipped. KAI-153: the prompt autosaves as a draft scoped to this task, restorable
 * from the drafts that slide out under Launch; a task's drafts never mix with the project's
 * New Task drafts.
 */
export type NewAgentProps = {
  bridge: KairosBridge; task: TaskView; onClose: () => void; onLaunched: (agentId: string) => void; onSucceeded?: (() => void) | undefined;
  dimensions?: (() => { cols: number; rows: number }) | undefined;
  initialDraft?: TaskPromptDraft | null;
  /** Opens with Options expanded. Default false. */
  defaultOptionsOpen?: boolean;
};

export function NewAgentSheet(props: NewAgentProps) {
  return <LaunchSheet title={`New agent on ${props.task.title}`} onClose={props.onClose} wide><NewAgentForm {...props} /></LaunchSheet>;
}

/** New Agent's contents. Unmounting it (any close) saves the prompt as a draft (useTaskPromptDrafts). */
export function NewAgentForm(props: NewAgentProps) {
  const leave = useContext(SheetLeave);
  const taskDrafts = useTaskPromptDrafts(props.task.project_id, props.task.task_id, props.initialDraft);
  const prompt = taskDrafts.prompt;
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const launch = useLaunchChoices(props.bridge);
  const devices = useLaunchDevices(props.bridge, true, props.task.project_id); // KAI-190: the same Device box as New Task
  const workspace = useWorkspaceChoice(props.bridge, props.task.project_id, { active: true, picker: devices.state.phase !== "hidden" }); // KAI-327
  const { extraction, activity, permissions } = useLaunchFeatures(props.bridge);
  const submitted = useRef(false);
  // KAI-239: as New Task, the form only checks itself; the placement queue launches the agent.
  const submit = (event?: FormEvent) => {
    event?.preventDefault();
    if (submitted.current) return;
    const planned = launch.plan(prompt);
    if (!planned.ok) { setMessage(planned.message); return; }
    const target = launchTarget(props.bridge, devices); // KAI-193 L5
    const plan = workspace.apply(nodePlan(planned, target.remote ? undefined : target.node), target.remote);
    if (target.remote && plan.firstPrompt !== undefined) { setMessage(remoteFirstPromptMessage(target.name)); return; }
    submitted.current = true;
    launch.remember();
    if (devices.state.phase !== "hidden") rememberDevice(choiceKey(devices));
    const job = launchAgentJob({
      task: props.task, target, plan, dims: props.dimensions?.() ?? { cols: 80, rows: 24 }, prompt, name, description,
      extraction: extraction.override, activity: activity.override, draft: taskDrafts.submit(), onLaunched: props.onLaunched, onSucceeded: props.onSucceeded,
    });
    leave(() => { placementQueueFor(props.bridge).add(job); props.onClose(); });
  };
  const formRef = useRef<HTMLFormElement | null>(null);
  const promptRef = useRef<HTMLTextAreaElement | null>(null);
  usePromptDrop(formRef, promptRef, prompt, taskDrafts.change);
  const [optionsOpen, setOptionsOpen] = useState(props.defaultOptionsOpen === true);
  const shown = launchTarget(props.bridge, devices);
  const remoteDevice = deviceChoiceName(devices);
  const changed = [
    name.trim() !== "" || description.trim() !== "" ? "named" : null,
    remoteDevice !== null ? `on ${remoteDevice}` : null,
    workspaceChange(workspace, shown.remote),
    extraction.override !== undefined ? (extraction.override ? "saves facts" : "no facts") : null,
    activity.override !== undefined ? (activity.override ? "live status" : "no live status") : null,
  ].filter((part): part is string => part !== null);
  return (
    <form ref={formRef} className="fq-composer" onSubmit={(e) => submit(e)} onKeyDown={(e) => { if (sendsPrompt(e)) { e.preventDefault(); submit(); } }}>
      <div className="fq-composer-box">
        <textarea ref={promptRef} value={prompt} onChange={(e) => taskDrafts.change(e.target.value)} onBlur={() => taskDrafts.save()} placeholder={PROFILE_CAPS[launch.profile].prompt ? "Review the diff for missed edge cases and list them." : "What this shell is for. It names the agent and is not sent to the shell."} aria-label="Agent prompt" rows={5} autoFocus />
        <div className="fq-composer-bar">
          <AgentChip choices={launch} permissionDefaults={permissions} node={shown.remote ? undefined : shown.node} />
          <Button variant="ghost" size="sm" aria-expanded={optionsOpen} onClick={() => setOptionsOpen((v) => !v)}>
            {changed.length > 0 ? `Options: ${changed.join(", ")}` : "Options"}
          </Button>
        </div>
      </div>
      {optionsOpen ? (
        <div className="fq-composer-options">
          <div className="fq-launch-row">
            <Field label="Name" hint="Optional. Left blank, Kairos names it from the prompt.">
              {(id, describedBy) => <TextInput id={id} aria-describedby={describedBy} value={name} maxLength={AGENT_TITLE_MAX} onChange={(e) => setName(e.target.value)} />}
            </Field>
            <Field label="Scope" hint="Optional. Left blank, Kairos describes it from the prompt.">
              {(id, describedBy) => <TextInput id={id} aria-describedby={describedBy} value={description} maxLength={AGENT_DESCRIPTION_MAX} onChange={(e) => setDescription(e.target.value)} />}
            </Field>
          </div>
          <LaunchDeviceField devices={devices} bridge={props.bridge} terminal={LAUNCH_PROFILES[launch.profile].provider === "generic"} />
          <WorkspaceField choice={workspace} remote={shown.remote} />
          <AdvancedFeatures extraction={extraction} activity={activity} subject="agent" />
          {/* KAI-191: a paired phone, whose Device box is hidden, cannot read the Mac's load either. */}
          {devices.state.phase !== "hidden" ? <OptionalCapacityPanel bridge={props.bridge} {...capacitySubject(shown)} /> : null}
        </div>
      ) : null}
      {message !== null ? <div className="fq-card-message" role="status">{message}</div> : null}
      <FormActions>
        <Button variant="ghost" onClick={props.onClose}>Cancel</Button>
        <TaskCreateActions drafts={taskDrafts.drafts} disabled={false} label="Launch"
          onChoose={taskDrafts.choose} onRemove={taskDrafts.remove} />
      </FormActions>
    </form>
  );
}

export type ProjectSetupResult =
  | { ok: true; projectId: string }
  | { ok: false; projectId: string | null; message: string };

/**
 * project.create (unless projectId names an existing project), then
 * project.add_repository. A project created here is returned even when the
 * repository step fails, so a retry resumes it instead of creating another.
 */
export async function setUpProject(
  bridge: KairosBridge,
  input: { projectId: string | null; name: string; path: string; ref: string },
  // A blank path creates the project only (KAI-099: the repository is optional).
  onPhase: (p: CommandPhase) => void = () => {},
): Promise<ProjectSetupResult> {
  const failed = (error: unknown) => ({ phase: "failed", message: (error as Error).message }) as CommandPhase;
  let projectId = input.projectId;
  if (projectId === null) {
    const made = await run(bridge, "project.create", "Creating project…", (id) => createProjectBody(id, input.name), onPhase).catch(failed);
    if (made.phase !== "done") return { ok: false, projectId: null, message: made.phase === "failed" ? made.message : "Needs a human" };
    projectId = String(made.body["project_id"]);
  }
  const target = projectId;
  if (input.path.trim() === "") return { ok: true, projectId };
  const added = await run(bridge, "project.add_repository", "Adding repository…", (id) => addRepositoryBody(id, target, input.path, input.ref), onPhase).catch(failed);
  if (added.phase !== "done") return { ok: false, projectId, message: added.phase === "failed" ? added.message : "Needs a human" };
  return { ok: true, projectId };
}

/**
 * New Project, or with `existing`, Add Repository to that project. A
 * project created here is selected at once, so closing the sheet after a
 * failed repository step leaves it reachable; the header's "Add
 * repository…" reopens this sheet for it.
 */
// KAI-110 lane 3: New project opens Focus Queue's 5-step wizard; Add repository keeps this form.
export function NewProjectSheet(props: RepositoryProps) {
  return props.existing === undefined ? <ProjectWizard bridge={props.bridge} model={props.model} onClose={props.onClose} /> : <RepositorySheet {...props} />;
}

export type RepositoryProps = { bridge: KairosBridge; model: ListModel; onClose: () => void; existing?: { project_id: string; name: string } };

export function RepositorySheet(props: RepositoryProps) {
  const title = props.existing !== undefined ? `Add a repository to ${props.existing.name}` : "New project";
  return <Sheet title={title} onClose={props.onClose}><RepositoryForm {...props} /></Sheet>;
}

/** The project name, repository path and integration ref; with `existing`, only the repository. */
export function RepositoryForm(props: RepositoryProps) {
  const [name, setName] = useState(props.existing?.name ?? "");
  const [path, setPath] = useState("");
  const [ref, setRef] = useState("refs/heads/main");
  const [created, setCreated] = useState<string | null>(props.existing?.project_id ?? null);
  const [busy, setBusy] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);
  const locked = useRef(false);
  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (locked.current) return;
    if (name.trim() === "") { setMessage("Give the project a name."); return; }
    // KAI-099: like Focus Queue, a project needs only a name; the repository is optional.
    const optional = props.existing === undefined && path.trim() === "";
    if (!optional && !path.trim().startsWith("/")) { setMessage("Enter the repository's absolute path, such as /Users/you/code/app."); return; }
    if (!optional && ref.trim() === "") { setMessage("Enter the integration ref, such as refs/heads/main."); return; }
    locked.current = true; setMessage(null);
    try {
      const wasNew = created === null;
      const result = await setUpProject(props.bridge, { projectId: created, name: name.trim(), path: path.trim(), ref: ref.trim() }, (p) => { if (p.phase === "running") setBusy(p.label); });
      if (result.projectId !== null && wasNew) {
        setCreated(result.projectId);
        void props.model.selectProject(result.projectId);
      }
      if (!result.ok) {
        setMessage(result.projectId === null ? result.message : `The project exists, but the repository was not added: ${result.message}. Fix the path and try again, or later use "Add repository…" in the project menu.`);
        return;
      }
      props.onClose();
    } finally { locked.current = false; setBusy(null); }
  };
  const adding = props.existing !== undefined;
  return (
    <form onSubmit={(e) => void submit(e)}>
      {adding ? null : (
        <Field label="Name">
          {(id) => <TextInput id={id} value={name} onChange={(e) => setName(e.target.value)} placeholder="Project name" maxLength={200} autoFocus disabled={busy !== null || created !== null} />}
        </Field>
      )}
      <Field label={adding ? "Repository path" : "Repository path (optional)"} {...(adding ? {} : { hint: "Suggested for code work. Without one, agents work directly in the project's folder, with no worktree." })}>
        {(id, describedBy) => <TextInput id={id} aria-describedby={describedBy} className="mono" value={path} onChange={(e) => setPath(e.target.value)} placeholder="/absolute/path/to/repository" spellCheck={false} autoFocus={adding} disabled={busy !== null} />}
      </Field>
      <Field label="Integration ref" hint="The branch agents integrate into. Agents work in their own worktrees.">
        {(id, describedBy) => <TextInput id={id} aria-describedby={describedBy} className="mono" value={ref} onChange={(e) => setRef(e.target.value)} spellCheck={false} disabled={busy !== null} />}
      </Field>
      {message !== null ? <div className="fq-card-message" role="status">{message}</div> : null}
      <FormActions>
        <Button variant="ghost" onClick={props.onClose}>{created !== null && !adding ? "Close" : "Cancel"}</Button>
        <Button type="submit" variant="primary" disabled={busy !== null}>{busy ?? (created !== null ? "Add repository" : "Create project")}</Button>
      </FormActions>
    </form>
  );
}

/**
 * KAI-103: "Advanced features" under New Task and New Agent. Proactive data extraction starts at the
 * global setting (Settings › Automation › Memory) and, when changed, overrides it for this agent
 * (or, with no agent, this task) in kairosd.
 */
export type FeatureToggle = { value: boolean; set(next: boolean): void; loaded: boolean; override: boolean | undefined };

/** One Advanced features switch: it starts at the Settings value and, once changed, overrides it for this launch. */
function useFeatureToggle(initial: boolean | null): FeatureToggle {
  const [value, setValue] = useState(true);
  const touched = useRef(false);
  useEffect(() => { if (initial !== null && !touched.current) setValue(initial); }, [initial]);
  // Only a choice that differs from the Settings default becomes this launch's override.
  const base = initial ?? true;
  return { value, loaded: initial !== null, override: value === base ? undefined : value, set: (next) => { touched.current = true; setValue(next); } };
}

/**
 * The Advanced features switches of New Task and New Agent, from one settings.get: Proactive Data
 * Extraction (KAI-103, `capture.enabled`) and Live agent status (KAI-104, `activity.enabled`).
 */
export function useLaunchFeatures(bridge: KairosBridge): { extraction: FeatureToggle; activity: FeatureToggle; permissions: Record<PermissionProvider, PermissionMode> | null } {
  const [defaults, setDefaults] = useState<{ extraction: boolean; activity: boolean; permissions: Record<PermissionProvider, PermissionMode> | null } | null>(null);
  useEffect(() => {
    const run = { live: true };
    loadCoreSettings(bridge)
      .then((view) => {
        if (!run.live) return;
        const permissions = Object.fromEntries(PERMISSION_PROVIDERS.map((p) => [p, permissionSetting(view.settings, p)])) as Record<PermissionProvider, PermissionMode>;
        setDefaults({ extraction: view.settings["capture.enabled"], activity: activityEnabled(view.settings), permissions });
      })
      .catch(() => { if (run.live) setDefaults({ extraction: true, activity: true, permissions: null }); });
    return () => { run.live = false; };
  }, [bridge]);
  return { extraction: useFeatureToggle(defaults?.extraction ?? null), activity: useFeatureToggle(defaults?.activity ?? null), permissions: defaults?.permissions ?? null };
}

export const LIVE_STATUS_HELP = "Each prompt updates the agent's one-phrase status in its task card.";

/**
 * Per-launch switches for two Settings defaults: saving facts from this prompt, and the
 * agent's live status line. The value is sent only when the user changes it (core-agents.ts).
 */
export function AdvancedFeatures(props: { extraction: { value: boolean; set(next: boolean): void }; activity?: { value: boolean; set(next: boolean): void } | undefined; disabled?: boolean; subject: "agent" | "task" }) {
  return (
    <div className="fq-advanced">
      <Switch label="Save facts from this prompt" checked={props.extraction.value} onCheckedChange={props.extraction.set} disabled={props.disabled === true}
        description="Rules, decisions and preferences in it are saved as facts for later agents." />
      {props.activity !== undefined ? (
        <Switch label="Live agent status" checked={props.activity.value} onCheckedChange={props.activity.set} disabled={props.disabled === true} description={LIVE_STATUS_HELP} />
      ) : null}
    </div>
  );
}

