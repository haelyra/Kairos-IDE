// KAI-161: Mac <-> phone Appearance sync.
// Syncs Settings › Appearance (the theme, the background and its glass opacity, the highlight color,
// the queue's task notices and capacity panel, and the terminal's theme, colors, font, size, line
// height, and cursor) through kairosd's settings.json
// (settings.get, settings.update, and live settings.changed events).
//
// On a phone (iPhone, or ?layout=mobile), appearance follows the Mac unless "Separate appearance
// on this phone" is on. While it is on, edits stay on the phone and the Mac's changes are ignored;
// turning it off saves the phone's own appearance for later and syncs with the Mac again at once.
// kairosd's schema also has keys for options the app no longer offers (accent, opaque, task layout);
// the app neither reads nor writes them. Style (Standard or Liquid Glass) stays on each device.
import { useSyncExternalStore } from "react";
import { loadCoreSettings, saveCoreSettings, type CoreSettings } from "../api/core-agents.js";
import type { KairosBridge } from "../bridge.js";
import { browserStorage, type KeyValueStore } from "../storage.js";
import { DEFAULT_VIEW_PREFS, viewPrefs, type ViewPrefsStore } from "../shell/view-prefs.js";
import {
  DEFAULT_APPEARANCE as DEFAULT_TERMINAL_APPEARANCE,
  normalizeAppearance as normalizeTerminalAppearance,
  onAppearanceChange,
  readAppearance as readTerminalAppearance,
  writeAppearance as writeTerminalAppearance,
  type TerminalAppearance,
} from "../terminal-appearance.js";
import {
  DEFAULT_APPEARANCE_PREFS,
  appearancePrefs,
  parseTheme,
  THEME_KEY as DESKTOP_THEME_KEY,
  type AppearanceStore,
  type ThemeChoice,
} from "./appearance-prefs.js";
import {
  DEFAULT_BACKGROUND, backgroundPrefs, glassOpacityOf, normalizeBackground, sameBackground, type BackgroundChoice, type BackgroundStore,
} from "./background-theme.js";
import { DEFAULT_HIGHLIGHT, highlightPrefs, normalizeHighlight, sameHighlight, type HighlightChoice, type HighlightStore } from "./highlight-color.js";

export const SEPARATE_THEME_KEY = "kairos.mobile.separateTheme";
export const SEPARATE_THEME_SNAPSHOT_KEY = "kairos.mobile.separateTheme.snapshot";
export const APPEARANCE_SYNCED_ONCE_KEY = "kairos.appearance.syncedOnce";
const LEGACY_MOBILE_THEME_KEY = "kairos.theme";

export interface AppearanceSnapshot {
  theme: ThemeChoice;
  background: BackgroundChoice;
  highlight: HighlightChoice;
  terminal: TerminalAppearance;
  taskNotices: boolean;
  capacityPanel: boolean;
}

export const DEFAULT_APPEARANCE_SNAPSHOT: AppearanceSnapshot = {
  theme: DEFAULT_APPEARANCE_PREFS.theme,
  background: DEFAULT_BACKGROUND,
  highlight: DEFAULT_HIGHLIGHT,
  terminal: DEFAULT_TERMINAL_APPEARANCE,
  taskNotices: DEFAULT_VIEW_PREFS.taskNotices,
  capacityPanel: DEFAULT_VIEW_PREFS.capacityPanel,
};

export interface TerminalAppearancePort {
  read(): TerminalAppearance;
  write(next: TerminalAppearance): TerminalAppearance;
  subscribe(listener: (next: TerminalAppearance) => void): { dispose(): void };
}

export interface AppearanceStores {
  appearance: Pick<AppearanceStore, "current" | "subscribe" | "update">;
  background: Pick<BackgroundStore, "current" | "subscribe" | "update">;
  highlight: Pick<HighlightStore, "current" | "subscribe" | "update">;
  view: Pick<ViewPrefsStore, "current" | "subscribe" | "update">;
  terminal: TerminalAppearancePort;
}

