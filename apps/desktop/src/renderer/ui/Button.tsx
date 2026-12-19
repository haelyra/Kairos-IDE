// Buttons. Pick the variant by weight, not by color:
//   primary    the one main action of a view or dialog (at most one per view)
//   secondary  other actions that need a visible boundary
//   ghost      toolbar and inline actions; the default for icon buttons
//   danger     destructive actions, usually only inside a confirmation
//   link       an inline action inside a sentence or a message ("Dismiss", "Retry")
// `className` is for layout (margins, alignment) only; never restyle a button with it.
import type { ComponentProps, ReactNode } from "react";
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

export function Button({ variant = "secondary", size = "md", icon, trailing, tooltip, tooltipSuppressed, flush, className, children, type = "button", ...rest }: ButtonProps) {
  const button = (
    <button data-slot="button" data-variant={variant} data-size={size} {...(flush === true ? { "data-flush": "" } : {})} type={type} className={cx("ui-button", `ui-button-${variant}`, `ui-size-${size}`, className)} {...rest}>
      {icon}
      {children !== undefined && children !== null ? <span className="ui-button-label">{children}</span> : null}
      {trailing}
    </button>
  );
  return tooltip !== undefined ? <Tooltip content={tooltip} suppressed={tooltipSuppressed === true}>{button}</Tooltip> : button;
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

export function IconButton({ label, tooltip, icon, variant = "ghost", size = "md", pressed, className, type = "button", ...rest }: IconButtonProps) {
  return (
    <Tooltip content={tooltip ?? label}>
      {/* A tooltip that only repeats the name describes nothing: without this, Radix points
          aria-describedby at it and a screen reader reads "Settings, button, Settings". */}
      <button data-slot="icon-button" data-variant={variant} data-size={size} type={type} aria-label={label} {...(pressed !== undefined ? { "aria-pressed": pressed } : {})}
        {...(tooltip === undefined || tooltip === label ? { "aria-describedby": undefined } : {})}
        className={cx("ui-button", "ui-icon-button", `ui-button-${variant}`, `ui-size-${size}`, className)} {...rest}>
        {icon}
      </button>
    </Tooltip>
  );
}
