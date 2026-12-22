// KAI-127 lane 1: Focus Queue's CoreAgentProviderPicker and CoreAgentModelRows
// (PlacementSettingsView.swift) for Kairos's core agents, moved from the old Settings sheet's
// CoreModelRows. Kairos stores one model and effort per core agent, not per provider, so a chosen
// provider shows its one row; an unset picker shows the model it falls back to.
import type { CoreProvider } from "../api/core-agents.js";
import { CORE_PROVIDER_LABEL, coreEffortChoices, coreModelChoices, coreStartEffort } from "./harness-core-agents.js";
import { useLiveModels } from "../model-catalog.js";
import { Select } from "../ui/index.js";
import { SettingField } from "./primitives.js";

/** "Run placement on": a provider picker, with an optional first choice that follows another setting. */
export function CoreProviderPicker(props: {
  title: string; value: CoreProvider | null; follow?: { label: string } | undefined; disabled: boolean; onChange(next: CoreProvider | null): void;
}) {
  return (
    <SettingField label={props.title}>
      {(id) => (
        <Select id={id} value={props.value ?? ""} disabled={props.disabled}
          onChange={(e) => props.onChange(e.target.value === "" ? null : e.target.value as CoreProvider)}>
          {props.follow !== undefined ? <option value="">{props.follow.label}</option> : null}
          {(["claude", "codex", "copilot"] as const).map((p) => <option key={p} value={p}>{CORE_PROVIDER_LABEL[p]}</option>)}
        </Select>
      )}
    </SettingField>
  );
}

/**
 * The provider's model and effort pickers. KAI-184 (the maintainer, 2026-12-10): no blank
 * "Default" choice; an unset key shows the concrete model and effort kairosd runs (the fallback).
 */
export function CoreModelRows(props: {
  provider: CoreProvider; model: string | null; effort: string | null;
  fallbackModel: string; fallbackEffort: string | null; disabled: boolean;
  onModel(model: string | null): void; onEffort(effort: string | null): void;
}) {
  useLiveModels(); // KAI-242
  const label = CORE_PROVIDER_LABEL[props.provider];
  const model = props.model ?? props.fallbackModel;
  const efforts = coreEffortChoices(props.provider, model);
  const effort = props.effort ?? props.fallbackEffort ?? coreStartEffort(props.provider, model);
  return (
    <>
      <SettingField label={`${label} model`}>
        {(id) => (
          <Select id={id} value={model} disabled={props.disabled} onChange={(e) => props.onModel(e.target.value)}>
            {coreModelChoices(props.provider, [props.fallbackModel, props.model]).map((m) => <option key={m.model} value={m.model}>{m.label}</option>)}
          </Select>
        )}
      </SettingField>
      {efforts.length > 0 ? (
        <SettingField label="Effort">
          {(id) => (
            <Select id={id} value={effort ?? ""} disabled={props.disabled} onChange={(e) => props.onEffort(e.target.value)}>
              {efforts.map((choice) => <option key={choice} value={choice}>{choice}</option>)}
            </Select>
          )}
        </SettingField>
      ) : null}
    </>
  );
}
