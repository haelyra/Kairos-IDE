// KAI-127 lane 2: Settings › General. The About rows from kairosd's hello, the shortcut rows from
// the command registry, the paths Diagnostics shows, and the tab's render in Focus Queue's order.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { KAIROSD_LOG_PATH, KAIROS_RELEASE_VERSION, KAIROS_SOURCE_VERSION, SETTINGS_FILE_PATH, aboutRows, appVersionLabel, releaseVersion, shortcutGroups } from "../dist/renderer/settings/general-model.js";
import { RESERVED_SHORTCUTS } from "../dist/renderer/commands/keyboard.js";
import { GeneralTab } from "../dist/renderer/settings/sections/GeneralTab.js";
import { ListModel } from "../dist/renderer/load.js";
import { viewPrefs } from "../dist/renderer/shell/view-prefs.js";
import { capital, THIS_HOST } from "@kairos/domain/host";

const json = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));

test("the source version matches the app's package and bundle", () => {
  assert.equal(KAIROS_SOURCE_VERSION, json("../package.json").version);
  assert.equal(KAIROS_SOURCE_VERSION, json("../src-tauri/tauri.conf.json").version);
});

test("About shows the release version package-mac stamps, and marks any other build", () => {
  assert.equal(KAIROS_RELEASE_VERSION, null, "node tests run outside a package-mac build");
  assert.equal(releaseVersion("0.0.40"), "0.0.40");
  assert.equal(releaseVersion(" 1.2.3-rc.1 "), "1.2.3-rc.1");
  for (const value of [undefined, null, 40, "", "  ", "latest", "1.2", "0.0.40; rm"]) assert.equal(releaseVersion(value), null, String(value));
  assert.equal(appVersionLabel("0.0.40"), "0.0.40");
  assert.equal(appVersionLabel(null), `${KAIROS_SOURCE_VERSION}, development build`);
  assert.deepEqual(aboutRows(null)[0], { label: "Kairos", value: `${KAIROS_SOURCE_VERSION}, development build` });
});

test("About rows: the app version, then what kairosd's hello reports", () => {
  assert.deepEqual(aboutRows(null, "1.2.3"), [{ label: "Kairos", value: "1.2.3" }, { label: "Kairos service", value: "Checking…" }]);
  const ready = aboutRows({
    state: "ready", remediation: null, startedBy: "launchd",
    hello: { protocol: { major: 1, minor: 4 }, daemon_epoch: 17, daemon_state: "ready", capabilities: ["subscribe", "pty"] },
  }, "0.0.0");
  assert.deepEqual(ready, [
    { label: "Kairos", value: "0.0.0" },
    { label: "Kairos service", value: "Running, started by launchd" },
    { label: "Protocol", value: "KSP 1.4" },
    { label: "Service epoch", value: "17" },
    { label: "Capabilities", value: "subscribe, pty" },
  ]);
  const failed = aboutRows({ state: "failed", remediation: "kairosd is not running." });
  assert.deepEqual(failed.slice(1), [{ label: "Kairos service", value: "Failed" }, { label: "Problem", value: "kairosd is not running." }]);
  // A hello with odd fields shows only what parses.
  const odd = aboutRows({ state: "ready", remediation: null, hello: { protocol: "x", daemon_epoch: { n: 1 }, capabilities: "all" } });
  assert.deepEqual(odd.map((r) => r.label), ["Kairos", "Kairos service"]);
});

test("every reserved shortcut is listed once, grouped, with a detail line", () => {
  const groups = shortcutGroups("mac", true);
  const registry = groups.slice(0, -1).flatMap((g) => g.rows);
  assert.deepEqual(registry.map((r) => r.id).sort(), Object.keys(RESERVED_SHORTCUTS).sort());
  // KAI-231: the Process view's shortcut is listed only with Experimental on.
  assert.deepEqual(shortcutGroups("mac").flatMap((g) => g.rows).filter((r) => r.id === "process.open"), []);
  for (const row of registry) assert.notEqual(row.detail, "", row.id);
  assert.deepEqual(groups.map((g) => g.title), ["General", "Layout", "Task", "View", "In a focused panel"]);
  const keys = Object.fromEntries(registry.map((r) => [r.id, r.keys]));
  assert.equal(keys["palette.toggle"], "⌘K");
  assert.equal(keys["task.new"], "⇧⌘N");
  assert.equal(keys["process.open"], "⇧⌘D");
  // Elsewhere the primary modifier is Ctrl, and Mac-only panel keys drop out.
  const other = shortcutGroups("other");
  assert.equal(other[0].rows[0].keys, "Ctrl+K");
  assert.ok(!other.at(-1).rows.some((r) => r.id === "terminal.copy" || r.id === "status.wrong"));
});

test("Diagnostics points at kairosd's settings.json and log", () => {
  assert.equal(SETTINGS_FILE_PATH, "~/Library/Application Support/Kairos/settings.json");
  assert.equal(KAIROSD_LOG_PATH, "~/Library/Application Support/Kairos/logs/kairosd.log");
});

function fakeCtx(overrides = {}) {
  const bridge = { daemon: { status: () => new Promise(() => {}) }, ksp: { call: () => new Promise(() => {}) } };
  const model = new ListModel(bridge);
  return {
    bridge, model,
    intents: { openAgent() {}, openDocument() {}, openFiles() {}, setMode() {}, openDevelopment() {} },
    settings: null, malformed: false, disabled: true,
    change() {}, openAnalytics() {}, close() {},
    ...overrides,
  };
}

