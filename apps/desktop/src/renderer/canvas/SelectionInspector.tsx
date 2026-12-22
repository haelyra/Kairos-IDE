// Shared desktop/phone selection tools. Commands stay on the unprivileged editor channel.
import { RotateCcwIcon } from "lucide-react";
import { summarizeEdit } from "@kairos/domain/canvas";
import { plural } from "../format.js";
import { Button, Disclosure, IconButton, Select, TextInput } from "../ui/index.js";

export type CanvasSelection = {
  selector: string; tag: string; snippet: string; size?: { width: number; height: number };
  count?: number; grouped?: boolean;
  members?: { selector: string; tag: string; snippet: string }[];
  styles?: { property: string; value: string; resettable?: boolean }[];
  breadcrumb?: { selector: string; label: string }[];
};

export function colorHex(value: string): string {
  if (/^#[0-9a-f]{6}$/i.test(value)) return value;
  const rgb = value.match(/^rgba?\(\s*(\d+)[, ]+\s*(\d+)[, ]+\s*(\d+)/i);
  return rgb ? `#${rgb.slice(1, 4).map((n) => Math.min(255, Number(n)).toString(16).padStart(2, "0")).join("")}` : "#000000";
}

type Command = (msg: Record<string, unknown>) => void;

/** Undo, Redo, Remove and Reset for the in-page editor: the canvas panel and a dropped page's Design view. */
export function EditTools(props: { canUndo: boolean; canRedo: boolean; hasSelection: boolean; edits: number; disabled?: boolean; command: Command }) {
  const off = props.disabled === true;
  return (
    <div className="cv-edit-tools">
      <Button variant="ghost" size="sm" disabled={off || !props.canUndo} onClick={() => props.command({ type: "uc:undo" })}>Undo</Button>
      <Button variant="ghost" size="sm" disabled={off || !props.canRedo} onClick={() => props.command({ type: "uc:redo" })}>Redo</Button>
      <Button variant="ghost" size="sm" disabled={off || !props.hasSelection} onClick={() => props.command({ type: "uc:remove" })}>Remove</Button>
      <Button variant="ghost" size="sm" disabled={off || props.edits === 0} onClick={() => props.command({ type: "uc:reset" })}>Reset</Button>
    </div>
  );
}
export function SelectionInspector({ selection, command, disabled = false }: { selection: CanvasSelection | null; command: Command; disabled?: boolean }) {
  const styles = new Map(selection?.styles?.map((row) => [row.property, row.value]) ?? []);
  const style = (property: string, value: string | null) => command({ type: "uc:style", property, value });
  const numeric = (label: string, value: number | string | undefined, apply: (n: number) => void, min = 0, max = 20000) => (
    <label>{label}<TextInput key={`${selection?.selector}/${selection?.count}/${label}/${value}`} aria-label={label} type="number" min={min} max={max} step="any" defaultValue={value ?? ""}
      onBlur={(e) => { const n = Number(e.currentTarget.value); if (e.currentTarget.value !== "" && Number.isFinite(n) && n >= min && n <= max && String(n) !== String(value)) apply(n); if (label === "Scale %" || label === "Rotate °") e.currentTarget.value = String(value); }}
      onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} /></label>
  );
  return (
    <section className="cv-inspector" aria-label="Selection inspector">
      <div className="cv-inspector-title">{selection === null ? "Selection tools" : (selection.count ?? 1) > 1 ? `${selection.count} components` : `${selection.tag} ${selection.selector}`}</div>
      {selection === null ? <p className="muted">Click to select, then drag to move. Drag from unselected space to box-select fully enclosed components. Shift adds to the selection.</p> : null}
      <fieldset disabled={disabled || selection === null}>
        <div className="cv-inspector-actions">
          <Button size="sm" disabled={(selection?.count ?? 0) < 2} onClick={() => command({ type: "uc:group" })}>Group</Button>
          <Button size="sm" disabled={!selection?.grouped} onClick={() => command({ type: "uc:ungroup" })}>Ungroup</Button>
          <Button size="sm" onClick={() => command({ type: "uc:edit-text" })}>Edit text</Button>
        </div>
        <p className="muted">Size fields scale the selection. Use width and height in All styles to resize its layout.</p>
        <div className="cv-inspector-grid">
          {numeric("Width", selection?.size?.width, (width) => command({ type: "uc:size", width }), 1)}
          {numeric("Height", selection?.size?.height, (height) => command({ type: "uc:size", height }), 1)}
          {numeric("Scale %", 100, (scale) => command({ type: "uc:transform", scale: scale / 100 }), 1, 10000)}
          {numeric("Rotate °", 0, (rotate) => command({ type: "uc:transform", rotate }), -360, 360)}
          <label>Text color<input aria-label="Text color" type="color" value={colorHex(styles.get("color") ?? "")} onChange={(e) => style("color", e.target.value)} /></label>
          <label>Background<input aria-label="Background color" type="color" value={colorHex(styles.get("background-color") ?? "")} onChange={(e) => style("background-color", e.target.value)} /></label>
          {numeric("Font size", parseFloat(styles.get("font-size") ?? "") || undefined, (n) => style("font-size", `${n}px`), 1, 1000)}
          <label>Font weight<Select aria-label="Font weight" value={styles.get("font-weight") ?? "400"} onChange={(e) => style("font-weight", e.target.value)}>{["100", "200", "300", "400", "500", "600", "700", "800", "900"].map((w) => <option key={w}>{w}</option>)}</Select></label>
          {numeric("Opacity %", Math.round(Number(styles.get("opacity") ?? 1) * 100), (n) => style("opacity", String(n / 100)), 0, 100)}
          {numeric("Corner radius", parseFloat(styles.get("border-radius") ?? "") || 0, (n) => style("border-radius", `${n}px`))}
          {numeric("Padding", parseFloat(styles.get("padding") ?? "") || 0, (n) => style("padding", `${n}px`))}
          {numeric("Gap", parseFloat(styles.get("gap") ?? "") || 0, (n) => style("gap", `${n}px`))}
          <label>Alignment<Select aria-label="Text alignment" value={styles.get("text-align") ?? "start"} onChange={(e) => style("text-align", e.target.value)}>{["start", "left", "center", "right", "end", "justify"].map((a) => <option key={a}>{a}</option>)}</Select></label>
        </div>
      </fieldset>
      {selection?.breadcrumb ? <div className="cv-breadcrumb" aria-label="Element ancestors">{selection.breadcrumb.map((item) => <Button variant="ghost" size="sm" key={item.selector} disabled={disabled} onClick={() => command({ type: "uc:select", selector: item.selector })}>{item.label}</Button>)}</div> : null}
      {selection?.styles ? <Disclosure summary="All styles">{selection.styles.map((row) => <label className="cv-style-row" key={row.property}><span>{row.property}</span><TextInput aria-label={row.property} key={row.value} defaultValue={row.value} onBlur={(e) => { if (e.target.value !== row.value) style(row.property, e.target.value); }} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} disabled={disabled} />{row.resettable ? <IconButton size="sm" label={`Reset ${row.property}`} icon={<RotateCcwIcon />} disabled={disabled} onClick={() => style(row.property, null)} /> : null}</label>)}</Disclosure> : null}
    </section>
  );
}

/** The edits made on the canvas that the agent has not been sent yet, folded under their count. */
export function PendingEdits(props: { edits: readonly Record<string, unknown>[]; className: string }) {
  if (props.edits.length === 0) return null;
  return (
    <Disclosure className={props.className} summary={`${plural(props.edits.length, "edit")} not yet sent`}>
      <ul>{props.edits.map((edit, i) => <li key={i}>{summarizeEdit(edit)}</li>)}</ul>
    </Disclosure>
  );
}
