// KAI-161: Mac <-> phone Appearance sync and "Separate appearance on this phone".
import assert from "node:assert/strict";
import { test } from "node:test";
import { AppearanceStore } from "../dist/renderer/theme/appearance-prefs.js";
import { ViewPrefsStore } from "../dist/renderer/shell/view-prefs.js";
import { BackgroundStore, backgroundPrefs } from "../dist/renderer/theme/background-theme.js";
import { HighlightStore, highlightPrefs } from "../dist/renderer/theme/highlight-color.js";
import { phoneSettingsPort } from "../dist/renderer/mobile/device-settings.js";
import { DEFAULT_APPEARANCE, normalizeAppearance } from "../dist/renderer/terminal-appearance.js";
import {
  AppearanceSyncController,
  SeparateThemeStore,
  migrateLegacyMobileTheme,
  readAppearanceSnapshot,
} from "../dist/renderer/theme/appearance-sync.js";

function memoryStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (k) => (map.has(k) ? map.get(k) : null),
    setItem: (k, v) => { map.set(k, String(v)); },
    removeItem: (k) => { map.delete(k); },
    raw: map,
  };
}

function fakeStores(storage) {
  const background = new BackgroundStore(storage, null, null);
  let terminal = normalizeAppearance(DEFAULT_APPEARANCE);
  const termListeners = new Set();
  return {
    appearance: new AppearanceStore(storage, null),
    background,
    highlight: new HighlightStore(storage, null, background),
    view: new ViewPrefsStore(storage),
    terminal: {
      read: () => terminal,
      write: (next) => {
        terminal = normalizeAppearance(next);
        for (const l of [...termListeners]) l(terminal);
        return terminal;
      },
      subscribe: (l) => {
        termListeners.add(l);
        return { dispose: () => { termListeners.delete(l); } };
      },
    },
  };
}

function fakeDaemon(initialSettings = {}) {
  const settings = {
    "appearance.theme": "system",
    "appearance.accent": "vibrant",
    "appearance.opaque": false,
    "appearance.background": null,
    "appearance.highlight": null,
    "appearance.terminal": null,
    "appearance.view_style": "custom",
    "appearance.task_layout": "maximal",
    "appearance.task_view": "maximal",
    "appearance.supervise_panes": "maximal",
    "appearance.task_notices": true,
    "appearance.capacity_panel": false,
    ...initialSettings,
  };
  const listeners = new Set();
  const updates = [];
  const bridge = {
    ksp: {
      call: async (type, body) => {
        if (type === "settings.get") return { settings: structuredClone(settings), malformed: false };
        if (type === "settings.update") {
          updates.push(structuredClone(body.changes));
          for (const [k, v] of Object.entries(body.changes)) {
            if (v === null) settings[k] = null;
            else settings[k] = structuredClone(v);
          }
          const view = { settings: structuredClone(settings), malformed: false };
          for (const l of [...listeners]) l({ kind: "event", load_id: "l1", event: { type: "settings.changed", body: view } });
          return view;
        }
        throw new Error(`unexpected ${type}`);
      },
      onEvent: (l) => { listeners.add(l); return () => { listeners.delete(l); }; },
    },
  };
  return { bridge, settings, updates };
}

const settle = () => new Promise((r) => setTimeout(r, 10));

async function pair(initialSettings, mobileOptions = {}) {
  const daemon = fakeDaemon(initialSettings);
  const desktopStorage = memoryStorage({ "kairos.appearance.syncedOnce": "1" });
  const mobileStorage = memoryStorage();
  const desktopStores = fakeStores(desktopStorage);
  const mobileStores = fakeStores(mobileStorage);
  const separate = new SeparateThemeStore(mobileStorage);
  const desktop = new AppearanceSyncController({ bridge: daemon.bridge, role: "desktop", stores: desktopStores, storage: desktopStorage, debounceMs: 0 });
  const mobile = new AppearanceSyncController({ bridge: daemon.bridge, role: "mobile", stores: mobileStores, storage: mobileStorage, separateStore: separate, debounceMs: 0, ...mobileOptions });
  await desktop.start();
  await mobile.start();
  return { daemon, desktopStores, mobileStores, separate, dispose: () => { desktop.dispose(); mobile.dispose(); } };
}

