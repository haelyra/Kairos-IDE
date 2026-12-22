// The sidebar footer pill (KAI-094 strategy section 4.1): "Remote starting…" or "Remote needs
// attention". Off, or on and healthy, it shows nothing: the panel opens from Settings › Devices ›
// Phones. It follows the store's one read and its `remote.state` pushes; it never polls. A
// coordinator without remote access shows no pill.
import { Button, Spinner, StatusDot } from "../ui/index.js";
import { pillLabel } from "./format.js";
import { useRemoteView } from "./RemotePanel.js";
import type { RemoteStore } from "./store.js";

export function RemotePill(props: { store: RemoteStore; onOpen: () => void }) {
  const label = pillLabel(useRemoteView(props.store));
  if (label === null) return null;
  return (
    <Button variant="ghost" size="sm" data-tone={label.tone} onClick={props.onOpen} title="Remote access"
      icon={label.tone === "busy" ? <Spinner /> : <StatusDot tone="warning" />}>
      {label.text}
    </Button>
  );
}
