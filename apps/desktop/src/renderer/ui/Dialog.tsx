// A modal dialog, on Radix: focus moves in and is trapped, Escape and an outside click close it,
// and focus returns to what opened it. A press inside a `data-above-dialogs` element (the
// walkthrough's callout) does not count as outside. Every dialog has a title. Put actions in `footer`, the
// primary one last, or keep them inside a form in `children`, in a FormActions row, so Return submits
// it; that row stays on the dialog's bottom edge while the form scrolls, as the footer does.
//
// The dialog renders in a portal on <body>, which server rendering skips. Keep a dialog's contents
// in their own component (a form, a body) so tests can render that component directly.
import { Dialog as RadixDialog } from "radix-ui";
import { useLayoutEffect, useRef, type ReactNode } from "react";
import { cx } from "./cx.js";
import { menuTrigger } from "./focus-return.js";

export type DialogProps = {
  /** Defaults to true: most dialogs render only while open. */
  open?: boolean;
  /** Escape, an outside click (unless dismissOnOutsideClick is false), or a button in the footer. */
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  children?: ReactNode;
  footer?: ReactNode;
  size?: "sm" | "md" | "lg";
  className?: string;
  /** Keeps the dialog open on an outside click (a form with unsaved input). Escape still closes it. */
  dismissOnOutsideClick?: boolean;
};


/**
 * A form's action row: Cancel, then the primary action last. Inside a dialog it stays on the
 * dialog's bottom edge while a long form (New task with Options open) scrolls under it.
 */
export function FormActions(props: { children: ReactNode; className?: string }) {
  return <div data-slot="form-actions" className={cx("ui-form-actions", props.className)}>{props.children}</div>;
}

export function Dialog(props: DialogProps) {
  const open = props.open ?? true;
  // Radix returns focus only to its own Trigger, which these dialogs (opened from menus, shortcuts
  // and the palette) do not use, so the dialog keeps what had focus when it opened. A layout
  // effect runs before Radix's focus scope moves focus inside.
  const opener = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    if (!open) return;
    const active = document.activeElement;
    opener.current = active instanceof HTMLElement && active !== document.body ? menuTrigger(active) : null;
  }, [open]);
  // Radix does not set aria-modal. It is set here for assistive tech, and because the app's
  // keyboard shortcuts pause while a `[aria-modal="true"]` element is open (commands/focus.ts).
  return (
    <RadixDialog.Root open={open} onOpenChange={(next) => { if (!next) props.onClose(); }}>
      <RadixDialog.Portal>
        <RadixDialog.Overlay className="ui-dialog-overlay" />
        <RadixDialog.Content data-slot="dialog" className={cx("ui-dialog", `ui-dialog-${props.size ?? "md"}`, props.className)} aria-modal="true"
          {...(props.description === undefined ? { "aria-describedby": undefined } : {})}
          onCloseAutoFocus={(event) => {
            event.preventDefault();
            const target = opener.current;
            opener.current = null;
            // Another dialog that opened as this one closed keeps the keyboard.
            if (target?.isConnected === true && document.activeElement?.closest("[aria-modal='true']") == null) target.focus({ preventScroll: true });
          }}
          onInteractOutside={(event) => {
            // A layer drawn above dialogs (the walkthrough) is not "outside": pressing it keeps the dialog.
            const target = event.target instanceof Element ? event.target : null;
            if (props.dismissOnOutsideClick === false || target?.closest("[data-above-dialogs]") != null) event.preventDefault();
          }}>
          <header className="ui-dialog-header">
            <RadixDialog.Title className="ui-dialog-title">{props.title}</RadixDialog.Title>
            {props.description !== undefined ? <RadixDialog.Description className="ui-dialog-description">{props.description}</RadixDialog.Description> : null}
          </header>
          {props.children !== undefined ? <div data-slot="dialog-body" className="ui-dialog-body">{props.children}</div> : null}
          {props.footer !== undefined ? <footer data-slot="dialog-footer" className="ui-dialog-footer">{props.footer}</footer> : null}
        </RadixDialog.Content>
      </RadixDialog.Portal>
    </RadixDialog.Root>
  );
}
