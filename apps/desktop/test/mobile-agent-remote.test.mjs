// KAI-094 lane D round 2: the phone's agent view over the gateway, and New
// task from the phone.
//
// The bug: the maintainer opened an agent on the paired iPhone and got "agent.get
// failed: Not connected to your Mac" while the app was plainly connected.
// iOS cuts the app's sockets when it leaves the foreground, so the control
// connection reconnects often; the agent screen's first agent.get landed in
// that gap and the bridge refused it at once. A resumed connection replays
// events rather than starting a new load, so nothing read the agent again and
// the error stayed. These tests open the agent screen on a live mock-gateway
// connection, across a reconnect.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createRemoteBridge, GatewayClient, MemoryDeviceStore, pairDevice, remoteOpener, RemoteControl } from "@kairos/remote-web/client";
import { MOCK_IDS, startMockGateway } from "../../remote-web/dev/mock-gateway.mjs";
import { AgentModel } from "../dist/renderer/agent-state.js";
import { ListModel } from "../dist/renderer/load.js";
import { noticeWords } from "../dist/renderer/agent-notices.js";
import { chatPrefs, DEFAULT_CHAT_PREFS } from "../dist/renderer/chat/chat-prefs.js";
import { AgentBody, SEND_LABEL, promptInputScale, promptTextSize } from "../dist/renderer/mobile/AgentScreen.js";
import { DEFAULT_TERMINAL_PREFS, saveTerminalPrefs } from "../dist/renderer/mobile/preferences.js";
import { demoBridge } from "../dist/renderer/mobile/demo-bridge.js";
import { accessReason, allows, deviceAccess, scopedProjects } from "../dist/renderer/mobile/device-access.js";
import { NewAgentForm, NewAgentSheet, NewTaskForm, NewTaskSheet } from "../dist/renderer/queue/Sheets.js";
import { TasksScreen } from "../dist/renderer/mobile/TasksScreen.js";
import { FakeBridge, PROJECT, agentView, statusView, taskView } from "./fake-bridge.mjs";
import { agentChipItems, menuSection } from "./sheet-frame.mjs";

async function until(predicate, what, ms = 5_000) {
  const deadline = Date.now() + ms;
  while (!predicate()) {
    if (Date.now() > deadline) throw new Error(`timed out: ${what}`);
    await new Promise((r) => setTimeout(r, 5));
  }
}

/** A paired phone on the mock gateway: control, bridge, and the list loaded as the shell loads it. */
async function livePhone(t, { access = "respond", reconnectWaitMs } = {}) {
  const gateway = await startMockGateway();
  const fetchImpl = (url, init) => fetch(url, { ...init, headers: { ...init.headers, origin: gateway.origin } });
  const socket = (url, protocols) => new WebSocket(url, { protocols, headers: { origin: gateway.origin } });
  const client = new GatewayClient(gateway.origin, fetchImpl);
  const store = new MemoryDeviceStore();
  await pairDevice(client, store, gateway.makeOffer(access), "Test phone");
  const device = await store.load();
  const open = remoteOpener({ gateway: client, socket, device: async () => ({ device_id: device.device_id, privateKey: device.key.privateKey }), timeoutMs: 5_000 });
  const control = new RemoteControl(open);
  const bridge = createRemoteBridge(control, open, reconnectWaitMs === undefined ? {} : { reconnectWaitMs });
  const list = new ListModel(bridge);
  t.after(async () => { list.dispose?.(); control.stop(); await gateway.close(); });
  control.start();
  await control.whenOnline();
  bridge.ksp.onEvent((msg) => list.handleMessage(msg));
  await list.load();
  assert.equal(list.current.phase, "ready");
  return { gateway, control, bridge, list, device };
}

test("the agent screen opened during a reconnect loads the agent once the link is back (regression)", async (t) => {
  const { gateway, control, list } = await livePhone(t);
  gateway.dropAll(); // iOS cut the sockets; the app is back in the foreground.
  await until(() => control.state.state !== "online", "the link notices the drop");
  const agent = new AgentModel(list, MOCK_IDS.agents[0]);
  t.after(() => agent.dispose());
  agent.start(); // The person taps the agent while the link reconnects.
  await until(() => agent.current.vm !== null || agent.current.error !== null, "agent.get settles");
  assert.equal(agent.current.error, null, "no 'Not connected to your Mac'");
  assert.equal(agent.current.vm.agent.agent_id, MOCK_IDS.agents[0]);
  assert.equal(control.state.state, "online");
});

