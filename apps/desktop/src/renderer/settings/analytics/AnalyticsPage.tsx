// KAI-127 lane 3: Focus Queue's Token analytics page (ECCFocusQueue
// Sources/ECCFocusQueue/TokenAnalyticsView.swift), opened from Settings › General › Diagnostics.
// Token usage from kairosd's usage records and the providers' own transcripts; no model is called
// to render it. The snapshot is read once when the page opens and every range is built from it,
// so switching the range or hovering a chart never refetches.
import { useEffect, useMemo, useRef, useState, type RefObject } from "react";
import type { KairosBridge } from "../../bridge.js";
import { Disclosure, PageHeader, SegmentedControl, Spinner } from "../../ui/index.js";
import { Card, ComponentBars, DayBars, HBars, slotColor } from "./charts.js";
import { compact, DEFAULT_RANGE, isRangeDays, localTimeZone, RANGE_OPTIONS, type RangeDays } from "./format.js";
import { loadAnalyticsInput } from "./load.js";
import { actualLabel, buildAnalytics, cachedLabel, callsLabel, dayHasTokens, type AnalyticsInput, type AnalyticsModel, type StepRow } from "./model.js";
import { remoteHost } from "@kairos/domain/host";
// analytics.css is loaded by styles.ts.

export const SESSIONS_NOTE = "Per-agent usage needs the updated Kairos service.";
export const STEPS_NOTE = "Per-step usage needs the updated Kairos service.";
export const USAGE_NOTE = "App step usage needs the updated Kairos service.";

/** What the page shows before the snapshot arrives: every section in its empty state. */
export function emptyInput(now: number, timeZone: string): AnalyticsInput {
  return {
    now, timeZone,
    usage: { state: "full", cells: [], message: null, dataQuality: [] },
    sessions: { state: "ready", agents: [], message: null, dataQuality: [], filesRead: 0 },
  };
}

/** `pageRef`: the page's region, which Settings' Escape reads (only one of the two pages shows at a time). */
export function AnalyticsPage(props: { bridge: KairosBridge; onClose: () => void; pageRef?: RefObject<HTMLDivElement | null> }) {
  const [opened] = useState(() => ({ now: Date.now(), timeZone: localTimeZone() }));
  const [input, setInput] = useState<AnalyticsInput | null>(null);
  const [range, setRange] = useState<RangeDays>(DEFAULT_RANGE);
  useEffect(() => {
    let live = true;
    void loadAnalyticsInput(props.bridge, opened.now, opened.timeZone).then((next) => { if (live) setInput(next); });
    return () => { live = false; };
  }, [props.bridge, opened]);
  const model = useMemo(() => buildAnalytics(input ?? emptyInput(opened.now, opened.timeZone)), [input, opened]);
  return <AnalyticsView model={model} loading={input === null} range={range} onRange={setRange} onClose={props.onClose} {...(props.pageRef === undefined ? {} : { pageRef: props.pageRef })} />;
}

const RANGE_CHOICES = RANGE_OPTIONS.map((n) => ({ value: String(n), label: n === 1 ? "1 day" : `${n} days` }));

export function AnalyticsView({ pageRef: givenRef, ...props }: { model: AnalyticsModel; loading: boolean; range: RangeDays; onRange(next: RangeDays): void; onClose(): void; pageRef?: RefObject<HTMLDivElement | null> }) {
  const { model, range } = props;
  // The page takes focus when it opens (not its back button, whose tooltip would cover the header).
  const ownRef = useRef<HTMLDivElement>(null);
  const pageRef = givenRef ?? ownRef;
  useEffect(() => { pageRef.current?.focus({ preventScroll: true }); }, [pageRef]);
  return (
    <div className="analytics-page" role="region" aria-label="Token analytics" tabIndex={-1} ref={pageRef}>
      <PageHeader className="analytics-header" title="Token analytics" backLabel="Back to settings" onBack={props.onClose}
        actions={<SegmentedControl ariaLabel="Range" value={String(range)} options={RANGE_CHOICES} onValueChange={(next) => { const n = Number(next); if (isRangeDays(n)) props.onRange(n); }} />}>
        {props.loading ? <Spinner label="Loading" /> : null}
      </PageHeader>
      <div className="analytics-scroll">
        <div className="analytics-column">
          <SummaryTiles model={model} range={range} />
          <p className="analytics-caption">
            Snapshot taken when opened; reopen to update. Days follow your {remoteHost()}&apos;s time zone. Calls show reported usage / attempts; attempts without reports may have failed or been stopped.
          </p>
          <AgentDaily model={model} range={range} />
          <StepDaily model={model} range={range} />
          <QChatUsage model={model} range={range} />
          <PerAgent model={model} range={range} />
          <ContextBreakdown model={model} range={range} />
          <Components model={model} range={range} />
          <Explanation />
          <Footer model={model} />
        </div>
      </div>
    </div>
  );
}

