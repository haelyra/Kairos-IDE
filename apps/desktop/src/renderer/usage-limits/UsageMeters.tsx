// KAI-173: the status bar's middle: each signed-in provider's plan usage limits.
// It shows as much as fits: a small bar and percent per window, then a shorter bar (KAI-203), then
// percents only, then the provider's initial with its percents. KAI-203: one window per provider,
// the 5-hour session one unless another is closer to its limit, and with a project open only the providers its agents use show (barWindows,
// visibleProviders). The fit is measured, not guessed: after each resize or
// new reading the meters render with bars and step down while they overflow (before paint).
// KAI-203: clicking a provider opens a popover above the status bar with each window's use and when
// it resets; a second click, an outside click, or Escape closes it.
import { Fragment, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ComponentProps } from "react";
import type { LoadMessage } from "../bridge.js";
import { eventMeaning } from "../load.js";
import { useViewPrefs } from "../shell/view-prefs.js";
import { Popover, PopoverContent, PopoverTrigger } from "../ui/index.js";
import {
  LIMIT_SCOPE, METER_MODES, nearLimit, PROVIDER_SHORT, WINDOW_LABELS, barWindows, displayProviders, visibleProviders, movesUsage, percentText, providerTitle, usageDetails, usageLimitsFeedFor, usageTone,
  type DisplayProvider, type DisplayWindow, type MeterMode,
} from "./model.js";

type CallingBridge = { ksp: { call(type: string, body: Record<string, unknown>): Promise<unknown> } };
type EventSource = { onEvent(listener: (msg: LoadMessage & { kind: "event" }) => void): () => void };

/** A window's number: "—" once it has reset since the reading (the new window is unknown). */
const pctOf = (w: DisplayWindow, bare: boolean): string => (w.unknown ? "—" : bare ? String(Math.round(w.usedPercent)) : percentText(w.usedPercent));
const toneOf = (w: DisplayWindow): string => (w.unknown ? "tone-unknown" : `tone-${usageTone(w.usedPercent)}`);

const Bar = (props: { w: DisplayWindow }) => (
  <span className="usage-bar" aria-hidden="true">
    <span className={`usage-bar-fill ${toneOf(props.w)}`} style={{ width: props.w.unknown ? "0%" : `${props.w.usedPercent}%` }} />
  </span>
);

/**
 * One provider's meter. The live one is its details' PopoverTrigger, which passes it the click,
 * ARIA and `data-state`; the hidden measured copies get `tabIndex={-1}` instead.
 */
function Provider({ p, mode, now, open = false, ...rest }: { p: DisplayProvider; mode: MeterMode; now: number; open?: boolean } & ComponentProps<"button">) {
  const name = mode === "mini" ? PROVIDER_SHORT[p.provider] ?? p.label.slice(0, 2) : p.label;
  const title = providerTitle(p, now);
  const windows = barWindows(p.windows);
  return (
    <button type="button" className={`usage-provider${p.stale ? " stale" : ""}`} data-provider={p.provider} title={open ? undefined : title} aria-label={title.replaceAll("\n", ". ")} {...rest}>
      <span className="usage-provider-name">{name}</span>
      {windows.length === 0 ? <span className="usage-empty">—</span> : mode === "compact" || mode === "mini" ? (
        <span className="usage-pct">
          {windows.map((w, i) => (
            <Fragment key={w.window}>{i > 0 ? "/" : null}<span className={toneOf(w)}>{pctOf(w, true)}</span></Fragment>
          ))}%
        </span>
      ) : windows.map((w) => (
        <span key={w.window} className="usage-window">
          <span className="usage-window-label">{WINDOW_LABELS[w.window]}</span>
          {mode === "bars" || mode === "short" ? <Bar w={w} /> : null}
          <span className={`usage-pct ${toneOf(w)}`}>{pctOf(w, false)}</span>
        </span>
      ))}
    </button>
  );
}

