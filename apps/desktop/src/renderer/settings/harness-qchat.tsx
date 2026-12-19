// KAI-130 QChat port: Settings › Automation › Queue chat, Focus Queue's qchatSection
// (QueueSettingsView.swift). The agent, model, and effort are the same qchat.* keys the menus
// above every chat write; auto-clear erases an App assistant tab idle for the chosen time (kairosd's
// qchat service applies it; task chats are never cleared automatically).
//
// KAI-154 (the maintainer, 2026-12-06): Queue chat has two modes with their own models. The Orchestrator (Queue
// chat's first mode and every task chat) has qchat.orchestrator.* keys: provider, model, effort, Watch agents,
// Quiet, and its theme color. The App assistant keeps the qchat.* keys and auto-clear.
// KAI-165 (the maintainer, 2026-12-07): the Orchestrator also has its own permission mode, bypass by default.
// Queue chat is experimental: HarnessTab shows these sections while Experimental is on, and the Orchestrator's while Watch agents is on.
import { useEffect, useRef, useState } from "react";
import {
  AUTO_CLEAR_RANGES, AUTO_CLEAR_UNIT_LABELS, AUTO_CLEAR_UNITS, autoClear, autoClearFromMinutes, autoClearMinutes, autoClearSummary,
  isQChatColor, isQChatProvider, qchatModelDefaults, QCHAT_ORCHESTRATOR_COLOR_DEFAULT, QCHAT_ORCHESTRATOR_PERMISSION_DEFAULT, QCHAT_PROVIDER_LABELS, QCHAT_PROVIDERS, switchAutoClearUnit, type AutoClear, type AutoClearUnit, type QChatMode, type QChatProvider,
} from "@kairos/domain/qchat";
import type { CoreSettings } from "../api/core-agents.js";
import { PERMISSION_HELP, PERMISSION_LABELS, PROVIDER_PERMISSION_MODES, type PermissionMode } from "../launch-options.js";
import { qchatSettingKeys } from "../qchat/model.js";
import { ORCHESTRATOR_SWATCHES } from "../qchat/orchestrator-theme.js";
import { useLiveModels } from "../model-catalog.js";
import { qchatEffortChoices, qchatEffortFor, qchatModelChoices, COPILOT_QCHAT_CAPABILITIES, WATCH_HELP } from "../qchat/QChatPanel.js";
import { useViewPrefs, viewPrefs, type QChatSide } from "../shell/view-prefs.js";
import type { SettingsContext } from "./model.js";
import { RadioGroup, RadioItem, SegmentedControl, Select, TextInput } from "../ui/index.js";
import { SettingCaption, SettingField, SettingRow, SettingsSection, SettingToggle } from "./primitives.js";
import { remoteHost } from "@kairos/domain/host";

export const QCHAT_SECTION_DETAIL = "Answers questions about Kairos, your tasks, and your documents in Queue chat, and makes the changes you ask for.";
export const ORCHESTRATOR_SECTION_DETAIL = "Supervises the agents in your open tasks from Queue chat and each task's chat, and brings you in only for a decision. It falls back along Provider order.";
/** KAI-165: why the Orchestrator skips permission checks by default. */
export const ORCHESTRATOR_PERMISSION_HELP = "The mode its turns run in; full access by default, so its kairos commands and reads of agents' worktrees are not denied.";
export const QUIET_HELP = "Stopped agents' own notifications stay quiet while the Orchestrator handles them; it notifies you when it needs you.";

/** The caption under Auto-clear idle chats, in Focus Queue's words. */
export function autoClearCaption(value: AutoClear): string {
  return value.unit === "never"
    ? "App assistant tabs keep their history until you clear them."
    : `An App assistant tab with no new message for ${autoClearSummary(value)} is cleared; task chats are never cleared.`;
}

export const KIMI_QCHAT_CAPABILITIES = "Kimi runs non-interactive prompt turns directly; Kimi CLI does not accept separate permission flags with --prompt.";

