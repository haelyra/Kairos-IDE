// KAI-128 lane 4: the phone's Schedule screen (src/renderer/mobile/ScheduleScreen.tsx), reached
// from the Tasks tab's top-bar button. Same store as the desktop page; a by-day list with Focus
// Queue's kinds and outcomes; Cancel only when the device may operate; reads that fail say so.
// Build first: pnpm exec tsc -b apps/desktop.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ListModel } from "../dist/renderer/load.js";
import { MobileShell } from "../dist/renderer/mobile/MobileShell.js";
import { ScheduleScreen } from "../dist/renderer/mobile/ScheduleScreen.js";
import { demoBridge } from "../dist/renderer/mobile/demo-bridge.js";
import { demoDrafts, demoSchedules } from "../dist/renderer/mobile/demo-data.js";
import { MOBILE_PARITY } from "../dist/renderer/mobile/parity.js";
import { dayLabel, groupByDay, intervalText, pastItems, reportScheduleTitle, targetText, timeText, upcomingItems } from "../dist/renderer/mobile/schedule-list.js";
import { ScheduleModel, scheduleModelFor } from "../dist/renderer/schedule/model.js";
import { FakeBridge } from "./fake-bridge.mjs";
import { THIS_HOST } from "@kairos/domain/host";

const settle = async () => { for (let i = 0; i < 12; i += 1) await new Promise((resolve) => setImmediate(resolve)); };
const NOW = new Date(2026, 11, 3, 10, 0).getTime();

async function loadedStore(list = demoSchedules(NOW)) {
  const bridge = new FakeBridge();
  bridge.on("schedule.list", () => list);
  const model = new ScheduleModel(bridge, { now: () => new Date(NOW), delay: async () => {} });
  model.attach();
  await settle();
  return { bridge, model };
}

test("the parity map has a live Schedule row on the Tasks tab", () => {
  const row = MOBILE_PARITY.find((r) => r.viewer === "Schedule");
  assert.deepEqual(row, { module: "schedule", viewer: "Schedule", desktop: ["schedule/SchedulePage.tsx"], mobile: "ScheduleScreen.tsx", tab: "tasks", status: "live" });
});

test("list helpers: Today, Tomorrow, then dates; Focus Queue's interval text; times as h:mm AM", () => {
  assert.equal(dayLabel(NOW + 60_000, NOW), "Today");
  assert.equal(dayLabel(NOW + 20 * 3_600_000, NOW), "Tomorrow");
  assert.equal(dayLabel(NOW - 23 * 3_600_000, NOW), "Yesterday");
  assert.equal(dayLabel(new Date(2026, 11, 10, 9, 0).getTime(), NOW), "Thu, Dec 10");
  assert.equal(timeText(new Date(2026, 11, 4, 0, 5).getTime()), "12:05 AM");
  assert.equal(timeText(new Date(2026, 11, 4, 14, 30).getTime()), "2:30 PM");
  for (const [ms, text] of [[86_400_000, "every day"], [2 * 86_400_000, "every 2 days"], [3_600_000, "every hour"], [6 * 3_600_000, "every 6 hours"], [60_000, "every minute"], [90 * 60_000, "every 90 minutes"]]) {
    assert.equal(intervalText(ms), text);
  }
  assert.equal(reportScheduleTitle({ kind: "user", cadence: "daily" }), "Daily activity report");
  const { schedules, runs } = demoSchedules(NOW);
  const items = upcomingItems({ schedules, reportSchedules: [{ id: "r", kind: "latency", cadence: "weekly", at_minute: 120, weekday: 1, enabled: true, next_run_at: new Date(NOW + 50 * 3_600_000).toISOString() }] });
  assert.deepEqual(items.map((i) => i.kind), ["timer", "interval", "timer", "cron"]);
  assert.deepEqual(groupByDay(items, NOW).map((g) => g.label), ["Today", "Tomorrow", "Sat, Dec 5"]);
  assert.deepEqual(pastItems({ runs, reportRuns: [] }, NOW).map((p) => p.outcome), ["failed", "completed"], "newest first");
  assert.match(targetText(schedules[2]), /^PWA install · Codex · session 019a7c4e$/);
});

