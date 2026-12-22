// KAI-131: Settings › Appearance › Background (theme/background-theme.ts). A card per preset, each
// drawn as a small window in its own colors for the appearance on screen, then Custom: any color for
// dark and any color for light, whose fields show while Custom is picked.
import type { CSSProperties } from "react";
import { BACKGROUND_PRESETS, hardToRead, tokensFor, type BackgroundChoice, type NeutralTokens } from "../../theme/background-theme.js";
import type { Mode } from "../../theme/document-css.js";
import { highlightTokensFor } from "../../theme/highlight-color.js";
import { Button, RadioGroup, RadioItem } from "../../ui/index.js";
import { useBackgroundChoice, useHighlightChoice, useShownMode } from "../appearance-editor.js";
import { SettingCaption } from "../primitives.js";

/** Inline --color-* variables, so a preview draws in its own colors whatever the page's. */
const tokenStyle = (t: NeutralTokens, accent: string) =>
  ({ ...Object.fromEntries(Object.entries(t).map(([k, v]) => [`--color-${k}`, v])), "--color-accent": accent }) as CSSProperties;

/** A sidebar and one card: the background, the panel, a card, the text grays, and the highlight. */
function BackgroundPreview(props: { tokens: NeutralTokens; accent: string }) {
  return (
    <span className="bg-preview" style={tokenStyle(props.tokens, props.accent)} aria-hidden="true">
      <span className="bg-preview-side"><i /><i /><i /></span>
      <span className="bg-preview-main">
        <span className="bg-preview-card"><b /><i /><em /></span>
      </span>
    </span>
  );
}

function ColorField(props: { mode: Mode; choice: BackgroundChoice }) {
  const [, update] = useBackgroundChoice();
  const value = props.choice.custom[props.mode];
  const label = props.mode === "dark" ? "Dark" : "Light";
  return (
    <span className="bg-color-field">
      <label>
        <input type="color" value={value ?? tokensFor({ preset: "neutral", custom: props.choice.custom }, props.mode).bg}
          onChange={(e) => update({ preset: "custom", custom: { [props.mode]: e.target.value.toLowerCase() } })} />
        <span>{label}</span>
      </label>
      <code>{value ?? "Neutral"}</code>
      {value !== null ? <Button variant="ghost" size="sm" onClick={() => update({ custom: { [props.mode]: null } })}>Reset</Button> : null}
    </span>
  );
}

/** Says so when a custom color leaves text hard to read, naming the field; the colors still apply. */
function ContrastWarning(props: { choice: BackgroundChoice }) {
  const problems = (["dark", "light"] as const).flatMap((mode) => {
    const hex = props.choice.custom[mode];
    const problem = hex === null ? null : hardToRead(hex);
    return problem === null ? [] : [{ field: mode === "dark" ? "Dark" : "Light", problem }];
  });
  if (problems.length === 0) return null;
  const fields = problems.length === 2 ? "Dark and Light colors" : `${problems[0]!.field} color`;
  const what = problems.some((p) => p.problem === "text") ? "gray text and status colors are" : "status colors, such as a failed check, are";
  return <SettingCaption tone="warning">On the {fields}, {what} hard to read. Choose a darker or lighter color.</SettingCaption>;
}

export function BackgroundPicker() {
  const [choice, update] = useBackgroundChoice();
  const [highlight] = useHighlightChoice();
  const shown = useShownMode();
  const accent = highlightTokensFor(highlight, shown, choice).accent;
  const options = [
    ...BACKGROUND_PRESETS.map((p) => ({ id: p.id as BackgroundChoice["preset"], label: p.label, detail: p.detail })),
    { id: "custom" as const, label: "Custom", detail: "Any color for dark and for light" },
  ];
  return (
    <div className="appearance-block">
      <div className="appearance-block-label">
        <span id="bg-label">Background</span>
        <SettingCaption>The window, sidebar, cards, and text follow it. Previews show the {shown} appearance.</SettingCaption>
      </div>
      <RadioGroup className="bg-grid" orientation="horizontal" aria-labelledby="bg-label" value={choice.preset}
        onValueChange={(preset) => update({ preset: preset as BackgroundChoice["preset"] })}>
        {options.map((option) => (
          <RadioItem key={option.id} value={option.id} className="bg-option" title={option.detail}>
            <BackgroundPreview tokens={tokensFor({ ...choice, preset: option.id }, shown)} accent={accent} />
            <span className="bg-option-label">{option.label}</span>
          </RadioItem>
        ))}
      </RadioGroup>
      {choice.preset === "custom" ? (
        <div className="bg-custom">
          <ColorField mode="dark" choice={choice} />
          <ColorField mode="light" choice={choice} />
        </div>
      ) : null}
      {choice.preset === "custom" ? <ContrastWarning choice={choice} /> : null}
    </div>
  );
}
