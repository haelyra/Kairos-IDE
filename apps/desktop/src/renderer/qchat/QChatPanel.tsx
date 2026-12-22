// QChat (KAI-130 QChat port; the maintainer, 2026-12-05): Focus Queue's QueueAgentChatView
// (QueueView.swift) and QueueChatComponents.swift for the desktop. Top to bottom: the central
// chat's tab strip, the settings bar (provider, model, effort, Clear), the scope caption,
// the transcript (each message under its author, "Orchestrator", "Assistant" or "You", with a
// copy button), the progress row while a turn runs, and the composer (Return sends, Shift+Return
// adds a line; the send button becomes Stop while a reply runs). Closing a tab that holds a
// message, and Clear, ask first in a dialog, in FQ's words. kairosd runs every turn (qchat/model.ts).
// Built from the ui/ components; qchat.css only lays them out.
//
// KAI-154 (the maintainer, 2026-12-06): the central chat has two modes, chosen at the top. The Orchestrator
// (one fixed conversation, and every task chat) wears its own theme color, shows its Watch agents
// switch and what it watches, and the running turn's live output: the tools, commands, and output
// as they happen, and for a watch turn the agents it is analyzing. The App assistant keeps FQ's tab
// strip. Each mode's menus write that mode's model settings.
//
// KAI-165 (the maintainer, 2026-12-07): the Needs-you cards above the transcript are gone; they repeated the
// reply's own NEEDS-YOU lines. Those lines, inside the reply, carry the cards' actions instead: Open
// agent, and Dismiss while the escalation is still open (it clears the mode badge).
//
// KAI-227 (the maintainer, 2026-12-15): the Orchestrator is the shown project's own chat, and says which
// project it covers above the transcript and on each reply. All shows the All Orchestrator, with
// each project's Orchestrator in a strip; a click shows that project's.
import { ArrowUpIcon, CheckIcon, ChevronDownIcon, CopyIcon, PlusIcon, SquareIcon, XIcon } from "lucide-react";
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type FormEvent, type KeyboardEvent, type PointerEvent, type ReactNode, type RefObject } from "react";
import {
  QCHAT_ESCALATION_REASON_LABELS, QCHAT_LIMITS, QCHAT_MODE_LABELS, QCHAT_ORCHESTRATOR_TAB_ID, QCHAT_PROVIDER_LABELS, QCHAT_PROVIDERS, QCHAT_WATCH_REASON_LABELS,
  qchatModelDefaults, type QChatMode, type QChatProvider, type QChatWatchReason,
} from "@kairos/domain/qchat";
import { joinDisplayParts } from "@kairos/domain/format-status";
import { CORE_EFFORTS } from "../api/core-agents.js";
import type { KairosBridge } from "../bridge.js";
import { useCopied } from "../CopyButton.js";
import { composing } from "../commands/keyboard.js";
import { effortChoices, modelChoiceLabel, modelChoices } from "../launch-options.js";
import { useLiveModels } from "../model-catalog.js";
import { Badge, Button, Dialog, IconButton, MenuButton, SegmentedControl, Spinner, Switch, Tab, TabList, Tabs, VisuallyHidden, type MenuItem } from "../ui/index.js";
import { isAppProject } from "@kairos/domain/project-rules";
import { markdownElements, type MarkdownLinkOptions } from "../viewers/MarkdownView.js";
import { FileLinkText, type OpenFileLink } from "../chat/FileLinkText.js";
import { parseChatFileLink } from "../chat/file-links.js"; // KAI-338
import { useChatFileLinkOpener } from "../chat/useChatFileLink.js";
import { useWorkbenchIntents } from "../workbench/intents.js";
import {
  conversationProject, progressText, qchatFeedFor, qchatSettingKeys, readDraft, saveDraft, targetId,
  type QChatEscalationView, type QChatFeed, type QChatLiveView, type QChatMessageView, type QChatNeedsYou, type QChatState, type QChatTabView, type QChatTarget, type QChatView,
} from "./model.js";
import { orchestratorCss } from "./orchestrator-theme.js";
import { backgroundPrefs } from "../theme/background-theme.js";
import { insertIntoField, useFileDropZone } from "../file-drop/useFileDrop.js"; // KAI-174
import { promptDropText } from "../file-drop/text.js";
import type { QChatSide } from "../shell/view-prefs.js";

export const QCHAT_EMPTY_CENTRAL = "Ask about Kairos, its settings, your tasks, or your documents, or ask for a change. Each tab is its own session and runs until it finishes.";
export const QCHAT_EMPTY_ALL = "The All Orchestrator covers every project's Orchestrator. Ask it for one report across projects, or to pass work to them; each project's own chat holds that project's details.";
export const QCHAT_EMPTY_ORCHESTRATOR = "The Orchestrator supervises the agents in this project's open tasks. Ask it to check on work, answer or unblock an agent, or hand work off. With Watch agents on, it steps in when an agent stops and tells you only when it needs you.";
export const QCHAT_EMPTY_TASK = "Discuss this task, refine its success criteria, or ask for a plan update. Decisions stay with the task.";
export const QCHAT_PLACEHOLDER_CENTRAL = "Ask about Kairos, settings, tasks, or documents";
export const QCHAT_PLACEHOLDER_ALL = "Ask about all your projects";
export const QCHAT_PLACEHOLDER_ORCHESTRATOR = "Ask the Orchestrator about this project";
export const QCHAT_PLACEHOLDER_TASK = "Discuss this task or update its plan";
/** The Watch agents switch's help, in the panel and in Settings. */
export const WATCH_HELP = "When an agent in an open task stops, the Orchestrator answers, resumes, or hands off its work, and notifies you only when it needs you.";
export const CLOSE_TAB_MESSAGE = "Its transcript is erased and its session closes, stopping any running reply.";
export const COPILOT_QCHAT_CAPABILITIES = "Copilot works through Kairos tools: read files, edit task files and run this mode’s permitted Kairos commands.";