/** KAI-203: a provider's details: each window's use, bar, and reset, then the reading's age and notes. */
export function UsageDetails(props: { p: DisplayProvider; now: number }) {
  const { p, now } = props;
  const view = usageDetails(p, now);
  const byWindow = new Map(p.windows.map((w) => [w.window, w]));
  return (
    <>
      <div className="usage-details-head">
        <span className="usage-details-name">{p.label} usage limits</span>
        {view.asOf !== null ? <span className="usage-details-asof">{view.asOf}</span> : null}
      </div>
      {LIMIT_SCOPE[p.provider] !== undefined ? <div className="usage-details-scope">{LIMIT_SCOPE[p.provider]}</div> : null}
      {view.rows.length === 0 ? <div className="usage-details-empty">No reading yet</div> : view.rows.map((r) => (
        <div key={r.window} className="usage-details-row">
          <span className="usage-details-window">{r.name}</span>
          <Bar w={byWindow.get(r.window)!} />
          <span className={`usage-pct ${toneOf(byWindow.get(r.window)!)}`}>{r.unknown ? "—" : `${percentText(r.usedPercent)} used`}</span>
          {/* Wrap only beside the dot separators, never inside a time such as "Jan 2 10:46 PM". */}
          <span className="usage-details-reset">{r.reset.replace(/(?<!·) (?![(·])/g, "\u00a0")}</span>
        </div>
      ))}
      {view.note !== null ? <div className="usage-details-note">{view.note}</div> : null}
    </>
  );
}

type Sizes = Record<MeterMode | "avail", number>;
const NO_SIZES: Sizes = { avail: 0, bars: 0, short: 0, percent: 0, compact: 0, mini: 0 };

/** The richest mode whose measured width fits; bars until anything is measured. */
export function fittingMode(sizes: Sizes): MeterMode {
  if (sizes.avail <= 0) return "bars";
  return METER_MODES.find((m) => sizes[m] <= sizes.avail) ?? "mini";
}

/** `activeProviders`: the open project's agents' providers, or null when no project is open. */
export function UsageMeters(props: { bridge: CallingBridge; events?: EventSource; activeProviders?: readonly string[] | null }) {
  const feed = useMemo(() => usageLimitsFeedFor(props.bridge), [props.bridge]);
  const state = useSyncExternalStore(feed.subscribe, feed.getSnapshot, feed.getSnapshot);
  const { events } = props;

  useEffect(() => events?.onEvent((msg) => { if (movesUsage(eventMeaning(msg).type)) feed.nudge(); }), [events, feed]);
  useEffect(() => {
    const back = (): void => { if (document.visibilityState === "visible") feed.nudge(); };
    document.addEventListener("visibilitychange", back);
    window.addEventListener("focus", back);
    return () => { document.removeEventListener("visibilitychange", back); window.removeEventListener("focus", back); };
  }, [feed]);

  const { allUsage } = useViewPrefs();
  const relevant = visibleProviders(displayProviders(state), props.activeProviders ?? null);
  const shown = allUsage ? relevant : nearLimit(relevant);
  const show = !state.unsupported && shown.length > 0;

  // Each mode is laid out once, hidden, so its natural width is known; the shown one is the
  // richest that fits the room the two ends leave.
  const outer = useRef<HTMLDivElement>(null);
  const measured = useRef<Partial<Record<MeterMode, HTMLDivElement | null>>>({});
  const [sizes, setSizes] = useState<Sizes>(NO_SIZES);
  useLayoutEffect(() => {
    const el = outer.current;
    if (el === null || typeof ResizeObserver === "undefined") return;
    const take = (): void => {
      const next: Sizes = { avail: el.clientWidth, bars: 0, short: 0, percent: 0, compact: 0, mini: 0 };
      for (const m of METER_MODES) next[m] = Math.ceil(measured.current[m]?.offsetWidth ?? 0);
      setSizes((prev) => (METER_MODES.every((m) => prev[m] === next[m]) && prev.avail === next.avail ? prev : next));
    };
    const ro = new ResizeObserver(take);
    ro.observe(el);
    for (const m of METER_MODES) { const node = measured.current[m]; if (node) ro.observe(node); }
    return () => ro.disconnect();
  }, [show, shown.length]);

  const mode = fittingMode(sizes);

  // KAI-203: the open provider's details. Its countdowns follow a local clock that ticks only while
  // the card is open; the tick re-renders and never reads (M16-C4 counts requests).
  const [open, setOpen] = useState<string | null>(null);
  const [now, setNow] = useState(0);
  // A provider that left the reading (its window reset, so it fell below the warning level) closes
  // its details for good; otherwise they would reopen, and take focus, when it comes back.
  if (open !== null && !shown.some((p) => p.provider === open)) setOpen(null);
  const openChange = (provider: string, next: boolean): void => {
    setOpen(next ? provider : null);
    if (!next) return;
    setNow(Date.now());
    feed.nudge();
  };
  useEffect(() => {
    if (open === null) return;
    const tick = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(tick);
  }, [open]);

  const live = (p: DisplayProvider) => (
    <Popover key={p.provider} open={open === p.provider} onOpenChange={(next) => openChange(p.provider, next)}>
      <PopoverTrigger asChild><Provider p={p} mode={mode} now={state.clock} open={open === p.provider} /></PopoverTrigger>
      <PopoverContent className="usage-details" side="top" aria-label={`${p.label} usage limits`}>
        <UsageDetails p={p} now={Math.max(now, state.clock)} />
      </PopoverContent>
    </Popover>
  );
  return (
    // The narrowest form is kept: past it the coordinator line gives way (it ellipsizes) instead.
    <div className="usage-meters" ref={outer} data-mode={mode} aria-label={show ? "Usage limits" : undefined} style={show && sizes.mini > 0 ? { minWidth: sizes.mini } : undefined}>
      {show ? (
        <>
          <div className="usage-meters-inner">{shown.map(live)}</div>
          <div className="usage-measure" aria-hidden="true">
            {METER_MODES.map((m) => (
              <div key={m} className="usage-meters-inner" data-mode={m} ref={(node) => { measured.current[m] = node; }}>
                {shown.map((p) => <Provider key={p.provider} p={p} mode={m} now={state.clock} tabIndex={-1} />)}
              </div>
            ))}
          </div>
        </>
      ) : null}
    </div>
  );
}
