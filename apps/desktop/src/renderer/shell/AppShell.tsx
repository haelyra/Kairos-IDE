// KAI-087 stub: the AppKit-style shell the general UI redesign fills in.
// Regions mirror the Focus Queue layout — task sidebar left, content center,
// inspector right, toolbar on top, status bar at the bottom — while the
// current Sidebar and AgentPane mount unchanged inside their slots. Styling
// lives in shell.css so the CSP's style-src 'self' holds (M13 section 9.1).
import { useEffect, useRef, type ReactNode, type RefObject } from "react";
import { escapeClaimed, LayerAbovePage, layerOpen as layerOpenOnPage } from "../ui/index.js";
import type { QChatDockDrag } from "../qchat/QChatPanel.js";
import { useToolbarFit } from "./toolbar-fit.js";

/** The toolbar row; toolbar-fit.ts keeps it on one line. */
function ToolbarRow(props: { children: ReactNode }) {
  const bar = useRef<HTMLElement | null>(null);
  useToolbarFit(bar);
  return <header ref={bar} className="shell-toolbar">{props.children}</header>;
}

export function AppShell(props: {
  sidebar: ReactNode;
  content: ReactNode;
  toolbar?: ReactNode;
  inspector?: ReactNode;
  statusBar?: ReactNode;
  sidebarVisible?: boolean;
  /** The rail floats over the work (rail-visibility.ts railFloatsIn); Escape or a click outside it calls onDismissSidebar. */
  sidebarFloating?: boolean;
  onDismissSidebar?: () => void;
  /**
   * Whether the floating sidebar stays open on Escape or a press outside, because work in it is not
   * done. The sidebar's owner answers and settles it (QueueRail RailHandle.hold).
   */
  holdSidebar?: (cause: "escape" | "press") => boolean;
  /** The toolbar button that shows and hides the sidebar: a press on it is not outside, and an Escape that closes the floating sidebar gives it the focus. */
  sidebarToggle?: RefObject<HTMLElement | null>;
  /**
   * The walkthrough's callout shows: a dialog that is not modal, which takes Escape and presses
   * before the floating sidebar (pressing its Next leaves the queue open).
   */
  tourOpen?: boolean;
  /** KAI-231: QChat is being dragged; its drop zone shows on the side it can move to. */
  qchatDrag?: QChatDockDrag | null;
}) {
  const { sidebar, content, toolbar, inspector, statusBar, sidebarVisible = true, qchatDrag = null } = props;
  const floating = sidebarVisible && props.sidebarFloating === true;
  const aside = useRef<HTMLElement | null>(null);
  const dismiss = useRef(props.onDismissSidebar);
  const hold = useRef(props.holdSidebar);
  const tour = useRef(props.tourOpen === true);
  useEffect(() => { dismiss.current = props.onDismissSidebar; hold.current = props.holdSidebar; tour.current = props.tourOpen === true; });
  const { sidebarToggle } = props;
  useEffect(() => {
    if (!floating) return;
    // A menu, popover or dialog that is open takes the Escape or the outside click first; so does the tour.
    const layerOpen = () => layerOpenOnPage() || tour.current;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || escapeClaimed(event) || layerOpen()) return;
      // The floating rail is the top layer: Escape closes it and is claimed, so a page under it
      // (Settings opened from the rail's gear) stays until the next Escape.
      const hadFocus = aside.current?.contains(document.activeElement) === true;
      event.preventDefault();
      if (hold.current?.("escape") === true) return;
      // Focus in the rail would fall to the page as it unmounts; the toggle that brings it back takes it.
      dismiss.current?.();
      if (hadFocus) sidebarToggle?.current?.focus();
    };
    const onPointer = (event: PointerEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      if (target === null || aside.current?.contains(target) || sidebarToggle?.current?.contains(target) === true || layerOpen()) return;
      if (hold.current?.("press") === true) return;
      dismiss.current?.();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onPointer, true);
    return () => { window.removeEventListener("keydown", onKey); window.removeEventListener("pointerdown", onPointer, true); };
  }, [floating, sidebarToggle]);
  // Pages under the floating sidebar leave Escape to it (usePageEscape); during the tour, to the tour.
  return (
    <LayerAbovePage.Provider value={floating && props.tourOpen !== true}>
      <div className="shell">
        {sidebarVisible ? <aside ref={aside} className={floating ? "shell-sidebar floating" : "shell-sidebar"}>{sidebar}</aside> : null}
        <div className="shell-main">
          {toolbar !== undefined ? <ToolbarRow>{toolbar}</ToolbarRow> : null}
          <div className="shell-content">{content}</div>
          {statusBar !== undefined ? <footer className="shell-statusbar">{statusBar}</footer> : null}
        </div>
        {inspector !== undefined ? <aside className="shell-inspector">{inspector}</aside> : null}
        {qchatDrag !== null ? (
          <div className={`qchat-dock-zone ${qchatDrag.to}${qchatDrag.over ? " over" : ""}`} aria-hidden="true">
            <span>{qchatDrag.over ? "Release to dock" : "Drag here to dock"} Queue chat on the {qchatDrag.to}</span>
          </div>
        ) : null}
      </div>
    </LayerAbovePage.Provider>
  );
}