type SectionProps = { model: AnalyticsModel; range: RangeDays };

const Empty = (props: { text: string }) => <p className="analytics-empty">{props.text}</p>;
const Note = (props: { text: string }) => <p className="analytics-empty analytics-note">{props.text}</p>;

function sessionsNote(model: AnalyticsModel): string | null {
  if (model.sessionsState === "unavailable") return SESSIONS_NOTE;
  if (model.sessionsState === "failed") return `Couldn't read agent transcripts: ${model.sessionsMessage ?? "unknown error"}`;
  return null;
}

function stepsNote(model: AnalyticsModel): string | null {
  if (model.usageState === "unavailable") return USAGE_NOTE;
  if (model.usageState === "failed") return `Couldn't read usage: ${model.usageMessage ?? "unknown error"}`;
  if (model.usageState === "legacy") return STEPS_NOTE;
  return null;
}

/** The terms the charts use, collapsed under the charts. */
function Explanation() {
  return (
    <Disclosure className="analytics-explanation" summary="Where these numbers come from">
      <dl className="analytics-sources">
        <dt>Actual</dt>
        <dd>Tokens the provider reported. Agent sessions come from Claude and Codex transcripts on this {remoteHost()}; app steps come from each model call's usage report. Actual counts include cached tokens the model re-reads on every turn.</dd>
        <dt>Kairos text</dt>
        <dd>An estimate (characters ÷ 4) of only the text Kairos adds. It is one part of the actual input, so it is always smaller.</dd>
        <dt>CLI prompt &amp; other</dt>
        <dd>Actual input minus Kairos text: the CLI's own system prompt, tool definitions, and instruction files Kairos does not measure.</dd>
      </dl>
    </Disclosure>
  );
}

function Tile(props: { title: string; value: string; detail: string }) {
  return (
    <div className="analytics-tile" role="group" aria-label={props.title}>
      <span className="analytics-tile-title">{props.title}</span>
      <span className="analytics-tile-value">{props.value}</span>
      <span className="analytics-tile-detail">{props.detail}</span>
    </div>
  );
}

function SummaryTiles({ model, range }: SectionProps) {
  const r = model.ranges[range];
  const agents = model.sessionsState === "ready";
  const steps = model.usageState === "full" || model.usageState === "legacy";
  const missing = model.sessionsState === "unavailable" ? "Needs the updated Kairos service" : "Transcripts unavailable";
  return (
    <div className="analytics-tiles">
      <Tile title={`Agent tokens · ${range}d`} value={agents ? compact(r.agentTotal) : "—"} detail={agents ? `${r.agents.length} active agents` : missing} />
      <Tile title={`Average per agent · ${range}d`} value={agents ? compact(r.agentAverage) : "—"} detail={agents ? `Last 12 months: ${compact(model.yearAverage)}` : missing} />
      <Tile title="Average starting context" value={agents ? compact(model.averageStart) : "—"} detail="First model turn of an agent, last 12 months" />
      <Tile title={`App model calls · ${range}d`} value={steps ? compact(r.stepTotal) : "—"} detail="Development steward, contract generator" />
      <Tile title={`Queue chat · ${range}d`} value={model.usageState === "full" ? compact(r.qchatTotal) : "—"} detail={model.usageState === "full" ? qchatTileDetail(r.qchat) : "Needs the updated Kairos service"} />
    </div>
  );
}

function AgentDaily({ model, range }: SectionProps) {
  const stack = model.ranges[range].agentDaily;
  const note = sessionsNote(model);
  return (
    <Card title="Daily agent usage" subtitle="All tracked agent sessions, by how the provider processed the tokens.">
      {note !== null ? <Note text={note} /> : !dayHasTokens(stack) ? <Empty text="No agent transcript usage in this range." /> : <DayBars stack={stack} height={220} label="Daily agent usage" />}
    </Card>
  );
}

function StepDaily({ model, range }: SectionProps) {
  const r = model.ranges[range];
  const note = stepsNote(model);
  const blocked = model.usageState === "unavailable" || model.usageState === "failed";
  return (
    <Card title="Daily usage by app step" subtitle="Actual tokens for each model call Kairos makes on its own.">
      {blocked ? null : !dayHasTokens(r.stepDaily) ? <Empty text="No reported model calls in this range." /> : <DayBars stack={r.stepDaily} height={200} label="Daily usage by app step" />}
      {note !== null ? <Note text={note} /> : <StepTable model={model} range={range} />}
    </Card>
  );
}

