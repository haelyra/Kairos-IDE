// A floating panel beside the control that opened it (a card of details, a small form, a search).
// Radix places it, flips it when it would leave the window, and closes it on Escape or a press
// outside; with a PopoverTrigger, focus returns to the trigger. Use MenuButton for a list of
// actions and Dialog for a task that blocks the rest of the window.
//
// The panel is positioned next to its PopoverTrigger, or next to a PopoverAnchor when there is one
// (a wrapper around several controls, or `virtualRef` for an element another component renders).
// The content renders in a portal, which server rendering skips: keep what it shows in its own
// component so tests can render that directly.
import { Popover as P } from "radix-ui";
import type { ComponentProps } from "react";
import { cx } from "./cx.js";

export const Popover = P.Root;
export const PopoverTrigger = P.Trigger;
export const PopoverAnchor = P.Anchor;

export type PopoverContentProps = ComponentProps<typeof P.Content>;

/** The panel. Give it an `aria-label`; `className` sets its width and inner layout. */
export function PopoverContent({ className, sideOffset = 4, collisionPadding = 8, ...rest }: PopoverContentProps) {
  return (
    <P.Portal>
      {/* Portaled, but React passes its events up: a right-click in it (a field's Cut and Paste) must not
          reach a context-menu area around the element it opened from. */}
      <P.Content data-slot="popover" className={cx("ui-popover", className)} sideOffset={sideOffset} collisionPadding={collisionPadding} {...rest}
        onContextMenu={(event) => { rest.onContextMenu?.(event); event.stopPropagation(); }} />
    </P.Portal>
  );
}
