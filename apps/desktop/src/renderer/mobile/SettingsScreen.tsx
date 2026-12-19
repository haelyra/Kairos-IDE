// Settings (KAI-111 / KAI-161): the gear at the top right of every mobile screen. The phone shows
// the Mac's five Settings tabs, read through kairosd's settings.get and followed through its
// settings.changed events; changing a Mac setting needs Operate access. Devices opens first, with
// this phone's connection to its Mac (connection-check.ts names the hop of the Tailscale path that
// fails). Appearance follows the Mac's unless "Separate appearance on this phone" is on.
import { useCallback, useEffect, useMemo, useState } from "react";
import { gatewayOrigin, type LinkState } from "@kairos/remote-web/client";
import { checkSummary, initialSteps, type CheckStep } from "./connection-check.js";
import { Badge, Button, ConfirmStrip, Field, SegmentedControl, Switch, Tab, TabList, TabPanel, Tabs, TextInput, type Tone } from "../ui/index.js";
import { accessReason, allows, useDeviceAccess } from "./device-access.js";
import type { KairosBridge } from "../bridge.js";
import { loadCoreSettings, resumeAfterRestart, saveCoreSettings, type CoreSettings } from "../api/core-agents.js";
import { ListModel } from "../load.js";
import type { WorkbenchIntents } from "../workbench/intents.js";
import { AnalyticsPage } from "../settings/analytics/AnalyticsPage.js";
import {
  readSettingsTab, saveSettingsTab, SETTINGS_TAB_INFO, SETTINGS_TABS,
  type SettingsContext, type SettingsTabId,
} from "../settings/model.js";
import { SettingCaption, SettingRow, SettingsSection, SettingToggle } from "../settings/primitives.js";
import { AgentConfigsTab } from "../settings/sections/AgentConfigsTab.js";
import { AppearanceTab } from "../settings/sections/AppearanceTab.js";
import { GeneralTab } from "../settings/sections/GeneralTab.js";
import { HarnessTab } from "../settings/sections/HarnessTab.js";
import {
  TEXT_SIZE_MAX, TEXT_SIZE_MIN, readCheckGateway, readTerminalPrefs, saveCheckGateway, saveTerminalPrefs,
  type LineBreaks, type TerminalPrefs,
} from "./preferences.js";
import { readForceDom, writeForceDom } from "../terminal-renderer.js";
import { terminalColorVars, useTerminalTheme } from "./terminal-theme.js";
import { capital, remoteHost, remoteHostPlural } from "@kairos/domain/host";

export type PairedMac = { mac: string; gateway: string; label: string; deviceId: string; pairedAt: string };

export type ConnectionInfo = {
  /** Null while this phone is not paired (demo data). */
  paired: PairedMac | null;
  /** The live control link; null when unpaired. */
  link: LinkState | null;
  notice: string | null;
  /** Runs the check against a gateway origin; the native root supplies fetch, the socket, and this phone's key. */
  check: (gateway: string, onUpdate: (steps: CheckStep[]) => void) => Promise<CheckStep[]>;
  retryNow?: () => void;
  forget?: () => Promise<void>;
};

export const APP_VERSION = "0.0.0";

/** The link state in a few words, with the tone of its badge. */
export function linkLabel(link: LinkState | null, now: number = Date.now()): { tone: Tone; text: string } {
  if (link === null) return { tone: "warning", text: "Not paired · demo data" };
  switch (link.state) {
    case "online": return { tone: "success", text: "Online" };
    case "connecting": return { tone: "warning", text: "Connecting…" };
    case "reconnecting": {
      const wait = Math.max(0, Math.ceil((link.retry_at - now) / 1000));
      return { tone: link.unreachable ? "danger" : "warning", text: `${link.unreachable ? `${capital(remoteHost())} unreachable` : "Reconnecting"}${wait > 0 ? ` · retry in ${wait} s` : ""}` };
    }
    case "revoked": return { tone: "danger", text: "Access removed" };
    case "stopped": return { tone: "warning", text: "Stopped" };
  }
}

const STEP_MARK: Record<CheckStep["state"], string> = { pending: "○", running: "…", ok: "✓", fail: "✕", skipped: "–" };

export function CheckSteps(props: { steps: readonly CheckStep[] }) {
  return (
    <ol className="m-check-steps">
      {props.steps.map((s) => (
        <li key={s.id} className={`m-check-step ${s.state}`}>
          <span className="m-check-mark" aria-hidden="true">{STEP_MARK[s.state]}</span>
          <span className="m-check-body">
            <span className="m-check-label">{s.label}{s.ms !== null && s.state === "ok" ? <span className="muted"> · {s.ms} ms</span> : null}</span>
            {s.detail !== "" ? <span className="m-check-detail">{s.detail}</span> : null}
          </span>
        </li>
      ))}
    </ol>
  );
}

