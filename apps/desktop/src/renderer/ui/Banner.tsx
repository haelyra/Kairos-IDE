// A message across the top of a surface: "Coordinator unavailable", "Live updates paused", a
// restored layout. One layout for every banner, so none is assembled from inline pieces:
//
//   [dot]  Message text that may wrap; wrapped lines line up    [Action]
//          with the first line, not with the dot.
//
// The dot sits on the first line and carries the tone (warning, danger); a neutral note has no
// dot. Actions follow the text on its line when there is room and move under the text, aligned
// with it, when there is not.
import type { ComponentProps, ReactNode } from "react";
import { StatusDot, type Tone } from "./Badge.js";
import { cx } from "./cx.js";

export type BannerProps = Omit<ComponentProps<"div">, "children"> & {
  /** warning or danger show a dot; leave it out for a neutral note. */
  tone?: Exclude<Tone, "neutral">;
  /** Buttons for the message (Retry, Dismiss, Acknowledge). */
  actions?: ReactNode;
  children: ReactNode;
};

export function Banner({ tone, actions, className, children, ...rest }: BannerProps) {
  return (
    <div data-slot="banner" data-tone={tone ?? "neutral"} className={cx("ui-banner", className)} {...rest}>
      {tone !== undefined ? <StatusDot tone={tone} /> : null}
      <div className="ui-banner-body">
        <div className="ui-banner-text">{children}</div>
        {actions !== undefined && actions !== null ? <div className="ui-banner-actions">{actions}</div> : null}
      </div>
    </div>
  );
}
