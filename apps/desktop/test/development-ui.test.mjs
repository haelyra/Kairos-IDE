// KAI-110 lane 4: the development-process UI. Static renders (no effects), so
// the list and development models are loaded first; interactions are checked
// through the pure ops the controls send and the development.mutate calls the
// model makes for them.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { DEVELOPMENT_PHASES, PHASE_TITLES, STEP_STATUS_LABELS, defaultDevelopmentProcess, stepsIn } from "@kairos/domain/development";
import { ListModel } from "../dist/renderer/load.js";
import { QueueRail } from "../dist/renderer/queue/QueueRail.js";
import { availableSortModes, resolvedSort, sortTasks, SORT_LABELS } from "../dist/renderer/queue/queue-view.js";
import { ProcessOff } from "../dist/renderer/development/ProcessTab.js";
import { ProcessBoard } from "../dist/renderer/development/ProcessView.js";
import { developmentFor } from "../dist/renderer/development/model.js";
import { ReviewBarView } from "../dist/renderer/development/viewer-bar.js";
import { DependenciesForm, LinkStepForm, StepChip, WaitsOnLine, PhaseHeading, linkMenuItems } from "../dist/renderer/development/queue-hooks.js";
import { ProjectMapView, layoutProjectMap } from "../dist/renderer/development/panels.js";
import { ContractsCard, contractActions, documentInfoItems, stepMenuItems } from "../dist/renderer/development/parts.js";
import { taskStatusTone } from "../dist/renderer/queue/queue-view.js";
import {
  CONTRACTS_FOOTNOTE, NO_MODULES_TEXT, OFF_TEXT, OVERDUE_TEXT, artifactState, contractForPath, contractOpenPath, linkOp, looseModuleTaskKeys, markIncompleteOp, markerAdvanceOp, moduleLinkOp, moduleTaskKeys, nextForYou, stepChipLabel,
} from "../dist/renderer/development/view.js";
import { PANEL_COMPONENTS } from "../dist/renderer/workbench/PanelViews.js";
import { PANEL_KINDS, defaultTitle, panelId, parseParams } from "../dist/renderer/workbench/panels.js";
import { ModeSwitcher } from "../dist/renderer/workbench/Workbench.js";
import { WorkbenchController } from "../dist/renderer/workbench/controller.js";
import { restoreLayout, serializeLayout } from "../dist/renderer/workbench/layout.js";
import { FakeBridge, PROJECT, taskView } from "./fake-bridge.mjs";
import { FakeSurface, FakeTimers, MemoryStore, dockviewPayload, settle as settleWorkbench } from "./workbench-fakes.mjs";

const NOW = "2026-12-02T12:00:00.000Z";
const noIntents = { openAgent() {}, openDocument() {}, openFiles() {}, setMode() {} };
const settle = (ms = 0) => new Promise((resolve) => setTimeout(resolve, ms));
const ids = (n) => Array.from({ length: n }, (_, i) => `0193a6f0-0000-7000-8000-${String(i).padStart(12, "0")}`);

function processFixture(overrides = {}) {
  return { ...defaultDevelopmentProcess(NOW), ...overrides };
}

function devGet(process, { artifacts = [], tickets = [], moduleFiles = [] } = {}) {
  return { project_id: "p1", process, project_dir: "/projects/kairos", artifacts, module_files: moduleFiles, tickets };
}

const TASKS = () => [
  taskView({ task_id: "t1", key: "KAI-1", title: "Write the concept", order_key: "a0", status: "in-progress", agents: [] }),
  taskView({ task_id: "t2", key: "KAI-2", title: "Scaffold the repo", order_key: "b0", status: "backlog", agents: [] }),
  taskView({ task_id: "t3", key: "KAI-3", title: "Unrelated chore", order_key: "c0", status: "backlog", agents: [] }),
  taskView({ task_id: "t4", key: "KAI-4", title: "Research", order_key: "d0", status: "backlog", agents: [] }),
];

/** A loaded list model and a started development model over one fake bridge. */
async function loaded({ get, tasks = TASKS(), projects = [PROJECT], mutate } = {}) {
  const bridge = new FakeBridge();
  const db = new Map(tasks.map((t) => [t.task_id, t]));
  bridge.on("project.list", async () => ({ projects, next_cursor: null }));
  bridge.on("task.list", async (body) => ({ tasks: [...db.values()].filter((t) => body.statuses.includes(t.status)).map(({ agents: _a, ...row }) => row), next_cursor: null }));
  bridge.on("task.get", async (body) => ({ task: db.get(body.task_id) }));
  bridge.on("attention.list", async () => ({ records: [], next_cursor: null }));
  let current = get ?? devGet(processFixture());
  bridge.on("development.get", async () => current);
  bridge.on("development.contracts", async () => ({ contracts: [] }));
  bridge.on("development.steward_state", async () => ({ running: false }));
  bridge.on("development.fq_projects", async () => ({ projects: [] }));
  bridge.on("development.mutate", mutate ?? (async () => ({ process: current.process })));
  const model = new ListModel(bridge);
  bridge.ksp.onEvent((m) => model.handleMessage(m));
  await model.load();
  const mint = ids(20);
  const dev = developmentFor(bridge, model);
  dev.options.mintId = () => mint.shift();
  dev.start();
  await settle(5);
  return { bridge, model, dev, setGet: (g) => { current = g; } };
}

