// The queue's own drawings, which show state rather than stand for an action: a task's status
// circle, an agent's state mark and the providers' marks. Every other icon comes from lucide-react; RunIcon picks one.
import { PauseIcon, PlayIcon, RotateCwIcon } from "lucide-react";
import type { ReactNode } from "react";
import { Spinner } from "../ui/index.js";

/**
 * The task's status as a circle that fills as the work moves: an empty ring for backlog, half for in
 * progress, three quarters for QA, a check when resolved, a cross when cancelled. It only shows
 * status; Mark as complete is in the task's ⋯ menu.
 */
function CompletionCircle(props: { checked: boolean; cancelled?: boolean; status?: string; size?: number }) {
  const fill = props.status === "in-progress" ? 0.5 : props.status === "qa" ? 0.75 : 0;
  const size = props.size ?? 18;
  // A pie wedge from 12 o'clock, clockwise, inside the ring.
  const wedge = (fraction: number) => {
    const angle = fraction * 2 * Math.PI;
    const x = 9 + 5 * Math.sin(angle), y = 9 - 5 * Math.cos(angle);
    return `M9 9V4A5 5 0 ${fraction > 0.5 ? 1 : 0} 1 ${x.toFixed(2)} ${y.toFixed(2)}Z`;
  };
  return (
    <svg className="fq-glyph" width={size} height={size} viewBox="0 0 18 18" aria-hidden="true">
      {props.checked ? (
        <>
          <circle cx="9" cy="9" r="8" fill="currentColor" />
          {props.cancelled ? <path d="M6.3 6.3l5.4 5.4M11.7 6.3l-5.4 5.4" stroke="var(--color-bg)" strokeWidth={1.8} strokeLinecap="round" /> : <path d="M5.4 9.2l2.4 2.4 4.8-4.9" fill="none" stroke="var(--color-bg)" strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" />}
        </>
      ) : (
        <>
          <circle cx="9" cy="9" r="7.5" fill="none" stroke="currentColor" strokeWidth={1.5} />
          {fill > 0 ? <path d={wedge(fill)} fill="currentColor" /> : null}
        </>
      )}
    </svg>
  );
}

/**
 * A task status's mark wherever a status is shown (the queue card, the task map's columns, sections
 * and tree nodes), so one status always looks the same: the circle above, success-colored when
 * resolved, faint otherwise. With `label` it is the status's only words (role img); without, words
 * beside it say the status and the mark is hidden from screen readers.
 */
export function TaskStatusGlyph(props: { status: string; size?: number; label?: string; className?: string }) {
  const closed = props.status === "resolved" || props.status === "cancelled";
  const a11y = props.label !== undefined ? { role: "img", "aria-label": props.label, title: props.label } : { "aria-hidden": true };
  return (
    <span className={`task-glyph${props.className !== undefined ? ` ${props.className}` : ""}`} data-status={props.status} {...a11y}>
      <CompletionCircle checked={closed} cancelled={props.status === "cancelled"} status={props.status} size={props.size ?? 18} />
    </span>
  );
}

function Glyph(props: { label: string; children: ReactNode }) {
  return (
    <svg className="fq-glyph" width={14} height={14} viewBox="0 0 16 16" fill="none" stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round" role="img" aria-label={props.label}>
      {props.children}
    </svg>
  );
}

/** Provider glyphs: drawn marks, not vendor logos, so they stay our own drawings. */
export function ProviderGlyph(props: { provider: string }) {
  const p = props.provider;
  if (p === "codex") return <Glyph label="Codex"><path d="M3 4.5l3 3.5-3 3.5M8 12h5" /></Glyph>;
  if (p === "copilot") return <Glyph label="Copilot"><rect x="2" y="4" width="12" height="9" rx="4" /><path d="M5 7v2M11 7v2M6 11h4M8 2v2" /></Glyph>;
  if (p === "gemini") return <Glyph label="Gemini"><path d="M8 1.5C8 5.5 5.5 8 1.5 8 5.5 8 8 10.5 8 14.5 8 10.5 10.5 8 14.5 8 10.5 8 8 5.5 8 1.5Z" /></Glyph>;
  if (p === "antigravity") return <Glyph label="Antigravity"><path d="M2 13C5 13 5.5 3 8 3s3 10 6 10M5.5 9.5h5" /></Glyph>;
  if (p === "openrouter") return <Glyph label="OpenRouter"><path d="M2 8h3c3 0 3-4 6-4h2M5 8c3 0 3 4 6 4h2M11.5 2.5L13.5 4l-2 1.5M11.5 10.5l2 1.5-2 1.5" /></Glyph>;
  if (p === "grok") return <Glyph label="Grok"><path d="M3 13L13 3M12.5 8a4.5 4.5 0 0 1-6.6 4M3.5 8a4.5 4.5 0 0 1 6.6-4" /></Glyph>;
  if (p === "opencode") return <Glyph label="OpenCode"><rect x="2" y="3" width="12" height="10" rx="2" /><path d="M5 7l2 1.5L5 10M8.5 10.5h2.5" /></Glyph>;
  if (p === "cursor") return <Glyph label="Cursor"><path d="M3 2l10 7-5 1-2 5z" /></Glyph>;
  if (p === "claude") return <Glyph label="Claude"><path d="M8 2v12M2 8h12M3.8 3.8l8.4 8.4M12.2 3.8l-8.4 8.4" /></Glyph>;
  return <Glyph label={p === "generic" ? "Command" : p}><rect x="2" y="3" width="12" height="10" rx="2" /><path d="M5 7l2 1.5L5 10M8.5 10.5h2.5" /></Glyph>;
}

/** KAI-233: the icon of an agent's Pause, Play or Restart. Media controls are solid. */
export const RunIcon = (p: { action: "pause" | "play" | "restart" }) => p.action === "pause" ? <PauseIcon fill="currentColor" /> : p.action === "restart" ? <RotateCwIcon /> : <PlayIcon fill="currentColor" />;

/**
 * The agent's state as a small mark, so the queue can be scanned by shape as well as color. A finished
 * agent the user has seen keeps the gray tone (KAI-127) but shows a check, so it does not read as idle.
 */
export function StateMark(props: { tone: string; finished: boolean }) {
  const { tone } = props;
  return (
    <span className={`fq-state-mark tone-${tone}`} aria-hidden="true">
      {tone === "working" ? <Spinner /> : <svg width="12" height="12" viewBox="0 0 12 12" fill="none">
        {tone === "needs-you" || tone === "error" ? <circle cx="6" cy="6" r="3.5" fill="currentColor" />
          : tone === "review" ? <><circle cx="6" cy="6" r="5" fill="currentColor" /><path d="M3.8 6.1l1.5 1.5 2.9-3" stroke="var(--color-bg)" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" /></>
          : tone === "idle" && props.finished ? <path d="M2.5 6.2l2.3 2.3 4.7-5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
          : <circle cx="6" cy="6" r="4" stroke="currentColor" strokeWidth="1.25" />}
      </svg>}
    </span>
  );
}
