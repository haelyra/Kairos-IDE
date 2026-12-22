// Whether a media query matches, kept current. For layout choices that change state, not only
// styles (a narrow window gives the queue rail and the right column turns). Without matchMedia
// (server rendering, tests) it answers false.
import { useCallback, useSyncExternalStore } from "react";

export function useMediaQuery(query: string): boolean {
  const subscribe = useCallback((notify: () => void) => {
    const list = globalThis.matchMedia?.(query);
    list?.addEventListener("change", notify);
    return () => list?.removeEventListener("change", notify);
  }, [query]);
  return useSyncExternalStore(subscribe, () => globalThis.matchMedia?.(query).matches === true, () => false);
}
