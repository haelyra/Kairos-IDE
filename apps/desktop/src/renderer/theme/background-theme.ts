// KAI-131: Settings › Appearance › Background. The app's neutral colors (the window, the sidebar,
// cards, menus, and text) come from one background color per appearance. A preset names a
// background for dark and one for light; Custom takes any color for each. Every other neutral
// token is derived from that color in OKLCH: the same lightness steps theme/tokens.css takes from
// its own background, in the new background's hue, so a blue-gray background gives blue-gray
// cards and text. The accent (highlight-color.ts) and the status colors are left alone.
//
// Neutral is tokens.css's palette as written, so it emits no CSS. Any other choice is one <style>
// element whose selectors outrank tokens.css's (document-css.ts). Each appearance's rule also sets
// color-scheme by the background's own lightness, so a light custom color in dark mode gets the
// light values of every light-dark() token, status colors included. test/settings-background
// checks every preset against the contrast targets scripts/check-design-system.mjs sets for tokens.css.
//
// KAI-223/KAI-325: Style › Liquid Glass (surface-style.ts) turns the background into tinted glass:
// one window layer (--glass-window) in the background color, at the opacity Settings sets, over a
// transparent native window (glass-window.ts). The panel, cards, and wells become white or black
// steps on it, menus and dialogs (--color-raised) stay solid, and so do the bars glass.css lists,
// which cover scrolling text (--glass-solid). Terminals paint no background (--glass-terminal).
// No blur, filter, or text shadow: one blended window, the same cost on every platform.
// Everything here but BackgroundStore's sink is pure, so node tests drive it.
import { browserStorage, type KeyValueStore } from "../storage.js";
import { READABLE_LC, apca, channels, hexToOklch, isHex, oklchToHex, rgba, type Lch } from "./color.js";
import { appearanceRules, colorDeclarations, documentSink, MODES, type Mode, type StyleSink } from "./document-css.js";
import { surfaceStylePrefs, type SurfaceStyleId } from "./surface-style.js";

export type BackgroundPresetId = "neutral" | "sage" | "slate" | "midnight" | "black";
export type BackgroundChoice = {
  preset: BackgroundPresetId | "custom";
  /** Custom's colors, as #rrggbb; null keeps Neutral for that appearance. Kept while a preset is chosen. */
  custom: Record<Mode, string | null>;
  /** KAI-223: Liquid Glass's opacity (GLASS_OPACITY_MIN to 1); absent means GLASS_OPACITY_DEFAULT. */
  glassOpacity?: number;
};

export const DEFAULT_BACKGROUND: BackgroundChoice = { preset: "neutral", custom: { dark: null, light: null } };
export const BACKGROUND_KEY = "kairos.appearance.background";

// ---------------------------------------------------------------- tokens

/** The tokens a background sets, by name without the --color- prefix: the neutrals, and the status colors fitted to them. */
export type NeutralTokens = {
  bg: string; panel: string; surface: string; "surface-2": string; raised: string; sunken: string;
  text: string; "text-muted": string; "text-faint": string;
  success: string; warning: string; danger: string; info: string; review: string;
};

/**
 * theme/tokens.css's neutral palette, which Neutral stands for, in each appearance. The color math
 * needs numbers, so these are copies: test/settings-background compares them with tokens.css.
 */
export const NEUTRAL_TOKENS: Readonly<Record<Mode, NeutralTokens>> = {
  dark: {
    bg: "#1b1b1f", panel: "#17171a", surface: "#212125", "surface-2": "#28282d", raised: "#28282d", sunken: "#151518",
    text: "#e6e6ea", "text-muted": "#c6c6ce", "text-faint": "#a4a4ac",
    success: "#90dab3", warning: "#ecc586", danger: "#fcbab4", info: "#afcef9", review: "#d3c4f9",
  },
  light: {
    bg: "#ffffff", panel: "#f7f7f8", surface: "#ffffff", "surface-2": "#f0f0f2", raised: "#ffffff", sunken: "#f4f4f5",
    text: "#1b1b1f", "text-muted": "#73737c", "text-faint": "#909099",
    success: "#1d7f52", warning: "#93590a", danger: "#c2352e", info: "#2866c8", review: "#7246c4",
  },
};

/**
 * A background reads as dark below this OKLCH lightness: its text is light and its cards step up.
 * 0.565 is where white and black text have the same contrast (relative luminance about 0.18), so
 * a mid gray gets whichever text reads better.
 */
export const DARK_BELOW = 0.565;
export const isDarkBackground = (hex: string) => hexToOklch(hex).L < DARK_BELOW;

