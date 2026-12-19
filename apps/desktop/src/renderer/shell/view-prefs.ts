// KAI-124 (the maintainer, 2026-12-03): the View menu's settings. The first is how
// many agent panes the Supervise multiplexer shows per page; later view
// options join this record. Kept per device in localStorage, like the other
// window preferences: a lost or malformed value reads as the defaults.
// KAI-129: Focus Queue's capacity panel joins it, off unless the user turns it on in Settings.
// KAI-231: task notices on cards. Features marked experimental (the
// Process view, Queue chat) stay hidden until Settings › General turns them on.
import { useSyncExternalStore } from "react";
import { tilesPerPage } from "../supervise/model.js";
import { browserStorage, readStored, writeStored } from "../storage.js";

/** KAI-231: where QChat opens: over the queue in the left rail, or in the side panel on the right. */
export type QChatSide = "left" | "right";

export type ViewPrefs = {
  panesPerPage: number; capacityPanel: boolean; qchatSide: QChatSide;
  /** Shows features still being built: the Process view and Queue chat. Off for a new install. */
  experimental: boolean;
  /** Whether task cards show agents' notices (kairos notify). */
  taskNotices: boolean;
  /** Shows every provider's usage meter. Off: a meter shows only near its limit (nearLimit). */
  allUsage: boolean;
};

export const VIEW_PREFS_KEY = "kairos.view.prefs";

export const DEFAULT_VIEW_PREFS: ViewPrefs = { panesPerPage: tilesPerPage(undefined), capacityPanel: false, qchatSide: "left", experimental: false, taskNotices: true, allUsage: false };

export function parseViewPrefs(raw: string | null): ViewPrefs {
  if (raw === null || raw === "") return DEFAULT_VIEW_PREFS;
  try {
    const value = JSON.parse(raw) as unknown;
    if (typeof value !== "object" || value === null) return DEFAULT_VIEW_PREFS;
    const record = value as Record<string, unknown>;
    return {
      panesPerPage: tilesPerPage(record["panesPerPage"]), capacityPanel: record["capacityPanel"] === true, qchatSide: record["qchatSide"] === "right" ? "right" : "left",
      experimental: record["experimental"] === true,
      taskNotices: record["taskNotices"] !== false,
      allUsage: record["allUsage"] === true,
    };
  } catch {
    return DEFAULT_VIEW_PREFS;
  }
}

type PrefsStorage = Pick<Storage, "getItem" | "setItem">;

/** Written once a project is chosen (load.ts), by every version that had these features. */
const USED_KEY = "kairos.queue.project";

function storesExperimental(raw: string | null): boolean {
  try { return raw !== null && typeof (JSON.parse(raw) as Record<string, unknown> | null)?.["experimental"] === "boolean"; } catch { return false; }
}

/** A small observable store for useSyncExternalStore. */
export class ViewPrefsStore {
  #current: ViewPrefs;
  readonly #listeners = new Set<() => void>();
  readonly #storage: PrefsStorage | null;
  constructor(storage: PrefsStorage | null) {
    this.#storage = storage;
    const raw = readStored(VIEW_PREFS_KEY, storage);
    this.#current = parseViewPrefs(raw);
    if (storage !== null && !storesExperimental(raw)) {
      // Decided once: an install that has used a project keeps the Process view and Queue chat it
      // already had; a new install starts without them.
      this.#current = { ...this.#current, experimental: readStored(USED_KEY, storage) !== null };
      writeStored(VIEW_PREFS_KEY, JSON.stringify(this.#current), storage);
    }
  }
  get current(): ViewPrefs { return this.#current; }
  subscribe(listener: () => void): () => void {
    this.#listeners.add(listener);
    return () => { this.#listeners.delete(listener); };
  }
  update(patch: Partial<ViewPrefs>): void {
    const next = parseViewPrefs(JSON.stringify({ ...this.#current, ...patch }));
    if ((Object.keys(next) as (keyof ViewPrefs)[]).every((key) => next[key] === this.#current[key])) return;
    this.#current = next;
    writeStored(VIEW_PREFS_KEY, JSON.stringify(next), this.#storage);
    for (const listener of this.#listeners) listener();
  }
}

/** The window's one store. */
export const viewPrefs = new ViewPrefsStore(browserStorage());

const subscribeViewPrefs = (listener: () => void): (() => void) => viewPrefs.subscribe(listener);
const currentViewPrefs = (): ViewPrefs => viewPrefs.current;

/** The window's view preferences, re-rendering on change. */
export function useViewPrefs(): ViewPrefs {
  return useSyncExternalStore(subscribeViewPrefs, currentViewPrefs, currentViewPrefs);
}
