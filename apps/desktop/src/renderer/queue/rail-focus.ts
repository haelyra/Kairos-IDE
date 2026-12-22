// Where the keyboard goes when the control it was on has left the rail (a closed search, a dismissed banner).
import { refocusIfLost } from "../ui/index.js";

/** Gives lost focus to `first`, else to the selected card's title, so j/k keep working, else to List options; never to the page. */
export function refocusRail(first: () => HTMLElement | null | undefined = () => null): void {
  refocusIfLost(() => first()
    ?? document.querySelector<HTMLElement>(".queue-rail .fq-card.selected .task-title")
    ?? document.querySelector<HTMLElement>(".queue-rail .fq-views"), {});
}
