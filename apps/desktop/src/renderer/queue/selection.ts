// The task the queue rail is showing as selected, for the shell's Inspector.
// The rail and the Inspector are sibling regions, so the rail publishes here
// and the Inspector subscribes; App composition needs no extra wiring. Each
// window has its own JavaScript realm, so this is per window. Selection moves
// only on user clicks in the rail or a user-opened agent, never on events.
import { useSyncExternalStore } from "react";
import type { ListModel } from "../load.js";

export type QueueSelection = { model: ListModel | null; taskId: string | null };

let current: QueueSelection = { model: null, taskId: null };
const listeners = new Set<() => void>();

export function publishSelection(next: QueueSelection): void {
  if (next.model === current.model && next.taskId === current.taskId) return;
  current = next;
  for (const listener of listeners) listener();
}

let sheetClosedAt = 0;

/**
 * A New task or project sheet closed. A sheet opened by a shortcut leaves focus nowhere; for a few
 * seconds the rail gives it to the selected card, which after a launch is the new task once listed.
 */
export function noteSheetClosed(): void { sheetClosedAt = Date.now(); }

export function sheetJustClosed(): boolean { return Date.now() - sheetClosedAt < 3000; }

export function currentSelection(): QueueSelection {
  return current;
}

export function useQueueSelection(): QueueSelection {
  return useSyncExternalStore(
    (notify) => { listeners.add(notify); return () => listeners.delete(notify); },
    () => current,
    () => current,
  );
}
