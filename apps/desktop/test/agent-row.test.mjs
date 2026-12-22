// KAI-104: an agent box names its agent (title), its launch (CLI · model ·
// effort), its scope, and its live one-phrase status. Pure rules from
// queue/agent-labels.ts, plus the row's markup through renderToStaticMarkup.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { agentActivity, agentDisplayTitle, agentGlyphKey, agentLabel, agentScope, agentSpecParts, agentStartedAt, cliLabel, formatShortTime, modelLabel, uuidV7Time } from "../dist/renderer/queue/agent-labels.js";
import { AgentRow } from "../dist/renderer/queue/AgentRow.js";
import { FakeBridge, agentView, statusView, taskView } from "./fake-bridge.mjs";
import { THIS_HOST } from "@kairos/domain/host";

const lone = { title: "Label agents in task cards", summary: "Show each agent's CLI,\n model, and scope.", agentCount: 1 };
const pair = { title: "Event pipeline rework", summary: "Split filtering from processing.", agentCount: 2 };

test("title: the agent's title, else the task title for a lone agent, else '<CLI> agent', never a short ID", () => {
  assert.equal(agentDisplayTitle(agentView({ title: "Pipeline filter" }), pair), "Pipeline filter");
  assert.equal(agentDisplayTitle(agentView({ title: "  " }), lone), "Label agents in task cards");
  assert.equal(agentDisplayTitle(agentView({ cli: "claude" }), pair), "Claude agent");
  assert.equal(agentDisplayTitle(agentView({ provider: "generic" }), pair), "Command agent");
  assert.equal(agentDisplayTitle(agentView({ provider: "codex" })), "Codex agent", "no task context");
  assert.equal(agentDisplayTitle(agentView({}), { ...lone, title: " " }), "Codex agent", "a blank task title falls through");
});

test("label: CLI · model · effort with human model labels, raw id fallback, 'default model', and no effort when unset", () => {
  assert.equal(agentLabel(agentView({ provider: "generic", cli: "claude", model: "claude-opus-5-5", effort: "xhigh" })), "Claude · Opus 5.5 · xhigh");
  assert.equal(agentLabel(agentView({ cli: "codex", model: "gpt-6-luna", effort: "high" })), "Codex · GPT-6 Luna · high");
  assert.equal(agentLabel(agentView({ cli: "claude", model: "claude-future-9" })), "Claude · claude-future-9");
  assert.equal(agentLabel(agentView({ cli: "kimi", model: null, effort: null })), "Kimi · default model");
  assert.equal(agentLabel(agentView({ cli: "shell" })), "Shell", "a shell has no model");
  assert.equal(agentLabel(agentView({ cli: "htop" })), "htop", "another command shows its own name");
  assert.equal(agentLabel(agentView({ provider: "generic" })), "Command", "before KAI-104: generic is Command");
  assert.equal(agentLabel(agentView({ provider: "codex" })), "Codex");
  assert.equal(cliLabel(agentView({ cli: "Claude" })), "Claude");
  assert.equal(modelLabel(null, "gpt-6-sol"), "GPT-6 Sol", "an unknown CLI still finds a listed model");
  assert.equal(agentGlyphKey(agentView({ provider: "generic", cli: "claude" })), "claude");
  assert.equal(agentGlyphKey(agentView({ provider: "generic" })), "generic");
});

test("scope: the agent's own description, never the task's summary", () => {
  assert.equal(agentScope(agentView({ description: "Filters raw events." })), "Filters raw events.");
  assert.equal(agentScope(agentView({})), null);
  assert.equal(agentScope(agentView({ description: " " })), null);
});

test("activity: emphasized while running, muted otherwise, cut at 60 characters, age in the tooltip", () => {
  const now = Date.parse("2026-11-30T12:00:30Z");
  const running = agentView({ activity: "creating pipeline filter…", activity_at: "2026-11-30T12:00:18Z" });
  assert.deepEqual(agentActivity(running, now), { text: "creating pipeline filter…", live: true, tooltip: "creating pipeline filter…\nUpdated 12 s ago" });
  const waiting = agentView({ activity: "creating post-filter processing loop…", activity_at: "2026-11-30T11:57:30Z", status: statusView({ state: "waiting_input" }) });
  assert.equal(agentActivity(waiting, now).live, false);
  assert.equal(agentActivity(waiting, now).tooltip, "creating post-filter processing loop…\nUpdated 3 min ago");
  assert.equal(agentActivity(running, now, true).live, false, "a stale list mutes it");
  assert.equal(agentActivity(agentView({ activity: "x".repeat(80) }), now).text.length, 60);
  assert.equal(agentActivity(agentView({ activity: "no time" }), now).tooltip, "no time");
  assert.equal(agentActivity(agentView({ activity: null }), now), null);
  assert.equal(agentActivity(agentView({}), now), null);
});

