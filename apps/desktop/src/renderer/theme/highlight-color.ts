// KAI-131 (the maintainer 2026-12-04): Settings › Appearance › Highlight color, the app's accent:
// primary buttons, selection, switches, links, and focus rings, everything that reads --color-accent
// and its family. The status colors (Working's blue and the rest) are not part of it.
//
// Indigo is tokens.css's own accent and emits nothing. Any other choice is one base color per
// appearance; the link and label color (--color-accent-text) is the base, moved in OKLCH lightness
// only as far as it must to reach APCA Lc 60 on the window, the panel, cards, and menus of the chosen
// background (background-theme.ts), the target scripts/check-design-system.mjs sets for tokens.css.
// So the sheet is rewritten whenever the background changes. The rings (--focus-ring and the rest)
// read --color-focus, which this sheet writes. Per device, like the rest of Appearance.
//
// A background's lightness, not the appearance, decides which way the colors move: a light custom
// background in dark mode gets the light presets and darker links, as its color-scheme does.
import { browserStorage, type KeyValueStore } from "../storage.js";
import { READABLE_LC, apca, contrast, hexToOklch, isHex, oklchToHex, rgba } from "./color.js";
import { backgroundFor, backgroundPrefs, isDarkBackground, tokensFor, type BackgroundChoice } from "./background-theme.js";
import { appearanceRules, colorDeclarations, documentSink, MODES, type Mode, type StyleSink } from "./document-css.js";

export type HighlightPresetId =
  "indigo" | "blue" | "purple" | "pink" | "red" | "orange" | "yellow" | "green" | "teal" | "graphite";
export type HighlightChoice = { preset: HighlightPresetId | "custom"; custom: string | null };

export const DEFAULT_HIGHLIGHT: HighlightChoice = { preset: "indigo", custom: null };
export const HIGHLIGHT_KEY = "kairos.appearance.highlight";

export type HighlightPreset = { id: HighlightPresetId; label: string; dark: string; light: string };

/** tokens.css's indigo first, then Apple's system colors, dark and light. */
export const HIGHLIGHT_PRESETS: readonly HighlightPreset[] = [
  { id: "indigo", label: "Indigo", dark: "#6872e0", light: "#5b64d6" },
  { id: "blue", label: "Blue", dark: "#0a84ff", light: "#007aff" },
  { id: "purple", label: "Purple", dark: "#bf5af2", light: "#af52de" },
  { id: "pink", label: "Pink", dark: "#ff375f", light: "#ff2d55" },
  { id: "red", label: "Red", dark: "#ff453a", light: "#ff3b30" },
  { id: "orange", label: "Orange", dark: "#ff9f0a", light: "#ff9500" },
  { id: "yellow", label: "Yellow", dark: "#ffd60a", light: "#ffcc00" },
  { id: "green", label: "Green", dark: "#30d158", light: "#28cd41" },
  { id: "teal", label: "Teal", dark: "#40c8e0", light: "#30b0c7" },
  { id: "graphite", label: "Graphite", dark: "#8e8e93", light: "#8e8e93" },
];

/** The accent tokens a highlight sets, by name without the --color- prefix. */
export type HighlightTokens = {
  accent: string; "accent-hover": string; "accent-text": string; "accent-soft": string; "on-accent": string; selection: string;
  /** Focus and selection rings: the fill where it shows at 3:1 on every ground, else the link color. */
  focus: string;
};

/** tokens.css's own accent tokens, per appearance (test/settings-highlight compares them). */
export const INDIGO_TOKENS: Readonly<Record<Mode, HighlightTokens>> = {
  dark: {
    accent: "#6872e0", "accent-hover": "#7680e8", "accent-text": "#b4b9f8", "accent-soft": "rgba(104, 114, 224, 0.2)",
    "on-accent": "#ffffff", selection: "rgba(104, 114, 224, 0.24)", focus: "#6872e0",
  },
  light: {
    accent: "#5b64d6", "accent-hover": "#4d56c7", "accent-text": "#4b54c4", "accent-soft": "rgba(91, 100, 214, 0.1)",
    "on-accent": "#ffffff", selection: "rgba(91, 100, 214, 0.14)", focus: "#5b64d6",
  },
};

/** WCAG ratio a ring reaches against every ground (1.4.11, non-text contrast). */
export const RING_CONTRAST = 3;
/** APCA Lc the link color reaches on every ground (check-design-system's target for --color-accent-text). */
export const TEXT_LC = READABLE_LC;
/** The label on a filled button when white reads worse: near-black. */
export const ON_LIGHT_FILL = "#1c1c1e";

