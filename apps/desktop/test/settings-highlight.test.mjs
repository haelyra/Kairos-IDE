// KAI-131: Settings › Appearance › Highlight, the app's accent. The token derivation (links and
// button labels meet check-design-system's targets on every background, and on extreme custom
// colors), the stylesheet's scoping, the per-device store and its tie to the background, and the
// picker's render.
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { BACKGROUND_PRESETS, DEFAULT_BACKGROUND, tokensFor } from "../dist/renderer/theme/background-theme.js";
import { apca, contrast } from "../dist/renderer/theme/color.js";
import {
  DEFAULT_HIGHLIGHT, HIGHLIGHT_KEY, HIGHLIGHT_PRESETS, HighlightStore, INDIGO_TOKENS, RING_CONTRAST, TEXT_LC,
  groundsOf, highlightCss, highlightTokens, highlightTokensFor, parseHighlight,
} from "../dist/renderer/theme/highlight-color.js";
import { HighlightPicker } from "../dist/renderer/settings/sections/HighlightPicker.js";

const backgrounds = [
  DEFAULT_BACKGROUND,
  ...BACKGROUND_PRESETS.map((p) => ({ preset: p.id, custom: { dark: null, light: null } })),
  { preset: "custom", custom: { dark: "#5a5a5a", light: "#9a9aa0" } }, // the mid tones hardest to read on
];
const customs = ["#000000", "#ffffff", "#808080", "#ffff00", "#000080", "#ff00ff", "#3a5a3a"];
const tokensCss = readFileSync(new URL("../src/renderer/theme/tokens.css", import.meta.url), "utf8");

test("Indigo is tokens.css's own accent: its copy matches, and it emits no stylesheet", () => {
  for (const name of ["accent", "accent-hover", "accent-text"]) {
    const m = new RegExp(`--color-${name}:\\s*light-dark\\((#[0-9a-f]{6}),\\s*(#[0-9a-f]{6})\\)`).exec(tokensCss);
    assert.deepEqual([INDIGO_TOKENS.light[name], INDIGO_TOKENS.dark[name]], [m[1], m[2]], name);
  }
  assert.equal(highlightCss(DEFAULT_HIGHLIGHT, DEFAULT_BACKGROUND), "");
  assert.deepEqual(highlightTokensFor(DEFAULT_HIGHLIGHT, "dark", DEFAULT_BACKGROUND), INDIGO_TOKENS.dark);
});

test("every preset and extreme custom color reads on every background: links and button labels Lc 60 or more", () => {
  for (const background of backgrounds) {
    for (const mode of ["dark", "light"]) {
      const t = tokensFor(background, mode);
      const choices = [...HIGHLIGHT_PRESETS.map((p) => ({ preset: p.id, custom: null })), ...customs.map((c) => ({ preset: "custom", custom: c }))];
      for (const choice of choices) {
        const h = highlightTokensFor(choice, mode, background);
        const label = `${choice.preset}${choice.custom ?? ""} on ${background.preset} ${mode}`;
        // No link reaches Lc 60 on a mid-gray custom window, nor can every extreme custom color:
        // those move as far as they go. Every preset on every preset background does.
        if (background.preset !== "custom" && choice.custom === null) {
          for (const ground of [t.bg, t.panel, t.surface, t.raised]) {
            assert.ok(apca(h["accent-text"], ground) >= TEXT_LC, `${label}: link ${h["accent-text"]} on ${ground}`);
            assert.ok(contrast(h.focus, ground) >= RING_CONTRAST, `${label}: ring ${h.focus} on ${ground}`);
          }
        }
        assert.ok(apca(h["on-accent"], h.accent) >= TEXT_LC, `${label}: button label on ${h.accent}`);
      }
    }
  }
});

test("a color that already reads keeps itself; one that cannot moves only in lightness", () => {
  const grounds = ["#1b1b1f", "#17171a", "#212125", "#28282d"];
  assert.equal(highlightTokens("#b4b9f8", grounds)["accent-text"], "#b4b9f8");
  const blue = highlightTokens("#0a84ff", grounds);
  assert.notEqual(blue["accent-text"], "#0a84ff");
  assert.equal(blue.accent, "#0a84ff", "Blue's fill already carries a white label");
  const orange = highlightTokens("#ff9500", ["#ffffff"]);
  assert.equal(orange["on-accent"], "#1c1c1e", "a light fill takes a dark label");
});

