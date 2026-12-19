// KAI-127: Settings as a full page in place of the workbench. A header with Back and the save
// status, a tab bar (the last tab chosen reopens), and a scrolling column of sections that starts
// at the top of each tab. Token analytics opens in place of the tabs and returns to them.
//
// KAI-306: the header's device menu chooses whose settings are on screen: this computer, a paired
// phone, another computer, or a cluster node. Each device's page is mounted fresh (keyed by the
// device), so one device's late answer can never show under another. Settings opens on this computer.
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import type { KairosBridge } from "../bridge.js";
import type { ListModel } from "../load.js";
import type { WorkbenchIntents } from "../workbench/intents.js";
import { SyncStore } from "../devices-sync/store.js";
import type { UpdatesStore } from "../updates/store.js";
import { Banner, PageHeader, Tab, TabList, TabPanel, Tabs, useFocusReturn, usePageEscape } from "../ui/index.js";
import { AnalyticsPage } from "./analytics/AnalyticsPage.js";
import { readSettingsTab, saveSettingsTab, SETTINGS_TAB_INFO, SETTINGS_TABS, type SettingsContext, type SettingsTabId } from "./model.js";
import { SettingsSection } from "./primitives.js";
import { AgentConfigsTab } from "./sections/AgentConfigsTab.js";
import { AppearanceTab } from "./sections/AppearanceTab.js";
import { GeneralTab } from "./sections/GeneralTab.js";
import { HarnessTab } from "./sections/HarnessTab.js";
import { DevicesTab } from "../devices-sync/DevicesTab.js"; // KAI-193 L4
import { browserStorage } from "../storage.js";
import { parseLaunchDevices, type LaunchDevice } from "../queue/LaunchDevices.js";
import { ComputerSettingsStore } from "./device/computer-store.js";
import { DevicePicker } from "./device/DevicePicker.js";
import { NodeSettings } from "./device/NodeSettings.js";
import { OnlyThere } from "./device/OnlyThere.js";
import { PhoneSettings } from "./device/PhoneSettings.js";
import { goneText, settingsTargets, THIS_KEY, whoseSettings, type SettingsTarget } from "./device/targets.js";

type Status = { saving: boolean; message: string | null };
type ReportStatus = (saving: boolean, message: string | null) => void;
type PageProps = {
  bridge: KairosBridge; model: ListModel; intents: WorkbenchIntents; onClose: () => void;
  /** KAI-193: the app's sync store and Remote access opener, for Settings › Devices. */
  sync?: SyncStore; updates?: UpdatesStore; openRemote?: () => void;
  /** The id of a card to scroll to when the page opens (the Updates pill opens at Updates). */
  section?: string | undefined;
};

const TAB_VIEWS: Readonly<Record<SettingsTabId, (props: { ctx: SettingsContext }) => ReactNode>> = {
  agents: AgentConfigsTab, appearance: AppearanceTab, general: GeneralTab, devices: DevicesTab, harness: HarnessTab,
};

/** Another computer's Settings › Devices: what this one cannot read over the link. */
function PeerDevicesTab(props: { ctx: SettingsContext }) {
  return <OnlyThere device={props.ctx.otherDevice ?? ""} items={["Which projects it syncs", "The phones paired with it"]} />;
}

/** Another computer's kairosd sends this one no settings events, so its page reads again this often. */
const PEER_POLL_MS = 15_000;

