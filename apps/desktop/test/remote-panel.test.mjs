// KAI-094 lane B: the Remote access panel, sidebar pill, and pair modal
// (strategy sections 4.1 and 4.2) rendered from fixtures, plus the store's
// polling and event rules. renderToStaticMarkup runs no effects, so each store
// is loaded through the fake bridge before rendering.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createBridge } from "../dist/renderer/bridge/create.js";
import { tauriHost } from "../dist/renderer/bridge/tauri.js";
import { DEFAULT_CHOICE, PairBody, PairFooter, qrPayload } from "../dist/renderer/remote/PairModal.js";
import { encodeQr, qrSvgPath } from "../dist/renderer/remote/qr.js";
import { RemotePanel, SHARING_WARNING } from "../dist/renderer/remote/RemotePanel.js";
import { RemotePill } from "../dist/renderer/remote/RemotePill.js";
import { ago, checkedLine, countdown, displayChecks, liveLine, pillLabel } from "../dist/renderer/remote/format.js";
import { PairFlow, REMOTE_POLL_MS, RemoteStore } from "../dist/renderer/remote/store.js";
import { CHECK_ORDER } from "../dist/renderer/remote/types.js";
import { ListModel } from "../dist/renderer/load.js";
import { QueueRail } from "../dist/renderer/queue/QueueRail.js";
import { FakeBridge, PROJECT } from "./fake-bridge.mjs";
import { THIS_HOST } from "@kairos/domain/host";

const URL_ON = "https://mac.example-tailnet.ts.net:8443/";
const NOW = Date.parse("2026-11-27T15:00:00.000Z");
const PROJECTS = [{ project_id: "p1", name: "Kairos" }, { project_id: "p2", name: "Focus Queue" }];

function checks(failAt = null, fix = null, overrides = {}) {
  let failed = false;
  return CHECK_ORDER.map((id) => {
    if (failed) return { id, state: "skipped", summary: `${id} skipped`, fix: null };
    if (id === failAt) {
      failed = true;
      return { id, state: "fail", summary: `${id} failed`, fix };
    }
    return { id, state: overrides[id] ?? "ok", summary: `${id} ok`, fix: null };
  });
}

function status(overrides = {}) {
  return {
    enabled: true, phase: "on", url: URL_ON, https_port: 8443, owner_only: true, keep_awake: false, ack_ct_notice: true,
    owner_login: "owner@example.com", checks: checks(), active_connections: 1, checked_at: "2026-11-27T14:59:50.000Z", ...overrides,
  };
}

function device(overrides = {}) {
  return {
    device_id: "d1", label: "Alex's iPhone", access: "respond", project_scope: "all", tailscale_login: "owner@example.com",
    created_at: "2026-11-27T14:00:00.000Z", last_seen_at: "2026-11-27T14:58:00.000Z", revoked_at: null, connected: false, ...overrides,
  };
}

/** A manual clock: intervals run only when the test advances time. */
function manualClock(start = NOW) {
  const timers = new Map();
  let id = 0;
  const clock = {
    t: start,
    now: () => clock.t,
    setInterval: (fn, ms) => { timers.set(++id, { fn, ms, next: clock.t + ms }); return id; },
    clearInterval: (h) => { timers.delete(h); },
    advance(ms) {
      const end = clock.t + ms;
      for (;;) {
        const due = [...timers.values()].filter((t) => t.next <= end).sort((a, b) => a.next - b.next)[0];
        if (due === undefined) break;
        clock.t = due.next;
        due.next += due.ms;
        due.fn();
      }
      clock.t = end;
    },
    get active() { return timers.size; },
  };
  return clock;
}

async function loaded({ remote = status(), devices = [], offers = [], clock = manualClock() } = {}) {
  const bridge = new FakeBridge();
  bridge.on("remote.status", async () => (remote instanceof Error ? remote : structuredClone(remote)));
  bridge.on("device.list", async () => ({ devices: structuredClone(devices), offers: structuredClone(offers) }));
  const store = new RemoteStore(bridge, clock);
  await store.refresh();
  return { bridge, store, clock };
}

/** A ui/ Switch's aria-checked, found through its visible label. */
function switchState(html, label) {
  const id = new RegExp(`<label for="([^"]+)" class="ui-check-label">${label}</label>`).exec(html)?.[1];
  assert.ok(id !== undefined, `a switch labeled ${label}`);
  return new RegExp(`role="switch" aria-checked="(true|false)"[^>]*id="${id}"`).exec(html)?.[1];
}

