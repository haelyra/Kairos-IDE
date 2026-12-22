// KAI-333: the host banner's records that acknowledging resolves (a sync-conflict notice, kind
// requested; a host fault, kind runtime_fault) get Dismiss, and Dismiss all N when several are
// open; any other kind keeps Acknowledge, since it clears only when its condition ends.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { HostBanner, acknowledgeInOrder } from "../dist/renderer/queue/HostBanner.js";
import { FakeBridge } from "./fake-bridge.mjs";

const notice = (n) => ({
  attention_id: `01a29a1a-0000-7000-8000-00000000d00${n}`, scope: "host", kind: "requested", reason: "notify",
  summary: `Sync conflict: data.md: kept NODE2's version, saved Mac ${n}'s as a copy`, resolved_at: null, acknowledged_at: null,
});
// kairosd raises a host fault as kind runtime_fault with the fault as its reason (domain attentionRaiseFault).
const stalled = { attention_id: "01a29a1a-0000-7000-8000-00000000d0f1", scope: "host", kind: "runtime_fault", reason: "host_unresponsive", summary: "Host stalled", resolved_at: null, acknowledged_at: null };
const standing = { attention_id: "01a29a1a-0000-7000-8000-00000000d0f2", scope: "host", kind: "blocked", reason: null, summary: "Waiting on the disk", resolved_at: null, acknowledged_at: null };
const render = (records) => renderToStaticMarkup(createElement(HostBanner, { bridge: new FakeBridge(), records }));
const button = (label) => new RegExp(`<span class="ui-button-label">${label}<`);

test("a sync-conflict notice shows Dismiss, not Acknowledge, as a sentence with no kind prefix", () => {
  const html = render([notice(1)]);
  assert.match(html, button("Dismiss"));
  assert.doesNotMatch(html, /Acknowledge|requested:/);
  assert.match(html, />Sync conflict: data\.md/);
  assert.doesNotMatch(html, /Dismiss all|more\)/, "one record: no Dismiss all and no count");
});

test("several dismissible records add Dismiss all with their count; resolved ones are not counted", () => {
  const html = render([notice(1), notice(2), { ...notice(3), resolved_at: "2026-12-21T00:00:00Z" }, notice(4)]);
  assert.match(html, /\(2 more\)/);
  assert.match(html, button("Dismiss all 3"));
});

test("a host fault is dismissed too, since acknowledging resolves it; another kind keeps Acknowledge", () => {
  assert.match(render([stalled]), button("Dismiss"));
  assert.match(render([stalled]), />The terminal host is not responding\./);
  assert.match(render([standing]), />Acknowledge</);
  assert.doesNotMatch(render([standing]), />Dismiss/);
  assert.match(render([notice(1), notice(2), standing]), button("Dismiss 2 others"), "the records behind it stay dismissible");
  assert.match(render([notice(1), standing]), button("Dismiss 1 other"));
});

test("Dismiss all leaves out a Mac asking to join, whose Review stays", () => {
  const join = { attention_id: "01a29a1a-0000-7000-8000-00000000d0f3", scope: "host", kind: "requested", reason: "peer_join", summary: "Mac Mini asks to join", resolved_at: null, acknowledged_at: null };
  assert.match(render([notice(1), notice(2), join]), button("Dismiss 2 others"), "the join is the newest: its own Dismiss, and the notices behind it");
  assert.match(render([join, notice(1), notice(2)]), button("Dismiss all 2"));
  assert.doesNotMatch(render([join, notice(1)]), /Dismiss all|others?</, "one notice and a join: no Dismiss all");
});

test("Dismiss all acknowledges each record in order and stops at the first failure", async () => {
  const seen = [];
  const all = [notice(1), notice(2), notice(3)];
  assert.equal(await acknowledgeInOrder(all, async (r) => { seen.push(r.attention_id); return { phase: "done" }; }), 3);
  assert.deepEqual(seen, all.map((r) => r.attention_id));
  seen.length = 0;
  assert.equal(await acknowledgeInOrder(all, async (r) => { seen.push(r.attention_id); return { phase: seen.length === 2 ? "failed" : "done" }; }), 1);
  assert.deepEqual(seen, all.slice(0, 2).map((r) => r.attention_id));
});
