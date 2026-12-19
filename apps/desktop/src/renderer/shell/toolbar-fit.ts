// KAI-240: keeps the window toolbar on one line. Text widths depend on the system's font and on
// what the bar shows (a task title, the updates pill), so the bar measures itself instead of using
// fixed window widths: while something does not fit, the next step below shortens or hides one
// part, as shell.css says. Nothing the user acts on is hidden: Reset layout, Process and the
// walkthrough are in the View menu at every width.
import { useLayoutEffect, type RefObject } from "react";
import { MENU_TRIGGER_HIDDEN } from "../ui/Menu.js";

/**
 * In order: the working count (what needs the user stays), the pills' short labels (a pill without
 * one shows only its mark), the mode switch with less padding, the mode switch as one menu button,
 * the task's title (its pane shows it too), and last every pill as its mark: a pill that asks for
 * the user keeps its words longest.
 */
export const FIT_STEPS = ["counts", "pills", "tight", "modes", "title", "marks"] as const;
export type FitStep = (typeof FIT_STEPS)[number];

/**
 * Takes steps in order until the bar fits, then undoes each one that turns out not to be needed,
 * the last taken first (a wide part given up late can leave room for a small one). Every step when
 * the bar never fits.
 */
export function stepsToFit(fits: (steps: readonly FitStep[]) => boolean): readonly FitStep[] {
  const taken = FIT_STEPS.findIndex((_, n) => fits(FIT_STEPS.slice(0, n)));
  if (taken === -1 && !fits(FIT_STEPS)) return FIT_STEPS;
  let steps: readonly FitStep[] = taken === -1 ? FIT_STEPS : FIT_STEPS.slice(0, taken);
  for (const step of [...steps].reverse()) {
    const without = steps.filter((s) => s !== step);
    if (fits(without)) steps = without;
  }
  return steps;
}

/** Parts whose content spills out or is cut when they get too little room. */
const SHRINKING = ".sv-summary, .task-badge, .toolbar-pill .ui-button-label";
/**
 * Titles that shorten with an ellipsis, and the width a longer one must keep: less once the mode
 * switch is a menu, since the bar is then as narrow as it gets and a short title still says which
 * task it is.
 */
const TITLES = ".sv-task, .task-badge-title";
const titleMinPx = (steps: readonly FitStep[]) => (steps.includes("modes") ? 48 : 96);

function overflows(bar: HTMLElement, steps: readonly FitStep[]): boolean {
  const right = bar.getBoundingClientRect().right - Number.parseFloat(getComputedStyle(bar).paddingRight);
  for (const child of bar.children) {
    if (child.getBoundingClientRect().right > right + 0.5) return true;
  }
  // A label kept only for screen readers is 1 px wide on purpose.
  return [...bar.querySelectorAll(SHRINKING)].some((el) => el.clientWidth > 1 && el.scrollWidth > el.clientWidth + 1)
    || [...bar.querySelectorAll(TITLES)].some((el) => el.clientWidth < Math.min(titleMinPx(steps), el.scrollWidth) - 1);
}

export function fitToolbar(bar: HTMLElement): void {
  const apply = (steps: readonly FitStep[]) => { bar.dataset["fit"] = steps.join(" "); };
  apply(stepsToFit((steps) => { apply(steps); return !overflows(bar, steps); }));
  const focused = document.activeElement;
  if (focused !== null && bar.contains(focused) && focused.getClientRects().length === 0) focusStandIn(bar, focused);
}

/**
 * The mode switcher and the mode menu stand in for each other: when the one with the keyboard focus
 * is hidden, or a choice in the menu hid it, the other takes the focus.
 */
function focusStandIn(bar: HTMLElement, hidden: Element): void {
  const standIn = hidden.closest(".wb-mode-menu") !== null ? ".wb-mode-switcher [data-state=on]" : hidden.closest(".wb-mode-switcher") !== null ? ".wb-mode-menu" : null;
  if (standIn !== null) bar.querySelector<HTMLElement>(standIn)?.focus({ preventScroll: true });
}

/** Fits the bar before it is first painted, and again when its width, its content or the fonts change. */
export function useToolbarFit(ref: RefObject<HTMLElement | null>): void {
  useLayoutEffect(() => {
    const bar = ref.current;
    if (bar === null || typeof ResizeObserver === "undefined") return;
    const unmounted = new AbortController();
    const fit = () => { if (!unmounted.signal.aborted) fitToolbar(bar); };
    fit();
    const size = new ResizeObserver(fit);
    // The last step changes the padding, which must not count as a new size.
    size.observe(bar, { box: "border-box" });
    // Menus open in a portal outside the bar, so its content changes only when its parts do.
    const content = new MutationObserver(fit);
    content.observe(bar, { childList: true, characterData: true, subtree: true });
    void document.fonts?.ready.then(fit);
    bar.addEventListener(MENU_TRIGGER_HIDDEN, (event) => { if (event.target instanceof Element) focusStandIn(bar, event.target); }, { signal: unmounted.signal });
    return () => { unmounted.abort(); size.disconnect(); content.disconnect(); };
  }, [ref]);
}