export const clearMessage = (provider: QChatProvider): string =>
  `The transcript is erased and any running reply stops. The next message starts a fresh ${QCHAT_PROVIDER_LABELS[provider]} session.`;
/** The composer grows with its text up to this height, then scrolls. */
const COMPOSER_MAX_PX = 160;

/** What the panel asks kairosd to do; the feed implements it, and tests pass a fake. */
export type QChatActions = Pick<QChatFeed, "send" | "stop" | "clear" | "createTab" | "closeTab" | "selectTab" | "saveSettings" | "showEarlier" | "dismissError" | "dismissEscalation">;

/** The model menu's choices: the provider's launch models plus a saved one the list lacks. */
export function qchatModelChoices(provider: QChatProvider, current: string | null): { label: string; model: string }[] {
  const choices = modelChoices(provider).map((c) => ({ label: c.label, model: c.model }));
  if (current !== null && !choices.some((c) => c.model === current)) choices.push({ label: modelChoiceLabel(provider, current) ?? current, model: current });
  return choices;
}

/** A model's menu label; a null (unset) model is the mode's concrete default (KAI-184: never the CLI's own). */
export function qchatModelLabel(provider: QChatProvider, model: string | null, mode: QChatMode = "assistant"): string {
  const shown = model ?? qchatModelDefaults(mode, provider).model;
  return modelChoiceLabel(provider, shown) ?? shown;
}

/** Efforts kairosd accepts for this model, in the launch sheet's order (no "" default choice). A null model asks about the one it runs. */
export function qchatEffortChoices(provider: QChatProvider, model: string | null, mode: QChatMode = "assistant"): string[] {
  return effortChoices(provider, model ?? qchatModelDefaults(mode, provider).model).filter((e) => (CORE_EFFORTS as readonly string[]).includes(e));
}

/**
 * The effort a turn on `model` runs at: `current` when the model offers it, else the mode's default
 * effort, else the middle one the model offers; null when the model has no effort choice.
 */
export function qchatEffortFor(provider: QChatProvider, model: string | null, mode: QChatMode, current: string | null): string | null {
  const offered = qchatEffortChoices(provider, model, mode);
  if (offered.length === 0) return null;
  if (current !== null && offered.includes(current)) return current;
  const fallback = qchatModelDefaults(mode, provider).effort;
  return fallback !== null && offered.includes(fallback) ? fallback : offered[Math.floor((offered.length - 1) / 2)]!;
}

/** "Watching 4 tasks · 1 waiting", the Orchestrator's status line. */
export function watchStatus(o: NonNullable<QChatState["orchestrator"]>): string {
  if (!o.watch) return "Watch off: it answers your messages only.";
  if (o.paused !== null) return o.paused;
  const tasks = o.watching === null ? "Watching" : `Watching ${o.watching} task${o.watching === 1 ? "" : "s"}`;
  return o.pending > 0 ? joinDisplayParts([tasks, `${o.pending} stopped agent${o.pending === 1 ? "" : "s"} queued`]) : tasks;
}

/** A Needs-you line's caption: "KAI-12 · Question". */
export const needsYouCaption = (n: Pick<QChatNeedsYou, "task_key" | "reason">): string =>
  joinDisplayParts([n.task_key, QCHAT_ESCALATION_REASON_LABELS[n.reason]].filter((p): p is string => p !== null && p !== ""));

/** A watch turn's agent chip: "KAI-12 · Claude agent "Builder" · asked a question". */
export const analyzingText = (a: { task_key: string; label: string; reason: string }): string =>
  joinDisplayParts([a.task_key, a.label, ...(a.reason in QCHAT_WATCH_REASON_LABELS ? [QCHAT_WATCH_REASON_LABELS[a.reason as QChatWatchReason]] : [])]);

/** The App-assistant tab the mode switch returns to: the last one shown in this window. */
let lastAssistantTab: string | null = null;

/** "All projects · Active: Kairos", the central chat's scope caption. */
export const scopeCaption = (projectName: string | null | undefined): string =>
  projectName === null || projectName === undefined || projectName === "" ? "All projects" : `All projects · Active: ${projectName}`;

/** KAI-227: what the shown Orchestrator covers; null is the All Orchestrator. */
export const orchestratorCaption = (projectName: string | null): string =>
  projectName === null ? "All projects, through each project's Orchestrator" : `${projectName} only: its tasks, agents, and documents`;

export type QChatProjectName = { project_id: string; name: string };

/** KAI-227: the strip of project Orchestrators in the All chat: who is working, who needs you; a click shows that project's. */
function ProjectStrip(props: { state: QChatState; projects: readonly QChatProjectName[]; onSelect(projectId: string): void }) {
  const rows = new Map((props.state.orchestrator?.projects ?? []).map((r) => [r.project_id, r]));
  const projects = props.projects.filter((p) => !isAppProject(p.project_id));
  if (projects.length === 0) return null;
  return (
    <div className="qchat-projects" role="group" aria-label="Project Orchestrators">
      {projects.map((p) => {
        const row = rows.get(p.project_id);
        return (
          <Button key={p.project_id} size="sm" className="qchat-project" title={`Open the ${p.name} Orchestrator`} onClick={() => props.onSelect(p.project_id)}
            trailing={<WorkState responding={row?.responding === true} needs={row?.escalation_count ?? 0} />}>{p.name}</Button>
        );
      })}
    </div>
  );
}

/**
 * A spinner while a conversation works, and how many escalations wait on the user. It sits inside a
 * segmented item, so the spinner is hidden from screen readers and "working" is part of the item's name.
 */
