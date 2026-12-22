// KAI-195: Settings › General › Updates and its title-bar pill. The card always says whether a drain
// is needed, the pill shows only while one is needed or running, Drain now asks first, and Focus no
// longer carries the notice.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { drainState, updatesPill, UpdatesStore } from "../dist/renderer/updates/store.js";
import { DRAIN_WARNING, UpdatesBody, UpdatesCardView, UpdatesPill } from "../dist/renderer/updates/UpdatesCard.js";

const SHA = (c) => c.repeat(40);
const status = (over = {}) => ({
  available: true, note: null, repository: "/r", target: SHA("f"), last_drain: { commit: SHA("a"), finished: "2026-12-15T02:38:42.847Z" }, drain_owed: true,
  commits: [
    { sha: SHA("b"), subject: "KAI-193: migration 0026", tasks: ["KAI-193"], reasons: ["migrations/0026.sql"] },
    { sha: SHA("c"), subject: "KAI-166/KAI-193: kairos-pty flush", tasks: ["KAI-166", "KAI-193"], reasons: ["services/kairos-pty/src/main.rs"] },
  ],
  job: { running: false, log: null }, checked_at: "2026-12-15T22:03:52.796Z", ...over,
});
const none = (over = {}) => status({ drain_owed: false, commits: [], ...over });
const running = () => none({ job: { running: true, log: "/x/drain.log" } });
const waiting = (ahead = ["KAI-236: iPhone app build"], expected_start = "2026-12-16T23:47:07.000Z") => none({ job: { running: true, log: "/x/drain.log", waiting: true, ahead, expected_start, expected_end: null } });
const view = (over = {}) => ({ status: null, checking: false, unsupported: false, error: null, phase: { kind: "idle" }, ...over });
const noop = () => {};
const card = (v) => renderToStaticMarkup(createElement(UpdatesCardView, { view: v, onCheck: noop, onAsk: noop, onCancel: noop, onDrain: noop }));
const drainButton = (html) => /<button[^>]*updates-drain[^>]*>/.exec(html)?.[0] ?? "";

/** A bridge whose install.status answers come from `answers` in turn (an Error is thrown). */
function fakeBridge(answers, drain = { started: true, reason: null, message: "Drain started.", log: "/x/drain.log" }) {
  const calls = [], listeners = new Set();
  return { calls, emit: (msg) => { for (const l of listeners) l(msg); }, ksp: { onEvent: (l) => { listeners.add(l); return () => listeners.delete(l); }, call: async (type, body) => {
    calls.push({ type, body });
    if (type === "install.drain") return drain;
    const next = answers.length > 1 ? answers.shift() : answers[0];
    if (next instanceof Error) throw next;
    return next;
  } } };
}
const coded = (code) => Object.assign(new Error(code), { code });

test("each answer maps to one state, and only a needed or running drain shows the pill", () => {
  const cases = [
    [view(), "checking", null],
    [view({ unsupported: true }), "unsupported", null],
    [view({ error: "timed out" }), "unknown", null],
    [view({ status: none() }), "none", null],
    [view({ status: none({ available: false, note: "No installed receipt." }) }), "unknown", null],
    [view({ status: none({ last_drain: null, note: "what a drain owes is unknown" }) }), "unknown", null],
    [view({ status: status() }), "needed", { text: "Restart Kairos to update", tone: "attention" }],
    [view({ status: waiting() }), "waiting", { text: "Restart queued", tone: "queued" }],
    [view({ status: running() }), "running", { text: "Restarting…", tone: "busy" }],
  ];
  for (const [v, state, pill] of cases) { assert.equal(drainState(v), state); assert.deepEqual(updatesPill(v), pill, state); }
});

