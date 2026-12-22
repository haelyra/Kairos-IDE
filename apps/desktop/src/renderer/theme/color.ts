// Color math shared by Settings › Appearance (background-theme.ts, highlight-color.ts) and the
// Orchestrator's color (qchat/orchestrator-theme.ts): OKLCH, so a tint keeps its hue while its
// lightness moves, and the contrast measures scripts/check-design-system.mjs uses on tokens.css
// (APCA for text, the WCAG 2 ratio for edges), so colors made at run time meet the same targets.
// Pure functions only; node tests drive them.

export type Lch = { L: number; C: number; h: number };

/** The APCA Lc check-design-system asks of muted text, link text and the status colors: colors made at run time aim for it too. */
export const READABLE_LC = 60;

const HEX = /^#[0-9a-f]{6}$/i;
export const isHex = (value: unknown): value is string => typeof value === "string" && HEX.test(value);

/** A #rrggbb color's red, green, and blue, 0 to 255. */
export const channels = (hex: string): [number, number, number] => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)) as [number, number, number];
const toLinear = (c: number) => { c /= 255; return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4; };
const toGamma = (c: number) => (c <= 0.0031308 ? 12.92 * c : 1.055 * c ** (1 / 2.4) - 0.055);

export function hexToOklch(hex: string): Lch {
  const [r, g, b] = channels(hex).map(toLinear) as [number, number, number];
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
export function oklchToHex(lch: Lch): string {
  const L = Math.min(1, Math.max(0, lch.L));
  let C = Math.max(0, lch.C);
  let rgb = rgbOf({ L, C, h: lch.h });
  for (let i = 0; i < 24 && rgb.some((v) => v < -1e-4 || v > 1 + 1e-4); i += 1) { C *= 0.85; rgb = rgbOf({ L, C, h: lch.h }); }
  return `#${rgb.map((v) => Math.round(Math.min(1, Math.max(0, toGamma(Math.min(1, Math.max(0, v))))) * 255).toString(16).padStart(2, "0")).join("")}`;
}

export const rgba = (hex: string, alpha: number) => `rgba(${channels(hex).join(", ")}, ${alpha})`;

/** WCAG 2 contrast ratio of two #rrggbb colors: for edges and marks (WCAG 1.4.11 wants 3:1). */
export function contrast(a: string, b: string): number {
  const luminance = (hex: string) => { const [r, g, b] = channels(hex).map(toLinear) as [number, number, number]; return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
  const [x, y] = [luminance(a), luminance(b)].sort((p, q) => q - p) as [number, number];
  return (x + 0.05) / (y + 0.05);
}

/** APCA 0.0.98G-4g lightness contrast, Lc, of #rrggbb text on a #rrggbb background, as a positive number. */
export function apca(text: string, background: string): number {
  const y = (hex: string) => { const [r, g, b] = channels(hex); return 0.2126729 * (r / 255) ** 2.4 + 0.7151522 * (g / 255) ** 2.4 + 0.072175 * (b / 255) ** 2.4; };
  const clamp = (v: number) => (v > 0.022 ? v : v + (0.022 - v) ** 1.414);
  const txt = clamp(y(text));
  const bg = clamp(y(background));
  if (Math.abs(bg - txt) < 0.0005) return 0;
  if (bg > txt) {
    const sapc = (bg ** 0.56 - txt ** 0.57) * 1.14;
    return sapc < 0.1 ? 0 : (sapc - 0.027) * 100;
  }
  const sapc = (bg ** 0.65 - txt ** 0.62) * 1.14;
  return sapc > -0.1 ? 0 : -(sapc + 0.027) * 100;
}
