// KAI-193 L4: the sync status pill in the window's title bar (M21 section 10). "Syncing 3
// changes…", "MacBook offline", "Sync paused: update needed", or a join request. It reports live
// health, follows the store's one read and its events, and never polls. With sync off or healthy,
// or on a kairosd without sync, it shows nothing; Settings › Devices is always there.
import { Button, Spinner, StatusDot } from "../ui/index.js";
import { syncPill, type PillTone } from "./model.js";
import { useSyncView } from "./DevicesSyncScreen.js";
import type { SyncStore } from "./store.js";

/** Syncing turns a spinner; only a join request or a paused sync uses the warning color. */
function PillMark(props: { tone: PillTone }) {
  if (props.tone === "busy") return <Spinner />;
  return <StatusDot tone={props.tone === "attention" ? "warning" : "neutral"} />;
}

export function SyncPill(props: { store: SyncStore; onOpen: () => void }) {
  const view = useSyncView(props.store);
  const label = syncPill(view.peers, view.peersRow, view.status);
  if (label === null) return null;
  return (
    <Button variant="ghost" size="sm" className="toolbar-pill" data-tone={label.tone} onClick={props.onOpen} tooltip={`${label.text}. Open Settings › Devices`} icon={<PillMark tone={label.tone} />}>
      {/* A pill that asks for the user keeps a short label on a narrow title bar (shell.css); screen readers read the full one. */}
      {label.short !== undefined ? <><span className="toolbar-pill-full">{label.text}</span><span className="toolbar-pill-short" aria-hidden="true">{label.short}</span></> : label.text}
    </Button>
  );
}
