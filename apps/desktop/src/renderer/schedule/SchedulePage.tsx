// Mobile counterpart: mobile/ScheduleScreen.tsx (parity.ts row "Schedule").
// KAI-128 lane 3: Focus Queue's Schedule panel (Sources/ECCFocusQueue/ScheduleTimelineView.swift)
// as a page over the workbench, like the task map (taskmap/TaskMapPage.tsx). An arrangement view
// of every scheduled job: each lane is the task a job acts on (app jobs share one lane). Drag a
// clip to retime it, click it for details. Zooming keeps the selected clip centered, or now at
// the leading edge; the past two days are reachable by scrolling back.
//
// Lane 4 mounts it from App.tsx and owns the data (contract.ts): this file never fetches.
import { GlobeIcon, RotateCwIcon, ZoomInIcon, ZoomOutIcon } from "lucide-react";
import { isAppProject } from "@kairos/domain/project-rules";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as ReactKeyboardEvent, type PointerEvent as ReactPointerEvent } from "react";
import { joinDisplayParts } from "@kairos/domain/format-status";
import {
  KIND_COLORS, KIND_INFO, JOB_KINDS, movedFireDate, movedStatus, OUTCOME_COLORS, OUTCOME_INFO, processTimeZone, RUN_OUTCOMES, rangeLabel,
  SCHEDULE_RANGES, snapMinutes, zoneLabel, zoneShortName, type ScheduleRangeHours, type TimelineClip, type TimelineMove,
} from "@kairos/domain/schedule";
import { useNow } from "../hooks.js";
import { Button, IconButton, MenuButton, PageHeader, Popover, PopoverAnchor, PopoverContent, SegmentedControl, focusIsLost, type MenuItem, useFocusReturn, usePageEscape } from "../ui/index.js";
import type { SchedulePageProps } from "./contract.js";
import { ClipDetail, OUTCOME_ICONS } from "./ClipDetail.js";
import { clipText, Lane, type ClipHandlers, type ClipState } from "./Lane.js";
import { arrange, METRICS } from "./layout.js";
import { readSchedulePrefs, saveSchedulePrefs, type SchedulePrefs } from "./prefs.js";
import { Grid, Ruler } from "./Ruler.js";
import { plural } from "../format.js";
import { remoteHost } from "@kairos/domain/host";

const HOUR = 3_600_000;
const MINUTE = 60_000;
const DRAG_THRESHOLD = 4;

/** Focus Queue's zone choices after "This Mac". */
export const ZONE_CHOICES = [
  "UTC", "America/Los_Angeles", "America/Denver", "America/Chicago", "America/New_York",
  "Europe/London", "Europe/Berlin", "Asia/Kolkata", "Asia/Tokyo", "Australia/Sydney",
] as const;

export const EMPTY_COMMAND = "kairos schedule add";
/** The empty page's sentence; the page sets EMPTY_COMMAND in code type. */
export const EMPTY_TEXT = `Schedule an agent from New task › Options, run ${EMPTY_COMMAND}, or turn on a scheduled report in Settings › General.`;
export const UNSUPPORTED_TEXT = "Agent schedules need the updated Kairos service. Scheduled report runs still show.";

/** Lane 4 may add this prop to contract.ts; the report popover offers it only when present. */
type Props = SchedulePageProps & { openReportSettings?: () => void };

type Drag = { clipId: string; pointerId: number; x0: number; moved: boolean };

export function SchedulePage(props: Props) {
  useFocusReturn();
  const now = useNow(30_000);
  return <ScheduleView {...props} now={now} />;
}

