// Per-device preferences in the webview's localStorage. Storage can be missing (node tests),
// blocked, or full, so every access is guarded: a failed read returns null, a failed write is
// dropped, and the preference falls back to its default.

/** The part of Storage the preference stores use; tests pass a Map-backed stand-in. */
export type KeyValueStore = Pick<Storage, "getItem" | "setItem" | "removeItem">;

/** The webview's localStorage, or null where there is none. */
export function browserStorage(): Storage | null {
  try { return globalThis.localStorage ?? null; } catch { return null; }
}

/** The stored string, or null when it is absent or storage is unavailable. */
export function readStored(key: string, storage: Pick<Storage, "getItem"> | null = browserStorage()): string | null {
  try { return storage?.getItem(key) ?? null; } catch { return null; }
}

/** Stores the string, or removes the key for null. A failure keeps the value for this run only. */
export function writeStored(key: string, value: string | null, storage: Partial<KeyValueStore> | null = browserStorage()): void {
  try {
    if (value === null) storage?.removeItem?.(key);
    else storage?.setItem?.(key, value);
  } catch { /* Kept for this run only. */ }
}

/** The stored JSON value, or null when it is absent, malformed, or storage is unavailable. */
export function readStoredJson(key: string, storage: Pick<Storage, "getItem"> | null = browserStorage()): unknown {
  const text = readStored(key, storage);
  if (text === null) return null;
  try { return JSON.parse(text) as unknown; } catch { return null; }
}
