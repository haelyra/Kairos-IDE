// KAI-127 lane 1: Focus Queue's Settings page shell (tab memory, tabs, header), the
// Agents and Automation tabs (once Agent Configs and Harness Configs), the launch sheets' remembered state (KAI-184: no Default
// agent), the core agents' concrete model pickers (no "Default · …" choice), and the ⌘, Settings command.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  DEFAULT_SETTINGS_TAB, readSettingsTab, saveSettingsTab, SETTINGS_TAB_KEY, SETTINGS_TABS,
} from "../dist/renderer/settings/model.js";
import { SettingsPage } from "../dist/renderer/settings/SettingsPage.js";
import { AgentConfigsTab } from "../dist/renderer/settings/sections/AgentConfigsTab.js";
import { HarnessTab } from "../dist/renderer/settings/sections/HarnessTab.js";
import {
  coreModelChoices, coreModelPatch, coreStartEffort, extractionFallback, placementFallback,
} from "../dist/renderer/settings/harness-core-agents.js";
import { NewAgentForm } from "../dist/renderer/queue/Sheets.js";
import { placedLaunchBody, profilePlan, rememberChoices, rememberedChoices, rememberedProfile, rememberProfile } from "../dist/renderer/launch-options.js";
import { sessionCreateBody } from "../dist/renderer/queue/placements.js";
import { appCommands, IDLE_CONTEXT } from "../dist/renderer/commands/app-commands.js";
import { RESERVED_SHORTCUTS, formatShortcut, matches } from "../dist/renderer/commands/keyboard.js";
import { FakeBridge, taskView } from "./fake-bridge.mjs";
import { MemoryStore } from "./workbench-fakes.mjs";
import { viewPrefs } from "../dist/renderer/shell/view-prefs.js";
import { agentChipItems, menuSection } from "./sheet-frame.mjs";

/** Runs `fn` with globalThis.localStorage swapped for `store`, as the launch-options tests do. */
async function withStorage(store, fn) {
  const saved = globalThis.localStorage;
  globalThis.localStorage = store;
  try { return await fn(); } finally { globalThis.localStorage = saved; }
}
const throwing = { getItem() { throw new Error("denied"); }, setItem() { throw new Error("full"); }, removeItem() { throw new Error("denied"); } };
const listModel = (over = {}) => ({ current: { projects: [], selectedProjectId: null, ...over }, subscribe: () => () => {} });
const ctxFor = (over = {}) => ({
  bridge: new FakeBridge(), model: listModel(), intents: {}, settings: null, malformed: false, disabled: true,
  change() {}, openAnalytics() {}, close() {}, ...over,
});

// ------------------------------------------------------------------ tab memory and the tab bar

test("the remembered tab parses back; anything else, or a failing storage, opens General", () => {
  assert.deepEqual([...SETTINGS_TABS], ["general", "agents", "appearance", "devices", "harness"], "General first, as Settings opens on it; Devices before Automation");
  assert.equal(DEFAULT_SETTINGS_TAB, "general");
  const store = new MemoryStore();
  assert.equal(readSettingsTab(store), "general", "missing");
  saveSettingsTab(store, "harness");
  assert.equal(store.getItem(SETTINGS_TAB_KEY), "harness");
  assert.equal(readSettingsTab(store), "harness");
  for (const bad of ["Harness", "", "settings", "{}", "agents "]) assert.equal(readSettingsTab(new MemoryStore({ [SETTINGS_TAB_KEY]: bad })), "general", `malformed ${JSON.stringify(bad)}`);
  assert.equal(readSettingsTab(throwing), "general");
  assert.equal(readSettingsTab(null), "general");
  assert.doesNotThrow(() => saveSettingsTab(throwing, "agents"));
  assert.doesNotThrow(() => saveSettingsTab(null, "agents"));
});

