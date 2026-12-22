// KAI-128: Settings › Terminal. The look of every desktop terminal (theme,
// colors, font, line height, cursor), click-to-move, and the renderer switch
// (M15 section 5.2). Each change saves to this Mac at once and restyles open
// terminals live (terminal-appearance.ts); a preview shows the result here.
// KAI-127 lane 2: a card on Settings › Appearance, built from the page's primitives; its
// styles live in settings/sections/appearance.css.
import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { SettingCaption, SettingRow, SettingsSection, SettingToggle } from "../settings/primitives.js";
import { onForceDomChange, readForceDom, writeForceDom } from "../terminal-renderer.js";
import { Button, Field, SegmentedControl, Select, TextInput } from "../ui/index.js";
import { composing } from "../commands/keyboard.js";
import {
  APPEARANCE_KEY, FONT_CHOICES, FONT_SIZE_MAX, FONT_SIZE_MIN, LINE_HEIGHT_MAX, LINE_HEIGHT_MIN, THEME_CHOICES,
  fontRenders, normalizeAppearance, onAppearanceChange, primaryFontFamily, readAppTokens, readAppearance, resetAppearance, resolveTheme, unavailableFontChoices, watchAppTheme, writeAppearance,
  type AppTokens, type ColorKey, type CursorStyle, type TerminalAppearance, type TerminalTheme,
} from "../terminal-appearance.js";
import { remoteHost } from "@kairos/domain/host";
import { useAppearanceEditor, useShownMode } from "../settings/appearance-editor.js"; // KAI-306
import type { AppearanceSnapshot } from "../theme/appearance-sync.js";
import { tokensFor } from "../theme/background-theme.js";
import type { Mode } from "../theme/document-css.js";
import { highlightTokensFor } from "../theme/highlight-color.js";

const NO_FONTS: ReadonlySet<string> = new Set();

const CURSOR_CHOICES: readonly { id: CursorStyle; label: string }[] = [
  { id: "block", label: "Block" },
  { id: "bar", label: "Bar" },
  { id: "underline", label: "Underline" },
];

const COLOR_ROWS: readonly { key: ColorKey; label: string; from: (theme: TerminalTheme) => string }[] = [
  { key: "background", label: "Background", from: (t) => t.background },
  { key: "foreground", label: "Text", from: (t) => t.foreground },
  { key: "cursor", label: "Cursor", from: (t) => t.cursor },
  { key: "selection", label: "Selection", from: (t) => t.selectionBackground },
];