function WorkState(props: { responding: boolean; needs: number }) {
  return (
    <>
      {props.responding ? <><Spinner /><VisuallyHidden>, working</VisuallyHidden></> : null}
      {props.needs > 0 ? <Badge tone="warning" label={`${props.needs} need you`}>{props.needs}</Badge> : null}
    </>
  );
}

/** Closing asks first when the tab holds a user message or a reply runs (FQ closeNeedsConfirmation). */
export const closeNeedsConfirmation = (tab: Pick<QChatTabView, "has_user_message" | "responding">): boolean => tab.has_user_message || tab.responding;

export type QChatConfirm = { kind: "close"; tab: Pick<QChatTabView, "tab_id" | "title"> } | { kind: "clear" };

/** The confirmation's words, in FQ's: its title, what happens, and the destructive button. */
export function confirmCopy(confirm: QChatConfirm, provider: QChatProvider): { title: string; message: string; action: string } {
  return confirm.kind === "close"
    ? { title: `Close ${confirm.tab.title}?`, message: CLOSE_TAB_MESSAGE, action: "Close chat" }
    : { title: "Clear this conversation?", message: clearMessage(provider), action: "Clear conversation" };
}

/** The open escalation a reply's NEEDS-YOU line raised, if it is still open (same task, agent, reason, and text). */
export function openEscalationFor(line: QChatNeedsYou, escalations: readonly QChatEscalationView[]): QChatEscalationView | null {
  return escalations.find((e) => e.task_key === line.task_key && e.agent_id === line.agent_id && e.reason === line.reason && e.text === line.text) ?? null;
}

/** What the reply brings to the user: its NEEDS-YOU lines, each with Open agent and, while open, Dismiss (KAI-165). */
export type NeedsYouActions = { escalations: readonly QChatEscalationView[]; disabled: boolean; dismiss(escalationId: string): void; onOpenAgent?: ((agentId: string) => void) | undefined };

function NeedsYouLines(props: { lines: readonly QChatNeedsYou[]; actions?: NeedsYouActions | undefined }) {
  const { actions } = props;
  return (
    <ul className="qchat-needs-lines" aria-label="Needs you">
      {props.lines.map((n, i) => {
        const open = actions === undefined ? null : openEscalationFor(n, actions.escalations);
        return (
          <li key={i} className={`qchat-needs-line ${n.reason}${open !== null ? " open" : ""}`}>
            <div className="qchat-needs-head">
              <span className="qchat-needs-tag">Needs you</span>
              <span className="qchat-needs-caption">{needsYouCaption(n)}</span>
              {n.agent_id !== null && actions?.onOpenAgent !== undefined ? (
                <Button variant="link" onClick={() => actions.onOpenAgent!(n.agent_id!)}>Open agent</Button>
              ) : null}
              {open !== null ? (
                <IconButton size="sm" label="Dismiss" tooltip="Dismiss: it no longer needs you" icon={<XIcon />} disabled={actions!.disabled}
                  onClick={() => actions!.dismiss(open.escalation_id)} />
              ) : null}
            </div>
            <div className="qchat-needs-text">{n.text}</div>
          </li>
        );
      })}
    </ul>
  );
}

/** Who wrote a message, in sentence case: the user, the Kairos watch note, another project's Orchestrator, or this chat's agent. */
export function messageAuthor(message: Pick<QChatMessageView, "role" | "from">, agentLabel: string): string {
  if (message.from !== undefined) return `${message.from.name} Orchestrator`;
  return message.role === "user" ? "You" : message.role === "watch" ? "Kairos watch" : agentLabel;
}

function makeQChatFileLinks(onOpenFileLink: OpenFileLink | undefined): MarkdownLinkOptions | undefined {
  if (onOpenFileLink === undefined) return undefined;
  return {
    parseFileLink: (href) => parseChatFileLink(href, { explicit: true }) !== null,
    onOpenFileLink: (href) => {
      const link = parseChatFileLink(href, { explicit: true });
      if (link !== null) onOpenFileLink(link);
    },
    linkifyText: (text) => <FileLinkText text={text} onOpen={onOpenFileLink} />,
  };
}

function MessageRow(props: { message: QChatMessageView; agentLabel: string; needsYou?: NeedsYouActions | undefined; fileLinks?: MarkdownLinkOptions | undefined }) {
  const { message } = props;
  const { copied, copy } = useCopied();
  const body = useMemo(() => markdownElements(message.text, "", undefined, message.role === "user" ? undefined : props.fileLinks), [message.text, message.role, props.fileLinks]);
  return (
    <div className={`qchat-msg ${message.role}${message.failed === true ? " failed" : ""}`} data-message-id={message.message_id}>
      <div className="qchat-msg-head">
        <span className="qchat-msg-label">{messageAuthor(message, props.agentLabel)}</span>
        {message.failed === true ? <Badge tone="danger" dot>Failed</Badge> : null}
        <IconButton size="sm" className="qchat-copy" label="Copy message" tooltip={copied ? "Copied" : "Copy message text"} icon={copied ? <CheckIcon /> : <CopyIcon />}
          onClick={() => copy(message.text)} />
      </div>
      <div className="viewer-md-body qchat-md">{body}</div>
      {message.needs_you !== undefined && message.needs_you.length > 0 ? <NeedsYouLines lines={message.needs_you} actions={props.needsYou} /> : null}
    </div>
  );
}

