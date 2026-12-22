// The frame of the app's sheets: New task, New agent, New project and Add repository (Sheets.tsx),
// Create a project (ProjectWizard.tsx), the development process sheets (development/queue-hooks.tsx)
// and the Devices and sync sheets (devices-sync/sheets.tsx).
//
// A sheet is a ui/Dialog that is open while it is mounted: its owner closes it by unmounting it,
// and Escape calls `onClose`. A launch closes it a frame before that (`open`, Sheets.tsx useLeave). A click outside does nothing, so it cannot discard a form. `.fq-sheet` scopes the form styles in queue.css
// and is what the walkthrough spotlights (walkthrough/steps.ts SHEET_SELECTOR). The dialog renders
// in a portal, which server rendering skips, so each sheet keeps its contents in a separate
// component that tests render directly.
import type { ReactNode } from "react";
import { cx, Dialog } from "../ui/index.js";

export function Sheet(props: { title: string; onClose: () => void; children: ReactNode; wide?: boolean; className?: string; open?: boolean }) {
  return (
    <Dialog open={props.open ?? true} onClose={props.onClose} title={props.title} size={props.wide === true ? "lg" : "md"} className={cx("fq-sheet", props.className)} dismissOnOutsideClick={false}>
      {props.children}
    </Dialog>
  );
}
