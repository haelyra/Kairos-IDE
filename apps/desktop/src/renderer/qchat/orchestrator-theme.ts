// KAI-154 (the maintainer, 2026-12-06): Queue chat's Orchestrator carries its own theme color (Settings ›
// Automation › Orchestrator color, kairosd's qchat.orchestrator.color), so it never reads as the
// App assistant. The color sets the accent family (--color-accent and its text, soft, on-accent, and
// focus tokens) inside the orchestrator panel only, derived as Appearance's highlight color is
// (theme/highlight-color.ts): the link color moves in lightness until it reads on the chosen background.
import { groundsOf, highlightTokens, type HighlightTokens } from "../theme/highlight-color.js";
import type { BackgroundChoice } from "../theme/background-theme.js";
import { appearanceRules, colorDeclarations, MODES, type Mode } from "../theme/document-css.js";

/** The orchestrator panel's root, which the rules below scope to. It carries data-accent-scope, so tokens.css's rings follow these tokens there. */
export const ORCHESTRATOR_SCOPE = ".qchat.orchestrator";

/** The color swatches Settings offers (Apple's dark system colors), Blue last. */
export const ORCHESTRATOR_SWATCHES: readonly { label: string; color: string }[] = [
  { label: "Indigo", color: "#5e5ce6" },
  { label: "Purple", color: "#bf5af2" },
  { label: "Pink", color: "#ff375f" },
  { label: "Red", color: "#ff453a" },
  { label: "Orange", color: "#ff9f0a" },
  { label: "Yellow", color: "#ffd60a" },
  { label: "Green", color: "#30d158" },
  { label: "Teal", color: "#40c8e0" },
  { label: "Graphite", color: "#8e8e93" },
  { label: "Blue", color: "#0a84ff" },
];

/** The accent tokens for a color on a background. */
export const orchestratorTokens = (color: string, mode: Mode, background: BackgroundChoice): HighlightTokens =>
  highlightTokens(color, groundsOf(background, mode));

/** The stylesheet for one #rrggbb color on a background: both appearances, each scoped so it never reaches the other. */
export const orchestratorCss = (color: string, background: BackgroundChoice): string =>
  MODES.flatMap((mode) => appearanceRules(mode, colorDeclarations(orchestratorTokens(color, mode, background)), ` ${ORCHESTRATOR_SCOPE}`)).join("\n");