const defaultTerminalPort: TerminalAppearancePort = {
  read: readTerminalAppearance,
  write: (next) => writeTerminalAppearance(next),
  subscribe: onAppearanceChange,
};

export function defaultAppearanceStores(): AppearanceStores {
  return { appearance: appearancePrefs, background: backgroundPrefs, highlight: highlightPrefs, view: viewPrefs, terminal: defaultTerminalPort };
}

/** One-time migration from the phone's pre-KAI-161 `kairos.theme` key to the shared `kairos.appearance` key. */
export function migrateLegacyMobileTheme(storage: KeyValueStore | null = browserStorage()): void {
  if (storage === null) return;
  try {
    if (storage.getItem(DESKTOP_THEME_KEY) !== null) return;
    const legacy = storage.getItem(LEGACY_MOBILE_THEME_KEY);
    if (legacy === "dark" || legacy === "light") storage.setItem(DESKTOP_THEME_KEY, legacy);
  } catch { /* Best effort; defaults apply. */ }
}

export function sameTerminalAppearance(a: TerminalAppearance, b: TerminalAppearance): boolean {
  return a.theme === b.theme
    && a.fontFamily === b.fontFamily
    && a.fontSize === b.fontSize
    && a.lineHeight === b.lineHeight
    && a.cursorStyle === b.cursorStyle
    && a.cursorBlink === b.cursorBlink
    && a.clickMovesCursor === b.clickMovesCursor
    && a.colors.background === b.colors.background
    && a.colors.foreground === b.colors.foreground
    && a.colors.cursor === b.colors.cursor
    && a.colors.selection === b.colors.selection;
}

export function sameAppearanceSnapshot(a: AppearanceSnapshot, b: AppearanceSnapshot): boolean {
  return SNAPSHOT_KEYS.every((key) => SAME[key](a, b));
}

export function readAppearanceSnapshot(stores: AppearanceStores = defaultAppearanceStores()): AppearanceSnapshot {
  const v = stores.view.current;
  return {
    theme: stores.appearance.current.theme,
    background: stores.background.current,
    highlight: stores.highlight.current,
    terminal: stores.terminal.read(),
    taskNotices: v.taskNotices,
    capacityPanel: v.capacityPanel,
  };
}

export function applyAppearanceSnapshot(snapshot: AppearanceSnapshot, stores: AppearanceStores = defaultAppearanceStores()): void {
  stores.appearance.update({ theme: snapshot.theme });
  const b = snapshot.background;
  stores.background.update({ preset: b.preset, custom: { dark: b.custom.dark, light: b.custom.light }, glassOpacity: glassOpacityOf(b) });
  // A preset keeps the custom color for later, so a reset to a preset passes the custom color too.
  const h = snapshot.highlight;
  stores.highlight.update({ preset: h.preset, ...(h.custom !== null ? { custom: h.custom } : {}) });
  stores.terminal.write(snapshot.terminal);
  stores.view.update({ taskNotices: snapshot.taskNotices, capacityPanel: snapshot.capacityPanel });
}

/** The snapshot in kairosd's settings; a missing key reads as its default. */
function snapshotFrom(raw: { theme: unknown; background: unknown; highlight: unknown; terminal: unknown; taskNotices: unknown; capacityPanel: unknown }): AppearanceSnapshot {
  return {
    theme: parseTheme(typeof raw.theme === "string" ? raw.theme : undefined),
    background: raw.background == null ? DEFAULT_BACKGROUND : normalizeBackground(raw.background),
    highlight: raw.highlight == null ? DEFAULT_HIGHLIGHT : normalizeHighlight(raw.highlight),
    terminal: raw.terminal == null ? DEFAULT_TERMINAL_APPEARANCE : normalizeTerminalAppearance(raw.terminal),
    taskNotices: raw.taskNotices !== false,
    capacityPanel: raw.capacityPanel === true,
  };
}

