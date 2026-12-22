#!/usr/bin/env node
// Keeps the renderer on its design system (apps/desktop/src/renderer/theme/tokens.css, ui/).
//
// 1. Contrast. Every text token is measured on every surface it can sit on, in both themes, with
//    APCA (the contrast model WCAG 3 drafts use). Targets: body text Lc 75 or more, muted text
//    Lc 60 to 73, faint text (placeholders, disabled) Lc 45, status and accent text Lc 60, button
//    labels Lc 60, tooltip text Lc 75 to 92. In dark mode, full-strength text stays at or below
//    Lc 92 so it never glares. The edge of an unfilled control (--color-control-border) needs a
//    WCAG 2 contrast ratio of 3:1 against every surface (WCAG 1.4.11).
// 2. Drift. Feature stylesheets may not add raw colors (hex, rgb(), hsl(), oklch() and the like,
//    white, black), pixel font sizes (font-size or the font shorthand), off-scale spacing
//    (negative too), literal z-index values (use the --z-* layers) or border-radius: 50% (use
//    --radius-full), nor dim text with opacity, nor select a ui component's .ui-* classes; and
//    components outside ui/ may not add raw <button>, <input>, <select>, <textarea> or <details>
//    elements (range, color, file and hidden inputs are exempt), nor hand-made widgets (a menu,
//    dialog, tab, radio, switch or listbox role, aria-modal, createPortal). Existing
//    uses are counted per file in scripts/design-system-baseline.json, and a count may only go
//    down: move a screen onto the tokens and components, then run with --update to lower its
//    numbers. --update refuses to raise a count unless --allow-increase is also passed.
// 3. Icons. Icons come from lucide-react. An inline <svg> in a component fails the check unless
//    its file is in SVG_FILES: drawings that show state or data (a progress ring, provider marks,
//    charts, graphs, a QR code), not icons.
//
// Usage: node scripts/check-design-system.mjs [--update [--allow-increase]] [--report]
import { readFileSync, readdirSync, writeFileSync, existsSync } from "node:fs";
import { join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";

const root = fileURLToPath(new URL("..", import.meta.url));
const renderer = join(root, "apps/desktop/src/renderer");
const baselinePath = join(root, "scripts/design-system-baseline.json");
const args = new Set(process.argv.slice(2));
const errors = [];
/** A path relative to `from`, with forward slashes on every platform, as the baseline and SVG_FILES write it. */
const rel = (from, path) => relative(from, path).split(sep).join("/");

// ---------------------------------------------------------------- tokens

const tokensCss = readFileSync(join(renderer, "theme/tokens.css"), "utf8");
const rootBlock = tokensCss.slice(tokensCss.indexOf(":root {"), tokensCss.indexOf("\n}", tokensCss.indexOf(":root {")));

/** Each --color-* token's light and dark values. */
function readColorTokens() {
  const tokens = new Map();
  for (const match of rootBlock.matchAll(/(--color-[\w-]+):\s*([^;]+);/g)) {
    const value = match[2].trim();
    const pair = /^light-dark\((.+),\s*((?:#|rgba?\().+)\)$/.exec(value);
    if (pair !== null) tokens.set(match[1], { light: pair[1].trim(), dark: pair[2].trim() });
    else tokens.set(match[1], { light: value, dark: value });
  }
  return tokens;
}

function parseColor(text) {
  const s = text.trim().toLowerCase();
  let m = /^#([0-9a-f]{6})$/.exec(s);
  if (m !== null) return { r: parseInt(m[1].slice(0, 2), 16), g: parseInt(m[1].slice(2, 4), 16), b: parseInt(m[1].slice(4, 6), 16), a: 1 };
  m = /^rgba?\(\s*([\d.]+)\s*,\s*([\d.]+)\s*,\s*([\d.]+)\s*(?:,\s*([\d.]+)\s*)?\)$/.exec(s);
  if (m !== null) return { r: Number(m[1]), g: Number(m[2]), b: Number(m[3]), a: m[4] === undefined ? 1 : Number(m[4]) };
  throw new Error(`check-design-system: cannot read color ${text}`);
}

/** Paints `top` over `bottom` (bottom opaque). */
const over = (top, bottom) => ({ r: top.r * top.a + bottom.r * (1 - top.a), g: top.g * top.a + bottom.g * (1 - top.a), b: top.b * top.a + bottom.b * (1 - top.a), a: 1 });

/** APCA 0.0.98G-4g lightness contrast, Lc, as a positive number. */
function apca(text, background) {
  const y = ({ r, g, b }) => 0.2126729 * (r / 255) ** 2.4 + 0.7151522 * (g / 255) ** 2.4 + 0.072175 * (b / 255) ** 2.4;
  const clamp = (v) => (v > 0.022 ? v : v + (0.022 - v) ** 1.414);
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

/** WCAG 2 contrast ratio between two opaque colors. */
function wcagRatio(a, b) {
  const channel = (c) => { const v = c / 255; return v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; };
  const lum = ({ r, g, b }) => 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b);
  const [x, y] = [lum(a), lum(b)];
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

function checkContrast() {
  const tokens = readColorTokens();
  const rows = [];
  for (const theme of ["dark", "light"]) {
    const color = (name) => {
      const token = tokens.get(name);
      if (token === undefined) throw new Error(`check-design-system: ${name} is not in tokens.css`);
      return parseColor(token[theme]);
    };
    const bg = color("--color-bg");
    // Opaque surfaces text sits on, and the translucent states painted over them.
    const surfaces = {
      bg, panel: over(color("--color-panel"), bg), surface: over(color("--color-surface"), bg), "surface-2": over(color("--color-surface-2"), bg), raised: over(color("--color-raised"), bg),
    };
    surfaces["hover on panel"] = over(color("--color-hover"), surfaces.panel);
    surfaces["active on raised"] = over(color("--color-active"), surfaces.raised);
    surfaces["selection on bg"] = over(color("--color-selection"), bg);
    const all = Object.keys(surfaces);
    const plain = ["bg", "panel", "surface", "raised"];
    surfaces["chosen option"] = over(color("--color-control-on"), surfaces["hover on panel"]);
    const checks = [
      { text: "--color-text", min: 75, max: theme === "dark" ? 92 : undefined, on: [...all, "chosen option"] },
      { text: "--color-text-muted", min: 60, max: 73, on: all },
      // Faint also sits on a highlighted menu row (a disabled item under the pointer).
      { text: "--color-text-faint", min: 45, on: [...plain, "active on raised"] },
      { text: "--color-accent-text", min: 60, on: plain },
      ...["--color-success", "--color-warning", "--color-danger", "--color-info", "--color-review"].map((text) => ({ text, min: 60, on: plain })),
    ];
    for (const check of checks) {
      for (const where of check.on) {
        const lc = apca(over(color(check.text), surfaces[where]), surfaces[where]);
        rows.push({ theme, text: check.text, on: where, lc, min: check.min, max: check.max });
      }
    }
    // Labels on filled controls, and status text on its own tint.
    rows.push({ theme, text: "--color-on-accent", on: "--color-accent fill", lc: apca(color("--color-on-accent"), over(color("--color-accent"), bg)), min: 60 });
    rows.push({ theme, text: "--color-on-danger", on: "--color-danger-fill", lc: apca(color("--color-on-danger"), over(color("--color-danger-fill"), bg)), min: 60 });
    const tooltip = over(color("--color-tooltip-bg"), bg);
    rows.push({ theme, text: "--color-tooltip-text", on: "--color-tooltip-bg", lc: apca(color("--color-tooltip-text"), tooltip), min: 75, max: 92 });
    for (const tone of ["success", "warning", "danger", "info", "review"]) {
      const tint = over(color(`--color-${tone}-soft`), bg);
      rows.push({ theme, text: `--color-${tone}`, on: `--color-${tone}-soft`, lc: apca(color(`--color-${tone}`), tint), min: 55 });
    }
  }
  // Control boundaries: a ratio, not an Lc, since WCAG 1.4.11 sets the bar for non-text contrast.
  const ratios = [];
  // A segmented control's chosen option differs from its track by fill alone.
  const chosen = [];
  for (const theme of ["dark", "light"]) {
    const color = (name) => parseColor(tokens.get(name)[theme]);
    const bg = color("--color-bg");
    for (const name of ["--color-bg", "--color-panel", "--color-surface", "--color-surface-2", "--color-raised"]) {
      const surface = over(color(name), bg);
      const track = over(color("--color-hover"), surface);
      chosen.push({ theme, on: name, ratio: wcagRatio(over(color("--color-control-on"), track), track) });
      ratios.push({ theme, on: name, ratio: wcagRatio(over(color("--color-control-border"), surface), surface) });
    }
  }
  for (const row of ratios) {
    if (row.ratio < 3) errors.push(`contrast (${row.theme}): --color-control-border on ${row.on} is ${row.ratio.toFixed(2)}:1, needs 3:1`);
  }
  for (const row of chosen) {
    if (row.ratio < 1.1) errors.push(`contrast (${row.theme}): --color-control-on is ${row.ratio.toFixed(2)}:1 against its track on ${row.on}, needs 1.1:1`);
  }
  for (const row of rows) {
    const low = row.lc < row.min;
    const high = row.max !== undefined && row.lc > row.max;
    if (low || high) errors.push(`contrast (${row.theme}): ${row.text} on ${row.on} is Lc ${row.lc.toFixed(1)}, ${low ? `needs ${row.min}` : `above ${row.max}`}`);
  }
  if (args.has("--report")) {
    for (const row of rows) console.log(`${row.theme.padEnd(5)} ${row.text.padEnd(22)} on ${row.on.padEnd(22)} Lc ${row.lc.toFixed(1).padStart(5)}  (min ${row.min}${row.max !== undefined ? `, max ${row.max}` : ""})`);
    for (const row of ratios) console.log(`${row.theme.padEnd(5)} --color-control-border on ${row.on.padEnd(22)} ${row.ratio.toFixed(2)}:1  (min 3:1)`);
    for (const row of chosen) console.log(`${row.theme.padEnd(5)} --color-control-on against its track on ${row.on.padEnd(22)} ${row.ratio.toFixed(2)}:1  (min 1.1:1)`);
  }
}

// ---------------------------------------------------------------- drift

function files(dir, ext, found = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) files(path, ext, found);
    else if (entry.name.endsWith(ext)) found.push(path);
  }
  return found;
}

const SPACING = new Set(["0", "1px", "auto", "inherit"]);
const stripComments = (css) => css.replace(/\/\*[\s\S]*?\*\//g, "");

/** Counts each rule's violations in one stylesheet; `inUi` for ui/'s own, which may style its classes. */
function cssViolations(css, inUi = false) {
  const body = stripComments(css);
  const count = { "raw color": 0, "px font-size": 0, "off-scale spacing": 0, "opacity dimming": 0, "literal z-index": 0, "50% radius": 0, "color-scheme": 0, "ui class selector": 0 };
  // Hex, rgb(), hsl(), the CSS Color 4 functions, and the named white and black, in declaration values.
  count["raw color"] = (body.match(/#[0-9a-fA-F]{3,8}\b|rgba?\(\s*\d|hsla?\(\s*[\d.]|\b(?:oklch|oklab|lch|lab)\(\s*[\d.]/g) ?? []).length
    + [...body.matchAll(/:\s*([^;{}]+)[;}]/g)].reduce((n, m) => n + (m[1].match(/(?<![-\w])(?:white|black)(?![-\w])/gi) ?? []).length, 0);
  // A size in px, in font-size or in the font shorthand ("font: 600 11.5px/1 ..."); use var(--text-*).
  count["px font-size"] = (body.match(/font-size:\s*[\d.]+px|(?:^|[;{\s])font:[^;}]*?\d(?:\.\d+)?px/g) ?? []).length;
  // A feature styling a ui component's internal class (.ui-button-label) breaks when ui.css changes;
  // style the component through its props, or its data-slot and data-variant attributes.
  if (!inUi) count["ui class selector"] = (body.match(/\.ui-[a-z][\w-]*/g) ?? []).length;
  count["literal z-index"] = (body.match(/(?:^|[;{\s])z-index:\s*-?\d/g) ?? []).length;
  count["50% radius"] = (body.match(/border-radius:\s*50%/g) ?? []).length;
  // The tokens are light-dark() values, resolved by each element's scheme: only tokens.css sets it, so
  // a region with its own scheme cannot ignore the theme chosen in Settings.
  count["color-scheme"] = (body.match(/(?:^|[;{\s])color-scheme:/g) ?? []).length;
  // Dimming with opacity drops text below its checked contrast; use --color-text-muted or -faint.
  // A disabled control dims by var(--opacity-disabled), which this does not count; animations are exempt.
  count["opacity dimming"] = body.split("\n").filter((line) => /opacity:\s*0?\.\d/.test(line) && !/@keyframes|\d+%\s*\{/.test(line)).length;
  for (const m of body.matchAll(/(?:^|[;{\s])(?:padding|margin|gap|row-gap|column-gap)(?:-[a-z-]+)?:\s*([^;}]+)/g)) {
    for (const part of m[1].trim().split(/\s+/)) {
      // Negative values count too: pull an edge back with calc(-1 * var(--space-*)), not a hand-written px.
      if (/^-?[\d.]+px$/.test(part) && !SPACING.has(part.replace(/^-/, "")) && Math.abs(Number.parseFloat(part)) <= 48) count["off-scale spacing"] += 1;
    }
  }
  return count;
}

// Input types the ui form controls do not cover, so a raw element is the right one.
const EXEMPT_INPUT_TYPES = new Set(["range", "color", "file", "hidden"]);

/** Raw <input>, <select> and <textarea> elements, without the exempt input types. */
function rawFormControls(source) {
  let n = 0;
  // A tag ends at the first ">" that is not part of an arrow function's "=>".
  for (const m of source.matchAll(/<(input|select|textarea)\b((?:=>|[^>])*)>/g)) {
    const type = /\btype=["']([a-z]+)["']/.exec(m[2])?.[1];
    if (m[1] === "input" && type !== undefined && EXEMPT_INPUT_TYPES.has(type)) continue;
    n += 1;
  }
  return n;
}

// Roles a ui component already provides with Radix's keyboard and focus handling (Menu, Dialog,
// Tabs, RadioGroup, Switch, Select): written by hand they come back without it.
const WIDGET_ROLES = /\brole=["'{]+(?:menu|menuitem|menuitemcheckbox|menuitemradio|dialog|alertdialog|tab|tablist|tabpanel|radio|radiogroup|switch|listbox|option)["'}]/g;

function tsxViolations(source, path) {
  const count = { "raw button": 0, "raw form control": 0, "raw details": 0, "inline font-size": 0, "hand-made widget": 0 };
  // The ui/ folder is where the raw elements belong; judged from the renderer, not the checkout's own path.
  if (!rel(renderer, path).startsWith("ui/")) {
    count["raw button"] = (source.match(/<button\b/g) ?? []).length;
    // A folded section is a ui Disclosure, so every one has the same chevron and focus ring.
    count["raw details"] = (source.match(/<details\b/g) ?? []).length;
    count["raw form control"] = rawFormControls(source);
    // Comments stripped first: a note such as "not role=dialog" is not a widget.
    const code = source.replace(/\/\*[\s\S]*?\*\/|(^|[^:])\/\/.*$/gm, "$1");
    count["hand-made widget"] = (code.match(WIDGET_ROLES) ?? []).length + (code.match(/\baria-modal\b|\bcreatePortal\(/g) ?? []).length;
  }
  count["inline font-size"] = (source.match(/fontSize:\s*["'`]?\d/g) ?? []).length;
  return count;
}

// Files whose inline <svg> elements are drawings, not icons.
const SVG_FILES = new Set([
  "queue/glyphs.tsx", // the task's completion circle, the agent's state mark and the providers' marks
  "remote/PairModal.tsx", // the pairing QR code
  "settings/analytics/charts.tsx", // charts
  "development/panels.tsx", // the project map
  "taskmap/DependencyTree.tsx", // the dependency graph's edges
  "walkthrough/Walkthrough.tsx", // the tour's dimmed backdrop
]);

function checkIcons() {
  for (const path of files(renderer, ".tsx")) {
    const file = rel(renderer, path);
    if (/<svg\b/.test(readFileSync(path, "utf8")) && !SVG_FILES.has(file)) {
      errors.push(`apps/desktop/src/renderer/${file}: inline <svg>. Use an icon from lucide-react (import { PlusIcon } from "lucide-react"), or add the file to SVG_FILES in scripts/check-design-system.mjs if it draws state or data, not an icon.`);
    }
  }
}

/** What to do instead, per rule: the line a developer reads when a count goes up. */
const HINTS = {
  "raw color": "Use a --color-* token from theme/tokens.css.",
  "px font-size": "Use a --text-* size from theme/tokens.css.",
  "off-scale spacing": "Use a --space-* step from theme/tokens.css; pull an edge back with calc(-1 * var(--space-*)).",
  "opacity dimming": "Use --color-text-muted or --color-text-faint; a disabled control uses var(--opacity-disabled).",
  "literal z-index": "Use a --z-* layer from theme/tokens.css.",
  "50% radius": "Use var(--radius-full).",
  "color-scheme": "Only tokens.css sets color-scheme; the tokens follow the theme chosen in Settings.",
  "ui class selector": "Style a ui component through its props, or select its [data-slot] and [data-variant] attributes, not its .ui-* classes.",
  "raw button": "Use Button or IconButton from ui/.",
  "raw form control": "Use TextInput, TextArea, Select, Checkbox or Switch from ui/.",
  "raw details": "Use Disclosure from ui/.",
  "inline font-size": "Use a --text-* size in the stylesheet.",
  "hand-made widget": "Use Menu or MenuButton, Dialog, Tabs, RadioGroup, Switch, Popover or Tooltip from ui/: they bring the keyboard and focus handling.",
};

function checkDrift() {
  const current = {};
  for (const path of files(renderer, ".css")) {
    const file = rel(root, path);
    if (file.endsWith("theme/tokens.css")) continue;
    const count = cssViolations(readFileSync(path, "utf8"), rel(renderer, path).startsWith("ui/"));
    if (Object.values(count).some((n) => n > 0)) current[file] = count;
  }
  for (const path of files(renderer, ".tsx")) {
    const file = rel(root, path);
    const count = tsxViolations(readFileSync(path, "utf8"), path);
    if (Object.values(count).some((n) => n > 0)) current[file] = count;
  }
  const baseline = existsSync(baselinePath) ? JSON.parse(readFileSync(baselinePath, "utf8")) : null;
  const rose = [];
  for (const [file, count] of Object.entries(current)) {
    for (const [rule, n] of Object.entries(count)) {
      const allowed = baseline?.[file]?.[rule] ?? 0;
      if (n > allowed) rose.push({ line: `${file}: ${n} ${rule} (allowed ${allowed})`, rule });
    }
  }
  if (args.has("--update")) {
    // The first baseline records every existing use; after that, --update only lowers counts.
    if (baseline !== null && rose.length > 0 && !args.has("--allow-increase")) {
      errors.push(...rose.map((r) => r.line), "check-design-system: --update would raise these counts; fix them, or pass --allow-increase as well");
      return;
    }
    writeFileSync(baselinePath, `${JSON.stringify(current, null, 2)}\n`);
    console.log(`check-design-system: wrote ${rel(root, baselinePath)}`);
    return;
  }
  // A missing baseline fails: writing one here would accept every violation it should count.
  if (baseline === null) {
    errors.push(`check-design-system: ${rel(root, baselinePath)} is missing; run with --update to write it`);
    return;
  }
  for (const { line, rule } of rose) errors.push(`${line}. ${HINTS[rule]}`);
  const improved = Object.entries(baseline).some(([file, count]) => Object.entries(count).some(([rule, n]) => (current[file]?.[rule] ?? 0) < n));
  if (improved) console.log("check-design-system: some counts went down; run with --update to lock them in.");
}

checkContrast();
checkDrift();
checkIcons();
if (errors.length > 0) {
  for (const error of errors) console.error(error);
  process.exit(1);
}
console.log("check-design-system: ok");