/** The central chat's mode switch: the Orchestrator's one conversation, or the App assistant's tabs. */
function ModeSwitch(props: { state: QChatState; disabled: boolean; actions: QChatActions }) {
  const { state, actions } = props;
  const orchestrator = state.tabs.find((t) => t.tab_id === QCHAT_ORCHESTRATOR_TAB_ID);
  if (orchestrator === undefined) return null;
  const assistants = state.tabs.filter((t) => t.mode === "assistant");
  const pick = (mode: QChatMode) => {
    if (mode === state.mode) return;
    if (mode === "orchestrator") { void actions.selectTab(QCHAT_ORCHESTRATOR_TAB_ID); return; }
    const back = assistants.find((t) => t.tab_id === lastAssistantTab) ?? assistants[0];
    if (back !== undefined) void actions.selectTab(back.tab_id);
  };
  const waiting = state.orchestrator?.escalations.length ?? 0;
  // The shown mode's work is in the transcript under the switch (its live turn), so only the other
  // mode carries a spinner; a needs-you count shows on either.
  const option = (mode: QChatMode, title: string, responding: boolean, needs: number) => ({
    value: mode, title, disabled: props.disabled && state.mode !== mode,
    // The class is a hook for the screenshot scenarios; the item itself is the segmented control's.
    label: <span className={`qchat-mode ${mode}`}><span className="qchat-mode-label">{QCHAT_MODE_LABELS[mode]}</span><WorkState responding={responding && state.mode !== mode} needs={needs} /></span>,
  });
  return (
    <SegmentedControl className="qchat-modes" size="sm" ariaLabel="Queue chat mode" value={state.mode} onValueChange={pick} options={[
      option("orchestrator", "Supervises the agents in the shown project's open tasks, or every project's in All", orchestrator.responding, waiting),
      option("assistant", "Answers about Kairos, settings, tasks, and documents", assistants.some((t) => t.responding), 0),
    ]} />
  );
}

/**
 * The App assistant's chat tabs. Every tab shows in the one transcript, so each controls it (no
 * panel per tab); choosing one asks kairosd, so Enter or Space chooses the focused tab (manual).
 * A close button sits beside its tab, not inside it, and the add button after the strip.
 */
function TabStrip(props: { state: QChatState; disabled: boolean; actions: QChatActions; onClose(tab: QChatTabView): void; transcriptId: string }) {
  const { state } = props;
  const tabs = state.tabs.filter((t) => t.mode === "assistant");
  const many = tabs.length > 1;
  return (
    <Tabs className="qchat-tabs" activationMode="manual" value={state.active_tab_id} onValueChange={(id) => { void props.actions.selectTab(id); }}>
      <TabList className="qchat-tab-list" aria-label="App assistant tabs">
        {tabs.map((tab) => {
          const on = tab.tab_id === state.active_tab_id;
          return (
            <div key={tab.tab_id} className={`qchat-tab${on ? " on" : ""}`}>
              <Tab value={tab.tab_id} aria-controls={props.transcriptId} disabled={props.disabled && !on}
                title={tab.responding ? "Working: runs until finished" : tab.title} {...(tab.responding ? { "aria-label": `${tab.title}, working` } : {})}>
                {tab.responding ? <Spinner /> : null}
                <span className="qchat-tab-title">{tab.title}</span>
              </Tab>
              {many ? (
                <IconButton size="sm" label={`Close ${tab.title}`} tooltip="Close this chat tab" icon={<XIcon />} disabled={props.disabled}
                  onClick={() => props.onClose(tab)} />
              ) : null}
            </div>
          );
        })}
      </TabList>
      <IconButton size="sm" className="qchat-tab-add" label="New chat tab" icon={<PlusIcon />}
        disabled={props.disabled || state.tabs.length >= QCHAT_LIMITS.tabs} onClick={() => { void props.actions.createTab(); }} />
    </Tabs>
  );
}

function SettingsBar(props: { state: QChatState; disabled: boolean; actions: QChatActions; onClear(): void; canClear: boolean }) {
  const { state, actions } = props;
  const mode = state.mode;
  const keys = qchatSettingKeys(mode);
  const provider = state.provider;
  const save = (changes: Record<string, unknown>) => { void actions.saveSettings(changes); };
  const efforts = qchatEffortChoices(provider, state.model, mode);
  const effort = qchatEffortFor(provider, state.model, mode, state.effort);
  const providerItems = (): MenuItem[] => QCHAT_PROVIDERS.map((p): MenuItem => ({
    kind: "radio", group: "provider", label: QCHAT_PROVIDER_LABELS[p], checked: p === provider,
    // A model or effort chosen for one provider means nothing to the other; kairosd runs the new provider's concrete defaults.
    onSelect: () => { if (p !== provider) save({ [keys.provider]: p, [keys.model]: null, [keys.effort]: null }); },
  }));
  const model = state.model ?? qchatModelDefaults(mode, provider).model;
  // KAI-184: no "Default" row; a model switch lands on an effort that model offers.
  const modelItems = (): MenuItem[] => qchatModelChoices(provider, model).map((c): MenuItem => {
    const next = qchatEffortFor(provider, c.model, mode, state.effort);
    return { kind: "radio", group: "model", label: c.label, checked: c.model === model, onSelect: () => save({ [keys.model]: c.model, ...(next === state.effort ? {} : { [keys.effort]: next }) }) };
  });
  const effortItems = (): MenuItem[] => efforts.map((e): MenuItem => ({ kind: "radio", group: "effort", label: e, checked: e === effort, onSelect: () => save({ [keys.effort]: e }) }));
  const menuLabel = (text: string) => <><span className="qchat-menu-text">{text}</span><ChevronDownIcon size={12} /></>;
  const modelLabel = qchatModelLabel(provider, model, mode);
  const who = QCHAT_MODE_LABELS[mode];
  return (
    <div className="qchat-settings">
      <MenuButton variant="ghost" size="sm" className="qchat-menu" ariaLabel={`${who} agent: ${QCHAT_PROVIDER_LABELS[provider]}`} title={mode === "orchestrator" ? "The agent that runs the Orchestrator and every task chat" : "The agent that answers in the App assistant's tabs"}
        disabled={props.disabled} label={menuLabel(QCHAT_PROVIDER_LABELS[provider])} items={providerItems} />
      <MenuButton variant="ghost" size="sm" className="qchat-menu model" ariaLabel={`${who} model: ${modelLabel}`} title="The model the next message runs on"
        disabled={props.disabled} label={menuLabel(modelLabel)} items={modelItems} />
      {efforts.length > 0 && effort !== null ? (
        <MenuButton variant="ghost" size="sm" className="qchat-menu" ariaLabel={`${who} effort: ${effort}`} title="Reasoning effort for the next message"
          disabled={props.disabled} label={menuLabel(effort)} items={effortItems} />
      ) : null}
      <Button variant="ghost" size="sm" className="qchat-clear" title="Erase this conversation and start a fresh session" disabled={props.disabled || !props.canClear} onClick={props.onClear}>Clear</Button>
    </div>
  );
}