/** Below this OKLCH chroma a background is a gray: it lends no hue. */
const GRAY_BELOW = 0.003;
const SURFACE_TOKENS = ["panel", "surface", "surface-2", "raised", "sunken"] as const;
const TEXT_TOKENS = ["text", "text-muted", "text-faint"] as const;
/** Status text (a failed check, a waiting agent): each keeps its hue and chroma, and moves only in lightness. */
const STATUS_TOKENS = ["success", "warning", "danger", "info", "review"] as const;
/** How far a status color may move: past these OKLCH lightnesses sRGB has no chroma left, and red and green would both turn black or white. */
const STATUS_L = [0.3, 0.9] as const;
/** The grounds text sits on, as check-design-system checks them. */
const GROUNDS = ["bg", "panel", "surface", "surface-2", "raised"] as const;

/** A text token's contrast on its worst ground. */
const worstLc = (t: NeutralTokens, text: string) => Math.min(...GROUNDS.map((g) => apca(text, t[g])));

/**
 * Every neutral token for a background, derived from tokens.css's palette for the same side (dark
 * or light). A gray background (black, white) keeps the palette's own faint tint; a tinted one gives
 * its hue, with the palette's tint scaled by how tinted it is and capped, so a saturated background
 * still gives near-gray cards and text:
 * - each surface keeps its lightness step from the background;
 * - each text color keeps its contrast instead, moving in lightness until it reads on its worst
 *   ground as well as tokens.css's does, so a darker or lighter window never dims the text;
 * - each status color does the same with its own hue, within STATUS_L so it stays red or green;
 *   on a background where that cannot reach the contrast, hardToRead says so.
 * tokens.css's own backgrounds give tokens.css's palette back.
 */
export function neutralTokens(background: string): NeutralTokens {
  const { L, C, h } = hexToOklch(background);
  const palette = NEUTRAL_TOKENS[L < DARK_BELOW ? "dark" : "light"];
  const base = hexToOklch(palette.bg);
  const gray = C < GRAY_BELOW;
  const tint = C / Math.max(base.C, 0.006);
  const tinted = (own: Lch, cap: number): Pick<Lch, "C" | "h"> => (gray ? { C: own.C, h: own.h } : { C: Math.min(own.C * tint, cap), h });
  const tokens = { ...palette, bg: background };
  for (const key of SURFACE_TOKENS) {
    const own = hexToOklch(palette[key]);
    tokens[key] = oklchToHex({ L: L + own.L - base.L, ...tinted(own, 0.08) });
  }
  const away = L < DARK_BELOW ? 0.005 : -0.005;
  for (const key of [...TEXT_TOKENS, ...STATUS_TOKENS]) {
    const own = hexToOklch(palette[key]);
    const target = worstLc(palette, palette[key]);
    const text = (TEXT_TOKENS as readonly string[]).includes(key);
    const lch = text ? { L: own.L, ...tinted(own, 0.02) } : { ...own };
    const [lo, hi] = text ? [0, 1] : STATUS_L;
    const fits = (next: number) => next >= lo && next <= hi;
    let hex = oklchToHex(lch);
    // Toward the background while it reads better than it must, then away until it reads as well.
    while (worstLc(tokens, hex) > target + 1 && fits(lch.L - away)) { lch.L -= away; hex = oklchToHex(lch); }
    while (worstLc(tokens, hex) < target && fits(lch.L + away)) { lch.L += away; hex = oklchToHex(lch); }
    tokens[key] = hex;
  }
  return tokens;
}


/**
 * What text a background cannot keep readable, or null: "text" when muted text falls short (a mid
 * gray: neither light nor dark text reaches the contrast there), "status" when only the status
 * colors do (they keep their hue, so they cannot go all the way to black or white).
 */
export function hardToRead(background: string): "text" | "status" | null {
  const t = neutralTokens(background);
  // On the grounds check-design-system checks status colors on (surface-2 holds no status text).
  const reads = (name: keyof NeutralTokens) => Math.min(...(["bg", "panel", "surface", "raised"] as const).map((g) => apca(t[name], t[g]))) >= READABLE_LC - 1;
  if (!reads("text-muted")) return "text";
  return STATUS_TOKENS.every(reads) ? null : "status";
}

// ---------------------------------------------------------------- presets

export type BackgroundPreset = { id: BackgroundPresetId; label: string; detail: string; dark: string; light: string };

const tint = (L: number, C: number, h: number) => oklchToHex({ L, C, h });

/** The presets, in the picker's order: Neutral (the default), Sage, Slate, Midnight, and Black and white. */
export const BACKGROUND_PRESETS: readonly BackgroundPreset[] = [
  { id: "neutral", label: "Neutral", detail: "Kairos's own grays", dark: NEUTRAL_TOKENS.dark.bg, light: NEUTRAL_TOKENS.light.bg },
  { id: "sage", label: "Sage", detail: "Faint green tint", dark: "#141816", light: "#eef2f0" },
  { id: "slate", label: "Slate", detail: "Blue-gray", dark: tint(0.204, 0.014, 255), light: tint(0.9576, 0.009, 255) },
  { id: "midnight", label: "Midnight", detail: "Muted deep midnight; soft cool white in light", dark: tint(0.192, 0.018, 258), light: tint(0.96, 0.006, 255) },
  { id: "black", label: "Black and white", detail: "Almost-black dark gray in dark, white in light", dark: "#0d0d0d", light: "#ffffff" },
];