const mutateCalls = (bridge) => bridge.calls.filter((c) => c.type === "development.mutate");

/** The ProcessContext a loaded development model hands to the full-screen ProcessBoard. */
function boardCtx(dev, model) {
  const snap = dev.current;
  return { dev, snap, data: snap.data, process: snap.data.process, projectId: "p1", projectName: "Kairos", intents: noIntents, tasksByKey: new Map(model.current.tasks.map((t) => [t.key, t])), focusTask() {}, now: Date.parse(NOW) };
}

// ------------------------------------------------- Process in the toolbar

test("the rail shows open tasks with no list switch; Process is not one of the work modes", async () => {
  const { bridge, model } = await loaded();
  const html = renderToStaticMarkup(createElement(QueueRail, { bridge, model, intents: noIntents, selectedAgentId: null }));
  assert.doesNotMatch(html, />Process</);
  assert.doesNotMatch(html, />Completed<|>Archived</, "completed and archived tasks are in the List options menu");

  // Process opens from its own toolbar button, the View menu and ⇧⌘D (KAI-325), not the mode switcher.
  const bar = renderToStaticMarkup(createElement(ModeSwitcher, { mode: "supervise", onMode: () => {}, onReset: () => {} }));
  assert.match(bar, /aria-label="Work mode"/);
  assert.doesNotMatch(bar, /Process/);
});

test("off, the Process view shows Focus Queue's text and Enable; Enable sends set_enabled true", async () => {
  const { bridge, dev } = await loaded({ get: devGet(processFixture({ enabled: false })) });
  const html = renderToStaticMarkup(createElement(ProcessOff, { dev, snap: dev.current, projectName: "Kairos" }));
  assert.ok(html.includes(OFF_TEXT), "the off text");
  // Help is one sentence each, about what the user can do.
  for (const text of [OFF_TEXT, CONTRACTS_FOOTNOTE, NO_MODULES_TEXT]) assert.doesNotMatch(text, /[.!?]\s+\S/, `one sentence: ${text}`);
  // The heading names the process, so the button says Enable and fits a narrow panel; its accessible name stays whole.
  assert.match(html, /aria-label="Enable development process for Kairos"[^>]*>(<span[^>]*>)?Enable</);

  await dev.mutate({ kind: "set_enabled", enabled: true }, "Enabling…");
  const [call] = mutateCalls(bridge);
  assert.deepEqual(call.body, { command_id: ids(1)[0], project_id: "p1", op: { kind: "set_enabled", enabled: true } });
});