test("the agent screen on a steady live link shows status, attention with Dismiss, and a read-only terminal for Respond", async (t) => {
  const { control, bridge, list } = await livePhone(t, { access: "respond" });
  const agent = new AgentModel(list, MOCK_IDS.agents[0]);
  t.after(() => agent.dispose());
  agent.start();
  await until(() => agent.current.vm !== null, "agent.get");
  const device = deviceAccess(bridge);
  assert.deepEqual({ kind: device.kind, access: device.access, online: device.online }, { kind: "remote", access: "respond", online: true });
  const html = renderToStaticMarkup(createElement(AgentBody, {
    bridge, agentId: MOCK_IDS.agents[0], state: agent.current, device, now: Date.now(), onBack() {}, onRetry() {},
    terminal: { handle: null, leaseHeld: false, ended: false, handleRef() {}, onLeaseChange() {}, onExit() {} },
  }));
  // KAI-158: the task's name and the agent's share one line; an agent with no title goes by its CLI.
  assert.match(html, /<h2><span class="m-line-task">Tailscale remote access<\/span><span class="m-line-agent"> · [A-Z][a-z]+<\/span><\/h2>/);
  const vm = agent.current.vm;
  const titled = renderToStaticMarkup(createElement(AgentBody, {
    bridge, agentId: MOCK_IDS.agents[0], state: { ...agent.current, vm: { ...vm, agent: { ...vm.agent, title: "Check the pairing page" } } }, device, now: Date.now(), onBack() {}, onRetry() {},
    terminal: { handle: null, leaseHeld: false, ended: false, handleRef() {}, onLeaseChange() {}, onExit() {} },
  }));  const fromList = renderToStaticMarkup(createElement(AgentBody, {
    bridge, agentId: MOCK_IDS.agents[0], state: { ...agent.current, vm }, device, now: Date.now(), onBack() {}, backTo: "Agents", onRetry() {},
    terminal: { handle: null, leaseHeld: false, ended: false, handleRef() {}, onLeaseChange() {}, onExit() {} },
  }));  assert.match(fromList, /aria-label="Back to Agents"/, "an agent opened from the Agent tab's list goes back to it");

  assert.match(titled, /<span class="m-line-task">Tailscale remote access<\/span><span class="m-line-agent"> · Check the pairing page<\/span>/);
  assert.match(titled, /<span class="m-dim">[A-Z][a-z]+ · <\/span><span data-testid="agent-status">needs approval/, "its CLI moves to the status line");
  assert.match(html, /^<div class="[^"]*m-agent-screen[^"]*"><div class="m-agent-line"><button data-slot="icon-button"[^>]*aria-label="Back to Tasks"[^>]*class="[^"]*m-back/, "that line is the first one");
  assert.match(html, /<\/h2><button data-slot="icon-button"[^>]*aria-label="Hide task info"[^>]*class="[^"]*m-fold"[^>]*aria-expanded="true"/, "KAI-158: the arrow that folds the task info");
  assert.match(html, /data-testid="agent-status">needs approval · \d+ [a-z]+</);
  assert.doesNotMatch(html, /<h3>Needs attention/, "the status line already says it needs you");
  assert.match(html, /Run `pnpm run ci:quick` in the lane worktree\?/);
  assert.match(html, />Dismiss<\/span><\/button>/, "Respond may dismiss");
  assert.match(html, /class="terminal-wrap"/);
  assert.match(html, /Read-only\. Needs Operate access: change it under Devices on your Mac\./);
  assert.doesNotMatch(html, new RegExp(SEND_LABEL));
  assert.doesNotMatch(html, /Take control/);
  // Dismiss goes through as attention.set acknowledge on the live link.
  const attentionId = MOCK_IDS.attention[0];
  const result = await bridge.ksp.call("attention.set", { command_id: "0193a6f0-0000-7000-8000-00000000ff01", op: "acknowledge", attention_id: attentionId });
  assert.ok(result);
  control.stop();
});

