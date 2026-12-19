// KAI-154 (the maintainer, 2026-12-06): Queue chat's Orchestrator carries its own theme color (Settings ›
// Automation › Orchestrator color, kairosd's qchat.orchestrator.color), so it never reads as the
// App assistant. The color sets the accent family (--color-accent and its text, soft, on-accent, and
// focus-ring tokens) inside the orchestrator panel only. The text color is the base color, moved in
// OKLCH lightness only as far as needed to read at 4.5:1 on the window, panel, and card colors of
// theme/tokens.css.

/** The orchestrator panel's root, which the rules below scope to. */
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

type Mode = "dark" | "light";

/**
 * theme/tokens.css's --color-bg, --color-panel, and --color-surface, per appearance. The contrast math
 * needs numbers, so these are copies: change them with tokens.css (test/qchat.test.mjs compares them).
 */
export const ORCHESTRATOR_GROUNDS: Readonly<Record<Mode, readonly string[]>> = {
  dark: ["#1b1b1f", "#17171a", "#212125"],
  light: ["#ffffff", "#f7f7f8", "#ffffff"],
};

/** Text contrast the accent text color must reach on every ground. */
export const TEXT_CONTRAST = 4.5;

// ---------------------------------------------------------------- color math

type Lch = { L: number; C: number; h: number };

const toLinear = (c: number) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const toGamma = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);

function hexToOklch(hex: string): Lch {
  const [r, g, b] = [1, 3, 5].map((i) => toLinear(parseInt(hex.slice(i, i + 2), 16))) as [number, number, number];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  const C = Math.hypot(A, B);
  return { L, C: C < 1e-4 ? 0 : C, h: C < 1e-4 ? 0 : ((Math.atan2(B, A) * 180) / Math.PI + 360) % 360 };
}

function rgbOf({ L, C, h }: Lch): [number, number, number] {
  const A = C * Math.cos((h * Math.PI) / 180);
  const B = C * Math.sin((h * Math.PI) / 180);
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0040720418 * l - 0.7034186147 * m + 1.707612719 * s,
  ];
}

/** OKLCH to #rrggbb. Out-of-gamut colors lose chroma until they fit, so the hue and lightness hold. */
function oklchToHex(lch: Lch): string {
  const L = Math.min(1, Math.max(0, lch.L));
  let C = Math.max(0, lch.C);
  let rgb = rgbOf({ L, C, h: lch.h });
  for (let i = 0; i < 24 && rgb.some((v) => v < -1e-4 || v > 1 + 1e-4); i += 1) { C *= 0.85; rgb = rgbOf({ L, C, h: lch.h }); }
  return `#${rgb.map((v) => Math.round(Math.min(1, Math.max(0, toGamma(Math.min(1, Math.max(0, v))))) * 255).toString(16).padStart(2, "0")).join("")}`;
}

const rgba = (hex: string, alpha: number) => `rgba(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(", ")}, ${alpha})`;

const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => toLinear(parseInt(hex.slice(i, i + 2), 16))) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};

/** WCAG contrast ratio of two #rrggbb colors. */
export function contrast(a: string, b: string): number {
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p) as [number, number];
  return (x + 0.05) / (y + 0.05);
}

// ---------------------------------------------------------------- tokens

/** The accent tokens the orchestrator sets, by name without the --color- prefix. */
export type OrchestratorTokens = { accent: string; "accent-text": string; "accent-soft": string; "on-accent": string; "focus-ring": string };

/**
 * The accent tokens for a base color in one appearance. The text color is the base where it
 * already reads on every ground; otherwise it moves lighter (dark) or darker (light) only as far
 * as it must, so the hue holds.
 */
export function orchestratorTokens(base: string, mode: Mode): OrchestratorTokens {
  const grounds = ORCHESTRATOR_GROUNDS[mode];
  const lch = hexToOklch(base);
  const step = mode === "dark" ? 0.01 : -0.01;
  let L = lch.L;
  let text = base;
  while (Math.min(...grounds.map((g) => contrast(text, g))) < TEXT_CONTRAST) {
    const next = Math.min(1, Math.max(0, L + step));
    if (next === L) break; // White or black already: as far as it goes.
    L = next;
    text = oklchToHex({ ...lch, L });
  }
  return {
    accent: base,
    "accent-text": text,
    "accent-soft": rgba(base, mode === "dark" ? 0.18 : 0.12),
    // White where it reads at 3:1 (Apple's own buttons), else near-black.
    "on-accent": contrast("#ffffff", base) >= 3 ? "#ffffff" : "#1c1c1e",
    // tokens.css's ring shape in this accent: a token's var() resolves where it is declared (:root),
    // so the scoped accent alone would not reach --focus-ring.
    "focus-ring": `0 0 0 2px var(--color-bg), 0 0 0 4px ${base}`,
  };
}

/** The stylesheet for one #rrggbb color: both appearances, each scoped so it never reaches the other. */
export function orchestratorCss(color: string): string {
  const rules: string[] = [];
  for (const mode of ["dark", "light"] as const) {
    const body = Object.entries(orchestratorTokens(color, mode)).map(([k, v]) => `${k === "focus-ring" ? "--focus-ring" : `--color-${k}`}: ${v};`).join(" ");
    const other = mode === "dark" ? "light" : "dark";
    rules.push(`@media (prefers-color-scheme: ${mode}) { :root:not([data-theme="${other}"]) ${ORCHESTRATOR_SCOPE} { ${body} } }`);
    rules.push(`:root[data-theme="${mode}"] ${ORCHESTRATOR_SCOPE} { ${body} }`);
  }
  return rules.join("\n");
}
