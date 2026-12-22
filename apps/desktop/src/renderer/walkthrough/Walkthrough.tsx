// KAI-095: the first-run walkthrough. Setup steps show a modal dialog (ui/Dialog). Spotlight steps
// dim the window around one live control, ring it, and point a callout at it; the dim layer passes
// clicks through, so the user does the step for real and goal steps advance on their own. Styling
// lives in walkthrough.css (CSP style-src 'self').
import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import type { DaemonStatus, FailureReportMode, KairosBridge } from "../bridge.js";
import type { ListState } from "../load.js";
import { LAUNCH_PROFILE_ORDER, LAUNCH_PROFILES, rememberProfile, rememberedProfile, type LaunchProfile } from "../launch-options.js";
import { appCommands, commandShown, IDLE_CONTEXT } from "../commands/app-commands.js";
import { useViewPrefs } from "../shell/view-prefs.js";
import { ACCOUNT_LABEL, ACCOUNT_PROVIDERS, FAILED_RETRIES, GITHUB_ONLY, MARK_LABEL, MARK_TONE, POLL_MS, accountRow, accountState, shouldPoll, type AccountProvider, type AccountState } from "./accounts.js";
import { composing, detectPlatform, formatShortcut } from "../commands/keyboard.js";
import { appearancePrefs } from "../theme/appearance-prefs.js";
import { Banner, Button, Checkbox, Dialog, Field, Kbd, SegmentedControl, Select, Spinner, StatusDot } from "../ui/index.js";
import {
  STEPS, STEP_SPECS, back, calloutPlacement, isFirst, isGoalMet, isLast, next, snapshotOf,
  PROFILE_EVENT, SHEET_SELECTOR, spotlightSelectors, startProgress, stepOf, visibleHole,
  type Appearance, type KeyValue, type Rect, type WalkthroughProgress, type WalkthroughStep,
} from "./steps.js";

/** The first selector with a visible match wins; within one selector, the first visible element (such as the top task card). */
function measure(selectors: readonly string[]): { rect: Rect; selector: string } | null {
  if (typeof document === "undefined") return null;
  for (const selector of selectors) {
    for (const el of document.querySelectorAll<HTMLElement>(selector)) {
      const r = el.getBoundingClientRect();
      if (r.width > 0 && r.height > 0) return { rect: { left: r.left, top: r.top, width: r.width, height: r.height }, selector };
    }
  }
  return null;
}

const viewport = () => (typeof window === "undefined" ? { width: 1280, height: 800 } : { width: window.innerWidth, height: window.innerHeight });

function sameRect(a: Rect | null, b: Rect | null): boolean {
  if (a === null || b === null) return a === b;
  return Math.abs(a.left - b.left) < 0.5 && Math.abs(a.top - b.top) < 0.5 && Math.abs(a.width - b.width) < 0.5 && Math.abs(a.height - b.height) < 0.5;
}