export function snapshotFromSettings(settings: Partial<CoreSettings> | null | undefined): AppearanceSnapshot {
  if (settings == null) return DEFAULT_APPEARANCE_SNAPSHOT;
  return snapshotFrom({
    theme: settings["appearance.theme"],
    background: settings["appearance.background"],
    highlight: settings["appearance.highlight"],
    terminal: settings["appearance.terminal"],
    taskNotices: settings["appearance.task_notices"],
    capacityPanel: settings["appearance.capacity_panel"],
  });
}

const isDefaultBackground = (c: BackgroundChoice) => sameBackground(c, DEFAULT_BACKGROUND);
const isDefaultHighlight = (c: HighlightChoice) => sameHighlight(c, DEFAULT_HIGHLIGHT);
const isDefaultTerminal = (t: TerminalAppearance) => sameTerminalAppearance(t, DEFAULT_TERMINAL_APPEARANCE);

/** True when kairosd reported at least one appearance.* key (false for older kairosd builds). */
export function supportsSyncedAppearance(settings: Partial<CoreSettings> | null | undefined): boolean {
  if (settings == null) return false;
  return Object.keys(settings).some((key) => key.startsWith("appearance."));
}

/** Converts a snapshot into a settings.update patch; when `previous` is given, only changed keys are emitted. */
export function snapshotToSettingsPatch(next: AppearanceSnapshot, previous?: AppearanceSnapshot | null): Partial<CoreSettings> {
  const patch: Partial<CoreSettings> = {};
  if (previous == null || next.theme !== previous.theme) patch["appearance.theme"] = next.theme;
  if (previous == null || !sameBackground(next.background, previous.background)) {
    patch["appearance.background"] = isDefaultBackground(next.background) ? null : next.background;
  }
  if (previous == null || !sameHighlight(next.highlight, previous.highlight)) {
    patch["appearance.highlight"] = isDefaultHighlight(next.highlight) ? null : next.highlight;
  }
  if (previous == null || !sameTerminalAppearance(next.terminal, previous.terminal)) {
    patch["appearance.terminal"] = isDefaultTerminal(next.terminal) ? null : next.terminal;
  }
  if (previous == null || next.taskNotices !== previous.taskNotices) patch["appearance.task_notices"] = next.taskNotices;
  if (previous == null || next.capacityPanel !== previous.capacityPanel) patch["appearance.capacity_panel"] = next.capacityPanel;
  return patch;
}

type SnapshotKey = keyof AppearanceSnapshot;
const SAME: { [K in SnapshotKey]: (a: AppearanceSnapshot, b: AppearanceSnapshot) => boolean } = {
  theme: (a, b) => a.theme === b.theme,
  background: (a, b) => sameBackground(a.background, b.background),
  highlight: (a, b) => sameHighlight(a.highlight, b.highlight),
  terminal: (a, b) => sameTerminalAppearance(a.terminal, b.terminal),
  taskNotices: (a, b) => a.taskNotices === b.taskNotices,
  capacityPanel: (a, b) => a.capacityPanel === b.capacityPanel,
};
const SNAPSHOT_KEYS = Object.keys(SAME) as SnapshotKey[];

/** `onto`, with every setting that differs between `mine` and `base` taken from `mine`. */
function rebaseSnapshot(mine: AppearanceSnapshot, base: AppearanceSnapshot, onto: AppearanceSnapshot): AppearanceSnapshot {
  const kept = SNAPSHOT_KEYS.filter((key) => !SAME[key](mine, base)).map((key) => [key, mine[key]]);
  return { ...onto, ...Object.fromEntries(kept) as Partial<AppearanceSnapshot> };
}