test("the page: back chevron, Settings, a status line, and five text tabs with the remembered one selected", async () => {
  const html = await withStorage(new MemoryStore({ [SETTINGS_TAB_KEY]: "agents" }), () =>
    renderToStaticMarkup(createElement(SettingsPage, { bridge: new FakeBridge(), model: listModel(), intents: {}, onClose() {} })));
  assert.match(html, /aria-label="Back to the workbench"/);
  assert.match(html, /<h1 class="ui-page-title">Settings<\/h1>/);
  assert.match(html, /class="settings-status" role="status"/);
  assert.doesNotMatch(html, /settings-app/, "no app name beside the title: the window already says Kairos");
  const tabs = [...html.matchAll(/<button[^>]*role="tab"[^>]*>(.*?)<\/button>/g)];
  assert.deepEqual(tabs.map((m) => m[1].replace(/<[^>]+>/g, "")), ["General", "Agents", "Appearance", "Devices", "Automation"]);
  for (const [tab] of tabs) {
    assert.match(tab, /data-slot="tab"/, "each tab is a design-system Tab (Radix: arrow keys, one tab stop)");
    assert.doesNotMatch(tab, /<svg/, "words, not icons");
  }
  assert.match(tabs[1][0], /aria-selected="true"/);
  assert.match(tabs[0][0], /aria-selected="false"/);
  assert.match(tabs[1][0], /title="Sign-in, permissions, and how the agents you launch behave"/, "help on hover");
  const tabId = /id="([^"]+)"/.exec(tabs[1][0])[1];
  const panels = [...html.matchAll(/<div[^>]*role="tabpanel"[^>]*>/g)].map((m) => m[0]).filter((tag) => !tag.includes('hidden=""'));
  assert.equal(panels.length, 1, "only the chosen tab's panel shows");
  assert.match(panels[0], new RegExp(`aria-labelledby="${tabId}"`), "the panel is named by its tab");
  assert.match(tabs[1][0], new RegExp(`aria-controls="${/id="([^"]+)"/.exec(panels[0])[1]}"`), "the tab controls its panel");
});

// ------------------------------------------------------------------ Agents

