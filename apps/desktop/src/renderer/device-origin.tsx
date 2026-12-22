// KAI-300 (the maintainer, 2026-12-17): every agent names the computer it runs on, in its status's
// tooltip ("Runs on MacBook"). Another Mac's agent also shows that Mac's badge beside its status.
//
// Another Mac's agent carries its owner's name in `host` (peer-host.tsx; that badge also says when the
// owner is offline). This Mac's own agents take the name other Macs see for it: L2's SyncSwitch.label,
// which peer.list reports whether sync is on or off (the peer label, else the host name). The app's one
// SyncStore reads it; until it has, or where it cannot (a phone's connection), the name is "This Mac".
import { useSyncExternalStore } from "react";
import { hostTagOf, type HostTag } from "./peer-host.js";
import { remoteHost } from "@kairos/domain/host";

/** The fallback name, read at call time: a phone learns its host's OS from `hello`. */
const thisHostLabel = (): string => `This ${remoteHost()}`;

let selfLabel: string | null = null;
const listeners = new Set<() => void>();

/** Sets this Mac's name (from the SyncStore's peer.list); null keeps "This Mac". */
export function setThisDeviceLabel(label: string | null | undefined): void {
  const next = typeof label === "string" && label.trim() !== "" ? label.trim() : null;
  if (next === selfLabel) return;
  selfLabel = next;
  for (const listener of listeners) listener();
}

export function thisDeviceLabel(): string {
  return selfLabel ?? thisHostLabel();
}

const subscribe = (listener: () => void) => { listeners.add(listener); return () => { listeners.delete(listener); }; };

/** This Mac's name, re-rendering when the SyncStore learns it. */
export function useThisDeviceLabel(): string {
  return useSyncExternalStore(subscribe, thisDeviceLabel, thisDeviceLabel);
}

export type AgentDevice = { label: string; host: HostTag | null };

/** The computer an agent runs on: its owner Mac for another Mac's agent, else this Mac. */
export function agentDevice(agent: unknown, self: string): AgentDevice {
  const host = hostTagOf(agent);
  return { label: host?.label ?? self, host };
}

/** The status tooltip's first line: "Runs on MacBook". */
export const runsOnText = (device: AgentDevice): string => `Runs on ${device.label}`;
