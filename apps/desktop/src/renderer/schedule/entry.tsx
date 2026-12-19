// KAI-128 lane 4: the Schedule entry points' shared parts: Focus Queue's help and subtitle text,
// the Process board's Schedule row card, and the hook every entry point reads the shared schedule
// model through.
import { ArrowRightToLineIcon, CalendarClockIcon, PanelRightIcon } from "lucide-react";
import { useContext, useSyncExternalStore } from "react";
import { BridgeContext, type KairosBridge } from "../bridge.js";
import { saveSettingsTab } from "../settings/model.js";
import { scheduleModelFor, type ScheduleModel, type ScheduleSnapshot } from "./model.js";
import { remoteHost } from "@kairos/domain/host";

/** "A timeline of …": Focus Queue's Schedule help, minus auto-decisions, with scheduled reports. */
/**
 * The Schedule page's "Open Reports settings" (a report clip's detail): Settings reopens on the last tab
 * chosen, so pick General, where the Reports cards live, before opening it.
 */
export function openReportsSettings(storage: { setItem(key: string, value: string): void } | null, openSettings: () => void): void {
  saveSettingsTab(storage, "general");
  openSettings();
}

export const SCHEDULE_HELP = `A timeline of scheduled launches, existing-agent resumes, scheduled reports, and heavy builds on this ${remoteHost()}. Drag to retime.`;

/** The Process board's Schedule card subtitle (ProjectTabView.swift scheduleRow). */
export const scheduleCardSubtitle = (count: number): string =>
  count === 0 ? "Timers, repeats, and daily jobs" : `${count} scheduled agent action${count === 1 ? "" : "s"}`;

/** The shared schedule model's snapshot (useSyncExternalStore with all three arguments). */
export function useScheduleSnapshot(model: ScheduleModel): ScheduleSnapshot {
  return useSyncExternalStore(model.subscribe, model.getSnapshot, model.getSnapshot);
}

/**
 * Focus Queue's Project-tab Schedule row (ProjectTabView.swift scheduleRow): icon (accented while
 * open), "Schedule", the count subtitle, and a trailing icon that shows whether the page is open.
 */
export function ScheduleRowCard(props: { count: number; open: boolean; onToggle: () => void }) {
  return (
    <button type="button" className={`fq-card dev-row-card dev-schedule-card${props.open ? " on" : ""}`} onClick={props.onToggle} title={SCHEDULE_HELP}
      aria-label={props.open ? "Close schedule" : `Open schedule, ${props.count} scheduled`} aria-pressed={props.open}>
      <span className="dev-schedule-icon"><CalendarClockIcon size={16} /></span>
      <span className="dev-row-card-text">
        <strong>Schedule</strong>
        <span className="dev-caption">{scheduleCardSubtitle(props.count)}</span>
      </span>
      <span className="spacer" />
      <span className="dev-schedule-trail">{props.open ? <PanelRightIcon size={12} /> : <ArrowRightToLineIcon size={12} />}</span>
    </button>
  );
}

/** The Process board's card, on the app's bridge. Renders nothing outside a BridgeContext (tests). */
export function ProcessScheduleCard() {
  const bridge = useContext(BridgeContext);
  if (bridge === null) return null;
  return <ConnectedScheduleCard bridge={bridge} />;
}

function ConnectedScheduleCard(props: { bridge: KairosBridge }) {
  const model = scheduleModelFor(props.bridge);
  const snap = useScheduleSnapshot(model);
  return <ScheduleRowCard count={snap.scheduledCount} open={snap.pageOpen} onToggle={() => model.togglePage()} />;
}
