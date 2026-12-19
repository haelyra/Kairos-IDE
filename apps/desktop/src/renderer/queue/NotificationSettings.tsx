// KAI-118: Settings › Notifications (M20 device delivery preferences). One row per event class,
// one column per channel, saved at once through settings.update like the rest of the sheet.
// Email and iMessage stay off until an address is set ("nothing leaves the machine until
// configured"); the SMTP password is a Keychain item, never a field here.
// KAI-127 lane 2: a card on Settings › General, built from the page's primitives; its styles live
// in settings/sections/general.css.
import { useState } from "react";
import { useViewPrefs } from "../shell/view-prefs.js";
import { SettingCaption, SettingRow, SettingsSection, SettingToggle } from "../settings/primitives.js";
import { Checkbox, Disclosure, Field, Select, TextInput } from "../ui/index.js";
import { composing } from "../commands/keyboard.js";
import {
  KEYCHAIN_SMTP_SERVICE,
  NOTICE_AUTO_CLEAR_CHOICES,
  NOTIFY_CHANNELS,
  NOTIFY_CHANNEL_LABELS,
  NOTIFY_CLASSES,
  NOTIFY_CLASS_HELP,
  NOTIFY_CLASS_LABELS,
  channelConfigured,
  noticeAutoClearLabel,
  notifyKey,
  readNotifySettings,
  type NotifyChannel,
  type NotifySettings,
} from "@kairos/domain/notifications";

type Change = (changes: Partial<NotifySettings>) => void;

type TextProps = { label: string; value: string | null; placeholder?: string; disabled: boolean; onSave: (value: string | null) => void; inputMode?: "email" | "tel" | "numeric" | "text" };

/** A text setting that saves on blur or Enter; an empty field clears it to null. A saved value remounts the field. */
function TextSetting(props: TextProps) {
  return <TextDraft key={props.value ?? ""} {...props} />;
}

function TextDraft(props: TextProps) {
  const [draft, setDraft] = useState(props.value ?? "");
  const save = () => {
    const next = draft.trim() === "" ? null : draft.trim();
    if (next !== props.value) props.onSave(next);
  };
  return (
    <Field className="general-field" label={props.label}>
      {(id) => <TextInput type="text" id={id} value={draft} placeholder={props.placeholder} disabled={props.disabled} inputMode={props.inputMode ?? "text"}
        autoCapitalize="off" autoCorrect="off" spellCheck={false}
        onChange={(e) => setDraft(e.target.value)} onBlur={save} onKeyDown={(e) => { if (e.key === "Enter" && !composing(e.nativeEvent)) save(); }} />}
    </Field>
  );
}

const WHY_OFF: Record<Exclude<NotifyChannel, "os">, string> = {
  email: "Set a recipient and an SMTP server below first.",
  imessage: "Set an iMessage address below first.",
};