export function Walkthrough(props: { bridge: KairosBridge; state: ListState; storage: KeyValue | null; onFinish: () => void; onShowQueue?: () => void }) {
  const { state, onFinish } = props;
  const [progress, setProgress] = useState<WalkthroughProgress>(() => startProgress(snapshotOf(state)));
  const step = stepOf(progress);
  const spec = STEP_SPECS[step];
  const snapshot = useMemo(() => snapshotOf(state), [state]);
  // The page knows the step, so a control that shows only on hover (a card's ⋯) can show while a step points at it.
  useEffect(() => {
    document.documentElement.dataset["tourStep"] = step;
    return () => { delete document.documentElement.dataset["tourStep"]; };
  }, [step]);
  const showQueue = props.onShowQueue;
  useEffect(() => { if (STEP_SPECS[step].inQueue === true) showQueue?.(); }, [step, showQueue]);

  const advance = useCallback(() => {
    setProgress((p) => {
      const n = next(p, snapshotOf(state));
      if (n === null) { onFinish(); return p; }
      return n;
    });
  }, [state, onFinish]);
  const retreat = useCallback(() => setProgress((p) => back(p, snapshotOf(state))), [state]);

  // A goal step finishes on its own when the user does it. Adjusting state
  // during render (React's documented pattern) avoids an extra effect pass;
  // goal steps are never last, so next() returns a step.
  if (isGoalMet(progress, snapshot)) {
    const moved = next(progress, snapshot);
    if (moved !== null) setProgress(moved);
  }

  // Spotlight geometry: re-measured on resize and on a light timer, since
  // cards, sheets, and Dockview move controls without a window resize.
  // A sheet-following step rings the open sheet instead of its control, so
  // the New Project, New Task, or New Agent form is never dimmed (KAI-102).
  const [measured, setHole] = useState<Rect | null>(null);
  const [onSheet, setOnSheet] = useState(false);
  const [view, setView] = useState(viewport);
  const hole = spec.target === undefined ? null : measured;
  const selectors = spotlightSelectors(spec).join("\n");
  useEffect(() => {
    if (selectors === "") return;
    const list = selectors.split("\n");
    const update = () => {
      const v = viewport();
      setView((old) => (old.width === v.width && old.height === v.height ? old : v));
      const found = measure(list);
      const h = visibleHole(found?.rect ?? null, v);
      setHole((old) => (sameRect(old, h) ? old : h));
      setOnSheet(h !== null && found?.selector === SHEET_SELECTOR);
    };
    update();
    const timer = setInterval(update, 250);
    window.addEventListener("resize", update);
    return () => { clearInterval(timer); window.removeEventListener("resize", update); };
  }, [selectors]);
  // Read with the step's own selectors, so a stale flag from an earlier step never applies.
  const sheetHint = onSheet && selectors !== "" ? spec.sheetHint : undefined;

  // Card steps are modal: Enter goes on, and the dialog's Escape skips. Spotlight steps leave
  // the keyboard to the app, so terminals and sheets keep their keys.
  useEffect(() => {
    if (spec.target !== undefined) return;
    const onKey = (e: KeyboardEvent) => {
      if (composing(e) || e.key !== "Enter") return;
      // Enter on a control is that control's own press (Skip skips, Back goes back, Next goes on:
      // it has autoFocus), so only Enter with no control focused goes on here.
      const target = e.target instanceof Element ? e.target : null;
      if (target?.closest("button, select, input, textarea, a, [role=radio], [role=tab]") != null) return;
      e.preventDefault();
      advance();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [spec.target, advance]);

  const controls = <TourControls progress={progress} onSkip={onFinish} onBack={retreat} onNext={advance} />;

  if (spec.target === undefined) {
    return (
      <Dialog onClose={onFinish} dismissOnOutsideClick={false}
        title={spec.title} description={spec.message} footer={controls}>
        <CardStepContent step={step} bridge={props.bridge} state={state} />
      </Dialog>
    );
  }
  return (
    <div data-above-dialogs className="tour-spotlight" role="dialog" aria-modal="false" aria-labelledby="tour-title">
      <svg className="tour-dim" width={view.width} height={view.height} aria-hidden="true">
        <path fillRule="evenodd" d={`M0 0H${view.width}V${view.height}H0Z${hole === null ? "" : roundedRectPath(hole, 12)}`} />
      </svg>
      {hole !== null ? <div className="tour-ring" style={{ left: hole.left, top: hole.top, width: hole.width, height: hole.height }} /> : null}
      <Callout hole={hole} view={view} stepKey={step} compact={sheetHint !== undefined}>
        <h2 id="tour-title" className="tour-title">{spec.title}</h2>
        <p className="tour-message">{sheetHint ?? spec.message}</p>
        {step === "help" ? <PaletteCommands /> : null}
        {step === "project" && sheetHint === undefined && progress.baseline.projects.length > 0 ? <Note>You already have a project. Add another, or press Next.</Note> : null}
        {step === "newTask" && state.selectedProjectId === null && state.projects.length > 0 ? <Note>Pick a project from the project menu at the top first; New task turns on once one is selected.</Note> : null}
        {hole === null && spec.fallback !== undefined ? <Note>{spec.fallback}</Note> : null}
        {spec.goal !== undefined ? <div className="tour-goal"><Spinner />{GOAL_TEXT[spec.goal]}</div> : null}
        {controls}
      </Callout>
    </div>
  );
}

const GOAL_TEXT = { projectCreated: "Waiting for a new project…", taskCreated: "Waiting for a new task…", agentLaunched: "Waiting for an agent to start…" } as const;

function roundedRectPath(r: Rect, radius: number): string {
  const k = Math.min(radius, r.width / 2, r.height / 2);
  const x = r.left, y = r.top, w = r.width, h = r.height;
  return `M${x + k} ${y}H${x + w - k}A${k} ${k} 0 0 1 ${x + w} ${y + k}V${y + h - k}A${k} ${k} 0 0 1 ${x + w - k} ${y + h}H${x + k}A${k} ${k} 0 0 1 ${x} ${y + h - k}V${y + k}A${k} ${k} 0 0 1 ${x + k} ${y}Z`;
}

function Callout(props: { hole: Rect | null; view: { width: number; height: number }; stepKey: string; compact?: boolean; children: ReactNode }) {
  const [size, setSize] = useState({ width: 360, height: 220 });
  // offsetWidth/Height ignore the entrance animation's scale transform.
  const ref = useCallback((el: HTMLDivElement | null) => {
    if (el === null || typeof ResizeObserver === "undefined") return;
    const read = () => setSize((old) => (old.width === el.offsetWidth && old.height === el.offsetHeight ? old : { width: el.offsetWidth, height: el.offsetHeight }));
    const observer = new ResizeObserver(read);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);
  const compact = props.compact === true ? " compact" : "";
  if (props.hole === null) {
    return <div ref={ref} className={`tour-callout centered${compact}`} key={props.stepKey}>{props.children}</div>;
  }
  const place = calloutPlacement(props.hole, props.view, size);
  const vertical = place.side === "below" || place.side === "above";
  return (
    <div ref={ref} className={`tour-callout ${place.side}${compact}`} key={props.stepKey} style={{ left: place.left, top: place.top }}>
      <span className="tour-arrow" style={vertical ? { left: place.arrowX } : { top: place.arrowY }} aria-hidden="true" />
      {props.children}
    </div>
  );
}

const NO_ACTIONS = {
  togglePalette() {}, setMode() {}, newTask() {}, toggleRail() {}, closePanel() {}, resetLayout() {}, toggleInspector() {},
};

/** KAI-102: the palette's built-in commands, read from the same registry ⌘K searches, so this list cannot drift. */
export function PaletteCommands() {
  const platform = detectPlatform();
  // The same commands the palette lists: experimental ones only while Experimental is on.
  const { experimental } = useViewPrefs();
  const context = { ...IDLE_CONTEXT, experimental };
  return (
    <ul className="tour-commands" aria-label="Command palette commands">
      {appCommands(NO_ACTIONS).filter((c) => c.id !== "palette.toggle" && commandShown(c, context)).map((c) => (
        <li key={c.id}>
          <span>{c.title}</span>
          {c.shortcut !== undefined ? <Kbd>{formatShortcut(c.shortcut, platform)}</Kbd> : null}
        </li>
      ))}
    </ul>
  );
}

/** The card's footer, or the callout's last row: the step count, Skip, Back, and Next. */
export function TourControls(props: { progress: WalkthroughProgress; onSkip: () => void; onBack: () => void; onNext: () => void }) {
  const { progress } = props;
  return (
    <div className="tour-controls">
      <span className="tour-count">Step {progress.index + 1} of {STEPS.length}</span>
      <Button variant="ghost" size="sm" className="tour-skip" onClick={props.onSkip} tooltip="Skip the tour. Replay it any time from View options.">Skip</Button>
      <span className="tour-spacer" />
      {!isFirst(progress) ? <Button size="sm" onClick={props.onBack}>Back</Button> : null}
      <Button variant="primary" size="sm" onClick={props.onNext} autoFocus={STEP_SPECS[stepOf(progress)].target === undefined}>
        {isFirst(progress) ? "Start tour" : isLast(progress) ? "Finish" : "Next"}
      </Button>
    </div>
  );
}

function Note(props: { children: ReactNode }) {
  return <p className="tour-hint">{props.children}</p>;
}

/** What a card step shows under its title and message. */
export function CardStepContent(props: { step: WalkthroughStep; bridge: KairosBridge; state: ListState }) {
  if (props.step === "welcome") return <WelcomeContent />;
  if (props.step === "coordinator") return <CoordinatorContent bridge={props.bridge} state={props.state} />;
  if (props.step === "agents") return <AgentsContent bridge={props.bridge} />;
  if (props.step === "github") return <GitHubContent bridge={props.bridge} />;
  return null;
}

const subscribeAppearance = (listener: () => void) => appearancePrefs.subscribe(listener);
const currentTheme = (): Appearance => appearancePrefs.current.theme;
const THEMES = [{ value: "system", label: "System" }, { value: "light", label: "Light" }, { value: "dark", label: "Dark" }] as const;

function WelcomeContent() {
  // KAI-127: Settings › Appearance owns the theme; going through its store keeps one writer.
  const appearance = useSyncExternalStore(subscribeAppearance, currentTheme, currentTheme);
  return (
    <div className="tour-body">
      <ul className="tour-features">
        <li><b>Queue.</b> Every task is a card with its plan, status, and agents.</li>
        <li><b>Workbench.</b> Terminals, plans, files, and evidence open side by side.</li>
        <li><b>Kairos service.</b> Agents keep running when you close the app.</li>
      </ul>
      <SegmentedControl<Appearance> ariaLabel="Appearance" value={appearance} options={THEMES} onValueChange={(theme) => appearancePrefs.update({ theme })} />
      <p className="tour-hint">About two minutes. Replay it later from View options in the toolbar.</p>
    </div>
  );
}

function CoordinatorContent(props: { bridge: KairosBridge; state: ListState }) {
  const [status, setStatus] = useState<DaemonStatus | null>(null);
  useEffect(() => {
    let cancelled = false;
    void props.bridge.daemon.status().then((s) => { if (!cancelled) setStatus(s); }).catch((error: unknown) => {
      if (!cancelled) setStatus({ state: "failed", remediation: (error as Error).message });
    });
    return () => { cancelled = true; };
  }, [props.bridge]);
  const ready = status?.state === "ready";
  const live = props.state.subscriptionActive;
  return (
    <div className="tour-body">
      <div className="tour-check">
        {status === null ? <Spinner /> : <StatusDot tone={ready ? "success" : "danger"} />}
        <div>
          <b>{status === null ? "Checking the Kairos service…" : ready ? "Kairos service connected" : "Kairos service unavailable"}</b>
          <span>{status === null ? "" : ready ? `${live ? "Live updates on" : "Live updates paused"}${status.startedBy === "already-running" ? " · it was already running" : ""}` : status.remediation ?? "The Kairos service is not running."}</span>
        </div>
      </div>
      <p className="tour-hint">Projects, tasks, and terminals live in the Kairos service, not in this window. Reopen Kairos and everything is where you left it.</p>
    </div>
  );
}

/** After this long without a signed-in status the row stops waiting. The sign-in window may still be open. */
const SIGN_IN_WAIT_MS = 120_000;
export const SIGN_IN_SLOW = "Sign-in is taking longer than usual. If the terminal is still open, finish there, then click Check again.";

/**
 * KAI-102: the status checks behind the sign-in rows. One check runs at a time; the next starts 4 s
 * after the last one ends, for as long as `keepPolling` says, so a login done anywhere shows up here.
 * A failed sign-in stays shown until the user clicks Sign in again or the provider reads signed in.
 * `providers` and `keepPolling` must be module constants: the check is rebuilt when they change.
 */
function useSignIns(accounts: KairosBridge["accounts"], providers: readonly AccountProvider[], keepPolling: typeof shouldPoll) {
  const [states, setStates] = useState<Partial<Record<AccountProvider, AccountState>>>({});
  const [waiting, setWaiting] = useState<ReadonlyMap<AccountProvider, number>>(new Map());
  const [checking, setChecking] = useState(false);
  const [rounds, setRounds] = useState(0);
  /** Consecutive automatic rounds that still showed a failed row; Check again and Sign in reset it. */
  const [failedRounds, setFailedRounds] = useState(0);
  const inFlight = useRef(false);
  const waitingNow = useRef(waiting);
  useEffect(() => { waitingNow.current = waiting; }, [waiting]);
  /** Failures that outlive a plain signed-out reading: an expired or unopened sign-in window. */
  const sticky = useRef(new Map<AccountProvider, string>());

  const check = useCallback(async () => {
    if (accounts === undefined || inFlight.current) return;
    inFlight.current = true;
    setChecking(true);
    const open = waitingNow.current;
    const list = open.size > 0 ? [...open.keys()] : providers;
    const results = await Promise.all(list.map(async (p): Promise<readonly [AccountProvider, AccountState]> => {
      try { return [p, accountState(p, await accounts.status(p))]; }
      catch (error) { return [p, { kind: "failed", reason: (error as Error).message }]; }
    }));
    const now = Date.now();
    const finished: AccountProvider[] = [];
    const next: Partial<Record<AccountProvider, AccountState>> = {};
    for (const [p, state] of results) {
      if (state.kind === "signed-in" || state.kind === "not-installed" || state.kind === "unverified") {
        sticky.current.delete(p);
        finished.push(p);
      } else {
        const started = open.get(p);
        if (started !== undefined && now - started > SIGN_IN_WAIT_MS) {
          sticky.current.set(p, SIGN_IN_SLOW);
          finished.push(p);
        }
      }
      const reason = sticky.current.get(p);
      next[p] = reason !== undefined && state.kind !== "failed" ? { kind: "failed", reason } : state;
    }
    setStates((old) => ({ ...old, ...next }));
    const failedNow = Object.values(next).some((state) => state.kind === "failed");
    // The first failed round plus FAILED_RETRIES automatic retries; shouldPoll sees retries so far.
    setFailedRounds((n) => (failedNow ? Math.min(n + 1, FAILED_RETRIES + 1) : 0));
    if (finished.length > 0) setWaiting((old) => { const m = new Map(old); for (const p of finished) m.delete(p); return m; });
    inFlight.current = false;
    setChecking(false);
    setRounds((r) => r + 1);
  }, [accounts, providers]);

  // The first check runs at once; each later one starts POLL_MS after the last one ended.
  const poll = accounts !== undefined && (rounds === 0 || keepPolling(states, new Set(waiting.keys()), failedRounds - 1));
  useEffect(() => {
    if (!poll) return;
    const timer = setTimeout(() => { void check(); }, rounds === 0 ? 0 : POLL_MS);
    return () => clearTimeout(timer);
  }, [poll, rounds, check]);

  const signIn = (p: AccountProvider) => {
    if (accounts === undefined) return;
    sticky.current.delete(p);
    setFailedRounds(0);
    setWaiting((old) => new Map(old).set(p, Date.now()));
    accounts.signIn(p).catch((error: unknown) => {
      const reason = `Could not open a terminal: ${(error as Error).message}`;
      sticky.current.set(p, reason);
      setWaiting((old) => { const m = new Map(old); m.delete(p); return m; });
      setStates((s) => ({ ...s, [p]: { kind: "failed", reason } }));
    });
  };
  return { states, waiting, checking, signIn, checkAgain: () => { setFailedRounds(0); void check(); } };
}

/** One account's mark, name, detail and button. */
function AccountLine(props: { provider: AccountProvider; state: AccountState | null; waiting: boolean; onSignIn: () => void }) {
  const row = accountRow(props.provider, props.state, props.waiting);
  return (
    <div className={`tour-account ${row.mark}`}>
      <StatusDot tone={MARK_TONE[row.mark]} label={row.label ?? MARK_LABEL[row.mark]} />
      <div className="tour-account-text"><b>{ACCOUNT_LABEL[props.provider]}</b><span>{row.detail}</span>{row.docs === undefined ? null : <span className="tour-account-docs">Paid or API-key access: {row.docs}</span>}</div>
      {row.action === "sign-in" ? <Button size="sm" onClick={props.onSignIn}>{row.button ?? "Sign in"}</Button> : null}
      {row.action === "waiting" ? <Button size="sm" icon={<Spinner />} disabled>Waiting…</Button> : null}
    </div>
  );
}

/**
 * KAI-102: one row per provider with its sign-in status (✓ signed in, ✗ failed, ○ not signed in)
 * and a Sign in button, like Focus Queue's WalkthroughSignInContent.
 */
export function SignInRows(props: { bridge: KairosBridge }) {
  const accounts = props.bridge.accounts;
  const { states, waiting, checking, signIn, checkAgain } = useSignIns(accounts, ACCOUNT_PROVIDERS, shouldPoll);
  if (accounts === undefined) return <p className="tour-hint">Sign in to each CLI in a terminal: <code>codex login</code>, <code>claude auth login</code>, <code>kimi login</code>, <code>copilot login</code>, <code>agy login</code> (Antigravity), <code>ori login</code> (OpenRouter), <code>opencode auth login</code>.</p>;
  return (
    <div className="tour-accounts" aria-label="Provider sign-in">
      {ACCOUNT_PROVIDERS.map((p) => <AccountLine key={p} provider={p} state={states[p] ?? null} waiting={waiting.has(p)} onSignIn={() => signIn(p)} />)}
      <div className="tour-accounts-foot">
        <Button variant="ghost" size="sm" onClick={checkAgain} disabled={checking}>{checking ? "Checking…" : "Check again"}</Button>
        <span>Sign in to at least one. Skip any you don't use.</span>
      </div>
    </div>
  );
}

/** GitHub is optional, so being signed out is no reason to keep asking: only an open sign-in window is. */
const pollWhileWaiting: typeof shouldPoll = (_states, waiting) => waiting.size > 0;

/** KAI-240: the optional GitHub step: its sign-in, and whether failures are filed as issues by themselves. */
export function GitHubContent(props: { bridge: KairosBridge }) {
  const accounts = props.bridge.accounts;
  const { states, waiting, checking, signIn, checkAgain } = useSignIns(accounts, GITHUB_ONLY, pollWhileWaiting);
  const [mode, setMode] = useState<FailureReportMode | null>(null);
  const [saveError, setSaveError] = useState<string | null>(null);
  useEffect(() => {
    let cancelled = false;
    void accounts?.failureReports?.().then((m) => { if (!cancelled) setMode(m); }).catch(() => { /* the choice stays hidden */ });
    return () => { cancelled = true; };
  }, [accounts]);
  const choose = (next: FailureReportMode) => {
    const before = mode;
    setMode(next);
    setSaveError(null);
    accounts?.failureReports?.(next).then(setMode).catch((error: unknown) => { setMode(before); setSaveError((error as Error).message); });
  };
  if (accounts === undefined) return <p className="tour-hint">Sign in from a terminal with the GitHub CLI: gh auth login</p>;
  const signedIn = states.github?.kind === "signed-in";
  return (
    <div className="tour-body">
      <div className="tour-accounts" aria-label="GitHub sign-in">
        <AccountLine provider="github" state={states.github ?? null} waiting={waiting.has("github")} onSignIn={() => signIn("github")} />
        <div className="tour-accounts-foot">
          <Button variant="ghost" size="sm" onClick={checkAgain} disabled={checking}>{checking ? "Checking…" : "Check again"}</Button>
          {signedIn ? null : <span>Sign in opens github.com in your browser.</span>}
        </div>
      </div>
      {signedIn && mode !== null ? (
        <Checkbox label="Report failures automatically" checked={mode === "auto"} onCheckedChange={(on) => choose(on ? "auto" : "ask")}
          description="If an install or an agent sign-in fails, file it as a public issue on the Kairos repository from your account. Tokens, emails, names and home folders are removed first. Otherwise Kairos asks each time." />
      ) : null}
      {saveError === null ? null : <Banner tone="danger" role="alert">Could not save that choice: {saveError}</Banner>}
    </div>
  );
}

export function AgentsContent(props: { bridge: KairosBridge }) {
  const [profile, setProfile] = useState<LaunchProfile>(() => rememberedProfile());
  const choose = (value: LaunchProfile) => {
    setProfile(value);
    rememberProfile(value);
    if (typeof window !== "undefined") window.dispatchEvent(new CustomEvent(PROFILE_EVENT, { detail: value }));
  };
  return (
    <div className="tour-body">
      <SignInRows bridge={props.bridge} />
      <Field label="First agent" hint={`${PROFILE_NOTES[profile]} Later launches start with the agent, model, and effort you last used.`}>
        {(id, describedBy) => (
          <Select id={id} aria-describedby={describedBy} value={profile} onChange={(e) => choose(e.target.value as LaunchProfile)}>
            {LAUNCH_PROFILE_ORDER.map((p) => <option key={p} value={p}>{LAUNCH_PROFILES[p].label}</option>)}
          </Select>
        )}
      </Field>
    </div>
  );
}

const PROFILE_NOTES: Record<LaunchProfile, string> = {
  codex: "OpenAI Codex CLI, with your ChatGPT plan.",
  claude: "Anthropic Claude Code, with your Claude plan.",
  kimi: "Moonshot Kimi Code CLI.",
  copilot: "GitHub Copilot CLI. Sign-in and model access are verified by Copilot when you launch.",
  gemini: "Google Gemini CLI, with a Code Assist license, Vertex AI or a Gemini API key; Google checks access when you launch.",
  antigravity: "Google Antigravity CLI (agy), with your Google account; free, AI Pro and Ultra accounts work.",
  openrouter: "OpenRouter's Ori CLI, with your OpenRouter credits. It never asks before it runs a command.",
  grok: "xAI's Grok Build CLI, with your xAI account. API-key route verified; signed-in daemon route QA (L1–L4) pending.",
  opencode: "OpenCode CLI, with OpenRouter or available free models.",
  shell: "Your login shell in the agent's worktree, for any command or script.",
};
