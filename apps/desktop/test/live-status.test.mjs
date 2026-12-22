// KAI-104 phase 2: the Live agent status switch, in Settings and in the launch sheets' Options.
// Settings writes `activity.enabled`; Advanced features sends `agent_activity` in prompt.record,
// only when it differs from Settings, and only for a launch that has an agent.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { activityEnabled, promptRecordBody } from "../dist/renderer/api/core-agents.js";
import { AdvancedFeatures, LIVE_STATUS_HELP } from "../dist/renderer/queue/Sheets.js";
import { HarnessTab } from "../dist/renderer/settings/sections/HarnessTab.js";
import { FakeBridge } from "./fake-bridge.mjs";

const record = { taskId: "t1", agentId: "a1", prompt: "Build the filter", taskCreated: false, proactiveExtraction: undefined, nameTask: [], nameAgent: [] };

test("prompt.record carries agent_activity only when Advanced features changed it, and only with an agent", () => {
  assert.equal("agent_activity" in promptRecordBody("c1", record), false, "unchanged: Settings decides");
  assert.equal(promptRecordBody("c1", { ...record, agentActivity: false }).agent_activity, false);
  assert.equal(promptRecordBody("c1", { ...record, agentActivity: true }).agent_activity, true);
  assert.equal("agent_activity" in promptRecordBody("c1", { ...record, agentId: null, agentActivity: false }), false, "a task without an agent has no status line");
});

test("activity.enabled reads as on when kairosd does not report it yet, else as stored", () => {
  assert.equal(activityEnabled({}), true);
  assert.equal(activityEnabled(null), true);
  assert.equal(activityEnabled({ "activity.enabled": false }), false);
  assert.equal(activityEnabled({ "activity.enabled": true }), true);
});

test("Advanced features shows Live agent status with its help line for an agent launch, not for a task alone", () => {
  const on = { value: true, set() {} };
  const agent = renderToStaticMarkup(createElement(AdvancedFeatures, { extraction: on, activity: { value: false, set() {} }, subject: "agent" }));
  assert.match(agent, /role="switch" aria-checked="true"[\s\S]*?>Save facts from this prompt</);
  assert.match(agent, /role="switch" aria-checked="false"[\s\S]*?>Live agent status</, "off when off");
  assert.ok(agent.includes(LIVE_STATUS_HELP.replace("'", "&#x27;")));
  assert.equal(LIVE_STATUS_HELP, "Each prompt updates the agent's one-phrase status in its task card.");
  const task = renderToStaticMarkup(createElement(AdvancedFeatures, { extraction: on, subject: "task" }));
  assert.doesNotMatch(task, /Live agent status/);
});

test("Settings lists Live agent status alone in its Agent status section, between Task placement and Memory", () => {
  // KAI-127: the old Settings sheet became Settings › Automation. The switch controls the status line on
  // task cards, so it has its own section instead of sitting in Memory.
  const model = { current: { projects: [], selectedProjectId: null }, subscribe: () => () => {} };
  const ctx = { bridge: new FakeBridge(), model, intents: {}, settings: null, malformed: false, disabled: true, change() {}, openAnalytics() {}, close() {} };
  const html = renderToStaticMarkup(createElement(HarnessTab, { ctx }));
  const sections = [...html.matchAll(/<section class="settings-card" aria-label="([^"]+)">(.*?)<\/section>/gs)].map((m) => ({ title: m[1], body: m[2] }));
  const titles = sections.map((s) => s.title);
  const at = titles.indexOf("Agent status");
  assert.ok(at > 0, "the section exists");
  assert.equal(titles[at - 1], "Task placement agent");
  assert.equal(titles[at + 1], "Memory");
  const status = sections[at].body;
  assert.equal((status.match(/role="switch"/g) ?? []).length, 1, "one switch, nothing else");
  assert.match(status, /role="switch" aria-checked="true"[^>]*id="([^"]+)"[\s\S]*<label for="\1"[^>]*>Live agent status<\/label>/, "named Live agent status, on when kairosd does not report it");
  assert.ok(status.includes(LIVE_STATUS_HELP.replace("'", "&#x27;")), "the section says what it does");
  for (const other of sections.filter((s) => s.title !== "Agent status")) assert.doesNotMatch(other.body, />Live agent status<\/label>/, `no second switch in ${other.title}`);
  const memory = sections[at + 1].body;
  assert.ok(memory.indexOf(">Save facts from prompts<") < memory.indexOf(">Memory model<"), "Memory: the switch, then its model");
});
