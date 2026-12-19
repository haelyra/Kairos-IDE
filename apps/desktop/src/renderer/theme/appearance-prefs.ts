// KAI-127 lane 2: Settings › Appearance. One per-device choice, applied as an attribute on <html>
// that theme/tokens.css reads:
//   data-theme   light | dark, absent for System (the OS appearance; the default)
// The theme shares the walkthrough's key (walkthrough/steps.ts APPEARANCE_KEY), so both pickers
// read and write one value. Open terminals restyle through watchAppTheme, which observes data-theme.
// Malformed or missing values read as the default, and storage errors never throw.
import { browserStorage, readStored, writeStored, type KeyValueStore } from "../storage.js";

export type ThemeChoice = "system" | "light" | "dark";
export type AppearancePrefs = { theme: ThemeChoice };

export const THEME_CHOICES: readonly ThemeChoice[] = ["light", "dark", "system"];

/** The walkthrough's key: the same value, so the two pickers stay in step. */
export const THEME_KEY = "kairos.appearance";

/** System follows the OS. */
export const DEFAULT_APPEARANCE_PREFS: AppearancePrefs = { theme: "system" };

export const parseTheme = (raw: string | null | undefined): ThemeChoice => (raw === "light" || raw === "dark" ? raw : "system");

type Root = { setAttribute(name: string, value: string): void; removeAttribute(name: string): void };

export function readAppearancePrefs(storage: Pick<Storage, "getItem"> | null): AppearancePrefs {
  return { theme: parseTheme(readStored(THEME_KEY, storage)) };
}

/** The <html> attributes for a choice; null removes the attribute. */
export function appearanceAttributes(prefs: AppearancePrefs): Record<"data-theme", string | null> {
  return { "data-theme": prefs.theme === "system" ? null : prefs.theme };
}

export function applyAppearancePrefs(prefs: AppearancePrefs, root: Root | null): void {
  if (root === null) return;
  try {
    for (const [name, value] of Object.entries(appearanceAttributes(prefs))) {
      if (value === null) root.removeAttribute(name);
      else root.setAttribute(name, value);
    }
  } catch { /* No document: nothing to style. */ }
}

/** One observable store per window, for useSyncExternalStore. */
export class AppearanceStore {
  #current: AppearancePrefs;
  readonly #listeners = new Set<() => void>();
  readonly #storage: KeyValueStore | null;
  readonly #root: Root | null;
  constructor(storage: KeyValueStore | null, root: Root | null) {
    this.#storage = storage;
    this.#root = root;
    this.#current = readAppearancePrefs(storage);
  }
  get current(): AppearancePrefs { return this.#current; }
  subscribe(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => { this.#listeners.delete(listener); };
  }
  /** Puts the current choice on <html>. */
  apply(): void { applyAppearancePrefs(this.#current, this.#root); }
  update(patch: Partial<AppearancePrefs>): void {
    const next: AppearancePrefs = { theme: parseTheme(patch.theme ?? this.#current.theme) };
    if (next.theme === this.#current.theme) return;
    this.#current = next;
    // The walkthrough reads only light or dark, so "system" is stored as it is.
    writeStored(THEME_KEY, next.theme, this.#storage);
    this.apply();
    this.#notify();
  }
  /** Re-reads storage: another window, or the walkthrough, changed it. Applies and notifies on a change. */
  refresh(): void {
    const next = readAppearancePrefs(this.#storage);
    if (next.theme === this.#current.theme) return;
    this.#current = next;
    this.apply();
    this.#notify();
  }
  #notify(): void { for (const listener of this.#listeners) listener(); }
}

function documentRoot(): Root | null {
  try { return typeof document === "undefined" ? null : document.documentElement; } catch { return null; }
}

/** The window's one store. */
export const appearancePrefs = new AppearanceStore(browserStorage(), documentRoot());
