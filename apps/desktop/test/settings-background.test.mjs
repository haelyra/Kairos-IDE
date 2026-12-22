// KAI-131: Settings › Appearance › Background, and KAI-223/KAI-325: Style › Liquid Glass. The token
// generator (Neutral is tokens.css's palette; every preset meets check-design-system's contrast
// targets), the stylesheet's scoping, the per-device store, the glass layers, and the pickers' render.
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  BACKGROUND_KEY, BACKGROUND_PRESETS, BackgroundStore, DEFAULT_BACKGROUND, GLASS_OPACITY_MIN, NEUTRAL_TOKENS,
  backgroundCss, backgroundFor, glassTokens, isDarkBackground, neutralTokens, parseBackground, hardToRead, tokensFor,
} from "../dist/renderer/theme/background-theme.js";
import { apca, hexToOklch, oklchToHex } from "../dist/renderer/theme/color.js";
import { GLASS_WINDOW_ATTRIBUTE, followGlassWindow } from "../dist/renderer/theme/glass-window.js";
import { BackgroundPicker } from "../dist/renderer/settings/sections/BackgroundPicker.js";
import { StylePicker } from "../dist/renderer/settings/sections/StylePicker.js";
import { AppearanceTab } from "../dist/renderer/settings/sections/AppearanceTab.js";

class FakeRoot {
  constructor() { this.attrs = new Map(); }
  setAttribute(name, value) { this.attrs.set(name, value); }
  removeAttribute(name) { this.attrs.delete(name); }
}
const memory = () => {
  const map = new Map();
  return { map, getItem: (k) => map.get(k) ?? null, setItem: (k, v) => map.set(k, v), removeItem: (k) => map.delete(k) };
};

const tokensCss = readFileSync(new URL("../src/renderer/theme/tokens.css", import.meta.url), "utf8");
/** A light-dark() pair of hex colors from tokens.css. */
const token = (name) => {
  const m = new RegExp(`--color-${name}:\\s*light-dark\\((#[0-9a-fA-F]{6}),\\s*(#[0-9a-fA-F]{6})\\)`).exec(tokensCss);
  assert.ok(m !== null, `--color-${name} is a light-dark() pair of hex colors`);
  return { light: m[1].toLowerCase(), dark: m[2].toLowerCase() };
};
const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const distance = (a, b) => Math.max(...rgb(a).map((v, i) => Math.abs(v - rgb(b)[i])));

test("OKLCH round-trips, and an out-of-gamut color keeps its lightness and hue", () => {
  for (const hex of ["#141816", "#eef2f0", "#000000", "#ffffff", "#3366cc", "#ff8800"]) assert.ok(distance(oklchToHex(hexToOklch(hex)), hex) <= 1, hex);
  const wild = hexToOklch(oklchToHex({ L: 0.7, C: 0.4, h: 150 }));
  assert.ok(Math.abs(wild.L - 0.7) < 0.02);
  assert.ok(Math.abs(wild.h - 150) < 4);
});

test("Neutral is tokens.css's palette: its copy matches, it emits nothing, and the generator rebuilds it from its backgrounds", () => {
  for (const name of Object.keys(NEUTRAL_TOKENS.dark)) {
    const pair = token(name);
    assert.equal(NEUTRAL_TOKENS.dark[name], pair.dark, `dark ${name}`);
    assert.equal(NEUTRAL_TOKENS.light[name], pair.light, `light ${name}`);
  }
  assert.equal(backgroundCss(DEFAULT_BACKGROUND), "");
  for (const mode of ["dark", "light"]) {
    assert.equal(backgroundFor(DEFAULT_BACKGROUND, mode), null);
    const rebuilt = neutralTokens(NEUTRAL_TOKENS[mode].bg);
    for (const [name, hex] of Object.entries(NEUTRAL_TOKENS[mode])) assert.ok(distance(rebuilt[name], hex) <= 3, `${mode} ${name}: ${rebuilt[name]} vs ${hex}`);
  }
});