/** The tabs: this computer's settings, or with `peer` another one's, read and saved there. */
function ComputerSettings(props: PageProps & { peer: Extract<SettingsTarget, { kind: "host" }> | null; onStatus: ReportStatus; openAnalytics: () => void }) {
  const { model, intents, onClose, onStatus, peer } = props;
  const peerHost = peer?.hostId ?? null;
  const peerLabel = peer?.label ?? "";
  const store = useMemo(() => new ComputerSettingsStore(props.bridge, peerHost === null ? null : { hostId: peerHost, label: peerLabel }), [props.bridge, peerHost, peerLabel]);
  const read = () => store.current;
  const { settings, malformed, problem, saving, message } = useSyncExternalStore((listener) => store.subscribe(listener), read, read);
  const storage = useMemo(() => browserStorage(), []);
  const [tab, setTab] = useState<SettingsTabId>(() => readSettingsTab(storage));
  useEffect(() => { onStatus(saving, message); }, [onStatus, saving, message]);
  useEffect(() => store.start(), [store]);
  useEffect(() => {
    if (peerHost === null) return;
    const again = () => { if (document.visibilityState === "visible") void store.load(); };
    const timer = setInterval(again, PEER_POLL_MS);
    window.addEventListener("focus", again);
    return () => { clearInterval(timer); window.removeEventListener("focus", again); };
  }, [store, peerHost]);

  const choose = (next: SettingsTabId) => { setTab(next); saveSettingsTab(storage, next); };

  if (peer !== null && settings === null) {
    return (
      <div className="settings-scroll"><div className="settings-column">
        <SettingsSection title={problem === null ? `Reading ${peer.label}'s settings…` : `${peer.label}'s settings cannot be shown now`} detail={problem ?? "They are read from that computer."} />
      </div></div>
    );
  }

  const ctx: SettingsContext = {
    bridge: store.bridge, model, intents, malformed, settings,
    disabled: settings === null || malformed || problem !== null,
    change: (changes) => store.change(changes),
    openAnalytics: props.openAnalytics,
    close: onClose,
    ...(peer !== null ? { otherDevice: peer.label } : {}),
    ...(props.sync !== undefined ? { sync: props.sync } : {}),
    ...(props.updates !== undefined ? { updates: props.updates } : {}),
    ...(props.openRemote !== undefined ? { openRemote: props.openRemote } : {}),
  };

  return (
    <Tabs className="settings-body" value={tab} onValueChange={(next) => choose(next as SettingsTabId)}>
      <TabList className="settings-tabs" aria-label="Settings tabs">
        {SETTINGS_TABS.map((id) => <Tab key={id} value={id} title={SETTINGS_TAB_INFO[id].help}>{SETTINGS_TAB_INFO[id].title}</Tab>)}
      </TabList>
      {problem !== null ? <Banner className="settings-warning" tone="warning" role="alert">{problem.replace(/\.$/, "")}. These are the settings it had when last read; they cannot be changed now.</Banner> : null}
      {malformed ? <Banner className="settings-warning" tone="warning" role="alert">settings.json in Kairos&apos;s support folder{peer !== null ? ` on ${peer.label}` : ""} does not parse. Extraction is off until you fix or remove it.</Banner> : null}
      {/* Only the chosen tab's panel mounts, so each tab starts at its top. */}
      {SETTINGS_TABS.map((id) => {
        const View = id === "devices" && peer !== null ? PeerDevicesTab : TAB_VIEWS[id];
        return <TabPanel key={id} value={id} className="settings-scroll"><div className="settings-column"><View ctx={ctx} /></div></TabPanel>;
      })}
    </Tabs>
  );
}

const IDLE: Status = { saving: false, message: null };

