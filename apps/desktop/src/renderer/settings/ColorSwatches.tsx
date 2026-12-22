// A color choice in Settings (Appearance › Highlight, Automation › Orchestrator color): the chosen
// color's name, round preset swatches (one Radix radio group, arrow keys move), then Custom, any
// color through the system picker. The name comes first so the swatches keep their place at the
// row's end whatever the name's length.
import { Pipette } from "lucide-react";
import { RadioGroup, RadioItem } from "../ui/index.js";

export type Swatch = { value: string; label: string; color: string };

export function ColorSwatches(props: {
  /** The group's accessible name, e.g. "Highlight". */
  label: string;
  /** The chosen color's name, shown before the swatches. */
  name: string;
  swatches: readonly Swatch[];
  /** The chosen swatch's value, or "" when Custom is chosen. */
  value: string;
  onPick: (value: string) => void;
  /** Custom's own color, or null before one is picked (the swatch then shows a picker icon). */
  custom: string | null;
  /** The color the system picker opens on. */
  pickerColor: string;
  onCustom: (hex: string) => void;
  /** Choosing Custom's color again without changing it (a click on a set Custom swatch). */
  onReselectCustom?: () => void;
  disabled?: boolean;
}) {
  const { custom, disabled = false } = props;
  const customOn = props.value === "";
  return (
    <div className="hl-row">
      <span className="hl-name">{props.name}</span>
      <RadioGroup orientation="horizontal" aria-label={props.label} value={props.value} disabled={disabled} onValueChange={props.onPick}>
        {props.swatches.map((s) => (
          <RadioItem key={s.value} variant="swatch" value={s.value} aria-label={s.label} title={s.label} style={{ background: s.color }} />
        ))}
      </RadioGroup>
      <label className={`hl-swatch hl-custom${customOn ? " on" : ""}${custom === null ? " unset" : ""}`} title="Custom: any color"
        style={custom === null ? undefined : { background: custom }}>
        {custom === null ? <Pipette size={12} aria-hidden="true" /> : null}
        <input type="color" aria-label={`Custom ${props.label.toLowerCase()}`} value={props.pickerColor} disabled={disabled}
          onClick={() => { if (custom !== null && !customOn) props.onReselectCustom?.(); }}
          onChange={(e) => props.onCustom(e.target.value.toLowerCase())} />
      </label>
    </div>
  );
}