test("every preset meets check-design-system's text targets in both appearances, with tokens.css's status colors", () => {
  const plain = ["bg", "panel", "surface", "raised"];
  const statuses = ["success", "warning", "danger", "info", "review"].map(token);
  for (const preset of BACKGROUND_PRESETS) {
    for (const mode of ["dark", "light"]) {
      const t = tokensFor({ preset: preset.id, custom: { dark: null, light: null } }, mode);
      assert.equal(isDarkBackground(t.bg), mode === "dark", `${preset.id} ${mode} is on the ${mode} side`);
      const label = `${preset.id} ${mode}`;
      for (const ground of [...plain, "surface-2"]) {
        const text = apca(t.text, t[ground]);
        assert.ok(text >= 75 && (mode === "light" || text <= 92), `${label}: text on ${ground} is Lc ${text.toFixed(1)}`);
        const muted = apca(t["text-muted"], t[ground]);
        assert.ok(muted >= 60 && muted <= 73.5, `${label}: muted on ${ground} is Lc ${muted.toFixed(1)}`);
      }
      for (const ground of plain) {
        assert.ok(apca(t["text-faint"], t[ground]) >= 45, `${label}: faint on ${ground}`);
        for (const status of statuses) assert.ok(apca(status[mode], t[ground]) >= 60, `${label}: ${status[mode]} on ${ground}`);
      }
    }
  }
});

test("a custom background keeps the status colors as readable as muted text, in their own hues, and says where it cannot", () => {
  const plain = ["bg", "panel", "surface", "raised"];
  const worst = (t, name) => Math.min(...plain.map((ground) => apca(t[name], t[ground])));
  for (const background of ["#000000", "#4a4a4a", "#6a6a6a", "#b8b8b8", "#3366cc", "#2a1a3a", "#e8d8a0", "#c04040", "#204020", "#ffe0f0", "#ff8800", "#ffffff"]) {
    const t = neutralTokens(background);
    const side = isDarkBackground(background) ? "dark" : "light";
    for (const status of ["success", "warning", "danger", "info", "review"]) {
      if (hardToRead(background) === null) assert.ok(worst(t, status) >= 59, `${status} on ${background}: Lc ${worst(t, status).toFixed(1)}`);
      assert.ok(Math.abs(hexToOklch(t[status]).h - hexToOklch(NEUTRAL_TOKENS[side][status]).h) < 3, `${status} on ${background} keeps its hue`);
    }
  }
  for (const background of ["#1b1b1f", "#ffffff", "#000000", "#2a1a3a", "#e8d8a0", "#ffe0f0"]) assert.equal(hardToRead(background), null, background);
  for (const background of ["#3366cc", "#c04040"]) assert.equal(hardToRead(background), "status", `${background}: text reads, statuses fall short`);
  for (const background of ["#7a7a7a", "#8c8c8c"]) assert.equal(hardToRead(background), "text", `${background}: no text color reaches Lc 60`);
  assert.doesNotMatch(renderToStaticMarkup(createElement(BackgroundPicker)), /hard to read/, "Neutral says nothing");
});

test("a blue-gray background gives blue-gray cards; a saturated one still gives near-gray text", () => {
  const slate = tokensFor({ preset: "slate", custom: { dark: null, light: null } }, "dark");
  assert.ok(Math.abs(hexToOklch(slate.surface).h - 255) < 10, "the card takes the background's hue");
  const loud = neutralTokens("#3a0a5a");
  assert.ok(hexToOklch(loud.text).C <= 0.021, "text chroma is capped");
  assert.ok(apca(loud.text, loud.bg) >= 75);
});

test("presets: Neutral first, unique ids, the old glass preset and unknown ids read as Neutral", () => {
  assert.equal(BACKGROUND_PRESETS[0].id, "neutral");
  assert.equal(new Set(BACKGROUND_PRESETS.map((p) => p.id)).size, BACKGROUND_PRESETS.length);
  for (const raw of ['{"preset":"glass"}', '{"preset":"nope"}', "not json", ""]) assert.equal(parseBackground(raw).preset, "neutral", raw);
  assert.deepEqual(parseBackground('{"preset":"custom","custom":{"dark":"#ABCDEF","light":"red"}}').custom, { dark: "#abcdef", light: null });
});

