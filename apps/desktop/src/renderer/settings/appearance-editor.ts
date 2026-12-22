// KAI-306: whose appearance the Appearance cards edit. By default this window's own stores, applied at
// once. Inside an <AppearanceEditing.Provider> they show and change another device's values instead:
// another Mac's settings.json, or a paired phone's record. The cards themselves stay the same.
// The snapshot holds only what this app reads (theme/appearance-sync.ts). A change is saved as the keys
// that changed (snapshotToSettingsPatch), so a device's other appearance.* keys are never written.
import { createContext, useCallback, useContext, useEffect, useState, useSyncExternalStore } from "react";
import { useViewPrefs, viewPrefs } from "../shell/view-prefs.js";
import { appearancePrefs, type AppearancePrefs } from "../theme/appearance-prefs.js";
import type { AppearanceSnapshot } from "../theme/appearance-sync.js";
import { backgroundPrefs, mergeBackground, type BackgroundChoice, type BackgroundPatch } from "../theme/background-theme.js";
import type { Mode } from "../theme/document-css.js";
import { highlightPrefs, mergeHighlight, type HighlightChoice, type HighlightPatch } from "../theme/highlight-color.js";

export interface AppearanceEditor {
  /** The device's name, for the cards that name it. */
  device: string;
  value: AppearanceSnapshot;
  change(next: AppearanceSnapshot): void;
}

/** Null: this window's own appearance. */
export const AppearanceEditing = createContext<AppearanceEditor | null>(null);
export const useAppearanceEditor = (): AppearanceEditor | null => useContext(AppearanceEditing);

/** Light, Dark, or System. */
export function useAppearanceChoice(): [AppearancePrefs, (patch: Partial<AppearancePrefs>) => void] {
  const editor = useAppearanceEditor();
  const local = useStore<AppearancePrefs>(appearancePrefs);
  if (editor === null) return [local, (patch) => appearancePrefs.update(patch)];
  return [{ theme: editor.value.theme }, (patch) => editor.change({ ...editor.value, ...patch })];
}

/** The appearance on screen: the forced one, or the OS's under System. Previews draw in it. */
export function useShownMode(): Mode {
  const [{ theme }] = useAppearanceChoice();
  const [osDark, setOsDark] = useState(() => {
    try { return globalThis.matchMedia?.("(prefers-color-scheme: dark)").matches ?? true; } catch { return true; }
  });
  useEffect(() => {
    let media: MediaQueryList | undefined;
    try { media = globalThis.matchMedia?.("(prefers-color-scheme: dark)"); } catch { media = undefined; }
    if (media === undefined) return undefined;
    const listener = (e: MediaQueryListEvent) => setOsDark(e.matches);
    media.addEventListener("change", listener);
    return () => media?.removeEventListener("change", listener);
  }, []);
  return theme === "system" ? (osDark ? "dark" : "light") : theme;
}

type Store<T> = { readonly current: T; subscribe(listener: () => void): () => void };
/** A preference store's current value, re-rendering when it changes. */
export function useStore<T>(store: Store<T>): T {
  const subscribe = useCallback((listener: () => void) => store.subscribe(listener), [store]);
  const read = () => store.current;
  return useSyncExternalStore(subscribe, read, read);
}

/** KAI-131: the background. */
export function useBackgroundChoice(): [BackgroundChoice, (patch: BackgroundPatch) => void] {
  const editor = useAppearanceEditor();
  const local = useStore<BackgroundChoice>(backgroundPrefs);
  if (editor === null) return [local, (patch) => backgroundPrefs.update(patch)];
  return [editor.value.background, (patch) => editor.change({ ...editor.value, background: mergeBackground(editor.value.background, patch) })];
}

/** KAI-131: the highlight color. */
export function useHighlightChoice(): [HighlightChoice, (patch: HighlightPatch) => void] {
  const editor = useAppearanceEditor();
  const local = useStore<HighlightChoice>(highlightPrefs);
  if (editor === null) return [local, (patch) => highlightPrefs.update(patch)];
  return [editor.value.highlight, (patch) => editor.change({ ...editor.value, highlight: mergeHighlight(editor.value.highlight, patch) })];
}

export type QueueChoice = Pick<AppearanceSnapshot, "taskNotices" | "capacityPanel">;

/** The Queue card: task notices and the capacity panel. */
export function useQueueChoice(): [QueueChoice, (patch: Partial<QueueChoice>) => void] {
  const editor = useAppearanceEditor();
  const local = useViewPrefs();
  if (editor === null) return [local, (patch) => viewPrefs.update(patch)];
  return [editor.value, (patch) => editor.change({ ...editor.value, ...patch })];
}
