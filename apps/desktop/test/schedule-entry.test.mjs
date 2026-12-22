// KAI-128 lane 4: the Schedule's entry points: the capacity panel's "· N scheduled" link (hidden at 0,
// as CapacityView), the palette's Open/Close schedule, and New Task's Start and Repeat fields
// (TaskCreatorView). The page itself is the Process page's Schedule tab (KAI-325, task-map.test.mjs).
// Build first: pnpm exec tsc -b apps/desktop.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ListModel } from "../dist/renderer/load.js";
import { QueueRail } from "../dist/renderer/queue/QueueRail.js";
import { ScheduledLink } from "../dist/renderer/queue/ProjectHeader.js";
import { NewTaskForm, StartRepeatFields } from "../dist/renderer/queue/Sheets.js";
import { openReportsSettings } from "../dist/renderer/schedule/entry.js";
import { appCommands, commandTitle, IDLE_CONTEXT } from "../dist/renderer/commands/app-commands.js";
import { FakeBridge, PROJECT, taskView } from "./fake-bridge.mjs";

const noIntents = { openAgent() {}, openDocument() {}, openFiles() {}, setMode() {} };

async function loadedRail(extra, { projects = [PROJECT] } = {}) {
  const bridge = new FakeBridge();
  bridge.on("project.list", async () => ({ projects, next_cursor: null }));
  bridge.on("task.list", async () => ({ tasks: projects.length === 0 ? [] : [taskView()].map(({ agents: _a, ...row }) => row), next_cursor: null }));
  bridge.on("task.get", async () => ({ task: taskView() }));
  bridge.on("attention.list", async () => ({ records: [], next_cursor: null }));
  const model = new ListModel(bridge);
  await model.load();
  return renderToStaticMarkup(createElement(QueueRail, { bridge, model, intents: noIntents, selectedAgentId: null, ...extra }));
}

test("the rail has no Schedule entry of its own (KAI-325: it is a Process tab); the capacity panel's count opens it", async () => {
  const html = await loadedRail({ onOpenSchedule() {}, scheduledCount: 3 });
  assert.match(html, /aria-label="List options"[^>]*aria-haspopup="menu"/);
  assert.doesNotMatch(html, /· \d+ scheduled|Schedule/, "the header carries no count");
  assert.equal(renderToStaticMarkup(createElement(ScheduledLink, { count: 0, onOpen() {} })), "");
  assert.equal(renderToStaticMarkup(createElement(ScheduledLink, { count: 1 })), '<span class="fq-scheduled-link">· 1 scheduled</span>');
});

test("the palette offers Open schedule, or Close schedule while it is open", () => {
  const specs = appCommands({ togglePalette() {}, setMode() {}, newTask() {}, toggleRail() {}, closePanel() {}, resetLayout() {}, toggleInspector() {}, toggleSchedule() {} });
  const spec = specs.find((s) => s.id === "schedule.toggle");
  assert.equal(commandTitle(spec, IDLE_CONTEXT), "Open schedule");
  assert.equal(commandTitle(spec, { ...IDLE_CONTEXT, scheduleOpen: true }), "Close schedule");
  assert.equal(spec.enabled({ ...IDLE_CONTEXT, modalOpen: true }), false);
  assert.equal(spec.enabled(IDLE_CONTEXT), true);
  const without = appCommands({ togglePalette() {}, setMode() {}, newTask() {}, toggleRail() {}, closePanel() {}, resetLayout() {}, toggleInspector() {} });
  assert.equal(without.some((s) => s.id === "schedule.toggle"), false);
});

test("New Task shows Start (default now) and Repeat after the agent options, and Every N unit with Repeat on", () => {
  const bridge = new FakeBridge();
  const sheet = renderToStaticMarkup(createElement(NewTaskForm, { bridge, model: new ListModel(bridge), projectId: "p1", projectName: "Kairos", onClose() {}, defaultOptionsOpen: true }));
  assert.ok(sheet.indexOf('aria-label="Agent: ') < sheet.indexOf('fq-device-box') && sheet.indexOf('fq-device-box') < sheet.indexOf("fq-schedule-fields"), "after the agent menu and the Device box");
  assert.match(sheet, /<label class="ui-field-label" for="([^"]+)">Start<\/label><input data-slot="input" class="ui-input" type="datetime-local" id="\1" value="\d{4}-\d{2}-\d{2}T\d{2}:\d{2}"\/>/);
  assert.match(sheet, /<label for="[^"]+" class="ui-check-label">Repeat<\/label>/);
  assert.match(sheet, />Launch</, "Start at now launches at once");
  assert.doesNotMatch(sheet, /starts at this time/, "no note while it launches at once");
  const on = renderToStaticMarkup(createElement(StartRepeatFields, { start: "2026-12-04T02:00", onStart() {}, repeats: true, onRepeats() {}, amount: 6, onAmount() {}, unit: "hours", onUnit() {}, scheduled: true }));
  assert.match(on, /<span>Every<\/span><input data-slot="input" class="ui-input" type="number" aria-label="Repeat every" min="1" max="999" step="1" value="6"\/>/);
  assert.match(on, /<option value="hours" selected="">hours<\/option>/);
  assert.match(on, /The task is created now\. The agent starts at this time, even if Kairos is closed\./);
  const one = renderToStaticMarkup(createElement(StartRepeatFields, { start: "2026-12-04T02:00", onStart() {}, repeats: true, onRepeats() {}, amount: 1, onAmount() {}, unit: "days", onUnit() {}, scheduled: true }));
  assert.match(one, /<option value="days" selected="">day<\/option>/);
});

test("a phone without Operate creates tasks but gets no Start or Repeat (no launch)", () => {
  const bridge = new FakeBridge();
  const sheet = renderToStaticMarkup(createElement(NewTaskForm, { bridge, model: new ListModel(bridge), projectId: "p1", projectName: "Kairos", onClose() {}, canLaunch: false, launchNote: "Launching an agent needs Operate access.", defaultOptionsOpen: true }));
  assert.match(sheet, /fq-composer-options/);
  assert.doesNotMatch(sheet, /fq-schedule-fields/);
});

test("Open Reports settings picks Settings' General tab (the Reports cards) before opening Settings", () => {
  const writes = [];
  let opened = 0;
  openReportsSettings({ setItem: (key, value) => writes.push([key, value]) }, () => { opened += 1; });
  assert.deepEqual(writes, [["kairos.settings.tab", "general"]]);
  assert.equal(opened, 1);
  openReportsSettings(null, () => { opened += 1; });
  assert.equal(opened, 2, "no storage still opens Settings");
});