test("the stylesheet scopes each appearance so neither reaches the other, and sets color-scheme by the color's own lightness", () => {
  const css = backgroundCss({ preset: "custom", custom: { dark: "#f0f0f0", light: null } });
  assert.match(css, /@media \(prefers-color-scheme: dark\) \{ :root:root:not\(\[data-theme="light"\]\) \{ color-scheme: light; --color-bg: #f0f0f0;/);
  assert.match(css, /:root:root\[data-theme="dark"\] \{ color-scheme: light;/);
  assert.doesNotMatch(css, /prefers-color-scheme: light/, "a light appearance left unset keeps Neutral");
});

/** A Style store stand-in. */
function styleSource(current = "standard") {
  const listeners = new Set();
  return {
    current,
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    set(next) { this.current = next; for (const listener of listeners) listener(); },
  };
}

test("the store saves, writes the stylesheet before it notifies, notifies once per change, and follows another window", () => {
  const storage = memory();
  const order = [];
  const store = new BackgroundStore(storage, (css) => { order.push(css === "" ? "clear" : "css"); }, null);
  let calls = 0;
  store.subscribe(() => { calls += 1; order.push("notify"); });
  store.update({ preset: "slate" });
  assert.deepEqual(order, ["css", "notify"], "listeners (the terminals) read the new colors");
  assert.equal(JSON.parse(storage.map.get(BACKGROUND_KEY)).preset, "slate");
  store.update({ preset: "slate" });
  assert.equal(calls, 1, "no change, no notice");
  store.update({ preset: "neutral" });
  assert.equal(storage.map.has(BACKGROUND_KEY), false, "the default is not stored");
  storage.setItem(BACKGROUND_KEY, '{"preset":"black"}');
  store.refresh();
  assert.equal(store.current.preset, "black");
  assert.equal(calls, 3);
  const broken = new BackgroundStore({ getItem: () => { throw new Error("no"); }, setItem: () => { throw new Error("no"); }, removeItem: () => {} }, null, null);
  assert.doesNotThrow(() => broken.update({ preset: "sage" }));
});

// ---------------------------------------------------------------- KAI-223: Liquid Glass

const parseColor = (c) => {
  if (c.startsWith("#")) return { rgb: rgb(c), a: 1 };
  const [r, g, b, a] = c.match(/[\d.]+/g).map(Number);
  return { rgb: [r, g, b], a };
};
/** A translucent color over an opaque one, blended in sRGB as the webview does. */
const over = (top, under) => {
  const t = parseColor(top), u = rgb(under);
  return `#${t.rgb.map((v, i) => Math.round(v * t.a + u[i] * (1 - t.a)).toString(16).padStart(2, "0")).join("")}`;
};

test("glass fills are steps over the window: solid, they give back the background's own tokens; text and menus stay opaque", () => {
  for (const mode of ["dark", "light"]) {
    const t = NEUTRAL_TOKENS[mode];
    const g = glassTokens(t, 1);
    for (const name of ["panel", "surface", "surface-2", "sunken"]) assert.ok(distance(over(g.tokens[name], t.bg), t[name]) <= 2, `${mode} ${name}`);
    for (const name of ["bg", "raised", "text", "text-muted", "text-faint"]) assert.equal(g.tokens[name], t[name], `${mode} ${name} stays`);
    assert.equal(g.window, `rgba(${rgb(t.bg).join(", ")}, 1)`);
    assert.equal(g.solid, t.panel);
  }
  assert.match(glassTokens(NEUTRAL_TOKENS.dark, 0.01).window, /, 0\.1\)$/, `clamped to ${GLASS_OPACITY_MIN}`);
});

test("Liquid Glass's stylesheet always emits, Neutral included, with the window layer, the solid bars, and the terminals' opacity", () => {
  const css = backgroundCss({ ...DEFAULT_BACKGROUND, glassOpacity: 0.35 }, true);
  assert.equal((css.match(/--glass-window: rgba\([^)]*0\.35\);/g) ?? []).length, 4);
  assert.equal((css.match(/--glass-terminal: 0\.35;/g) ?? []).length, 4);
  assert.match(css, /--glass-solid: #17171a;/);
  assert.match(css, /--color-raised: #28282d;/, "menus stay solid");
});

test("glass.css stays cheap and on tokens: no blur, filter, text shadow, gradient, or raw color", () => {
  const css = readFileSync(new URL("../src/renderer/theme/glass.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  assert.doesNotMatch(css, /backdrop-filter|filter:|text-shadow|gradient|#[0-9a-f]{3,6}\b|rgba?\(/i);
});

test("the glass opacity is saved with the background and clamped to the slider's steps; the store follows Style", () => {
  assert.equal(parseBackground(JSON.stringify({ preset: "neutral", glassOpacity: 0.42 })).glassOpacity, 0.4);
  assert.equal(parseBackground(JSON.stringify({ preset: "neutral", glassOpacity: 0.8 })).glassOpacity, undefined, "the default is not stored");
  const storage = memory();
  const style = styleSource();
  let css = "";
  const store = new BackgroundStore(storage, (text) => { css = text; }, style);
  let calls = 0;
  store.subscribe(() => { calls += 1; });
  style.set("glass");
  assert.equal(calls, 1, "a Style change tells the store's listeners");
  assert.match(css, /--glass-terminal: 0\.8;/);
  store.update({ glassOpacity: 0.35 });
  assert.match(css, /--glass-terminal: 0\.35;/);
  style.set("standard");
  assert.equal(css, "", "Neutral without glass emits nothing");
  assert.equal(JSON.parse(storage.map.get(BACKGROUND_KEY)).glassOpacity, 0.35, "kept for when glass comes back");
});

test("the glass window controller turns the native layer on before the window goes clear, and off after it is opaque", async () => {
  const root = new FakeRoot();
  const listeners = new Set();
  const store = { subscribe: (l) => { listeners.add(l); return () => listeners.delete(l); } };
  const calls = [];
  let wanted = false;
  let fail = false;
  const stop = followGlassWindow({
    setGlass: async (on) => { calls.push([on, root.attrs.get(GLASS_WINDOW_ATTRIBUTE) ?? null]); if (fail) throw new Error("no"); },
    wanted: () => wanted, stores: [store], root,
  });
  const change = async () => { for (const l of listeners) l(); await new Promise((r) => setTimeout(r, 0)); };
  await change();
  assert.deepEqual(calls, [], "nothing to do while glass is off");
  wanted = true; await change();
  assert.deepEqual(calls, [[true, null]]);
  assert.equal(root.attrs.get(GLASS_WINDOW_ATTRIBUTE), "on");
  wanted = false; await change();
  assert.deepEqual(calls[1], [false, null], "the attribute goes before the native layer");
  assert.equal(root.attrs.has(GLASS_WINDOW_ATTRIBUTE), false);
  fail = true; wanted = true; await change();
  assert.equal(root.attrs.has(GLASS_WINDOW_ATTRIBUTE), false, "a failed effect leaves the window opaque");
  stop();
  assert.equal(listeners.size, 0);
});

// ---------------------------------------------------------------- the pickers

test("the background picker draws each preset in its own colors, and Custom's fields only while Custom is picked", () => {
  const html = renderToStaticMarkup(createElement(BackgroundPicker));
  for (const p of BACKGROUND_PRESETS) assert.ok(html.includes(`>${p.label}<`), p.label);
  assert.ok(html.includes(">Custom<"));
  assert.equal((html.match(/class="bg-preview"/g) ?? []).length, BACKGROUND_PRESETS.length + 1);
  assert.match(html, /--color-bg:#141816|--color-bg:#eef2f0/, "Sage's card draws in Sage");
  assert.doesNotMatch(html, /type="color"/, "no color fields until Custom is picked");
  assert.match(html, /role="radio"[^>]*aria-checked="true"[^>]*value="neutral"|value="neutral"[^>]*aria-checked="true"/);
});

test("Style offers Standard and Liquid Glass only; the opacity slider shows with glass; the Appearance tab holds all of Colors", () => {
  const style = renderToStaticMarkup(createElement(StylePicker));
  for (const label of [">Standard<", ">Liquid Glass<"]) assert.ok(style.includes(label), label);
  for (const label of ["Liquid Metal", "Dark Water", "Glass opacity"]) assert.ok(!style.includes(label), label);
  const tab = renderToStaticMarkup(createElement(AppearanceTab, { ctx: {} }));
  for (const text of ['aria-label="Theme"', 'id="bg-label"', 'aria-label="Highlight"']) assert.ok(tab.includes(text), text);
  assert.equal(tab.includes('aria-label="Style"'), process.platform === "darwin", "Style only on macOS, the one platform that draws glass");
  const phone = renderToStaticMarkup(createElement(AppearanceTab, { ctx: { mobile: true } }));
  assert.ok(phone.includes('id="bg-label"') && !phone.includes('aria-label="Style"'), "a phone has the colors but no Style");
});