/** The Orchestrator's Watch agents switch and what it watches. */
function OrchestratorBar(props: { state: QChatState; disabled: boolean; actions: QChatActions }) {
  const o = props.state.orchestrator;
  if (o === null) return null;
  return (
    <div className="qchat-orch-bar">
      <Switch label="Watch agents" checked={o.watch} disabled={props.disabled}
        onCheckedChange={(watch) => { void props.actions.saveSettings({ "qchat.orchestrator.watch": watch }); }} />
      <span className={`qchat-watch-status${o.paused !== null ? " paused" : ""}`} role="status">{watchStatus(o)}</span>
    </div>
  );
}

/** The running turn as it happens: its headline, the agents a watch turn handles, and its tools, commands, and output. */
function LiveTurn(props: { live: QChatLiveView; analyzing: QChatState["conversation"]["analyzing"]; provider: QChatProvider }) {
  const box = useRef<HTMLDivElement | null>(null);
  const count = props.live.lines.length;
  const last = props.live.lines.at(-1)?.text ?? "";
  useLayoutEffect(() => {
    const el = box.current;
    if (el !== null) el.scrollTop = el.scrollHeight;
  }, [count, last]);
  return (
    <div className="qchat-live" role="status" aria-label="Live output">
      <div className="qchat-live-head">
        <Spinner />
        <span className="qchat-live-headline">{props.live.headline ?? `${QCHAT_PROVIDER_LABELS[props.provider]} is working`}</span>
      </div>
      {props.analyzing.length > 0 ? (
        <ul className="qchat-analyzing" aria-label="Analyzing">
          {props.analyzing.map((a) => <li key={`${a.task_key}:${a.agent_id}`} className="qchat-analyzing-chip" title={a.agent_id}>{analyzingText(a)}</li>)}
        </ul>
      ) : null}
      {count > 0 ? (
        <div className="qchat-live-lines" ref={box}>
          {props.live.lines.map((line, i) => (
            <div key={i} className={`qchat-live-line ${line.kind}`}>{line.kind === "tool" ? `▸ ${line.text}` : line.text}</div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** Close a tab or clear the conversation: both erase a transcript, so they ask first. */
function ConfirmDialog(props: { confirm: QChatConfirm; provider: QChatProvider; onCancel(): void; onConfirm(): void }) {
  const copy = confirmCopy(props.confirm, props.provider);
  return (
    <Dialog size="sm" onClose={props.onCancel} title={copy.title} description={copy.message}
      footer={<><Button onClick={props.onCancel}>Cancel</Button><Button variant="danger" onClick={props.onConfirm}>{copy.action}</Button></>} />
  );
}

export type QChatPanelViewProps = {
  view: QChatView;
  target: QChatTarget;
  actions: QChatActions;
  /** The central chat's shown project: its scope caption and each message's project. */
  projectId?: string | null;
  projectName?: string | null;
  /** KAI-154: opens an agent a Needs-you line names (its project first). */
  onOpenAgent?: ((agentId: string) => void) | undefined;
  /** KAI-227: every project (All included), and how to show another; without them the panel has no strip or All link. */
  projects?: readonly QChatProjectName[] | undefined;
  onSelectProject?: ((projectId: string) => void) | undefined;
  /** True once after the user opened the chat: the composer takes the keyboard as soon as it is enabled, and clears it. */
  wantsFocus?: RefObject<boolean> | undefined;
  /** KAI-338: clickable file links in agent replies open in Review (or prompt outside Kairos roots). */
  onOpenFileLink?: OpenFileLink | undefined;
  fileLinkNotice?: ReactNode;
};

/** The panel for one feed view; split out so tests render it without a feed. */
export function QChatPanelView(props: QChatPanelViewProps) {
  useLiveModels(); // KAI-242
  const { view, target, actions } = props;
  const { state } = view;
  const central = target.kind === "central";
  const conversation = target.kind === "task" ? `task:${target.key}` : state?.conversation.conversation ?? null;
  const responding = state?.conversation.responding === true;
  const busy = view.pending !== null;
  const mode: QChatMode = target.kind === "task" ? "orchestrator" : state?.mode ?? "assistant";
  const orchestrator = mode === "orchestrator";
  if (central && state !== null && state.mode === "assistant") lastAssistantTab = state.active_tab_id;
  const color = state?.orchestrator?.color ?? null;
  // The link color is fitted to the background, so it is rewritten when Settings › Appearance changes it.
  const background = useSyncExternalStore((listener) => backgroundPrefs.subscribe(listener), () => backgroundPrefs.current, () => backgroundPrefs.current);
  const css = useMemo(() => (orchestrator && color !== null ? orchestratorCss(color, background) : null), [orchestrator, color, background]);
  const transcriptId = useId();
  // KAI-165: the open escalations give the reply's Needs-you lines their Dismiss.
  const needsYou = useMemo<NeedsYouActions | undefined>(() => (orchestrator ? {
    escalations: state?.orchestrator?.escalations ?? [], disabled: busy, dismiss: (id) => { void actions.dismissEscalation(id); }, onOpenAgent: props.onOpenAgent,
  } : undefined), [orchestrator, state?.orchestrator?.escalations, busy, actions, props.onOpenAgent]);

  // FQ keeps a draft per tab: switching tabs swaps the composer's text.
  const [draftFor, setDraftFor] = useState<string | null>(conversation);
  const [draft, setDraft] = useState(() => readDraft(conversation));
  if (draftFor !== conversation) { setDraftFor(conversation); setDraft(readDraft(conversation)); }
  const editDraft = (text: string) => { setDraft(text); saveDraft(conversation, text); };
  const shown = useRef(conversation);
  shown.current = conversation;

  const [confirm, setConfirm] = useState<QChatConfirm | null>(null);
  const transcript = useRef<HTMLDivElement | null>(null);
  const composer = useRef<HTMLTextAreaElement | null>(null);
  // KAI-174: a file dropped anywhere on the chat goes into the composer as its path.
  const panel = useRef<HTMLDivElement | null>(null);
  useFileDropZone(panel, {
    label: "Add to the message",
    accepts: () => state !== null,
    onDrop: (files) => insertIntoField(composer.current, draft, editDraft, promptDropText(files)),
  });
  const ready = state !== null;
  const { wantsFocus } = props;
  useEffect(() => {
    if (!ready || wantsFocus?.current !== true) return;
    wantsFocus.current = false;
    composer.current?.focus({ preventScroll: true });
  }, [ready, wantsFocus]);
  const lastId = view.messages.at(-1)?.message_id ?? null;
  // A new message or a starting reply scrolls to the bottom; Show earlier's older page does not.
  useLayoutEffect(() => {
    const el = transcript.current;
    if (el !== null) el.scrollTop = el.scrollHeight;
  }, [lastId, responding, conversation]);
  useLayoutEffect(() => {
    const el = composer.current;
    if (el === null) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(COMPOSER_MAX_PX, el.scrollHeight)}px`;
  }, [draft]);

  const submit = useCallback(() => {
    const text = draft.trim();
    if (text === "" || state === null || responding || busy) return;
    const sentFrom = conversation;
    editDraft("");
    void actions.send(text).then((ok) => {
      // kairosd refused it: the text returns unless the user already typed something new.
      if (ok || readDraft(sentFrom) !== "") return;
      saveDraft(sentFrom, text);
      if (shown.current === sentFrom) setDraft(text);
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [draft, state, responding, busy, actions, conversation]);
  const onKeyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === "Enter" && !event.shiftKey && !event.altKey && !composing(event.nativeEvent)) { event.preventDefault(); submit(); }
  };
  const onSubmit = (event: FormEvent) => { event.preventDefault(); submit(); };
  const askClose = (tab: QChatTabView) => {
    if (closeNeedsConfirmation(tab)) setConfirm({ kind: "close", tab });
    else void actions.closeTab(tab.tab_id);
  };

  // KAI-227: the project this Orchestrator covers, from the conversation kairosd answered with.
  const coveredId = conversationProject(conversation);
  const covered = coveredId === null ? null : props.projects?.find((p) => p.project_id === coveredId)?.name ?? (coveredId === props.projectId ? props.projectName : null) ?? "This project";
  const agentLabel = !orchestrator ? "Assistant" : !central ? "Orchestrator" : `${covered ?? "All"} Orchestrator`;
  const allProject = props.projects?.find((p) => isAppProject(p.project_id));
  const { onSelectProject } = props;
  const provider = state?.provider ?? "claude";
  const live = state?.conversation.live ?? null;
  const fileLinks = useMemo(() => makeQChatFileLinks(props.onOpenFileLink), [props.onOpenFileLink]);
  const placeholder = !central ? QCHAT_PLACEHOLDER_TASK : orchestrator ? (covered === null ? QCHAT_PLACEHOLDER_ALL : QCHAT_PLACEHOLDER_ORCHESTRATOR) : QCHAT_PLACEHOLDER_CENTRAL;
  const empty = !central ? QCHAT_EMPTY_TASK : orchestrator ? (covered === null ? QCHAT_EMPTY_ALL : QCHAT_EMPTY_ORCHESTRATOR) : QCHAT_EMPTY_CENTRAL;
  return (
    <div ref={panel} className={`qchat ${central ? "central" : "task"}${orchestrator ? " orchestrator" : " assistant"}`} data-accent-scope={orchestrator ? "" : undefined}>
      {css !== null ? <style>{css}</style> : null}
      {central && state !== null ? <ModeSwitch state={state} disabled={busy} actions={actions} /> : null}
      {central && state !== null && !orchestrator ? <TabStrip state={state} disabled={busy} actions={actions} onClose={askClose} transcriptId={transcriptId} /> : null}
      {state !== null ? <SettingsBar state={state} disabled={busy} actions={actions} canClear={view.messages.length > 0 || responding} onClear={() => setConfirm({ kind: "clear" })} /> : null}
      {state?.provider === "copilot" ? <p className="qchat-note">{COPILOT_QCHAT_CAPABILITIES}</p> : null}
      {state !== null && orchestrator ? <OrchestratorBar state={state} disabled={busy} actions={actions} /> : null}
      {central && state !== null && !orchestrator ? <div className="qchat-scope">{scopeCaption(props.projectName)}</div> : null}
      {central && state !== null && orchestrator ? (
        <div className="qchat-scope covers">
          <span className="qchat-scope-text">{orchestratorCaption(covered)}</span>
          {covered !== null && allProject !== undefined && onSelectProject !== undefined ? (
            // fq-link is a hook for the screenshot scenarios (qchat-project).
            <Button variant="link" className="fq-link" title="Show the All Orchestrator, which covers every project" onClick={() => onSelectProject(allProject.project_id)}>All projects</Button>
          ) : null}
        </div>
      ) : null}
      {central && state !== null && orchestrator && covered === null && props.projects !== undefined && onSelectProject !== undefined
        ? <ProjectStrip state={state} projects={props.projects} onSelect={onSelectProject} /> : null}
      {view.note !== null ? <div className={`qchat-note${view.unavailable ? " bad" : ""}`} role="status">{view.note}</div> : null}
      <div className="qchat-transcript" id={transcriptId} ref={transcript} role="log" aria-label={central ? (orchestrator ? "Orchestrator transcript" : "App assistant transcript") : "Task chat transcript"}>
        {view.firstIndex > 0 ? (
          <Button variant="link" className="qchat-earlier" disabled={busy} onClick={() => { void actions.showEarlier(); }}>
            {view.pending === "earlier" ? "Loading earlier messages…" : `Show earlier (${view.firstIndex})`}
          </Button>
        ) : null}
        {state === null && view.note === null ? <p className="qchat-empty">Loading Queue chat…</p> : null}
        {state !== null && view.messages.length === 0 && !responding ? (
          <p className="qchat-empty">{empty}</p>
        ) : null}
        {view.messages.map((message) => <MessageRow key={message.message_id} message={message} agentLabel={agentLabel} needsYou={needsYou} fileLinks={fileLinks} />)}
        {responding && live !== null && state !== null
          ? <LiveTurn live={live} analyzing={state.conversation.analyzing} provider={state.conversation.turn_provider ?? provider} />
          : responding ? <p className="qchat-progress" role="status"><Spinner />{progressText(state?.conversation.turn_provider ?? null, provider)}</p> : null}
      </div>
      {confirm !== null ? <ConfirmDialog confirm={confirm} provider={provider} onCancel={() => setConfirm(null)} onConfirm={() => {
        setConfirm(null);
        if (confirm.kind === "close") void actions.closeTab(confirm.tab.tab_id);
        else void actions.clear();
      }} /> : null}
      {props.fileLinkNotice}
      {view.error !== null ? (
        <div className="qchat-error" role="alert">{view.error} <Button variant="link" onClick={() => actions.dismissError()}>Dismiss</Button></div>
      ) : null}
      <form className="qchat-composer" onSubmit={onSubmit}>
        <textarea ref={composer} rows={1} value={draft} placeholder={placeholder}
          aria-label={central ? (orchestrator ? "Message the Orchestrator" : "Message the App assistant") : "Message the task chat"} disabled={state === null} spellCheck
          maxLength={QCHAT_LIMITS.messageChars} onChange={(e) => editDraft(e.target.value)} onKeyDown={onKeyDown} />
        {responding ? (
          <IconButton variant="secondary" size="sm" className="qchat-send" label="Stop" tooltip="Stop the running reply" icon={<SquareIcon fill="currentColor" />} disabled={view.pending === "stop"}
            onClick={() => { void actions.stop(); }} />
        ) : (
          <IconButton type="submit" variant="primary" size="sm" className="qchat-send" label="Send" tooltip="Send (Return)" icon={<ArrowUpIcon />} disabled={draft.trim() === "" || state === null || busy} />
        )}
      </form>
    </div>
  );
}

/**
 * KAI-298: the tab that shows `prefer` in the central chat, or null when it already shows (or there is
 * nothing to pick yet). The App assistant returns to the last assistant tab shown, else the first;
 * "create" means the chat has no assistant tab, so one is made.
 */
export function preferredQChatTab(state: Pick<QChatState, "mode" | "tabs"> | null, prefer: QChatMode, last: string | null = lastAssistantTab): string | "create" | null {
  if (state === null || state.mode === prefer) return null;
  if (prefer === "orchestrator") return state.tabs.some((t) => t.tab_id === QCHAT_ORCHESTRATOR_TAB_ID) ? QCHAT_ORCHESTRATOR_TAB_ID : null;
  const assistants = state.tabs.filter((t) => t.mode === "assistant");
  if (assistants.length === 0) return "create";
  return (assistants.find((t) => t.tab_id === last) ?? assistants[0]!).tab_id;
}

/** KAI-298: the last preferSeq a central chat acted on, window-wide, so a remount in the same entry never re-picks. */
let preferredSeqDone = 0;

/**
 * A QChat panel on the window's shared feed for `target`; it long-polls only while mounted. KAI-298:
 * `preferMode` with a new `preferSeq` (Project Review's entry) shows that mode once its state loads,
 * one time per seq; the user's own switches afterwards hold.
 */
export function QChatPanel(props: { bridge: KairosBridge; target: QChatTarget; projectName?: string | null; onOpenAgent?: ((agentId: string) => void) | undefined; projects?: readonly QChatProjectName[] | undefined; onSelectProject?: ((projectId: string) => void) | undefined;
  preferMode?: QChatMode | undefined; preferSeq?: number | undefined; wantsFocus?: RefObject<boolean> | undefined }) {
  const key = targetId(props.target);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const feed = useMemo(() => qchatFeedFor(props.bridge, props.target), [props.bridge, key]);
  const view = useSyncExternalStore(feed.subscribe, feed.getSnapshot, feed.getSnapshot);
  const { preferMode, preferSeq } = props;
  const central = props.target.kind === "central";
  const loaded = view.state !== null;
  const intents = useWorkbenchIntents();
  const projectId = props.target.kind === "central" ? props.target.projectId ?? null : null;
  const coveredProject = conversationProject(view.state?.conversation.conversation ?? null) ?? projectId;
  const fileLinks = useChatFileLinkOpener(props.bridge, intents, {
    ...(coveredProject !== null ? { project_id: coveredProject } : {}),
  });
  useEffect(() => {
    if (!central || preferMode === undefined || preferSeq === undefined || preferSeq <= preferredSeqDone || !loaded) return;
    preferredSeqDone = preferSeq;
    const pick = preferredQChatTab(feed.getSnapshot().state, preferMode);
    if (pick === "create") void feed.createTab();
    else if (pick !== null) void feed.selectTab(pick);
  }, [central, preferMode, preferSeq, loaded, feed]);
  return <QChatPanelView view={view} target={props.target} actions={feed} projectId={projectId} projectName={props.projectName ?? null}
    onOpenAgent={props.onOpenAgent} projects={props.projects} onSelectProject={props.onSelectProject} wantsFocus={props.wantsFocus}
    onOpenFileLink={fileLinks.onOpenFileLink} fileLinkNotice={fileLinks.fileLinkNotice} />;
}

// ------------------------------------------------------------------ KAI-231: dragging QChat to the other side

/** A drag in progress: the side it can move to, and whether the pointer is there. */
export type QChatDockDrag = { to: QChatSide; over: boolean };
export type QChatDock = { onDrag(drag: QChatDockDrag | null): void; onDock(side: QChatSide): void };

/** A press becomes a drag after this many pixels. */
export const QCHAT_DRAG_PX = 6;

/** The other side, and whether x is in its half of the window. */
export function qchatDockDrag(from: QChatSide, x: number, width: number): QChatDockDrag {
  const to = from === "left" ? "right" : "left";
  return { to, over: (x < width / 2 ? "left" : "right") === to };
}

type DragPointer = Pick<PointerEvent<HTMLElement>, "button" | "pointerId" | "clientX" | "clientY" | "target" | "currentTarget">;

/** One header's drag: the press, the threshold, the drop side, and Escape. `dock` reads the current callbacks. */
export function createQChatDockDrag(from: QChatSide, dock: () => QChatDock | undefined) {
  let press: { id: number; x: number; y: number; drag: QChatDockDrag | null } | null = null;
  const end = () => {
    const was = press;
    press = null;
    if (was === null || was.drag === null) return null;
    window.removeEventListener("keydown", escape, true);
    dock()?.onDrag(null);
    return was.drag;
  };
  const escape = (event: globalThis.KeyboardEvent) => {
    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();
    end();
  };
  return {
    end,
    handlers: {
      onPointerDown(event: DragPointer) {
        if (event.button !== 0 || (event.target as Element).closest("button, input, textarea, select, a") !== null) return;
        press = { id: event.pointerId, x: event.clientX, y: event.clientY, drag: null };
        try { event.currentTarget.setPointerCapture(event.pointerId); } catch { /* capture is a convenience */ }
      },
      onPointerMove(event: DragPointer) {
        if (press === null || press.id !== event.pointerId) return;
        if (press.drag === null) {
          if (Math.hypot(event.clientX - press.x, event.clientY - press.y) < QCHAT_DRAG_PX) return;
          window.addEventListener("keydown", escape, true);
        }
        const next = qchatDockDrag(from, event.clientX, window.innerWidth);
        if (press.drag?.over === next.over) return;
        press.drag = next;
        dock()?.onDrag(next);
      },
      onPointerUp(event: DragPointer) {
        if (press === null || press.id !== event.pointerId) return;
        const drag = end();
        if (drag?.over === true) dock()?.onDock(drag.to);
      },
      onPointerCancel() { end(); },
      onLostPointerCapture() { end(); },
    },
  };
}

/**
 * Makes a QChat header draggable to the other side. Pointer events, as Supervise's tiles use: Tauri's
 * native file-drop handler takes HTML5 drags over the webview, so their drops are not dependable there.
 * Escape, or losing the pointer, cancels.
 */
export function useQChatDockDrag(from: QChatSide, dock: QChatDock | undefined) {
  const drag = useMemo(() => createQChatDockDrag(from, () => dock), [from, dock]);
  useEffect(() => () => { drag.end(); }, [drag]);
  return dock === undefined ? {} : drag.handlers;
}

/** The grip that says a QChat header can be dragged. */
export function QChatGrip(props: { from: QChatSide }) {
  return <span className="qchat-grip" title={`Drag to dock Queue chat on the ${props.from === "left" ? "right" : "left"}`} aria-hidden="true">⠿</span>;
}

/** FQ's "Queue chat" side panel: the central chat on the right, with its own close button. */
export function QChatSidePanel(props: { bridge: KairosBridge; projectId: string | null; projectName: string | null; onClose(): void; onOpenAgent?: ((agentId: string) => void) | undefined; projects?: readonly QChatProjectName[] | undefined; onSelectProject?: ((projectId: string) => void) | undefined; dock?: QChatDock | undefined; preferMode?: QChatMode | undefined; preferSeq?: number | undefined; wantsFocus?: RefObject<boolean> | undefined }) {
  const drag = useQChatDockDrag("right", props.dock);
  return (
    <div className="qchat-side">
      <div className={`qchat-side-head${props.dock !== undefined ? " qchat-draggable" : ""}`} {...drag}>
        {props.dock !== undefined ? <QChatGrip from="right" /> : null}
        <span className="qchat-side-title">Queue chat</span>
        <IconButton size="sm" label="Close Queue chat side panel" icon={<XIcon />} onClick={props.onClose} />
      </div>
      <QChatPanel bridge={props.bridge} target={{ kind: "central", projectId: props.projectId }} projectName={props.projectName} onOpenAgent={props.onOpenAgent} projects={props.projects} onSelectProject={props.onSelectProject} preferMode={props.preferMode} preferSeq={props.preferSeq} wantsFocus={props.wantsFocus} />
    </div>
  );
}
