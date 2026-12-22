// KAI-223/KAI-325: Settings › Appearance › Style (theme/surface-style.ts): Standard, or Liquid Glass,
// which turns the background into tinted glass over the apps behind the window, at the opacity the
// slider sets. Kept on each Mac; offered only on macOS, the one platform that draws it (glass-window.ts).
import { GLASS_OPACITY_MIN, GLASS_OPACITY_STEP, glassOpacityOf } from "../../theme/background-theme.js";
import { SURFACE_STYLES, surfaceStylePrefs, type SurfaceStyleId } from "../../theme/surface-style.js";
import { SegmentedControl } from "../../ui/index.js";
import { useBackgroundChoice, useStore } from "../appearance-editor.js";
import { SettingRow } from "../primitives.js";

const OPTIONS = SURFACE_STYLES.map((s) => ({ value: s.id, label: s.label, title: s.detail }));

export function StylePicker() {
  const style = useStore<SurfaceStyleId>(surfaceStylePrefs);
  const [background, update] = useBackgroundChoice();
  const opacity = glassOpacityOf(background);
  const percent = Math.round(opacity * 100);
  return (
    <>
      <SettingRow label="Style" detail="Liquid Glass shows the apps behind the window through the background. Text and menus stay solid.">
        <SegmentedControl<SurfaceStyleId> ariaLabel="Style" value={style} options={OPTIONS}
          onValueChange={(next) => surfaceStylePrefs.update(next)} />
      </SettingRow>
      {style === "glass" ? (
        <SettingRow label="Glass opacity" detail="How much of the background covers what is behind the window, terminals included.">
          <span className="glass-opacity">
            <input type="range" aria-label="Glass opacity" min={GLASS_OPACITY_MIN} max={1} step={GLASS_OPACITY_STEP} value={opacity}
              aria-valuetext={`${percent}%`} onChange={(e) => update({ glassOpacity: Number(e.target.value) })} />
            <output>{percent}%</output>
          </span>
        </SettingRow>
      ) : null}
    </>
  );
}