export function parseSnapshotJson(raw: string | null | undefined): AppearanceSnapshot | null {
  if (typeof raw !== "string" || raw === "") return null;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) return null;
    return snapshotFrom({ theme: parsed["theme"], background: parsed["background"], highlight: parsed["highlight"], terminal: parsed["terminal"], taskNotices: parsed["taskNotices"], capacityPanel: parsed["capacityPanel"] });
  } catch {
    return null;
  }
}

/** Per-device mobile flag: when true, this phone's appearance is independent of the Mac's. */
export class SeparateThemeStore {
  #current: boolean;
  readonly #listeners = new Set<() => void>();
  readonly #storage: KeyValueStore | null;
  constructor(storage: KeyValueStore | null) {
    this.#storage = storage;
    let raw: string | null = null;
    try { raw = storage?.getItem(SEPARATE_THEME_KEY) ?? null; } catch { raw = null; }
    this.#current = raw === "on";
  }
  get current(): boolean { return this.#current; }
  subscribe(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => { this.#listeners.delete(listener); };
  }
  set(separate: boolean): void {
    if (separate === this.#current) return;
    this.#current = separate;
    try {
      if (separate) this.#storage?.setItem(SEPARATE_THEME_KEY, "on");
      else this.#storage?.removeItem(SEPARATE_THEME_KEY);
    } catch { /* Applied for this run only. */ }
    for (const listener of this.#listeners) listener();
  }
  refresh(): void {
    let raw: string | null = null;
    try { raw = this.#storage?.getItem(SEPARATE_THEME_KEY) ?? null; } catch { raw = null; }
    const next = raw === "on";
    if (next === this.#current) return;
    this.#current = next;
    for (const listener of this.#listeners) listener();
  }
}

export const separateThemePrefs = new SeparateThemeStore(browserStorage());

const subscribeSeparate = (listener: () => void) => separateThemePrefs.subscribe(listener);
const currentSeparate = () => separateThemePrefs.current;

export function useSeparateTheme(): boolean {
  return useSyncExternalStore(subscribeSeparate, currentSeparate, currentSeparate);
}

export interface AppearanceSyncOptions {
  bridge: KairosBridge;
  role: "desktop" | "mobile";
  stores?: AppearanceStores;
  storage?: KeyValueStore | null;
  separateStore?: SeparateThemeStore;
  /** Whether this client may write settings.update to kairosd (desktop: true; mobile: operate access). */
  canWrite?: () => boolean;
  /** Debounce for local -> kairosd writes so sliders/pickers coalesce (default 120 ms). */
  debounceMs?: number;
}

/**
 * Keeps local Appearance stores in step with kairosd's `appearance.*` settings in real time.
 * Loop-free: remote updates apply under `#applyingRemote`, so store observers never echo them back.
 */
export class AppearanceSyncController {
  readonly #bridge: KairosBridge;
  readonly #role: "desktop" | "mobile";
  readonly #stores: AppearanceStores;
  readonly #storage: KeyValueStore | null;
  readonly #separate: SeparateThemeStore;
  readonly #canWrite: () => boolean;
  readonly #debounceMs: number;
  #applyingRemote = false;
  #disposed = false;
  #supported = true;
  /** What kairosd holds, counting a push on its way as arrived. */
  #lastServer: AppearanceSnapshot | null = null;
  #pushTimer: ReturnType<typeof setTimeout> | null = null;
  /** The push on its way to kairosd: what it sends, over what kairosd held before. One at a time. */
  #inFlight: { sent: AppearanceSnapshot; base: AppearanceSnapshot | null } | null = null;
  #unsubs: (() => void)[] = [];

  constructor(options: AppearanceSyncOptions) {
    this.#bridge = options.bridge;
    this.#role = options.role;
    this.#stores = options.stores ?? defaultAppearanceStores();
    this.#storage = options.storage !== undefined ? options.storage : browserStorage();
    this.#separate = options.separateStore ?? separateThemePrefs;
    this.#canWrite = options.canWrite ?? (() => true);
    this.#debounceMs = options.debounceMs ?? 120;
  }

  get separate(): boolean {
    return this.#role === "mobile" && this.#separate.current;
  }

  /** Starts listening to local stores, separate-theme toggles, and kairosd settings.changed events, then performs initial sync. */
  start(): Promise<void> {
    if (this.#disposed) return Promise.resolve();
    const onLocal = () => this.#onLocalChange();
    this.#unsubs.push(this.#stores.appearance.subscribe(onLocal));
    this.#unsubs.push(this.#stores.background.subscribe(onLocal));
    this.#unsubs.push(this.#stores.highlight.subscribe(onLocal));
    this.#unsubs.push(this.#stores.view.subscribe(onLocal));
    const termSub = this.#stores.terminal.subscribe(onLocal);
    this.#unsubs.push(() => termSub.dispose());
    if (this.#role === "mobile") {
      let prevSeparate = this.#separate.current;
      this.#unsubs.push(this.#separate.subscribe(() => {
        const next = this.#separate.current;
        if (next === prevSeparate) return;
        prevSeparate = next;
        this.#onSeparateToggled(next);
      }));
    }
    this.#unsubs.push(this.#bridge.ksp.onEvent((msg) => {
      if (this.#disposed || msg.kind !== "event") return;
      if (msg.event.type !== "settings.changed") return;
      const body = msg.event.body as { settings?: Partial<CoreSettings> };
      if (body.settings === undefined) return;
      this.#onServerSettings(body.settings, false);
    }));
    return this.pull(true);
  }

  /** Pulls settings.get from kairosd and applies (or seeds on desktop's first-ever sync). */
  async pull(initial = false): Promise<void> {
    if (this.#disposed) return;
    try {
      const view = await loadCoreSettings(this.#bridge);
      if (this.#disposed) return;
      this.#onServerSettings(view.settings, initial);
    } catch {
      // Offline or older kairosd: keep local appearance until reconnected.
    }
  }

  /** Flushes any pending local write immediately (mostly for tests). */
  async flush(): Promise<void> {
    if (this.#pushTimer !== null) {
      clearTimeout(this.#pushTimer);
      this.#pushTimer = null;
    }
    await this.#pushNow();
  }

  dispose(): void {
    this.#disposed = true;
    if (this.#pushTimer !== null) {
      clearTimeout(this.#pushTimer);
      this.#pushTimer = null;
    }
    for (const off of this.#unsubs.splice(0)) off();
  }

  #readSyncedOnce(): boolean {
    try { return this.#storage?.getItem(APPEARANCE_SYNCED_ONCE_KEY) === "1"; } catch { return false; }
  }

  #markSyncedOnce(): void {
    try { this.#storage?.setItem(APPEARANCE_SYNCED_ONCE_KEY, "1"); } catch { /* Best effort. */ }
  }

  #saveSeparateSnapshot(snapshot: AppearanceSnapshot): void {
    try { this.#storage?.setItem(SEPARATE_THEME_SNAPSHOT_KEY, JSON.stringify(snapshot)); } catch { /* Best effort. */ }
  }

  #loadSeparateSnapshot(): AppearanceSnapshot | null {
    try { return parseSnapshotJson(this.#storage?.getItem(SEPARATE_THEME_SNAPSHOT_KEY)); } catch { return null; }
  }

  #applyQuietly(snapshot: AppearanceSnapshot): void {
    this.#applyingRemote = true;
    try {
      applyAppearanceSnapshot(snapshot, this.#stores);
    } finally {
      this.#applyingRemote = false;
    }
  }

  #onServerSettings(settings: Partial<CoreSettings>, initial: boolean): void {
    if (!supportsSyncedAppearance(settings)) {
      this.#supported = false;
      return;
    }
    this.#supported = true;
    // An event sent before the push on its way arrived still has the old values of what that push changes.
    const flying = this.#inFlight;
    const reported = snapshotFromSettings(settings);
    const remote = flying === null ? reported : rebaseSnapshot(flying.sent, flying.base ?? reported, reported);
    const before = this.#lastServer;
    this.#lastServer = remote;

    // On desktop's very first boot after upgrading to KAI-161, if kairosd has all defaults
    // while desktop localStorage already holds custom theme choices, seed kairosd from desktop
    // instead of wiping the user's existing Mac theme.
    if (initial && this.#role === "desktop" && !this.#readSyncedOnce()) {
      const local = readAppearanceSnapshot(this.#stores);
      const remoteIsDefault = sameAppearanceSnapshot(remote, DEFAULT_APPEARANCE_SNAPSHOT);
      const localIsCustom = !sameAppearanceSnapshot(local, DEFAULT_APPEARANCE_SNAPSHOT);
      this.#markSyncedOnce();
      if (remoteIsDefault && localIsCustom && this.#canWrite()) {
        this.#schedulePush(0);
        return;
      }
    }
    if (initial && this.#role === "desktop") this.#markSyncedOnce();

    if (this.separate) return; // A phone with Separate appearance on ignores Mac appearance updates.
    const current = readAppearanceSnapshot(this.#stores);
    // A local change that waits to be pushed is newer than anything kairosd sends now (such as the
    // echo of an earlier push), so it stays; every other setting follows kairosd.
    const waiting = this.#pushTimer !== null || flying !== null;
    const next = waiting && before !== null ? rebaseSnapshot(current, before, remote) : remote;
    if (!sameAppearanceSnapshot(current, next)) this.#applyQuietly(next);
  }

  #onSeparateToggled(separate: boolean): void {
    if (separate) {
      // Turning ON: restore any previously saved phone-only theme, else start from current look.
      const saved = this.#loadSeparateSnapshot();
      if (saved !== null) this.#applyQuietly(saved);
      else this.#saveSeparateSnapshot(readAppearanceSnapshot(this.#stores));
      if (this.#pushTimer !== null) { clearTimeout(this.#pushTimer); this.#pushTimer = null; }
      return;
    }
    // Turning OFF: remember the phone's own appearance for later, then re-sync from Mac.
    this.#saveSeparateSnapshot(readAppearanceSnapshot(this.#stores));
    if (this.#lastServer !== null) this.#applyQuietly(this.#lastServer);
    void this.pull(false);
  }

  #onLocalChange(): void {
    if (this.#disposed || this.#applyingRemote) return;
    const local = readAppearanceSnapshot(this.#stores);
    if (this.separate) {
      this.#saveSeparateSnapshot(local);
      return;
    }
    if (!this.#supported || !this.#canWrite()) return;
    const patch = snapshotToSettingsPatch(local, this.#lastServer);
    if (Object.keys(patch).length === 0) return;
    this.#schedulePush(this.#debounceMs);
  }

  #schedulePush(delayMs: number): void {
    if (this.#pushTimer !== null) clearTimeout(this.#pushTimer);
    if (delayMs <= 0) {
      this.#pushTimer = null;
      void this.#pushNow();
      return;
    }
    this.#pushTimer = setTimeout(() => {
      this.#pushTimer = null;
      void this.#pushNow();
    }, delayMs);
  }

  async #pushNow(): Promise<void> {
    if (this.#disposed || this.separate || !this.#supported || !this.#canWrite()) return;
    if (this.#inFlight !== null) return; // It pushes what changed since, once it lands.
    const local = readAppearanceSnapshot(this.#stores);
    const patch = snapshotToSettingsPatch(local, this.#lastServer);
    if (Object.keys(patch).length === 0) return;
    this.#inFlight = { sent: local, base: this.#lastServer };
    this.#lastServer = local;
    try {
      await saveCoreSettings(this.#bridge, patch);
    } catch {
      // Older daemon or read-only phone: leave local applied; next pull will reconcile.
    } finally {
      this.#inFlight = null;
    }
    // A change made while it was on its way.
    if (this.#pushTimer === null) await this.#pushNow();
  }
}
