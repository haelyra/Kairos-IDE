// KAI-087 stub: the AppKit-style shell the general UI redesign fills in.
// Regions mirror the Focus Queue layout — task sidebar left, content center,
// inspector right, toolbar on top, status bar at the bottom — while the
// current Sidebar and AgentPane mount unchanged inside their slots. Styling
// lives in shell.css so the CSP's style-src 'self' holds (M13 section 9.1).
import { useEffect, useRef, type ReactNode } from "react";
import { escapeClaimed, layerOpen as layerOpenOnPage } from "../ui/index.js";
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
  /** KAI-231: QChat is being dragged; its drop zone shows on the side it can move to. */
  qchatDrag?: QChatDockDrag | null;
}) {
  const { sidebar, content, toolbar, inspector, statusBar, sidebarVisible = true, qchatDrag = null } = props;
  const floating = sidebarVisible && props.sidebarFloating === true;
  const aside = useRef<HTMLElement | null>(null);
  const dismiss = useRef(props.onDismissSidebar);
  useEffect(() => { dismiss.current = props.onDismissSidebar; });
  useEffect(() => {
    if (!floating) return;
    // A menu, popover or dialog that is open takes the Escape or the outside click first. The tour's
    // callout (a dialog that is not modal) counts too: pressing its Next leaves the queue open.
    const layerOpen = () => layerOpenOnPage() || document.querySelector("[role=dialog]") !== null;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || escapeClaimed(event) || layerOpen()) return;
      // The floating rail is the top layer: Escape closes it and is claimed, so a page under it
      // (Settings opened from the rail's gear) stays until the next Escape.
      const hadFocus = aside.current?.contains(document.activeElement) === true;
      event.preventDefault();
      // An open summary editor holds the rail: Escape goes back to it (Escape there cancels the edit).
      const summary = aside.current?.querySelector<HTMLElement>(".fq-summary-edit textarea");
      if (summary != null) { summary.focus(); return; }
      // Focus in the rail would fall to the page as it unmounts; the toggle that brings it back takes it.
      dismiss.current?.();
      if (hadFocus) document.querySelector<HTMLElement>("[data-rail-toggle]")?.focus();
    };
    const onPointer = (event: PointerEvent) => {
      const target = event.target instanceof Element ? event.target : null;
      if (target === null || aside.current?.contains(target) || target.closest("[data-rail-toggle]") !== null || layerOpen()) return;
      // A press outside while a task's title or an agent's name is being edited ends the edit (it saves
      // on blur) and leaves the rail open; the next press closes it. An open summary editor keeps the
      // rail until its Save or Cancel, so its text is never dropped. (Queue chat saves its draft as it
      // is typed, so its field does not hold the rail.)
      const active = document.activeElement;
      if (active instanceof HTMLElement && aside.current?.contains(active) === true && active.matches(".fq-title-input, .fq-agent-input")) { active.blur(); return; }
      if (aside.current?.querySelector(".fq-summary-edit") != null) return;
      dismiss.current?.();
    };
    window.addEventListener("keydown", onKey);
    window.addEventListener("pointerdown", onPointer, true);
    return () => { window.removeEventListener("keydown", onKey); window.removeEventListener("pointerdown", onPointer, true); };
  }, [floating]);
  return (
    <div className="shell">
      {sidebarVisible ? <aside ref={aside} className={floating ? "shell-sidebar floating" : "shell-sidebar"} {...(floating ? { "data-floating-layer": "" } : {})}>{sidebar}</aside> : null}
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
  );
}
