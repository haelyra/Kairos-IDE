// KAI-127 lane 1: Settings › Automation (once Harness Configs), Focus Queue's harnessConfigsTab in its order.
//   (KAI-184: no Default agent section; New Task and New Agent remember the last launch per device.)
//   Task cleaner             cleaner.provider, model, effort, and its button and report (harness-cleaner.tsx, KAI-295).
//   Core agents              the group heading and its intro.
//   Provider order           models.provider_order, the fallback list (harness-provider-order.tsx, KAI-152).
//   Queue chat               experimental: its position, the Orchestrator's and the App assistant's
//                            qchat.* settings (harness-qchat.tsx, KAI-130 QChat port).
//   Task placement agent     placement.enabled, provider, model, effort, and (KAI-152) Task matching:
//                            placement.strategy, the Join at slider (placement.match_confidence), and
//                            the chosen strategy's editable prompt (harness-matching.tsx).
//   Agent status             activity.enabled, the one-line status on task cards (it runs on the memory model).
//   Memory                   capture.enabled, then the memory model: extraction.provider, model, effort.
//   Development steward      experimental: development.steward (api/development-tools.ts).

//   Structured output        output.structured, the optional report format (KAI-255).
//   Scopes                   experimental: scopes.enabled and auto_structure (KAI-316).
//   Prompt history           capture.store_user_prompts.
//   Agent contracts          experimental: the selected project's role contracts (harness-contracts.tsx).
//   Built-in agent prompts   shared Kairos runtime instructions, read-only (harness-prompts.tsx).
// Experimental sections show only while Settings › General › Experimental is on (shell/view-prefs.ts).
import { useState } from "react";
import { activityEnabled, type CoreSettings } from "../../api/core-agents.js";
import { STEWARD_SETTING, stewardEnabled } from "../../api/development-tools.js";
import { LIVE_STATUS_HELP } from "../../queue/Sheets.js";
import { useViewPrefs } from "../../shell/view-prefs.js";
import { AgentContractsSection } from "../harness-contracts.js";
import { QChatAgentSection, QChatOrchestratorSection, QChatPositionSection } from "../harness-qchat.js";
import { BuiltInPromptsSection } from "../harness-prompts.js";
import { TaskMatchingRows } from "../harness-matching.js";
import { ProviderOrderSection } from "../harness-provider-order.js";
import { CORE_PROVIDER_LABEL, coreModelPatch, extractionFallback, placementFallback } from "../harness-core-agents.js";
import { CoreModelRows, CoreProviderPicker } from "../harness-core-models.js";
import { TaskCleanerSection } from "../harness-cleaner.js";
import { remoteHost } from "@kairos/domain/host";
import { OnlyThere } from "../device/OnlyThere.js"; // KAI-306
import type { SettingsContext } from "../model.js";
import { GroupHeading, SettingRow, SettingsSection, SettingToggle } from "../primitives.js";
import type { ScopeAutoStructure } from "@kairos/domain/scopes";
import { SegmentedControl } from "../../ui/index.js";

export const CORE_AGENTS_INTRO = "Choose the provider and model for each agent Kairos runs for you.";
export const TASK_PLACEMENT_DETAIL = "Names each new task and agent, and adds a launch to the open task its prompt belongs to; fields you type are kept.";
export const MEMORY_DETAIL = "Saves the rules, decisions and preferences in your prompts as facts, which brief later agents.";
export const STEWARD_DETAIL = "Keeps each project's Process view in step with its tasks and files while the task placement agent is on.";
export const STRUCTURED_OUTPUT_DETAIL = "New agents report in one fixed order: stage, bottom line, what changed and why, decisions, how to check it, and next steps.";
export const PROMPT_HISTORY_DETAIL = "A numbered list of your prompts per agent, next to the task's plan.";
export const SCOPES_DETAIL = "Groups each project's facts and tasks into up to three levels of areas, such as services, screens and concerns that cut across them. A project keeps them in scopes.json beside data.md.";