test("with nothing owed the card still says so, with when the last restart ran, and offers no Restart now", () => {
  const html = card(view({ status: none() }));
  assert.match(html, /aria-label="Updates"/);
  // Nothing owed is the steady state: a gray dot, not green.
  assert.match(html, /<div class="updates-state none" role="status"><span data-slot="status-dot" data-tone="neutral"[^>]*><\/span><strong>No Kairos restart needed</);
  assert.match(html, /<dt>Last restart<\/dt><dd>[A-Z][a-z]{2} \d/, "the date, not a commit hash");
  assert.doesNotMatch(html, /aaaaaaaa|ffffffff|Latest main/);
  assert.match(html, /<dt>Checked<\/dt>/);
  assert.equal(drainButton(html), "", "a button that could do nothing is not shown");
  assert.match(html, />Check again</);
});

test("a needed drain lists its commits; Drain now asks first; a refusal shows its reason", () => {
  const html = card(view({ status: status() }));
  assert.match(html, /Kairos restart needed/);
  assert.match(html, /2 commits are waiting for a restart\./);
  assert.match(html, /bbbbbbbb<\/code> KAI-193: migration 0026/);
  assert.doesNotMatch(drainButton(html), /disabled/);
  assert.doesNotMatch(html, /data-variant="danger"/);
  assert.match(drainButton(html), /data-variant="primary"/, "a needed drain makes Drain now the primary action");
  const confirm = card(view({ status: status(), phase: { kind: "confirm" } }));
  assert.ok(confirm.includes(DRAIN_WARNING));
  assert.match(confirm, /data-variant="danger"[^>]*><span class="ui-button-label">Restart Kairos now</);
  assert.match(card(view({ status: none(), phase: { kind: "refused", message: "Nothing since the last drain needs one." } })), /Nothing since the last drain needs one\./);
});

test("a running restart says what happens in plain words and cannot be started again; unreadable and old services say why", () => {
  const html = card(view({ status: running() }));
  assert.match(html, /<div class="updates-state running" role="status"><span data-slot="spinner"[^>]*><\/span><strong>Restarting Kairos</);
  assert.match(html, /Agents pause, the Kairos service restarts with the update, and Kairos reopens\./);
  assert.doesNotMatch(html, /\/x\/drain\.log|kairosd|install-cli/);
  assert.equal(drainButton(html), "");
  assert.match(card(view({ unsupported: true })), /It needs the updated Kairos service\./);
  assert.match(card(view({ status: none({ available: false, note: "No installed receipt." }) })), /Cannot tell whether a restart is needed.*No installed receipt\./);
});

test("the store reads once and on window focus, never on a timer, and Check again asks for a fresh answer", async () => {
  const bridge = fakeBridge([none(), status()]);
  const store = new UpdatesStore(bridge);
  const target = new EventTarget();
  const stop = store.start(target);
  await new Promise(setImmediate);
  assert.equal(drainState(store.current), "none");
  target.dispatchEvent(new Event("focus"));
  await new Promise(setImmediate);
  assert.equal(drainState(store.current), "needed", "a drain merged while the window was away shows on return");
  await store.refresh(0);
  assert.deepEqual(bridge.calls.map((c) => c.body), [{}, {}, { max_age_ms: 0 }]);
  stop();
  target.dispatchEvent(new Event("focus"));
  assert.equal(bridge.calls.length, 3);
});

test("an older service is unsupported, and another failure keeps the last answer", async () => {
  const old = new UpdatesStore(fakeBridge([coded("E_UNKNOWN_TYPE")]));
  await old.refresh();
  assert.equal(drainState(old.current), "unsupported");
  const flaky = new UpdatesStore(fakeBridge([status(), coded("E_TIMEOUT")]));
  await flaky.refresh();
  await flaky.refresh();
  assert.equal(drainState(flaky.current), "needed");
  assert.equal(flaky.current.error, "E_TIMEOUT");
});

test("Drain now sends the target it showed, then follows the job until it ends", async () => {
  const bridge = fakeBridge([status(), running(), none()]);
  const store = new UpdatesStore(bridge);
  await store.refresh();
  store.ask();
  assert.ok(!bridge.calls.some((c) => c.type === "install.drain"), "asking does not drain");
  await store.drain();
  await new Promise(setImmediate);
  const sent = bridge.calls.filter((c) => c.type === "install.drain");
  assert.equal(sent.length, 1);
  assert.equal(sent[0].body.expected, SHA("f"));
  assert.equal(drainState(store.current), "running");
  await store.refresh();
  assert.equal(store.current.phase.kind, "idle");
  assert.equal(drainState(store.current), "none");
});

