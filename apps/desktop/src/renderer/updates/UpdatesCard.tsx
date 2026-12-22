// KAI-195: Settings › General › Updates, and the title-bar pill that opens it. The card always shows
// whether this Mac needs a restart (a drain, in the service's words), so "none needed" never looks
// like a broken feature; Restart now asks first, and the confirmed press is the maintainer's approval
// of the drain (master plan section 5.1).
import { useEffect, useMemo, useRef, useSyncExternalStore } from "react";
import { SettingCaption, SettingsSection } from "../settings/primitives.js";
import type { KairosBridge } from "../bridge.js";
import { Button, ConfirmStrip, Dialog, Spinner, StatusDot, type Tone } from "../ui/index.js";
import type { SettingsContext } from "../settings/model.js";
import { drainState, updatesPill, UpdatesStore, type DrainState, type UpdatesView } from "./store.js";

export const UPDATES_CARD_ID = "updates-settings";
export const DRAIN_WARNING = "Every agent pauses, Kairos.app closes, and the Kairos service and terminal host restart on the latest main. Agents resume and Kairos reopens when it finishes; a notice reports the result.";
const deviceWarning = (device: string): string => `Every agent on ${device} pauses, and Kairos closes there and restarts on the latest main. The agents resume when it finishes.`;

const TITLES: Readonly<Record<DrainState, string>> = {
  checking: "Checking…",
  unsupported: "Restart status is not available",
  unknown: "Cannot tell whether a restart is needed",
  none: "No Kairos restart needed",
  needed: "Kairos restart needed",
  waiting: "Kairos restart queued",
  running: "Restarting Kairos",
};

/** Warning only when the user has to act (press Restart now, or find out why the state is unknown); a spinner only while something runs, so a queued restart is a plain dot. */
const TONES: Readonly<Record<Exclude<DrainState, "checking" | "running">, Tone>> = {
  unsupported: "neutral", unknown: "warning", none: "neutral", needed: "warning", waiting: "neutral",
};
const inProgress = (state: DrainState): state is "checking" | "running" => state === "checking" || state === "running";