test("Operate shows the ⏎ prompt line and Take control; Observe hides Dismiss with the reason", () => {
  const fake = new FakeBridge();
  const state = {
    vm: {
      agent: agentView({ status: statusView({ state: "waiting_approval" }), activity: "Waiting on the ci:quick approval", activity_at: new Date(Date.now() - 120_000).toISOString(),
        attention: [{ attention_id: "x1", kind: "waiting_approval", summary: "Run it?", source: "hook", raised_at: new Date(Date.now() - 60_000).toISOString(), resolved_at: null, acknowledged_at: null }] }),
      task: taskView(),
    },
    stale: false, error: null,
  };
  const render = (device) => renderToStaticMarkup(createElement(AgentBody, {
    bridge: fake, agentId: "a1", state, device, now: Date.now(), onBack() {}, onRetry() {},
    terminal: { handle: null, leaseHeld: false, ended: false, handleRef() {}, onLeaseChange() {}, onExit() {} },
  }));
  const operate = render({ kind: "remote", access: "operate", projectScope: "all", online: true });
  assert.match(operate, new RegExp(`>${SEND_LABEL}</button>`));
  assert.match(operate, />Take control<\/span><\/button>/);
  assert.match(operate, />Dismiss<\/span><\/button>/);
  assert.match(operate, /Waiting on the ci:quick approval<\/span> <span class="m-dim">activity · 2 min/, "latest summary with source and age");
  const observe = render({ kind: "remote", access: "observe", projectScope: "all", online: true });
  assert.doesNotMatch(observe, />Dismiss<\/span><\/button>/);
  assert.match(observe, /Needs Respond access: change it under Devices on your Mac\./);
  const demo = render(deviceAccess(demoBridge()));
  assert.match(demo, /Demo data: pair with your Mac to use this\./);
  assert.doesNotMatch(demo, /Take control/);
  // The desktop's own bridge in the mobile layout keeps its keyboard: no phone-only controls.
  const local = render(deviceAccess(fake));
  assert.doesNotMatch(local, /Take control|Read-only/);
});

test("KAI-176: the prompt line is the terminal's last line, sized from Settings › Terminal", (t) => {
  t.after(() => saveTerminalPrefs(DEFAULT_TERMINAL_PREFS, null));
  const state = { vm: { agent: agentView({ status: statusView({ state: "waiting_input" }) }), task: taskView() }, stale: false, error: null };
  const render = (device) => renderToStaticMarkup(createElement(AgentBody, {
    bridge: new FakeBridge(), agentId: "a1", state, device, now: Date.now(), onBack() {}, onRetry() {},
    terminal: { handle: null, leaseHeld: false, ended: false, handleRef() {}, onLeaseChange() {}, onExit() {} },
  }));
  const operate = { kind: "remote", access: "operate", projectScope: "all", online: true };
  const terminal = (html) => html.slice(html.indexOf('<section class="m-terminal"'), html.indexOf("</section>", html.indexOf('<section class="m-terminal"')));
  // Inside the terminal section, after the terminal, not a box below it.
  const html = render(operate);
  assert.match(terminal(html), /<form class="m-send" style="font-size:13px">.*aria-label="Message to the agent"/s);
  assert.doesNotMatch(html.slice(html.indexOf("</section>", html.indexOf('<section class="m-terminal"'))), /m-send/);
  // A text size change in Settings reaches the prompt line; the field stays 16 px, scaled, so iOS does not zoom.
  saveTerminalPrefs({ lineBreaks: "wrap", textSize: 15 }, null);
  const larger = terminal(render(operate));
  assert.match(larger, /<form class="m-send" style="font-size:15px">/);
  assert.match(larger, /<textarea[^>]*style="font-size:16px;width:106\.66\d*%;transform:scale\(0\.9375\)"/);
  saveTerminalPrefs({ lineBreaks: "wrap", textSize: 17 }, null);
  assert.match(terminal(render(operate)), /<textarea[^>]*style="font-size:17px"/);
  // Match the Mac turns the text size setting off: the prompt line uses the default size.
  saveTerminalPrefs({ lineBreaks: "mac", textSize: 17 }, null);
  assert.match(terminal(render(operate)), /<form class="m-send" style="font-size:13px">/);
  // KAI-176: the terminal section carries the terminal theme's colors for the prompt line.
  assert.match(html, /<section class="m-terminal" aria-label="Terminal" style="--m-term-bg:#[0-9a-f]{6};--m-term-fg:#[0-9a-f]{6};--m-term-dim:#[0-9a-f]{6}">/);
  // No prompt line without Operate, or on the desktop's own bridge.
  assert.doesNotMatch(render({ kind: "remote", access: "respond", projectScope: "all", online: true }), /m-send/);
  assert.doesNotMatch(render(deviceAccess(new FakeBridge())), /m-send/);
  assert.deepEqual([11, 13, 16, 17].map((size) => promptInputScale(size)), [
    { font: 16, scale: 11 / 16 }, { font: 16, scale: 13 / 16 }, { font: 16, scale: 1 }, { font: 17, scale: 1 },
  ]);
  assert.equal(promptTextSize({ lineBreaks: "wrap", textSize: 11 }), 11);
});