export function SettingsPage(props: PageProps) {
  const { bridge, onClose } = props;
  useFocusReturn();
  const [analyticsOpen, setAnalyticsOpen] = useState(false);
  const pageRef = useRef<HTMLDivElement>(null);

  // The app's sync store when it has one; it lists the phones and the other computers.
  const own = useMemo(() => (props.sync === undefined ? new SyncStore(bridge) : null), [props.sync, bridge]);
  const sync = props.sync ?? own!;
  useEffect(() => (own === null ? undefined : own.start()), [own]);
  const readSync = () => sync.current;
  const devices = useSyncExternalStore((listener) => sync.subscribe(listener), readSync, readSync);
  const [launch, setLaunch] = useState<LaunchDevice[]>([]);
  useEffect(() => {
    const run = { live: true };
    // No answer (an older kairosd, no Tailscale): the menu leaves the nodes out.
    bridge.ksp.call("launch.devices", {}).then((body) => { if (run.live) setLaunch(parseLaunchDevices(body)?.devices ?? []); }, () => undefined);
    return () => { run.live = false; };
  }, [bridge]);

  const [chosen, setChosen] = useState<{ key: string; label: string } | null>(null);
  // "Last seen 5 min ago" in the menu moves on with the clock.
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 60_000); return () => clearInterval(timer); }, []);
  const targets = settingsTargets(devices, launch, now);
  const target = targets.find((t) => t.key === chosen?.key) ?? targets[0]!;
  const gone = chosen !== null && chosen.key !== target.key ? chosen.label : null;
  const pick = (key: string) => { const next = targets.find((t) => t.key === key); setChosen(next === undefined || key === THIS_KEY ? null : { key, label: next.label }); };
  // Connected, offline, and revoked show within seconds while another device is on screen.
  const elsewhere = target.kind !== "this";
  useEffect(() => (elsewhere ? sync.watch() : undefined), [sync, elsewhere]);

  const [status, setStatus] = useState<Status & { key: string }>({ ...IDLE, key: THIS_KEY });
  const onStatus = useCallback<ReportStatus>((saving, message) => setStatus({ key: target.key, saving, message }), [target.key]);
  const { saving, message } = status.key === target.key ? status : IDLE;

  // Opening Settings is the user's act, so the selected tab takes focus: Escape and the arrow keys
  // (which Radix handles on a focused tab) work at once.
  // Back from Token analytics, focus returns to the button that opened it.
  const fromAnalytics = useRef(false);
  useEffect(() => {
    if (analyticsOpen) { fromAnalytics.current = true; return; }
    const page = pageRef.current;
    const back = fromAnalytics.current ? page?.querySelector<HTMLElement>('[data-opens="analytics"]') : null;
    fromAnalytics.current = false;
    (back ?? page?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]') ?? page)?.focus({ preventScroll: true });
  }, [analyticsOpen]);
  const section = props.section;
  useEffect(() => {
    if (section === undefined) return;
    // A card that opens its group scrolls in with the group's heading, so the heading is not cut off at the top.
    const frame = requestAnimationFrame(() => {
      const card = document.getElementById(section);
      const before = card?.previousElementSibling;
      const target = before?.classList.contains("settings-group-heading") === true ? before : card;
      // Only the panel scrolls: scrollIntoView would also scroll the window and push the toolbar off screen.
      const scroller = target?.closest<HTMLElement>(".settings-scroll");
      if (target == null || scroller == null) return;
      const margin = Number.parseFloat(getComputedStyle(target).scrollMarginTop) || 0;
      scroller.scrollTop += target.getBoundingClientRect().top - scroller.getBoundingClientRect().top - margin;
    });
    return () => cancelAnimationFrame(frame);
  }, [section]);
  // Escape goes back one level while focus is on the page (or nowhere): from Token analytics to
  // Settings, from Settings to the workbench. A control that claimed it first (an open menu, a
  // sheet, the command palette over the page) keeps it.
  usePageEscape(() => analyticsOpen ? document.querySelector(".analytics-page") : pageRef.current, () => {
    if (analyticsOpen) setAnalyticsOpen(false);
    else onClose();
  });

  if (analyticsOpen) return <AnalyticsPage bridge={bridge} onClose={() => setAnalyticsOpen(false)} />;
  const whose = whoseSettings(target);

  return (
    <div className="settings-page" role="region" aria-label={target.kind === "this" ? "Settings" : `Settings for ${target.label}`} ref={pageRef} tabIndex={-1}>
      <PageHeader className="settings-header" title="Settings" onBack={onClose}
        actions={<span className={`settings-status${message !== null && message !== "Saved" && !saving ? " error" : ""}`} role="status" title={saving ? undefined : message ?? undefined}>{saving ? "Saving…" : message ?? ""}</span>}>
        {/* With nothing else to pick (no other Mac, phone or node), the menu would offer one choice. */}
        {targets.length > 1 || target.kind !== "this" ? <DevicePicker targets={targets} value={target.key} onChange={pick} /> : null}
      </PageHeader>
      {gone !== null ? <p className="settings-whose problem" role="alert">{goneText(gone)}</p> : null}
      {whose !== null ? <p className="settings-whose">{whose}</p> : null}
      {target.kind === "this" || target.kind === "host" ? (
        <ComputerSettings key={target.key} {...props} sync={sync} peer={target.kind === "host" ? target : null} onStatus={onStatus} openAnalytics={() => setAnalyticsOpen(true)} />
      ) : (
        <div className="settings-scroll" key={target.key}>
          <div className="settings-column">
            {target.kind === "phone"
              ? <PhoneSettings bridge={bridge} deviceId={target.deviceId} label={target.label} connected={target.connected} onStatus={onStatus} onShowThis={() => setChosen(null)} openRemote={props.openRemote} />
              : <NodeSettings bridge={bridge} node={target.node} />}
          </div>
        </div>
      )}
    </div>
  );
}
