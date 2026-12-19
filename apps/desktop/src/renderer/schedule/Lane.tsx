// KAI-128 lane 3: one lane of clips and one clip (Focus Queue's `lane`, `clipView`, and
// ScheduleClipView). A clip is as wide as its label, or as its expected run once zoomed in,
// and stops before its row's next fire. The page owns selection, drag, and nudge state; this
// file draws them and reports pointer and key input back.
import { LockIcon } from "lucide-react";
import type { CSSProperties, KeyboardEvent as ReactKeyboardEvent, PointerEvent as ReactPointerEvent } from "react";
import {
  clipAccessibilityHint, clipAccessibilityLabel, clipLines, clipTime, historyLines, KIND_COLORS, OUTCOME_COLORS, OUTCOME_INFO, snap, snapMinutes,
  type TimelineClip, type TimeWindow,
} from "@kairos/domain/schedule";
import { joinDisplayParts } from "@kairos/domain/format-status";
import { ClipCard, KIND_ICONS, OUTCOME_ICONS } from "./ClipDetail.js";
import { lineWidths, METRICS, naturalWidth, type LaidOutTrack } from "./layout.js";

const HOUR = 3_600_000;
/** Below this a clip shows no text: a few cut letters ("CI …", "Re") say nothing. */
const MIN_TEXT_WIDTH = 56;
/** From this width a line after the title shows even when cut: about 16 characters, enough to read. */
const MIN_CUT_LINE_WIDTH = 120;

/**
 * How many of a clip's lines draw when `visible` px of it are in view, given the width each line
 * needs to show whole (`needs`, title first). None below MIN_TEXT_WIDTH; then the title, cut if it
 * must be; then each later line while it fits whole or the clip is at least MIN_CUT_LINE_WIDTH. So
 * a narrow clip drops its last line, then its second, instead of cutting all three.
 */
export function shownLines(visible: number, needs: readonly number[]): number {
  if (visible < MIN_TEXT_WIDTH || needs.length === 0) return 0;
  let shown = 1;
  while (shown < needs.length && (needs[shown]! <= visible || visible >= MIN_CUT_LINE_WIDTH)) shown += 1;
  return shown;
}

/** A clip's three lines while it sits `offsetPx` from its fire (live and snapped while dragged). */
export function clipText(clip: TimelineClip, offsetPx: number, pxPerMs: number, zone: string): { when: string; run: string; shown: number } {
  const shown = offsetPx === 0 ? clip.start : snap(clip.start + offsetPx / pxPerMs, snapMinutes(pxPerMs * HOUR), zone);
  const lines = clip.outcome !== null ? historyLines(clip, clip.outcome, zone) : clipLines(clip.job, shown, zone);
  return { ...lines, shown };
}

/**
 * The block's own second line, shorter than the card's: the time first (the column header names
 * the zone, and the icon and color name the kind), then what the job does. A past run says how it
 * went only when it did not complete.
 */
export function blockLine(clip: TimelineClip, shown: number, when: string, zone: string): string {
  if (clip.job.build !== undefined) return when;
  const time = clipTime(shown, zone, { zone: false });
  if (clip.outcome !== null) return clip.outcome === "completed" ? time : joinDisplayParts([OUTCOME_INFO[clip.outcome].label, time]);
  return clip.job.actionLabel === null ? time : joinDisplayParts([time, clip.job.actionLabel]);
}

/** Where and how wide a clip draws (FQ clipView): label width, clamped to the slot, widened to the run. */
export function clipGeometry(clip: TimelineClip, text: { when: string; run: string }, pxPerMs: number, windowStart: number): { x: number; width: number; run: number } {
  const natural = naturalWidth(clip.job.title, [text.when, text.run]);
  const run = clip.outcome === null ? clip.job.expectedMs * pxPerMs : 0;
  const slot = (clip.end - clip.start) * pxPerMs - 3;
  const width = Math.max(8, Math.min(slot, Math.max(natural, run)));
  return { x: (clip.start - windowStart) * pxPerMs, width, run: Math.min(run, width) };
}

export type ClipHandlers = {
  onClick(clip: TimelineClip, element: HTMLElement): void;
  onPointerDown(clip: TimelineClip, e: ReactPointerEvent<HTMLButtonElement>): void;
  onPointerMove(clip: TimelineClip, e: ReactPointerEvent<HTMLButtonElement>): void;
  onPointerUp(clip: TimelineClip, e: ReactPointerEvent<HTMLButtonElement>): void;
  onKeyDown(clip: TimelineClip, e: ReactKeyboardEvent<HTMLButtonElement>): void;
  onHover(clipId: string | null): void;
};

export type ClipState = { selectedId: string | null; detailId: string | null; hoveredId: string | null; offsets: ReadonlyMap<string, number> };

export function Lane(props: { item: LaidOutTrack; window: TimeWindow; pxPerMs: number; width: number; zone: string; state: ClipState; handlers: ClipHandlers; onEmptyClick: () => void;
  /** Where the visible part of the timeline starts, in the lanes' pixels (its horizontal scroll). */
  visibleLeft: number }) {
  const { item, state } = props;
  const raised = item.clips.some((c) => c.id === state.hoveredId || state.offsets.has(c.id) || c.id === state.selectedId);
  return (
    <div className={`sch-lane${raised ? " raised" : ""}`} style={{ width: props.width, height: item.height }}
      onClick={(e) => { if (e.target === e.currentTarget) props.onEmptyClick(); }}>
      {item.clips.map((clip) => <Clip key={clip.id} clip={clip} window={props.window} pxPerMs={props.pxPerMs} zone={props.zone} state={state} handlers={props.handlers} visibleLeft={props.visibleLeft} />)}
    </div>
  );
}

