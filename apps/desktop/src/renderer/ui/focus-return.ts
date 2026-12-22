// Pages that open over the workbench (Settings, Schedule, the task map, Remote access) and inline
// editors share these: focus goes back where it came from when they close, as a dialog's does
// (otherwise it drops on <body> and the next Tab starts at the top of the window), and Escape
// leaves a page the same way everywhere.
import { createContext, useContext, useEffect, useLayoutEffect, useRef, useState } from "react";
import { escapeClaimed } from "./Tooltip.js";

/** Focus is on nothing: the element that had it left the DOM, so the next Tab would start at the top of the window. */
export function focusIsLost(): boolean {
  const active = document.activeElement;
  return active === null || active === document.body;
}

/** A key pressed here is typing (a field, an editor), so a single-key or app shortcut leaves it alone. */
export function isTypingTarget(target: EventTarget | null): boolean {
  return target instanceof Element && target.closest("input, textarea, select, [contenteditable], .cm-editor") !== null;
}

/**
 * In the next frame, after the control that had focus has gone (a closed strip, a dismissed line),
 * gives focus to `target()` unless something else took it. Returns the frame, for cancelAnimationFrame.
 */
export function refocusIfLost(target: () => HTMLElement | null | undefined, options: FocusOptions = { preventScroll: true }): number {
  return requestAnimationFrame(() => { if (focusIsLost()) target()?.focus(options); });
}

let pointerLast = false;
if (typeof window !== "undefined") {
  window.addEventListener("pointerdown", () => { pointerLast = true; }, true);
  window.addEventListener("keydown", () => { pointerLast = false; }, true);
}

/** Whether the latest input was the pointer rather than a key: focus moved for the user shows its ring only after a key. */
export function lastInputWasPointer(): boolean {
  return pointerLast;
}

/**
 * An open menu, popover, select list or modal dialog, which takes the keyboard (and Escape) before
 * the page under it. A tooltip is not such a layer.
 */
const OPEN_LAYERS = "[role='menu'], [aria-modal='true'], [data-radix-popper-content-wrapper]:not(:has([data-slot='tooltip']))";

export function layerOpen(): boolean {
  return document.querySelector(OPEN_LAYERS) !== null;
}

/**
 * A dialog or page opened from a menu item opens while the item still has focus, and the menu closes after.
 * The item is gone then, so it keeps the button that opened the menu (through a submenu's
 * own trigger, if any). A context menu has no such button: nothing is kept.
 */
export function menuTrigger(active: HTMLElement): HTMLElement | null {
  let el: HTMLElement | null = active;
  for (let menu = el.closest<HTMLElement>("[data-slot='menu']"); menu !== null; menu = el.closest<HTMLElement>("[data-slot='menu']")) {
    el = menu.id === "" ? null : document.querySelector<HTMLElement>(`[aria-controls="${CSS.escape(menu.id)}"]`);
    if (el === null) return null;
  }
  return el;
}

/** Call once in the page's component. Focus returns only when it was lost with the page, never taken from a control the user moved to. */
export function useFocusReturn(): void {
  // Read during the first render, before the page's own effects move focus into it.
  const [opener] = useState<HTMLElement | null>(() => {
    if (typeof document === "undefined") return null;
    const active = document.activeElement;
    return active instanceof HTMLElement && active !== document.body ? menuTrigger(active) : null;
  });
  useEffect(() => () => {
    if (opener === null) return;
    // Passive cleanups run after the page left the DOM, so focus that was inside it is on <body> now.
    if (focusIsLost() && opener.isConnected) opener.focus({ preventScroll: true });
  }, [opener]);
}

/**
 * An inline editor (a rename field, a summary box) gives focus back to what it replaced when it
 * closes, so list keys (j/k) keep working. `find` returns that element once the editor is gone;
 * focus moves only when it would otherwise be lost, never away from a control the user clicked.
 */
export function useFocusAfterEdit(editing: boolean, find: () => HTMLElement | null | undefined): void {
  const was = useRef(editing);
  const target = useRef(find);
  useLayoutEffect(() => { target.current = find; });
  useEffect(() => {
    const ended = was.current && !editing;
    was.current = editing;
    if (!ended) return;
    if (focusIsLost()) target.current()?.focus({ preventScroll: true });
  }, [editing]);
}

/** True while a layer over the pages (the floating queue rail) takes Escape first; the shell provides it. */
export const LayerAbovePage = createContext(false);

/**
 * Escape leaves a page over the workbench (or goes back one level) while focus is on the page or
 * nowhere. Whatever claimed the key first keeps it: an open menu, a modal sheet, the palette, a
 * closing tooltip (escapeClaimed), and a search field with text in it, which clears itself first.
 * `page` returns the page's element; `onEscape` runs the page's step back.
 */
export function usePageEscape(page: () => Element | null | undefined, onEscape: () => void): void {
  const above = useContext(LayerAbovePage);
  const latest = useRef({ page, onEscape, above });
  useLayoutEffect(() => { latest.current = { page, onEscape, above }; });
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || escapeClaimed(e)) return;
      if (layerOpen()) return;
      // The layer above closes first; the next Escape reaches the page.
      if (latest.current.above) return;
      const target = e.target instanceof Element ? e.target : null;
      if (target !== null && target !== document.body && latest.current.page()?.contains(target) !== true) return;
      // A search field with text clears it first (the browser does this for type="search"). Other
      // fields (a slider, a filled number) always have a value, so they do not keep the page open.
      if (target instanceof HTMLInputElement && target.type === "search" && target.value !== "") return;
      e.preventDefault();
      latest.current.onEscape();
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);
}