test("a call made while the link is down waits for it; a Mac that stays away still fails, plainly", async (t) => {
  const { gateway, control, bridge } = await livePhone(t, { reconnectWaitMs: 300 });
  gateway.setDown(true);
  gateway.dropAll();
  await until(() => control.state.state === "reconnecting", "reconnecting");
  await assert.rejects(bridge.ksp.call("project.list", { cursor: null, limit: 10 }), (e) => e.code === "E_DISCONNECTED" && e.message === "Not connected to your Mac");
  gateway.setDown(false);
  const answer = await bridge.ksp.call("project.list", { cursor: null, limit: 10 }).catch((e) => e);
  // After setDown(false) the call nudges a retry and waits; it may need one more backoff step.
  if (answer instanceof Error) {
    await until(() => control.state.state === "online", "back online", 10_000);
    assert.ok((await bridge.ksp.call("project.list", { cursor: null, limit: 10 })).projects);
  } else assert.ok(answer.projects);
});

test("probe replaces a connection that stopped answering", async () => {
  let opened = 0;
  const conns = [];
  const open = async () => {
    opened += 1;
    let close;
    const closed = new Promise((r) => { close = r; });
    let silent = false;
    const conn = {
      request: async (type, _body, opts) => {
        // iOS cut it; nothing answers, and the request times out as KspClientCore's does.
        if (silent) return new Promise((_, reject) => setTimeout(() => reject(new Error("request timed out")), opts?.timeoutMs ?? 30_000));
        if (type === "remote.whoami") return { ok: true, body: { device_id: "d", label: "p", access: "respond", project_scope: "all" } };
        return { ok: true, body: {} };
      },
      event() {}, input() {},
      close: () => close(),
      closed,
      closeReason: undefined,
      goSilent: () => { silent = true; },
    };
    conns.push(conn);
    return { conn, hello: { daemon_epoch: 1 } };
  };
  const control = new RemoteControl(open);
  control.start();
  await control.whenOnline();
  assert.equal(opened, 1);
  await control.probe(50); // A healthy connection stays.
  assert.equal(opened, 1);
  conns[0].goSilent();
  await control.probe(50);
  await until(() => opened === 2 && control.state.state === "online", "a fresh connection");
  control.stop();
});

test("device access: levels, reasons, and the device's projects", () => {
  const respond = { kind: "remote", access: "respond", projectScope: ["p1"], online: true };
  assert.equal(allows(respond, "respond"), true);
  assert.equal(allows(respond, "operate"), false);
  assert.equal(accessReason(respond, "operate"), "Needs Operate access: change it under Devices on your Mac.");
  assert.equal(accessReason(respond, "operate", "Starting an agent"), "Starting an agent needs Operate access: change it under Devices on your Mac.");
  assert.equal(accessReason({ ...respond, access: null }, "respond"), "Connecting to your Mac…");
  assert.deepEqual(scopedProjects([{ project_id: "p1" }, { project_id: "p2" }], ["p1"]).map((p) => p.project_id), ["p1"]);
  assert.equal(scopedProjects([{ project_id: "p1" }, { project_id: "p2" }], "all").length, 2);
});

function taskBridge() {
  const bridge = new FakeBridge();
  bridge.on("project.list", async () => ({ projects: [PROJECT, { project_id: "p2", name: "Other" }], next_cursor: null }));
  bridge.on("task.list", async () => ({ tasks: [], next_cursor: null }));
  bridge.on("attention.list", async () => ({ records: [], next_cursor: null }));
  return bridge;
}

