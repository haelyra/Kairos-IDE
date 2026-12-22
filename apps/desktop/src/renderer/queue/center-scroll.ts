// KAI-168: picking an agent (a multiplexer tile, the open agent panel) or a task
// chip centers its task card in the queue rail. A one-shot smooth
// scrollIntoView aimed at where the card was when the scroll started, so cards
// that compressed or expanded during the animation (the tab switch, the cleared
// search, the selected agent row, Completed tasks loading) left the card part
// out of view. followCenter instead recomputes the centered position on every
// animation frame until the layout has held still, so the card ends centered
// whatever moved under it. Any user input on the rail stops it at once.

/** What centering reads from the scroll container (the .queue-rail element). */
export type CenterScroller = {
  scrollTop: number;
  readonly clientHeight: number;
  readonly scrollHeight: number;
  getBoundingClientRect(): { readonly top: number };
};
/** What centering reads from the card. */
export type CenterTarget = { getBoundingClientRect(): { readonly top: number; readonly height: number } };

/** Space kept above a card taller than the rail, whose top is shown instead of its middle. */
export const TALL_CARD_MARGIN = 8;

/**
 * The scrollTop that puts the card's middle at the middle of the rail's visible
 * part, clamped to the scroll range. insetTop is the height of the sticky header
 * the list scrolls under: the visible part starts below it. A card taller than
 * that part shows its top (title and badges) instead.
 */
export function centeredScrollTop(scroller: CenterScroller, card: CenterTarget, insetTop = 0): number {
  const view = scroller.clientHeight - insetTop;
  const box = card.getBoundingClientRect();
  const offset = box.top - (scroller.getBoundingClientRect().top + insetTop);
  const wanted = box.height > view - 2 * TALL_CARD_MARGIN
    ? scroller.scrollTop + offset - TALL_CARD_MARGIN
    : scroller.scrollTop + offset - (view - box.height) / 2;
  const max = Math.max(0, scroller.scrollHeight - view);
  return Math.min(max, Math.max(0, Math.round(wanted)));
}

/**
 * The scrollTop that shows all of a card the user just picked in the rail (a click, the arrow
 * keys), moving as little as possible: a card that opened past the bottom edge scrolls up into
 * view, but its top, where the user clicked, never goes above the visible part. Picks made
 * elsewhere center the card instead (centeredScrollTop).
 */
export function revealedScrollTop(scroller: CenterScroller, card: CenterTarget, insetTop = 0): number {
  const top = scroller.getBoundingClientRect().top + insetTop + TALL_CARD_MARGIN;
  const bottom = scroller.getBoundingClientRect().top + scroller.clientHeight - TALL_CARD_MARGIN;
  const box = card.getBoundingClientRect();
  const below = box.top + box.height - bottom;
  const delta = box.top < top ? box.top - top : below > 0 ? Math.min(below, box.top - top) : 0;
  const max = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
  return Math.min(max, Math.max(0, Math.round(scroller.scrollTop + delta)));
}

export type FollowTiming = {
  /** How long to wait for the card to render (a tab switch, Completed tasks loading). */
  findMs: number;
  /** How long the centered position must hold still before following stops. */
  settleMs: number;
  /** Following never runs longer than this. */
  maxMs: number;
  /** The glide's time constant: each frame closes 1 - e^(-dt / tauMs) of the gap. */
  tauMs: number;
};
export const FOLLOW_TIMING: FollowTiming = { findMs: 3000, settleMs: 400, maxMs: 4000, tauMs: 70 };

export type FollowEnv = {
  now(): number;
  frame(callback: () => void): number;
  cancelFrame(handle: number): void;
  /** Jump straight to the target (prefers-reduced-motion). */
  reducedMotion: boolean;
};

/** Input that means the user is scrolling or working in the rail: following stops. */
export const USER_INPUT_EVENTS = ["wheel", "touchstart", "pointerdown", "keydown"] as const;

type InputSource = {
  addEventListener(type: string, listener: () => void, options?: { passive?: boolean }): void;
  removeEventListener(type: string, listener: () => void): void;
};

/**
 * Keeps the card that find() returns centered in the scroller until the layout
 * settles, the time cap passes, user input arrives, or the returned stop runs.
 */