test("the pill renders from the store, and the Focus rail has no drain notice", async () => {
  const store = new UpdatesStore(fakeBridge([status()]));
  const pill = () => renderToStaticMarkup(createElement(UpdatesPill, { store, onOpen: noop }));
  assert.equal(pill(), "");
  await store.refresh();
  assert.match(pill(), /<span data-slot="status-dot" data-tone="warning"[^>]*><\/span><span class="ui-button-label">Restart Kairos to update</);
  // A drain in progress turns the one spinner, as the sync pill does.
  const busy = new UpdatesStore(fakeBridge([running()]));
  await busy.refresh();
  assert.match(renderToStaticMarkup(createElement(UpdatesPill, { store: busy, onOpen: noop })), /<span data-slot="spinner"[^>]*><\/span><span class="ui-button-label">Restarting…</);
  assert.doesNotMatch(readFileSync(new URL("../src/renderer/queue/QueueRail.tsx", import.meta.url), "utf8"), /drain/i);
});

// KAI-246: pressing Drain now queues it behind other heavy builds; the card must not call that running.
test("a queued drain says it waits, for what, and when; agents keep working", () => {
  const html = card(view({ status: waiting() }));
  assert.match(html, /<div class="updates-state waiting" role="status"><span data-slot="status-dot" data-tone="neutral"[^>]*><\/span><strong>Kairos restart queued</);
  assert.match(html, /Agents keep working until it starts\. It runs after KAI-236: iPhone app build, around /);
  assert.equal(drainButton(html), "", "a queued restart offers no second Restart now");
  assert.match(card(view({ status: waiting(["a", "b", "c"], null) })), /It runs after a and 2 more\. The Schedule/);
});

test("while a drain job exists a build-queue event rereads the status; otherwise it does not", async () => {
  const event = (type) => ({ kind: "event", load_id: "l1", event: { type: "event", body: { type, aggregate_type: "build_queue", payload: {} } } });
  const bridge = fakeBridge([none(), waiting(), running()]);
  const store = new UpdatesStore(bridge);
  const stop = store.start(new EventTarget());
  await new Promise(setImmediate);
  bridge.emit(event("schedule.updated"));
  assert.equal(bridge.calls.length, 1, "no drain job, no reread");
  await store.refresh();
  assert.equal(drainState(store.current), "waiting");
  bridge.emit(event("task.updated"));
  assert.equal(bridge.calls.length, 2);
  bridge.emit(event("schedule.updated"));
  await new Promise(setImmediate);
  assert.equal(drainState(store.current), "running", "its turn came");
  stop();
  bridge.emit(event("schedule.updated"));
  assert.equal(bridge.calls.length, 3);
});

test("KAI-343: another device's restart goes through owner.request, and its dialog names the device", async () => {
  const calls = [];
  const bridge = { ksp: { onEvent: () => () => {}, call: async (type, body) => { calls.push({ type, body }); return body.type === "install.drain" ? { started: true, message: "Drain started.", log: null } : status(); } } };
  const store = new UpdatesStore(bridge, "h-mini");
  await store.refresh(0);
  await store.drain();
  assert.deepEqual([...new Set(calls.map((c) => `${c.type} ${c.body.host_id}`))], ["owner.request h-mini"]);
  const drain = calls.find((c) => c.body.type === "install.drain").body;
  assert.equal(drain.body.expected, SHA("f"));
  assert.notEqual(drain.command_id, drain.body.command_id, "the request and the restart each have their own command");
  const html = renderToStaticMarkup(createElement(UpdatesBody, { view: view({ status: status(), phase: { kind: "confirm" } }), device: "Mac mini", onCheck: noop, onAsk: noop, onCancel: noop, onDrain: noop }));
  assert.match(html, /Every agent on Mac mini pauses/);
  assert.match(html, />Restart Kairos</);
});
