// An inline "are you sure?" row, for an action that is hard to undo or stops work (cancel a task,
// resolve an agent, cancel a schedule) where a dialog would hide what the question is about.
//
// It takes focus on Keep, the safe answer, so a screen reader announces the question and Enter
// never confirms by accident. Escape keeps, also inside a popover or menu layer, which would
// otherwise take the key first and close around the question. The action comes last, as in a
// dialog's footer. When it closes and focus would be lost, focus goes to `returnTo`, else to the
// menu button beside it that asked (the first `aria-haspopup="menu"` control in the same parent).
import { useEffect, useEffectEvent, useId, useRef, type ReactNode } from "react";
import { Button } from "./Button.js";
import { cx } from "./cx.js";
import { focusIsLost } from "./focus-return.js";

export type ConfirmStripProps = {
  /** The question and what happens ("Cancel this task? Its agents and files stay."); it is also
   *  the strip's accessible name, so a screen reader hears it once. */
  message: ReactNode;
  /** The confirming button's label ("Cancel task"). */
  action: ReactNode;
  /** The safe button's label, where nothing is kept ("Not now"). Default "Keep". */
  keepLabel?: string;
  danger?: boolean;
  /** Disables the action while it runs. */
  busy?: boolean;
  onConfirm: () => void;
  onKeep: () => void;
  returnTo?: () => HTMLElement | null | undefined;
  className?: string;
};

export function ConfirmStrip(props: ConfirmStripProps) {
  const ref = useRef<HTMLDivElement>(null);
  const messageId = useId();
  const returnTo = useRef(props.returnTo);
  const keep = useEffectEvent(() => props.onKeep());
  useEffect(() => {
    // Read while mounted: on unmount the ref is already cleared.
    const scope = ref.current?.parentElement ?? null;
    const fallback = () => scope?.querySelector<HTMLElement>('[aria-haspopup="menu"]');
    const find = returnTo.current ?? fallback;
    return () => {
      if (!focusIsLost()) return;
      const target = find();
      if (target?.isConnected === true) target.focus({ preventScroll: true });
    };
  }, []);
  useEffect(() => {
    // The window's capture phase runs before Radix's layers (document, capture) and the app's own
    // Escape listeners. The key is claimed, so a page under the strip does not close too (escapeClaimed).
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || !(event.target instanceof Node) || ref.current?.contains(event.target) !== true) return;
      event.preventDefault();
      event.stopPropagation();
      keep();
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, []);
  return (
    <div ref={ref} data-slot="confirm" className={cx("ui-confirm", props.className)} role="alertdialog" aria-labelledby={messageId}>
      <span id={messageId} className="ui-confirm-message">{props.message}</span>
      <span className="ui-confirm-actions">
        <Button size="sm" autoFocus onClick={props.onKeep}>{props.keepLabel ?? "Keep"}</Button>
        <Button size="sm" variant={props.danger === true ? "danger" : "primary"} disabled={props.busy === true} onClick={props.onConfirm}>{props.action}</Button>
      </span>
    </div>
  );
}