/** One mode's agent, model, and effort rows on that mode's keys. */
function ModelRows(props: { ctx: SettingsContext; mode: QChatMode; who: string }) {
  useLiveModels(); // KAI-242
  const { ctx, mode, who } = props;
  const s = ctx.settings as Record<string, unknown> | null;
  const keys = qchatSettingKeys(mode);
  const disabled = ctx.disabled;
  const provider: QChatProvider = isQChatProvider(s?.[keys.provider]) ? s[keys.provider] as QChatProvider : "claude";
  // KAI-184: no "Default" choice; an unset key shows the mode's concrete default model and effort.
  const model = typeof s?.[keys.model] === "string" ? s[keys.model] as string : qchatModelDefaults(mode, provider).model;
  const stored = typeof s?.[keys.effort] === "string" ? s[keys.effort] as string : null;
  const effort = qchatEffortFor(provider, model, mode, stored ?? qchatModelDefaults(mode, provider).effort);
  const models = qchatModelChoices(provider, model);
  const efforts = qchatEffortChoices(provider, model, mode);
  const change = (patch: Record<string, unknown>) => ctx.change(patch as Partial<CoreSettings>);
  const pickModel = (next: string) => {
    // A model switch lands on an effort the new model offers.
    const nextEffort = qchatEffortFor(provider, next, mode, effort);
    change({ [keys.model]: next, ...(nextEffort === stored ? {} : { [keys.effort]: nextEffort }) });
  };
  return (
    <>
      {provider === "copilot" ? <SettingCaption>{COPILOT_QCHAT_CAPABILITIES}</SettingCaption> : null}
      {provider === "kimi" ? <SettingCaption>{KIMI_QCHAT_CAPABILITIES}</SettingCaption> : null}
      <SettingRow label="Agent">
        <SegmentedControl ariaLabel={`${who} agent`} value={provider} disabled={disabled}
          options={QCHAT_PROVIDERS.map((p) => ({ value: p, label: QCHAT_PROVIDER_LABELS[p] }))}
          onValueChange={(next) => { if (next !== provider) change({ [keys.provider]: next, [keys.model]: null, [keys.effort]: null }); }} />
      </SettingRow>
      <SettingField label="Model">
        {(id) => (
          <Select id={id} aria-label={`${who} model`} value={model} disabled={disabled} onChange={(e) => pickModel(e.target.value)}>
            {models.map((m) => <option key={m.model} value={m.model}>{m.label}</option>)}
          </Select>
        )}
      </SettingField>
      {efforts.length > 0 && effort !== null ? (
        <SettingField label="Effort">
          {(id) => (
            <Select id={id} aria-label={`${who} effort`} value={effort} disabled={disabled} onChange={(e) => change({ [keys.effort]: e.target.value })}>
              {efforts.map((e) => <option key={e} value={e}>{e}</option>)}
            </Select>
          )}
        </SettingField>
      ) : null}
    </>
  );
}

// Copilot's native interactive catalog deliberately excludes auto. QChat uses -p, where the
// installed CLI supports assisted approval; a successful synthetic prompt-mode probe qualified it.
const qchatPermissionModes = (provider: QChatProvider): readonly PermissionMode[] => provider === "copilot" ? ["ask", "auto", "bypass"] : PROVIDER_PERMISSION_MODES[provider];
const isQChatPermissionMode = (provider: QChatProvider, value: unknown): value is PermissionMode => qchatPermissionModes(provider).includes(value as PermissionMode);
const qchatPermissionLabel = (provider: QChatProvider, mode: PermissionMode): string | undefined => provider === "copilot" && mode === "auto" ? "Assisted approval (prompt mode)" : PERMISSION_LABELS[provider][mode];
const qchatPermissionHelp = (provider: QChatProvider, mode: PermissionMode): string => provider === "copilot"
  ? mode === "auto" ? "Copilot’s assisted judge reviews tool requests in this headless turn. It may deny actions; the mode’s Kairos tool policy still applies."
    : mode === "bypass" ? "Copilot approves tool requests for this turn; the mode’s Kairos tool policy still applies."
      : "Copilot’s configured default and existing allow rules apply to this headless turn; the mode’s Kairos tool policy still applies."
  : PERMISSION_HELP[provider][mode] ?? ORCHESTRATOR_PERMISSION_HELP;