/** `color` moved in OKLCH lightness by `step` until `reads(color)`, or as far as it goes; hue holds. */
function moveUntil(color: string, step: number, reads: (hex: string) => boolean): string {
  const lch = hexToOklch(color);
  let L = lch.L;
  let hex = color;
  while (!reads(hex)) {
    const next = Math.min(1, Math.max(0, L + step));
    if (next === L) break; // White or black already: as far as it goes.
    L = next;
    hex = oklchToHex({ ...lch, L });
  }
  return hex;
}

/**
 * The accent tokens for a base color on a background's grounds (#rrggbb, the window first), each
 * moved in lightness only as far as check-design-system's targets need, so a bright hue keeps its color:
 * - the label on a filled button is white or near-black, whichever reads better; where neither
 *   reaches Lc 60 (a mid orange or teal), the fill darkens under white or lightens under black;
 * - the link color is `link` (the base unless given) where it reads on every ground, else lighter
 *   on a dark window or darker on a light one;
 * - the rings are the fill where it shows at 3:1 on every ground, else the link color.
 */
export function highlightTokens(base: string, grounds: readonly string[], link = base): HighlightTokens {
  const dark = isDarkBackground(grounds[0] ?? "#000000");
  const label = apca("#ffffff", base) >= apca(ON_LIGHT_FILL, base) ? "#ffffff" : ON_LIGHT_FILL;
  const fill = moveUntil(base, label === "#ffffff" ? -0.01 : 0.01, (hex) => apca(label, hex) >= TEXT_LC);
  const text = moveUntil(link, dark ? 0.01 : -0.01, (hex) => Math.min(...grounds.map((ground) => apca(hex, ground))) >= TEXT_LC);
  const lch = hexToOklch(fill);
  return {
    accent: fill,
    "accent-hover": oklchToHex({ ...lch, L: lch.L + (label === "#ffffff" ? -0.04 : 0.04) }),
    "accent-text": text,
    "accent-soft": rgba(base, dark ? 0.2 : 0.1),
    "on-accent": label,
    selection: rgba(base, dark ? 0.24 : 0.14),
    focus: grounds.every((ground) => contrast(fill, ground) >= RING_CONTRAST) ? fill : text,
  };
}

export const highlightPresetById = (id: string): HighlightPreset | undefined => HIGHLIGHT_PRESETS.find((p) => p.id === id);

/** The base color for an appearance, or null for Indigo (tokens.css's own). */
export function highlightBase(choice: HighlightChoice, mode: Mode): string | null {
  if (choice.preset === "custom") return choice.custom;
  if (choice.preset === "indigo") return null;
  return highlightPresetById(choice.preset)?.[mode] ?? null;
}

/** The grounds the link color must read on: the window (first), the panel, cards, and menus. */
export const groundsOf = (background: BackgroundChoice, mode: Mode): string[] => {
  const t = tokensFor(background, mode);
  return [t.bg, t.panel, t.surface, t.raised];
};

/** Whether the tokens are tokens.css's own: Indigo on Neutral. Indigo on another background is fitted to it like any color. */
const asWritten = (choice: HighlightChoice, mode: Mode, background: BackgroundChoice) =>
  highlightBase(choice, mode) === null && backgroundFor(background, mode) === null;

/** The tokens in force for a choice on a background: tokens.css's own, or derived. */
export function highlightTokensFor(choice: HighlightChoice, mode: Mode, background: BackgroundChoice): HighlightTokens {
  if (asWritten(choice, mode, background)) return INDIGO_TOKENS[mode];
  const grounds = groundsOf(background, mode);
  // The preset's dark or light color by the window it sits on.
  const side: Mode = isDarkBackground(grounds[0] ?? "#000000") ? "dark" : "light";
  const base = highlightBase(choice, side);
  const indigo = INDIGO_TOKENS[side];
  // Indigo starts from tokens.css's own link color, so it looks the same on every background that lets it.
  return base === null ? highlightTokens(indigo.accent, grounds, indigo["accent-text"]) : highlightTokens(base, grounds);
}

/** The swatch color a choice shows for an appearance. */
export const highlightSwatch = (choice: HighlightChoice, mode: Mode) => highlightBase(choice, mode) ?? INDIGO_TOKENS[mode].accent;