function Row(props: { label: string; value: string; mono?: boolean }) {
  return (
    <div className="m-set-row">
      <span className="m-set-label">{props.label}</span>
      <span className={props.mono === true ? "m-set-value m-path" : "m-set-value"}>{props.value}</span>
    </div>
  );
}

function formatPaired(iso: string): string {
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? iso : date.toLocaleString();
}

export function ConnectionSection(props: { connection: ConnectionInfo | null }) {
  const { connection } = props;
  const paired = connection?.paired ?? null;
  const [steps, setSteps] = useState<CheckStep[] | null>(null);
  const [running, setRunning] = useState(false);
  const [checkedAt, setCheckedAt] = useState<string | null>(null);
  const [address, setAddress] = useState(() => readCheckGateway());
  const [confirmForget, setConfirmForget] = useState(false);
  const target = paired?.gateway ?? gatewayOrigin(address.trim());
  const status = linkLabel(connection?.link ?? null);

  const run = async () => {
    if (connection === null || target === null || running) return;
    if (paired === null) saveCheckGateway(target);
    setRunning(true);
    setSteps(initialSteps());
    try {
      setSteps(await connection.check(target, setSteps));
    } finally {
      setCheckedAt(new Date().toLocaleTimeString());
      setRunning(false);
    }
  };
  const summary = steps === null || running ? null : checkSummary(steps);

  return (
    <section className="settings-card m-set" aria-labelledby="set-connection">
      <div className="settings-card-title">
        <h3 id="set-connection">Connection</h3>
        <Badge tone={status.tone} dot>{status.text}</Badge>
      </div>
      {connection?.notice != null ? <p className="m-set-note warn">{connection.notice}</p> : null}
      {paired !== null ? (
        <div className="m-set-rows">
          <Row label={capital(remoteHost())} value={paired.mac} />
          <Row label="Address" value={paired.gateway} mono />
          <Row label="This phone" value={paired.label} />
          <Row label="Paired" value={formatPaired(paired.pairedAt)} />
          {connection?.link?.state === "online" ? <Row label="Access" value={connection.link.whoami.access} /> : null}
          {connection?.link?.state === "reconnecting" ? <Row label="Last error" value={connection.link.error} /> : null}
        </div>
      ) : (
        <>
          <p className="m-set-note">This phone is not paired, so it shows demo data. To pair, open Remote access in Kairos on the {remoteHost()}, choose Pair a device, and scan the code with the iPhone Camera.</p>
          {connection !== null ? <Field label={`${capital(remoteHost())} address to check`} error={address.trim() !== "" && target === null ? `Use the https://….ts.net:port address shown in Remote access on the ${remoteHost()}.` : undefined}>
            {(id, describedBy) => <TextInput id={id} aria-describedby={describedBy} className="m-mono-input" value={address} onChange={(e) => setAddress(e.target.value)} placeholder="https://your-mac.tailnet.ts.net:8443"
              inputMode="url" autoCapitalize="off" autoCorrect="off" spellCheck={false} />}
          </Field> : null}
        </>
      )}
      {/* Outside the iPhone app there is nothing to check with, so no button that cannot work. */}
      {connection !== null ? (
        <div className="m-set-actions">
          <Button variant="primary" onClick={() => void run()} disabled={target === null || running}>{running ? "Checking…" : "Check connection"}</Button>
          {paired !== null && connection.retryNow !== undefined && connection.link?.state === "reconnecting"
            ? <Button onClick={() => connection.retryNow?.()}>Reconnect now</Button> : null}
        </div>
      ) : null}
      {steps !== null ? <CheckSteps steps={steps} /> : null}
      {summary !== null ? <p className={`m-set-summary ${summary.tone}`} role="status">{summary.text}{checkedAt !== null ? <span className="muted"> · {checkedAt}</span> : null}</p> : null}
      {paired !== null && connection?.forget !== undefined ? (
        confirmForget ? (
          <ConfirmStrip danger message={`Forget ${paired.mac}? This phone pairs again to reach it.`} action="Forget"
            onConfirm={() => { setConfirmForget(false); void connection.forget?.(); }} onKeep={() => setConfirmForget(false)} />
        ) : <Button variant="ghost" flush className="m-set-quiet" onClick={() => setConfirmForget(true)}>Forget this {remoteHost()}…</Button>
      ) : null}
    </section>
  );
}