/** A color input wants #rrggbb; rgba() theme colors show without their alpha. */
function toHex(color: string): string {
  if (/^#[0-9a-f]{6}$/i.test(color)) return color;
  const m = /^rgba?\(\s*(\d+)[\s,]+(\d+)[\s,]+(\d+)/i.exec(color);
  return m === null ? "#000000" : `#${[m[1], m[2], m[3]].map((v) => Number(v).toString(16).padStart(2, "0")).join("")}`;
}

/**
 * A number field that keeps what the person types until it is a valid value:
 * typing "16" passes through "1", which is below the minimum. Blur clamps it.
 */
function NumberField(props: { id: string; label: string; value: number; min: number; max: number; step: number; onChange: (value: number) => void }) {
  // Non-null only while the person is editing; otherwise the field shows the saved value.
  const [draft, setDraft] = useState<string | null>(null);
  const valid = (v: number) => Number.isFinite(v) && v >= props.min && v <= props.max;
  return (
    <TextInput type="number" id={props.id} aria-label={props.label} min={props.min} max={props.max} step={props.step} value={draft ?? String(props.value)}
      onChange={(e) => { setDraft(e.target.value); const v = Number(e.target.value); if (e.target.value !== "" && valid(v)) props.onChange(v); }}
      onBlur={() => {
        const v = Number(draft);
        if (draft !== null && draft !== "" && Number.isFinite(v)) {
          const next = Math.min(props.max, Math.max(props.min, v));
          if (next !== props.value) props.onChange(next);
        }
        setDraft(null);
      }} />
  );
}

/** A few lines drawn in the chosen theme and font: a prompt, colored output, a selection, and the cursor. */
function Preview(props: { appearance: TerminalAppearance; theme: TerminalTheme }) {
  const { appearance: a, theme: t } = props;
  const box: CSSProperties = {
    background: t.background, color: t.foreground, fontFamily: a.fontFamily, fontSize: a.fontSize,
    lineHeight: a.lineHeight, padding: "8px 10px", borderRadius: 8, border: "1px solid var(--color-rule)", whiteSpace: "pre", overflow: "hidden",
  };
  const cursor: CSSProperties = a.cursorStyle === "block"
    ? { background: t.cursor, color: t.cursorAccent }
    : a.cursorStyle === "bar" ? { boxShadow: `inset 2px 0 0 ${t.cursor}` } : { boxShadow: `inset 0 -2px 0 ${t.cursor}` };
  return (
    <div style={box} aria-label="Terminal preview" role="img">
      <div><span style={{ color: t.green }}>~/kairos</span> <span style={{ color: t.blue }}>main</span> $ git status</div>
      <div><span style={{ color: t.red }}>modified:</span>   <span style={{ background: t.selectionBackground }}>src/renderer/TerminalView.tsx</span></div>
      <div><span style={{ color: t.yellow }}>warning:</span> <span style={{ color: t.magenta }}>2 files</span> <span style={{ color: t.cyan }}>changed</span> <span style={{ color: t.brightBlack }}># comment</span></div>
      <div>{"❯ fix the "}<span style={cursor}>t</span>{"erminal"}</div>
    </div>
  );
}

/** KAI-306: the app tokens another device draws with, from its own background and highlight color. */
function deviceTokens(look: AppearanceSnapshot, mode: Mode): AppTokens {
  const { bg, text } = tokensFor(look.background, mode);
  return { bg, text, accent: highlightTokensFor(look.highlight, mode, look.background).accent };
}

/**
 * mobile (KAI-161): the phone sizes its own text and has no mouse or GPU switch here, so those rows stay on the Mac.
 * Inside an <AppearanceEditing.Provider> (KAI-306) the card shows and changes another device's terminal look.
 */
export function TerminalSettings(props: { mobile?: boolean } = {}) {
  const mobile = props.mobile === true;
  const editor = useAppearanceEditor();
  const device = editor?.device ?? `this ${remoteHost()}`;
  const [local, setAppearance] = useState(readAppearance);
  const appearance = editor?.value.terminal ?? local;
  const [forceDom, setForceDom] = useState(readForceDom);
  const shown = useShownMode();
  const [localTokens, setTokens] = useState(readAppTokens);
  const tokens = editor === null ? localTokens : deviceTokens(editor.value, shown);
  const [customFont, setCustomFont] = useState(() => !FONT_CHOICES.some((f) => f.value === appearance.fontFamily));
  const [fontDraft, setFontDraft] = useState<string | null>(null);
  // Fonts the webview cannot draw fall back silently, which looks like a preview that ignores the font (KAI-146).
  // Which fonts another device has is not known here.
  const [localMissing] = useState(unavailableFontChoices);
  const unavailableFonts = editor === null ? localMissing : NO_FONTS;
  useEffect(() => {
    const watch = watchAppTheme(() => setTokens(readAppTokens()));
    const appearanceWatch = onAppearanceChange(setAppearance);
    const rendererWatch = onForceDomChange(setForceDom); // KAI-306: the Mac can change a phone's renderer.
    const refresh = (event: StorageEvent) => {
      if (event.key === null || event.key === APPEARANCE_KEY) {
        const next = readAppearance();
        setAppearance(next);
        setFontDraft(null);
        setCustomFont(!FONT_CHOICES.some((font) => font.value === next.fontFamily));
      }
    };
    window.addEventListener("storage", refresh);
    return () => { watch.dispose(); appearanceWatch.dispose(); rendererWatch.dispose(); window.removeEventListener("storage", refresh); };
  }, []);
  const theme = resolveTheme(appearance, tokens);
  const base = resolveTheme({ ...appearance, colors: { background: null, foreground: null, cursor: null, selection: null } }, tokens);
  const change = (next: Parameters<typeof writeAppearance>[0]) => {
    if (editor === null) { setAppearance(writeAppearance(next)); return; }
    editor.change({ ...editor.value, terminal: normalizeAppearance({ ...appearance, ...next, colors: { ...appearance.colors, ...next.colors } }) });
  };
  const reset = (): TerminalAppearance => {
    const next = editor === null ? resetAppearance() : normalizeAppearance(null);
    if (editor === null) setAppearance(next); else editor.change({ ...editor.value, terminal: next });
    return next;
  };
  const missingHere = useMemo(() => !fontRenders(appearance.fontFamily), [appearance.fontFamily]);
  const fontMissing = editor === null && missingHere;
  const fontChoice = customFont ? "custom" : (FONT_CHOICES.find((f) => f.value === appearance.fontFamily)?.value ?? "custom");

  return (
    <SettingsSection title="Terminal" id="terminal-settings" detail={editor === null ? "Changes apply to open terminals at once." : `How agent terminals look on ${device}.`}>
      <Preview appearance={appearance} theme={theme} />

      <Field className="appearance-field" label="Theme" {...(appearance.theme === "kairos" ? { hint: "The app's colors, a little darker than the window. It follows light and dark mode." } : {})}>
        {(id, describedBy) => <Select id={id} aria-describedby={describedBy} aria-label="Terminal theme" value={appearance.theme}
          onChange={(e) => change({ theme: e.target.value as TerminalAppearance["theme"] })}>
          {THEME_CHOICES.map((choice) => <option key={choice.id} value={choice.id}>{choice.label}</option>)}
        </Select>}
      </Field>

      <div className="appearance-terminal-colors" role="group" aria-label="Terminal colors">
        {COLOR_ROWS.map((row) => {
          const custom = appearance.colors[row.key];
          return (
            <label key={row.key} className="appearance-terminal-color">
              <input type="color" aria-label={`${row.label} color`} value={toHex(custom ?? row.from(base))}
                onChange={(e) => change({ colors: { [row.key]: e.target.value } })} />
              <span>{row.label}</span>
              {/* A color from the theme needs no note; only a custom one offers Reset. */}
              {custom !== null
                ? <Button variant="link" aria-label={`Use the theme's ${row.label.toLowerCase()} color`} onClick={() => change({ colors: { [row.key]: null } })}>Reset</Button>
                : null}
            </label>
          );
        })}
      </div>

      <div className="appearance-terminal-grid">
        <Field className="appearance-field" label="Font">
          {(id) => <Select id={id} aria-label="Terminal font" value={fontChoice}
            onChange={(e) => {
              if (e.target.value === "custom") { setCustomFont(true); return; }
              setCustomFont(false);
              setFontDraft(null);
              change({ fontFamily: e.target.value });
            }}>
            {FONT_CHOICES.map((f) => <option key={f.value} value={f.value} disabled={unavailableFonts.has(f.value)}>
              {f.label}{unavailableFonts.has(f.value) ? " (not available)" : ""}
            </option>)}
            <option value="custom">Custom…</option>
          </Select>}
        </Field>
        {mobile ? null : <Field className="appearance-field" label="Size">
          {(id) => <NumberField id={id} label="Terminal font size" min={FONT_SIZE_MIN} max={FONT_SIZE_MAX} step={1} value={appearance.fontSize} onChange={(v) => change({ fontSize: v })} />}
        </Field>}
        <Field className="appearance-field" label="Line height">
          {(id) => <NumberField id={id} label="Terminal line height" min={LINE_HEIGHT_MIN} max={LINE_HEIGHT_MAX} step={0.05} value={appearance.lineHeight} onChange={(v) => change({ lineHeight: v })} />}
        </Field>
      </div>
      {fontMissing
        ? <SettingCaption tone="warning">Kairos can&apos;t draw {primaryFontFamily(appearance.fontFamily)}, so the preview and terminals use the fallback font. Fonts installed only in your user Fonts folder may not reach the app; pick another font.</SettingCaption>
        : unavailableFonts.size > 0 ? <SettingCaption>Fonts marked “not available” aren&apos;t installed where Kairos can use them.</SettingCaption> : null}
      {fontChoice === "custom" ? (
        <Field className="appearance-field" label="Font family" hint={`A CSS font list. Name a font installed on ${device}, and end with a fallback such as Menlo, monospace.`}>
          {(id, describedBy) => <TextInput type="text" id={id} aria-describedby={describedBy} aria-label="Custom terminal font family" value={fontDraft ?? appearance.fontFamily} spellCheck={false} placeholder={'"Iosevka", Menlo, monospace'}
            onChange={(e) => { setFontDraft(e.target.value); change({ fontFamily: e.target.value }); }}
            onBlur={() => setFontDraft(null)}
            onKeyDown={(e) => { if (e.key === "Enter" && !composing(e.nativeEvent)) setFontDraft(null); }} />}
        </Field>
      ) : null}

      <SettingRow label="Cursor">
        <SegmentedControl<CursorStyle> ariaLabel="Cursor style" value={appearance.cursorStyle}
          options={CURSOR_CHOICES.map((choice) => ({ value: choice.id, label: choice.label }))} onValueChange={(next) => change({ cursorStyle: next })} />
      </SettingRow>
      <SettingToggle label="Blinking cursor" checked={appearance.cursorBlink} onChange={(next) => change({ cursorBlink: next })} />
      {mobile ? null : <><SettingToggle label="Click to move the cursor" checked={appearance.clickMovesCursor} onChange={(next) => change({ clickMovesCursor: next })}
        detail="A click on the line you are typing moves the cursor there. Drag to select text, Shift-click to extend a selection, double-click for a word, triple-click for a line. ⌘C copies and ⌘A selects all. Hold Option to select inside apps that use the mouse." />
      {editor !== null ? null : <SettingToggle label="Use GPU (WebGL) rendering for visible terminals" checked={!forceDom}
        onChange={(next) => { writeForceDom(!next); setForceDom(!next); }}
        detail={`Off draws every terminal with the slower DOM renderer. Try it if terminal text looks wrong or the GPU misbehaves. This ${remoteHost()} only.`} />}</>}
      <div className="settings-actions">
        <Button variant="secondary" onClick={() => { const next = reset(); setFontDraft(null); setCustomFont(!FONT_CHOICES.some((f) => f.value === next.fontFamily)); }}>Restore default look</Button>
      </div>
    </SettingsSection>
  );
}
