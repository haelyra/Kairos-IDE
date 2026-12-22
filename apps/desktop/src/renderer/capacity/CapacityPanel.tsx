// KAI-129: Focus Queue's CapacityPanelView (CapacityView.swift): the compact hardware and budget
// readout above the queue's tabs and at the top of the New Task sheet. Advisory only; it never
// blocks a launch. Shown only while Settings › General › Capacity panel is on.
import { TrendingDownIcon, TrendingUpIcon, type LucideIcon } from "lucide-react";
import { gigabytes, meterTone, READINESS_HEADLINES, type CapacityTrend, type LaunchReadiness } from "@kairos/domain/capacity";
import { useSyncExternalStore, type ReactNode } from "react";
import { ScheduledLink } from "../queue/ProjectHeader.js";
import { useViewPrefs } from "../shell/view-prefs.js";
import { Spinner, StatusDot, type Tone } from "../ui/index.js";
import { capacityFeedFor, INITIAL_CAPACITY, type CapacityState } from "./model.js";
import { plural } from "../format.js";

/** A load that is moving shows which way; a steady one shows nothing. */
const TREND: Record<CapacityTrend, { icon: LucideIcon; text: string } | null> = {
  rising: { icon: TrendingUpIcon, text: "Load rising" },
  steady: null,
  easing: { icon: TrendingDownIcon, text: "Load easing" },
};

/** Comfortable is calm; Busy and Overloaded are the limit-close-to-running-out signal. */
const READINESS_TONES: Record<LaunchReadiness, Tone> = { comfortable: "success", cautious: "warning", strained: "danger" };

/** One line: the name, a short bar, the percent. The exact figures are in its tooltip. */
function Meter(props: { label: string; fraction: number; detail: string }) {
  const percent = Math.round(Math.min(1, props.fraction) * 100);
  const width = `${Math.max(3, percent)}%`;
  return (
    <div className="capacity-meter" title={props.detail}>
      <span className="capacity-meter-label">{props.label}</span>
      <div className="capacity-bar" role="meter" aria-label={props.label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={percent} aria-valuetext={`${percent}%, ${props.detail}`}>
        <div className={`capacity-bar-fill tone-${meterTone(props.fraction)}`} style={{ width }} />
      </div>
      <span className="capacity-meter-value">{percent}%</span>
    </div>
  );
}

export type CapacityPanelViewProps = { state: CapacityState; scheduledCount?: number; onOpenSchedule?: (() => void) | undefined; /** KAI-191: the cluster node whose load this is; its name leads the headline. */ node?: string | undefined };

/** The panel for one feed state; split out so tests render it without a feed. */
export function CapacityPanelView(props: CapacityPanelViewProps) {
  const { snapshot, advice, trend } = props.state;
  const { node } = props;
  // The advice alone, steady: the other tips repeat the figures now in the meters' tooltips.
  const tip = props.state.advice?.tips[0] ?? null;
  const Trend = TREND[trend];
  let body: ReactNode;
  if (snapshot !== null && advice !== null) {
    // The verdict, the two meters, and one piece of advice. The figures behind the meters are in their
    // tooltips: the live agents with CPU, swap (memory running short) with Memory. Tokens are the usage
    // meters' to show.
    const live = snapshot.liveAgentCount === 0 ? "" : `, ${node === undefined ? `${snapshot.liveAgentCount} live` : plural(snapshot.liveAgentCount, "Kairos job")}`;
    const swap = snapshot.swapUsedBytes > 0 ? `, swap ${gigabytes(snapshot.swapUsedBytes)} GB` : "";
    body = (
      <>
        <div className="capacity-head">
          <StatusDot tone={READINESS_TONES[advice.readiness]} />
          {node === undefined ? null : <span className="capacity-node" title={node}>{node}</span>}
          {/* One span, so the scheduled link sits a word space after the headline, not a flex gap. */}
          <span className="capacity-title">
            <span className="capacity-headline">{READINESS_HEADLINES[advice.readiness]}</span>
            {/* Scheduled launches are this Mac's, so a node's panel leaves them out. */}
            {node === undefined && (props.scheduledCount ?? 0) > 0 ? <>{" "}<ScheduledLink count={props.scheduledCount ?? 0} {...(props.onOpenSchedule === undefined ? {} : { onOpen: props.onOpenSchedule })} /></> : null}
          </span>
          <span className="spacer" />
          {Trend === null ? null : <span className="capacity-trend" title={Trend.text} role="img" aria-label={Trend.text}><Trend.icon size={14} /></span>}
        </div>
        <div className="capacity-meters">
          <Meter label="CPU" fraction={snapshot.cpuUsedFraction} detail={`${snapshot.cpuCoreCount} cores${live}`} />
          <Meter label="Memory" fraction={snapshot.memoryUsedFraction} detail={`${gigabytes(snapshot.memoryUsedBytes)} of ${gigabytes(snapshot.memoryTotalBytes)} GB${swap}`} />
        </div>
        {tip !== null ? <p className="capacity-tip" key={tip} title={tip}>{tip}</p> : null}
      </>
    );
  } else if (props.state.note !== null) {
    body = <p className="capacity-note">{props.state.note}</p>;
  } else {
    body = <div className="capacity-loading"><Spinner />{node === undefined ? "Reading machine load…" : `Reading ${node}…`}</div>;
  }
  return <section className="capacity-panel" aria-label={node === undefined ? "Machine capacity estimate" : `Capacity estimate for ${node}`}>{body}</section>;
}

type LivePanelProps = {
  bridge: Parameters<typeof capacityFeedFor>[0]; scheduledCount?: number; onOpenSchedule?: (() => void) | undefined;
  /** KAI-191: show this cluster node instead of this Mac. */
  node?: string | undefined;
  /** KAI-191: the sheet launches on another Mac, whose load Kairos does not read; say so instead of showing this Mac's. */
  otherMac?: string | undefined;
};

/** The live panel: subscribes to the bridge's shared feed while mounted. */
export function CapacityPanel(props: LivePanelProps) {
  return props.otherMac === undefined ? <FeedPanel {...props} />
    : <CapacityPanelView state={{ ...INITIAL_CAPACITY, note: `Kairos does not read ${props.otherMac}'s load.` }} />;
}

function FeedPanel(props: LivePanelProps) {
  const feed = capacityFeedFor(props.bridge, props.node);
  const state = useSyncExternalStore(feed.subscribe, feed.getSnapshot, feed.getSnapshot);
  return <CapacityPanelView state={state} node={props.node} {...(props.scheduledCount === undefined ? {} : { scheduledCount: props.scheduledCount })} onOpenSchedule={props.onOpenSchedule} />;
}

/** The panel when Settings turns it on, else nothing (and no requests). */
export function OptionalCapacityPanel(props: Parameters<typeof CapacityPanel>[0]) {
  return useViewPrefs().capacityPanel ? <CapacityPanel {...props} /> : null;
}
