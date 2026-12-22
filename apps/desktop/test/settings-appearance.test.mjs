// KAI-127 lane 2: Settings › Appearance. The per-device theme store (parse, default, apply, save)
// and the tab's render: the theme, the queue toggles, then the Terminal card.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  AppearanceStore, DEFAULT_APPEARANCE_PREFS, THEME_KEY, appearanceAttributes, applyAppearancePrefs, parseTheme, readAppearancePrefs,
} from "../dist/renderer/theme/appearance-prefs.js";
import { APPEARANCE_KEY as WALKTHROUGH_KEY, storedAppearance } from "../dist/renderer/walkthrough/steps.js";
import { AppearanceTab } from "../dist/renderer/settings/sections/AppearanceTab.js";
import { viewPrefs } from "../dist/renderer/shell/view-prefs.js";
import { MemoryStore } from "./workbench-fakes.mjs";
import { APPEARANCE_KEY, FONT_CHOICES, THEME_CHOICES, normalizeAppearance } from "../dist/renderer/terminal-appearance.js";
import { TerminalSettings } from "../dist/renderer/queue/TerminalSettings.js";
import { checkControl } from "./ui-markup.mjs";

class FakeRoot {
  constructor() { this.attrs = new Map(); }
  setAttribute(name, value) { this.attrs.set(name, value); }
  removeAttribute(name) { this.attrs.delete(name); }
}

test("the default is System; anything malformed reads as the default", () => {
  assert.deepEqual(DEFAULT_APPEARANCE_PREFS, { theme: "system" });
  assert.deepEqual(readAppearancePrefs(null), DEFAULT_APPEARANCE_PREFS);
  assert.deepEqual(readAppearancePrefs(new MemoryStore()), DEFAULT_APPEARANCE_PREFS);
  for (const bad of [null, undefined, "", "Dark", "auto", "{}"]) assert.equal(parseTheme(bad), "system");
  for (const good of ["light", "dark", "system"]) assert.equal(parseTheme(good), good);
  const throwing = { getItem() { throw new Error("denied"); } };
  assert.deepEqual(readAppearancePrefs(throwing), DEFAULT_APPEARANCE_PREFS);
});

test("the theme shares the walkthrough's key, so both pickers read one value", () => {
  assert.equal(THEME_KEY, WALKTHROUGH_KEY);
  const storage = new MemoryStore({ [WALKTHROUGH_KEY]: "light" });
  assert.equal(readAppearancePrefs(storage).theme, "light");
  const store = new AppearanceStore(storage, new FakeRoot());
  store.update({ theme: "dark" });
  assert.equal(storedAppearance(storage), "dark");
});

test("apply: System leaves <html> bare; Light and Dark set data-theme", () => {
  assert.deepEqual(appearanceAttributes(DEFAULT_APPEARANCE_PREFS), { "data-theme": null });
  const root = new FakeRoot();
  root.setAttribute("data-theme", "dark");
  applyAppearancePrefs(DEFAULT_APPEARANCE_PREFS, root);
  assert.equal(root.attrs.size, 0);
  applyAppearancePrefs({ theme: "light" }, root);
  assert.deepEqual(Object.fromEntries(root.attrs), { "data-theme": "light" });
  applyAppearancePrefs(DEFAULT_APPEARANCE_PREFS, null); // No document: nothing happens, nothing throws.
});

test("the store saves, applies, and notifies once per real change", () => {
  const storage = new MemoryStore();
  const root = new FakeRoot();
  const store = new AppearanceStore(storage, root);
  let calls = 0;
  const off = store.subscribe(() => { calls += 1; });
  store.update({ theme: "dark" });
  store.update({ theme: "dark" });
  assert.equal(calls, 1);
  assert.equal(storage.getItem(THEME_KEY), "dark");
  assert.equal(root.attrs.get("data-theme"), "dark");
  store.update({ theme: "system" });
  assert.equal(storage.getItem(THEME_KEY), "system");
  assert.equal(root.attrs.size, 0);
  assert.equal(calls, 2);
  off();
  store.update({ theme: "light" });
  assert.equal(calls, 2);
});

test("a storage error never throws; the choice still applies for this run", () => {
  const broken = { getItem() { throw new Error("denied"); }, setItem() { throw new Error("full"); }, removeItem() { throw new Error("denied"); } };
  const root = new FakeRoot();
  const store = new AppearanceStore(broken, root);
  store.update({ theme: "light" });
  assert.deepEqual(store.current, { theme: "light" });
  assert.equal(root.attrs.get("data-theme"), "light");
});

test("refresh picks up a change another window or the walkthrough wrote", () => {
  const storage = new MemoryStore();
  const root = new FakeRoot();
  const store = new AppearanceStore(storage, root);
  let calls = 0;
  store.subscribe(() => { calls += 1; });
  store.refresh();
  assert.equal(calls, 0);
  storage.setItem(THEME_KEY, "dark");
  store.refresh();
  assert.equal(calls, 1);
  assert.deepEqual(store.current, { theme: "dark" });
  assert.equal(root.attrs.get("data-theme"), "dark");
});