test("a late echo of an earlier push does not undo a newer change that waits to be pushed", async () => {
  const daemon = fakeDaemon();
  // kairosd's settings.changed reaches the client a moment after the write returns.
  const bridge = { ksp: { ...daemon.bridge.ksp, onEvent: (l) => daemon.bridge.ksp.onEvent((e) => { setTimeout(() => l(e), 15); }) } };
  const storage = memoryStorage({ "kairos.appearance.syncedOnce": "1" });
  const stores = fakeStores(storage);
  const controller = new AppearanceSyncController({ bridge, role: "desktop", stores, storage, debounceMs: 40 });
  await controller.start();
  stores.background.update({ preset: "slate" });
  await new Promise((r) => setTimeout(r, 45)); // slate is pushed; its echo is on the way
  stores.background.update({ preset: "midnight" }); // waits 40 ms to be pushed; slate's echo lands first
  await new Promise((r) => setTimeout(r, 90));
  assert.equal(stores.background.current.preset, "midnight", "the newer choice stays");
  assert.equal(daemon.settings["appearance.background"].preset, "midnight", "and reaches kairosd");
  controller.dispose();
});

test("another device's change to a different setting is kept, whether this one's change waits or is on its way", async () => {
  for (const debounceMs of [40, 0]) {
    const daemon = fakeDaemon();
    const gate = { release: () => {} };
    const held = new Promise((resolve) => { gate.release = resolve; });
    const bridge = { ksp: { ...daemon.bridge.ksp, call: async (type, body) => { if (type === "settings.update") await held; return daemon.bridge.ksp.call(type, body); } } };
    const storage = memoryStorage({ "kairos.appearance.syncedOnce": "1" });
    const stores = fakeStores(storage);
    const controller = new AppearanceSyncController({ bridge, role: "desktop", stores, storage, debounceMs });
    await controller.start();
    stores.background.update({ preset: "slate" });
    await daemon.bridge.ksp.call("settings.update", { changes: { "appearance.theme": "dark" } }); // the phone
    assert.equal(stores.appearance.current.theme, "dark", "the phone's change shows at once");
    assert.equal(stores.background.current.preset, "slate", "and this device's stays");
    stores.view.update({ capacityPanel: true }); // one more, while the first may be on its way
    gate.release();
    await new Promise((r) => setTimeout(r, 100));
    assert.equal(daemon.settings["appearance.theme"], "dark", "nothing writes the old theme back");
    assert.equal(daemon.settings["appearance.background"].preset, "slate");
    assert.equal(daemon.settings["appearance.capacity_panel"], true, "a change made meanwhile is pushed too");
    controller.dispose();
  }
});

test("the phone reports its own Background and Highlight changes (Separate appearance), as the rest", () => {
  let calls = 0;
  const off = phoneSettingsPort.subscribe(() => { calls += 1; });
  backgroundPrefs.update({ preset: "sage" });
  highlightPrefs.update({ preset: "teal" });
  off();
  backgroundPrefs.update({ preset: "neutral" });
  highlightPrefs.update({ preset: "indigo" });
  assert.ok(calls >= 2, `notified ${calls} times`);
});

test("the phone follows the Mac's appearance on connect and on live settings.changed events", async () => {
  const { daemon, desktopStores, mobileStores, dispose } = await pair({
    "appearance.theme": "dark",
    "appearance.terminal": { ...DEFAULT_APPEARANCE, theme: "dracula", fontFamily: '"JetBrains Mono", Menlo, monospace', fontSize: 15 },
    "appearance.capacity_panel": true,
  });

  const snap = readAppearanceSnapshot(mobileStores);
  assert.equal(snap.theme, "dark");
  assert.equal(snap.terminal.theme, "dracula");
  assert.equal(snap.terminal.fontFamily, '"JetBrains Mono", Menlo, monospace');
  assert.equal(snap.capacityPanel, true);
  assert.equal(snap.taskNotices, true);

  // A change on the Mac reaches the phone without the phone writing it back.
  const updatesBefore = daemon.updates.length;
  desktopStores.appearance.update({ theme: "light" });
  desktopStores.view.update({ taskNotices: false });
  await settle();
  assert.equal(mobileStores.appearance.current.theme, "light");
  assert.equal(mobileStores.view.current.taskNotices, false);
  assert.equal(daemon.updates.length, updatesBefore + 2, "only the Mac's two changes were written");

  // A phone with Operate access changes the Mac too: the queue, the background, and the highlight.
  mobileStores.view.update({ capacityPanel: false });
  mobileStores.background.update({ preset: "slate" });
  mobileStores.highlight.update({ preset: "green" });
  await settle();
  assert.equal(desktopStores.view.current.capacityPanel, false);
  assert.equal(desktopStores.background.current.preset, "slate");
  assert.equal(desktopStores.highlight.current.preset, "green");

  // Keys for options the app no longer offers are neither read nor written.
  assert.ok(daemon.updates.every((changes) => Object.keys(changes).every((key) => ["appearance.theme", "appearance.background", "appearance.highlight", "appearance.terminal", "appearance.task_notices", "appearance.capacity_panel"].includes(key))));
  assert.equal(daemon.settings["appearance.accent"], "vibrant");
  dispose();
});