test("the tab puts what people change first and the build's facts last", () => {
  const html = renderToStaticMarkup(createElement(GeneralTab, { ctx: fakeCtx() }));
  const order = ["Notifications", "Idle agents", `${capital(THIS_HOST)} restarts`, "Projects", "Keyboard shortcuts", "Experimental", "Reports", "About", "Updates", "Version", "Diagnostics"];
  let at = -1;
  for (const title of order) {
    const next = html.indexOf(`aria-label="${title}"`) >= 0 ? html.indexOf(`aria-label="${title}"`) : html.indexOf(`>${title}<`);
    assert.ok(next > at, `${title} follows the previous card`);
    at = next;
  }
  for (const text of ["Token analytics", "Copy path", "settings.json", "kairosd.log", "New project…", "Send device notifications"]) {
    assert.ok(html.includes(text), text);
  }
  assert.match(html, /<kbd data-slot="kbd"[^>]*>(⌘|Ctrl\+)K<\/kbd>/, "shortcuts show as keys, in this platform's notation");
  assert.ok(!html.includes("global hotkeys"), "the Shortcuts detail is one sentence about what the keys do");
  assert.equal((html.match(/New project…/g) ?? []).length, 1, "one control adds a project");
  // KAI-231 moved Capacity and scheduling to Appearance.
  for (const gone of ["Capacity and scheduling", "Markdown files", "Bulletin board", "Weekly data cleanup", "Connector diagnostics", "Program Log window", "Terminal app"]) {
    assert.ok(!html.includes(gone), gone);
  }
  // Panes per page is set in the View menu only: one place for each setting.
  assert.ok(!html.includes("Agent panes per page"), "no second panes control");
});

test("with no projects, Projects says how to start", () => {
  const html = renderToStaticMarkup(createElement(GeneralTab, { ctx: fakeCtx() }));
  assert.ok(html.includes("Add a project to organize tasks by repository."));
});

test("Projects shows the queue's project with its task IDs and the open buttons", () => {
  const ctx = fakeCtx();
  ctx.model.patch({
    projects: [{ project_id: "p1", name: "Kairos", task_prefix: "KAI" }, { project_id: "p2", name: "Other", task_prefix: null }],
    selectedProjectId: "p1",
  });
  const html = renderToStaticMarkup(createElement(GeneralTab, { ctx }));
  assert.ok(html.includes('aria-label="Project: Kairos"'));
  assert.ok(html.includes("Task IDs: KAI-###"));
  assert.ok(html.includes("Active in the queue"));
  assert.ok(html.includes("Project folder: loading…"));
  for (const button of [">Files<", ">Plan<", ">Memory<", ">Repository<", ">New project…<"]) assert.ok(html.includes(button), button);
});

test("KAI-231: the Process view button shows only with Show experimental features on", (t) => {
  const ctx = fakeCtx();
  ctx.model.patch({ projects: [{ project_id: "p1", name: "Kairos", task_prefix: "KAI" }], selectedProjectId: "p1" });
  const before = viewPrefs.current.experimental;
  t.after(() => viewPrefs.update({ experimental: before }));
  viewPrefs.update({ experimental: false });
  let html = renderToStaticMarkup(createElement(GeneralTab, { ctx }));
  assert.ok(html.includes("Show experimental features"));
  const card = /<section class="settings-card" aria-label="Experimental">(.*?)<\/section>/s.exec(html)?.[1] ?? "";
  assert.ok(card.includes("Features still being built: Queue chat, the Process view, the project map, agent contracts and scopes."), "one line says what it covers");
  assert.equal((card.match(/the Process view/g) ?? []).length, 1, "and the switch does not repeat it");
  assert.ok(!html.includes(">Process view<"), "hidden while off");
  assert.ok(!html.includes("Open Process view"), "nor its shortcut row");
  viewPrefs.update({ experimental: true });
  html = renderToStaticMarkup(createElement(GeneralTab, { ctx }));
  assert.ok(html.includes(">Process view<"), "shown while on");
  assert.ok(html.includes(">Open Process view<"), "with its shortcut row");
});

test("KAI-231: Notifications renders Task notices auto-clear controls and preserves custom durations", () => {
  const html = renderToStaticMarkup(createElement(GeneralTab, {
    ctx: fakeCtx({ settings: { "notify.auto_clear.minutes": 90, "notify.auto_clear.enabled": true, "notify.auto_clear.require_viewed": true } }),
  }));
  for (const text of ["Task notices", "Auto-clear task notices", "Clear after", "3 days", "90 min", "Wait until task is viewed"]) {
    assert.ok(html.includes(text), text);
  }
});

test("KAI-317: General offers one daily database backup, off unless the setting is on", () => {
  const card = (settings) => { const html = renderToStaticMarkup(createElement(GeneralTab, { ctx: fakeCtx({ settings }) })); const at = html.indexOf('aria-label="Database backup"'); return at < 0 ? "" : html.slice(at, html.indexOf("</section>", at)); };
  assert.match(card({}), />Keep a daily backup</);
  assert.match(card({}), /role="switch" aria-checked="false"/);
  assert.match(card({ "backups.enabled": true }), /role="switch" aria-checked="true"/);
});