/** The stylesheet: each appearance's tokens, scoped by appearanceRules as the background's are. */
export function highlightCss(choice: HighlightChoice, background: BackgroundChoice): string {
  return MODES.filter((mode) => !asWritten(choice, mode, background))
    .flatMap((mode) => appearanceRules(mode, colorDeclarations(highlightTokensFor(choice, mode, background))))
    .join("\n");
}

// ---------------------------------------------------------------- storage

/** A valid choice from any value (a parsed store, a synced setting); anything malformed reads as Indigo. Custom without a color is Indigo. */
export function normalizeHighlight(value: unknown): HighlightChoice {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return DEFAULT_HIGHLIGHT;
  const r = value as Record<string, unknown>;
  const custom = isHex(r["custom"]) ? (r["custom"] as string).toLowerCase() : null;
  const preset = r["preset"];
  if (preset === "custom") return custom === null ? { preset: "indigo", custom: null } : { preset: "custom", custom };
  if (typeof preset === "string" && highlightPresetById(preset) !== undefined) return { preset: preset as HighlightPresetId, custom };
  return DEFAULT_HIGHLIGHT;
}

/** A valid choice from a stored string; see normalizeHighlight. */
export function parseHighlight(raw: string | null | undefined): HighlightChoice {
  if (typeof raw !== "string" || raw === "") return DEFAULT_HIGHLIGHT;
  try { return normalizeHighlight(JSON.parse(raw)); } catch { return DEFAULT_HIGHLIGHT; }
}

const isDefault = (c: HighlightChoice) => c.preset === "indigo" && c.custom === null;
export const sameHighlight = (a: HighlightChoice, b: HighlightChoice) => a.preset === b.preset && a.custom === b.custom;

export function readHighlight(storage: Pick<KeyValueStore, "getItem"> | null): HighlightChoice {
  try { return parseHighlight(storage?.getItem(HIGHLIGHT_KEY)); } catch { return DEFAULT_HIGHLIGHT; }
}

export type HighlightPatch = { preset?: HighlightChoice["preset"]; custom?: string };

/** `current` with the patch's parts changed, checked like a stored choice. */
export const mergeHighlight = (current: HighlightChoice, patch: HighlightPatch): HighlightChoice =>
  normalizeHighlight({ preset: patch.preset ?? current.preset, custom: patch.custom ?? current.custom });

/** What the store follows of the background, whose colors the highlight is fitted to. */
export type BackgroundSource = { readonly current: BackgroundChoice; subscribe(listener: () => void): () => void };

/**
 * One observable store per window, like AppearanceStore (appearance-prefs.ts). It follows the
 * background itself: a new background refits the sheet and tells its listeners (the terminals).
 */
export class HighlightStore {
  #current: HighlightChoice;
  readonly #listeners = new Set<() => void>();
  readonly #storage: KeyValueStore | null;
  readonly #sink: StyleSink | null;
  readonly #background: BackgroundSource;
  constructor(storage: KeyValueStore | null, sink: StyleSink | null, background: BackgroundSource) {
    this.#storage = storage;
    this.#sink = sink;
    this.#background = background;
    this.#current = readHighlight(storage);
    background.subscribe(() => { this.apply(); this.#notify(); });
  }
  get current(): HighlightChoice { return this.#current; }
  subscribe(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => { this.#listeners.delete(listener); };
  }
  /** Writes the stylesheet for the current background. */
  apply(): void {
    try { this.#sink?.(highlightCss(this.#current, this.#background.current)); } catch { /* No document. */ }
  }
  update(patch: HighlightPatch): void {
    const next = mergeHighlight(this.#current, patch);
    if (sameHighlight(next, this.#current)) return;
    this.#current = next;
    try {
      if (isDefault(next)) this.#storage?.removeItem(HIGHLIGHT_KEY);
      else this.#storage?.setItem(HIGHLIGHT_KEY, JSON.stringify(next));
    } catch { /* Applied for this run only. */ }
    this.apply();
    this.#notify();
  }
  /** Re-reads storage after another window changed it. */
  refresh(): void {
    const next = readHighlight(this.#storage);
    if (sameHighlight(next, this.#current)) return;
    this.#current = next;
    this.apply();
    this.#notify();
  }
  #notify(): void { for (const listener of this.#listeners) listener(); }
}

/** The window's one store, fitted to the window's background. */
export const highlightPrefs = new HighlightStore(browserStorage(), documentSink("kairos-highlight-color"), backgroundPrefs);
