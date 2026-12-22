// A section folded behind one line: "Advanced", "Past reports and logs", an Email setup. A native
// <details>, so it opens with the keyboard and screen readers hear it as expanded or collapsed, with
// a small chevron that turns when it opens instead of the browser's triangle. Pass `open` and
// `onToggle` to control it; otherwise it keeps its own state.
import type { ComponentProps, ReactNode } from "react";
import { cx } from "./cx.js";

export type DisclosureProps = Omit<ComponentProps<"details">, "children"> & {
  /** The line that stays visible and opens the section. */
  summary: ReactNode;
  children: ReactNode;
};

export function Disclosure({ summary, children, className, ...rest }: DisclosureProps) {
  return (
    <details data-slot="disclosure" className={cx("ui-disclosure", className)} {...rest}>
      <summary className="ui-disclosure-summary">{summary}</summary>
      {children}
    </details>
  );
}