test("New task on the phone is the desktop's NewTaskSheet; without Operate its launch toggle gives way to the reason", async () => {
  const bridge = taskBridge();
  const model = new ListModel(bridge);
  await model.load();
  const props = { bridge, model, projectId: "p1", projectName: "Kairos", onClose() {}, defaultOptionsOpen: true };
  const sheet = (extra) => renderToStaticMarkup(createElement(NewTaskForm, { ...props, ...extra }));
  assert.equal(NewTaskSheet(props).props.title, "New task in Kairos");
  const desktop = sheet({});
  assert.match(desktop, /<label for="[^"]+" class="ui-check-label">Start an agent<\/label>/);
  const operate = sheet({ canLaunch: true });
  assert.equal(operate, desktop, "Operate gets the desktop sheet unchanged");
  const respond = sheet({ canLaunch: false, launchNote: "Launching an agent needs Operate access: change it under Devices on your Mac." });
  assert.match(respond, /aria-label="Task prompt"/);
  assert.doesNotMatch(respond, /Start an agent/);
  assert.doesNotMatch(respond, /aria-label="Agent: /, "no agent menu without a launch");
  assert.match(respond, /Launching an agent needs Operate access: change it under Devices on your Mac\./);
  assert.match(respond, /Create task/);
});

test("the phone's Tasks screen offers New task by access level", async () => {
  const bridge = taskBridge();
  const model = new ListModel(bridge);
  await model.load();
  const withControl = (access) => ({ ksp: bridge.ksp, daemon: bridge.daemon, security: bridge.security, control: {
    state: { state: "online", whoami: { access, project_scope: "all" } }, lastWhoami: null, onState: () => () => {} } });
  const render = (b) => renderToStaticMarkup(createElement(TasksScreen, { bridge: b, model, selectedAgentId: null, onOpenAgent() {} }));
  assert.match(render(withControl("respond")), />New task<\/span><\/button>/);
  const observe = render(withControl("observe"));
  assert.doesNotMatch(observe, />New task<\/span><\/button>/);
  assert.match(observe, /New task: Needs Respond access: change it under Devices on your Mac\./);
  assert.doesNotMatch(render(bridge), /New task/, "the desktop's own bridge keeps its rail's New Task");
});

// KAI-094 lane D round 3: New agent on an existing task, Operate only, through the desktop's sheet.
test("the phone's Tasks screen offers New Agent on a tapped task at Operate only, and its sheet is the desktop's launch form", async () => {
  const bridge = taskBridge();
  const empty = taskView({ task_id: "t-empty", title: "Empty task", agents: [] });
  const busy = taskView({ task_id: "t-busy", title: "Busy task", agents: [agentView({ agent_id: "a-1", task_id: "t-busy" })] });
  bridge.on("task.list", async () => ({ tasks: [empty, busy], next_cursor: null }));
  bridge.on("task.get", async ({ task_id }) => ({ task: task_id === empty.task_id ? empty : busy }));
  const model = new ListModel(bridge);
  await model.load();
  assert.equal(model.current.phase, "ready", String(model.current.error));
  const withControl = (access) => ({ ksp: bridge.ksp, daemon: bridge.daemon, security: bridge.security, control: {
    state: { state: "online", whoami: { access, project_scope: "all" } }, lastWhoami: null, onState: () => () => {} } });
  const render = (b) => renderToStaticMarkup(createElement(TasksScreen, { bridge: b, model, selectedAgentId: null, onOpenAgent() {}, initialSelectedTaskId: "t-empty" }));
  const count = (html, re) => (html.match(re) ?? []).length;
  // The sheet the button opens: the desktop's NewAgentSheet, with the agent menu (provider, model, effort).
  const props = { bridge, task: empty, onClose() {}, onLaunched() {}, onPhase() {} };
  assert.equal(NewAgentSheet(props).props.title, "New agent on Empty task");
  const sheet = renderToStaticMarkup(createElement(NewAgentForm, props));
  assert.match(sheet, /aria-label="Agent: [^"]+"/);
  const chip = await agentChipItems(bridge);
  for (const section of ["Agent", "Model", "Effort"]) assert.ok(menuSection(chip.items, section).length > 0, section);
  assert.match(sheet, />Launch</);
  // KAI-114: the desktop rail's TaskCard, so its New Agent button, one per task.
  const operate = render(withControl("operate"));
  const newAgent = />New agent<\/span>/g;
  // A card shows New agent once it is selected (a tap): here the task with no agents.
  assert.equal(count(operate, newAgent), 1, "on the tapped task");
  for (const access of ["respond", "observe"]) {
    const html = render(withControl(access));
    assert.equal(count(html, newAgent), 0, access);
    assert.equal(count(html, /New agent: Needs Operate access: change it under Devices on your Mac\./g), 1, `${access}: the reason in its place`);
  }
  assert.equal(count(render(bridge), newAgent), 1, "the desktop's own bridge launches like its rail");
});

// A task that already has agents shows New agent once it is selected, as a click selects it on the desktop.
test("a tapped task card shows its New agent; a selected task that leaves the list is no longer selected", async () => {
  const bridge = taskBridge();
  const busy = taskView({ task_id: "t-busy", title: "Busy task", agents: [agentView({ agent_id: "a-1", task_id: "t-busy" })] });
  const other = taskView({ task_id: "t-other", title: "Other task", agents: [agentView({ agent_id: "a-2", task_id: "t-other" })] });
  let tasks = [busy, other];
  bridge.on("task.list", async () => ({ tasks, next_cursor: null }));
  bridge.on("task.get", async ({ task_id }) => ({ task: tasks.find((t) => t.task_id === task_id) ?? busy }));
  const model = new ListModel(bridge);
  await model.load();
  assert.equal(model.current.phase, "ready", String(model.current.error));
  const render = (initialSelectedTaskId) => renderToStaticMarkup(createElement(TasksScreen, { bridge, model, selectedAgentId: null, onOpenAgent() {}, initialSelectedTaskId }));
  const newAgent = />New agent<\/span>/g;
  const cardOf = (html, title) => html.slice(html.indexOf(`>${title}<`), html.indexOf(">Completed<"));
  assert.equal((render(null).match(newAgent) ?? []).length, 0, "nothing selected: cards with agents keep New agent out of the way");
  const tapped = render("t-busy");
  assert.equal((tapped.match(newAgent) ?? []).length, 1, "the tapped card, and only it");
  assert.ok(tapped.indexOf(">New agent<") > tapped.indexOf(">Busy task<") && tapped.indexOf(">New agent<") < tapped.indexOf(">Other task<"), "on the tapped card");
  assert.ok(cardOf(tapped, "Other task").indexOf(">New agent<") < 0);
  // The task completes elsewhere and leaves the open list: no card stays selected.
  tasks = [other];
  await model.load();
  assert.equal((render("t-busy").match(newAgent) ?? []).length, 0, "a selection of a task no longer listed is cleared");
});

test("the phone's sheets size to the visible area above the keyboard", async () => {
  const { trackVisualViewport } = await import("../dist/renderer/mobile/viewport.js");
  const listeners = {};
  const viewport = { height: 844, offsetTop: 0, addEventListener: (type, fn) => { listeners[type] = fn; }, removeEventListener: (type) => { delete listeners[type]; } };
  const props = {};
  const stop = trackVisualViewport(viewport, { setProperty: (name, value) => { props[name] = value; } });
  assert.deepEqual(props, { "--m-viewport-h": "844px", "--m-viewport-top": "0px" });
  viewport.height = 508.4; viewport.offsetTop = 12; // the keyboard opened
  listeners.resize();
  assert.deepEqual(props, { "--m-viewport-h": "508px", "--m-viewport-top": "12px" });
  stop();
  assert.deepEqual(Object.keys(listeners), []);
  assert.equal(typeof trackVisualViewport(undefined, { setProperty() {} }), "function");
  const { readFileSync } = await import("node:fs");
  const css = readFileSync(new URL("../src/renderer/mobile/mobile.css", import.meta.url), "utf8");
  // A sheet is a ui/Dialog in a portal on <body>, outside .m-shell, so the rules select on body:has(.m-shell).
  assert.match(css, /body:has\(\.m-shell\) \.fq-sheet \{[^}]*top: var\(--m-viewport-top, 0\);[^}]*height: var\(--m-viewport-h, 100dvh\)/);
  // A form's buttons are a ui FormActions, stuck on the sheet's bottom edge by ui.css; the phone adds the home indicator's inset.
  const ui = readFileSync(new URL("../src/renderer/ui/ui.css", import.meta.url), "utf8");
  assert.match(ui, /\.ui-dialog-body \.ui-form-actions \{[^}]*position: sticky; bottom: calc\(-1 \* var\(--dialog-body-pad-bottom\)\);/, "stuck on the sheet's bottom edge, not inside its padding");
  assert.match(css, /body:has\(\.m-shell\) \.fq-sheet \[data-slot="form-actions"\] \{ padding-bottom: calc\(var\(--space-2-5\) \+ env\(safe-area-inset-bottom\)\); \}/);
  assert.match(css, /body:has\(\.m-shell\) \.fq-launch-row \{ flex-direction: column; \}/);
  // The tab bar covered the sheet's Create row on the device (2026-12-02): hidden while a sheet is open.
  assert.match(css, /body:has\(\.m-shell\):has\(\.fq-sheet\) \.m-tabs \{ display: none; \}/);
});