/**
 * KAI-118 parity with the desktop's Settings › General › Notifications. The phone gets no OS banners of its
 * own until M20's companion push (post-MVP); until then the Mac's email and iMessage channels
 * reach it. The preferences live on the Mac (settings.get is not a remote row), so this section
 * says where they are. The event list itself is on the Mac, where it can be changed.
 */
export function NotificationsSection() {
  return (
    <section className="m-card m-set" aria-labelledby="set-notifications">
      <h2 id="set-notifications" className="m-set-title">Notifications</h2>
      <p className="m-set-note">Your {remoteHost()} tells you when an agent finishes with evidence or waits on you. To get these on this phone, turn on Email or iMessage in Kairos on the {remoteHost()}, under Settings › General › Notifications.</p>
    </section>
  );
}

export const LINE_BREAK_LABELS: Record<LineBreaks, string> = { wrap: "Wrap for this phone", get mac() { return `Match the ${remoteHost()}`; } };

/**
 * Line breaks and text size (KAI-094 lane D round 4) are this phone's alone: wrapping changes only
 * how the phone shows the agent's terminal, never the Mac's terminal size. So is the renderer
 * (M15 section 5.2): the agent screen reuses TerminalView, so it honors the switch too. Shown under
 * Settings › Appearance, after the cards the phone shares with the Mac.
 */
export function TerminalSection() {
  const [prefs, setPrefs] = useState<TerminalPrefs>(() => readTerminalPrefs());
  const theme = useTerminalTheme(); // KAI-176: the sample is drawn in the terminal's colors.
  const [forceDom, setForceDom] = useState(readForceDom);
  const update = (next: TerminalPrefs) => { setPrefs(next); saveTerminalPrefs(next); };
  const wrap = prefs.lineBreaks === "wrap";
  return (
    <SettingsSection title="Terminal on this phone">
      <SettingRow label="Line breaks" detail={wrap
        ? `Agent text wraps at this phone's width at the size below. The ${remoteHost()}'s terminal keeps its own width.`
        : `Shows the ${remoteHost()}'s lines as they are, scaled down to fit this phone.`}>
        <SegmentedControl ariaLabel="Line breaks" value={prefs.lineBreaks} onValueChange={(lineBreaks) => update({ ...prefs, lineBreaks })}
          options={[{ value: "wrap", label: LINE_BREAK_LABELS.wrap }, { value: "mac", label: LINE_BREAK_LABELS.mac }]} />
      </SettingRow>
      <SettingRow label="Text size">
        <div className="m-text-size">
          <Button aria-label="Smaller text" disabled={!wrap || prefs.textSize <= TEXT_SIZE_MIN} onClick={() => update({ ...prefs, textSize: prefs.textSize - 1 })}>A−</Button>
          <span className="m-set-value" aria-live="polite">{prefs.textSize} px</span>
          <Button aria-label="Larger text" disabled={!wrap || prefs.textSize >= TEXT_SIZE_MAX} onClick={() => update({ ...prefs, textSize: prefs.textSize + 1 })}>A+</Button>
        </div>
      </SettingRow>
      {wrap ? <p className="m-text-sample" style={{ ...terminalColorVars(theme), fontSize: `${prefs.textSize}px` }}>⏺ The agent&apos;s reply reads like this.</p> : null}
      <SettingToggle label="Use GPU (WebGL) rendering" checked={!forceDom}
        onChange={(next) => { writeForceDom(!next); setForceDom(!next); }}
        detail="Off draws the terminal with the slower DOM renderer. Try it if terminal text looks wrong." />
    </SettingsSection>
  );
}

/** What the phone knows about the Mac's Resume after restart setting. */
export type RestartSetting = { state: "loading" } | { state: "unavailable"; message: string } | { state: "ready"; on: boolean; saving: boolean; error: string | null };

/** KAI-159: why the phone shows the setting read-only, or null when it can change it. */
export function restartNote(setting: RestartSetting, writeReason: string | null): string | null {
  if (setting.state === "unavailable") return `Kairos on the ${remoteHost()} did not share this setting (${setting.message}). Change it there, under Settings › General › ${capital(remoteHost())} restarts.`;
  if (setting.state === "ready" && setting.error !== null) return `Not saved: ${setting.error}`;
  return writeReason;
}

/**
 * KAI-159 (D1): the desktop's Settings › General › Mac restarts switch, through kairosd's
 * settings (settings.get, settings.update). Changing it needs Operate, as starting agents does.
 */
