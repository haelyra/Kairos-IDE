// Form controls. Wrap each in Field so it has a visible label, an optional hint, and an error
// that is announced. Inputs take every native attribute; `className` is for layout only.
import { CheckIcon, ChevronDownIcon } from "lucide-react";
import { useId, type ComponentProps, type ReactNode } from "react";
import { Checkbox as RadixCheckbox, Switch as RadixSwitch } from "radix-ui";
import { cx } from "./cx.js";

export type FieldProps = {
  label: ReactNode;
  hint?: ReactNode;
  /** Shown under the control and announced. */
  error?: ReactNode;
  /** Renders the control, given the id its label points at and the id list for aria-describedby. */
  children: (id: string, describedBy: string | undefined) => ReactNode;
  className?: string;
};

export function Field(props: FieldProps) {
  const id = useId();
  const hintId = `${id}-hint`;
  const errorId = `${id}-error`;
  const describedBy = [props.hint !== undefined ? hintId : null, props.error !== undefined && props.error !== null ? errorId : null].filter((v) => v !== null).join(" ") || undefined;
  return (
    <div data-slot="field" className={cx("ui-field", props.className)}>
      <label className="ui-field-label" htmlFor={id}>{props.label}</label>
      {props.children(id, describedBy)}
      {props.hint !== undefined ? <div className="ui-field-hint" id={hintId}>{props.hint}</div> : null}
      {props.error !== undefined && props.error !== null ? <div className="ui-field-error" id={errorId} role="alert">{props.error}</div> : null}
    </div>
  );
}

export type TextInputProps = ComponentProps<"input">;

export function TextInput({ className, ...rest }: TextInputProps) {
  return <input data-slot="input" className={cx("ui-input", className)} {...rest} />;
}

export type TextAreaProps = ComponentProps<"textarea">;

export function TextArea({ className, ...rest }: TextAreaProps) {
  return <textarea data-slot="textarea" className={cx("ui-input", "ui-textarea", className)} {...rest} />;
}

export type SelectProps = ComponentProps<"select">;

/**
 * A native select, so the platform draws the menu (a macOS popup menu, an iOS picker). The wrapper
 * takes the layout (className, widths, flex) and draws the chevron; the select fills it and takes
 * every other prop. It looks like a secondary button.
 */
export function Select({ className, ...rest }: SelectProps) {
  return (
    <span data-slot="select" className={cx("ui-select", className)}>
      <select className="ui-select-control" {...rest} />
      <ChevronDownIcon className="ui-select-icon" size={14} aria-hidden="true" />
    </span>
  );
}

export type CheckControlProps = {
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  /** Visible text beside the control, and its accessible name; clicking it toggles the control.
   *  Omit only inside a labeled grid or a Field, and give `ariaLabel` or use the Field's label. */
  label?: ReactNode;
  /** A line under the label. Screen readers read it as the control's description, not its name. */
  description?: ReactNode;
  disabled?: boolean;
  /** An accessible name that replaces the visible label. Only when there is no visible label. */
  ariaLabel?: string;
  /** The control's id (Field passes the id its label points at). */
  id?: string;
  /** More ids that describe the control (Field passes its hint and error). */
  "aria-describedby"?: string | undefined;
  className?: string;
};
export type SwitchProps = CheckControlProps;
export type CheckboxProps = CheckControlProps;

/** The ids and aria attributes a check control's Radix root takes. */
function useCheckIds(props: CheckControlProps) {
  const ownId = useId();
  const id = props.id ?? ownId;
  const descriptionId = `${id}-description`;
  const hasDescription = props.label !== undefined && props.description !== undefined;
  const describedBy = [props["aria-describedby"], hasDescription ? descriptionId : undefined].filter((v) => v !== undefined && v !== "").join(" ");
  const aria = {
    ...(props.ariaLabel !== undefined ? { "aria-label": props.ariaLabel } : {}),
    ...(describedBy !== "" ? { "aria-describedby": describedBy } : {}),
  };
  return { id, descriptionId, aria };
}

export function Switch(props: SwitchProps) {
  const { id, descriptionId, aria } = useCheckIds(props);
  return (
    <div data-slot="switch" className={cx("ui-check-row", props.className)}>
      <RadixSwitch.Root id={id} className="ui-switch" checked={props.checked} onCheckedChange={props.onCheckedChange} disabled={props.disabled === true} {...aria}>
        <RadixSwitch.Thumb className="ui-switch-thumb" />
      </RadixSwitch.Root>
      <CheckText id={id} descriptionId={descriptionId} label={props.label} description={props.description} />
    </div>
  );
}

export function Checkbox(props: CheckboxProps) {
  const { id, descriptionId, aria } = useCheckIds(props);
  return (
    <div data-slot="checkbox" className={cx("ui-check-row", props.className)}>
      <RadixCheckbox.Root id={id} className="ui-checkbox" checked={props.checked} onCheckedChange={(value) => props.onCheckedChange(value === true)} disabled={props.disabled === true} {...aria}>
        <RadixCheckbox.Indicator className="ui-checkbox-indicator">
          <CheckIcon size={12} />
        </RadixCheckbox.Indicator>
      </RadixCheckbox.Root>
      <CheckText id={id} descriptionId={descriptionId} label={props.label} description={props.description} />
    </div>
  );
}

/** The label names the control; the description sits outside it, so it describes rather than names. */
function CheckText(props: { id: string; descriptionId: string; label: ReactNode; description: ReactNode }) {
  if (props.label === undefined) return null;
  return (
    <div className="ui-check-text">
      <label htmlFor={props.id} className="ui-check-label">{props.label}</label>
      {props.description !== undefined ? <span id={props.descriptionId} className="ui-check-description">{props.description}</span> : null}
    </div>
  );
}
