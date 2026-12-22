// KAI-127 lane 2: Settings › Appearance. Colors: the theme (Light, Dark, or System; in
// theme/appearance-prefs.ts), the background and highlight color (KAI-131), and on a Mac the style
// (Liquid Glass, KAI-223), each applied at once; then what the queue shows, then the Terminal card
// (KAI-128). KAI-161: the Mac and its paired phones share these through kairosd
// (theme/appearance-sync.ts); on a phone, a switch keeps an appearance of its own instead.
// KAI-306: the same cards show another Mac's or a phone's appearance (DeviceAppearance), through
// settings/appearance-editor.ts.
import { useEffect } from "react";
import { LOCAL_HOST, remoteHost } from "@kairos/domain/host";
import type { CoreSettings } from "../../api/core-agents.js";
import { TerminalSettings } from "../../queue/TerminalSettings.js";
import { appearancePrefs, type ThemeChoice } from "../../theme/appearance-prefs.js";
import { separateThemePrefs, snapshotFromSettings, snapshotToSettingsPatch, useSeparateTheme } from "../../theme/appearance-sync.js";
import { useViewPrefs, viewPrefs } from "../../shell/view-prefs.js";
import { SegmentedControl } from "../../ui/index.js";
import { PHONE_SETTING_LABELS } from "../../mobile/preferences.js";
import { AgentViewSection } from "../../chat/AgentViewSettings.js"; // KAI-299
import { backgroundPrefs } from "../../theme/background-theme.js";
import { highlightPrefs } from "../../theme/highlight-color.js";
import { BackgroundPicker } from "./BackgroundPicker.js";
import { HighlightPicker } from "./HighlightPicker.js";
import { StylePicker } from "./StylePicker.js";
import { AppearanceEditing, useAppearanceChoice, useAppearanceEditor, useQueueChoice } from "../appearance-editor.js";
import { OnlyThere } from "../device/OnlyThere.js";
import type { SettingsContext } from "../model.js";
import { SettingCaption, SettingRow, SettingsSection, SettingToggle } from "../primitives.js";

const THEME_SEGMENTS: readonly { value: ThemeChoice; label: string; title: string }[] = [
  { value: "light", label: "Light", title: "Always light" },
  { value: "dark", label: "Dark", title: "Always dark" },
  { value: "system", label: "System", title: "Light or dark with the device's appearance" },
];

/** The cards. Inside <AppearanceEditing.Provider> they show another device's values and leave out what each window keeps for itself. */
function AppearanceCards(props: { mobile?: boolean }) {
  const mobile = props.mobile === true;
  const editor = useAppearanceEditor();
  const [prefs, update] = useAppearanceChoice();
  const [queue, updateQueue] = useQueueChoice();
  const view = useViewPrefs();
  const here = editor === null;
  const device = editor?.device ?? `this ${remoteHost()}`;
  return (
    <>
      <SettingsSection title="Colors" detail={here ? undefined : `System follows ${device}'s own light or dark setting.`}>
        <SettingRow label="Theme">
          <SegmentedControl<ThemeChoice> ariaLabel="Theme" value={prefs.theme} options={THEME_SEGMENTS} onValueChange={(theme) => update({ theme })} />
        </SettingRow>
        <BackgroundPicker />
        <HighlightPicker />
        {/* Liquid Glass needs the Mac's own window, so each Mac keeps its own. */}
        {here && !mobile && LOCAL_HOST === "macos" ? <StylePicker /> : null}
      </SettingsSection>
      <SettingsSection title="Queue">
        <SettingToggle label="Task notifications" checked={queue.taskNotices}
          detail="Show agents' notices on task cards. Banners, email, and iMessage have their own switches in Notifications on the General tab."
          onChange={(taskNotices) => updateQueue({ taskNotices })} />
        <SettingToggle label="Capacity panel" checked={queue.capacityPanel}
          // The load is always the computer agents run on, even on the page for a phone's own settings.
          detail={`Show this ${remoteHost()}'s CPU and memory load above the queue and in New task${here ? "" : ` on ${device}`}, with a launch recommendation. It never blocks a launch.`}
          onChange={(capacityPanel) => updateQueue({ capacityPanel })} />
      </SettingsSection>
      {here && !mobile ? (
        <SettingsSection title="Status bar">
          <SettingToggle label="Always show usage meters" checked={view.allUsage}
            detail="Off: a provider's meter appears once it passes 70% of a usage limit."
            onChange={(allUsage) => viewPrefs.update({ allUsage })} />
        </SettingsSection>
      ) : null}
      {/* KAI-299: Terminal or Chat for agent panes, and the Chat view's reading font. Kept per window. */}
      {here && !mobile ? <AgentViewSection /> : null}
      <TerminalSettings mobile={mobile} />
    </>
  );
}

/** KAI-306: the look in another device's settings; `change` gets only the keys that changed. */
export function DeviceAppearance(props: { device: string; settings: Partial<CoreSettings>; change(patch: Partial<CoreSettings>): void }) {
  const value = snapshotFromSettings(props.settings);
  return (
    <AppearanceEditing.Provider value={{ device: props.device, value, change: (next) => props.change(snapshotToSettingsPatch(next, value)) }}>
      <AppearanceCards />
    </AppearanceEditing.Provider>
  );
}

export function AppearanceTab(props: { ctx: SettingsContext }) {
  const { ctx } = props;
  const mobile = ctx.mobile === true;
  const separate = useSeparateTheme();
  // Another window may have changed the choice since this one read it.
  useEffect(() => { appearancePrefs.refresh(); backgroundPrefs.refresh(); highlightPrefs.refresh(); separateThemePrefs.refresh(); }, []);

  if (ctx.otherDevice !== undefined) {
    return (
      <>
        <fieldset className="settings-fieldset" disabled={ctx.disabled}>
          <DeviceAppearance device={ctx.otherDevice} settings={ctx.settings ?? {}} change={ctx.change} />
        </fieldset>
        <OnlyThere device={ctx.otherDevice} items={["Style and Liquid Glass", "Status bar usage meters", "Agent view and the Chat font", "GPU rendering for terminals"]} />
      </>
    );
  }

  // A phone that follows the Mac changes the Mac's appearance, which needs Operate access.
  const readOnly = mobile && !separate && ctx.canWrite === false;
  const synced = <AppearanceCards mobile={mobile} />;

  return (
    <>
      {mobile ? (
        <SettingsSection title={`Sync with your ${remoteHost()}`}>
          <SettingToggle label={`${PHONE_SETTING_LABELS.separate} on this phone`} checked={separate}
            detail={separate
              ? "Changes here stay on this phone."
              : `This phone follows your ${remoteHost()}'s theme, colors, Queue options, and terminal look, and a change here changes them on the ${remoteHost()} too.`}
            onChange={(next) => separateThemePrefs.set(next)} />
          {readOnly ? <SettingCaption tone="warning">{ctx.readOnlyReason ?? `Changing your ${remoteHost()}'s appearance needs Operate access.`} Turn on Separate appearance to change it on this phone only.</SettingCaption> : null}
        </SettingsSection>
      ) : null}
      {/* On the phone a disabled fieldset disables every synced control, the terminal card's included. */}
      {mobile ? <fieldset className="settings-fieldset" disabled={readOnly}>{synced}</fieldset> : synced}
      {/* KAI-158: this phone's own choice, outside the fieldset so it stays open to a phone that only reads. */}
      {mobile ? <AgentViewSection mobile /> : null}
    </>
  );
}
