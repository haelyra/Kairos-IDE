// KAI-124 (the maintainer, 2026-12-03): the toolbar's View menu, a popover of view
// settings. In Supervise it starts with the multiplexer's panes-per-page limit and the page's
// layout, each a submenu that names its current value; the other modes have neither.
import { LayoutGridIcon } from "lucide-react";
import { useCallback, useSyncExternalStore } from "react";
import { MenuButton, type MenuItem } from "../ui/index.js";
import { TILES_PER_PAGE, TILES_PER_PAGE_CHOICES } from "../supervise/model.js";
import { viewPrefs, type ViewPrefs, type ViewPrefsStore } from "./view-prefs.js";

export function useViewPrefs(store: ViewPrefsStore = viewPrefs): ViewPrefs {
  return useSyncExternalStore(useCallback((notify: () => void) => store.subscribe(notify), [store]), () => store.current, () => store.current);
}

export function viewMenuItems(prefs: ViewPrefs, update: (patch: Partial<ViewPrefs>) => void): MenuItem[] {
  return [{
    kind: "submenu", label: "Panes per page", hint: String(prefs.panesPerPage),
    items: [
      ...TILES_PER_PAGE_CHOICES.map((n): MenuItem => ({
        kind: "radio", group: "panes",
        label: `${n} ${n === 1 ? "pane" : "panes"}`,
        checked: prefs.panesPerPage === n,
        ...(n === TILES_PER_PAGE ? { hint: "default" } : {}),
        onSelect: () => update({ panesPerPage: n }),
      })),
      { kind: "note", label: "More agents than this become page tabs." },
    ],
  }];
}

/**
 * `panes` starts the menu with the panes-per-page limit (Supervise only); `extraItems` follows it,
 * built when the menu opens (KAI-125: the Supervise page's layout); `appItems` ends the menu with
 * the window's own actions (Task details, Reset layout, the walkthrough).
 */
export function ViewMenu(props: { store?: ViewPrefsStore; panes?: boolean; extraItems?: () => MenuItem[]; appItems?: () => MenuItem[] }) {
  const store = props.store ?? viewPrefs;
  // Items are built when the menu opens, so they read the store's current value.
  return (
    <MenuButton variant="ghost" iconOnly className="view-menu" label={<LayoutGridIcon />} ariaLabel="View options" title="View options" align="end"
      items={() => {
        const app = props.appItems?.() ?? [];
        const view = [...(props.panes === true ? viewMenuItems(store.current, (patch) => store.update(patch)) : []), ...(props.extraItems?.() ?? [])];
        return [...view, ...(view.length > 0 && app.length > 0 ? [{ kind: "separator" as const }] : []), ...app];
      }} />
  );
}