/** "12 turns · watcher 64%": how many turns ran, and the watcher's share of their tokens. */
export function qchatTileDetail(rows: readonly StepRow[]): string {
  const turns = rows.reduce((s, r) => s + r.attempts, 0);
  const total = rows.reduce((s, r) => s + (r.actualTotal ?? 0), 0);
  const watch = rows.find((r) => r.step.key === "qchat_watch")?.actualTotal ?? 0;
  const count = `${turns.toLocaleString("en-US")} turn${turns === 1 ? "" : "s"}`;
  return total > 0 ? `${count} · watcher ${Math.round((watch * 100) / total)}%` : count;
}

/** KAI-180: Queue chat's tokens by mode: the watcher, the Orchestrator chat, and the App assistant. */
function QChatUsage({ model, range }: SectionProps) {
  const r = model.ranges[range];
  const note = model.usageState === "legacy" ? STEPS_NOTE : stepsNote(model);
  const reported = r.qchat.some((row) => row.attempts > 0);
  return (
    <Card title="Queue chat usage" subtitle="Actual tokens for each Queue chat turn, by who started it.">
      {note !== null ? <Note text={note} /> : (
        <>
          {!dayHasTokens(r.qchatDaily) ? <Empty text={reported ? "No reported Queue chat tokens in this range." : "No Queue chat turns in this range."} /> : <DayBars stack={r.qchatDaily} height={200} label="Daily Queue chat usage" />}
          <StepRows rows={r.qchat} first="Mode" unit="turn" total={r.qchatTotal} />
          <p className="analytics-caption">
            Watcher (experimental): Orchestrator turns Kairos starts when a supervised agent stops. Orchestrator: turns you send in Queue chat's Orchestrator mode or a task chat. App assistant: turns in Queue chat's App assistant tabs. A stopped turn counts what its provider reported before it stopped.
          </p>
          {r.qchatBreakdown.rows.length > 0 ? (
            <>
              <h3 className="analytics-h3">Average prompt per turn</h3>
              <HBars chart={r.qchatBreakdown} rowHeight={30} label="Queue chat: average prompt per turn" />
              <p className="analytics-caption">A turn's input adds up every model call in its tool loop, so "other" includes the conversation the model re-reads on each call.</p>
            </>
          ) : null}
        </>
      )}
    </Card>
  );
}

function StepTable({ model, range }: SectionProps) {
  return <StepRows rows={model.ranges[range].steps} first="Step" unit="run" total={null} />;
}

