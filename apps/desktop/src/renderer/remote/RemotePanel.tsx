// The Remote access panel (KAI-094 strategy section 4.1): the saved-intent
// switch and its live line, the setup checklist (one line when every check
// passes, else a row per failed or running check, each failed row with its fix),
// the once-only Certificate Transparency notice, paired devices, and the
// collapsed advanced settings. It polls `remote.status` every 5 s only while
// it is mounted (RemoteStore.watch).
import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useNow } from "../hooks.js";
import { Banner, Button, ConfirmStrip, Disclosure, Field, PageHeader, Select, Spinner, StatusDot, Switch, TextInput, useFocusReturn, usePageEscape } from "../ui/index.js";
import { copyText } from "../clipboard.js";
import { CopyButton } from "../CopyButton.js";
import { PairModal } from "./PairModal.js";
import { ACCESS_LABEL, checkedLine, deviceMeta, displayChecks, liveLine } from "./format.js";
import { activeDevices, type RemoteStore, type RemoteView } from "./store.js";
import type { Access, Check, Fix } from "./types.js";
import { remoteHost } from "@kairos/domain/host";

export type ProjectRef = { project_id: string; name: string };


export const CT_NOTICE =
  `Turning on HTTPS certificates publishes this ${remoteHost()}'s tailnet name (for example mac.tailnet.ts.net) in public Certificate Transparency logs. Your files and traffic stay private.`;

/** The tailnet sharing switch's description, shown while it is on. */
export const SHARING_WARNING = `Anyone you share this ${remoteHost()} with on Tailscale can pair a device if they see a code.`;

/** The live line's mark: a spinner while it starts or stops, warning when degraded (the user has to act), none otherwise. */
function LiveMark(props: { tone: ReturnType<typeof liveLine>["tone"] }) {
  return props.tone === "busy" ? <Spinner /> : props.tone === "degraded" ? <StatusDot tone="warning" /> : null;
}

export function useRemoteView(store: RemoteStore): RemoteView {
  return useSyncExternalStore((notify) => store.subscribe(notify), () => store.current, () => store.current);
}

function FixControl(props: { fix: Fix; onOpen: (target: string) => void; onAction: (action: string) => void }) {
  const { fix } = props;
  if (fix.kind === "copy_command") {
    return (
      <span className="fix">
        <code>{fix.value}</code>
        <CopyButton size="sm" text={fix.value} label={fix.label} />
      </span>
    );
  }
  return <span className="fix"><Button size="sm" onClick={() => (fix.kind === "action" ? props.onAction(fix.value) : props.onOpen(fix.value))}>{fix.label}</Button></span>;
}

/**
 * The checks that need a look: a row per failed or running check, the failed one with its fix.
 * Passed checks are counted in the line under it (checkedLine); checks skipped after a failure
 * run again once it is fixed.
 */
export function Checklist(props: { checks: Check[]; onOpen: (target: string) => void; onAction: (action: string) => void }) {
  const rows = displayChecks(props.checks);
  if (rows.length === 0) return <div className="remote-empty">Not checked yet.</div>;
  const open = rows.filter((check) => check.state === "fail" || check.state === "pending");
  if (open.length === 0) return null;
  return (
    <ul className="remote-checklist">
      {open.map((check) => (
        <li key={check.id} className="remote-check" data-check={check.id} data-state={check.state}>
          {check.state === "pending" ? <Spinner label="checking" /> : <StatusDot tone="warning" label="failed" />}
          <span className="summary">{check.summary}</span>
          {check.state === "fail" && check.fix !== null ? <FixControl fix={check.fix} onOpen={props.onOpen} onAction={props.onAction} /> : <span />}
        </li>
      ))}
    </ul>
  );
}