const when = (iso: string | null): string | null => {
  const at = iso === null ? NaN : Date.parse(iso);
  return Number.isNaN(at) ? null : new Date(at).toLocaleString(undefined, { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" });
};

function useUpdatesView(store: UpdatesStore): UpdatesView {
  return useSyncExternalStore((notify) => store.subscribe(notify), () => store.current, () => store.current);
}

/** One sentence under the state. */
function explain(state: DrainState, view: UpdatesView): string | null {
  const { status } = view;
  if (state === "unsupported") return "It needs the updated Kairos service.";
  if (state === "unknown") return status?.note ?? view.error;
  if (state === "none") return "Nothing merged since the last restart changes the terminal host or the database.";
  if (state === "waiting") {
    const { ahead = [], expected_start: start = null } = status!.job;
    const behind = ahead.length === 0 ? "another heavy job" : ahead.length === 1 ? ahead[0] : `${ahead[0]} and ${ahead.length - 1} more`;
    const at = when(start);
    return `Agents keep working until it starts. It runs after ${behind}${at === null ? "" : `, around ${at}`}. The Schedule shows the whole queue.`;
  }
  // The service's own start message names its parts (kairosd, kairos-pty, install-cli); this says what the user sees.
  if (state === "running") return "Agents pause, the Kairos service restarts with the update, and Kairos reopens.";
  if (state === "needed") {
    // The list below names each commit, so the sentence only counts them.
    const count = status!.commits.length;
    return `${count} ${count === 1 ? "commit is" : "commits are"} waiting for a restart.`;
  }
  return null;
}

type UpdatesProps = { view: UpdatesView; canWrite?: boolean | undefined; onCheck: () => void; onAsk: () => void; onCancel: () => void; onDrain: () => void };

export function UpdatesCardView(props: UpdatesProps) {
  return (
    <SettingsSection title="Updates" id={UPDATES_CARD_ID}
      detail="Most changes install while agents keep working. Changes to the terminal host or the database wait for a restart, which pauses every agent and starts only when you press Restart Kairos now.">
      <UpdatesBody {...props} />
    </SettingsSection>
  );
}

/** Whether a restart is needed, what waits for it, and the button: this device's card, or another's dialog (KAI-343), which names it. */
export function UpdatesBody(props: UpdatesProps & { device?: string }) {
  const { view, device } = props;
  const warning = device === undefined ? DRAIN_WARNING : deviceWarning(device);
  const restart = device === undefined ? "Restart Kairos now" : "Restart Kairos";
  // KAI-161: a paired phone without Operate access sees the state but cannot restart the service.
  const canDrain = props.canWrite !== false;
  const actions = useRef<HTMLDivElement>(null);
  const { status, phase } = view;
  const state = drainState(view);
  const sentence = explain(state, view);
  // The log path is for when something went wrong; while a restart runs, the state line says enough.
  const failed = phase.kind === "refused" || phase.kind === "failed";
  const log = failed ? status?.job.log ?? null : null;
  const asking = state === "needed" && (phase.kind === "confirm" || phase.kind === "busy");
  const lastDrain = status?.last_drain ?? null;
  const finished = when(lastDrain?.finished ?? null);
  const checked = when(status?.checked_at ?? null);
  return (
    <>
      <div className={`updates-state ${state}`} role="status">
        {inProgress(state) ? <Spinner /> : <StatusDot tone={TONES[state]} />}
        <strong>{TITLES[state]}</strong>
        {sentence !== null ? <span className="updates-sentence">{sentence}</span> : null}
      </div>
      {state === "needed" ? (
        <ul className="updates-commits" aria-label="Commits waiting for a restart">
          {status!.commits.slice(0, 8).map((c) => (
            <li key={c.sha} title={c.reasons.join("\n")}><code>{c.sha.slice(0, 8)}</code> {c.subject}</li>
          ))}
          {status!.commits.length > 8 ? <li>and {status!.commits.length - 8} more</li> : null}
        </ul>
      ) : null}
      {status !== null ? (
        <dl className="general-info">
          {finished !== null ? <div><dt>Last restart</dt><dd>{finished}</dd></div> : null}
          {checked !== null ? <div><dt>Checked</dt><dd>{checked}</dd></div> : null}
          {log !== null ? <div><dt>Restart log</dt><dd>{log}</dd></div> : null}
        </dl>
      ) : null}
      {asking ? (
        <ConfirmStrip className="updates-confirm" message={warning} keepLabel="Not now" action={phase.kind === "busy" ? "Starting…" : restart} danger busy={phase.kind === "busy"}
          onKeep={props.onCancel} onConfirm={props.onDrain} returnTo={() => actions.current?.querySelector("button")} />
      ) : (
        <div ref={actions} className="settings-actions">
          {state === "needed" ? <Button size="sm" variant={canDrain ? "primary" : "secondary"} className="updates-drain" onClick={props.onAsk} disabled={!canDrain} tooltip={warning}>{restart}…</Button> : null}
          <Button size="sm" onClick={props.onCheck} disabled={view.checking}>{view.checking ? "Checking…" : "Check again"}</Button>
        </div>
      )}
      {failed ? <SettingCaption tone="warning">{phase.message}</SettingCaption> : null}
      {view.error !== null && status !== null ? <SettingCaption tone="warning">The last check failed: {view.error}</SettingCaption> : null}
    </>
  );
}

export function UpdatesCard(props: { ctx: SettingsContext }) {
  const { bridge, updates, canWrite } = props.ctx;
  const store = useMemo(() => updates ?? new UpdatesStore(bridge), [bridge, updates]);
  const view = useUpdatesView(store);
  useEffect(() => { void store.refresh(0); }, [store]);
  return <UpdatesCardView view={view} canWrite={canWrite} onCheck={() => void store.refresh(0)} onAsk={() => store.ask()} onCancel={() => store.cancel()} onDrain={() => void store.drain()} />;
}

/** How often another device is asked again while it restarts: it is not here to announce the end. */
const RESTART_POLL_MS = 5_000;

/** KAI-343: another device's updates, in a dialog from its column in Settings › Devices. */
export function DeviceUpdatesDialog(props: { bridge: KairosBridge; hostId: string; device: string; versions: string | null; onClose: () => void }) {
  const store = useMemo(() => new UpdatesStore(props.bridge, props.hostId), [props.bridge, props.hostId]);
  const view = useUpdatesView(store);
  const state = drainState(view);
  useEffect(() => { void store.refresh(0); }, [store]);
  useEffect(() => {
    if (state !== "running" && state !== "waiting") return;
    const timer = setInterval(() => void store.refresh(0), RESTART_POLL_MS);
    return () => clearInterval(timer);
  }, [store, state]);
  return (
    <Dialog title={`Updates on ${props.device}`} onClose={props.onClose} footer={<Button onClick={props.onClose}>Close</Button>}>
      <div className="updates-device">
        {props.versions !== null ? <p>{props.versions}</p> : null}
        <UpdatesBody view={view} device={props.device} onCheck={() => void store.refresh(0)} onAsk={() => store.ask()} onCancel={() => store.cancel()} onDrain={() => void store.drain()} />
      </div>
    </Dialog>
  );
}

/** The title-bar pill, beside the sync pill; it opens Settings › Updates. */
export function UpdatesPill(props: { store: UpdatesStore; onOpen: () => void }) {
  const label = updatesPill(useUpdatesView(props.store));
  if (label === null) return null;
  return (
    <Button variant="ghost" size="sm" className="toolbar-pill updates-pill" icon={label.tone === "busy" ? <Spinner /> : <StatusDot tone={label.tone === "queued" ? "neutral" : "warning"} />} onClick={props.onOpen} tooltip={`${label.text}. Open Settings › General › Updates`}>
      {label.text}
    </Button>
  );
}