export const presetById = (id: string): BackgroundPreset | undefined => BACKGROUND_PRESETS.find((p) => p.id === id);

/** The background color a choice gives an appearance; null means Neutral (tokens.css as written). */
export function backgroundFor(choice: BackgroundChoice, mode: Mode): string | null {
  if (choice.preset === "custom") return choice.custom[mode];
  if (choice.preset === "neutral") return null;
  return presetById(choice.preset)?.[mode] ?? null;
}

/** The neutral tokens a choice gives an appearance: Neutral's own when it emits none. Color math (the highlight's link color) reads these. */
export function tokensFor(choice: BackgroundChoice, mode: Mode): NeutralTokens {
  const background = backgroundFor(choice, mode);
  return background === null ? NEUTRAL_TOKENS[mode] : neutralTokens(background);
}

// ---------------------------------------------------------------- glass (KAI-223)

/** Liquid Glass's opacity: how much of the window's own color covers what is behind it. */
export const GLASS_OPACITY_MIN = 0.1;
export const GLASS_OPACITY_DEFAULT = 0.8;
/** The slider's step; clampGlassOpacity rounds to it (1 / 20). */
export const GLASS_OPACITY_STEP = 0.05;

export const clampGlassOpacity = (value: number): number =>
  Math.round(Math.min(1, Math.max(GLASS_OPACITY_MIN, value)) * 20) / 20;

export const glassOpacityOf = (choice: BackgroundChoice): number => choice.glassOpacity ?? GLASS_OPACITY_DEFAULT;

/**
 * `color` as white or black over `background`: the same shade on the solid background, and the
 * same step from it at any opacity, so layers add no tint of their own.
 */
export function stepOver(background: string, color: string): string {
  const sum = (hex: string) => channels(hex).reduce((total, c) => total + c, 0) / 3;
  const from = sum(background), to = sum(color);
  if (Math.abs(to - from) < 0.5) return "rgba(0, 0, 0, 0)";
  const alpha = to > from ? (to - from) / (255 - from) : (from - to) / from;
  return rgba(to > from ? "#ffffff" : "#000000", Math.round(alpha * 1000) / 1000);
}

export type GlassTokens = {
  /** The neutral tokens with see-through fills; bg, raised, and every text color stay opaque. */
  tokens: NeutralTokens;
  /** The one tinted layer, on <body> over the transparent window. */
  window: string;
  /** Bars that cover scrolling text (glass.css): solid. */
  solid: string;
  /** The terminal's background opacity (terminal-appearance.ts), the window's. */
  terminal: number;
};

export function glassTokens(t: NeutralTokens, opacity = GLASS_OPACITY_DEFAULT): GlassTokens {
  const step = (color: string) => stepOver(t.bg, color);
  const clamped = clampGlassOpacity(opacity);
  return {
    tokens: { ...t, panel: step(t.panel), surface: step(t.surface), "surface-2": step(t["surface-2"]), sunken: step(t.sunken) },
    window: rgba(t.bg, clamped),
    solid: t.panel,
    terminal: clamped,
  };
}

// ---------------------------------------------------------------- CSS

const declarations = (t: NeutralTokens) => `color-scheme: ${isDarkBackground(t.bg) ? "dark" : "light"}; ${colorDeclarations(t)}`;

/** The stylesheet for a choice, or "" for none (Neutral without glass): each appearance's tokens, scoped by appearanceRules. */
export function backgroundCss(choice: BackgroundChoice, glass = false): string {
  const rules: string[] = [];
  for (const mode of MODES) {
    if (backgroundFor(choice, mode) === null && !glass) continue;
    const t = tokensFor(choice, mode);
    let body = declarations(t);
    if (glass) {
      const g = glassTokens(t, glassOpacityOf(choice));
      body = `${declarations(g.tokens)} --glass-window: ${g.window}; --glass-solid: ${g.solid}; --glass-terminal: ${g.terminal};`;
    }
    rules.push(...appearanceRules(mode, body));
  }
  return rules.join("\n");
}

// ---------------------------------------------------------------- storage