/** KAI-165: the Orchestrator's prompt-mode permissions; unset is bypass. */
export function orchestratorPermission(settings: Record<string, unknown> | null | undefined, provider: QChatProvider): PermissionMode {
  const stored = settings?.["qchat.orchestrator.permission"];
  // The Copilot runner treats modes belonging only to another provider as configured default
  // (neither --allow-all nor --assisted-approval), so the display must not call them bypass.
  if (provider === "copilot" && stored != null && !isQChatPermissionMode(provider, stored)) return "ask";
  return isQChatPermissionMode(provider, stored) ? stored : QCHAT_ORCHESTRATOR_PERMISSION_DEFAULT;
}

function OrchestratorPermission(props: { ctx: SettingsContext }) {
  const { ctx } = props;
  const s = ctx.settings as Record<string, unknown> | null;
  const provider: QChatProvider = isQChatProvider(s?.["qchat.orchestrator.provider"]) ? s["qchat.orchestrator.provider"] as QChatProvider : "claude";
  const value = orchestratorPermission(s, provider);
  return (
    <SettingField label="Permissions" detail={qchatPermissionHelp(provider, value)}>
      {(id, describedBy) => (
        <Select id={id} aria-describedby={describedBy} aria-label="Orchestrator permissions" value={value} disabled={ctx.disabled}
          onChange={(e) => { if (isQChatPermissionMode(provider, e.target.value)) ctx.change({ "qchat.orchestrator.permission": e.target.value }); }}>
          {qchatPermissionModes(provider).map((mode) => <option key={mode} value={mode}>{qchatPermissionLabel(provider, mode)}{mode === QCHAT_ORCHESTRATOR_PERMISSION_DEFAULT ? " (default)" : ""}</option>)}
        </Select>
      )}
    </SettingField>
  );
}

/** The Orchestrator's theme color: preset swatches (one radio group, arrow keys move) plus any color, saved a moment after the picker settles. */
function OrchestratorColor(props: { ctx: SettingsContext }) {
  const { ctx } = props;
  const stored = ctx.settings?.["qchat.orchestrator.color"];
  const color = isQChatColor(stored) ? stored.toLowerCase() : QCHAT_ORCHESTRATOR_COLOR_DEFAULT;
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => { if (timer.current !== null) clearTimeout(timer.current); }, []);
  const save = (next: string | null, wait = 0) => {
    if (timer.current !== null) clearTimeout(timer.current);
    const run = () => { timer.current = null; ctx.change({ "qchat.orchestrator.color": next }); };
    if (wait === 0) run(); else timer.current = setTimeout(run, wait);
  };
  const preset = ORCHESTRATOR_SWATCHES.find((p) => p.color === color);
  return (
    <SettingRow label="Orchestrator color" detail="Its mode switch, messages, and live output wear this color.">
      <div className="hl-row">
        <RadioGroup orientation="horizontal" aria-label="Orchestrator color" value={preset?.color ?? ""} disabled={ctx.disabled}
          onValueChange={(next) => save(next === QCHAT_ORCHESTRATOR_COLOR_DEFAULT ? null : next)}>
          {ORCHESTRATOR_SWATCHES.map((p) => (
            <RadioItem key={p.color} variant="swatch" value={p.color} aria-label={p.label} title={p.label} style={{ background: p.color }} />
          ))}
        </RadioGroup>
        <label className={`hl-swatch hl-custom${preset === undefined ? " on" : ""}`} title="Custom: any color" style={preset === undefined ? { background: color } : undefined}>
          <input type="color" aria-label="Custom orchestrator color" value={color} disabled={ctx.disabled}
            onChange={(e) => save(e.target.value.toLowerCase(), 400)} />
        </label>
        <span className="hl-name">{preset?.label ?? color}</span>
      </div>
    </SettingRow>
  );
}

export const QCHAT_POSITION_HELP = `Where Queue chat opens on this ${remoteHost()}; you can also drag its header to the other side.`;
const QCHAT_POSITIONS: readonly { value: QChatSide; label: string }[] = [{ value: "left", label: "Left (over queue)" }, { value: "right", label: "Right (side panel)" }];

