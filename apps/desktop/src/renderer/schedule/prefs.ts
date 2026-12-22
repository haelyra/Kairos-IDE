// KAI-128 lane 3: the Schedule page's per-device choices (Focus Queue's @AppStorage keys
// scheduleTimelineRangeHours, scheduleTimelineAllProjects, scheduleTimelineTimeZone). Kept in
// localStorage like shell/view-prefs.ts: a lost or malformed value reads as the defaults, and
// a storage error never throws (the choice then lasts for this run only).
import { DEFAULT_RANGE_HOURS, isScheduleRange, isTimeZone, type ScheduleRangeHours } from "@kairos/domain/schedule";
import { browserStorage, readStored, writeStored } from "../storage.js";

/** `zone` "" means this Mac's zone. */
export type SchedulePrefs = { rangeHours: ScheduleRangeHours; allProjects: boolean; zone: string };

export const SCHEDULE_PREFS_KEY = "kairos.schedule.prefs";
export const DEFAULT_SCHEDULE_PREFS: SchedulePrefs = { rangeHours: DEFAULT_RANGE_HOURS, allProjects: false, zone: "" };

export function parseSchedulePrefs(raw: string | null): SchedulePrefs {
  if (raw === null || raw === "") return DEFAULT_SCHEDULE_PREFS;
  try {
    const value = JSON.parse(raw) as unknown;
    if (typeof value !== "object" || value === null) return DEFAULT_SCHEDULE_PREFS;
    const v = value as Record<string, unknown>;
    const zone = typeof v["zone"] === "string" && (v["zone"] === "" || isTimeZone(v["zone"])) ? v["zone"] : "";
    return {
      rangeHours: isScheduleRange(v["rangeHours"]) ? v["rangeHours"] : DEFAULT_RANGE_HOURS,
      allProjects: v["allProjects"] === true,
      zone,
    };
  } catch {
    return DEFAULT_SCHEDULE_PREFS;
  }
}

export function readSchedulePrefs(storage: Pick<Storage, "getItem"> | null = browserStorage()): SchedulePrefs {
  return parseSchedulePrefs(readStored(SCHEDULE_PREFS_KEY, storage));
}

export function saveSchedulePrefs(prefs: SchedulePrefs, storage: Pick<Storage, "setItem"> | null = browserStorage()): void {
  writeStored(SCHEDULE_PREFS_KEY, JSON.stringify(prefs), storage);
}
