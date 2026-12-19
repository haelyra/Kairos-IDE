// KAI-306: whose appearance the Appearance cards edit. By default this window's own stores, applied at
// once. Inside an <AppearanceEditing.Provider> they show and change another device's values instead:
// another Mac's settings.json, or a paired phone's record. The cards themselves stay the same.
// The snapshot holds only what this app reads (theme/appearance-sync.ts). A change is saved as the keys
// that changed (snapshotToSettingsPatch), so a device's other appearance.* keys are never written.
import { createContext, useContext, useSyncExternalStore } from "react";
import { useViewPrefs, viewPrefs } from "../shell/view-prefs.js";
import { appearancePrefs, type AppearancePrefs } from "../theme/appearance-prefs.js";
import type { AppearanceSnapshot } from "../theme/appearance-sync.js";

export interface AppearanceEditor {
  /** The device's name, for the cards that name it. */
  device: string;
  value: AppearanceSnapshot;
  change(next: AppearanceSnapshot): void;
}

/** Null: this window's own appearance. */
export const AppearanceEditing = createContext<AppearanceEditor | null>(null);
export const useAppearanceEditor = (): AppearanceEditor | null => useContext(AppearanceEditing);

const subscribeTheme = (listener: () => void) => appearancePrefs.subscribe(listener);
const readTheme = () => appearancePrefs.current;

/** Light, Dark, or System. */
export function useAppearanceChoice(): [AppearancePrefs, (patch: Partial<AppearancePrefs>) => void] {
  const editor = useAppearanceEditor();
  const local = useSyncExternalStore(subscribeTheme, readTheme, readTheme);
  if (editor === null) return [local, (patch) => appearancePrefs.update(patch)];
  return [{ theme: editor.value.theme }, (patch) => editor.change({ ...editor.value, ...patch })];
}

export type QueueChoice = Pick<AppearanceSnapshot, "taskNotices" | "capacityPanel">;

/** The Queue card: task notices and the capacity panel. */
export function useQueueChoice(): [QueueChoice, (patch: Partial<QueueChoice>) => void] {
  const editor = useAppearanceEditor();
  const local = useViewPrefs();
  if (editor === null) return [local, (patch) => viewPrefs.update(patch)];
  return [editor.value, (patch) => editor.change({ ...editor.value, ...patch })];
}