/** `device`: the other computer these belong to, named where the card would say this one (KAI-306). */
export function NotificationSettings(props: { device?: string; settings: Record<string, unknown> | null; disabled: boolean; change: Change }) {
  const s = readNotifySettings(props.settings);
  const channelLabel = (channel: NotifyChannel) => (channel === "os" && props.device !== undefined ? props.device : NOTIFY_CHANNEL_LABELS[channel]);
  const off = props.disabled || !s["notify.enabled"];
  const port = s["notify.email.port"];
  const emailReady = channelConfigured(s, "email");
  const imessageReady = channelConfigured(s, "imessage");
  // Folded at first unless half filled in; after that the person's own open or closed choice stands,
  // so completing the form never folds it away under the cursor.
  const emailStarted = !emailReady && [s["notify.email.to"], s["notify.email.from"], s["notify.email.host"], s["notify.email.user"]].some((v) => v !== null && v !== "");
  const [emailOpen, setEmailOpen] = useState<boolean | null>(null);
  const [imessageOpen, setIMessageOpen] = useState(false);
  // The orchestrator is the experimental Queue chat's; its row shows where that feature does, and
  // whenever Watch agents is on, since the Orchestrator then notifies with experimental features off.
  const { experimental } = useViewPrefs();
  const classes = NOTIFY_CLASSES.filter((cls) => cls !== "orchestrator" || experimental || props.settings?.["qchat.orchestrator.watch"] === true);
  const autoClearMinutes = s["notify.auto_clear.minutes"];
  const autoClearChoices = NOTICE_AUTO_CLEAR_CHOICES.includes(autoClearMinutes)
    ? NOTICE_AUTO_CLEAR_CHOICES
    : [autoClearMinutes, ...NOTICE_AUTO_CLEAR_CHOICES].sort((a, b) => a - b);
  return (
    <SettingsSection title="Notifications" id="notification-settings"
      detail="Agents that finish with evidence or wait on you always show in the task list and their panes. These settings also send them to your devices, once per event. A notification never takes focus; clicking one opens the agent.">
      <SettingToggle label="Send device notifications" checked={s["notify.enabled"]} disabled={props.disabled}
        onChange={(next) => props.change({ "notify.enabled": next })} />
      <table className="general-notify-grid">
        <thead>
          <tr><th scope="col">Event</th>{NOTIFY_CHANNELS.map((channel) => <th key={channel} scope="col">{channelLabel(channel)}</th>)}</tr>
        </thead>
        <tbody>
          {classes.map((cls) => (
            <tr key={cls}>
              <th scope="row"><span>{NOTIFY_CLASS_LABELS[cls]}</span><SettingCaption>{NOTIFY_CLASS_HELP[cls]}</SettingCaption></th>
              {NOTIFY_CHANNELS.map((channel) => {
                const ready = channelConfigured(s, channel);
                const key = notifyKey(cls, channel);
                return (
                  <td key={channel} title={ready || channel === "os" ? undefined : WHY_OFF[channel]}>
                    <Checkbox ariaLabel={`${NOTIFY_CLASS_LABELS[cls]}: ${channelLabel(channel)}`} checked={s[key] && ready} disabled={off || !ready}
                      onCheckedChange={(on) => props.change({ [key]: on } as Partial<NotifySettings>)} />
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
      {/* Each channel's setup stays folded until it has a value: most people use only this Mac's notifications. */}
      <Disclosure open={emailOpen ?? emailStarted} onToggle={(e) => setEmailOpen(e.currentTarget.open)} summary={`Email${emailReady ? `: ${s["notify.email.to"]}` : ""}`}>
      <div className="general-notify-fields">
        <TextSetting label="Send to" value={s["notify.email.to"]} placeholder="you@example.com" inputMode="email" disabled={props.disabled} onSave={(v) => props.change({ "notify.email.to": v })} />
        <TextSetting label="From" value={s["notify.email.from"]} placeholder="Same as Send to" inputMode="email" disabled={props.disabled} onSave={(v) => props.change({ "notify.email.from": v })} />
        <TextSetting label="SMTP server" value={s["notify.email.host"]} placeholder="smtp.example.com" disabled={props.disabled} onSave={(v) => props.change({ "notify.email.host": v })} />
        <TextSetting label="Port" value={port === null ? null : String(port)} placeholder={s["notify.email.security"] === "tls" ? "465" : "587"} inputMode="numeric" disabled={props.disabled}
          onSave={(v) => props.change({ "notify.email.port": v === null ? null : Number(v) })} />
        <Field className="general-field" label="Security">
          {(id) => <Select id={id} value={s["notify.email.security"]} disabled={props.disabled} onChange={(e) => props.change({ "notify.email.security": e.target.value as NotifySettings["notify.email.security"] })}>
            <option value="tls">TLS (port 465)</option>
            <option value="starttls">STARTTLS (port 587)</option>
          </Select>}
        </Field>
        <TextSetting label="Login" value={s["notify.email.user"]} placeholder="No login" disabled={props.disabled} onSave={(v) => props.change({ "notify.email.user": v })} />
      </div>
      <SettingCaption>Kairos reads the SMTP password from {props.device ?? "your Mac"}&apos;s Keychain item &ldquo;{KEYCHAIN_SMTP_SERVICE}&rdquo; for the login above, and never stores it. Add it once in Terminal:<code className="general-command">security add-generic-password -s &quot;{KEYCHAIN_SMTP_SERVICE}&quot; -a {s["notify.email.user"] ?? "LOGIN"} -w</code></SettingCaption>
      </Disclosure>
      <Disclosure open={imessageOpen} onToggle={(e) => setIMessageOpen(e.currentTarget.open)} summary={`iMessage${imessageReady ? `: ${s["notify.imessage.to"]}` : ""}`}>
      <div className="general-notify-fields">
        <TextSetting label="Send iMessages to" value={s["notify.imessage.to"]} placeholder="+1 555 555 0123 or you@icloud.com" inputMode="email" disabled={props.disabled} onSave={(v) => props.change({ "notify.imessage.to": v })} />
      </div>
      <SettingCaption>Sent from {props.device ?? "this Mac"}&apos;s Messages app. macOS asks once whether Kairos may control Messages.</SettingCaption>
      </Disclosure>
      <h4 className="general-subheading">Task notices</h4>
      <SettingToggle label="Auto-clear task notices"
        detail="Removes an agent's notice from its task card after the delay below, so old notices do not pile up. An agent can set its own delay for a notice."
        checked={s["notify.auto_clear.enabled"]} disabled={props.disabled}
        onChange={(next) => props.change({ "notify.auto_clear.enabled": next })} />
      <SettingRow label="Clear after">
        <Select aria-label="Clear after" value={String(autoClearMinutes)}
          disabled={props.disabled || !s["notify.auto_clear.enabled"]}
          onChange={(e) => props.change({ "notify.auto_clear.minutes": Number(e.target.value) })}>
          {autoClearChoices.map((m) => <option key={m} value={String(m)}>{noticeAutoClearLabel(m)}</option>)}
        </Select>
      </SettingRow>
      <SettingToggle label="Wait until task is viewed"
        detail="Recommended: starts the countdown after you click the task or open the notice, so unseen notices stay visible."
        checked={s["notify.auto_clear.require_viewed"]} disabled={props.disabled || !s["notify.auto_clear.enabled"]}
        onChange={(next) => props.change({ "notify.auto_clear.require_viewed": next })} />
    </SettingsSection>
  );
}
