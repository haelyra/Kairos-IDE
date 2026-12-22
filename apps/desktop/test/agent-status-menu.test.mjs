// KAI-335: the agent pane's status opens the agent's menu (Archive agent, Complete task, …), and a choice
// there sends the same commands as the queue row's menu. The actions come from useAgentActions, mounted
// here in a harness that lists them as buttons (Radix menus open only in a real browser:
// test/live/demo/scenarios.status-menu.mjs opens them there).
import assert from "node:assert/strict";
import { test } from "node:test";
import { click, installFakeDom } from "./fake-dom.mjs";
import { FakeBridge, PROJECT, agentView, statusView, taskView } from "./fake-bridge.mjs";

const document = installFakeDom();
Object.assign(globalThis.window, { innerWidth: 1200, innerHeight: 800 });
const { createElement, useSyncExternalStore } = await import("react");
const { createRoot } = await import("react-dom/client");
const { renderToStaticMarkup } = await import("react-dom/server");
const { AgentPane } = await import("../dist/renderer/AgentPane.js");
const { useAgentActions } = await import("../dist/renderer/agent-actions.js");
const { AgentModel } = await import("../dist/renderer/agent-state.js");
const { ListModel } = await import("../dist/renderer/load.js");

const NOW = Date.now();
/** The menu's items as buttons (a note as text), the confirm strip, and the failure. */
/** A Play control, as agent-run.ts gives one for a sleeping agent that can resume. */
const PLAY = { action: "play", label: "Play agent", title: "Resume it", busy: false, blocked: null, note: null };

function Harness({ bridge, loads, model }) {
  const state = useSyncExternalStore((notify) => model.subscribe(notify), () => model.current);
  const menu = useAgentActions(bridge, loads, model, () => model.refresh());
  const items = state.vm === null ? [] : menu.items(PLAY, () => {}, NOW);
  return createElement("div", null,
    ...items.map((item, i) => item.kind === "note" ? createElement("p", { key: i }, item.label)
      : item.onSelect !== undefined ? createElement("button", { key: i, className: "item", onClick: item.onSelect }, item.label) : null),
    menu.pending === null ? null : createElement("div", { role: "alertdialog" }, menu.pending.confirm, createElement("button", { onClick: menu.confirm }, menu.pending.label)),
    menu.error === null ? null : createElement("span", { role: "alert" }, menu.error));
}

async function until(what, read) {
  for (let i = 0; i < 400; i++) { const value = read(); if (value) return value; await new Promise((resolve) => setTimeout(resolve, 5)); }
  assert.fail(`never: ${what}`);
}
/** What an update changes: its body without the command's own fields. */
const changesOf = (call) => Object.fromEntries(Object.entries(call.body).filter(([field]) => !["command_id", "agent_id", "task_id", "expected_revision"].includes(field)));
const asleep = (over = {}) => agentView({ provider: "claude", runtime: null, revision: 3, status: statusView({ state: "sleeping", ended: "exited" }), ...over });

/** The pane of `agent`, whose task is in the list unless `listed` is false (a pane left open from another project). */
async function mount(t, { agent = asleep(), others = [], listed = true, bridge = new FakeBridge() } = {}) {
  let task = taskView({ title: "Ship it", agents: [agent, ...others] });
  bridge.on("project.list", async () => ({ projects: [PROJECT], next_cursor: null }));
  bridge.on("task.list", async () => ({ tasks: listed ? [task] : [], next_cursor: null }));
  bridge.on("task.get", async () => ({ task }));
  bridge.on("agent.get", async () => ({ agent }));
  bridge.on("attention.list", async () => ({ records: [], next_cursor: null }));
  bridge.on("agent.update", async (body) => { agent = { ...agent, ...changesOf({ body }), revision: agent.revision + 1 }; task = { ...task, agents: [agent, ...others] }; return { agent }; });
  bridge.on("task.update", async (body) => { task = { ...task, ...changesOf({ body }), revision: task.revision + 1 }; return { task }; });
  bridge.on("status.feedback", async () => ({}));
  const loads = new ListModel(bridge);
  bridge.ksp.onEvent((msg) => loads.handleMessage(msg));
  await loads.load();
  const model = new AgentModel(loads, agent.agent_id);
  model.start();
  const container = document.body.appendChild(document.createElement("div"));
  const root = createRoot(container);
  root.render(createElement(Harness, { bridge, loads, model }));
  t.after(() => { root.unmount(); document.body.removeChild(container); model.dispose(); loads.dispose(); });
  const items = () => container.all((n) => n.getAttribute("class") === "item");
  return {
    bridge, container,
    open: async () => (await until("the menu", () => items().length > 0 && items())).map((n) => n.textContent),
    pick: (label) => click(container, items().find((n) => n.textContent === label)),
  };
}

