// A short label shown on hover or keyboard focus. Use it for icon-only controls and truncated
// text, never for information a user must read to act.
//
// TooltipProvider goes once at each app root (main.tsx). Under it, moving from one tooltip to the
// next shows the next at once instead of waiting again. A tooltip rendered with no provider above
// it (a test, an entry point that has none) brings its own, so it still works on its own.
import { Slot, Tooltip as RadixTooltip } from "radix-ui";
import { createContext, useContext, useState, type ComponentProps, type ReactElement, type ReactNode } from "react";

const HasProvider = createContext(false);

// Radix marks the Escape that closes a tooltip as handled (preventDefault). A tooltip is not a
// layer the user opened, so that key still belongs to the page under it: escapeClaimed says so.
const tooltipEscapes = new WeakSet<Event>();

/** True when something the user opened (a menu, a dialog, a popover) took this Escape; a tooltip closing does not count. */
export function escapeClaimed(event: Event): boolean {
  return event.defaultPrevented && !tooltipEscapes.has(event);
}

const DELAY_MS = 500;
const SKIP_DELAY_MS = 300;

/** The app-wide tooltip timing. Render it once, around the app. */
export function TooltipProvider(props: { children: ReactNode }) {
  return (
    <RadixTooltip.Provider delayDuration={DELAY_MS} skipDelayDuration={SKIP_DELAY_MS}>
      <HasProvider.Provider value={true}>{props.children}</HasProvider.Provider>
    </RadixTooltip.Provider>
  );
}

export type TooltipProps = Omit<ComponentProps<"button">, "content" | "children"> & {
  content: ReactNode;
  /** One element; it receives the trigger's props, so it must pass them on (a native element or a component that spreads props). */
  children: ReactElement;
  side?: "top" | "bottom" | "left" | "right";
  disabled?: boolean;
  /** Keeps the tooltip closed without changing the tree (so the trigger keeps focus), such as while
   *  the trigger's own menu is open or has just returned focus to it. */
  suppressed?: boolean;
};

/**
 * Any other props (from a Radix trigger that wraps this one with `asChild`, such as a menu's) pass
 * on to the child element, so a tooltip can sit inside another trigger and that trigger's
 * attributes win (a menu trigger keeps its own data-state).
 */
export function Tooltip({ content, children, side, disabled, suppressed, ...triggerProps }: TooltipProps) {
  const hasProvider = useContext(HasProvider);
  const [open, setOpen] = useState(false);
  const quiet = suppressed === true;
  // While suppressed, Radix never reports the close, so a tooltip shown before would come back on its
  // own: suppressing closes it (state adjusted during render, as React advises, not in an effect).
  const [wasQuiet, setWasQuiet] = useState(quiet);
  if (quiet !== wasQuiet) {
    setWasQuiet(quiet);
    if (quiet) setOpen(false);
  }
  if (disabled === true || content === null || content === undefined || content === "") return <Slot.Root {...triggerProps}>{children}</Slot.Root>;
  const tooltip = (
    <RadixTooltip.Root open={open && !quiet} onOpenChange={(next) => setOpen(next && !quiet)}>
      <RadixTooltip.Trigger asChild {...triggerProps}>{children}</RadixTooltip.Trigger>
      <RadixTooltip.Portal>
        <RadixTooltip.Content data-slot="tooltip" className="ui-tooltip" side={side ?? "bottom"} sideOffset={6} collisionPadding={8} onEscapeKeyDown={(e) => { tooltipEscapes.add(e); }}>
          {content}
        </RadixTooltip.Content>
      </RadixTooltip.Portal>
    </RadixTooltip.Root>
  );
  return hasProvider ? tooltip : <TooltipProvider>{tooltip}</TooltipProvider>;
}