test("the tab renders the colors (theme, background, highlight, style), the queue toggles, then the Terminal card", () => {
  const html = renderToStaticMarkup(createElement(AppearanceTab, { ctx: {} }));
  for (const text of ["Colors", "Light", "Dark", "System", "Task notifications", "Capacity panel", "Terminal", "Restore default look", "Click to move the cursor"]) {
    assert.ok(html.includes(text), text);
  }
  // Options Kairos no longer offers.
  for (const gone of ["Liquid Metal", "Dark Water", "Accent colors", "Opaque backgrounds", "Advanced", "Task layout", "Task view", "Supervise panes", "Maximal", "Minimal"]) {
    assert.ok(!html.includes(gone), gone);
  }
  // Style (Liquid Glass) shows only on macOS (settings-background.test.mjs).
  const order = ["System", "Background", "Highlight", "Task notifications", "Capacity panel", "Terminal preview"].map((text) => html.indexOf(text));
  assert.deepEqual([...order].sort((a, b) => a - b), order, "the colors, then the queue toggles, then Terminal");
  // System is the default choice.
  assert.match(html, /role="radio" aria-checked="true"[^>]*><span class="ui-segmented-label">System<\/span><\/button>/);
});

test("the queue toggles show the view preferences", (t) => {
  const before = { ...viewPrefs.current };
  t.after(() => viewPrefs.update({ taskNotices: before.taskNotices, capacityPanel: before.capacityPanel }));
  /** Whether the switch for a label is on, as rendered by SettingToggle (a Radix switch named by its visible label). */
  const on = (html, label) => checkControl(html, label)?.checked;
  viewPrefs.update({ taskNotices: false, capacityPanel: true });
  let html = renderToStaticMarkup(createElement(AppearanceTab, { ctx: {} }));
  assert.equal(on(html, "Task notifications"), false);
  assert.equal(on(html, "Capacity panel"), true);
  viewPrefs.update({ taskNotices: true, capacityPanel: false });
  html = renderToStaticMarkup(createElement(AppearanceTab, { ctx: {} }));
  assert.equal(on(html, "Task notifications"), true);
  assert.equal(on(html, "Capacity panel"), false);
});

test("terminal preview renders saved fonts, size, and line height; the menu includes every common palette", () => {
  const original = globalThis.localStorage;
  const store = new MemoryStore();
  globalThis.localStorage = store;
  try {
    for (const fontFamily of [...FONT_CHOICES.map((font) => font.value), "serif"]) {
      store.setItem(APPEARANCE_KEY, JSON.stringify(normalizeAppearance({ fontFamily, fontSize: 19, lineHeight: 1.35, theme: "nord" })));
      const html = renderToStaticMarkup(createElement(TerminalSettings));
      // Compare the preview's font with a standalone React style serialization (which escapes quoted names).
      const style = renderToStaticMarkup(createElement("div", { style: { fontFamily, fontSize: 19, lineHeight: 1.35 } }));
      const typography = /style="([^"]+)"/.exec(style)[1];
      assert.ok(html.includes(typography), fontFamily);
      for (const theme of THEME_CHOICES) assert.ok(html.includes(`<option value="${theme.id}"`), theme.label);
      assert.ok(html.includes('value="nord" selected=""'), "saved theme stays selected");
      assert.equal(html.includes('aria-label="Custom terminal font family"'), fontFamily === "serif");
    }
  } finally {
    if (original === undefined) delete globalThis.localStorage;
    else globalThis.localStorage = original;
  }
});

test("the walkthrough's theme picker reads the one appearance store, so Settings and the tour never disagree", async () => {
  const { appearancePrefs } = await import("../dist/renderer/theme/appearance-prefs.js");
  const { CardStepContent } = await import("../dist/renderer/walkthrough/Walkthrough.js");
  const { FakeBridge } = await import("./fake-bridge.mjs");
  const render = () => renderToStaticMarkup(createElement(CardStepContent, {
    step: "welcome", bridge: new FakeBridge(), state: { phase: "ready", projects: [], tasks: [], subscriptionActive: true },
  }));
  const chosen = (html) => /aria-label="Appearance"[^>]*>(.*?)<\/div>/.exec(html)[1].match(/aria-checked="true"[^>]*><span class="ui-segmented-label">(\w+)</)[1];
  const before = appearancePrefs.current.theme;
  try {
    appearancePrefs.update({ theme: "dark" });
    assert.equal(chosen(render()), "Dark");
    appearancePrefs.update({ theme: "light" });
    assert.equal(chosen(render()), "Light");
  } finally {
    appearancePrefs.update({ theme: before });
  }
});