/** The page at a given `now` (SchedulePage refreshes it every 30 seconds). */
export function ScheduleView(props: Props & { now: number }) {
  const { data, actions, now } = props;
  const [prefs, setPrefsState] = useState<SchedulePrefs>(() => readSchedulePrefs());
  const setPrefs = (patch: Partial<SchedulePrefs>) => setPrefsState((p) => { const next = { ...p, ...patch }; saveSchedulePrefs(next); return next; });
  const macZone = useMemo(() => processTimeZone(), []);
  const zone = prefs.zone === "" ? macZone : prefs.zone;
  const [zoom, setZoom] = useState(0);
  const [width, setWidth] = useState(0);
  const [view, setView] = useState({ left: 0, width: 0 });
  const [selectedId, setSelectedId] = useState<string | null>(null);
  // The clip whose details are open, and its element, which the popover is placed by.
  const [detail, setDetail] = useState<{ clipId: string; anchor: { current: HTMLElement } } | null>(null);
  const [hoveredId, setHoveredId] = useState<string | null>(null);
  const [focusAt, setFocusAt] = useState<number | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const [offsets, setOffsets] = useState<ReadonlyMap<string, number>>(new Map());
  const [nudge, setNudge] = useState<{ clipId: string; steps: number } | null>(null);
  const [busy, setBusy] = useState(false);
  const [scrollRequest, setScrollRequest] = useState({ serial: 1, animated: false });
  const bump = (animated: boolean) => setScrollRequest((r) => ({ serial: r.serial + 1, animated }));
  const drag = useRef<Drag | null>(null);
  const suppressClick = useRef(false);

  const project = props.projects.find((p) => p.id === props.selectedProjectId) ?? null;
  // KAI-187: All, the app-scope project, always shows every project's jobs.
  const appScope = isAppProject(props.selectedProjectId);
  const scopeProjectId = prefs.allProjects || appScope ? null : props.selectedProjectId;
  const layout = useMemo(() => arrange({ data, projects: props.projects, scopeProjectId, now, width, rangeHours: prefs.rangeHours, zoomSlider: zoom, zone, macZone }),
    [data, props.projects, scopeProjectId, now, width, prefs.rangeHours, zoom, zone, macZone]);
  const { window: win, pxPerMs, contentWidth } = layout;
  const allClips = useMemo(() => layout.groups.flatMap((g) => g.tracks.flatMap((t) => t.clips)), [layout]);
  const clipById = useMemo(() => new Map(allClips.map((c) => [c.id, c])), [allClips]);
  // A clip that is gone (cancelled, fired, reloaded away) drops its popover and selection.
  const activeDetail = detail !== null && clipById.has(detail.clipId) ? detail : null;
  const activeSelectedId = selectedId !== null && clipById.has(selectedId) ? selectedId : null;
  const step = snapMinutes(pxPerMs * HOUR);
  // The scroll view mounts only for the loaded, non-error, non-empty body.
  const hasBody = data.error === null && data.loaded && layout.groups.length > 0;

  // ---------------------------------------------------------------- scrolling
  const scrollRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = scrollRef.current;
    if (el === null || typeof ResizeObserver === "undefined") return;
    const measure = () => { setWidth(el.clientWidth); setView({ left: el.scrollLeft, width: el.clientWidth }); };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasBody]);
  const frame = useRef(0);
  const onScroll = () => {
    if (frame.current !== 0) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = 0;
      const el = scrollRef.current;
      if (el !== null) setView({ left: el.scrollLeft, width: el.clientWidth });
    });
  };
  useEffect(() => () => cancelAnimationFrame(frame.current), []);
  // A selected clip is centered; otherwise now sits at the leading edge after the lead-in.
  const applied = useRef(0);
  useLayoutEffect(() => {
    const el = scrollRef.current;
    if (el === null || width === 0 || applied.current === scrollRequest.serial) return;
    applied.current = scrollRequest.serial;
    const visible = width - METRICS.headerWidth;
    const x = focusAt !== null ? (focusAt - win.start) * pxPerMs - visible / 2 : (now - win.start) * pxPerMs - METRICS.nowLeadIn;
    const left = Math.min(Math.max(0, x), Math.max(0, contentWidth - visible));
    if (scrollRequest.animated && typeof el.scrollTo === "function") el.scrollTo({ left, behavior: "smooth" });
    else el.scrollLeft = left;
    setView({ left, width: el.clientWidth });
  }, [scrollRequest, width, focusAt, win.start, pxPerMs, now, contentWidth]);

  // Only ruler marks and grid lines near the visible part draw.
  const visibleRange = useMemo(() => {
    const span = Math.max(view.width, 800);
    const from = view.left - span, to = view.left + 2 * span;
    return { start: win.start + Math.max(0, from) / pxPerMs, end: Math.min(win.end, win.start + to / pxPerMs) };
  }, [view, win, pxPerMs]);

  // ---------------------------------------------------------------- selection and popover
  const closeDetail = useCallback(() => setDetail(null), []);
  const select = (clip: TimelineClip, element: HTMLElement) => {
    setHoveredId(null);
    setSelectedId(clip.id);
    setFocusAt(clip.start);
    bump(true);
    setDetail({ clipId: clip.id, anchor: { current: element } });
  };
  const clearSelection = () => { setSelectedId(null); setFocusAt(null); setDetail(null); };

  // ---------------------------------------------------------------- moving
  const commit = async (clip: TimelineClip, offsetPx: number) => {
    const job = clip.job;
    const target = clip.start + offsetPx / pxPerMs;
    const move: TimelineMove = movedFireDate(job, clip.start, target, step, Date.now(), zone);
    setOffsets((m) => new Map(m).set(clip.id, offsetPx));
    let result: { ok: true } | { ok: false; error: string };
    try {
      if (move.type === "cron") {
        result = job.source.type === "report" ? await actions.retimeReport(job.source.id, move.at_minute, move.weekday) : { ok: false, error: "This job cannot move." };
      } else {
        result = job.source.type === "launch" || job.source.type === "resume" ? await actions.retime(job.source.id, move.fireAt) : { ok: false, error: "This job cannot move." };
      }
    } catch (error) {
      result = { ok: false, error: error instanceof Error ? error.message : String(error) };
    }
    setOffsets((m) => { const next = new Map(m); next.delete(clip.id); return next; });
    if (!result.ok) { setStatus(`${job.title} could not move. ${result.error}`.trim()); return; }
    if (selectedId === clip.id) setFocusAt(move.type === "cron" ? move.at : move.fireAt);
    setStatus(movedStatus(job, move, zone));
    actions.reload();
  };

  const handlers: ClipHandlers = {
    onClick: (clip, element) => {
      if (suppressClick.current) { suppressClick.current = false; return; }
      select(clip, element);
    },
    onPointerDown: (clip, e: ReactPointerEvent<HTMLButtonElement>) => {
      if (e.button !== 0 || !clip.job.movable || clip.outcome !== null) return;
      drag.current = { clipId: clip.id, pointerId: e.pointerId, x0: e.clientX, moved: false };
      // A synthetic pointer (the demo harness) has nothing to capture.
      try { e.currentTarget.setPointerCapture?.(e.pointerId); } catch { /* capture is best-effort */ }
    },
    onPointerMove: (clip, e) => {
      const d = drag.current;
      if (d === null || d.clipId !== clip.id || d.pointerId !== e.pointerId) return;
      const dx = e.clientX - d.x0;
      if (!d.moved && Math.abs(dx) <= DRAG_THRESHOLD) return;
      if (!d.moved) { d.moved = true; setDetail(null); setNudge(null); }
      setOffsets((m) => new Map(m).set(clip.id, dx));
    },
    onPointerUp: (clip, e) => {
      const d = drag.current;
      if (d === null || d.clipId !== clip.id || d.pointerId !== e.pointerId) return;
      drag.current = null;
      try { e.currentTarget.releasePointerCapture?.(e.pointerId); } catch { /* release is best-effort */ }
      if (!d.moved) return;
      suppressClick.current = true;
      if (e.type === "pointercancel") { setOffsets((m) => { const next = new Map(m); next.delete(clip.id); return next; }); return; }
      void commit(clip, e.clientX - d.x0);
    },
    onKeyDown: (clip, e: ReactKeyboardEvent<HTMLButtonElement>) => {
      const movable = clip.job.movable && clip.outcome === null;
      if ((e.key === "ArrowLeft" || e.key === "ArrowRight") && movable) {
        e.preventDefault();
        const steps = (nudge?.clipId === clip.id ? nudge.steps : 0) + (e.key === "ArrowRight" ? 1 : -1);
        setDetail(null);
        setNudge({ clipId: clip.id, steps });
        setOffsets((m) => new Map(m).set(clip.id, steps * step * MINUTE * pxPerMs));
        return;
      }
      if (e.key === "Enter" && nudge?.clipId === clip.id) {
        e.preventDefault();
        const steps = nudge.steps;
        setNudge(null);
        if (steps === 0) { setOffsets((m) => { const next = new Map(m); next.delete(clip.id); return next; }); return; }
        void commit(clip, steps * step * MINUTE * pxPerMs);
      }
    },
    onHover: (clipId) => setHoveredId(clipId),
  };
  const cancelNudge = () => {
    if (nudge === null) return false;
    setOffsets((m) => { const next = new Map(m); next.delete(nudge.clipId); return next; });
    setNudge(null);
    return true;
  };

  const cancel = async (scheduleId: string, title: string) => {
    setBusy(true);
    try {
      const result = await actions.cancel(scheduleId);
      if (result.ok) {
        // The clip goes with the reload: focus the page, not the clip that is about to disappear.
        pageRef.current?.focus({ preventScroll: true });
        setDetail(null); setStatus(`${title} was cancelled.`); actions.reload();
      }
      else setStatus(`${title} could not be cancelled. ${result.error}`);
    } catch (error) {
      setStatus(`${title} could not be cancelled. ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      setBusy(false);
    }
  };

  // ---------------------------------------------------------------- Escape
  // Escape closes a pending nudge first, then the page (TaskMapPage's rule), and leaves an open
  // menu, a modal sheet or a clip's details (the popover handles its own Escape first) alone.
  const pageRef = useRef<HTMLDivElement>(null);
  useEffect(() => { pageRef.current?.focus({ preventScroll: true }); }, []);
  usePageEscape(() => pageRef.current, () => { if (!cancelNudge()) props.close(); });

  // ---------------------------------------------------------------- controls
  const changeZoom = (value: number) => { setZoom(value); bump(false); };
  const changeRange = (hours: ScheduleRangeHours) => { setPrefs({ rangeHours: hours }); bump(false); };
  const changeScope = (all: boolean) => { setPrefs({ allProjects: all }); bump(false); };
  const scopeItems = (): MenuItem[] => [
    { kind: "radio", group: "scope", label: project === null ? "This project" : `This project · ${project.name}`, checked: !prefs.allProjects, onSelect: () => changeScope(false) },
    { kind: "radio", group: "scope", label: "All projects", checked: prefs.allProjects, onSelect: () => changeScope(true) },
  ];
  const zoneItems = (): MenuItem[] => [
    { kind: "radio", group: "zone", label: joinDisplayParts([`This ${remoteHost()}`, zoneLabel(macZone, now)]), checked: prefs.zone === "", onSelect: () => setPrefs({ zone: "" }) },
    { kind: "separator" },
    ...ZONE_CHOICES.map((id): MenuItem => ({ kind: "radio", group: "zone", label: joinDisplayParts([id.replaceAll("_", " "), zoneLabel(id, now)]), checked: prefs.zone === id, onSelect: () => setPrefs({ zone: id }) })),
  ];
  const scopeLabel = appScope ? "All projects" : props.selectedProjectId === null || !prefs.allProjects ? (project === null ? "This project" : `This project · ${project.name}`) : "All projects";

  const builds = data.builds ?? [];
  const waitingBuilds = builds.filter((b) => b.state === "waiting").length;
  const runningBuilds = builds.length - waitingBuilds;
  const detailClip = activeDetail === null ? undefined : clipById.get(activeDetail.clipId);
  const clipState: ClipState = { selectedId: activeSelectedId, detailId: activeDetail?.clipId ?? null, hoveredId, offsets };

  let body;
  if (data.error !== null) {
    body = (
      <div className="sch-state" role="alert">
        <p className="sch-state-title">The schedule could not load.</p>
        <p className="sch-state-text">{data.error}</p>
        <Button onClick={actions.reload}>Retry</Button>
      </div>
    );
  } else if (!data.loaded) {
    body = <div className="sch-state"><p className="sch-state-text">Loading…</p></div>;
  } else if (layout.groups.length === 0) {
    body = (
      <div className="sch-state">
        <p className="sch-state-title">Nothing scheduled</p>
        <p className="sch-state-text">{EMPTY_TEXT.split(EMPTY_COMMAND)[0]}<code>{EMPTY_COMMAND}</code>{EMPTY_TEXT.split(EMPTY_COMMAND)[1]}</p>
      </div>
    );
  } else {
    // --sch-head-width: the lane names' column, for CSS; the heads, the grid and the clips' text keep clear of it.
    body = (
      <div className="sch-scroll" ref={scrollRef} onScroll={onScroll} style={{ "--sch-head-width": `${METRICS.headerWidth}px` } as CSSProperties}>
        <div className="sch-canvas" style={{ width: METRICS.headerWidth + contentWidth }}>
          <div className="sch-row sch-ruler-row">
            <div className="sch-head sch-zone-head" style={{ height: METRICS.rulerHeight }}>
              <span className="sch-zone-title">Times in {zoneShortName(now, zone)}</span>
              {/* Only when another zone is chosen: then this computer's is worth knowing. */}
              {prefs.zone === "" ? null : <span className="sch-zone-sub">This {remoteHost()}: {zoneLabel(macZone, now)}</span>}
            </div>
            <Ruler window={win} visible={visibleRange} pxPerMs={pxPerMs} now={now} zone={zone} width={contentWidth} from={view.left} to={view.left + view.width - METRICS.headerWidth} />
          </div>
          <div className="sch-lanes">
            <Grid window={win} visible={visibleRange} pxPerMs={pxPerMs} now={now} zone={zone} width={contentWidth} from={view.left} />
            {layout.groups.map(({ group, tracks }) => (
              <div key={group.id} className="sch-group" role="group" aria-label={group.title}>
                {layout.showsGroupTitles ? (
                  <div className="sch-row sch-group-row" style={{ height: METRICS.groupHeight }}>
                    <div className="sch-head sch-group-title">{group.title}</div>
                    <div className="sch-group-band" style={{ width: contentWidth }} />
                  </div>
                ) : null}
                {tracks.map((item) => (
                  <div key={item.track.id} className="sch-row sch-lane-row" style={{ height: item.height }}>
                    {item.track.taskId !== null ? (
                      <button type="button" className="sch-head sch-lane-head" title={`Open ${item.track.title}`} onClick={() => props.openTask(item.track.taskId!)}>
                        <span className="sch-lane-title">{item.track.title}</span>
                        <span className="sch-lane-sub">{item.track.subtitle}</span>
                      </button>
                    ) : (
                      <div className="sch-head sch-lane-head" title={item.track.subtitle}>
                        <span className="sch-lane-title">{item.track.title}</span>
                        <span className="sch-lane-sub">{item.track.subtitle}</span>
                      </div>
                    )}
                    <Lane item={item} window={win} pxPerMs={pxPerMs} width={contentWidth} zone={zone} state={clipState} handlers={handlers} visibleLeft={view.left}
                      onEmptyClick={clearSelection} />
                  </div>
                ))}
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="schedule-page" ref={pageRef} tabIndex={-1} aria-label="Schedule">
      <PageHeader className="sch-header" title="Schedule" onBack={props.close}
        // The timeline shows the jobs themselves; a count of them here disagreed with the queue's badge,
        // which counts only agent launches and resumes. Builds are the exception: running and waiting
        // is a state, not a count of what is on screen.
        subtitle={builds.length > 0 ? `${plural(runningBuilds, "build")} running, ${waitingBuilds} waiting` : undefined}
        actions={<IconButton label="Reload schedule" icon={<RotateCwIcon />} onClick={actions.reload} />} />
      <div className="sch-controls">
        <div className="sch-controls-group">
          <MenuButton variant="secondary" size="sm" label={scopeLabel} ariaLabel={`Projects: ${scopeLabel}`}
            title="Show jobs for the selected project, or for every project" disabled={props.selectedProjectId === null || appScope} items={scopeItems} />
          <SegmentedControl size="sm" ariaLabel="Range" value={String(prefs.rangeHours)} onValueChange={(v) => changeRange(Number(v) as ScheduleRangeHours)}
            options={SCHEDULE_RANGES.map((h) => ({ value: String(h), label: rangeLabel(h), title: `Show ${rangeLabel(h)} ahead of now` }))} />
        </div>
        <div className="sch-controls-group sch-controls-end">
          <label className="sch-zoom" title="Zoom in on the timeline. Keeps the selected clip centered, or now at the left edge.">
            <ZoomOutIcon size={12} />
            <input type="range" min={0} max={1} step={0.01} value={zoom} aria-label="Zoom" onChange={(e) => changeZoom(Number(e.target.value))} />
            <ZoomInIcon size={12} />
          </label>
          <span className="sch-spacer" />
          <MenuButton variant="secondary" size="sm" align="end" label={<><GlobeIcon /> {zoneLabel(zone, now)}</>} ariaLabel={`Time zone, ${zoneLabel(zone, now)}`}
            title={`Show times in another zone. Jobs still run on this ${remoteHost()}'s clock.`} items={zoneItems} />
        </div>
      </div>
      {data.unsupported ? <div className="sch-note" role="note">{UNSUPPORTED_TEXT}</div> : null}
      {status !== null ? <div className="sch-status" role="status">{status}</div> : null}
      <div className="sch-body">{body}</div>
      {/* The legend explains clips; loading, failed or empty, the page has none to explain. */}
      {hasBody ? <Legend /> : null}
      {activeDetail !== null && detailClip !== undefined ? (
        // Keyed by clip, so choosing another clip opens fresh details with focus in them.
        <Popover key={detailClip.id} open onOpenChange={(open) => { if (!open) closeDetail(); }}>
          <PopoverAnchor virtualRef={activeDetail.anchor} />
          <PopoverContent className="sch-popover" align="start" aria-label={`${detailClip.job.title} details`}
            // A press on a clip selects it and opens its details; it is not an outside press.
            onInteractOutside={(event) => { if (event.target instanceof Element && event.target.closest(".sch-clip") !== null) event.preventDefault(); }}
            // Back to the clip, or to the page once the clip is gone, when closing would lose focus.
            onCloseAutoFocus={(event) => {
              event.preventDefault();
              if (focusIsLost()) detailReturnTarget(pageRef.current, detailClip.id)?.focus({ preventScroll: true });
            }}>
            <ClipDetail clip={detailClip} zone={zone} run={clipText(detailClip, 0, pxPerMs, zone).run} busy={busy}
              onOpenTask={(taskId) => { closeDetail(); props.openTask(taskId); }}
              onCancel={(id) => void cancel(id, detailClip.job.title)}
              {...(props.openReportSettings !== undefined ? { onOpenReports: () => { closeDetail(); props.openReportSettings!(); } } : {})} />
          </PopoverContent>
        </Popover>
      ) : null}
    </div>
  );
}

/** Where focus goes when Escape closes a clip's details: back to the clip, or to the page when the clip is gone. */
export function detailReturnTarget(page: HTMLElement | null, clipId: string): HTMLElement | null {
  if (page === null) return null;
  return page.querySelector<HTMLElement>(`.sch-clip[data-clip-id=${JSON.stringify(clipId)}]`) ?? page;
}

/** One quiet line: each kind's swatch, then the marks a past run can carry. What each means is in its tooltip. */
export function Legend() {
  return (
    <div className="sch-legend">
      {JOB_KINDS.map((kind) => (
        <span key={kind} className="sch-legend-item" title={KIND_INFO[kind].explanation}><span className="sch-swatch" style={{ background: KIND_COLORS[kind] }} />{KIND_INFO[kind].label}</span>
      ))}
      <span className="sch-legend-gap" aria-hidden="true" />
      {/* Completed is the normal case and carries no mark, so the legend shows only the others. */}
      {RUN_OUTCOMES.filter((outcome) => outcome !== "completed").map((outcome) => {
        const Icon = OUTCOME_ICONS[outcome];
        return <span key={outcome} className="sch-legend-item" title={`Past run: ${OUTCOME_INFO[outcome].explanation.toLowerCase()}`}><span style={{ color: OUTCOME_COLORS[outcome] }}><Icon size={12} /></span>{OUTCOME_INFO[outcome].label}</span>;
      })}
    </div>
  );
}
