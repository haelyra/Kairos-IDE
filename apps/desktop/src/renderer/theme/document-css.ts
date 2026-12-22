// What the appearance stores (appearance-prefs.ts, surface-style.ts, background-theme.ts,
// highlight-color.ts) write to: <html>'s attributes and a <style> element of their own, as small
// types so node tests pass stand-ins. Plus the one way they scope a rule to light or dark.

export type Mode = "dark" | "light";
export const MODES: readonly Mode[] = ["dark", "light"];

export type Root = { setAttribute(name: string, value: string): void; removeAttribute(name: string): void };
/** Writes a stylesheet's text; "" clears it. */
export type StyleSink = (css: string) => void;

export function documentRoot(): Root | null {
  try { return typeof document === "undefined" ? null : document.documentElement; } catch { return null; }
}

/** Writes CSS into the head's <style id={id}>, made on first use and removed when the CSS is empty. */
export function documentSink(id: string): StyleSink | null {
  if (typeof document === "undefined") return null;
  return (css) => {
    let el = document.getElementById(id);
    if (css === "") { el?.remove(); return; }
    if (el === null) {
      el = document.createElement("style");
      el.id = id;
      document.head.appendChild(el);
    }
    if (el.textContent !== css) el.textContent = css;
  };
}

/** `--color-<name>: <value>;` for each token. */
export const colorDeclarations = (tokens: Readonly<Record<string, string>>): string =>
  Object.entries(tokens).map(([name, value]) => `--color-${name}: ${value};`).join(" ");

/**
 * The two rules that set `declarations` in one appearance, so neither appearance's reaches the
 * other: under the OS appearance unless data-theme forces the other one, and under the forced one.
 * :root is doubled so they outrank tokens.css's rules whatever the load order. `scope` narrows
 * them to a descendant, e.g. " .qchat.orchestrator".
 */
export function appearanceRules(mode: Mode, declarations: string, scope = ""): string[] {
  const other: Mode = mode === "dark" ? "light" : "dark";
  return [
    `@media (prefers-color-scheme: ${mode}) { :root:root:not([data-theme="${other}"])${scope} { ${declarations} } }`,
    `:root:root[data-theme="${mode}"]${scope} { ${declarations} }`,
  ];
}
