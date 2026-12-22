/// <reference types="vite/client" />
// The M14 workbench as the app's content slot: WorkbenchHost (Dockview) with
// the panel registry, bound to the controller. Plus the toolbar's work-mode
// switcher. The controller outlives Dockview remounts; this component only
// attaches and detaches it.
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { WorkbenchHost } from "../workbench-host/WorkbenchHost.js";
import type { ControllerSnapshot, WorkbenchController, WorkbenchSurface } from "./controller.js";
import type { WorkMode } from "./intents.js";
import { MODE_LABELS } from "./modes.js";
import { PANEL_COMPONENTS } from "./PanelViews.js";
import { WORK_MODES } from "./layout.js";
import { useWorkbenchServices } from "./services.js";
import { useFileDropZone } from "../file-drop/useFileDrop.js"; // KAI-174
import type { DroppedFile } from "../bridge.js";
import { Badge, Banner, Button, MenuButton, SegmentedControl } from "../ui/index.js";
import { ChevronDownIcon, PanelLeftCloseIcon, PanelLeftOpenIcon } from "lucide-react";

/** KAI-174: at most this many files of one drop open in Review or Prototype; the rest are named in a note. */
export const REVIEW_DROP_MAX = 8;

/**
 * KAI-174: opens a drop's files as tabs in the mode's file column (the last one in front) and
 * returns the note to show for what did not open: folders, missing files, files past the limit.
 */
export function openDroppedFiles(files: readonly DroppedFile[], open: (path: string, title: string) => void): string | null {
  const viewable = files.filter((f) => f.kind === "file");
  const shown = viewable.slice(0, REVIEW_DROP_MAX);
  for (const file of shown) open(file.path, file.name);
  const skipped = files.length - viewable.length;
  const extra = viewable.length - shown.length;
  const parts: string[] = [];
  if (skipped > 0) parts.push(`${skipped === 1 ? "A folder or missing file" : `${skipped} folders or missing files`} cannot be viewed; drop files instead.`);
  if (extra > 0) parts.push(`Opened the first ${REVIEW_DROP_MAX} files; ${extra} more were not opened.`);
  return parts.length === 0 ? null : parts.join(" ");
}

export function useControllerSnapshot(controller: WorkbenchController): ControllerSnapshot {
  const subscribe = useCallback((notify: () => void) => controller.subscribe(() => notify()), [controller]);
  return useSyncExternalStore(subscribe, () => controller.current, () => controller.current);
}

/**
 * KAI-304: the button that shows and hides Prototype's worktree tree, named for what it does now. It
 * sits before the tabs of the leftmost group, over the tree or where the tree comes back, so it
 * stays in the same corner whatever tab is in front.
 */
export function WorktreeToggle(props: { open: boolean; onToggle: () => void }) {
  return (
    <Button size="sm" variant="ghost" className="wb-worktree-toggle" aria-expanded={props.open} icon={props.open ? <PanelLeftCloseIcon /> : <PanelLeftOpenIcon />}
      onClick={props.onToggle}>
      {props.open ? "Hide worktree" : "Show worktree"}
    </Button>
  );
}

function WorktreeHeader(props: { panelIds: readonly string[] }) {
  const { controller } = useWorkbenchServices();
  const { worktreeOpen, worktreeToggleAt } = useControllerSnapshot(controller);
  if (worktreeToggleAt === null || !props.panelIds.includes(worktreeToggleAt)) return null;
  const toggle = () => {
    controller.toggleWorktree();
    // The button moves to the other group; the keyboard goes with it.
    requestAnimationFrame(() => document.querySelector<HTMLElement>(".wb-worktree-toggle")?.focus());
  };
  return <WorktreeToggle open={worktreeOpen} onToggle={toggle} />;
}