test("each phase's step lanes carry Focus Queue's titles, summaries and status labels", async () => {
  for (const phase of DEVELOPMENT_PHASES) {
    const { dev, model } = await loaded({ get: devGet(processFixture({ currentPhase: phase })) });
    const html = renderToStaticMarkup(createElement(ProcessBoard, { ctx: boardCtx(dev, model), maximized: true }));
    const esc = (s) => s.replace(/&/g, "&amp;").replace(/"/g, "&quot;").replace(/'/g, "&#x27;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
    for (const step of stepsIn(phase)) {
      assert.ok(html.includes(esc(step.title)), `${phase}: ${step.title}`);
      // The Modules phase shows its steps as header rows; the other phases' lanes carry the summaries.
      if (phase !== "implementation") assert.ok(html.includes(esc(step.summary)), `${phase}: ${step.id} summary`);
    }
    assert.ok(html.includes(STEP_STATUS_LABELS.pending), `${phase}: Not started label`);
    // The phase timeline names every phase and marks the current one as viewed.
    for (const p of DEVELOPMENT_PHASES) assert.ok(html.includes(esc(PHASE_TITLES[p])), `${phase}: timeline ${p}`);
    assert.match(html, /class="dev-tl current viewed"/);
  }
});

test("the marker advances pending → done → accepted and Mark incomplete returns to pending, through development.mutate", async () => {
  assert.deepEqual(markerAdvanceOp("concept", "pending"), { kind: "set_step_status", step: "concept", status: "done" });
  assert.deepEqual(markerAdvanceOp("concept", "inProgress"), { kind: "set_step_status", step: "concept", status: "done" });
  assert.deepEqual(markerAdvanceOp("concept", "done"), { kind: "set_step_status", step: "concept", status: "accepted" });
  assert.deepEqual(markIncompleteOp("concept"), { kind: "set_step_status", step: "concept", status: "pending" });

  const accepted = processFixture({ steps: { concept: { status: "accepted", updatedAt: NOW, source: "human", checkedArtifacts: [] } } });
  const { bridge, dev } = await loaded({ mutate: async () => ({ process: accepted }) });
  assert.equal(await dev.mutate(markerAdvanceOp("concept", "done")), true);
  assert.equal(await dev.mutate(markIncompleteOp("concept")), true);
  assert.deepEqual(mutateCalls(bridge).map((c) => c.body.op), [
    { kind: "set_step_status", step: "concept", status: "accepted" },
    { kind: "set_step_status", step: "concept", status: "pending" },
  ]);
  // The response's process shows at once.
  assert.equal(dev.current.data.process.steps.concept.status, "accepted");
});

test("a refused mutation shows Focus Queue's message without the error code", async () => {
  const refused = Object.assign(new Error("Accept the criteria of M1 first."), { code: "E_REFUSED" });
  const { dev } = await loaded({ mutate: async () => refused });
  assert.equal(await dev.mutate({ kind: "set_module_status", module_id: "m2", status: "criteriaAccepted" }), false);
  assert.equal(dev.current.message, "Accept the criteria of M1 first.");
});

test("artifact chips: checked, exists, or missing, with matching states in the full view", async () => {
  const artifacts = [
    { artifact: "concept.md", file: "concept.md", step_id: "concept", exists: true, checked: true },
    { artifact: "research.md", file: "research.md", step_id: "research", exists: true, checked: false },
    { artifact: "prd.md", file: "prd.md", step_id: "prd", exists: false, checked: false },
  ];
  assert.deepEqual(artifacts.map(artifactState), ["checked", "exists", "missing"]);
  const { dev, model } = await loaded({ get: devGet(processFixture(), { artifacts }) });
  const html = renderToStaticMarkup(createElement(ProcessBoard, { ctx: boardCtx(dev, model), maximized: true }));
  assert.match(html, /data-variant="ghost"[^>]*data-artifact="concept\.md" data-artifact-state="checked"[^>]*>[\s\S]*?concept\.md/);
  assert.match(html, /data-variant="ghost"[^>]*data-artifact="research\.md" data-artifact-state="exists"[^>]*>[\s\S]*?research\.md/);
  assert.match(html, /data-variant="ghost"[^>]*disabled=""[^>]*data-artifact="prd\.md" data-artifact-state="missing"[^>]*>[\s\S]*?prd\.md/);
  // Next for you: the existing, unchecked document comes first.
  assert.equal(nextForYou(devGet(processFixture(), { artifacts }), null).title, "Review research.md");
});

test("the full view shows the module cards in the Modules phase only", async () => {
  const modules = [{ id: "m1", name: "M1 · Coordinator", file: "modules/m1.md", criteriaAccepted: false, implemented: false, qaAccepted: false }];
  const inModules = await loaded({ get: devGet(processFixture({ currentPhase: "implementation", modules })) });
  const html = renderToStaticMarkup(createElement(ProcessBoard, { ctx: boardCtx(inModules.dev, inModules.model), maximized: true }));
  assert.match(html, /class="dev-modules-phase"/);
  assert.match(html, /M1 · Coordinator/);
  assert.match(html, /Parallel review/);

  const inPlanning = await loaded({ get: devGet(processFixture({ modules })) });
  const planning = renderToStaticMarkup(createElement(ProcessBoard, { ctx: boardCtx(inPlanning.dev, inPlanning.model), maximized: true }));
  assert.doesNotMatch(planning, /dev-modules-phase/);
});

// ----------------------------------------------------------------------- full view

test("the development panel kind is registered, titled, parsed from a saved layout, and opens maximized", async () => {
  for (const kind of ["development", "guideline", "projectmap"]) {
    assert.ok(PANEL_KINDS.includes(kind), kind);
    assert.equal(typeof PANEL_COMPONENTS[kind], "function", `${kind} component`);
  }
  assert.deepEqual(parseParams("development", { kind: "development" }), { kind: "development" });
  assert.equal(panelId({ kind: "development" }), "development");
  assert.equal(defaultTitle({ kind: "development" }), "Process (experimental)");
  assert.equal(defaultTitle({ kind: "projectmap" }), "Project map (experimental)");
  assert.deepEqual(parseParams("guideline", { kind: "guideline", name: "concept-guideline.md" }), { kind: "guideline", name: "concept-guideline.md" });
  assert.equal(parseParams("guideline", { kind: "guideline", name: "../secrets.md" }), null);
  assert.deepEqual(parseParams("projectmap", { kind: "projectmap" }), { kind: "projectmap" });

  // A saved layout with the Process panel restores. KAI-123: it lives in Review; Supervise holds agents only.
  const spec = { id: "development", params: { kind: "development" }, title: "Process" };
  assert.equal(restoreLayout(serializeLayout("main", "review", dockviewPayload([spec])), "main").ok, true);
  assert.equal(restoreLayout(serializeLayout("main", "supervise", dockviewPayload([spec])), "main").ok, false);

  // openDevelopment opens it and maximizes it; the toggle restores the grid.
  const controller = new WorkbenchController({ windowId: "main", storage: new MemoryStore(), timers: new FakeTimers(), writeDelayMs: 500, taskForAgent: () => null, onLog: () => {} });
  const surface = new FakeSurface();
  let maximized = null;
  surface.maximizePanel = (id) => { maximized = id; };
  surface.isMaximized = (id) => maximized === id;
  surface.exitMaximized = () => { maximized = null; };
  controller.attach(surface);
  await settleWorkbench();
  controller.openDevelopment();
  await settleWorkbench();
  assert.ok(surface.ids().includes("development"));
  assert.equal(maximized, "development");
  controller.toggleMaximized("development");
  assert.equal(maximized, null);
});

test("the full view lists the phase's steps as lanes with linked task chips and an unlinked tray", async () => {
  const process = processFixture({ links: { "KAI-1": { phase: "planning", step: "concept", source: "human", updatedAt: NOW } } });
  const tickets = [
    { id: "KAI-1", title: "Write the concept", summary: "", status: "in-progress", isOpen: true },
    { id: "KAI-3", title: "Unrelated chore", summary: "", status: "backlog", isOpen: true },
  ];
  const { dev, model } = await loaded({ get: devGet(process, { tickets }) });
  const ctx = boardCtx(dev, model);
  const html = renderToStaticMarkup(createElement(ProcessBoard, { ctx, maximized: true }));
  for (const step of stepsIn("planning")) assert.match(html, new RegExp(`data-step-id="${step.id}"`));
  assert.match(html, /data-step-id="concept"[\s\S]*?KAI-1/);
  assert.match(html, /aria-label="Unlinked tasks"[\s\S]*?KAI-3/);
  assert.match(html, /aria-label="Outside the process"/);
  // Steps phases show lanes; the module cards belong to the Modules phase only.
  assert.doesNotMatch(html, /class="dev-modules-phase"/);
  // The grid toggle keeps one label; aria-pressed says whether the grid is on.
  assert.match(html, /aria-pressed="false" title="[^"]*"><span class="ui-button-label">Show all steps<\/span>/);
  const grid = renderToStaticMarkup(createElement(ProcessBoard, { ctx, maximized: true, initialGrid: true }));
  assert.match(grid, /class="dev-lanes grid"/);
  assert.match(grid, /aria-pressed="true" title="[^"]*"><span class="ui-button-label">Show all steps<\/span>/);
});

test("the Modules phase shows one card per module in review order, its tasks as rows, and the sequential wait (canvas fb-3)", async () => {
  const modules = [
    { id: "m1", name: "Coordinator", file: "modules/m1.md", criteriaAccepted: false, implemented: true, qaAccepted: false },
    { id: "m2", name: "PTY host", criteriaAccepted: false, implemented: false, qaAccepted: false },
  ];
  const process = processFixture({
    currentPhase: "implementation", moduleReviewOrder: "sequential", modules,
    links: {
      "KAI-1": { phase: "implementation", step: "build", moduleID: "m1", source: "human", updatedAt: NOW },
      "KAI-4": { phase: "implementation", step: "module-qa", moduleID: "m1", source: "human", updatedAt: NOW },
      "KAI-2": { phase: "implementation", step: "build", source: "human", updatedAt: NOW },
    },
  });
  const tickets = ["KAI-1", "KAI-2", "KAI-4"].map((id) => ({ id, title: id, summary: "", status: "backlog", isOpen: true }));
  const { dev, model } = await loaded({ get: devGet(process, { tickets }) });
  const ctx = boardCtx(dev, model);
  const html = renderToStaticMarkup(createElement(ProcessBoard, { ctx, maximized: true }));
  assert.match(html, /class="dev-modules-phase"/);
  // Real-app check: an earlier phase left open is overdue, not done, and its caption says so; the view follows the current phase.
  // The phase buttons are named by their visible text (no aria-label).
  assert.match(html, new RegExp(`class="dev-tl overdue"><button type="button" class="dev-tl-main" aria-pressed="false">[\\s\\S]*?<span class="dev-tl-name">Planning</span><span class="dev-caption">${OVERDUE_TEXT} · 0/\\d+ steps accepted`));
  assert.match(html, /class="dev-tl current viewed"><button type="button" class="dev-tl-main" aria-pressed="true">[\s\S]*?<span class="dev-tl-name">Modules<\/span><span class="dev-caption">\d+\/\d+ steps accepted/);
  assert.equal(html.split(OVERDUE_TEXT).length - 1, 2, "Planning and Phase 0 are not finished; the current and later phases say nothing");
  assert.doesNotMatch(html, /class="dev-tl-main"[^>]*aria-label/);
  assert.doesNotMatch(html, /class="dev-tl done/);
  // The module track is one image with a text alternative, not a list of empty items.
  assert.match(html, /<div class="dev-module-track" role="img" aria-label="[^"]+, step \d of 5"><span/);
  assert.doesNotMatch(html, /<ol class="dev-module-track"/);
  // The module's Tasks toggle is a disclosure: its chevron points down while aria-expanded is true.
  assert.match(html.slice(html.indexOf('data-module-id="m1"')), /aria-expanded="true"[^>]*><svg[^>]*class="lucide lucide-chevron-down"[^>]*>[\s\S]*?Tasks \(2\)/);
  assert.doesNotMatch(html, /class="dev-lanes( grid)?"/, "no step lanes in the Modules phase");
  assert.doesNotMatch(html, />Show all steps</);
  const m1 = html.indexOf('data-module-id="m1"'), m2 = html.indexOf('data-module-id="m2"'), loose = html.indexOf('aria-label="No module yet"');
  assert.ok(m1 > 0 && m2 > m1 && loose > m2, "M1, M2, then No module yet");
  assert.match(html.slice(m1, m2), /Tasks \(2\)[\s\S]*KAI-1[\s\S]*data-slot="badge"[^>]*>Build<[\s\S]*KAI-4[\s\S]*data-slot="badge"[^>]*>QA</);
  assert.match(html.slice(m2, loose), /Waits on M1 · Coordinator: accept its criteria first/);
  assert.match(html.slice(loose), /KAI-2/);
  assert.deepEqual(moduleTaskKeys(process, "m1"), ["KAI-1", "KAI-4"]);
  assert.deepEqual(looseModuleTaskKeys(devGet(process, { tickets })), ["KAI-2"]);
  // Dropping a task on a card links it to that module; a QA task stays on the QA step.
  assert.deepEqual(moduleLinkOp(process, "kai-2", "m2"), { kind: "link", task_key: "KAI-2", step: "build", module: "m2" });
  assert.deepEqual(moduleLinkOp(process, "KAI-4", "m2"), { kind: "link", task_key: "KAI-4", step: "module-qa", module: "m2" });
  assert.deepEqual(moduleLinkOp(process, "KAI-1", null), { kind: "link", task_key: "KAI-1", step: "build" });
});

test("dropping a task on a step sends one link op with the uppercase key; on Outside the process, a null step", async () => {
  assert.deepEqual(linkOp("kai-3", "research"), { kind: "link", task_key: "KAI-3", step: "research" });
  assert.deepEqual(linkOp("KAI-3", null), { kind: "link", task_key: "KAI-3", step: null });
  const { bridge, dev } = await loaded();
  await dev.mutate(linkOp("kai-3", "research"), "Linking…");
  assert.deepEqual(mutateCalls(bridge)[0].body, { command_id: ids(1)[0], project_id: "p1", op: { kind: "link", task_key: "KAI-3", step: "research" } });
});

// ----------------------------------------------------------------------- queue hooks

test("Phase order groups by the linked phase, then No phase yet, then Outside the process, keeping waits-on order", () => {
  const process = processFixture({
    links: {
      "KAI-1": { phase: "planning", step: "concept", source: "human", updatedAt: NOW },
      "KAI-2": { phase: "phase0", step: "scaffolding", source: "human", updatedAt: NOW },
      "KAI-3": { phase: "planning", step: null, source: "human", updatedAt: NOW },
      "KAI-4": { phase: "planning", step: "research", source: "human", updatedAt: NOW },
    },
    dependencies: { "KAI-1": ["KAI-4"] },
  });
  const tasks = [...TASKS(), taskView({ task_id: "t5", key: "KAI-5", title: "No link", order_key: "e0", status: "backlog", agents: [] })];
  assert.deepEqual(sortTasks(tasks, "phase", process).map((t) => t.key), ["KAI-4", "KAI-1", "KAI-2", "KAI-5", "KAI-3"]);
  assert.equal(SORT_LABELS.phase, "Phase order");
  assert.deepEqual(availableSortModes(false), ["queue", "priority", "state", "updated"]);
  assert.deepEqual(availableSortModes(true), ["queue", "priority", "state", "updated", "phase"]);
  assert.equal(resolvedSort("phase", false), "queue");
  assert.match(renderToStaticMarkup(createElement(PhaseHeading, { title: "Planning", count: 2 })), /role="heading"[^>]*><span>Planning<\/span><span class="dev-caption">2</);
});

test("a card shows its step chip and the Waits on line; the chip menu lists each phase's steps, then Outside the process", async () => {
  const process = processFixture({
    links: { "KAI-2": { phase: "phase0", step: "scaffolding", source: "human", updatedAt: NOW } },
    dependencies: { "KAI-2": ["KAI-1", "KAI-4"] },
  });
  const { dev } = await loaded();
  const tasks = TASKS();
  const development = { process, dev, openTasks: tasks };
  assert.equal(stepChipLabel(process, "KAI-2"), "Phase 0 · Scaffolding & environment");
  const chip = renderToStaticMarkup(createElement(StepChip, { task: tasks[1], development }));
  assert.match(chip, /Phase 0 · Scaffolding &amp; environment/);
  const waits = renderToStaticMarkup(createElement(WaitsOnLine, { task: tasks[1], development }));
  assert.match(waits, /Waits on/);
  assert.match(waits, /KAI-1[\s\S]*→[\s\S]*KAI-4/);
  assert.equal(renderToStaticMarkup(createElement(WaitsOnLine, { task: tasks[0], development })), "");

  const linked = [];
  const items = linkMenuItems(process, "kai-2", (step) => linked.push(step));
  assert.deepEqual(items.filter((i) => i.kind === "section").map((i) => i.label), DEVELOPMENT_PHASES.map((p) => PHASE_TITLES[p]));
  assert.equal(items.at(-1).label, "Outside the process");
  assert.equal(items.find((i) => i.label === "Scaffolding & environment").checked, true);
  items.at(-1).onSelect();
  assert.deepEqual(linked, [null]);
});

test("the Link to step and Dependencies sheets pick a phase from a Select and prerequisites with Checkboxes", async () => {
  const process = processFixture({
    links: { "KAI-2": { phase: "phase0", step: "scaffolding", source: "human", updatedAt: NOW } },
    dependencies: { "KAI-2": ["KAI-1"] },
  });
  const { dev } = await loaded();
  const tasks = TASKS();
  const development = { process, dev, openTasks: tasks };
  const link = renderToStaticMarkup(createElement(LinkStepForm, { task: tasks[1], development, onClose: () => {} }));
  assert.match(link, /data-slot="field"[\s\S]*?>Phase<\/label><span data-slot="select"[^>]*><select/);
  for (const p of DEVELOPMENT_PHASES) assert.ok(link.includes(`value="${p}"`), `phase option ${p}`);
  assert.match(link, /<option value="planning"[^>]*>Planning \(current\)</);
  // Plain buttons, the linked step marked current; Outside the process is the last row of the same list.
  assert.doesNotMatch(link, /role="(listbox|option)"|aria-selected/);
  assert.match(link, /<div class="dev-sheet-list" role="group" aria-label="Phase 0 steps">/);
  assert.match(link, /<button type="button" aria-current="true" class="dev-sheet-option"><strong>Scaffolding &amp; environment<\/strong>/);
  assert.equal(link.split('aria-current="true"').length - 1, 1, "one current row");
  assert.match(link, /<button type="button" class="dev-sheet-option"><strong>Outside the process<\/strong>[\s\S]*?<\/button><\/div>/);
  assert.match(link, /data-slot="button"[^>]*>[\s\S]*?>Unlink</);
  const outside = renderToStaticMarkup(createElement(LinkStepForm, {
    task: tasks[1], development: { ...development, process: processFixture({ links: { "KAI-2": { phase: "phase0", step: null, source: "human", updatedAt: NOW } } }) }, onClose: () => {},
  }));
  assert.match(outside, /<button type="button" aria-current="true" class="dev-sheet-option"><strong>Outside the process<\/strong>/);

  const deps = renderToStaticMarkup(createElement(DependenciesForm, { task: tasks[1], development, onClose: () => {} }));
  assert.match(deps, /data-slot="checkbox"[\s\S]*?role="checkbox" aria-checked="true"[\s\S]*?KAI-1/);
  assert.match(deps, /role="checkbox" aria-checked="false"[\s\S]*?KAI-4/);
  assert.match(deps, /data-variant="primary"[^>]*>[\s\S]*?>Done</);
});

// ----------------------------------------------------------------------- viewer

test("the viewer bar marks a step document reviewed through set_artifact_checked", async () => {
  const artifacts = [{ artifact: "research.md", file: "research.md", step_id: "research", exists: true, checked: false }];
  const { bridge, dev } = await loaded({ get: devGet(processFixture(), { artifacts }) });
  const html = renderToStaticMarkup(createElement(ReviewBarView, { dev, snap: dev.current, projectId: "p1", path: "research.md", text: "# Research" }));
  assert.match(html, /data-slot="button"[^>]*aria-label="Mark research\.md reviewed" aria-pressed="false"[^>]*>[\s\S]*?>Mark reviewed</);
  assert.match(html, /Research &amp; system design/);
  assert.equal(renderToStaticMarkup(createElement(ReviewBarView, { dev, snap: dev.current, projectId: "p1", path: "notes.md", text: "" })), "");
  await dev.mutate({ kind: "set_artifact_checked", step: "research", artifact: "research.md", checked: true });
  assert.deepEqual(mutateCalls(bridge)[0].body.op, { kind: "set_artifact_checked", step: "research", artifact: "research.md", checked: true });
});

// ----------------------------------------------------------------------- project map

test("the project map lays out phase columns in dependency order, with ghost tasks", () => {
  const layout = layoutProjectMap({
    tasks: [
      { id: "KAI-1", title: "Concept", phase: "planning", step: "concept" },
      { id: "KAI-4", title: "Research", phase: "planning", step: "research" },
      { id: "KAI-3", title: "Chore", phase: "planning", step: null },
      { id: "KAI-9", title: "Loose" },
    ],
    ghosts: [{ title: "Scaffold", phase: "phase0", step: "scaffolding" }],
    edges: [{ from: "KAI-4", to: "KAI-1" }],
  });
  assert.deepEqual(layout.columns, ["Planning", "Phase 0", "No phase yet", "Outside the process"]);
  const planning = layout.nodes.filter((n) => n.column === 0).map((n) => n.id);
  assert.deepEqual(planning, ["KAI-4", "KAI-1"]);
  assert.equal(layout.edges.length, 1);
  assert.ok(layout.nodes.some((n) => n.ghost && n.title === "Scaffold"));
});

// KAI-183: kairosd lists contracts by absolute path; Open (Settings › Harness and the Process view)
// must hand the workbench the project-relative name, or the panel validator refuses it and the
// click only closes Settings onto Supervise.
test("contract Open paths are project-relative and the viewer's sign-off bar matches them", () => {
  const dir = "/Users/x/Library/Application Support/Kairos/projects/p1";
  const live = { role: "engineering", file: `${dir}/agent-contract.md`, draft_file: `${dir}/agent-contract.draft.md`, has_draft: false, file_exists: true, state: "live", lint: [] };
  const drafted = { role: "orchestrator", file: `${dir}/orchestration.md`, draft_file: `${dir}/orchestration.draft.md`, has_draft: true, file_exists: true, state: "unsigned", lint: [] };
  const root = { kind: "project", project_id: "p1" };
  assert.equal(contractOpenPath(live), "agent-contract.md");
  assert.equal(contractOpenPath(drafted), "orchestration.draft.md");
  for (const status of [live, drafted]) {
    assert.notEqual(parseParams("document", { root, path: contractOpenPath(status) }), null);
    assert.equal(parseParams("document", { root, path: status.has_draft ? status.draft_file : status.file }), null, "the absolute path is what the validator refused");
  }
  const contracts = { contracts: [live, drafted] };
  assert.deepEqual(contractForPath(contracts, "agent-contract.md"), { status: live, isDraft: false });
  assert.deepEqual(contractForPath(contracts, "orchestration.draft.md"), { status: drafted, isDraft: true });
  assert.equal(contractForPath(contracts, "plan.md"), null);
});

// ----------------------------------------------------------------------- keyboard and quiet states

test("a started step offers Mark incomplete in a ⋯ menu as well as on the marker's right-click", async () => {
  const process = processFixture({ steps: { concept: { status: "done", updatedAt: NOW, source: "human", checkedArtifacts: [] } } });
  const { bridge, dev, model } = await loaded({ get: devGet(process) });
  const ctx = boardCtx(dev, model);
  const html = renderToStaticMarkup(createElement(ProcessBoard, { ctx, maximized: true }));
  // Only the done step has the menu; pending steps have nothing to undo.
  assert.equal(html.split("dev-step-menu").length - 1, 1);
  assert.match(html, /data-step-id="concept"[\s\S]*?<button type="button" data-slot="menu-trigger"[^>]*class="[^"]*dev-step-menu" aria-label="Concept declaration: more actions"/);
  const items = stepMenuItems(ctx, stepsIn("planning")[0]);
  assert.deepEqual(items.map((i) => i.label), ["Mark incomplete"]);
  items[0].onSelect();
  await settle(5);
  assert.deepEqual(mutateCalls(bridge).at(-1).body.op, { kind: "set_step_status", step: "concept", status: "pending" });
  // A phase other than the current one is view-only: no menu.
  const later = renderToStaticMarkup(createElement(ProcessBoard, { ctx: { ...ctx, process: { ...process, currentPhase: "phase0" } }, maximized: true }));
  assert.doesNotMatch(later, /dev-step-menu/);
});

test("Module files is a disclosure with a chevron; the optional badge has no aria-label over its text", async () => {
  const { dev, model } = await loaded();
  const html = renderToStaticMarkup(createElement(ProcessBoard, { ctx: boardCtx(dev, model), maximized: true }));
  assert.match(html, /aria-expanded="false" title="Browse the module folder[^"]*"><svg[^>]*class="lucide lucide-folder"[\s\S]*?<span class="ui-button-label">Module files<\/span><svg[^>]*class="lucide lucide-chevron-right"/);
  assert.doesNotMatch(html, /aria-label="Module files/);
  assert.doesNotMatch(html, /data-slot="badge"[^>]*aria-label/);
});

test("a contract's ⋯ menu offers Discard draft and Revoke sign-off, as its right-click menu does", async () => {
  const signed = { role: "engineering", file: "/p/agent-contract.md", draft_file: "/p/agent-contract.draft.md", has_draft: true, file_exists: true, state: "pending", lint: [], signoff: { signedAt: NOW } };
  const { dev, model } = await loaded();
  const ctx = boardCtx(dev, model);
  const actions = contractActions(ctx, signed);
  assert.deepEqual(actions.map((i) => [i.label, i.danger === true]), [["Discard draft", false], ["Revoke sign-off", true]]);
  const items = documentInfoItems({ ctx, description: "d", taskKeys: [], guidelines: [], open: () => {}, name: "agent-contract.md", actions });
  assert.deepEqual(items.filter((i) => i.kind === undefined).map((i) => i.label), ["Open document", "Discard draft", "Revoke sign-off"]);
  assert.deepEqual(contractActions(ctx, { ...signed, has_draft: false, signoff: undefined }), []);
  // The card renders a ⋯ menu next to each chip.
  const card = renderToStaticMarkup(createElement(ContractsCard, { ctx: { ...ctx, snap: { ...ctx.snap, contracts: { contracts: [signed] } } } }));
  assert.match(card, /aria-label="Engineering contract, changes pending sign-off, draft waiting"[\s\S]*?aria-label="Document information: \/p\/agent-contract\.md"/);
});

test("task chips and the project map share one status tone", async () => {
  assert.deepEqual(["backlog", "in-progress", "qa", "resolved", "cancelled", "other"].map(taskStatusTone), ["neutral", "info", "review", "success", "neutral", "neutral"]);
  const process = processFixture({ links: { "KAI-1": { phase: "planning", step: "concept", source: "human", updatedAt: NOW } } });
  const { dev, model } = await loaded({ get: devGet(process, { tickets: [{ id: "KAI-1", title: "Write the concept", summary: "", status: "in-progress", isOpen: true }] }) });
  const html = renderToStaticMarkup(createElement(ProcessBoard, { ctx: boardCtx(dev, model), maximized: true }));
  assert.match(html, /data-task-key="KAI-1"[^>]*><span data-slot="status-dot" data-tone="info"/);
  const map = renderToStaticMarkup(createElement(ProjectMapView, { map: { path: "", tasks: [{ id: "KAI-1", title: "A", phase: "planning", step: "concept", status: "qa", agents: 0 }], ghosts: [], edges: [] }, onTask() {} }));
  assert.match(map, /<circle class="dev-map-status" data-tone="review"/);
});

test("the viewer's Live badge is named by its text", async () => {
  const live = { role: "engineering", file: "agent-contract.md", draft_file: "agent-contract.draft.md", has_draft: false, file_exists: true, state: "live", lint: [] };
  const { dev } = await loaded();
  const html = renderToStaticMarkup(createElement(ReviewBarView, { dev, snap: { ...dev.current, contracts: { contracts: [live] } }, projectId: "p1", path: "agent-contract.md", text: "x" }));
  assert.match(html, /^<span data-slot="badge" data-tone="neutral" class="ui-badge ui-tone-neutral" title="Signed off\.[^"]*">Live<\/span>$/);
});
