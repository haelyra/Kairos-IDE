// Phone preferences (Settings > Terminal, the connection check's address). Kept in this
// webview's localStorage: they are per-device conveniences, never state the Mac needs.
// The theme is theme/appearance-prefs.ts's, shared with the desktop.
import { browserStorage, readStored, writeStored, type KeyValueStore } from "../storage.js";
import { DEVICE_TEXT_SIZE_MAX, DEVICE_TEXT_SIZE_MIN } from "@kairos/domain/device-settings";
import { remoteHost } from "@kairos/domain/host";

export const CHECK_GATEWAY_KEY = "kairos.checkGateway";

/** The phone's own settings by the names both the phone and the Mac's page for that phone use. */
export const PHONE_SETTING_LABELS = {
  terminal: "Terminal on this phone",
  gpu: "Use GPU (WebGL) rendering",
  appearance: "Appearance on this phone",
  separate: "Separate appearance",
} as const;
export const LINE_BREAK_LABELS: Record<LineBreaks, string> = { wrap: "Wrap for this phone", get mac() { return `Match the ${remoteHost()}`; } };

/** The last address an unpaired check used, so the next check needs no retyping. Not a secret. */
export function readCheckGateway(store: KeyValueStore | null = browserStorage()): string {
  return readStored(CHECK_GATEWAY_KEY, store) ?? "";
}

export function saveCheckGateway(origin: string, store: KeyValueStore | null = browserStorage()): void {
  writeStored(CHECK_GATEWAY_KEY, origin, store);
}

// Terminal line breaks and text size (KAI-094 lane D round 4, Settings >
// Terminal). Per phone like the theme: the Mac never sees them, and the
// phone never resizes the Mac's terminal for them (terminal-reflow.ts).
// KAI-306: the Mac can show and change them too (mobile/device-settings.ts).
export type LineBreaks = "wrap" | "mac";
export type TerminalPrefs = { lineBreaks: LineBreaks; textSize: number };

export const LINE_BREAKS_KEY = "kairos.terminal.lineBreaks";
export const TEXT_SIZE_KEY = "kairos.terminal.textSize";
export const TEXT_SIZE_MIN = DEVICE_TEXT_SIZE_MIN;
export const TEXT_SIZE_MAX = DEVICE_TEXT_SIZE_MAX;
export const TEXT_SIZE_DEFAULT = 13;
export const DEFAULT_TERMINAL_PREFS: TerminalPrefs = { lineBreaks: "wrap", textSize: TEXT_SIZE_DEFAULT };

export function clampTextSize(value: number): number {
  return Number.isFinite(value) ? Math.min(TEXT_SIZE_MAX, Math.max(TEXT_SIZE_MIN, Math.round(value))) : TEXT_SIZE_DEFAULT;
}

export function readTerminalPrefs(store: KeyValueStore | null = browserStorage()): TerminalPrefs {
  const size = readStored(TEXT_SIZE_KEY, store);
  return {
    lineBreaks: readStored(LINE_BREAKS_KEY, store) === "mac" ? "mac" : "wrap",
    textSize: size === null ? TEXT_SIZE_DEFAULT : clampTextSize(Number(size)),
  };
}

// The open agent screen follows a change made in Settings at once.
const terminalListeners = new Set<() => void>();
let terminalSnapshot: TerminalPrefs | null = null;

export function saveTerminalPrefs(prefs: TerminalPrefs, store: KeyValueStore | null = browserStorage()): void {
  const next = { lineBreaks: prefs.lineBreaks, textSize: clampTextSize(prefs.textSize) };
  writeStored(LINE_BREAKS_KEY, next.lineBreaks, store);
  writeStored(TEXT_SIZE_KEY, String(next.textSize), store);
  terminalSnapshot = next;
  for (const listener of terminalListeners) listener();
}

/** useSyncExternalStore's pair: a stable snapshot, and change notices. */
export function terminalPrefsSnapshot(): TerminalPrefs {
  terminalSnapshot ??= readTerminalPrefs();
  return terminalSnapshot;
}

export function onTerminalPrefs(listener: () => void): () => void {
  terminalListeners.add(listener);
  return () => { terminalListeners.delete(listener); };
}
