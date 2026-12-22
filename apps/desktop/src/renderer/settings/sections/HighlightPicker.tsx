// KAI-131: Settings › Appearance › Highlight (theme/highlight-color.ts), the app's accent: round
// swatches (Kairos's indigo, then Apple's system colors), then Custom, any color through the
// system picker. The change applies to the whole window at once, which is its preview.
import { HIGHLIGHT_PRESETS, highlightSwatch, type HighlightPresetId } from "../../theme/highlight-color.js";
import { useHighlightChoice, useShownMode } from "../appearance-editor.js";
import { ColorSwatches } from "../ColorSwatches.js";
import { SettingRow } from "../primitives.js";

export function HighlightPicker() {
  const [choice, update] = useHighlightChoice();
  const shown = useShownMode();
  const customOn = choice.preset === "custom";
  const name = customOn ? (choice.custom ?? "Custom") : (HIGHLIGHT_PRESETS.find((p) => p.id === choice.preset)?.label ?? "Indigo");
  const swatches = HIGHLIGHT_PRESETS.map((preset) => ({ value: preset.id, label: preset.label, color: highlightSwatch({ preset: preset.id, custom: null }, shown) }));
  return (
    <SettingRow label="Highlight" detail="Buttons, selection, switches, links, and focus.">
      <ColorSwatches label="Highlight" name={name} swatches={swatches} value={customOn ? "" : choice.preset}
        onPick={(preset) => update({ preset: preset as HighlightPresetId })}
        custom={choice.custom} pickerColor={choice.custom ?? highlightSwatch(choice, shown)}
        onCustom={(custom) => update({ preset: "custom", custom })} onReselectCustom={() => update({ preset: "custom" })} />
    </SettingRow>
  );
}