test("the row shows the name and what the agent is doing; its launch and own scope are in the name's tooltip", () => {
  const agent = agentView({ provider: "generic", cli: "claude", model: "claude-opus-5-5", effort: "xhigh", description: "Only the row's markup.", activity: "redesigning the agent row…", activity_at: new Date().toISOString() });
  const html = renderToStaticMarkup(createElement(AgentRow, { bridge: new FakeBridge(), agent, selected: false, onOpen() {}, task: lone }));
  assert.match(html, /<button type="button" class="agent-title" title="Label agents in task cards\nClaude · Opus 5\.5 · xhigh\nOnly the row&#x27;s markup\."[^>]*>Label agents in task cards<\/button>/);
  assert.match(html, /<span class="fq-agent-doing">redesigning the agent row…<\/span>/);
});

test("an agent without a title is '<CLI> agent' beside others, and under its own task's card, which already says the task's title", () => {
  const render = (props) => renderToStaticMarkup(createElement(AgentRow, { bridge: new FakeBridge(), agent: agentView({ provider: "generic" }), selected: false, onOpen() {}, ...props }));
  assert.match(render({ task: pair }), /<button type="button" class="agent-title"[^>]*>Command agent<\/button>/);
  assert.match(render({ task: lone, queueTask: taskView({ title: lone.title }) }), /<button type="button" class="agent-title"[^>]*>Command agent<\/button>/);
  assert.match(render({ task: lone }), /<button type="button" class="agent-title"[^>]*>Label agents in task cards<\/button>/, "a list without task cards (the phone's Agents) names the task");
});

