// Reads the design system's controls out of server-rendered markup, so tests check what a control
// is named and whether it is on without depending on attribute order.

const escape = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * The ui Switch or Checkbox whose visible label starts with `label` (a badge may follow it).
 * Returns undefined when there is none. `description` is the text the control's aria-describedby
 * points at, when it has a description line.
 */
export function checkControl(html, label) {
  const id = new RegExp(`<label for="([^"]+)" class="ui-check-label">${escape(label)}(?=[\\s<])`).exec(html)?.[1];
  if (id === undefined) return undefined;
  const tag = new RegExp(`<button[^>]*role="(?:switch|checkbox)"[^>]*\\sid="${escape(id)}"[^>]*>`).exec(html)?.[0];
  if (tag === undefined) return undefined;
  const describedBy = /aria-describedby="([^"]*)"/.exec(tag)?.[1].split(" ") ?? [];
  const description = describedBy.map((ref) => new RegExp(`id="${escape(ref)}"[^>]*>([^<]*)<`).exec(html)?.[1]).find((text) => text !== undefined);
  return {
    tag,
    role: /role="(switch|checkbox)"/.exec(tag)[1],
    checked: /aria-checked="true"/.test(tag),
    disabled: /\sdisabled=""/.test(tag),
    ariaLabel: /aria-label="([^"]*)"/.exec(tag)?.[1],
    describedBy,
    description,
  };
}