test("the screen lists upcoming jobs by day as plain rows: time, title, and a meta line with the type, task key, and the resume label; past runs carry outcomes", async () => {
  const { bridge, model } = await loadedStore();
  const html = renderToStaticMarkup(createElement(ScheduleScreen, { bridge, model, actionsEnabled: true, now: NOW }));
  assert.doesNotMatch(html, /scheduled jobs?</, "the top bar's Schedule button carries the count");
  assert.match(html, /<section class="m-schedule-day" aria-label="Today"><h3>Today<\/h3>/);
  assert.match(html, /<section class="m-schedule-day" aria-label="Tomorrow"><h3>Tomorrow<\/h3>/);
  assert.match(html, /<span class="m-schedule-title">Workspace cleanup<\/span><span class="m-schedule-meta"[^>]*>Timer · KAI-088</, "the type is muted meta text, not a chip");
  assert.match(html, /<span class="m-schedule-title">Nightly gateway check<\/span>/);
  assert.match(html, /Repeat · KAI-094 · every day/);
  assert.match(html, /KAI-097 · Resume existing agent/);
  assert.match(html, /Past runs/);
  assert.match(html, /m-schedule-title">Sidebar reorder tests<\/span><span class="m-schedule-meta">Timer/, "a completed run carries no badge; completing is the usual outcome");
  assert.match(html, /m-schedule-title">Ping the gateway agent<\/span><span class="m-schedule-meta"><span[^>]*>(<span[^>]*><\/span>)?Failed<\/span> /);
  assert.match(html, /data-tone="danger"[^>]*><span class="ui-dot" aria-hidden="true"><\/span>Failed<\/span>/, "a failed run takes the danger tone; a completed one stays neutral");
  assert.doesNotMatch(html, /Cancel schedule/, "details stay closed until a tap");
  model.dispose();
});

test("an older kairosd, a failed read, and a truncated list each say so", async () => {
  const older = new FakeBridge(); // no schedule.list handler: E_UNKNOWN_TYPE
  const oldModel = new ScheduleModel(older, { delay: async () => {} });
  oldModel.attach();
  await settle();
  assert.match(renderToStaticMarkup(createElement(ScheduleScreen, { bridge: older, model: oldModel, actionsEnabled: false, now: NOW })), new RegExp(String.raw`Schedules need the updated Kairos service on the ${THIS_HOST}\.`));
  oldModel.dispose();

  const failing = new FakeBridge();
  failing.on("schedule.list", () => Object.assign(new Error(`Not connected to your ${THIS_HOST}`), { code: "E_DISCONNECTED" }));
  const failModel = new ScheduleModel(failing, { delay: async () => {} });
  failModel.attach();
  await settle();
  assert.match(renderToStaticMarkup(createElement(ScheduleScreen, { bridge: failing, model: failModel, actionsEnabled: false, now: NOW })), new RegExp(String.raw`role="alert"><span data-slot="status-dot" data-tone="danger"[^>]*><\/span><div class="ui-banner-body"><div class="ui-banner-text">Not connected to your ${THIS_HOST}<`));
  failModel.dispose();

  const { bridge, model } = await loadedStore({ ...demoSchedules(NOW), truncated: true });
  assert.match(renderToStaticMarkup(createElement(ScheduleScreen, { bridge, model, actionsEnabled: true, now: NOW })), /Showing the soonest 60 schedules/);
  model.dispose();

  const empty = await loadedStore({ schedules: [], runs: [], now: new Date(NOW).toISOString(), truncated: false });
  assert.match(renderToStaticMarkup(createElement(ScheduleScreen, { bridge: empty.bridge, model: empty.model, actionsEnabled: true, now: NOW })), /Nothing scheduled/);
  empty.model.dispose();
});

test("the demo bridge answers schedule.list and refuses cancel; the shell's Tasks tab opens Schedule from its top bar", async () => {
  const bridge = demoBridge();
  const list = await bridge.ksp.call("schedule.list", {});
  assert.equal(list.schedules.length, 3);
  await assert.rejects(bridge.ksp.call("schedule.cancel", {}), (e) => e.code === "E_DEMO");
  await assert.rejects(bridge.ksp.call("report.list", {}), (e) => e.code === "E_DEMO");
  const model = new ListModel(bridge);
  await model.load();
  const before = renderToStaticMarkup(createElement(MobileShell, { bridge, model, selectedAgentId: null, onOpenAgent() {}, onCloseAgent() {}, drafts: demoDrafts(), demo: true, initialTab: "tasks" }));
  assert.match(before, /<button data-slot="icon-button"[^>]*aria-label="Schedule" aria-pressed="false" class="[^"]*m-top-schedule"/, "no count before the schedule loads");
  assert.doesNotMatch(before, /m-top-schedule[^>]*>(?:(?!<\/button>).)*data-slot="badge"/s);
  const schedules = scheduleModelFor(bridge);
  schedules.attach();
  await settle();
  const scheduled = schedules.getSnapshot().scheduledCount;
  assert.ok(scheduled > 0, "the demo has scheduled jobs");
  const tasks = renderToStaticMarkup(createElement(MobileShell, { bridge, model, selectedAgentId: null, onOpenAgent() {}, onCloseAgent() {}, drafts: demoDrafts(), demo: true, initialTab: "tasks" }));
  // A toggle with a fixed name and the count on its icon; pressed says whether Schedule is open.
  assert.match(tasks, new RegExp(`<button data-slot="icon-button"[^>]*aria-label="Schedule, ${scheduled} scheduled" aria-pressed="false" class="[^"]*m-top-schedule"[^>]*>(?:(?!</button>).)*<span data-slot="badge" data-tone="neutral"[^>]*>${scheduled}</span></button>`, "s"));
  const onAgent = renderToStaticMarkup(createElement(MobileShell, { bridge, model, selectedAgentId: null, onOpenAgent() {}, onCloseAgent() {}, drafts: demoDrafts(), demo: true, initialTab: "agent" }));
  assert.doesNotMatch(onAgent, /m-top-schedule/, "only the Tasks tab carries it");
  const open = renderToStaticMarkup(createElement(MobileShell, { bridge, model, selectedAgentId: null, onOpenAgent() {}, onCloseAgent() {}, drafts: demoDrafts(), demo: true, initialTab: "tasks", initialSchedule: true }));
  assert.match(open, /<span class="m-top-title">Schedule<\/span>/);
  assert.match(open, /class="m-screen m-schedule"/);
  assert.match(open, new RegExp(`aria-label="Schedule, ${scheduled} scheduled" aria-pressed="true"`), "the same name, pressed");
  assert.doesNotMatch(open, /Close schedule|Open schedule/);
});

// KAI-246: this Mac's heavy builds.
const buildAt = (ms) => new Date(ms).toISOString();
const build = (over = {}) => ({
  id: "b1", title: "iPhone app build", kind: "ios", state: "running", ahead: 0, why: "Puts the change on the phone", task_id: "t1", task_key: "KAI-236", task_title: "Orchestrator",
  project_id: "p1", agent_id: "a1", agent_title: "Lane A", provider: "claude", queued_at: buildAt(NOW - 6 * 60_000), started_at: buildAt(NOW - 5 * 60_000),
  expected_start: buildAt(NOW - 5 * 60_000), expected_end: buildAt(NOW + 3 * 60_000), start_known: true, estimate: "own", ...over,
});
const queuedDrain = (over = {}) => build({
  id: "b2", title: "Drain", kind: "drain", state: "waiting", ahead: 1, why: "Installs merged changes", task_id: null, task_key: null, task_title: null, project_id: null,
  agent_id: null, agent_title: null, provider: null, started_at: null, expected_start: buildAt(NOW + 3 * 60_000), expected_end: buildAt(NOW + 6 * 60_000), ...over,
});

test("the phone lists the Mac's builds above the schedule", async () => {
  const { bridge, model } = await loadedStore({ schedules: [], runs: [], now: buildAt(NOW), truncated: false, builds: [build(), queuedDrain()] });
  const html = renderToStaticMarkup(createElement(ScheduleScreen, { bridge, model, actionsEnabled: true, now: NOW }));
  assert.match(html, new RegExp(String.raw`Builds on your ${THIS_HOST}`));
  assert.match(html, /<span data-slot="spinner"[^>]*><\/span>KAI-236 iPhone app build<\/span><span class="m-schedule-meta">Running · /, "a running build spins; its state is meta text");
  assert.match(html, /<span class="m-schedule-title">Drain<\/span><span class="m-schedule-meta">Next · /);
  assert.match(html, /Claude: Lane A/);
  assert.doesNotMatch(html, /Nothing scheduled/);
});