test("Agents has Sign-in and Permissions, and says Kairos adds no sandbox of its own", () => {
  const html = renderToStaticMarkup(createElement(AgentConfigsTab, { ctx: ctxFor({ settings: { "permissions.claude": "bypass" }, disabled: false }) }));
  const titles = [...html.matchAll(/<h3>(.*?)<\/h3>/g)].map((m) => m[1]);
  assert.deepEqual(titles, ["Sign-in", "Permissions"]);
  assert.match(html, /Agents run through each provider&#x27;s own CLI and your subscription/);
  assert.match(html, /aria-label="Claude permissions"[^>]*>(?:(?!<\/select>).)*<option value="bypass" selected="">/s);
  assert.match(html, /--dangerously-skip-permissions/, "the chosen mode's flags show under the provider");
  assert.match(html, /These are each provider&#x27;s own modes, and provider and organization policies still apply\. Kairos adds no sandbox of its own\./, "no control or wording implies that Kairos confines agents");
  assert.doesNotMatch(html, /Sign out|beta tracker|Agent lifecycle|Decisions/);
});

// ------------------------------------------------------------------ Automation

/** A section's markup by its title (SettingsSection labels its <section> with the title). */
const sectionOf = (html, title) => {
  const m = new RegExp(`<section class="settings-card" aria-label="${title}">(.*?)</section>`, "s").exec(html);
  assert.ok(m !== null, `section ${title}`);
  return m[1];
};

test("Automation keeps Focus Queue's order, has no Default agent, and shows unset pickers as the concrete model they run", (t) => {
  const before = viewPrefs.current.experimental;
  t.after(() => viewPrefs.update({ experimental: before }));
  const render = () => renderToStaticMarkup(createElement(HarnessTab, { ctx: ctxFor({ settings: { "placement.provider": "claude", "placement.effort": "high", "capture.enabled": true }, disabled: false }) }));
  const titlesOf = (html) => [...html.matchAll(/<h3>(.*?)<\/h3>/g)].map((m) => m[1]);
  // KAI-184: no Default agent section; Core agents heads the tab.
  // KAI-295 (the maintainer, 2026-12-18): the task cleaner is at the very top. KAI-152 (2026-12-16): the
  // fallback order heads the core agents; it serves every section below.
  // KAI-231: Queue chat's own controls show only with Experimental on. A switch for work that runs in
  // the background stays: the development steward always, the Orchestrator while Watch agents is on.
  viewPrefs.update({ experimental: false });
  const html = render();
  assert.deepEqual(titlesOf(html), ["Task cleaner", "Provider order", "Task placement agent", "Agent status", "Memory", "Development steward", "Structured output", "Prompt history", "Built-in agent prompts"]);
  const settingsPart = html.slice(0, html.indexOf('aria-label="Built-in agent prompts"'));
  assert.doesNotMatch(settingsPart, /Queue chat|QChat|Orchestrator|Agent contracts|Open Process view/, "no Queue chat and no contracts not in use, not even in the intro");
  const watching = renderToStaticMarkup(createElement(HarnessTab, { ctx: ctxFor({ settings: { "qchat.orchestrator.watch": true }, disabled: false }) }));
  assert.ok(titlesOf(watching).includes("Orchestrator"), "Watch agents on: its switch shows with Experimental off");
  assert.ok(!titlesOf(watching).includes("App assistant"), "the rest of Queue chat stays hidden");
  // KAI-316: Scopes is experimental and off by default; switched on, it shows with Experimental off too.
  assert.ok(!titlesOf(html).includes("Scopes"), "hidden while off and Experimental is off");
  const scoped = renderToStaticMarkup(createElement(HarnessTab, { ctx: ctxFor({ settings: { "scopes.enabled": true, "scopes.max_depth": 2, "scopes.auto_structure": "auto" }, disabled: false }) }));
  assert.match(sectionOf(scoped, "Scopes"), /role="switch" aria-checked="true"/);
  assert.doesNotMatch(sectionOf(scoped, "Scopes"), /Levels|max_depth/, "kairosd reads each project's own levels, so the global setting has no control");
  assert.match(sectionOf(scoped, "Scopes"), /aria-label="Restructure scopes"[\s\S]*?data-state="on"[^>]*>(?:<[^>]*>)*Auto</, "Restructure shows the saved mode");
  assert.ok(html.indexOf("Core agents") < html.indexOf("Provider order"), "the group heading comes first");
  assert.doesNotMatch(html, /Default agent|Default ·|Provider default|<option value="">Default/, "no blank Default model or effort choice anywhere");
  const placement = sectionOf(html, "Task placement agent");
  assert.match(placement, /<label[^>]*>Claude model<\/label>[\s\S]*?<select[^>]*>(?:(?!<\/select>).)*<option value="haiku" selected="">Haiku \(latest\)<\/option>/s);
  assert.match(placement, /<label[^>]*>Effort<\/label>[\s\S]*?<select[^>]*>(?:(?!<\/select>).)*<option value="high" selected="">high<\/option>/s);
  assert.doesNotMatch(html, /<select[^>]*aria-label="Claude [a-z ]*(model|effort)"/, "the model pickers are named by their visible labels");
  const memory = sectionOf(html, "Memory");
  assert.match(memory, />Memory model<\/label>[\s\S]*?<option value="" selected="">Follow task placement \(Claude\)<\/option>/);
  assert.match(memory, /<label[^>]*>Effort<\/label>[\s\S]*?<select[^>]*>(?:(?!<\/select>).)*<option value="high" selected="">high<\/option>/s, "the memory model falls back to the placement effort");
  assert.doesNotMatch(html, />[^<]*(data placement|extraction)[^<]*</i, "memory, not data placement or extraction, in every visible text");
  assert.match(html, /The instructions Kairos&#x27;s own agents run with, read-only/);

  // KAI-255: the report format is opt-in, so an absent setting reads as off.
  assert.match(sectionOf(html, "Structured output"), /role="switch" aria-checked="false"/);
  const structured = renderToStaticMarkup(createElement(HarnessTab, { ctx: ctxFor({ settings: { "output.structured": true }, disabled: false }) }));
  assert.match(sectionOf(structured, "Structured output"), /role="switch" aria-checked="true"/);
  assert.match(html, /Not available in Kairos/);
  assert.match(html, /aria-label="Open task placement prompt"/);
  // KAI-152 (the maintainer, 2026-12-11): Task matching replaces "no confidence threshold here". On 2026-12-16 One pick at 60% became the default.
  assert.match(html, /aria-label="Task matching strategy"[^>]*>(?:(?!<\/select>).)*<option value="strict" [^>]*selected="">/s);

  viewPrefs.update({ experimental: true });
  // kairosd always sends scopes.enabled (false by default); a Kairos too old to know it shows no Scopes.
  const all = renderToStaticMarkup(createElement(HarnessTab, { ctx: ctxFor({ settings: { "placement.provider": "claude", "placement.effort": "high", "capture.enabled": true, "scopes.enabled": false }, disabled: false }) }));
  assert.ok(!titlesOf(render()).includes("Scopes"), "a Kairos that does not know the setting shows no Scopes");
  // KAI-130 QChat port, KAI-154: Queue chat's two modes, the Orchestrator first, after Provider order.
  assert.deepEqual(titlesOf(all), ["Task cleaner", "Provider order", "Queue chat", "Orchestrator", "App assistant", "Task placement agent", "Agent status", "Memory", "Development steward", "Structured output", "Scopes", "Prompt history", "Agent contracts", "Built-in agent prompts"]);
  assert.match(sectionOf(all, "Scopes"), /role="switch" aria-checked="false"/, "KAI-316: off by default");
  const there = (settings) => titlesOf(renderToStaticMarkup(createElement(HarnessTab, { ctx: ctxFor({ settings, disabled: false, otherDevice: "Studio" }) })));
  assert.ok(!there({ "output.structured": false }).includes("Scopes"), "another device's Kairos from before KAI-316 has no Scopes");
  assert.ok(there({ "scopes.enabled": false }).includes("Scopes"), "one that knows it does");
  assert.match(sectionOf(all, "Development steward"), /role="switch" aria-checked="true"/, "an absent development.steward reads as on");
  assert.match(all, /Select a project in the queue to see its contracts\./);
  assert.doesNotMatch(all, /QChat/, "Queue chat, one name");
});

test("the core agents' fallbacks mirror kairosd: placement defaults, and extraction follows placement on the same provider", () => {
  assert.deepEqual(placementFallback(null), { provider: "claude", model: "haiku", effort: "low" });
  assert.deepEqual(placementFallback({ "placement.provider": "codex" }), { provider: "codex", model: "gpt-6-luna", effort: "low" });
  assert.deepEqual(extractionFallback({ "placement.provider": "claude", "placement.model": "sonnet", "placement.effort": "max" }), { provider: "claude", model: "sonnet", effort: "max" });
  assert.deepEqual(extractionFallback({ "placement.provider": "claude", "placement.model": "sonnet", "extraction.provider": "codex" }), { provider: "codex", model: "gpt-6-luna", effort: "low" }, "another provider uses its own defaults");
  assert.equal(coreStartEffort("claude", "haiku"), "low");
  assert.equal(coreStartEffort("copilot", "auto"), null, "Auto has no effort choice");
  assert.equal(coreStartEffort("copilot", "claude-sonnet-5.5"), "low");
  assert.deepEqual(coreModelPatch("placement", "copilot", "claude-sonnet-5.5", null, "auto"), { "placement.model": "claude-sonnet-5.5", "placement.effort": "low" }, "a Copilot model with efforts never runs the CLI's default effort");
  assert.deepEqual(coreModelPatch("placement", "copilot", "auto", "high", "auto"), { "placement.model": "auto", "placement.effort": null });
  assert.deepEqual(coreModelPatch("placement", "claude", "sonnet", null, "haiku"), { "placement.model": "sonnet" });
  assert.deepEqual(coreModelChoices("codex", ["gpt-6-luna", "my-model", null, ""]).map((c) => c.model), ["gpt-6-luna", "my-model"], "a saved model the list lacks still shows");
});

// ------------------------------------------------------------------ Launch state (KAI-184: no Default agent)

test("the launch state: Codex on its concrete start until a launch, then the last launch per provider; never a blank model", async () => {
  await withStorage(new MemoryStore(), () => {
    assert.equal(rememberedProfile(), "codex");
    assert.deepEqual(rememberedChoices("codex"), { model: "gpt-6.1-terra", effort: "medium", includePrompt: true, permissions: "" });
    assert.deepEqual(rememberedChoices("claude"), { model: "claude-opus-5-5", effort: "medium", includePrompt: true, permissions: "" });
    rememberProfile("claude");
    rememberChoices("claude", { model: "claude-sonnet-5-5", effort: "max", includePrompt: false, permissions: "bypass" });
    assert.equal(rememberedProfile(), "claude");
    assert.deepEqual(rememberedChoices("claude"), { model: "claude-sonnet-5-5", effort: "max", includePrompt: false, permissions: "" }, "permissions are never remembered");
  });
  // An old remembered "" (the removed CLI-default choice) or malformed state reads as the concrete start.
  await withStorage(new MemoryStore({ "kairos.launch.profile": "nope", "kairos.launch.claude.choices": JSON.stringify({ model: "", effort: "" }), "kairos.launch.codex.choices": "{not json" }), () => {
    assert.equal(rememberedProfile(), "codex");
    assert.deepEqual(rememberedChoices("claude"), { model: "claude-opus-5-5", effort: "medium", includePrompt: true, permissions: "" });
    assert.deepEqual(rememberedChoices("codex"), { model: "gpt-6.1-terra", effort: "medium", includePrompt: true, permissions: "" });
  });
  await withStorage(throwing, () => {
    assert.equal(rememberedChoices("kimi").model, "kimi-code/k3.1-pro");
    assert.doesNotThrow(() => { rememberProfile("kimi"); rememberChoices("kimi", rememberedChoices("kimi")); });
  });
});

test("switching providers keeps this form's prompt choice and delivers it through both creation paths", async () => {
  const store = new MemoryStore({
    "kairos.launch.claude.choices": JSON.stringify({ model: "claude-haiku-4-5", effort: "low", includePrompt: true }),
    "kairos.launch.codex.choices": JSON.stringify({ model: "gpt-5.6-luna", effort: "low", includePrompt: false }),
  });
  await withStorage(store, () => {
    const before = JSON.stringify([...store.map]);
    const choices = { ...rememberedChoices("codex"), includePrompt: rememberedChoices("claude").includePrompt };
    assert.equal(choices.includePrompt, true, "Codex's saved off switch must not override the checked form");
    const prompt = '- Verify the launch\nKeep both lines. 🐈';
    const plan = profilePlan("codex", choices, prompt);
    const dims = { cols: 80, rows: 24 };
    for (const body of [
      placedLaunchBody("command", "project", prompt, plan, dims),
      sessionCreateBody("command", "task", plan.provider, plan.options, dims),
    ]) {
      assert.deepEqual(body.provider_options.start_args, ["--", prompt]);
      assert.deepEqual(body.provider_options.argv, ["-m", "gpt-5.6-luna", "-c", 'model_reasoning_effort="low"']);
    }
    const off = { ...rememberedChoices("claude"), includePrompt: false };
    assert.equal(profilePlan("claude", off, prompt).options.start_args, undefined, "an unchecked form stays unchecked too");
    assert.equal(JSON.stringify([...store.map]), before, "switching never rewrites saved defaults");
  });
});

test("New Agent starts at the last launch's provider, model, and effort, with no Default model choice", async () => {
  const store = new MemoryStore();
  const bridge = new FakeBridge();
  const { html, chip } = await withStorage(store, async () => {
    rememberProfile("claude");
    rememberChoices("claude", { model: "claude-sonnet-5-5", effort: "high", includePrompt: true });
    return {
      html: renderToStaticMarkup(createElement(NewAgentForm, { bridge, task: taskView({ task_id: "t1", title: "T" }), onClose() {}, onLaunched() {}, onPhase() {} })),
      chip: await agentChipItems(bridge),
    };
  });
  // The composer's agent menu: its button names the choice, and its items check it.
  assert.match(html, /aria-label="Agent: Claude · Sonnet 5\.5 · high"/);
  assert.equal(chip.label, "Agent: Claude · Sonnet 5.5 · high");
  assert.ok(menuSection(chip.items, "Agent").includes("Claude ✓"));
  const models = menuSection(chip.items, "Model");
  const efforts = menuSection(chip.items, "Effort");
  assert.ok(models.includes("Sonnet 5.5 ✓"), JSON.stringify(models));
  assert.ok(efforts.includes("high ✓"), JSON.stringify(efforts));
  assert.ok(models.every((label) => label !== "" && !/^Default/.test(label)), "the model menu has no blank Default choice");
  assert.ok(efforts.every((label) => label !== "" && !/^Default/.test(label)), "nor the effort menu");
});

// ------------------------------------------------------------------ ⌘,

test("⌘, and the palette's Settings… open Settings while no sheet or palette is open", () => {
  assert.equal(formatShortcut(RESERVED_SHORTCUTS["settings.open"], "mac"), "⌘,");
  assert.equal(matches({ key: ",", metaKey: true, ctrlKey: false, shiftKey: false, altKey: false }, RESERVED_SHORTCUTS["settings.open"], "mac"), true);
  assert.equal(matches({ key: ",", metaKey: false, ctrlKey: false, shiftKey: false, altKey: false }, RESERVED_SHORTCUTS["settings.open"], "mac"), false, "a plain comma types");
  let opened = 0;
  const spec = appCommands({ togglePalette() {}, setMode() {}, newTask() {}, toggleRail() {}, closePanel() {}, resetLayout() {}, toggleInspector() {}, openSettings: () => { opened += 1; } })
    .find((c) => c.id === "settings.open");
  assert.equal(spec.title, "Settings…");
  assert.equal(spec.enabled({ ...IDLE_CONTEXT }), true);
  assert.equal(spec.enabled({ ...IDLE_CONTEXT, modalOpen: true }), false);
  assert.equal(spec.enabled({ ...IDLE_CONTEXT, paletteOpen: true }), false);
  spec.run({ ...IDLE_CONTEXT });
  assert.equal(opened, 1);
});
