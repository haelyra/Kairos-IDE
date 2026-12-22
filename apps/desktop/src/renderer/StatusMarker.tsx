// The status marker (AP-D5-6; M15 section 6.2). It records exactly what the
// surface rendered: one status.feedback call carrying the shown StatusView,
// a verdict, an optional corrected state, and an optional note of at most 280
// characters. The record never holds terminal output, prompt text, or
// transcript text. A failed send shows "Mark not saved"; the user may retry.
import { useRef, useState } from "react";
import type { StatusView } from "@kairos/ksp/ksp";
import type { KairosBridge } from "./bridge.js";
import { composing } from "./commands/keyboard.js";
import { Button, Field, Popover, PopoverAnchor, PopoverContent, Select, TextArea } from "./ui/index.js";

export type MarkerSurface = "header" | "sidebar";

/**
 * The popover's labels and the states they record (M15 section 6.2). KAI-105: "Waiting for my input"
 * splits into Idle and Asked me a question. Both record `waiting_input`; the chosen wait reason rides
 * in the note as a `[wait_reason=...]` tag, since `status.feedback` has no reason field.
 */
export const MARKER_OPTIONS = [
  { id: "running", label: "Working", correct: "running" },
  { id: "idle", label: "Idle, ready for my next prompt", correct: "waiting_input", reason: "turn_end" },
  { id: "question", label: "Asked me a question", correct: "waiting_input", reason: "question" },
  { id: "waiting_approval", label: "Waiting for approval", correct: "waiting_approval" },
  { id: "blocked", label: "Blocked", correct: "blocked" },
  { id: "completed", label: "Finished", correct: "completed" },
  { id: "failed", label: "Failed", correct: "failed" },
  { id: "sleeping", label: "Not running", correct: "sleeping" },
  { id: "not_sure", label: "Not sure", correct: "not_sure" },
] as const satisfies readonly { id: string; label: string; correct: string; reason?: "turn_end" | "question" }[];

export type MarkerOption = (typeof MARKER_OPTIONS)[number];

export const MARKER_NOTE_MAX = 280;

/** Whether an option is the status the surface rendered: same state, and for waiting_input the same reason. */
export function isShownOption(option: MarkerOption, shown: StatusView): boolean {
  if (option.correct !== shown.state) return false;
  return !("reason" in option) || option.reason === shown.wait_reason;
}

/** The note sent for an option: a reason option's tag first, then the user's own note, within 280 characters. */
export function markerNote(option: MarkerOption, note: string): string | null {
  const text = note.trim() === "" ? "" : note;
  const tag = "reason" in option ? `[wait_reason=${option.reason}]` : "";
  const joined = tag === "" ? text : text === "" ? tag : `${tag} ${text}`;
  return joined === "" ? null : Array.from(joined).slice(0, MARKER_NOTE_MAX).join("");
}

export type Feedback = {
  agent_id: string;
  verdict: "wrong" | "right";
  correct: string | null;
  note: string | null;
  surface: MarkerSurface;
  shown: StatusView;
};

export async function sendFeedback(bridge: KairosBridge, feedback: Feedback): Promise<void> {
  await bridge.ksp.call("status.feedback", {
    agent_id: feedback.agent_id, verdict: feedback.verdict, correct: feedback.correct,
    note: feedback.note === null ? null : feedback.note.slice(0, MARKER_NOTE_MAX),
    surface: feedback.surface, shown: structuredClone(feedback.shown),
  });
}

type MarkerProps = {
  bridge: KairosBridge;
  agentId: string;
  surface: MarkerSurface;
  /** The StatusView the surface rendered; sent verbatim as `shown`. */
  shown: StatusView;
  onClose: (saved: boolean) => void;
};

/** The marker's form: the state the agent is really in, an optional note, Save. Its own component so tests render it. */
export function StatusMarkerForm(props: MarkerProps) {
  const [selected, setSelected] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState(false);
  const [saving, setSaving] = useState(false);
  const locked = useRef(false);

  const save = async () => {
    const option = MARKER_OPTIONS.find((o) => o.id === selected);
    if (option === undefined || locked.current) return;
    locked.current = true;
    setSaving(true);
    try {
      await sendFeedback(props.bridge, {
        agent_id: props.agentId,
        verdict: "wrong",
        correct: option.correct,
        note: markerNote(option, note),
        surface: props.surface,
        shown: props.shown,
      });
      props.onClose(true);
    } catch {
      locked.current = false;
      setSaving(false);
      setError(true); // "Mark not saved"; the user may retry (M15 section 6.2).
    }
  };

  return (
    // Return saves from the select too (a select does not submit its form).
    <form className="status-marker" onSubmit={(event) => { event.preventDefault(); void save(); }}
      onKeyDown={(event) => { if (event.key === "Enter" && event.target instanceof HTMLSelectElement) { event.preventDefault(); void save(); } }}>
      <Field label="What is the agent doing?">
        {(id) => (
          <Select id={id} value={selected} onChange={(event) => setSelected(event.target.value)}>
            <option value="" disabled>Choose…</option>
            {MARKER_OPTIONS.map((option) => (
              <option key={option.id} value={option.id}>{option.label}{isShownOption(option, props.shown) ? " (shown)" : ""}</option>
            ))}
          </Select>
        )}
      </Field>
      <Field label="Note (optional)">
        {(id) => (
          <TextArea id={id} rows={2} maxLength={MARKER_NOTE_MAX} value={note} onChange={(event) => setNote(event.target.value)}
            onKeyDown={(event) => {
              // Return saves; Shift-Return starts a new line.
              if (event.key === "Enter" && !event.shiftKey && !composing(event.nativeEvent)) {
                event.preventDefault();
                void save();
              }
              event.stopPropagation();
            }} />
        )}
      </Field>
      <div className="status-marker-actions">
        {error ? <span className="status-marker-error" role="alert">Mark not saved</span> : null}
        <Button variant="ghost" onClick={() => props.onClose(false)}>Cancel</Button>
        <Button variant="primary" type="submit" disabled={selected === "" || saving}>Save</Button>
      </div>
    </form>
  );
}

/** What the marker opens against: an element, or a point (a box with no size). */
export type MarkerAnchor = { current: { getBoundingClientRect(): DOMRect } };

/**
 * The marker as a popover, open while mounted. It opens below the point where its parent mounts it
 * (beside the status line, or at the pointer). Escape, Cancel or a click outside closes it.
 * `anchor`: where it opens; without one, under its parent (which is positioned).
 */
export function StatusMarkerPopover({ anchor, ...props }: MarkerProps & { anchor?: MarkerAnchor }) {
  return (
    <Popover open onOpenChange={(open) => { if (!open) props.onClose(false); }}>
      {anchor !== undefined ? <PopoverAnchor virtualRef={anchor} /> : <PopoverAnchor asChild><span className="status-marker-anchor" /></PopoverAnchor>}
      {/* The status that opened it toggles it (its own click closes it), so a press there is not an outside press. */}
      {/* A click in the form is not a click on the row or card that opened it (React passes it up through the portal). */}
      <PopoverContent aria-label="Status marker" align="start" onClick={(e) => e.stopPropagation()}
        onInteractOutside={(e) => { if (e.target instanceof Element && e.target.closest("[data-marker-trigger]") !== null) e.preventDefault(); }}>
        <StatusMarkerForm {...props} />
      </PopoverContent>
    </Popover>
  );
}
