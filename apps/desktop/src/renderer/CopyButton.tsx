// The app's copy action: a button that copies text and reads "Copied" for a moment ("Copy failed"
// until a copy works), and the hook behind it for a control that shows the result its own way.
import { CheckIcon, CircleAlertIcon, CopyIcon } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { copyText } from "./clipboard.js";
import { Button, VisuallyHidden, cx, type ButtonProps } from "./ui/index.js";

/** How long "Copied" shows. */
export const COPIED_MS = 1500;

/** `copied` is true for COPIED_MS after a copy works; `failed` stays true until the next copy works. */
export function useCopied(): { copied: boolean; failed: boolean; copy: (text: string) => void } {
  const [result, setResult] = useState<"idle" | "copied" | "failed">("idle");
  useEffect(() => {
    if (result !== "copied") return;
    const timer = setTimeout(() => setResult("idle"), COPIED_MS);
    return () => clearTimeout(timer);
  }, [result]);
  const copy = useCallback((text: string) => { void copyText(text).then((ok) => setResult(ok ? "copied" : "failed")); }, []);
  return { copied: result === "copied", failed: result === "failed", copy };
}

export type CopyButtonProps = Omit<ButtonProps, "onClick" | "children" | "icon"> & {
  /** The text to copy, or a function that reads it at click time. */
  text: string | (() => string);
  /** The button's text before a copy. Default "Copy". */
  label?: string;
  /** Shows the copy icon, and a check after a copy. */
  icon?: boolean;
  /** Only the icon: the label is the accessible name and the tooltip. */
  iconOnly?: boolean;
};

export function CopyButton({ text, label = "Copy", icon = false, iconOnly = false, className, ...rest }: CopyButtonProps) {
  const { copied, failed, copy } = useCopied();
  // A failed copy stays on the button until the next one works, so nobody pastes an old clipboard.
  const result = copied ? "Copied" : failed ? "Copy failed" : null;
  const shown = result ?? label;
  const onClick = () => copy(typeof text === "function" ? text() : text);
  const glyph = copied ? <CheckIcon /> : failed ? <CircleAlertIcon /> : <CopyIcon />;
  const classes = cx(className, failed && "copy-failed");
  // The result is announced from a status that is always there: a changing name or label is not read out.
  const status = <VisuallyHidden role="status">{result ?? ""}</VisuallyHidden>;
  if (iconOnly) return <><Button {...rest} className={classes} aria-label={label} tooltip={shown} icon={glyph} onClick={onClick} />{status}</>;
  return <><Button {...rest} className={classes} {...(icon ? { icon: glyph } : {})} onClick={onClick}>{shown}</Button>{status}</>;
}