/**
 * KAI-231: Queue chat's side, a view preference of this window (not a kairosd setting), so it works
 * while the coordinator is down.
 */
export function QChatPositionSection() {
  const side = useViewPrefs().qchatSide;
  return (
    <SettingsSection title="Queue chat" badge="Experimental" detail={QCHAT_POSITION_HELP}>
      <SettingRow label="Position">
        <SegmentedControl ariaLabel="Queue chat position" value={side} options={QCHAT_POSITIONS} onValueChange={(next) => viewPrefs.update({ qchatSide: next })} />
      </SettingRow>
    </SettingsSection>
  );
}

/** Settings › Automation › Orchestrator: Queue chat's first mode and every task chat. */
export function QChatOrchestratorSection(props: { ctx: SettingsContext }) {
  const { ctx } = props;
  const s = ctx.settings;
  return (
    <SettingsSection title="Orchestrator" detail={ORCHESTRATOR_SECTION_DETAIL}>
      <ModelRows ctx={ctx} mode="orchestrator" who="Orchestrator" />
      <OrchestratorPermission ctx={ctx} />
      <SettingToggle label="Watch agents" detail={WATCH_HELP} checked={s?.["qchat.orchestrator.watch"] === true} disabled={ctx.disabled}
        onChange={(next) => ctx.change({ "qchat.orchestrator.watch": next })} />
      <SettingToggle label="Quiet while it watches" detail={QUIET_HELP} checked={s?.["qchat.orchestrator.quiet"] !== false} disabled={ctx.disabled}
        onChange={(next) => ctx.change({ "qchat.orchestrator.quiet": next })} />
      <SettingCaption>The &ldquo;Orchestrator needs you&rdquo; row in Notifications on the General tab sets how it reaches you.</SettingCaption>
      <OrchestratorColor ctx={ctx} />
    </SettingsSection>
  );
}

/** Settings › Automation › App assistant: Queue chat's second mode. */
export function QChatAgentSection(props: { ctx: SettingsContext }) {
  const { ctx } = props;
  const s = ctx.settings;
  const disabled = ctx.disabled;
  const clear = autoClearFromMinutes(s?.["qchat.auto_clear_minutes"] ?? null);
  // The amount saves on Enter or leaving the field, not per keystroke: typing 45 must not save 4 first.
  const [amountDraft, setAmountDraft] = useState<string | null>(null);
  const [lo, hi] = AUTO_CLEAR_RANGES[clear.unit];
  const change = (patch: Partial<CoreSettings>) => ctx.change(patch);
  const setClear = (next: AutoClear) => change({ "qchat.auto_clear_minutes": autoClearMinutes(next) });
  return (
    <SettingsSection title="App assistant" detail={QCHAT_SECTION_DETAIL}>
      <ModelRows ctx={ctx} mode="assistant" who="App assistant" />
      <SettingRow label="Auto-clear idle chats" detail={autoClearCaption(clear)}>
        <span className="settings-qchat-clear">
          {clear.unit !== "never" ? (
            <TextInput type="number" inputMode="numeric" aria-label="Auto-clear after" min={lo} max={hi} step={1} value={amountDraft ?? String(clear.amount)} disabled={disabled}
              onChange={(e) => setAmountDraft(e.target.value)}
              onBlur={() => { if (amountDraft === null) return; const n = Number.parseInt(amountDraft, 10); if (Number.isFinite(n)) setClear(autoClear(clear.unit, n)); setAmountDraft(null); }}
              onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); else if (e.key === "Escape" && amountDraft !== null) { e.stopPropagation(); setAmountDraft(null); } }} />
          ) : null}
          <Select aria-label="Auto-clear unit" value={clear.unit} disabled={disabled} onChange={(e) => setClear(switchAutoClearUnit(clear, e.target.value as AutoClearUnit))}>
            {AUTO_CLEAR_UNITS.map((unit) => <option key={unit} value={unit}>{AUTO_CLEAR_UNIT_LABELS[unit]}</option>)}
          </Select>
        </span>
      </SettingRow>
    </SettingsSection>
  );
}
