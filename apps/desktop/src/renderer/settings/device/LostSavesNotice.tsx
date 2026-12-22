// KAI-306: a settings change that was not saved, said after the user left that device's page.
import { useSyncExternalStore } from "react";
import { Banner, Button } from "../../ui/index.js";
import { lostSaves, type LostSaves } from "./saves.js";

export function LostSavesNotice(props: { store?: LostSaves }) {
  const store = props.store ?? lostSaves;
  const read = () => store.current;
  const lost = useSyncExternalStore((listener) => store.subscribe(listener), read, read);
  if (lost.length === 0) return null;
  return (
    <Banner className="lost-saves" tone="warning" role="alert" actions={<Button variant="link" onClick={() => store.clear()}>Dismiss</Button>}>
      {lost.map(({ device, reason }) => <p key={device}>A change to {device}&apos;s settings was not saved: {reason}</p>)}
    </Banner>
  );
}
