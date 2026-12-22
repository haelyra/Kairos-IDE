// KAI-128 lane 4: what the Schedule's entry points share: the way to its report settings, and the
// hook they read the shared schedule model through.
import { useSyncExternalStore } from "react";
import { saveSettingsTab } from "../settings/model.js";
import type { ScheduleModel, ScheduleSnapshot } from "./model.js";

/**
 * The Schedule page's "Open Reports settings" (a report clip's detail): Settings reopens on the last tab
 * chosen, so pick General, where the Reports cards live, before opening it.
 */
export function openReportsSettings(storage: { setItem(key: string, value: string): void } | null, openSettings: () => void): void {
  saveSettingsTab(storage, "general");
  openSettings();
}

/** The shared schedule model's snapshot (useSyncExternalStore with all three arguments). */
export function useScheduleSnapshot(model: ScheduleModel): ScheduleSnapshot {
  return useSyncExternalStore(model.subscribe, model.getSnapshot, model.getSnapshot);
}