export function Workbench(props: { controller: WorkbenchController }) {
  const { controller } = props;
  const onReady = useCallback((surface: WorkbenchSurface) => {
    // Probe builds only: drivers open and close panels through the same intents the rail uses.
    if (import.meta.env.VITE_KAIROS_PROBE === "1") (globalThis as { __kairosWorkbench?: WorkbenchController }).__kairosWorkbench = controller;
    controller.attach(surface);
  }, [controller]);
  useEffect(() => {
    // A hidden or closing window writes its pending layout now.
    const flush = () => controller.flush();
    const onVisibility = () => { if (document.visibilityState === "hidden") flush(); };
    window.addEventListener("pagehide", flush);
    document.addEventListener("visibilitychange", onVisibility);
    return () => {
      window.removeEventListener("pagehide", flush);
      document.removeEventListener("visibilitychange", onVisibility);
      controller.detach();
    };
  }, [controller]);
  const snapshot = useControllerSnapshot(controller);
  // KAI-174: a file dropped on the workbench opens in Review's file column, or as a tab beside
  // Prototype's canvas, rendered, and saves in place when edited. A terminal inside it is its own
  // zone and takes the drop first (it pastes the path).
  const wb = useRef<HTMLDivElement | null>(null);
  const [dropNote, setDropNote] = useState<string | null>(null);
  useFileDropZone(wb, snapshot.mode === "supervise" ? null : {
    label: `Open in ${MODE_LABELS[snapshot.mode]}`,
    onDrop: (files) => setDropNote(openDroppedFiles(files, (path, title) => controller.openDocument({ kind: "dropped" }, path, title))),
  });
  // KAI-123: the mode class lets Supervise hide Dockview's tab strip; its one panel draws its own tabs.
  return (
    <div ref={wb} className={`wb mode-${snapshot.mode}`}>
      {snapshot.restoreNote !== null ? (
        <Banner className="wb-banner" role="status" actions={<Button variant="link" onClick={() => controller.dismissRestoreNote()}>Dismiss</Button>}>
          {snapshot.restoreNote}
        </Banner>
      ) : null}
      {dropNote !== null ? (
        <Banner className="wb-banner" role="status" actions={<Button variant="link" onClick={() => setDropNote(null)}>Dismiss</Button>}>
          {dropNote}
        </Banner>
      ) : null}
      <div className="wb-host">
        <WorkbenchHost components={PANEL_COMPONENTS} onReady={onReady} header={WorktreeHeader} />
      </div>
    </div>
  );
}

/**
 * Supervise and Review always show. Prototype shows only while it is the mode (an agent's mockup
 * opens it) or while the project has a canvas: most work never makes one.
 */
export function ModeSwitcher(props: { mode: WorkMode; onMode: (mode: WorkMode) => void; badges?: Partial<Record<WorkMode, number>>; prototype?: boolean }) {
  const shown = WORK_MODES.filter((mode) => mode !== "prototype" || props.prototype === true || props.mode === "prototype");
  const options = shown.map((mode) => {
    const waiting = props.badges?.[mode] ?? 0;
    return { value: mode, label: MODE_LABELS[mode], ...(waiting > 0 ? { count: waiting, countLabel: `${waiting} waiting on you`, countTone: "warning" as const } : {}) };
  });
  const waiting = shown.reduce((n, mode) => n + (props.badges?.[mode] ?? 0), 0);
  // A choice in the menu can make room for the switch, which then replaces the menu: the chosen mode takes the focus.
  const switcher = useRef<HTMLDivElement>(null);
  const focusSwitcher = () => switcher.current?.querySelector<HTMLElement>("[data-state=on]")?.focus({ preventScroll: true });
  return (
    <>
      <SegmentedControl ref={switcher} className="wb-mode-switcher" ariaLabel="Work mode" value={props.mode} onValueChange={props.onMode} onReselect={() => props.onMode(props.mode)} options={options} />
      {/* KAI-240: the same choice as one menu button, for a bar too narrow for the switch (toolbar-fit.ts). */}
      <MenuButton className="wb-mode-menu" variant="ghost" size="sm" align="end" onTriggerHidden={focusSwitcher} ariaLabel={`Work mode: ${MODE_LABELS[props.mode]}`}
        label={<>
          <span className="ui-button-label">{MODE_LABELS[props.mode]}</span>
          {waiting > 0 ? <Badge tone="warning" label={`${waiting} waiting on you`}>{waiting}</Badge> : null}
          <ChevronDownIcon size={12} aria-hidden />
        </>}
        items={shown.map((mode) => {
          const badge = props.badges?.[mode] ?? 0;
          return { kind: "radio" as const, group: "mode", label: MODE_LABELS[mode], checked: mode === props.mode, onSelect: () => props.onMode(mode), ...(badge > 0 ? { hint: `${badge} waiting` } : {}) };
        })} />
    </>
  );
}
