// KAI-128 lane 4: Focus Queue's Schedule entry points in Kairos. The rail's Schedule toggle (beside
// Tree, Board, Grid), the project header's "· N scheduled" link (hidden at 0, as CapacityView), the
// Process board's Schedule row card (ProjectTabView scheduleRow), the palette's Open/Close
// schedule, and New Task's Start and Repeat fields (TaskCreatorView).
// Build first: pnpm exec tsc -b apps/desktop.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { BridgeContext } from "../dist/renderer/bridge.js";
import { ListModel } from "../dist/renderer/load.js";
import { QueueRail, railViewItems } from "../dist/renderer/queue/QueueRail.js";
import { ProjectHeader, ScheduledLink } from "../dist/renderer/queue/ProjectHeader.js";
import { NewTaskForm, StartRepeatFields } from "../dist/renderer/queue/Sheets.js";
import { openReportsSettings, ProcessScheduleCard, ScheduleRowCard, SCHEDULE_HELP, scheduleCardSubtitle } from "../dist/renderer/schedule/entry.js";
import { scheduleModelFor } from "../dist/renderer/schedule/model.js";
import { appCommands, commandTitle, IDLE_CONTEXT } from "../dist/renderer/commands/app-commands.js";
import { FakeBridge, PROJECT, taskView } from "./fake-bridge.mjs";
import { THIS_HOST } from "@kairos/domain/host";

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

const viewItems = (extra) => railViewItems({ taskMapView: null, hasProject: true, scheduleOpen: false, archivedOpen: false, archivedCount: null, onArchived() {}, qchatOpen: false, ...extra });
const labels = (items) => items.filter((item) => item.kind === undefined).map((item) => item.label);

test("the rail's List options menu carries Schedule after Tree, Board, and Grid", async () => {
  const html = await loadedRail({ taskMapView: null, onTaskMapView() {}, scheduleOpen: false, onToggleSchedule() {}, onOpenSchedule() {}, scheduledCount: 2 });
  assert.match(html, /aria-label="List options"[^>]*aria-haspopup="menu"/);
  assert.deepEqual(labels(viewItems({ onTaskMapView() {}, onToggleSchedule() {} })), ["Tree", "Board", "Grid", "Devices", "Schedule"]);
  assert.equal(viewItems({ onToggleSchedule() {}, scheduleOpen: true }).find((item) => item.label === "Schedule").checked, true, "checked while the schedule is open");
  assert.equal(SCHEDULE_HELP, `A timeline of scheduled launches, existing-agent resumes, scheduled reports, and heavy builds on this ${THIS_HOST}. Drag to retime.`);
});

test("Schedule stays enabled with no project (the page then shows all projects); no handler, no Schedule entry", () => {
  const none = viewItems({ hasProject: false, onTaskMapView() {}, onToggleSchedule() {} });
  assert.equal(none.find((item) => item.label === "Tree").disabled, true, "the project views need a project");
  assert.notEqual(none.find((item) => item.label === "Schedule").disabled, true);
  assert.deepEqual(labels(viewItems({})), [], "no Tree, Board, Grid or Schedule without their handlers");
});

test("the scheduled count is the List options menu's Schedule hint, not a header link, and is hidden at 0", async () => {
  const at3 = await loadedRail({ onToggleSchedule() {}, onOpenSchedule() {}, scheduledCount: 3 });
  assert.doesNotMatch(at3, /· \d+ scheduled/, "the header carries no count");
  assert.equal(viewItems({ onToggleSchedule() {}, scheduledCount: 3 }).find((item) => item.label === "Schedule").hint, "3 scheduled");
  assert.equal(viewItems({ onToggleSchedule() {}, scheduledCount: 0 }).find((item) => item.label === "Schedule").hint, undefined);
  assert.equal(renderToStaticMarkup(createElement(ScheduledLink, { count: 0, onOpen() {} })), "");
  assert.equal(renderToStaticMarkup(createElement(ScheduledLink, { count: 1 })), '<span class="fq-scheduled-link">· 1 scheduled</span>');
  assert.equal(typeof ProjectHeader, "function");
});

test("the Process board's Schedule card: Focus Queue's two subtitles, label, and trailing icon per state", () => {
  assert.equal(scheduleCardSubtitle(0), "Timers, repeats, and daily jobs");
  assert.equal(scheduleCardSubtitle(1), "1 scheduled agent action");
  assert.equal(scheduleCardSubtitle(4), "4 scheduled agent actions");
  const closed = renderToStaticMarkup(createElement(ScheduleRowCard, { count: 0, open: false, onToggle() {} }));
  assert.match(closed, /class="fq-card dev-row-card dev-schedule-card"/);
  assert.match(closed, /<strong>Schedule<\/strong><span class="dev-caption">Timers, repeats, and daily jobs<\/span>/);
  assert.match(closed, /aria-label="Open schedule, 0 scheduled"/);
  const open = renderToStaticMarkup(createElement(ScheduleRowCard, { count: 2, open: true, onToggle() {} }));
  assert.match(open, /dev-schedule-card on/);
  assert.match(open, /2 scheduled agent actions/);
  assert.match(open, /aria-label="Close schedule"/);
  assert.notEqual(closed.slice(closed.indexOf("dev-schedule-trail")), open.slice(open.indexOf("dev-schedule-trail")), "the trailing icon changes while open");
});

test("the Process card reads the shared store: its count and open state follow the bridge's schedule model", () => {
  const bridge = new FakeBridge();
  const model = scheduleModelFor(bridge);
  model.setPageOpen(true);
  const html = renderToStaticMarkup(createElement(BridgeContext.Provider, { value: bridge }, createElement(ProcessScheduleCard)));
  assert.match(html, /aria-label="Close schedule"/);
  assert.match(html, /Timers, repeats, and daily jobs/);
  assert.equal(renderToStaticMarkup(createElement(ProcessScheduleCard)), "", "outside a BridgeContext it renders nothing");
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