/** One row per step: calls, actual tokens, cached share, and Kairos's own text. `total` adds a share column. */
function StepRows(props: { rows: readonly StepRow[]; first: string; unit: string; total: number | null }) {
  const { rows, total } = props;
  return (
    <table className="analytics-table">
      <thead>
        <tr>
          <th scope="col">{props.first}</th>
          <th scope="col">{props.unit === "run" ? "Calls" : "Turns"}</th>
          <th scope="col">Actual total</th>
          {total === null ? null : <th scope="col">Share</th>}
          <th scope="col">Actual / {props.unit}</th>
          <th scope="col" title="Share of the actual total that was prompt-cache reads or writes: context the provider re-read, not new text">Cached</th>
          <th scope="col">Kairos text / {props.unit}</th>
        </tr>
      </thead>
      <tbody>
        {rows.map((row) => (
          <tr key={row.step.key}>
            <th scope="row" title={row.step.detail} tabIndex={0} aria-description={row.step.detail}>
              <span className="analytics-dot" style={{ background: slotColor(row.step.slot) }} aria-hidden="true" />{row.step.title}
            </th>
            <td>{callsLabel(row)}</td>
            <td className={row.actualTotal === null ? "muted" : ""}>{actualLabel(row)}</td>
            {total === null ? null : <td>{total > 0 && row.actualTotal !== null ? `${Math.round((row.actualTotal * 100) / total)}%` : "—"}</td>}
            <td>{row.actualAverage === null ? "—" : compact(row.actualAverage)}</td>
            <td className="muted" title="Share of the actual total that was prompt-cache reads or writes: context the provider re-read, not new text">{cachedLabel(row)}</td>
            <td>{row.estimatedAverage > 0 ? compact(row.estimatedAverage) : "—"}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function PerAgent({ model, range }: SectionProps) {
  const r = model.ranges[range];
  const note = sessionsNote(model);
  return (
    <Card title="Average per agent" subtitle="Total tokens one agent session uses, from its transcript.">
      {note !== null ? <Note text={note} /> : (
        <>
          <table className="analytics-table">
            <thead>
              <tr>
                <th scope="col">Provider</th>
                <th scope="col">Agents</th>
                <th scope="col">Avg total</th>
                <th scope="col">Avg turns</th>
                <th scope="col">Avg start</th>
                <th scope="col">Avg peak</th>
              </tr>
            </thead>
            <tbody>
              {model.providers.map((p) => (
                <tr key={p.provider}>
                  <th scope="row"><span className="analytics-dot" style={{ background: slotColor(p.slot) }} aria-hidden="true" />{p.title}</th>
                  <td>{p.agents.toLocaleString("en-US")}</td>
                  <td>{compact(p.avgTotal)}</td>
                  <td>{p.avgTurns.toLocaleString("en-US")}</td>
                  <td>{compact(p.avgStart)}</td>
                  <td>{compact(p.avgPeak)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="analytics-caption">Agents active in the last 12 months.</p>
          {r.largest.chart.rows.length > 0 ? (
            <>
              <div className="analytics-subhead">
                <h3>{range === 1 ? "Largest agents · today" : `Largest agents · last ${range} days`}</h3>
                <span className="analytics-caption">Dashed line: average {compact(r.largest.average)} across {r.largest.count} agents</span>
              </div>
              <HBars chart={r.largest.chart} rowHeight={28} average={r.largest.average} legend={false} label="Largest agents" />
            </>
          ) : null}
        </>
      )}
    </Card>
  );
}

function ContextBreakdown({ model, range }: SectionProps) {
  const r = model.ranges[range];
  const note = sessionsNote(model);
  const callsNote = stepsNote(model);
  return (
    <Card title="Context window breakdown"
      subtitle={"What fills the model's context. Bars are averages across runs. \"Other\" is everything the CLI loads that Kairos does not measure, such as its own prompt, tool definitions, and the user's instruction files."}>
      <h3 className="analytics-h3">Agent's first turn</h3>
      {note !== null ? <Note text={note} /> : model.firstTurn.rows.length === 0 ? <Empty text="No agent transcripts to measure yet." /> : (
        <>
          <HBars chart={model.firstTurn} rowHeight={34} label="Agent's first turn" />
          <p className="analytics-caption">Agents active in the last 12 months; Kairos text is the average launch of the last 30 days.</p>
        </>
      )}
      <h3 className="analytics-h3">Context growth during a session</h3>
      {note !== null ? <Note text={note} /> : model.growth.rows.length === 0 ? <Empty text="No agent transcripts to measure yet." /> : (
        <>
          <HBars chart={model.growth} rowHeight={24} label="Context growth during a session" />
          <p className="analytics-caption">Context windows: {model.contextWindows}. Peak is the largest single turn, averaged across agents active in the last 12 months.</p>
        </>
      )}
      <h3 className="analytics-h3">App model calls: average prompt per run</h3>
      {callsNote !== null ? <Note text={callsNote} /> : r.callBreakdown.rows.length === 0 ? <Empty text="No reported model calls yet." /> : (
        <HBars chart={r.callBreakdown} rowHeight={30} label="App model calls: average prompt per run" />
      )}
    </Card>
  );
}

function Components({ model, range }: SectionProps) {
  const r = model.ranges[range];
  const note = stepsNote(model);
  const none = r.launchComponents.length === 0 && r.commandComponents.length === 0;
  return (
    <Card title="Kairos text by component" subtitle="Estimated tokens (characters ÷ 4) that each piece of app text adds.">
      {note !== null ? <Note text={note} /> : none ? <Empty text="No component measurements in this range." /> : null}
      {note === null && r.launchComponents.length > 0 ? (
        <>
          <h3 className="analytics-h3">Agent launch prompt · average per launch</h3>
          <ComponentBars rows={r.launchComponents} />
        </>
      ) : null}
      {note === null && r.commandComponents.length > 0 ? (
        <>
          <h3 className="analytics-h3">Commands agents run · average output per call</h3>
          <ComponentBars rows={r.commandComponents} />
        </>
      ) : null}
    </Card>
  );
}

function Footer({ model }: { model: AnalyticsModel }) {
  return (
    <footer className="analytics-footer">
      <span>Usage events from the Kairos service{model.sessionsState === "ready" ? ` · ${model.filesRead.toLocaleString("en-US")} transcript files read` : ""} · {model.timeZone}</span>
      {model.dataQuality.map((n) => <span key={n}>{n}</span>)}
    </footer>
  );
}