export function RestartSection(props: { bridge: KairosBridge | null; initial?: RestartSetting }) {
  const { bridge } = props;
  const [setting, setSetting] = useState<RestartSetting>(props.initial ?? (bridge === null ? { state: "unavailable", message: `no ${remoteHost()}` } : { state: "loading" }));
  const device = useDeviceAccess(bridge ?? NO_BRIDGE);
  useEffect(() => {
    if (bridge === null || props.initial !== undefined) return;
    let live = true;
    loadCoreSettings(bridge).then(
      (view) => { if (live) setSetting({ state: "ready", on: resumeAfterRestart(view.settings), saving: false, error: null }); },
      (error: unknown) => { if (live) setSetting({ state: "unavailable", message: (error as { code?: string; message?: string }).code ?? String((error as Error).message ?? error) }); },
    );
    return () => { live = false; };
  }, [bridge, props.initial]);
  const writeReason = bridge === null ? null : accessReason(device, "operate", "Changing this");
  const canWrite = bridge !== null && setting.state === "ready" && !setting.saving && allows(device, "operate");
  const change = (on: boolean) => {
    if (!canWrite || bridge === null || setting.state !== "ready" || setting.on === on) return;
    setSetting({ ...setting, on, saving: true, error: null });
    saveCoreSettings(bridge, { "sessions.resume_after_restart": on }).then(
      (view) => setSetting({ state: "ready", on: resumeAfterRestart(view.settings), saving: false, error: null }),
      (error: unknown) => setSetting({ state: "ready", on: !on, saving: false, error: (error as Error).message ?? String(error) }),
    );
  };
  const note = restartNote(setting, writeReason);
  return (
    <section className="m-card m-set" aria-labelledby="set-restart">
      <h2 id="set-restart" className="m-set-title">{capital(remoteHost())} restarts</h2>
      {setting.state === "loading" ? <p className="m-set-note">Loading…</p> : null}
      {setting.state === "ready" ? (
        <Switch label="Resume agents after a restart" checked={setting.on} disabled={!canWrite} onCheckedChange={change}
          description={`Before the ${remoteHost()} restarts, logs out, or shuts down, Kairos closes every agent safely. On: each one comes back by itself in its own conversation. Off: each waits for Resume.`} />
      ) : null}
      {note !== null ? <p className="m-set-note warn">{note}</p> : null}
    </section>
  );
}

/** useDeviceAccess needs a bridge; with none the section is read-only anyway. */
const NO_BRIDGE = {
  daemon: { status: () => Promise.resolve({ state: "failed", remediation: `Not paired with a ${remoteHost()}.` }), ensureStarted: () => Promise.resolve({ state: "failed", remediation: `Not paired with a ${remoteHost()}.` }) },
  ksp: { call: () => Promise.reject(new Error(`no ${remoteHost()}`)), beginLoad: () => Promise.reject(new Error(`no ${remoteHost()}`)), onEvent: () => () => {}, openTerminal: () => Promise.reject(new Error(`no ${remoteHost()}`)) },
  security: { report: () => Promise.resolve({}) },
} as unknown as KairosBridge;

const NOOP_INTENTS: WorkbenchIntents = {
  openAgent() {},
  openDocument() {},
  openFiles() {},
  setMode() {},
};

function browserStorage(): Storage | null {
  try { return globalThis.localStorage ?? null; } catch { return null; }
}

/** The phone's Devices tab: its connection to the Mac, and where the rest of device admin is. */
function MobileDevicesTab(props: { connection: ConnectionInfo | null }) {
  return (
    <>
      <ConnectionSection connection={props.connection} />
      <SettingsSection title={`${capital(remoteHostPlural())} and paired phones`}>
        <SettingCaption>Pair a device, change a phone&apos;s access (Observe, Respond, or Operate), or sync {remoteHostPlural()} in Kairos on your {remoteHost()}, under Settings › Devices and Remote access.</SettingCaption>
      </SettingsSection>
    </>
  );
}

