// KAI-128 lane 3: the ruler (day and time labels, the "now" capsule) and the grid behind the
// lanes (day and hour lines, the now line): Focus Queue's ScheduleRuler and ScheduleGrid. Only
// the marks inside `visible` are drawn, so a long, zoomed-in window stays a few dozen nodes.
import { dayLabel, rulerLabel, rulerMarks, type TimeWindow } from "@kairos/domain/schedule";
import { METRICS } from "./layout.js";

/** Room a label needs, so one that would be cut at an edge of the view is not drawn at all. */
const DAY_LABEL_PX = 96;
const TIME_LABEL_PX = 64;
/** The least room between two labels. */
const LABEL_GAP_PX = 8;
/** The pinned left label needs only its own width ("Thu, Dec 17" is about 70 px) before the next day starts. */
const EDGE_DAY_PX = 80;

/**
 * `from`/`to` are the ruler pixels on screen. The left edge names the day it shows, so a zoomed-in
 * view still says which day it is, unless a day starts right there and names itself. A label that
 * would be cut at either edge is left out.
 */
export function Ruler(props: { window: TimeWindow; visible: TimeWindow; pxPerMs: number; now: number; zone: string; width: number; from: number; to: number }) {
  const { window: win, pxPerMs, now, zone, from, to } = props;
  const x = (at: number): number => (at - win.start) * pxPerMs;
  const shown = rulerMarks(props.visible, pxPerMs, zone).filter((m) => {
    const left = x(m.at) + 3;
    return left >= from && left + (m.isDay ? DAY_LABEL_PX : TIME_LABEL_PX) <= to;
  });
  // A day that starts near the left edge names itself; otherwise the edge names the day it is in.
  // The same room is kept for it below, so a day just past it is labelled and none is skipped.
  const edgeDay = !shown.some((m) => m.isDay && x(m.at) < from + EDGE_DAY_PX + LABEL_GAP_PX);
  // Labels never overlap: zoomed out on a narrow window a day is narrower than its label. Days and
  // times are two rows; in each, labels are kept left to right while they fit, and one that does
  // not is dropped (its gridline stays).
  const lastRight = { day: edgeDay ? from + 3 + EDGE_DAY_PX : -Infinity, time: -Infinity };
  const labelled = new Set(shown.filter((m) => {
    const row = m.isDay ? "day" : "time";
    const left = x(m.at) + 3;
    if (left < lastRight[row] + LABEL_GAP_PX) return false;
    lastRight[row] = left + (m.isDay ? DAY_LABEL_PX : TIME_LABEL_PX);
    return true;
  }));
  const nowX = x(now);
  return (
    <div className="sch-ruler" style={{ width: props.width, height: METRICS.rulerHeight }} aria-hidden="true">
      {edgeDay ? <span className="sch-mark day" style={{ left: from + 3 }}>{dayLabel(win.start + from / pxPerMs, zone)}</span> : null}
      {shown.filter((m) => labelled.has(m)).map((m) => (
        <span key={m.at} className={`sch-mark${m.isDay ? " day" : ""}`} style={{ left: x(m.at) + 3 }}>{rulerLabel(m, zone)}</span>
      ))}
      <span className="sch-now-capsule" style={{ left: nowX - 10 }}>now</span>
    </div>
  );
}

/**
 * The day and hour lines and the now line, filling the lanes' box (schedule.css). `from` is the
 * first lane pixel on screen: lines left of it are under the lane names and are not drawn, so none
 * shows through a row's border or a hovered lane name.
 */
export function Grid(props: { window: TimeWindow; visible: TimeWindow; pxPerMs: number; now: number; zone: string; width: number; from: number }) {
  const { window: win, pxPerMs, from } = props;
  const x = (at: number): number => (at - win.start) * pxPerMs;
  const marks = rulerMarks(props.visible, pxPerMs, props.zone).filter((m) => x(m.at) >= from);
  const nowX = x(props.now);
  return (
    <div className="sch-grid" style={{ width: props.width }} aria-hidden="true">
      {marks.map((m) => <span key={m.at} className={`sch-gridline${m.isDay ? " day" : ""}`} style={{ left: x(m.at) }} />)}
      {nowX >= from ? <span className="sch-now-line" style={{ left: nowX }} /> : null}
    </div>
  );
}