/** A valid choice from any value (a parsed store, a synced setting). Anything malformed, and a preset Kairos no longer has (Liquid Glass is a Style now), reads as Neutral. */
export function normalizeBackground(raw: unknown): BackgroundChoice {
  if (typeof raw !== "object" || raw === null || Array.isArray(raw)) return DEFAULT_BACKGROUND;
  const value = raw as { preset?: unknown; custom?: { dark?: unknown; light?: unknown } | null; glassOpacity?: unknown };
  const preset = value.preset === "custom" || (typeof value.preset === "string" && presetById(value.preset) !== undefined)
    ? value.preset as BackgroundChoice["preset"] : "neutral";
  const custom = {
    dark: isHex(value.custom?.dark) ? value.custom.dark.toLowerCase() : null,
    light: isHex(value.custom?.light) ? value.custom.light.toLowerCase() : null,
  };
  const opacity = typeof value.glassOpacity === "number" && Number.isFinite(value.glassOpacity)
    ? clampGlassOpacity(value.glassOpacity) : GLASS_OPACITY_DEFAULT;
  return opacity === GLASS_OPACITY_DEFAULT ? { preset, custom } : { preset, custom, glassOpacity: opacity };
}

/** A valid choice from a stored string; see normalizeBackground. */
export function parseBackground(raw: string | null | undefined): BackgroundChoice {
  if (raw === null || raw === undefined || raw === "") return DEFAULT_BACKGROUND;
  try { return normalizeBackground(JSON.parse(raw)); } catch { return DEFAULT_BACKGROUND; }
}

const isDefault = (c: BackgroundChoice) =>
  c.preset === "neutral" && c.custom.dark === null && c.custom.light === null && glassOpacityOf(c) === GLASS_OPACITY_DEFAULT;
export const sameBackground = (a: BackgroundChoice, b: BackgroundChoice) =>
  a.preset === b.preset && a.custom.dark === b.custom.dark && a.custom.light === b.custom.light && glassOpacityOf(a) === glassOpacityOf(b);

export function readBackground(storage: Pick<KeyValueStore, "getItem"> | null): BackgroundChoice {
  try { return parseBackground(storage?.getItem(BACKGROUND_KEY)); } catch { return DEFAULT_BACKGROUND; }
}

export type BackgroundPatch = { preset?: BackgroundChoice["preset"]; custom?: Partial<Record<Mode, string | null>>; glassOpacity?: number };

/** `current` with the patch's parts changed, checked like a stored choice. */
export function mergeBackground(current: BackgroundChoice, patch: BackgroundPatch): BackgroundChoice {
  return normalizeBackground({
    preset: patch.preset ?? current.preset,
    custom: { ...current.custom, ...patch.custom },
    glassOpacity: patch.glassOpacity ?? glassOpacityOf(current),
  });
}

/** What the store follows of Style (surface-style.ts): Liquid Glass turns the background's fills see-through. */
export type StyleSource = { readonly current: SurfaceStyleId; subscribe(listener: () => void): () => void };

/**
 * One observable store per window, like AppearanceStore (appearance-prefs.ts). It follows Style
 * itself, so a switch to or from Liquid Glass rewrites the sheet and tells its listeners (the
 * highlight, which is fitted to these colors, and the terminals).
 */
export class BackgroundStore {
  #current: BackgroundChoice;
  readonly #listeners = new Set<() => void>();
  readonly #storage: KeyValueStore | null;
  readonly #sink: StyleSink | null;
  readonly #style: StyleSource | null;
  constructor(storage: KeyValueStore | null, sink: StyleSink | null, style: StyleSource | null) {
    this.#storage = storage;
    this.#sink = sink;
    this.#style = style;
    this.#current = readBackground(storage);
    style?.subscribe(() => { this.apply(); this.#notify(); });
  }
  get current(): BackgroundChoice { return this.#current; }
  /** Style › Liquid Glass is on. */
  get glass(): boolean { return this.#style?.current === "glass"; }
  subscribe(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => { this.#listeners.delete(listener); };
  }
  /** Writes the stylesheet. */
  apply(): void {
    try { this.#sink?.(backgroundCss(this.#current, this.glass)); } catch { /* No document. */ }
  }
  update(patch: BackgroundPatch): void {
    const next = mergeBackground(this.#current, patch);
    if (sameBackground(next, this.#current)) return;
    this.#current = next;
    try {
      if (isDefault(next)) this.#storage?.removeItem(BACKGROUND_KEY);
      else this.#storage?.setItem(BACKGROUND_KEY, JSON.stringify(next));
    } catch { /* Applied for this run only. */ }
    this.apply();
    this.#notify();
  }
  /** Re-reads storage after another window changed it. */
  refresh(): void {
    const next = readBackground(this.#storage);
    if (sameBackground(next, this.#current)) return;
    this.#current = next;
    this.apply();
    this.#notify();
  }
  #notify(): void { for (const listener of this.#listeners) listener(); }
}

/** The window's one store. */
export const backgroundPrefs = new BackgroundStore(browserStorage(), documentSink("kairos-background-theme"), surfaceStylePrefs);