test("Separate appearance on this phone keeps the phone's changes local and restores them when turned on again", async () => {
  const { daemon, desktopStores, mobileStores, separate, dispose } = await pair({ "appearance.theme": "dark" });
  assert.equal(mobileStores.appearance.current.theme, "dark");

  // On: the phone's changes never reach kairosd.
  separate.set(true);
  const updatesBefore = daemon.updates.length;
  mobileStores.appearance.update({ theme: "light" });
  mobileStores.view.update({ capacityPanel: true });
  await settle();
  assert.equal(daemon.updates.length, updatesBefore, "a separate phone never changes the Mac's settings");
  assert.equal(desktopStores.appearance.current.theme, "dark");
  assert.equal(desktopStores.view.current.capacityPanel, false);

  // The Mac's changes do not overwrite the phone's own appearance.
  desktopStores.view.update({ taskNotices: false });
  await settle();
  assert.equal(mobileStores.appearance.current.theme, "light");
  assert.equal(mobileStores.view.current.taskNotices, true);

  // Off: the phone matches the Mac again at once.
  separate.set(false);
  await settle();
  assert.equal(mobileStores.appearance.current.theme, "dark");
  assert.equal(mobileStores.view.current.capacityPanel, false);
  assert.equal(mobileStores.view.current.taskNotices, false);

  // On again: the phone's saved appearance comes back.
  separate.set(true);
  assert.equal(mobileStores.appearance.current.theme, "light");
  assert.equal(mobileStores.view.current.capacityPanel, true);
  dispose();
});

test("on the Mac's first sync, its own appearance seeds kairosd instead of being replaced by the defaults", async () => {
  const daemon = fakeDaemon(); // all defaults
  const desktopStorage = memoryStorage({ "kairos.appearance": "dark" });
  const desktopStores = fakeStores(desktopStorage);
  desktopStores.view.update({ capacityPanel: true });
  const desktop = new AppearanceSyncController({ bridge: daemon.bridge, role: "desktop", stores: desktopStores, storage: desktopStorage, debounceMs: 0 });
  await desktop.start();
  await settle();
  assert.equal(desktopStores.appearance.current.theme, "dark");
  assert.equal(daemon.settings["appearance.theme"], "dark");
  assert.equal(daemon.settings["appearance.capacity_panel"], true);
  desktop.dispose();
});

test("a phone without Operate access follows the Mac without writing back, and the old kairos.theme key migrates once", async () => {
  const store = memoryStorage({ "kairos.theme": "light" });
  migrateLegacyMobileTheme(store);
  assert.equal(store.getItem("kairos.appearance"), "light");

  const daemon = fakeDaemon({ "appearance.theme": "dark" });
  const mobileStores = fakeStores(store);
  const mobile = new AppearanceSyncController({ bridge: daemon.bridge, role: "mobile", stores: mobileStores, storage: store, canWrite: () => false, debounceMs: 0 });
  await mobile.start();
  assert.equal(mobileStores.appearance.current.theme, "dark");
  mobileStores.appearance.update({ theme: "light" });
  await settle();
  assert.equal(daemon.updates.length, 0, "an observe phone never calls settings.update");
  mobile.dispose();
});
