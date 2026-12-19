// Whether an element is narrower than a width, kept current with a ResizeObserver. For a choice CSS
// cannot make: a narrow diff panel shows the unified view instead of two unreadable columns. Before
// the first measurement (and in server rendering) it answers false.
import { useLayoutEffect, useState, type RefObject } from "react";

export function useWidthBelow(ref: RefObject<HTMLElement | null>, px: number): boolean {
  const [below, setBelow] = useState(false);
  useLayoutEffect(() => {
    const el = ref.current;
    if (el === null) return;
    // A hidden panel (Dockview detaches it) measures 0: that is not a width, so the last one stays.
    const update = () => {
      const width = el.getBoundingClientRect().width;
      if (el.isConnected && width > 0) setBelow(width < px);
    };
    update();
    const observer = new ResizeObserver(update);
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref, px]);
  return below;
}