export function RemotePanel(props: {
  store: RemoteStore;
  projects: ReadonlyArray<ProjectRef>;
  onClose?: () => void;
  /** Test seeds for state a click would set; the app never passes them. */
  initial?: { advancedOpen?: boolean; enableRequested?: boolean; pairOpen?: boolean };
}) {
  const { store } = props;
  useFocusReturn();
  const rootRef = useRef<HTMLDivElement>(null);
  const onClose = props.onClose;
  // Opening the page is the user's act, so it takes focus (as Schedule and the task map do): Escape
  // then closes it even when it was opened from the title bar's pill.
  useEffect(() => { rootRef.current?.focus({ preventScroll: true }); }, []);
  usePageEscape(() => rootRef.current, () => onClose?.());
  const view = useRemoteView(store);
  const now = useNow(30_000);
  const [advancedOpen, setAdvancedOpen] = useState(props.initial?.advancedOpen ?? false);
  const [enableRequested, setEnableRequested] = useState(props.initial?.enableRequested ?? false);
  const [pairOpen, setPairOpen] = useState(props.initial?.pairOpen ?? false);
  const [confirmRevoke, setConfirmRevoke] = useState<string | null>(null);
  const [portDraft, setPortDraft] = useState<string | null>(null);
  const [focusPort, setFocusPort] = useState(0);
  const portField = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    void store.refresh();
    return store.watch();
  }, [store]);
  useEffect(() => {
    if (focusPort > 0) portField.current?.focus();
  }, [focusPort]);

  const open = (target: string) => {
    const shell = store.bridge.shell;
    if (shell === undefined) void copyText(target);
    else void shell.openExternal(target).catch(() => void copyText(target));
  };
  const action = (name: string) => {
    if (name === "change_port") {
      setAdvancedOpen(true);
      setFocusPort((n) => n + 1);
    }
  };

  const header = <PageHeader className="remote-header" title="Remote access" {...(props.onClose !== undefined ? { onBack: props.onClose } : {})} />;

  if (view.phase === "unsupported") {
    return <div className="pane remote-page" ref={rootRef} tabIndex={-1}>{header}<div className="remote-panel muted">Remote access needs the updated Kairos service.</div></div>;
  }
  const status = view.status;
  if (status === null) {
    return (
      <div className="pane remote-page" ref={rootRef} tabIndex={-1}>
        {header}
        <div className="remote-panel">
          {view.phase === "failed" ? <Banner tone="danger" actions={<Button size="sm" onClick={() => void store.refresh()}>Retry</Button>}>Remote access status unavailable: {view.error}</Banner> : <div className="muted">Loading…</div>}
        </div>
      </div>
    );
  }

  const live = liveLine(status);
  const devices = activeDevices(view.devices);
  const showNotice = !status.ack_ct_notice && (status.enabled || enableRequested);
  const port = portDraft ?? String(status.https_port);
  const portValue = Number(port);
  const portValid = Number.isInteger(portValue) && portValue >= 1 && portValue <= 65535;

  const toggle = () => {
    // The switch flips saved intent only. Turning off never waits on health.
    if (status.enabled) {
      setEnableRequested(false);
      void store.configure({ enabled: false });
    } else if (!status.ack_ct_notice) {
      setEnableRequested(true);
    } else {
      void store.configure({ enabled: true });
    }
  };

  return (
    <div className="pane remote-page" ref={rootRef} tabIndex={-1}>
      {header}
      <div className="remote-panel">
        <section className="remote-section">
          <div className="remote-switch-row">
            <Switch checked={status.enabled} onCheckedChange={toggle} disabled={view.saving} label="Allow my tailnet devices to reach Kairos" />
            {view.saving ? <span className="muted">Saving…</span> : null}
          </div>
          {/* Off says nothing the switch does not; on shows the address. */}
          {live.tone === "off" ? null : <div className="remote-live" data-tone={live.tone}>
            <LiveMark tone={live.tone} />
            {live.url !== null ? <a href={live.url} onClick={(e) => { e.preventDefault(); void copyText(live.url!); }} title="Click to copy">{live.url}</a> : live.text}
          </div>}
          {view.error !== null ? <div className="remote-error">{view.error}</div> : null}
        </section>

        {showNotice ? (
          <section className="remote-section remote-ct-notice" data-notice="ct">
            <p>{CT_NOTICE}</p>
            {status.enabled ? (
              <Button disabled={view.saving} onClick={() => void store.configure({ ack_ct_notice: true })}>I understand</Button>
            ) : (
              <div className="remote-notice-actions">
                <Button variant="primary" disabled={view.saving} onClick={() => { setEnableRequested(false); void store.configure({ enabled: true, ack_ct_notice: true }); }}>Turn on</Button>
                <Button variant="ghost" onClick={() => setEnableRequested(false)}>Not now</Button>
              </div>
            )}
          </section>
        ) : null}

        {/* the maintainer, canvas review 2026-12-01: the switch and the certificate notice lead, then Devices, then setup. */}
        <section className="remote-section">
          <h3>Paired phones</h3>
          <p className="muted">An iPhone, iPad or Android phone shows and controls the agents on this device over Tailscale. It cannot run agents itself.</p>
          <div className="remote-devices">
            {devices.length === 0 ? <div className="remote-empty">No paired phones yet.</div> : null}
            {devices.map((device) => (
              <div className="remote-device-row" key={device.device_id} data-device-id={device.device_id}>
                <div>
                  <span className="label">{device.label}</span>
                  <div className="meta">{deviceMeta(device, props.projects, now)}</div>
                </div>
                <div className="remote-device-actions">
                  <Select
                    aria-label={`Access for ${device.label}`}
                    value={device.access}
                    onChange={(e) => void store.updateDevice(device.device_id, { access: e.target.value as Access })}
                  >
                    {(["observe", "respond", "operate"] as const).map((a) => <option key={a} value={a}>{ACCESS_LABEL[a]}</option>)}
                  </Select>
                  <Button variant="ghost" size="sm" className="remote-revoke" disabled={confirmRevoke === device.device_id} onClick={() => setConfirmRevoke(device.device_id)}>Revoke</Button>
                </div>
                {confirmRevoke === device.device_id ? (
                  <ConfirmStrip className="remote-confirm" danger action="Revoke"
                    message={`Revoke ${device.label}? It loses access at once and has to pair again.`}
                    returnTo={() => rootRef.current?.querySelector<HTMLElement>(`[data-device-id="${CSS.escape(device.device_id)}"] .remote-revoke`)}
                    onKeep={() => setConfirmRevoke(null)} onConfirm={() => { setConfirmRevoke(null); void store.revoke(device.device_id); }} />
                ) : null}
              </div>
            ))}
          </div>
          <div className="remote-device-footer">
            <Button
              variant="primary"
              disabled={status.phase !== "on" || !status.enabled}
              title={status.phase === "on" ? undefined : "Remote access must be on and reachable"}
              onClick={() => setPairOpen(true)}
            >
              Pair a device
            </Button>
            {/* With one device, its own Revoke does the same thing. */}
            {devices.length < 2 ? null : (
              <Button variant="ghost" className="remote-revoke-all" disabled={confirmRevoke === "*"} onClick={() => setConfirmRevoke("*")}>Revoke all</Button>
            )}
          </div>
          {confirmRevoke === "*" ? (
            <ConfirmStrip className="remote-confirm" danger action="Revoke all"
              message={`Revoke all ${devices.length} devices? Each loses access at once and has to pair again.`}
              returnTo={() => rootRef.current?.querySelector<HTMLElement>(".remote-revoke-all")}
              onKeep={() => setConfirmRevoke(null)} onConfirm={() => { setConfirmRevoke(null); void store.revokeAll(); }} />
          ) : null}
        </section>

        <section className="remote-section">
          <h3>Setup checklist</h3>
          <Checklist checks={status.checks} onOpen={open} onAction={action} />
          <div className="muted remote-checked">
            <span>{checkedLine(status.checks, status.checked_at, now)}</span>
            <Button variant="ghost" size="sm" flush onClick={() => void store.refreshStatus()}>Check again</Button>
          </div>
        </section>

        <section className="remote-section">
          <Disclosure className="remote-advanced" open={advancedOpen} onToggle={(e) => setAdvancedOpen(e.currentTarget.open)} summary="Advanced">
            <div className="remote-adv-field">
              <Field label="HTTPS port">
                {(id, describedBy) => (
                  <TextInput
                    id={id}
                    aria-describedby={describedBy}
                    ref={portField}
                    className="remote-port"
                    type="number"
                    inputMode="numeric"
                    min={1}
                    max={65535}
                    value={port}
                    onChange={(e) => setPortDraft(e.target.value)}
                  />
                )}
              </Field>
              <Button
                disabled={!portValid || portValue === status.https_port || view.saving}
                onClick={() => void store.configure({ https_port: portValue }).then(() => setPortDraft(null))}
              >
                Save
              </Button>
            </div>
            <Switch className="remote-adv-field" checked={status.keep_awake} disabled={view.saving} onCheckedChange={(on) => void store.configure({ keep_awake: on })}
              label={`Keep this ${remoteHost()} awake while remote access is on`} />
            <Switch className="remote-adv-field" checked={!status.owner_only} disabled={view.saving} onCheckedChange={(on) => void store.configure({ owner_only: !on })}
              label="Allow other people on my tailnet" {...(status.owner_only ? {} : { description: SHARING_WARNING })} />
          </Disclosure>
        </section>
      </div>
      {pairOpen ? <PairModal store={store} projects={props.projects} onClose={() => setPairOpen(false)} /> : null}
    </div>
  );
}