// KAI-114: the phone switches projects from the top bar's project name, and sorts
// tasks with the desktop rail's modes; New task sits on the left of the toolbar.
test("the phone's top bar switches projects and the Tasks screen sorts like the desktop rail", async () => {
  const bridge = taskBridge();
  const other = { project_id: "p2", name: "Focus Queue" };
  bridge.on("project.list", async () => ({ projects: [{ project_id: "p1", name: "Kairos" }, other], next_cursor: null }));
  const older = taskView({ task_id: "t-old", title: "Older task", order_key: "a", priority: "low", updated_at: "2026-01-01T00:00:00Z", agents: [] });
  const newer = taskView({ task_id: "t-new", title: "Newer task", order_key: "b", priority: "critical", updated_at: "2026-12-01T00:00:00Z", agents: [] });
  bridge.on("task.list", async () => ({ tasks: [older, newer], next_cursor: null }));
  bridge.on("task.get", async ({ task_id }) => ({ task: task_id === older.task_id ? older : newer }));
  const model = new ListModel(bridge);
  await model.load();
  assert.equal(model.current.phase, "ready", String(model.current.error));
  const withControl = { ksp: bridge.ksp, daemon: bridge.daemon, security: bridge.security, control: {
    state: { state: "online", whoami: { access: "respond", project_scope: "all" } }, lastWhoami: null, onState: () => () => {} } };
  const { MobileShell } = await import("../dist/renderer/mobile/MobileShell.js");
  const shell = renderToStaticMarkup(createElement(MobileShell, { bridge: withControl, model, selectedAgentId: null, onOpenAgent() {}, onCloseAgent() {},
    drafts: { files: null, fileContents: {}, plans: [], evidence: [], library: [], canvases: [], reviews: [] }, demo: false, initialTab: "tasks" }));
  assert.match(shell, /aria-label="Project: Kairos\. Switch project"[^>]*aria-haspopup="menu"/, "the title is the project menu");
  assert.doesNotMatch(shell, /m-top-title">Tasks</, "the tab bar names the tab; the title names the project");
  const { phoneProjectItems } = await import("../dist/renderer/mobile/MobileShell.js");
  const picked = [];
  const items = phoneProjectItems([{ project_id: "p1", name: "Kairos" }, other], "p1", (id) => picked.push(id));
  assert.deepEqual(items.map((i) => [i.label, i.checked]), [["Kairos", true], ["Focus Queue", false]]);
  items[1].onSelect();
  assert.deepEqual(picked, ["p2"]);
  assert.doesNotMatch(shell, /role="tablist" aria-label="Projects"/, "no horizontal project strip");
  const screen = renderToStaticMarkup(createElement(TasksScreen, { bridge: withControl, model, selectedAgentId: null, onOpenAgent() {} }));
  assert.ok(screen.indexOf(">New task</span></button>") < screen.indexOf('aria-label="Order: Queue order"'), "New task on the left, the order menu on the right");
  const { sortItems } = await import("../dist/renderer/mobile/TasksScreen.js");
  const orders = sortItems(["queue", "priority", "updated"], "queue", () => {});
  assert.deepEqual(orders.filter((i) => i.kind === "radio").map((i) => [i.label, i.checked]), [["Queue order", true], ["Priority", false], ["Recently updated", false]]);
  assert.ok(screen.indexOf("Older task") < screen.indexOf("Newer task"), "queue order by default");
  globalThis.localStorage = { getItem: () => "updated", setItem() {} };
  try {
    const sorted = renderToStaticMarkup(createElement(TasksScreen, { bridge: withControl, model, selectedAgentId: null, onOpenAgent() {} }));
    assert.ok(sorted.indexOf("Newer task") < sorted.indexOf("Older task"), "Recently updated puts the newer task first");
  } finally { delete globalThis.localStorage; }
});

test("KAI-240: the phone says over the terminal why messages do not reach the agent, and nothing without a reason", () => {
  const text = "A message is waiting for this agent, because its input box holds text that was not sent.";
  const off = { messages: "after_turn", text: "Messages may wait: run `fix it`.", command: "fix it" };
  const render = (extra) => renderToStaticMarkup(createElement(AgentBody, {
    bridge: new FakeBridge(), agentId: "a1", state: { vm: { agent: agentView({ status: statusView(), ...extra }), task: taskView() }, stale: false, error: null },
    device: { kind: "remote", access: "observe", projectScope: "all", online: true }, now: Date.now(), onBack() {}, onRetry() {},
    terminal: { handle: null, leaseHeld: false, ended: false, handleRef() {}, onLeaseChange() {}, onExit() {} },
  }));
  const html = render({ messages_waiting: { count: 2, text }, hooks_off: off });
  assert.ok(html.includes(`data-messages-waiting="2">${text}</p>`), "a phone that only reads sees it too");
  assert.match(html, /<div class="terminal-over"><div class="agent-notice-lines">.*data-hooks-off="after_turn">Messages may wait: run <code class="agent-notice-command">fix it<\/code>\.<\/p><\/div><button[^>]*aria-expanded="false"/);
  assert.deepEqual(noticeWords({ messages_waiting: { count: 2, text }, hooks_off: off }), ["2 messages waiting", "messages may wait"]);
  assert.doesNotMatch(render({}), /agent-notice-lines/);
});

test("KAI-158: Chat on the phone follows Settings › Appearance › Agent view; only Operate gets the composer", (t) => {
  t.after(() => chatPrefs.update(DEFAULT_CHAT_PREFS));
  const render = (device, agent = {}, terminal = {}) => renderToStaticMarkup(createElement(AgentBody, {
    bridge: new FakeBridge(), agentId: "a1", state: { vm: { agent: agentView({ status: statusView(), ...agent }), task: taskView() }, stale: false, error: null },
    device, now: Date.now(), onBack() {}, onRetry() {},
    terminal: { handle: null, leaseHeld: false, ended: false, handleRef() {}, onLeaseChange() {}, onExit() {}, ...terminal },
  }));
  const operate = { kind: "remote", access: "operate", projectScope: "all", online: true };
  const observe = { ...operate, access: "observe" };
  // Terminal stays the default, with the switch above it.
  const terminal = render(operate, { provider: "claude" });
  assert.match(terminal, /aria-checked="false"[^>]*><span class="ui-segmented-label">Chat<\/span><\/button><button[^>]*aria-checked="true"[^>]*><span class="ui-segmented-label">Terminal</);
  assert.doesNotMatch(terminal, /class="chat/);
  assert.match(terminal, />Take control<\/span><\/button>/);

  chatPrefs.update({ view: "chat", size: 18 });
  const chat = render(operate, { provider: "claude" });
  assert.match(chat, /aria-checked="true"[^>]*><span class="ui-segmented-label">Chat</);
  assert.match(chat, /class="agent-surface chat-on"/);
  assert.match(chat, /--chat-size:18px/);
  assert.match(chat, /placeholder="Message Claude" aria-label="Message Claude"/);
  assert.match(chat, /class="terminal-reflow"/, "the terminal stays mounted under the chat, at the Mac's size");
  assert.doesNotMatch(chat, /Take control/, "raw keys belong to the terminal view");
  assert.match(render(operate, { provider: "claude" }, { leaseHeld: true }), />Release<\/span><\/button>/, "the keyboard can be handed back");

  const reader = render(observe, { provider: "claude" });
  assert.match(reader, /role="log" aria-label="Conversation"/, "a phone that only reads sees the chat");
  assert.doesNotMatch(reader, /chat-composer/);
  assert.match(reader, /Read-only\. Needs Operate access/);

  const plain = render(operate, { provider: "generic" });
  assert.doesNotMatch(plain, /agent-view-switch|chat-on/, "a plain command always shows its terminal");
  assert.match(plain, />Take control<\/span><\/button>/);
});
