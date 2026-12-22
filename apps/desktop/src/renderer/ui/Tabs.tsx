// Tabs: views of one area, one shown at a time (Settings' sections, chat tabs, pages of a grid).
// On Radix Tabs: the strip is one Tab stop, arrow keys move between tabs (Home and End go to the
// ends), and each tab names the panel it controls. Two to four modes of one view with no panel
// of their own are a SegmentedControl instead.
//
//   <Tabs value onValueChange>   holds the chosen tab; always controlled
//     <TabList aria-label>       the strip
//       <Tab value>              one tab
//     <TabPanel value>           the chosen tab's content; only the chosen panel mounts
//
// Tabs that all show one shared region (the pages of one grid) render no TabPanel; give each
// Tab that region's id as `aria-controls`. A tab with a close button puts the Tab and an
// IconButton side by side in an element inside TabList: a button inside a Tab is not allowed.
// `activationMode="manual"` (Enter or Space picks the focused tab) suits tabs that take a
// moment to show, such as ones that load from kairosd.
import { Tabs as TabsPrimitive } from "radix-ui";
import { Children, createContext, useContext, useLayoutEffect, useRef, type ComponentProps } from "react";
import { cx } from "./cx.js";

const TabsState = createContext<{ value: string; select: (value: string) => void }>({ value: "", select: () => undefined });

export type TabsProps = Omit<ComponentProps<typeof TabsPrimitive.Root>, "value" | "defaultValue" | "onValueChange"> & {
  value: string;
  onValueChange: (value: string) => void;
};

export function Tabs({ className, onValueChange, ...props }: TabsProps) {
  // A click focuses its tab, which Radix's automatic activation already picks, and then picks it
  // itself: within that one event the change reaches the caller once. The mark clears after the
  // event, so a pick the caller refused (Queue chat while a send is pending) can be made again.
  const picking = useRef<string | null>(null);
  const change = (next: string) => {
    if (next === props.value || next === picking.current) return;
    picking.current = next;
    queueMicrotask(() => { picking.current = null; });
    onValueChange(next);
  };
  return (
    <TabsState.Provider value={{ value: props.value, select: change }}>
      <TabsPrimitive.Root data-slot="tabs" className={cx("ui-tabs", className)} onValueChange={change} {...props} />
    </TabsState.Provider>
  );
}

export type TabListProps = Omit<ComponentProps<typeof TabsPrimitive.List>, "ref">;

/** How much of the next tab stays in view beside the chosen one, so a strip that scrolls looks like it does. */
const NEXT_TAB_PX = 24;

/** With more tabs than fit, the feature's CSS lets the strip scroll (`overflow-x: auto`), and the chosen tab stays in view. */
export function TabList({ className, ...props }: TabListProps) {
  const { value } = useContext(TabsState);
  const list = useRef<HTMLDivElement>(null);
  const count = Children.count(props.children);
  useLayoutEffect(() => {
    const strip = list.current;
    if (strip === null) return;
    const keepInView = () => {
      const tab = strip.querySelector("[data-slot='tab'][aria-selected='true']");
      if (tab === null) return;
      // Only the strip moves: scrollIntoView could also scroll the page around it.
      const [outer, inner] = [strip.getBoundingClientRect(), tab.getBoundingClientRect()];
      if (inner.left < outer.left) strip.scrollLeft -= outer.left - inner.left + NEXT_TAB_PX;
      else if (inner.right > outer.right) strip.scrollLeft += inner.right - outer.right + NEXT_TAB_PX;
    };
    keepInView();
    // A strip that gets narrower (the window, a scrollbar beside it) can cut the tab off again.
    const resized = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(keepInView);
    resized?.observe(strip);
    return () => resized?.disconnect();
  }, [value, count]);
  return <TabsPrimitive.List ref={list} data-slot="tab-list" className={cx("ui-tab-list", className)} {...props} />;
}

export type TabProps = ComponentProps<typeof TabsPrimitive.Trigger>;

export function Tab({ className, value, disabled, onMouseDown, onKeyDown, onClick, ...props }: TabProps) {
  const { select } = useContext(TabsState);
  return (
    <TabsPrimitive.Trigger data-slot="tab" className={cx("ui-tab", className)} value={value} disabled={disabled} {...props}
      // Radix picks a tab on mousedown; here a click picks it, like any button, so a click with
      // no mousedown before it (a script's, an assistive tool's) works too.
      onMouseDown={(e) => { onMouseDown?.(e); if (e.button === 0) e.preventDefault(); }}
      onClick={(e) => {
        onClick?.(e);
        if (e.defaultPrevented || disabled === true) return;
        if (document.activeElement !== e.currentTarget) e.currentTarget.focus();
        select(value);
      }}
      // Enter and Space pick the tab here, and the click they would send does not follow.
      onKeyDown={(e) => {
        onKeyDown?.(e);
        if (e.defaultPrevented || (e.key !== "Enter" && e.key !== " ")) return;
        e.preventDefault();
        if (disabled !== true) select(value);
      }} />
  );
}

export type TabPanelProps = ComponentProps<typeof TabsPrimitive.Content>;

export function TabPanel({ className, ...props }: TabPanelProps) {
  return <TabsPrimitive.Content data-slot="tab-panel" className={cx("ui-tab-panel", className)} {...props} />;
}