const render = (store, extra = {}) => renderToStaticMarkup(createElement(RemotePanel, { store, projects: PROJECTS, ...extra }));
const flush = () => new Promise((resolve) => setImmediate(resolve));

// ---- Checklist ----

test("the checklist lists only failed and running checks, with one fix control on the failed row", async () => {
  const rows = checks("https_certs", { kind: "open_url", label: "Open DNS settings", value: "https://login.tailscale.com/admin/dns" }, { magicdns: "pending" });
  const { store } = await loaded({ remote: status({ phase: "degraded", checks: rows }) });
  const html = render(store);
  for (const state of ["pending", "fail"]) assert.match(html, new RegExp(`data-state="${state}"`), state);
  for (const state of ["ok", "skipped"]) assert.doesNotMatch(html, new RegExp(`data-state="${state}"`), state);
  assert.match(html, /data-check="https_certs" data-state="fail"><span data-slot="status-dot" data-tone="warning"[^>]*aria-label="failed"/);
  assert.equal(html.match(/Open DNS settings/g)?.length, 1);
  assert.match(html, /data-slot="spinner"[^>]*role="img" aria-label="checking"/, "a pending check shows the shared spinner, named");
  assert.match(html, /<span>Checked [^<]*<\/span><button[^>]*data-flush=""/, "with a failure the line says only when it was checked; Check again is flush, so it lines up under the line when it wraps");
});

test("when every check passes the checklist is one line, with when it was checked", async () => {
  const { store } = await loaded();
  const html = render(store);
  assert.doesNotMatch(html, /remote-checklist|data-check=/);
  assert.match(html, new RegExp(`All ${CHECK_ORDER.length} checks passed, checked `));
  assert.equal(checkedLine([], null, 0), "Checked never");
  const skipped = checks().map((c, i) => (i === 0 ? { ...c, state: "skipped" } : c));
  assert.match(checkedLine(skipped, null, 0), new RegExp(`^${CHECK_ORDER.length - 1} of ${CHECK_ORDER.length} checks passed, 1 skipped`));
});

test("each fix kind renders its control: open URL, open app, copy command, change port", async () => {
  const cases = [
    ["tailscale_installed", { kind: "open_url", label: "Download Tailscale", value: "https://tailscale.com/download/mac" }, />Download Tailscale</],
    ["logged_in", { kind: "open_app", label: "Open Tailscale", value: "io.tailscale.ipn.macsys" }, />Open Tailscale</],
    ["daemon_running", { kind: "copy_command", label: "Copy command", value: "brew services start tailscale" }, /<code>brew services start tailscale<\/code><button data-slot="button"[^>]*><span class="ui-button-label">Copy command</],
    ["funnel_off", { kind: "copy_command", label: "Copy command", value: "tailscale funnel --https=8443 off" }, /<code>tailscale funnel --https=8443 off<\/code>/],
    ["port_available", { kind: "action", label: "Change port", value: "change_port" }, />Change port</],
    ["node_online", null, /node_online failed/],
  ];
  for (const [id, fix, pattern] of cases) {
    const { store } = await loaded({ remote: status({ phase: "degraded", checks: checks(id, fix) }) });
    assert.match(render(store), pattern, id);
  }
});

test("rows after the first failure show as skipped even when a stale row says otherwise", () => {
  const rows = checks("magicdns", null).map((c) => (c.id === "funnel_off" ? { ...c, state: "fail", fix: { kind: "copy_command", label: "x", value: "y" } } : c));
  const shown = displayChecks(rows);
  assert.equal(shown.find((c) => c.id === "magicdns").state, "fail");
  assert.equal(shown.find((c) => c.id === "funnel_off").state, "skipped");
  assert.equal(shown.find((c) => c.id === "funnel_off").fix, null);
  assert.equal(shown.filter((c) => c.state === "fail").length, 1);
});

// ---- Saved-intent switch ----

