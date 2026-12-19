// KAI-128 lane 3: the Schedule page's sizes (Focus Queue's ScheduleTimelineMetrics) and the
// pure arrangement it draws: jobs and history from the page data, grouped and expanded into
// clips for the window, at the zoom the slider and the page width give.
import {
  clips, groups, historyRuns, HISTORY_RETENTION_MS, jobs, scale as fitScaleFor, taskInfo, window as timelineWindow, zoomFactor,
  type TimelineClip, type TimelineGroup, type TimelineInput, type TimelineJob, type TimelineRun, type TimelineTrack, type TimeWindow,
} from "@kairos/domain/schedule";
import { REPORT_KIND_INFO } from "../api/reports.js";
import type { ScheduleData } from "./contract.js";

export const METRICS = {
  headerWidth: 168,
  rulerHeight: 46,
  groupHeight: 22,
  rowHeight: 50,
  clipHeight: 44,
  lanePadding: 4,
  /** A fire closer than this (in px) to the previous one in its row moves to a new row. */
  minimumClipGap: 26,
  /** Past kept left of now when the page opens on now. */
  nowLeadIn: 16,
  /** The most an hour may stretch at full zoom. */
  maximumPxPerHour: 960,
} as const;

const HOUR = 3_600_000;

export const laneHeight = (rows: number): number => Math.max(1, rows) * METRICS.rowHeight + 2 * METRICS.lanePadding;

/** As schedule.css draws them: the title medium and the lines regular, both at --text-xs (12 px). */
export const TITLE_FONT = "500 12px -apple-system, BlinkMacSystemFont, system-ui, sans-serif";
export const LINE_FONT = "400 12px -apple-system, BlinkMacSystemFont, system-ui, sans-serif";
/** The 12 px icon and the 4 px gap before a line's text. */
const ICON_ALLOWANCE = 16;

let context: CanvasRenderingContext2D | null | undefined;
const widths = new Map<string, number>();
/** A text's width in px for `font`: measured with a canvas when there is one, else estimated. */
export function textWidth(text: string, font: string): number {
  const key = `${font}|${text}`;
  const known = widths.get(key);
  if (known !== undefined) return known;
  if (context === undefined) {
    try { context = typeof document === "undefined" ? null : document.createElement("canvas").getContext("2d"); } catch { context = null; }
  }
  let width: number;
  if (context !== null) {
    context.font = font;
    width = context.measureText(text).width;
  } else {
    // System font averages: about 0.58 em per character semibold, 0.55 em regular.
    const size = Number(/(\d+(?:\.\d+)?)px/.exec(font)?.[1] ?? 10);
    width = text.length * size * (font.startsWith("400") ? 0.55 : 0.58);
  }
  if (widths.size > 4_000) widths.clear();
  widths.set(key, width);
  return width;
}

/** A clip's side padding (schedule.css: --space-2 left, --space-1 right) and 2 px to spare. */
const CLIP_PADDING = 14;

/** The width a clip needs to show its three lines untruncated (FQ naturalWidth). */
export function naturalWidth(title: string, lines: readonly string[]): number {
  const lineWidth = Math.max(0, ...lines.map((l) => textWidth(l, LINE_FONT)));
  return Math.ceil(Math.max(textWidth(title, TITLE_FONT), lineWidth + ICON_ALLOWANCE)) + CLIP_PADDING;
}

/** The clip width each of its lines needs to show whole: the title, the line after its icon, the run line. */
export function lineWidths(title: string, line: string, run: string): [number, number, number] {
  return [
    Math.ceil(textWidth(title, TITLE_FONT)) + CLIP_PADDING,
    Math.ceil(textWidth(line, LINE_FONT) + ICON_ALLOWANCE) + CLIP_PADDING,
    Math.ceil(textWidth(run, LINE_FONT)) + CLIP_PADDING,
  ];
}

export type LaidOutTrack = { track: TimelineTrack; clips: TimelineClip[]; height: number };
export type LaidOutGroup = { group: TimelineGroup; tracks: LaidOutTrack[] };

export type Arrangement = {
  jobs: TimelineJob[];
  history: TimelineRun[];
  groups: LaidOutGroup[];
  window: TimeWindow;
  /** Pixels per millisecond. */
  pxPerMs: number;
  contentWidth: number;
  showsGroupTitles: boolean;
};

/** Everything the timeline draws, from the page data at `now`, for a page `width` px wide. */
export function arrange(args: {
  data: ScheduleData;
  projects: ReadonlyArray<{ id: string; name: string }>;
  scopeProjectId: string | null;
  now: number;
  width: number;
  rangeHours: number;
  zoomSlider: number;
  zone: string;
  macZone: string;
}): Arrangement {
  const { data, now, zone } = args;
  const input: TimelineInput = {
    schedules: data.schedules, runs: data.runs, reportSchedules: data.reportSchedules, reportRuns: data.reportRuns,
    builds: data.builds ?? [], reportKinds: REPORT_KIND_INFO, macZone: args.macZone, now,
  };
  const jobList = jobs(input);
  const history = historyRuns(input, now);
  const names = Object.fromEntries(args.projects.map((p) => [p.id, p.name]));
  const grouped = groups(jobList, history, args.scopeProjectId, names, taskInfo(input));
  const span = args.rangeHours * HOUR;
  const win = timelineWindow(now, span, HISTORY_RETENTION_MS, zone);
  const fitWidth = Math.max(120, args.width - METRICS.headerWidth);
  // 1x fits the chosen range ahead of now into one screen; the past extends off to the left.
  const fitScale = fitScaleFor(fitWidth, span, 1, METRICS.nowLeadIn);
  const maximumZoom = METRICS.maximumPxPerHour / HOUR / fitScale;
  const pxPerMs = fitScale * zoomFactor(args.zoomSlider, maximumZoom);
  const laidOut = grouped.map((group) => ({
    group,
    tracks: group.tracks.map((track) => {
      const placed = clips(track, win, { minimumGapMs: METRICS.minimumClipGap / pxPerMs, history: history.filter((r) => r.trackId === track.id), pastCutoff: now });
      return { track, clips: placed, height: laneHeight(Math.max(0, ...placed.map((c) => c.row)) + 1) };
    }),
  }));
  return {
    jobs: jobList, history, groups: laidOut, window: win, pxPerMs, contentWidth: (win.end - win.start) * pxPerMs,
    showsGroupTitles: grouped.length > 1 || (grouped[0] !== undefined && grouped[0].id !== "~app"),
  };
}
