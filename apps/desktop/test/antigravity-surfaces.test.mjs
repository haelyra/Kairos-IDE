// KAI-218: Antigravity CLI on the desktop surfaces, in Gemini CLI's place.
import assert from "node:assert/strict";
import { test } from "node:test";
import { chipMenu, menuSection } from "./sheet-frame.mjs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { LAUNCH_PROFILE_ORDER, LAUNCH_PROFILES, MODEL_CHOICES, PROFILE_CAPS, choiceFlags, effortChoices, fieldLabel, isLaunchProfile, launchOptions, profilePlan, relaunchFlags, rememberedProfile, validChoices } from "../dist/renderer/launch-options.js";
import { promptArgs } from "@kairos/domain/schedule";

const choices = { model: "", effort: "", includePrompt: true };

test("the sheets offer Antigravity where Gemini was, and a launch names its model and effort", () => {
  assert.deepEqual([...LAUNCH_PROFILE_ORDER], ["codex", "claude", "kimi", "copilot", "antigravity", "openrouter", "opencode", "shell"]);
  assert.ok(isLaunchProfile("antigravity"));
  assert.equal(LAUNCH_PROFILES.antigravity.label, "Antigravity");
  assert.equal(fieldLabel("antigravity"), "Antigravity binary (absolute path)");
  assert.deepEqual(launchOptions("antigravity", "").options, { argv: [] });
  const plan = profilePlan("antigravity", choices, "  -m is a flag ");
  assert.deepEqual(plan, { ok: true, provider: "antigravity", options: { argv: ["--model", "gemini-4-neon", "--effort", "medium"], start_args: ["-i", "-m is a flag"] } });
  assert.deepEqual(plan.options.start_args, promptArgs("-m is a flag", "antigravity"), "the same argv as a scheduled launch");
  assert.equal(profilePlan("antigravity", { ...choices, includePrompt: false }, "hello").options.start_args, undefined);
  assert.match(PROFILE_CAPS.antigravity.note, /Sign in to Antigravity once in the walkthrough/);
});

test("each model offers only the efforts the signed-in CLI lists", () => {
  assert.equal(new Set(MODEL_CHOICES.antigravity.map((c) => c.model)).size, MODEL_CHOICES.antigravity.length);
  assert.deepEqual(effortChoices("antigravity", "gemini-4-carbon"), ["low", "medium", "high"]);
  assert.deepEqual(choiceFlags("antigravity", { ...choices, model: "claude-sonnet-5-5", effort: "xhigh" }), ["--model", "claude-sonnet-5-5", "--effort", "medium"]);
  assert.deepEqual(choiceFlags("antigravity", { ...choices, model: "gemini-pro-orchestrator", effort: "high" }), ["--model", "gemini-pro-orchestrator"], "agy refuses --effort here");
  for (const model of ["retired", "gemini-4-argon", "gemini-3.8-flash"]) assert.deepEqual(choiceFlags("antigravity", { ...choices, model }), ["--model", "gemini-4-neon", "--effort", "medium"], model);
});

test("a device that last launched Gemini starts at Antigravity; other choices stay", (t) => {
  const store = new Map();
  const before = Object.getOwnPropertyDescriptor(globalThis, "localStorage");
  Object.defineProperty(globalThis, "localStorage", { configurable: true, value: { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, v) } });
  t.after(() => (before === undefined ? delete globalThis.localStorage : Object.defineProperty(globalThis, "localStorage", before)));
  for (const [saved, want] of [["gemini", "antigravity"], ["claude", "claude"], ["bogus", "codex"]]) {
    store.set("kairos.launch.profile", saved);
    assert.equal(rememberedProfile(), want, saved);
  }
  assert.deepEqual(relaunchFlags("antigravity"), ["--model", "gemini-4-neon", "--effort", "medium"]);
});

test("Antigravity permissions: its five modes, picked per launch and set in Settings", async () => {
  const { AgentPermissionSettings } = await import("../dist/renderer/settings/agents-permissions.js");
  for (const permissions of ["ask", "acceptEdits", "plan", "auto", "bypass"]) assert.equal(profilePlan("antigravity", { ...choices, permissions }, "hello").options.permissions, permissions);
  assert.equal(profilePlan("antigravity", { ...choices, permissions: "dontAsk" }, "hello").options.permissions, undefined);
  const launch = await chipMenu({ profile: "antigravity", choices: validChoices("antigravity", { effort: "xhigh" }), choose() {}, setChoices() {} }, { antigravity: "ask" });
  assert.ok(menuSection(launch.items, "Effort").includes("xhigh ✓"));
  const agents = menuSection(launch.items, "Agent");
  assert.ok(agents.includes("Antigravity ✓"), agents.join(", "));
  assert.ok(!agents.includes("Gemini"), "Gemini CLI is no longer offered");
  // Permissions' first choice is the Settings default; Effort goes away for a model without efforts.
  assert.equal(menuSection(launch.items, "Permissions")[0], "Default (Ask) ✓");
  const orchestrator = await chipMenu({ profile: "antigravity", choices: validChoices("antigravity", { model: "gemini-pro-orchestrator" }), choose() {}, setChoices() {} }, { antigravity: "ask" });
  assert.deepEqual(menuSection(orchestrator.items, "Effort"), []);
  assert.ok(menuSection(orchestrator.items, "Permissions").length > 0);
  const unknown = renderToStaticMarkup(createElement(AgentPermissionSettings, { settings: {}, disabled: false, change() {} }));
  assert.match(unknown, /<output[^>]*>Allow all \(Ori never asks\)<\/output>.*?runs without asking/, "one mode is text, not a menu, and a service without the key still says it never asks");
  const settings = renderToStaticMarkup(createElement(AgentPermissionSettings, { settings: { "permissions.antigravity": "auto" }, disabled: false, change() {} }));
  const select = settings.match(/<select[^>]*aria-label="Antigravity permissions"[^>]*>(.*?)<\/select>/s)?.[1];
  assert.deepEqual([...select.matchAll(/value="([^"]+)"/g)].map((m) => m[1]), ["ask", "acceptEdits", "plan", "auto", "bypass"]);
});

test("Antigravity agents have their own label, glyph and canvas match", async () => {
  const { ProviderGlyph } = await import("../dist/renderer/queue/glyphs.js");
  const { agentLabelParts } = await import("../dist/renderer/queue/agent-labels.js");
  const { providerTitle } = await import("../dist/renderer/settings/analytics/model.js");
  const { providerOfAgentName } = await import("../dist/renderer/canvas/AgentColumn.js");
  assert.equal(agentLabelParts({ provider: "antigravity", cli: "antigravity", model: "gemini-4-neon", effort: "high" })[0], "Antigravity");
  assert.match(renderToStaticMarkup(createElement(ProviderGlyph, { provider: "antigravity" })), /aria-label="Antigravity"/);
  assert.equal(providerTitle("antigravity"), "Antigravity");
  assert.equal(providerOfAgentName("Antigravity CLI"), "antigravity");
});