export function SettingsScreen(props: {
  connection: ConnectionInfo | null;
  bridge?: KairosBridge | null;
  model?: ListModel | null;
  initialTab?: SettingsTabId;
  onClose?: () => void;
}) {
  const bridge = props.bridge ?? null;
  const effectiveBridge = bridge ?? NO_BRIDGE;
  const storage = useMemo(() => browserStorage(), []);
  const fallbackModel = useMemo(() => new ListModel(effectiveBridge), [effectiveBridge]);
  const model = props.model ?? fallbackModel;
  const device = useDeviceAccess(effectiveBridge);
  const canWrite = bridge !== null && allows(device, "operate");
  const readOnlyReason = bridge === null
    ? `Demo data: pair with your ${remoteHost()} to change ${remoteHost()} settings.`
    : accessReason(device, "operate", `Changing ${remoteHost()} settings`);

  // A phone's first concern is its link to the Mac, so Settings opens on Devices until another tab is chosen.
  const [tab, setTab] = useState<SettingsTabId>(() => props.initialTab ?? readSettingsTab(storage, "devices"));
  const [analyticsOpen, setAnalyticsOpen] = useState(false);
  const [settings, setSettings] = useState<CoreSettings | null>(null);
  const [malformed, setMalformed] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (bridge === null) return;
    const run = { live: true };
    loadCoreSettings(bridge)
      .then((view) => { if (run.live) { setSettings(view.settings); setMalformed(view.malformed); setMessage(null); } })
      .catch((error: unknown) => { if (run.live) setMessage(`Settings did not load: ${(error as Error).message}`); });
    const off = typeof bridge.ksp.onEvent === "function"
      ? bridge.ksp.onEvent((msg) => {
        if (!run.live || msg.kind !== "event" || msg.event.type !== "settings.changed") return;
        const body = msg.event.body as { settings?: CoreSettings; malformed?: boolean };
        if (body.settings !== undefined) {
          setSettings(body.settings);
          if (typeof body.malformed === "boolean") setMalformed(body.malformed);
        }
      })
      : () => {};
    return () => { run.live = false; off(); };
  }, [bridge]);

  const change = useCallback((changes: Partial<CoreSettings>) => {
    if (!canWrite || bridge === null) return;
    setSettings((current) => (current === null ? current : { ...current, ...changes }));
    setSaving(true);
    saveCoreSettings(bridge, changes)
      .then((view) => { setSettings(view.settings); setMalformed(view.malformed); setMessage("Saved"); })
      .catch((error: unknown) => {
        setMessage(`Not saved: ${(error as Error).message}`);
        loadCoreSettings(bridge).then((view) => setSettings(view.settings)).catch(() => undefined);
      })
      .finally(() => setSaving(false));
  }, [bridge, canWrite]);

  const choose = (next: SettingsTabId) => { setTab(next); saveSettingsTab(storage, next); };

  const ctx: SettingsContext = {
    bridge: effectiveBridge,
    model,
    intents: NOOP_INTENTS,
    settings,
    malformed,
    disabled: !canWrite || settings === null || malformed,
    change,
    openAnalytics: () => setAnalyticsOpen(true),
    close: () => props.onClose?.(),
    mobile: true,
    canWrite,
    readOnlyReason,
  };

  if (analyticsOpen) {
    return (
      <div className="m-screen m-settings m-settings-analytics">
        <AnalyticsPage bridge={effectiveBridge} onClose={() => setAnalyticsOpen(false)} />
      </div>
    );
  }

  return (
    <Tabs className="m-screen m-settings m-settings-page" role="region" aria-label="Settings" value={tab} onValueChange={(next) => choose(next as SettingsTabId)}>
      <TabList className="m-settings-tabs" aria-label="Settings tabs">
        {SETTINGS_TABS.map((id) => <Tab key={id} value={id} title={SETTINGS_TAB_INFO[id].help}>{SETTINGS_TAB_INFO[id].title}</Tab>)}
      </TabList>
      {saving || message !== null ? (
        <p className={`m-set-note${message !== null && message !== "Saved" && !saving ? " warn" : ""}`} role="status">{saving ? "Saving…" : message}</p>
      ) : null}
      {malformed ? <p className="m-set-note warn" role="alert">settings.json in Kairos&apos;s support folder does not parse. Extraction is off until you fix or remove it on your {remoteHost()}.</p> : null}
      {readOnlyReason !== null && tab !== "devices" && tab !== "appearance" ? <p className="m-set-note warn">{readOnlyReason}</p> : null}
      {/* Only the chosen tab's panel mounts, so each tab starts at its top. */}
      {SETTINGS_TABS.map((id) => (
        <TabPanel key={id} value={id}><div className="settings-column m-settings-column">
          {id === "agents" ? <AgentConfigsTab ctx={ctx} />
            : id === "appearance" ? <><AppearanceTab ctx={ctx} /><TerminalSection /></>
            : id === "general" ? (
              <>
                <GeneralTab ctx={ctx} />
                <SettingsSection title="This app">
                  <div className="m-set-rows">
                    <Row label="Version" value={`Kairos ${APP_VERSION}`} />
                  </div>
                </SettingsSection>
              </>
            )
            : id === "devices" ? <MobileDevicesTab connection={props.connection} />
            : <HarnessTab ctx={ctx} />}
        </div></TabPanel>
      ))}
    </Tabs>
  );
}
