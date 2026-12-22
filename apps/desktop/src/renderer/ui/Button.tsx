// Buttons. Pick the variant by weight, not by color:
//   primary    the one main action of a view or dialog (at most one per view)
//   secondary  other actions that need a visible boundary
//   ghost      toolbar and inline actions; the default for icon buttons
//   danger     destructive actions, usually only inside a confirmation
//   link       an inline action inside a sentence or a message ("Dismiss", "Retry")
// `className` is for layout (margins, alignment) only; never restyle a button with it.
import type { ComponentProps, MouseEvent, ReactNode } from "react";
import { cx } from "./cx.js";
import { Tooltip } from "./Tooltip.js";

export type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "link";
export type ButtonSize = "sm" | "md";

export type ButtonProps = ComponentProps<"button"> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
  /** An icon before the label. */
  icon?: ReactNode;
  /** An icon or hint after the label (a chevron, a shortcut). */
  trailing?: ReactNode;
  /** Shown on hover and keyboard focus (a shortcut, a longer explanation). `title` still works, as the native tooltip. */
  tooltip?: ReactNode;
  /** Keeps the tooltip closed, such as while a popover the button anchors is open over the same spot. */
  tooltipSuppressed?: boolean;
  /** A ghost button under or beside plain text: its icon or label starts on the text's left edge,
      and its padding and hover background reach into the space before it. */
  flush?: boolean;
};

/**
 * A disabled button gets no pointer or focus events, so its tooltip would never open. With a
 * tooltip it stays hoverable and focusable, says it is disabled with aria-disabled, and swallows
 * clicks (a submit button's included, and before a parent's onClick sees them): the tooltip can
 * say what it is and why it is off. Other handlers (onKeyDown, onPointerDown) still run.
 */
function disabledState(disabled: boolean | undefined, tooltip: boolean, onClick: ComponentProps<"button">["onClick"]) {
  return disabled === true && tooltip
    ? { "aria-disabled": true as const, onClick: (event: MouseEvent<HTMLButtonElement>) => { event.preventDefault(); event.stopPropagation(); } }
    : { disabled, onClick };
}

export function Button({ variant = "secondary", size = "md", icon, trailing, tooltip, tooltipSuppressed, flush, className, children, type = "button", disabled, onClick, ...rest }: ButtonProps) {
  const state = disabledState(disabled, tooltip !== undefined, onClick);
  const button = (
    <button data-slot="button" data-variant={variant} data-size={size} {...(flush === true ? { "data-flush": "" } : {})} type={type} className={cx("ui-button", `ui-button-${variant}`, `ui-size-${size}`, className)} {...state} {...rest}>
      {icon}
      {children !== undefined && children !== null ? <span className="ui-button-label">{children}</span> : null}
      {trailing}
    </button>
  );
  return tooltip !== undefined ? <Tooltip content={tooltip} suppressed={tooltipSuppressed === true}>{button}</Tooltip> : button;
}

/**
 * Words inside running text that open something (a file name in a reply). Unlike a `link` button it
 * wraps with the sentence and keeps its size and weight. A span, because a button is always one
 * box: a long path in it would push the full stop after it onto a line of its own.
 */
export function TextLink({ className, onOpen, ...rest }: Omit<ComponentProps<"span">, "onClick" | "onKeyDown" | "role" | "tabIndex"> & { onOpen: () => void }) {
  return (
    <span data-slot="text-link" role="link" tabIndex={0} className={cx("ui-text-link", className)} onClick={onOpen}
      onKeyDown={(event) => { if (event.key === "Enter") { event.preventDefault(); onOpen(); } }} {...rest} />
  );
}

export type IconButtonProps = Omit<ComponentProps<"button">, "aria-label" | "children"> & {
  /** What the button does, as a short phrase: its accessible name and its tooltip. */
  label: string;
  /** A longer tooltip than the label (a shortcut, a hint); the label stays the accessible name. */
  tooltip?: ReactNode;
  icon: ReactNode;
  variant?: "ghost" | "secondary" | "primary";
  size?: ButtonSize;
  /** For toggles: shows the pressed state. */
  pressed?: boolean;
};

export function IconButton({ label, tooltip, icon, variant = "ghost", size = "md", pressed, className, type = "button", disabled, onClick, ...rest }: IconButtonProps) {
  // Always a tooltip (its name, at least), so a disabled icon button still says what it is.
  const state = disabledState(disabled, true, onClick);
  return (
    <Tooltip content={tooltip ?? label}>
      {/* A tooltip that only repeats the name describes nothing: without this, Radix points
          aria-describedby at it and a screen reader reads "Settings, button, Settings". */}
      <button data-slot="icon-button" data-variant={variant} data-size={size} type={type} aria-label={label} {...(pressed !== undefined ? { "aria-pressed": pressed } : {})}
        {...(tooltip === undefined || tooltip === label ? { "aria-describedby": undefined } : {})}
        className={cx("ui-button", "ui-icon-button", `ui-button-${variant}`, `ui-size-${size}`, className)} {...state} {...rest}>
        {icon}
      </button>
    </Tooltip>
  );
}
