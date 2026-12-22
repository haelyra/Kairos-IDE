// KAI-127 lane 1: Settings › Agents › Permissions. Kairos has provider-specific modes
// (`permissions.claude`, `permissions.codex`, `permissions.kimi` …), which kairosd reads at every
// launch that leaves the mode to Settings.
import { permissionSetting, type CoreSettings } from "../api/core-agents.js";
import { isProviderPermissionMode, PERMISSION_HELP, PERMISSION_LABELS, PROVIDER_PERMISSION_MODES, PERMISSION_PROVIDERS, type PermissionProvider } from "../launch-options.js";
import { Select } from "../ui/index.js";
import { SettingField, SettingsSection } from "./primitives.js";

export const PERMISSION_PROVIDER_LABEL: Readonly<Record<PermissionProvider, string>> = { claude: "Claude", codex: "Codex", kimi: "Kimi", copilot: "Copilot", gemini: "Gemini", antigravity: "Antigravity", openrouter: "OpenRouter", grok: "Grok", opencode: "OpenCode" };

export const PERMISSIONS_DETAIL = "The mode each provider's new agents launch in. New Task and New Agent can pick another for one launch. These are each provider's own modes, and provider and organization policies still apply. Kairos adds no sandbox of its own.";

/** The Permissions section: one row per provider with its supported choices and behavior. */
export function AgentPermissionSettings(props: { settings: Partial<CoreSettings> | null; disabled: boolean; change: (changes: Partial<CoreSettings>) => void }) {
  return (
    <SettingsSection title="Permissions" detail={PERMISSIONS_DETAIL}>
      {PERMISSION_PROVIDERS.map((provider) => {
        const value = permissionSetting(props.settings, provider);
        const label = PERMISSION_PROVIDER_LABEL[provider];
        const modes = PROVIDER_PERMISSION_MODES[provider];
        return (
          <SettingField key={provider} label={label} detail={PERMISSION_HELP[provider][value]}>
            {(id, describedBy) => modes.length === 1 ? <output data-slot="value" id={id} aria-describedby={describedBy}>{PERMISSION_LABELS[provider][value]}</output> : (
              <Select id={id} aria-describedby={describedBy} aria-label={`${label} permissions`} value={value} disabled={props.disabled}
                onChange={(e) => { if (isProviderPermissionMode(provider, e.target.value)) props.change({ [`permissions.${provider}`]: e.target.value } as Partial<CoreSettings>); }}>
                {modes.map((mode) => <option key={mode} value={mode}>{PERMISSION_LABELS[provider][mode]}</option>)}
              </Select>
            )}
          </SettingField>
        );
      })}
    </SettingsSection>
  );
}