function Clip(props: { clip: TimelineClip; window: TimeWindow; pxPerMs: number; zone: string; state: ClipState; handlers: ClipHandlers; visibleLeft: number }) {
  const { clip, state, handlers, pxPerMs } = props;
  const job = clip.job;
  const offset = state.offsets.get(clip.id) ?? 0;
  const text = clipText(clip, offset, pxPerMs, props.zone);
  const line = blockLine(clip, text.shown, text.when, props.zone);
  const past = clip.outcome !== null;
  // Measured from the lines the block draws: an upcoming job's run line is the bar's own width, not text.
  const showsRun = past || job.build !== undefined;
  const g = clipGeometry(clip, { when: line, run: showsRun ? text.run : "" }, pxPerMs, props.window.start);
  // A clip that starts before the visible part of the timeline (under the lane names, or scrolled
  // past) starts its text where the clip comes into view, so it never reads as cut fragments.
  // Its left edge mark moves there too, so a clip with no room for text still reads as one.
  const hidden = Math.max(0, Math.min(g.width, props.visibleLeft - (g.x + offset)));
  const visible = g.width - hidden;
  const [titleNeeds, lineNeeds, runNeeds] = lineWidths(job.title, line, text.run);
  const needs = showsRun ? [titleNeeds, lineNeeds, runNeeds] : [titleNeeds, lineNeeds];
  const lines = shownLines(visible, needs);
  // Hovering shows the card when any line is cut or left out (too narrow, or mostly under the lane names).
  const cut = lines < needs.length || visible < Math.max(...needs);
  const selected = state.selectedId === clip.id;
  const lifted = offset !== 0;
  const showsCard = ((state.hoveredId === clip.id && cut) || lifted) && state.detailId !== clip.id;
  // A completed run is the normal case: it keeps its kind's icon and color; other outcomes are marked.
  const marked = clip.outcome !== null && clip.outcome !== "completed" ? clip.outcome : null;
  const Icon = marked !== null ? OUTCOME_ICONS[marked] : past || job.movable || job.kind === "build" ? KIND_ICONS[job.kind] : LockIcon;
  const style = {
    left: g.x + offset,
    top: METRICS.lanePadding + (METRICS.rowHeight - METRICS.clipHeight) / 2 + clip.row * METRICS.rowHeight,
    width: g.width,
    height: METRICS.clipHeight,
    "--kind": KIND_COLORS[job.kind],
    // A repeat is routine: its many runs keep a light tint, so one-off jobs and problems stand out.
    "--fill": past ? "8%" : job.kind === "interval" ? "14%" : job.movable || job.build?.state === "running" ? "26%" : job.build !== undefined ? "14%" : "18%",
    "--lead": marked !== null ? OUTCOME_COLORS[marked] : KIND_COLORS[job.kind],
    "--hidden": `${hidden}px`,
  } as CSSProperties;
  return (
    <div className={`sch-clip-wrap${selected || showsCard ? " raised" : ""}`} style={style}>
      <button
        type="button"
        className={`sch-clip kind-${job.kind}${past ? " past" : ""}${job.movable ? " movable" : ""}${selected ? " selected" : ""}${lifted ? " lifted" : ""}`}
        data-clip-id={clip.id}
        aria-label={clipAccessibilityLabel(clip, text)}
        aria-description={clipAccessibilityHint(job)}
        aria-pressed={selected}
        onClick={(e) => handlers.onClick(clip, e.currentTarget)}
        onPointerDown={(e) => handlers.onPointerDown(clip, e)}
        onPointerMove={(e) => handlers.onPointerMove(clip, e)}
        onPointerUp={(e) => handlers.onPointerUp(clip, e)}
        onPointerCancel={(e) => handlers.onPointerUp(clip, e)}
        onKeyDown={(e) => handlers.onKeyDown(clip, e)}
        onMouseEnter={() => handlers.onHover(clip.id)}
        onMouseLeave={() => handlers.onHover(null)}
      >
        {g.run > 12 ? <span className="sch-clip-run" style={{ width: g.run }} /> : null}
        <span className="sch-clip-lead" />
        {/* Too narrow to read (a repeat every few hours, zoomed out): the bar alone; hovering shows its card. */}
        {lines === 0 ? null : <>
          <span className="sch-clip-title">{job.title}</span>
          {lines < 2 ? null : <span className="sch-clip-line"><span className="sch-clip-icon" style={marked !== null ? { color: OUTCOME_COLORS[marked] } : undefined}><Icon size={12} /></span><span className="sch-clip-text">{line}</span></span>}
          {/* An upcoming job's span is the bar's own width; a past run says what happened, and a build its
              timing ("longer than usual", "no start estimate yet"), which the bar cannot show. */}
          {lines < 3 ? null : <span className="sch-clip-line sch-clip-run-text">{text.run}</span>}
        </>}
      </button>
      {showsCard ? <ClipCard job={job} outcome={clip.outcome} when={text.when} run={text.run} /> : null}
    </div>
  );
}