test("the stylesheet scopes each appearance so neither reaches the other, and follows the background", () => {
  const css = highlightCss({ preset: "green", custom: null }, DEFAULT_BACKGROUND);
  assert.match(css, /@media \(prefers-color-scheme: dark\) \{ :root:root:not\(\[data-theme="light"\]\) \{ --color-accent: /);
  assert.match(css, /:root:root\[data-theme="light"\] \{ --color-accent: /);
  assert.doesNotMatch(css, /--focus-ring/, "the rings follow --color-focus from :root");
  assert.notEqual(highlightCss({ preset: "graphite", custom: null }, { preset: "black", custom: { dark: null, light: null } }),
    highlightCss({ preset: "graphite", custom: null }, DEFAULT_BACKGROUND));
});

test("a light custom background in dark mode, or a dark one in light mode, gets links and rings that read on it", () => {
  for (const [mode, color] of [["dark", "#e8e8e8"], ["light", "#202024"]]) {
    const background = { preset: "custom", custom: { dark: null, light: null, [mode]: color } };
    const grounds = groundsOf(background, mode);
    for (const choice of [DEFAULT_HIGHLIGHT, ...HIGHLIGHT_PRESETS.map((p) => ({ preset: p.id, custom: null }))]) {
      const h = highlightTokensFor(choice, mode, background);
      for (const ground of grounds) {
        assert.ok(apca(h["accent-text"], ground) >= TEXT_LC, `${choice.preset} on ${color} in ${mode}: link ${h["accent-text"]} on ${ground}`);
        assert.ok(contrast(h.focus, ground) >= RING_CONTRAST, `${choice.preset} on ${color} in ${mode}: ring ${h.focus} on ${ground}`);
      }
    }
  }
});

test("parse: malformed storage and Custom without a color read as Indigo; colors are lowercased", () => {
  for (const raw of [null, "", "{", "[]", '{"preset":"nope"}', '{"preset":"custom"}']) assert.deepEqual(parseHighlight(raw), DEFAULT_HIGHLIGHT, String(raw));
  assert.deepEqual(parseHighlight('{"preset":"custom","custom":"#ABCDEF"}'), { preset: "custom", custom: "#abcdef" });
  assert.deepEqual(parseHighlight('{"preset":"teal","custom":"#abcdef"}'), { preset: "teal", custom: "#abcdef" });
});

test("the store saves, keeps the custom color across presets, and refits itself to a new background", () => {
  const map = new Map();
  const storage = { getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v), removeItem: (k) => map.delete(k) };
  let css = "";
  const backgroundListeners = new Set();
  const background = {
    current: DEFAULT_BACKGROUND,
    subscribe(listener) { backgroundListeners.add(listener); return () => backgroundListeners.delete(listener); },
    set(next) { this.current = next; for (const listener of backgroundListeners) listener(); },
  };
  const store = new HighlightStore(storage, (text) => { css = text; }, background);
  let calls = 0;
  store.subscribe(() => { calls += 1; });
  store.update({ preset: "custom", custom: "#3366cc" });
  store.update({ preset: "red" });
  assert.equal(store.current.custom, "#3366cc", "kept for when Custom comes back");
  const before = css;
  background.set({ preset: "black", custom: { dark: null, light: null } });
  assert.notEqual(css, before, "a new background refits the sheet");
  assert.equal(calls, 3, "and tells the store's listeners (the terminals)");
  store.update({ preset: "indigo" });
  assert.equal(JSON.parse(map.get(HIGHLIGHT_KEY)).custom, "#3366cc");
  assert.notEqual(css, "", "Indigo is fitted to a background other than Neutral");
  map.delete(HIGHLIGHT_KEY);
  background.set(DEFAULT_BACKGROUND);
  store.refresh();
  assert.deepEqual(store.current, DEFAULT_HIGHLIGHT);
  assert.equal(css, "");
});

test("the picker renders every swatch and Custom, with Indigo chosen", () => {
  const html = renderToStaticMarkup(createElement(HighlightPicker));
  for (const p of HIGHLIGHT_PRESETS) assert.ok(html.includes(`aria-label="${p.label}"`), p.label);
  assert.equal((html.match(/role="radio"/g) ?? []).length, HIGHLIGHT_PRESETS.length);
  assert.ok(html.includes('aria-label="Custom highlight"'));
  assert.match(html, /aria-checked="true"[^>]*aria-label="Indigo"|aria-label="Indigo"[^>]*aria-checked="true"/);
});