test("KAI-231: the status pill is the state and its age, below the title in every state, so neither is cut short", () => {
  const render = (status) => renderToStaticMarkup(createElement(AgentRow, { bridge: new FakeBridge(), agent: agentView({ cli: "codex", status }), selected: false, onOpen() {}, task: lone }));
  const titleLine = (html) => html.match(/<div class="fq-agent-line">[\s\S]*?<\/div>/)[0];
  const metaLine = (html) => html.match(/<div class="fq-agent-sub"[\s\S]*?<\/div>/)[0];
  for (const status of [statusView(), statusView({ provider_state: "pre_tool_use" })]) {
    const html = render(status);
    assert.doesNotMatch(titleLine(html), /fq-status-pill/);
    assert.match(metaLine(html), /<button type="button" data-marker-trigger="true" aria-haspopup="dialog" aria-label="running · \d+ [a-z]+\. Mark the status wrong" class="status fq-status-pill tone-working">running · \d+ [a-z]+<\/button>/);
    assert.match(metaLine(html), /^<div class="fq-agent-sub" title="running · hook/, "the tooltip keeps the full status");
  }
});

test("the attention badge uses the status line's words and colors, so it never contradicts the pill", async () => {
  const { attentionSummary } = await import("../dist/renderer/queue/AgentRow.js");
  const record = (kind, reason = null, over = {}) => ({ kind, reason, resolved_at: null, ...over });
  const viewed = { acknowledged_at: "2026-12-03T00:00:01.000Z", updated_at: "2026-12-03T00:00:01.000Z" };
  assert.equal(attentionSummary(undefined), null);
  assert.equal(attentionSummary([]), null);
  // KAI-127: a finished turn is ready for review (green) until viewed; a viewed one needs nothing.
  assert.deepEqual(attentionSummary([record("waiting_input")]), { text: "1 · ready for review", tone: "review" });
  assert.equal(attentionSummary([record("waiting_input", null, viewed)]), null, "a viewed finished turn shows no badge");
  assert.deepEqual(attentionSummary([record("waiting_input", "question")]), { text: "1 · question", tone: "needs-you" });
  assert.deepEqual(attentionSummary([record("waiting_approval")]), { text: "1 · needs approval", tone: "needs-you" });
  assert.deepEqual(attentionSummary([record("waiting_input"), record("blocked")]), { text: "2 · blocked", tone: "needs-you" }, "count plus the most urgent record's word");
  assert.deepEqual(attentionSummary([record("waiting_input"), record("blocked", null, { channel: "claude:hook:StopFailure" })]), { text: "2 · error", tone: "error" }, "a provider's API error is red");
  assert.equal(attentionSummary([{ ...record("failed"), resolved_at: "2026-12-03T00:00:00.000Z" }]), null, "resolved records never count");
});

// KAI-127 (the maintainer, 2026-12-03): blue working, orange needs you, green ready for review, gray idle
// once viewed, red error. The row's pill carries the color class the stylesheet paints.
test("KAI-127: each status renders its color on the row's pill and badge", () => {
  const unread = { attention_id: "r1", kind: "waiting_input", reason: null, resolved_at: null, acknowledged_at: null, raised_at: "2026-12-03T00:00:00.000Z", updated_at: "2026-12-03T00:00:00.000Z" };
  const read = { ...unread, acknowledged_at: "2026-12-03T00:00:05.000Z", updated_at: "2026-12-03T00:00:05.000Z" };
  const render = (status, attention) => renderToStaticMarkup(createElement(AgentRow, { bridge: new FakeBridge(), agent: agentView({ cli: "claude", status, ...(attention === undefined ? {} : { attention }) }), selected: false, onOpen() {}, task: lone }));
  const pill = (html) => /class="status fq-status-pill (tone-[a-z-]+)/.exec(html)?.[1];
  assert.equal(pill(render(statusView())), "tone-working");
  assert.equal(pill(render(statusView({ state: "waiting_approval" }))), "tone-needs-you");
  assert.equal(pill(render(statusView({ state: "waiting_input", wait_reason: "question" }))), "tone-needs-you");
  const finished = render(statusView({ state: "waiting_input", wait_reason: "turn_end" }), [unread]);
  assert.equal(pill(finished), "tone-review");
  assert.match(finished, />ready for review · \d+ [a-z]+</);
  assert.doesNotMatch(finished, /fq-attention/, "KAI-231: no count beside the state");
  const viewed = render(statusView({ state: "waiting_input", wait_reason: "turn_end" }), [read]);
  assert.equal(pill(viewed), "tone-idle");
  assert.match(viewed, />idle · \d+ [a-z]+</);
  assert.doesNotMatch(viewed, /fq-attention/, "a viewed finished turn has no badge");
  assert.equal(pill(render(statusView({ state: "failed" }))), "tone-error");
  assert.equal(pill(render(statusView({ state: "blocked", channel: "claude:hook:StopFailure" }))), "tone-error");
  assert.equal(pill(render(statusView({ state: "sleeping", source: "process", ended: "exited", exit_code: 0 }))), "tone-idle");
});

test("the agent's name takes the line's free space and truncates; the status sits on its own line", async () => {
  const { readFile } = await import("node:fs/promises");
  const css = await readFile(new URL("../src/renderer/queue/queue.css", import.meta.url), "utf8");
  assert.match(css, /\.queue-rail \.fq-agent \.agent-title \{ flex: 1 1 auto; min-width: 0;[^}]*text-overflow: ellipsis;/);
  assert.match(css, /\.queue-rail \.fq-agent-line \{ display: flex;/);
});

test("an agent that needs you shows its request in its own words; other states show none", async () => {
  const { agentAsk } = await import("../dist/renderer/queue/AgentRow.js");
  const open = (kind, summary, extra = {}) => ({ attention_id: `r-${kind}`, kind, reason: null, summary, resolved_at: null, acknowledged_at: null, raised_at: "2026-12-16T12:00:00.000Z", updated_at: "2026-12-16T12:00:00.000Z", ...extra });
  assert.equal(agentAsk("needs-you", [open("waiting_approval", "Approve running pnpm run ci:quick.")]), "Approve running pnpm run ci:quick.");
  assert.equal(agentAsk("error", [open("blocked", "  Needs a release build.  ")]), "Needs a release build.");
  assert.equal(agentAsk("working", [open("waiting_approval", "Approve it.")]), null, "only when the row says it needs you");
  assert.equal(agentAsk("needs-you", [open("waiting_approval", "")]), null, "no empty line");
  assert.equal(agentAsk("needs-you", []), null);
});

// KAI-300: the computer each agent runs on, in the status line's tooltip.
test("KAI-300: every row's status tooltip names the computer; another Mac's agent also shows its badge", async (t) => {
  const { agentDevice, setThisDeviceLabel, thisDeviceLabel } = await import("../dist/renderer/device-origin.js");
  t.after(() => setThisDeviceLabel(null));
  const row = (agent) => renderToStaticMarkup(createElement(AgentRow, { bridge: new FakeBridge(), agent, selected: false, onOpen() {}, task: lone }));

  assert.equal(thisDeviceLabel(), `This ${THIS_HOST}`, "before kairosd names this Mac");
  setThisDeviceLabel("  Mac Studio ");
  assert.equal(thisDeviceLabel(), "Mac Studio");
  setThisDeviceLabel("");
  assert.equal(thisDeviceLabel(), `This ${THIS_HOST}`, "a blank name keeps the fallback");
  setThisDeviceLabel("Mac Studio");
  const far = agentView({ cli: "claude", host: { host_id: "h2", label: "MacBook", online: true } });
  assert.deepEqual(agentDevice(agentView({}), "Mac Studio"), { label: "Mac Studio", host: null });
  assert.equal(agentDevice(far, "Mac Studio").label, "MacBook", "another Mac's agent runs on its owner");

  const own = row(agentView({ cli: "claude" }));
  assert.match(own, /\nRuns on Mac Studio\n/, "the status first, then the computer");
  assert.doesNotMatch(own, /fq-host-badge|fq-device-self/, "this Mac's own agents carry no label");
  const remote = row(far);
  assert.match(remote, /\nRuns on MacBook\n/);
  assert.match(remote, /fq-host-badge[^"]*"[^>]*>on\u00a0<span class="fq-host-name">MacBook<\/span></, "another Mac's agent names it in the row");
});

test("KAI-331: a row shows its name and status; the opened agent adds its whole name, what it runs and when it started", () => {
  // UUIDv7 minted at 2026-12-21T19:00:25.931Z
  const agent = agentView({
    agent_id: "01a299f9-f0cb-767a-9a1e-1ca0f9e3e3b6",
    provider: "claude",
    cli: "claude",
    model: "claude-opus-5-5",
    effort: "xhigh",
    title: "Refactor minimalist task cards and expandable agent details",
  });
  assert.equal(uuidV7Time(agent.agent_id), 0x01a299f9f0cb);
  assert.equal(uuidV7Time("not-a-uuid"), null);
  assert.equal(agentStartedAt(agent), 0x01a299f9f0cb);
  assert.deepEqual(agentSpecParts(agent), { cli: "Claude", model: "Opus 5.5", effort: "xhigh" });
  assert.ok(formatShortTime(0x01a299f9f0cb, 0x01a299f9f0cb + 60_000).length > 0);

  const text = (html) => html.replace(/<[^>]*>/g, " ");
  const plain = renderToStaticMarkup(createElement(AgentRow, { bridge: new FakeBridge(), agent, selected: false, onOpen() {}, task: lone }));
  assert.doesNotMatch(plain, /fq-agent-spec/);
  assert.doesNotMatch(text(plain), /Opus 5\.5|xhigh|started/, "a plain row keeps the model in its tooltip");
  assert.match(plain, /title="Refactor minimalist task cards and expandable agent details\nClaude · Opus 5\.5 · xhigh/);

  const opened = renderToStaticMarkup(createElement(AgentRow, { bridge: new FakeBridge(), agent, selected: true, onOpen() {}, task: lone }));
  assert.match(opened, /class="agent-row fq-agent [^"]*selected/);
  assert.match(opened, /<div class="fq-agent-spec" title="Claude · Opus 5\.5 · xhigh\nStarted [^"]+">Claude Opus 5\.5 · xhigh · started [^<]+<\/div>/);
  const future = { ...agent, agent_id: "7fffffff-ffff-7fff-bfff-ffffffffffff" };
  assert.match(renderToStaticMarkup(createElement(AgentRow, { bridge: new FakeBridge(), agent: future, selected: true, onOpen() {}, task: lone })),
    /<div class="fq-agent-spec" title="Claude · Opus 5\.5 · xhigh">Claude Opus 5\.5 · xhigh<\/div>/, "a start time in the future is left out");
});