test("the pane's status is the menu's button, and the ⋯ button opens the same menu", () => {
  const bridge = new FakeBridge();
  const loads = new ListModel(bridge);
  const agent = asleep();
  const model = { current: { vm: { agent, task: taskView({ agents: [agent] }) }, stale: false, error: null }, subscribe: () => () => {}, start() {}, dispose() {}, refresh() {} };
  const html = renderToStaticMarkup(createElement(AgentPane, { bridge, loads, agentId: agent.agent_id, stateModel: model }));
  assert.match(html, /<button type="button" data-slot="menu-trigger" data-variant="text" class="ui-menu-text status-line tone-[^"]*" aria-label="sleeping · [^"]+\. Agent options"[^>]*aria-haspopup="menu"/);
  assert.match(html, /aria-label="Agent options"/);
});

test("the menu has the agent and task actions", async (t) => {
  const labels = await (await mount(t)).open();
  for (const label of ["Agent done", "Archive agent", "Cancel agent", "Complete task", "Archive task", "Cancel task"]) assert.ok(labels.includes(label), `${label} in ${labels.join(", ")}`);
});

test("Archive agent archives only the agent; Complete task also completes the task, listed or not", async (t) => {
  const archive = await mount(t);
  await archive.open();
  archive.pick("Archive agent");
  await until("agent.update", () => archive.bridge.callsOf("agent.update").length === 1);
  assert.deepEqual(changesOf(archive.bridge.callsOf("agent.update")[0]), { resolution: "archived" });
  assert.equal(archive.bridge.callsOf("task.update").length, 0);
  for (const listed of [true, false]) {
    const complete = await mount(t, { listed });
    await complete.open();
    complete.pick("Complete task");
    await until(`task.update, listed ${listed}`, () => complete.bridge.callsOf("task.update").length === 1);
    assert.deepEqual(changesOf(complete.bridge.callsOf("agent.update")[0]), { resolution: "completed" });
    assert.deepEqual(changesOf(complete.bridge.callsOf("task.update")[0]), { status: "resolved" });
  }
});

test("Cancel task asks first, and a refused action says why in the header", async (t) => {
  const pane = await mount(t);
  pane.bridge.on("agent.update", async () => new Error("no room"));
  await pane.open();
  pane.pick("Cancel task");
  const confirm = await until("the confirm", () => pane.container.all((n) => n.getAttribute("role") === "alertdialog")[0]);
  assert.match(confirm.textContent, /Cancel task/);
  assert.equal(pane.bridge.callsOf("agent.update").length, 0, "nothing is sent before the answer");
  click(pane.container, confirm.all((n) => n.textContent === "Cancel task" && n.nodeName === "BUTTON")[0]);
  await until("the failure", () => pane.container.textContent.includes("Nothing changed; the agent was not marked"));
  assert.equal(pane.bridge.callsOf("task.update").length, 0);
});

test("beside a live agent the task actions give way to a note", async (t) => {
  const pane = await mount(t, { others: [agentView({ agent_id: "a2" })] });
  const labels = await pane.open();
  assert.ok(labels.includes("Archive agent")); assert.ok(!labels.includes("Complete task"));
  assert.match(pane.container.textContent, /1 other agent is still running/);
});

test("a paired phone and another Mac's agent get Play and no agent or task actions", async (t) => {
  const phone = Object.defineProperty(new FakeBridge(), "control", { value: { onState: () => () => {} } });
  const remote = asleep({ host: { host_id: "h2", label: "MacBook", online: true } });
  for (const options of [{ bridge: phone }, { agent: remote }]) {
    assert.deepEqual(await (await mount(t, options)).open(), ["Play agent"]);
  }
});
