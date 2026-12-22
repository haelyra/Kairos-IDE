// KAI-223/KAI-325: Settings › Appearance › Style, the surface treatment over the chosen Background:
// Standard (solid) or Liquid Glass (background-theme.ts, glass.css, glass-window.ts). A style that
// does not draw anything yet is not listed; a stored id Kairos does not have reads as Standard.
import { browserStorage, type KeyValueStore } from "../storage.js";
import { documentRoot, type Root } from "./document-css.js";

export type SurfaceStyleId = "standard" | "glass";
export type SurfaceStylePreset = { id: SurfaceStyleId; label: string; detail: string };

export const STYLE_KEY = "kairos.appearance.style";
export const STYLE_ATTRIBUTE = "data-style";
export const DEFAULT_SURFACE_STYLE: SurfaceStyleId = "standard";

/** Surface styles shown in Settings › Appearance › Style. Add new styles here. */
export const SURFACE_STYLES: readonly SurfaceStylePreset[] = [
  { id: "standard", label: "Standard", detail: "Solid surface in your chosen background color" },
  { id: "glass", label: "Liquid Glass", detail: "See-through tinted glass over the apps behind" },
];

export const surfaceStyleById = (id: string): SurfaceStylePreset | undefined =>
  SURFACE_STYLES.find((style) => style.id === id);

export function parseSurfaceStyle(raw: string | null | undefined): SurfaceStyleId {
  if (raw === null || raw === undefined || raw === "") return DEFAULT_SURFACE_STYLE;
  return surfaceStyleById(raw)?.id ?? DEFAULT_SURFACE_STYLE;
}

export function readSurfaceStyle(storage: Pick<KeyValueStore, "getItem"> | null): SurfaceStyleId {
  try { return parseSurfaceStyle(storage?.getItem(STYLE_KEY)); } catch { return DEFAULT_SURFACE_STYLE; }
}

/** One observable store per window, like AppearanceStore (appearance-prefs.ts). data-style on <html> is what glass.css keys on. */
export class SurfaceStyleStore {
  #current: SurfaceStyleId;
  readonly #listeners = new Set<() => void>();
  readonly #storage: KeyValueStore | null;
  readonly #root: Root | null;
  constructor(storage: KeyValueStore | null, root: Root | null) {
    this.#storage = storage;
    this.#root = root;
    this.#current = readSurfaceStyle(storage);
  }
  get current(): SurfaceStyleId { return this.#current; }
  subscribe(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => { this.#listeners.delete(listener); };
  }
  apply(): void {
    try {
      if (this.#current === DEFAULT_SURFACE_STYLE) this.#root?.removeAttribute(STYLE_ATTRIBUTE);
      else this.#root?.setAttribute(STYLE_ATTRIBUTE, this.#current);
    } catch { /* No document. */ }
  }
  update(next: SurfaceStyleId): void {
    if (next === this.#current) return;
    this.#current = next;
    try {
      if (next === DEFAULT_SURFACE_STYLE) this.#storage?.removeItem(STYLE_KEY);
      else this.#storage?.setItem(STYLE_KEY, next);
    } catch { /* Applied for this run only. */ }
    this.apply();
    for (const listener of this.#listeners) listener();
  }
  refresh(): void {
    const next = readSurfaceStyle(this.#storage);
    if (next === this.#current) return;
    this.#current = next;
    this.apply();
    for (const listener of this.#listeners) listener();
  }
}

/** The window's one surface-style store. */
export const surfaceStylePrefs = new SurfaceStyleStore(browserStorage(), documentRoot());
