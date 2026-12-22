// Small status labels. A tone names a meaning (info, success, warning, danger, review), never a
// color; neutral is the default. Use a dot for state that changes (running, needs you): the dot
// carries the tone and the text stays muted. Without a dot, a toned badge shows its text in the
// tone's color on the tone's tint, for a fixed attribute (a priority, a failure).
//
// A badge is a span, so screen readers ignore an aria-label on it. When the visible text is not
// enough on its own (a bare count), pass `label`: it is read in place of the visible text.
import type { ComponentProps } from "react";
import { cx } from "./cx.js";

export type Tone = "neutral" | "info" | "success" | "warning" | "danger" | "review";

export type BadgeProps = ComponentProps<"span"> & {
  tone?: Tone;
  dot?: boolean;
  /** What a screen reader reads instead of the visible text ("3 need you" for "3"). */
  label?: string;
};

export function Badge({ tone = "neutral", dot, label, className, children, ...rest }: BadgeProps) {
  const soft = tone !== "neutral" && dot !== true;
  return (
    <span data-slot="badge" data-tone={tone} className={cx("ui-badge", `ui-tone-${tone}`, soft && "ui-badge-soft", className)} {...rest}>
      {dot === true ? <span className="ui-dot" aria-hidden="true" /> : null}
      {label !== undefined ? <><span aria-hidden="true">{children}</span><VisuallyHidden>{label}</VisuallyHidden></> : children}
    </span>
  );
}

export type StatusDotProps = { tone: Tone; /** Read by screen readers; without it the dot is decorative. */ label?: string; className?: string };

export function StatusDot({ tone, label, className }: StatusDotProps) {
  return <span data-slot="status-dot" data-tone={tone} className={cx("ui-dot", `ui-tone-${tone}`, className)} {...(label !== undefined ? { role: "img", "aria-label": label } : { "aria-hidden": true })} />;
}

export type KbdProps = ComponentProps<"kbd">;

export function Kbd({ className, ...rest }: KbdProps) {
  return <kbd data-slot="kbd" translate="no" className={cx("ui-kbd", className)} {...rest} />;
}

export type VisuallyHiddenProps = ComponentProps<"span">;

/** Text for screen readers only: it takes no space on screen. */
export function VisuallyHidden({ className, ...rest }: VisuallyHiddenProps) {
  return <span data-slot="visually-hidden" className={cx("ui-visually-hidden", className)} {...rest} />;
}