export function followCenter(
  scroller: CenterScroller & Partial<InputSource>,
  find: () => CenterTarget | null,
  env: FollowEnv,
  timing: FollowTiming = FOLLOW_TIMING,
  insetTop: () => number = () => 0,
): () => void {
  const start = env.now();
  let last = start;
  let lastTarget: number | null = null;
  let stableSince: number | null = null;
  let handle: number | null = null;
  let stopped = false;
  const stop = () => {
    if (stopped) return;
    stopped = true;
    if (handle !== null) env.cancelFrame(handle);
    for (const type of USER_INPUT_EVENTS) scroller.removeEventListener?.(type, stop);
  };
  for (const type of USER_INPUT_EVENTS) scroller.addEventListener?.(type, stop, { passive: true });
  const step = () => {
    handle = null;
    if (stopped) return;
    const now = env.now();
    const dt = Math.max(0, now - last);
    last = now;
    const card = find();
    if (card === null) {
      if (now - start >= timing.findMs) { stop(); return; }
      handle = env.frame(step);
      return;
    }
    const target = centeredScrollTop(scroller, card, insetTop());
    const from = scroller.scrollTop;
    const gap = target - from;
    // A glide toward a target that moves with the layout. A step under a pixel
    // lands on the target instead: browsers round scrollTop to device pixels, so
    // sub-pixel steps would round back and leave the card stuck short of center.
    const glide = gap * (1 - Math.exp(-dt / timing.tauMs));
    if (env.reducedMotion || Math.abs(gap) <= 1 || Math.abs(glide) < 1 || Math.abs(gap - glide) <= 1) {
      if (from !== target) scroller.scrollTop = target;
    } else {
      scroller.scrollTop = Math.round(from + glide);
    }
    const centered = Math.abs(scroller.scrollTop - target) <= 1;
    if (centered && lastTarget !== null && Math.abs(target - lastTarget) <= 1) stableSince ??= now;
    else stableSince = null;
    lastTarget = target;
    if ((stableSince !== null && now - stableSince >= timing.settleMs) || now - start >= timing.maxMs) { stop(); return; }
    handle = env.frame(step);
  };
  handle = env.frame(step);
  return stop;
}

/** The browser's env: requestAnimationFrame and the reduced-motion preference. */
export function browserFollowEnv(): FollowEnv {
  const reduced = globalThis.matchMedia?.("(prefers-reduced-motion: reduce)").matches === true;
  return {
    now: () => globalThis.performance?.now() ?? Date.now(),
    frame: (callback) => globalThis.requestAnimationFrame(callback),
    cancelFrame: (h) => globalThis.cancelAnimationFrame(h),
    reducedMotion: reduced,
  };
}

/** The project header stays at the top while the list scrolls under it (queue.css). */
function headerInset(rail: HTMLElement): number {
  const header = rail.querySelector<HTMLElement>(":scope > .fq-project-header");
  return header === null ? 0 : Math.max(0, header.getBoundingClientRect().bottom - rail.getBoundingClientRect().top);
}

/** Centers the card for taskId inside rail (the .queue-rail element); returns the stop. */
export function centerRailCard(rail: HTMLElement | null, taskId: string): () => void {
  if (rail === null || typeof globalThis.requestAnimationFrame !== "function") return () => {};
  const selector = `[data-task-id="${CSS.escape(taskId)}"]`;
  return followCenter(rail, () => rail.querySelector<HTMLElement>(selector), browserFollowEnv(), FOLLOW_TIMING, () => headerInset(rail));
}

/** Once the picked card has opened (two frames), scrolls the rail just enough to show all of it. */
export function revealRailCard(rail: HTMLElement | null, taskId: string): void {
  if (rail === null || typeof globalThis.requestAnimationFrame !== "function") return;
  globalThis.requestAnimationFrame(() => globalThis.requestAnimationFrame(() => {
    const card = rail.querySelector<HTMLElement>(`[data-task-id="${CSS.escape(taskId)}"]`);
    if (card === null) return;
    const target = revealedScrollTop(rail, card, headerInset(rail));
    if (target !== rail.scrollTop) rail.scrollTo({ top: target, behavior: browserFollowEnv().reducedMotion ? "auto" : "smooth" });
  }));
}