test("panel order: the switch, then the certificate notice, then Devices, the checklist, and Advanced (canvas review 2026-12-01)", async () => {
  const { store } = await loaded({ remote: status({ ack_ct_notice: false }), devices: [device()] });
  const html = render(store);
  const at = (needle) => { const i = html.indexOf(needle); assert.ok(i >= 0, needle); return i; };
  assert.ok(at('role="switch"') < at('data-notice="ct"'));
  assert.ok(at('data-notice="ct"') < at("<h3>Paired phones</h3>"));
  assert.ok(at("<h3>Paired phones</h3>") < at("<h3>Setup checklist</h3>"));
  assert.ok(at("<h3>Setup checklist</h3>") < at(">Advanced</summary>"));
});

test("the switch shows saved intent, never live health", async () => {
  const broken = await loaded({ remote: status({ phase: "degraded", url: null, checks: checks("https_certs", null) }) });
  const html = render(broken.store);
  assert.match(html, /role="switch" aria-checked="true"/);
  assert.doesNotMatch(html, /role="switch"[^>]*disabled/, "a failed check never locks the switch");
  assert.match(html, />Not reachable</);
  assert.equal(html.match(/https_certs failed/g)?.length, 1, "the failed check is named once, in the checklist with its fix");

  const off = await loaded({ remote: status({ enabled: false, phase: "on" }) });
  assert.match(render(off.store), /role="switch" aria-checked="false"/);
  assert.match(render(off.store), /Turning off…/);

  const on = await loaded();
  assert.match(render(on.store), /<div class="remote-live" data-tone="on"><a href="https:\/\/mac.example-tailnet.ts.net:8443"/, "on shows the address alone: the switch already says On");
  assert.doesNotMatch(render((await loaded({ remote: status({ enabled: false, phase: "off" }) })).store), /remote-live/, "off adds nothing to the switch");
  assert.equal(liveLine(status({ enabled: false, phase: "off" })).text, "Off");
  assert.equal(liveLine(status({ phase: "starting", url: null })).text, "Starting…");
  // The live line's mark: none when on (a steady state), turning on or off spins, degraded is the warning.
  assert.match(render(off.store), /<div class="remote-live" data-tone="busy"><span data-slot="spinner"[^>]*><\/span>Turning off…/);
  assert.match(html, /<div class="remote-live" data-tone="degraded"><span data-slot="status-dot" data-tone="warning"/);
});

test("turning the switch off sends remote.configure enabled false and adopts the returned saved intent", async () => {
  const { bridge, store } = await loaded({ remote: status({ phase: "degraded", checks: checks("node_online", null) }) });
  bridge.on("remote.configure", async (body) => ({ ...status({ enabled: false, phase: "stopping" }), receipt: {}, echoed: body }));
  const result = await store.configure({ enabled: false });
  assert.equal(result.phase, "done");
  const sent = bridge.callsOf("remote.configure")[0].body;
  assert.equal(sent.enabled, false);
  assert.match(sent.command_id, /^[0-9a-f-]{36}$/);
  assert.equal(store.current.status.enabled, false);
  assert.equal(store.current.saving, false);
});

// ---- Certificate Transparency notice ----

test("the CT notice shows until acknowledged, and gates the first enable", async () => {
  const unacked = await loaded({ remote: status({ ack_ct_notice: false }) });
  assert.match(render(unacked.store), /data-notice="ct"[\s\S]*Certificate Transparency logs[\s\S]*I understand/);

  const acked = await loaded();
  assert.doesNotMatch(render(acked.store), /Certificate Transparency/);

  const firstEnable = await loaded({ remote: status({ enabled: false, phase: "off", ack_ct_notice: false, checks: [] }) });
  assert.doesNotMatch(render(firstEnable.store), /Certificate Transparency/, "not shown before the user asks to turn on");
  const asked = render(firstEnable.store, { initial: { enableRequested: true } });
  assert.match(asked, /Certificate Transparency[\s\S]*>Turn on<[\s\S]*>Not now</);
  assert.match(asked, /Not checked yet/);
});

// ---- Devices and advanced ----

