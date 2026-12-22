// A small set of mutually exclusive views or modes (Focus / Completed, Light / Dark).
// Use it for 2 to 4 short options; more belong in a menu. On Radix ToggleGroup: arrow keys move
// between options, and picking the current option again keeps it (never none).
import { ToggleGroup } from "radix-ui";
import type { ReactNode, Ref } from "react";
import { VisuallyHidden, type Tone } from "./Badge.js";
import { cx } from "./cx.js";

export type SegmentedOption<T extends string> = {
  value: T;
  label: ReactNode;
  /** A number after the label (how many items the view holds). */
  count?: number;
  /** What a screen reader reads in place of the bare count ("2 waiting on you"). */
  countLabel?: string;
  /** Colors the count when it asks for attention (warning: waiting on the user). */
  countTone?: Tone;
  title?: string;
  disabled?: boolean;
};

export type SegmentedControlProps<T extends string> = {
  value: T;
  onValueChange: (value: T) => void;
  options: readonly SegmentedOption<T>[];
  /** What the options choose between ("Theme", "Tasks"). */
  ariaLabel: string;
  /** A click on the option already chosen. The mode switcher uses it to leave Settings or a board. */
  onReselect?: () => void;
  size?: "sm" | "md";
  /** Turns off every option. */
  disabled?: boolean;
  className?: string;
  ref?: Ref<HTMLDivElement>;
};

export function SegmentedControl<T extends string>({ ref, ...props }: SegmentedControlProps<T>) {
  return (
    <ToggleGroup.Root ref={ref} data-slot="segmented-control" type="single" value={props.value} aria-label={props.ariaLabel} disabled={props.disabled === true} className={cx("ui-segmented", `ui-size-${props.size ?? "md"}`, props.className)}
      // Radix reports a click on the current option as "", which changes nothing unless onReselect asks.
      onValueChange={(next) => { if (next !== "") props.onValueChange(next as T); else props.onReselect?.(); }}>
      {props.options.map((option) => (
        <ToggleGroup.Item key={option.value} value={option.value} className="ui-segmented-item" disabled={option.disabled === true} {...(option.title !== undefined ? { title: option.title } : {})}>
          {/* A text label in its own box, so a squeezed control ellipsizes it instead of overflowing. */}
          {typeof option.label === "string" ? <span className="ui-segmented-label">{option.label}</span> : option.label}
          {option.count !== undefined ? (
            <span className={cx("ui-segmented-count", option.countTone !== undefined && option.countTone !== "neutral" && `ui-tone-${option.countTone}`)}
              {...(option.countLabel !== undefined ? { "aria-hidden": true } : {})}>{option.count}</span>
          ) : null}
          {option.count !== undefined && option.countLabel !== undefined ? <VisuallyHidden>{option.countLabel}</VisuallyHidden> : null}
        </ToggleGroup.Item>
      ))}
    </ToggleGroup.Root>
  );
}