export function HarnessTab(props: { ctx: SettingsContext }) {
  const { ctx } = props;
  const s = ctx.settings;
  const disabled = ctx.disabled;
  const placement = placementFallback(s);
  const extraction = extractionFallback(s);
  const placementOn = s?.["placement.enabled"] ?? true;
  const captureOn = s?.["capture.enabled"] ?? true;
  const raw = s as Record<string, unknown> | null;
  const { experimental } = useViewPrefs();
  const watching = s?.["qchat.orchestrator.watch"] === true;
  const scopesOn = s?.["scopes.enabled"] === true;
  const [scopesSeen, setScopesSeen] = useState(false);
  if (scopesOn && !scopesSeen) setScopesSeen(true);
  const scopesShown = experimental || scopesOn || scopesSeen;
  return (
    <>
      <TaskCleanerSection ctx={ctx} />

      <GroupHeading title="Core agents" />
      <p className="settings-group-intro">{CORE_AGENTS_INTRO}</p>
      {ctx.otherDevice !== undefined ? <p className="settings-group-intro">The model menus list what this {remoteHost()}&apos;s provider CLIs offer; {ctx.otherDevice} may offer others.</p> : null}

      <ProviderOrderSection ctx={ctx} queueChat={experimental} />
      {/* Experimental features off hides a feature's own controls, never the switch for work that
          still runs: Watch agents, the steward and signed contracts act in the background. */}
      {experimental && ctx.otherDevice === undefined ? <QChatPositionSection /> : null}
      {experimental || watching ? <QChatOrchestratorSection ctx={ctx} /> : null}
      {experimental ? <QChatAgentSection ctx={ctx} /> : null}

      <SettingsSection title="Task placement agent" detail={TASK_PLACEMENT_DETAIL}>
        <SettingToggle label="Name new tasks and agents with a small model" checked={placementOn} disabled={disabled}
          onChange={(next) => ctx.change({ "placement.enabled": next })} />
        <CoreProviderPicker title="Run placement on" value={placement.provider} disabled={disabled || !placementOn}
          onChange={(p) => { if (p !== null) ctx.change({ "placement.provider": p, "placement.model": null, "placement.effort": null }); }} />
        <CoreModelRows provider={placement.provider} model={s?.["placement.model"] ?? null} effort={s?.["placement.effort"] ?? null}
          fallbackModel={placement.model} fallbackEffort={placement.effort} disabled={disabled || !placementOn}
          onModel={(model) => ctx.change(coreModelPatch("placement", placement.provider, model, s?.["placement.effort"] ?? null, placement.model))} onEffort={(effort) => ctx.change({ "placement.effort": effort })} />
        <TaskMatchingRows ctx={ctx} disabled={disabled} />
      </SettingsSection>

      <SettingsSection title="Agent status" detail={`${LIVE_STATUS_HELP} It runs on the Memory model.`}>
        <SettingToggle label="Live agent status" checked={activityEnabled(s)} disabled={disabled}
          onChange={(next) => ctx.change({ "activity.enabled": next })} />
      </SettingsSection>

      <SettingsSection title="Memory" detail={MEMORY_DETAIL}>
        <SettingToggle label="Save facts from prompts" checked={captureOn} disabled={disabled}
          onChange={(next) => ctx.change({ "capture.enabled": next })} />
        <CoreProviderPicker title="Memory model" value={s?.["extraction.provider"] ?? null} disabled={disabled || (!captureOn && !activityEnabled(s))}
          follow={{ label: `Follow task placement (${CORE_PROVIDER_LABEL[placement.provider]})` }}
          onChange={(p) => ctx.change({ "extraction.provider": p, "extraction.model": null, "extraction.effort": null })} />
        <CoreModelRows provider={extraction.provider} model={s?.["extraction.model"] ?? null} effort={s?.["extraction.effort"] ?? null}
          fallbackModel={extraction.model} fallbackEffort={extraction.effort} disabled={disabled || (!captureOn && !activityEnabled(s))}
          onModel={(model) => ctx.change(coreModelPatch("extraction", extraction.provider, model, s?.["extraction.effort"] ?? null, extraction.model))} onEffort={(effort) => ctx.change({ "extraction.effort": effort })} />
      </SettingsSection>

      <SettingsSection title="Development steward" badge="Experimental" detail={STEWARD_DETAIL}>
        <SettingToggle label="Run the development steward in the background" checked={stewardEnabled(raw)} disabled={disabled}
          detail={!placementOn ? "Off while the task placement agent is off." : experimental ? "Sync in the Process view runs a pass at once." : undefined}
          onChange={(next) => ctx.change({ [STEWARD_SETTING]: next } as Partial<CoreSettings>)} />
      </SettingsSection>

      <SettingsSection title="Structured output" detail={STRUCTURED_OUTPUT_DETAIL}>
        <SettingToggle label="Ask agents for structured reports" checked={s?.["output.structured"] ?? false} disabled={disabled}
          detail="Read the format in Built-in agent prompts below."
          onChange={(next) => ctx.change({ "output.structured": next })} />
      </SettingsSection>

      {/* KAI-316: experimental, so shown with Experimental on, or while it is on (and for the rest of
          the visit once seen on, so switching it off does not pull the section from under the pointer).
          Another device shows it only if its Kairos knows the setting. */}
      {scopesShown && s !== null && "scopes.enabled" in s ? (
        <SettingsSection title="Scopes" badge="Experimental" detail={SCOPES_DETAIL}>
          <SettingToggle label="Route facts and launch context by scope" checked={scopesOn} disabled={disabled}
            detail="In projects whose scopes.json is turned on." onChange={(next) => ctx.change({ "scopes.enabled": next })} />
          {/* scopes.max_depth has no control: kairosd reads each project's own maxDepth, not this setting. */}
          <SettingRow label="Restructure" detail="Off stops it in every project. Propose lets projects only suggest splits and groupings, which they list in scopes.json. Auto lets a project set to auto make them itself, never changing a scope you made.">
            <SegmentedControl<ScopeAutoStructure> ariaLabel="Restructure scopes" value={s?.["scopes.auto_structure"] ?? "propose"}
              options={[{ value: "off", label: "Off" }, { value: "propose", label: "Propose" }, { value: "auto", label: "Auto" }]} disabled={disabled || !scopesOn}
              onValueChange={(next) => ctx.change({ "scopes.auto_structure": next })} />
          </SettingRow>
        </SettingsSection>
      ) : null}

      <SettingsSection title="Prompt history" detail={PROMPT_HISTORY_DETAIL}>
        <SettingToggle label="Save each prompt to the task's prompts.md" checked={s?.["capture.store_user_prompts"] ?? true} disabled={disabled}
          onChange={(next) => ctx.change({ "capture.store_user_prompts": next })} />
      </SettingsSection>

      {ctx.otherDevice !== undefined
        ? <OnlyThere device={ctx.otherDevice} items={[...(experimental ? ["Queue chat's position"] : []), "The task matching prompt", "Running the task cleaner", "Agent contracts", "Built-in agent prompts"]} />
        : <><AgentContractsSection ctx={ctx} onlyInUse={!experimental} /><BuiltInPromptsSection /></>}
    </>
  );
}