test("devices list active devices with login, projects, and when an offline one was last seen; revoked ones hide", async () => {
  const devices = [
    device({ connected: true }),
    device({ device_id: "d2", label: "Work laptop", access: "observe", project_scope: ["p1"], last_seen_at: "2026-11-25T14:00:00.000Z" }),
    device({ device_id: "d3", label: "Old phone", revoked_at: "2026-11-26T00:00:00.000Z" }),
  ];
  const { store } = await loaded({ devices });
  const html = render(store);
  assert.match(html, /Alex&#x27;s iPhone<\/span><\/div>|Alex&#x27;s iPhone<\/span><div class="meta">/, "connected is the normal case and carries no mark");
  assert.doesNotMatch(html, /> connected</);
  assert.match(html, /owner@example.com · All projects</);
  assert.doesNotMatch(html, /last seen now|· Respond ·/, "the access menu already says it, and a connected device needs no last-seen");
  assert.match(html, /Work laptop[\s\S]*owner@example.com · Kairos · last seen/);
  assert.match(html, />Revoke all</, "two devices: Revoke all is offered");
  assert.doesNotMatch(html, /Old phone/);
  assert.equal(html.match(/>Revoke</g)?.length, 2);
  assert.equal(html.match(/<select class="ui-select-control"[^>]*aria-label="Access for [^"]+"/g)?.length, 2, "each device's access is a ui/ Select");
  assert.match(html, />Pair a device</);
  assert.doesNotMatch(html, /<button[^>]*data-variant="primary"[^>]*disabled[^>]*><span class="ui-button-label">Pair a device/);

  const empty = await loaded({ remote: status({ phase: "degraded", checks: checks("https_certs", null) }) });
  const emptyHtml = render(empty.store);
  assert.match(emptyHtml, /No paired phones yet/);
  assert.match(emptyHtml, /data-variant="primary"[^>]*disabled="" title="Remote access must be on and reachable"[^>]*><span class="ui-button-label">Pair a device/);
  assert.doesNotMatch(emptyHtml, /Revoke all/, "with no devices there is nothing to revoke");
});

test("advanced holds the port, keep-awake, and the other-people warning; change_port opens it", async () => {
  const { store } = await loaded({ remote: status({ https_port: 9443, keep_awake: true, owner_only: false }) });
  assert.doesNotMatch(render(store), /<details[^>]*open/);
  const html = render(store, { initial: { advancedOpen: true } });
  assert.match(html, /<details data-slot="disclosure" class="ui-disclosure remote-advanced" open="">/);
  assert.match(html, /<label class="ui-field-label" for="([^"]+)">HTTPS port<\/label><input data-slot="input"[^>]*id="\1"[^>]*type="number"[^>]*value="9443"/);
  assert.equal(switchState(html, `Keep this ${THIS_HOST} awake while remote access is on`), "true");
  assert.equal(switchState(html, "Allow other people on my tailnet"), "true");
  // The sharing warning is that switch's description, shown only while it is on.
  assert.ok(html.includes(SHARING_WARNING.replace(/'/g, "&#x27;")), "the warning under the switch");
  assert.match(html, new RegExp(String.raw`aria-describedby="([^"]+)"[\s\S]*?id="\1"[^>]*>Anyone you share this ${THIS_HOST} with`));
  const ownerOnly = render((await loaded({ remote: status({ owner_only: true }) })).store, { initial: { advancedOpen: true } });
  assert.equal(switchState(ownerOnly, "Allow other people on my tailnet"), "false");
  assert.doesNotMatch(ownerOnly, new RegExp(`Anyone you share this ${THIS_HOST} with`));
});

test("revoke and revoke all send device.revoke with a command_id, then reread devices", async () => {
  const { bridge, store } = await loaded({ devices: [device(), device({ device_id: "d2", label: "Laptop" })] });
  bridge.on("device.revoke", async (body) => ({ ...device({ device_id: body.device_id, revoked_at: "2026-11-27T15:00:00.000Z" }), receipt: {} }));
  await store.revoke("d1", "lost");
  assert.deepEqual({ ...bridge.callsOf("device.revoke")[0].body, command_id: "x" }, { command_id: "x", device_id: "d1", reason: "lost" });
  await store.revokeAll();
  assert.deepEqual(bridge.callsOf("device.revoke").slice(1).map((c) => c.body.device_id), ["d1", "d2"]);
  assert.ok(bridge.callsOf("device.list").length >= 3);
});

// ---- Pill ----

test("the pill shows only while remote access starts or needs attention; off, on and healthy, or unsupported show none", async () => {
  const label = async (opts) => pillLabel((await loaded(opts)).store.current);
  assert.equal(await label({ remote: status({ enabled: false, phase: "off" }) }), null, "off");
  assert.equal(await label({ devices: [device(), device({ device_id: "d2" })] }), null, "on and healthy");
  assert.deepEqual(await label({ remote: status({ phase: "starting", url: null }) }), { text: "Remote starting…", tone: "busy" });
  assert.deepEqual(await label({ remote: status({ phase: "degraded", checks: checks("route_reachable", null) }) }), { text: "Remote needs attention", tone: "attention" });
  const unsupported = await loaded({ remote: Object.assign(new Error("remote.status: unknown type"), { code: "E_UNKNOWN_TYPE" }) });
  assert.equal(unsupported.store.current.phase, "unsupported");
  assert.equal(renderToStaticMarkup(createElement(RemotePill, { store: unsupported.store, onOpen: () => {} })), "");
  assert.match(render(unsupported.store), /Remote access needs the updated Kairos service\./);
  const on = await loaded();
  assert.equal(renderToStaticMarkup(createElement(RemotePill, { store: on.store, onOpen: () => {} })), "", "on and healthy: no pill");
  const starting = await loaded({ remote: status({ phase: "starting", url: null }) });
  assert.match(renderToStaticMarkup(createElement(RemotePill, { store: starting.store, onOpen: () => {} })),
    /<button data-slot="button" data-variant="ghost"[^>]*data-tone="busy"[^>]*><span data-slot="spinner"[^>]*><\/span><span class="ui-button-label">Remote starting…<\/span><\/button>/);
  const attention = await loaded({ remote: status({ phase: "degraded", checks: checks("route_reachable", null) }) });
  assert.match(renderToStaticMarkup(createElement(RemotePill, { store: attention.store, onOpen: () => {} })), /data-tone="attention"[^>]*><span data-slot="status-dot" data-tone="warning"/, "only needs attention is the warning color");
});

test("the pill sits in the queue rail's footer, after the task list; no footer prop renders none", async () => {
  const on = await loaded({ remote: status({ phase: "degraded", checks: checks("route_reachable", null) }) });
  const bridge = new FakeBridge();
  bridge.on("project.list", async () => ({ projects: [PROJECT], next_cursor: null }));
  bridge.on("task.list", async () => ({ tasks: [], next_cursor: null }));
  bridge.on("attention.list", async () => ({ records: [], next_cursor: null }));
  const model = new ListModel(bridge);
  await model.load();
  const intents = { openAgent() {}, openDocument() {}, openFiles() {}, setMode() {} };
  const rail = (footer) => renderToStaticMarkup(createElement(QueueRail, { bridge, model, intents, selectedAgentId: null, ...footer }));
  const html = rail({ footer: createElement(RemotePill, { store: on.store, onOpen: () => {} }) });
  assert.match(html, /<div class="rail-footer"><button data-slot="button"[^>]*data-tone="attention"[^>]*>.*?Remote needs attention<\/span><\/button><\/div>/);
  // Healthy, the footer is empty (remote.css hides an empty footer).
  const healthy = await loaded();
  assert.match(rail({ footer: createElement(RemotePill, { store: healthy.store, onOpen: () => {} }) }), /<div class="rail-footer"><\/div>/);
  assert.ok(html.indexOf('class="rail-footer"') > html.indexOf("No open tasks"), "the footer follows the list");
  assert.doesNotMatch(rail({}), /rail-footer/);
});

// ---- Store: polling and events ----

test("remote.status polls every 5 s only while a watcher holds it", async () => {
  const { bridge, store, clock } = await loaded();
  const reads = () => bridge.callsOf("remote.status").length;
  const stop = store.start();
  await flush();
  const base = reads();
  clock.advance(60_000);
  await flush();
  assert.equal(reads(), base, "start() reads once and never polls");
  assert.equal(clock.active, 0);

  const release = store.watch();
  const second = store.watch();
  clock.advance(REMOTE_POLL_MS);
  await flush();
  assert.equal(reads(), base + 1);
  release();
  clock.advance(REMOTE_POLL_MS);
  await flush();
  assert.equal(reads(), base + 2, "one watcher left keeps the poll");
  second();
  assert.equal(store.polling, false);
  clock.advance(60_000);
  await flush();
  assert.equal(reads(), base + 2);
  stop();
});

test("remote.state pushes replace the status and device events reread the device list", async () => {
  const { bridge, store } = await loaded({ remote: status({ enabled: false, phase: "off" }) });
  store.start();
  await flush();
  const lists = bridge.callsOf("device.list").length;
  bridge.event("load-1", "remote.state", status({ phase: "degraded", checks: checks("funnel_off", null) }));
  assert.equal(store.current.status.phase, "degraded");
  assert.equal(pillLabel(store.current).text, "Remote needs attention");
  bridge.event("load-1", "event.push", { type: "device.paired", aggregate_type: "device", subscription_id: "s1", payload: { device_id: "d9" } });
  await flush();
  assert.equal(bridge.callsOf("device.list").length, lists + 1);
  bridge.event("load-1", "remote.state", { not: "a status" });
  assert.equal(store.current.status.phase, "degraded", "a malformed push is ignored");
});

// ---- Pair modal ----

const OFFER = { offer_id: "o1", code: "K7QM-2XRD", pair_url: "https://mac.example-tailnet.ts.net:8443/pair#c=K7QM-2XRD", expires_at: new Date(NOW + 10 * 60_000).toISOString() };
const APP_LINK = "kairos://pair?gateway=https://mac.example-tailnet.ts.net:8443#c=K7QM-2XRD";

test("the QR payload is the kairos://pair app link, and the https link when kairosd's URL cannot make one", () => {
  assert.equal(qrPayload(OFFER.pair_url), APP_LINK);
  // A gateway origin outside .ts.net, or a URL without a code, keeps the https link (the PWA still pairs).
  assert.equal(qrPayload("https://127.0.0.1:8443/pair#c=K7QM-2XRD"), "https://127.0.0.1:8443/pair#c=K7QM-2XRD");
  assert.equal(qrPayload("https://mac.example-tailnet.ts.net:8443/pair"), "https://mac.example-tailnet.ts.net:8443/pair");
});

async function pairing(devices = [], offers = []) {
  const env = await loaded({ devices, offers });
  env.bridge.on("device.pair_begin", async () => ({ ...OFFER, receipt: {} }));
  env.bridge.on("device.pair_cancel", async (body) => ({ offer_id: body.offer_id, state: "cancelled", receipt: {} }));
  const flow = new PairFlow(env.store, env.clock);
  flow.open();
  return { ...env, flow };
}

/** The dialog's body and its footer buttons, as the dialog lays them out. */
const body = (flow, projects = PROJECTS, choice = DEFAULT_CHOICE) => renderToStaticMarkup(createElement(PairBody, {
  state: flow.current, remainingMs: flow.remainingMs(), projects, choice, onChoice() {},
})) + renderToStaticMarkup(createElement("footer", null, createElement(PairFooter, { state: flow.current, choice, onBegin() {}, onAgain() {}, onClose() {} })));

test("the modal starts on the access choice with Operate (the maintainer 2026-12-07, KAI-159) and All projects selected", async () => {
  const { flow } = await pairing();
  const html = body(flow);
  // Access and Projects are segmented controls; each access level explains itself in its tooltip,
  // and the chosen one's explanation shows under the control.
  const option = (label) => new RegExp(`<button[^>]*role="radio" aria-checked="(true|false)"[^>]*><span class="ui-segmented-label">${label}</span></button>`).exec(html)?.[1];
  assert.match(html, /aria-label="Access"/);
  assert.match(html, /title="See tasks, agents, and terminals\."[^>]*><span class="ui-segmented-label">Observe</);
  assert.match(html, /title="See tasks, agents, and terminals, answer approvals and questions, and create tasks\."[^>]*><span class="ui-segmented-label">Respond</);
  assert.match(html, /title="Everything Respond allows, plus typing into terminals and starting or stopping agents\."[^>]*><span class="ui-segmented-label">Operate</);
  assert.equal(option("Operate"), "true");
  assert.equal(option("Respond"), "false");
  assert.match(html, /<p class="remote-choice-hint">Everything Respond allows, plus typing into terminals and starting or stopping agents\.<\/p>/);
  assert.equal(option("All projects"), "true");
  assert.equal(option("Only these projects"), "false");
  assert.match(html, /<footer><button[^>]*data-variant="ghost"[^>]*><span class="ui-button-label">Cancel<\/span><\/button><button[^>]*data-variant="primary"[^>]*><span class="ui-button-label">Show code</);
  // The buttons live in the dialog's footer, not in its body.
  assert.doesNotMatch(renderToStaticMarkup(createElement(PairBody, { state: flow.current, remainingMs: null, projects: PROJECTS, choice: DEFAULT_CHOICE, onChoice() {} })), /Show code|Cancel/);
  // Show code reads the choice held by the dialog; picking projects with none checked disables it.
  let begun = null;
  const footer = (choice) => PairFooter({ state: flow.current, choice, onBegin: (access, scope) => { begun = [access, scope]; }, onAgain() {}, onClose() {} });
  assert.match(renderToStaticMarkup(footer({ ...DEFAULT_CHOICE, allProjects: false })), /data-variant="primary"[^>]*disabled=""/);
  const picked = footer({ access: "observe", allProjects: false, picked: new Set(["p1"]) });
  assert.doesNotMatch(renderToStaticMarkup(picked), /disabled/);
  picked.props.children[1].props.onClick();
  assert.deepEqual(begun, ["observe", ["p1"]]);
  const some = body(flow, PROJECTS, { access: "respond", allProjects: false, picked: new Set(["p1"]) });
  assert.match(some, /role="checkbox" aria-checked="true"/);
  assert.match(some, /<p class="remote-choice-hint">See tasks, agents, and terminals, answer approvals/);
});

test("waiting shows the app QR code, the code, the Safari URL with Copy, a 10:00 countdown, and the hint", async () => {
  const { bridge, flow, clock } = await pairing();
  await flow.begin("respond", "all");
  assert.equal(flow.current.phase, "waiting");
  const sent = bridge.callsOf("device.pair_begin")[0].body;
  assert.equal(sent.access, "respond");
  assert.equal(sent.project_scope, "all");
  let html = body(flow);
  // The QR code is the kairos://pair app link (KAI-094 lane D), version 5 at this length.
  assert.match(html, /<svg class="remote-qr"[^>]*role="img"[^>]*data-qr-version="5"/);
  assert.ok(html.includes(`d="${qrSvgPath(encodeQr(APP_LINK), 4)}"`), "the QR code encodes the app link");
  assert.match(html, /<div class="remote-code">K7QM-2XRD<\/div>/);
  assert.match(html, />10:00</);
  assert.match(html, /Waiting for your device…/);
  assert.match(html, /<div class="remote-safari">Pair in Safari instead<\/div><div class="remote-url-row"><code>https:\/\/mac.example-tailnet.ts.net:8443\/pair#c=K7QM-2XRD<\/code><button data-slot="button"[^>]*><span class="ui-button-label">Copy</);
  assert.match(html, /Scan with your iPhone&#x27;s camera to open the Kairos app. Your phone must be signed in to the same Tailscale account./);
  clock.advance(61_000);
  await flush();
  html = body(flow);
  assert.match(html, />8:59</);
  assert.equal(countdown(600_000), "10:00");
  assert.equal(countdown(1), "0:01");
});

test("a device.paired event for the offer shows success with label, access, and projects", async () => {
  const { bridge, store, flow } = await pairing();
  store.start();
  await flow.begin("respond", "all");
  bridge.event("load-1", "event.push", { type: "device.paired", aggregate_type: "device", subscription_id: "s1", payload: { offer_id: "other", label: "Not ours" } });
  assert.equal(flow.current.phase, "waiting", "another offer's pairing is ignored");
  bridge.event("load-1", "event.push", { type: "device.paired", aggregate_type: "device", subscription_id: "s1", payload: { offer_id: "o1", device_id: "d1", label: "Alex's iPhone", access: "respond", project_scope: "all" } });
  assert.equal(flow.current.phase, "success");
  assert.match(body(flow), /data-pair="success"[\s\S]*Paired Alex&#x27;s iPhone[\s\S]*Respond · All projects[\s\S]*>Done</);
});

test("a missed event still settles: the poll sees the offer consumed and names the new device", async () => {
  const { bridge, flow, clock } = await pairing();
  await flow.begin("observe", ["p1"]);
  bridge.on("device.list", async () => ({
    devices: [device({ device_id: "dNew", label: "iPad", access: "observe", project_scope: ["p1"], created_at: new Date(NOW + 30_000).toISOString() })],
    offers: [{ offer_id: "o1", access: "observe", project_scope: ["p1"], expires_at: OFFER.expires_at, state: "consumed" }],
  }));
  clock.advance(REMOTE_POLL_MS);
  await flush();
  assert.equal(flow.current.phase, "success");
  assert.match(body(flow), /Paired iPad[\s\S]*Observe · Kairos/);
});

test("expiry by the clock shows Code expired with New code; a burned offer says why", async () => {
  const { bridge, flow, clock } = await pairing();
  await flow.begin("respond", "all");
  clock.advance(10 * 60_000);
  await flush();
  assert.equal(flow.current.phase, "expired");
  assert.match(body(flow), /data-pair="expired"[\s\S]*Code expired[\s\S]*Codes last 10 minutes[\s\S]*>New code</);
  flow.again();
  assert.equal(flow.current.phase, "choose");

  await flow.begin("respond", "all");
  bridge.on("device.list", async () => ({ devices: [], offers: [{ offer_id: "o1", access: "respond", project_scope: "all", expires_at: OFFER.expires_at, state: "burned" }] }));
  await flow.check();
  assert.deepEqual(flow.current, { phase: "expired", burned: true });
  assert.match(body(flow), /Too many wrong tries/);
});

test("closing while waiting cancels the offer; an offer cancelled elsewhere shows Code cancelled", async () => {
  const { bridge, store, flow, clock } = await pairing();
  await flow.begin("operate", "all");
  assert.equal(store.polling, true, "the modal holds the 5 s status poll");
  await flow.close();
  assert.equal(flow.current.phase, "cancelled");
  assert.equal(bridge.callsOf("device.pair_cancel")[0].body.offer_id, "o1");
  assert.equal(store.polling, false);
  assert.equal(clock.active, 0);
  assert.match(body(flow), /data-pair="cancelled"[\s\S]*Code cancelled[\s\S]*>New code</);

  const other = await pairing();
  await other.flow.begin("respond", "all");
  other.bridge.on("device.list", async () => ({ devices: [], offers: [{ offer_id: "o1", access: "respond", project_scope: "all", expires_at: OFFER.expires_at, state: "cancelled" }] }));
  await other.flow.check();
  assert.equal(other.flow.current.phase, "cancelled");
  await other.flow.close();
  assert.equal(other.bridge.callsOf("device.pair_cancel").length, 0, "an offer already closed is not cancelled again");
});

test("a failed pair_begin returns to the choice with the error", async () => {
  const { bridge, flow } = await pairing();
  bridge.on("device.pair_begin", async () => Object.assign(new Error("remote access is off"), { code: "E_REMOTE_OFF" }));
  await flow.begin("respond", "all");
  assert.equal(flow.current.phase, "choose");
  assert.match(body(flow), /E_REMOTE_OFF: remote access is off/);
});

// ---- Formatting and bridge ----

test("ages read as the shared timeAgo, and never without a time", () => {
  assert.equal(ago(null, NOW), "never");
  assert.equal(ago("not a time", NOW), "unknown");
  assert.equal(ago(new Date(NOW - 2 * 60_000).toISOString(), NOW), "2 min ago");
  assert.equal(ago(new Date(NOW - 49 * 3_600_000).toISOString(), NOW), "2 d ago");
});

test("the bridge offers the seven remote types and open_external through the Tauri host", async () => {
  const invoked = [];
  const core = { channel: () => ({}), invoke: async (cmd, args) => { invoked.push({ cmd, args }); return undefined; } };
  const host = tauriHost(core, { ChannelTransport: class {}, KspClientCore: class {}, BIN: {} });
  const bridge = createBridge(host);
  await bridge.shell.openExternal("https://login.tailscale.com/admin/dns");
  assert.deepEqual(invoked, [{ cmd: "open_external", args: { target: "https://login.tailscale.com/admin/dns" } }]);
  await assert.rejects(bridge.ksp.call("remote.whoami", {}), (e) => e.code === "E_IPC_DENIED", "remote-only rows stay off the desktop");
  bridge.dispose();
  const bare = createBridge({ ...host, openExternal: undefined });
  assert.equal(bare.shell, undefined);
  bare.dispose();
  core.invoke = async () => { throw { code: "E_IPC_DENIED", message: "target is not allowlisted" }; };
  await assert.rejects(tauriHost(core, { ChannelTransport: class {}, KspClientCore: class {}, BIN: {} }).openExternal("https://example.com"), (e) => e.code === "E_IPC_DENIED");
});
