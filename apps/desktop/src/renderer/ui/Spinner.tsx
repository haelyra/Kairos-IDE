// The one loading indicator: a small ring that turns while something is in progress. Give it a
// `label` when nothing else on screen says what is loading; next to text ("Saving…") it is
// decorative. It inherits the text color, so it sits inside buttons and status lines.
import { cx } from "./cx.js";

export type SpinnerProps = { /** Read by screen readers; omit when adjacent text says what is loading. */ label?: string; size?: "sm" | "md"; className?: string };

export function Spinner({ label, size = "sm", className }: SpinnerProps) {
  return (
    <span data-slot="spinner" className={cx("ui-spinner", `ui-spinner-${size}`, className)}
      {...(label !== undefined ? { role: "img", "aria-label": label } : { "aria-hidden": true })} />
  );
}
