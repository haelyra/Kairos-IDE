// The design system's components (src/renderer/ui): what they render and when they build it.
// Menus and dialogs render in portals, which server rendering skips, so menu item rendering is
// checked through MenuItemList with plain stand-ins for the Radix parts.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createElement, Fragment } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Badge, Banner, Button, Checkbox, ContextMenuArea, Field, MenuButton, Popover, PopoverAnchor, PopoverContent, PopoverTrigger, RadioGroup, RadioItem, SegmentedControl, Switch, Tab, TabList, TabPanel, Tabs } from "../dist/renderer/ui/index.js";
import { MenuItemList } from "../dist/renderer/ui/Menu.js";
import { ConfirmStrip, Disclosure } from "../dist/renderer/ui/index.js";
import { SettingToggle } from "../dist/renderer/settings/primitives.js";
import { checkControl } from "./ui-markup.mjs";

const html = (type, props, ...children) => renderToStaticMarkup(createElement(type, props, ...children));

/** Stand-ins for the Radix menu parts: each renders a div naming the part and the props a test reads. */
function fakeParts(options = {}) {
  const part = (name, read = () => ({})) => (props) => createElement("div", { "data-part": name, ...read(props), "data-class": props.className }, props.children);
  return {
    Item: part("item", (p) => ({ "data-disabled": p.disabled ? "" : undefined, "data-variant": p["data-variant"] })),
    CheckboxItem: part("checkbox-item", (p) => ({ "data-checked": String(p.checked) })),
    RadioGroup: part("radio-group", (p) => ({ "data-value": p.value })),
    RadioItem: part("radio-item", (p) => ({ "data-value": p.value })),
    Separator: part("separator"),
    Label: part("label"),
    Sub: (props) => createElement(Fragment, null, props.children),
    SubTrigger: part("sub-trigger"),
    // A closed submenu renders no content, as Radix does.
    SubContent: options.subOpen === true ? part("sub-content") : () => null,
    Portal: (props) => createElement(Fragment, null, props.children),
  };
}

test("a menu builds its items only when it opens", () => {
  let built = 0;
  const items = () => { built += 1; return [{ label: "Rename", onSelect() {} }]; };
  const trigger = html(MenuButton, { label: "⋯", ariaLabel: "More", items });
  assert.match(trigger, /aria-haspopup="menu"/);
  html(MenuButton, { label: "Open", ariaLabel: "Open", items, onPrimary() {} });
  html(ContextMenuArea, { items }, createElement("div", null, "row"));
  assert.equal(built, 0, "a closed menu never calls items()");
  const open = html(MenuItemList, { items, parts: fakeParts() });
  assert.equal(built, 1, "the open menu builds them once");
  assert.match(open, /data-part="item" data-class="ui-menu-item"><span class="ui-menu-check" aria-hidden="true"><\/span><span class="ui-menu-label">Rename<\/span>/);
});

test("radio items next to each other with the same group form one single-choice group", () => {
  const pick = () => {};
  const items = [
    { kind: "section", label: "Priority" },
    { kind: "radio", group: "priority", label: "Critical", checked: false, onSelect: pick },
    { kind: "radio", group: "priority", label: "High", checked: true, onSelect: pick },
    { kind: "radio", group: "priority", label: "Medium", checked: false, onSelect: pick },
    { kind: "separator" },
    { kind: "radio", group: "sort", label: "Newest", checked: false, onSelect: pick },
    { label: "Show archived", checked: true, onSelect: pick },
    { label: "Delete", danger: true, onSelect: pick },
  ];
  const out = html(MenuItemList, { items, parts: fakeParts() });
  const groups = [...out.matchAll(/<div data-part="radio-group" data-value="([^"]*)">(.*?)<\/div><\/div>(?=<div data-part="(?:separator|checkbox-item)")/g)];
  assert.match(out, /^<div data-part="label" data-class="ui-menu-section">Priority<\/div>/);
  assert.equal(groups.length, 2, "one group per run of radio items");
  assert.equal(groups[0][1], "1", "the group's value is its checked item");
  assert.deepEqual([...groups[0][2].matchAll(/class="ui-menu-label">([^<]+)</g)].map((m) => m[1]), ["Critical", "High", "Medium"]);
  assert.match(groups[0][2], /data-value="1" data-class="ui-menu-item"><span class="ui-menu-check" aria-hidden="true"><svg/, "the chosen item shows the check");
  assert.match(groups[0][2], /data-value="0" data-class="ui-menu-item"><span class="ui-menu-check" aria-hidden="true"><\/span>/, "the others show none");
  assert.equal(groups[1][1], "", "a group with nothing checked has no value");
  assert.match(out, /data-part="checkbox-item" data-checked="true" data-class="ui-menu-item">/, "an item with checked stays an on/off toggle");
  assert.match(out, /data-part="item" data-variant="danger" data-class="ui-menu-item">/, "a danger item says so in data-variant");
});

test("a submenu shows a chevron and builds its items only when it opens", () => {
  let built = 0;
  const items = [{
    kind: "submenu", label: "Priority", hint: "High",
    items: () => { built += 1; return [{ kind: "radio", group: "p", label: "Low", checked: false, onSelect() {} }]; },
  }];
  const closed = html(MenuItemList, { items, parts: fakeParts() });
  assert.equal(built, 0);
  assert.match(closed, /data-part="sub-trigger" data-class="ui-menu-item"><span class="ui-menu-check" aria-hidden="true"><\/span><span class="ui-menu-label">Priority<\/span><span class="ui-menu-hint">High<\/span><span class="ui-menu-chevron" aria-hidden="true"><svg/);
  const open = html(MenuItemList, { items, parts: fakeParts({ subOpen: true }) });
  assert.equal(built, 1);
  assert.match(open, /data-part="sub-content" data-class="ui-menu"><div data-part="radio-group" data-value=""><div data-part="radio-item" data-value="0"[^>]*>.*>Low</);
  const fixed = html(MenuItemList, { items: [{ kind: "submenu", label: "Status", items: [{ label: "Done", onSelect() {} }] }], parts: fakeParts({ subOpen: true }) });
  assert.match(fixed, />Done</, "a submenu also takes a plain array");
});

test("an icon-only menu trigger names itself in the ui tooltip, not the native title", () => {
  const icon = html(MenuButton, { label: "⋯", ariaLabel: "More options", title: "More options for this task", variant: "ghost", iconOnly: true, items: () => [] });
  assert.doesNotMatch(icon, /title=/);
  assert.match(icon, /aria-label="More options"/);
  assert.match(icon, /data-state="closed"/, "the trigger keeps the menu's data-state");
  const text = html(MenuButton, { label: "Sort", ariaLabel: "Sort", title: "Sort the list", variant: "ghost", items: () => [] });
  assert.match(text, /title="Sort the list"/, "a text trigger keeps its title");
});

test("Button takes a tooltip and keeps title", () => {
  const out = html(Button, { tooltip: "Launch (⌘↩)", title: "native" }, "Launch");
  assert.match(out, /<button data-slot="button"[^>]*title="native"[^>]*data-state="closed"><span class="ui-button-label">Launch<\/span><\/button>/);
  assert.doesNotMatch(html(Button, {}, "Plain"), /data-state/);
});

test("a switch is named by its label and described by its description, outside the label", () => {
  const out = html(Switch, { checked: true, onCheckedChange() {}, label: "Watch agents", description: "Reads every agent's status." });
  const control = checkControl(out, "Watch agents");
  assert.equal(control.role, "switch");
  assert.equal(control.checked, true);
  assert.equal(control.ariaLabel, undefined);
  assert.equal(control.description, "Reads every agent&#x27;s status.");
  assert.match(out, /<label for="[^"]+" class="ui-check-label">Watch agents<\/label><span id="[^"]+-description" class="ui-check-description">/, "the description is not inside the label");
});

test("Switch and Checkbox take an id and aria-describedby, so they work inside Field", () => {
  const out = html(Field, { label: "Sync", hint: "Across your Macs", children: (id, describedBy) => createElement(Switch, { id, "aria-describedby": describedBy, checked: false, onCheckedChange() {} }) });
  const [, labelFor] = /<label class="ui-field-label" for="([^"]+)">Sync<\/label>/.exec(out);
  const [, hintId] = /<div class="ui-field-hint" id="([^"]+)">Across your Macs<\/div>/.exec(out);
  assert.match(out, new RegExp(`role="switch"[^>]*id="${labelFor}"[^>]*aria-describedby="${hintId}"`));
  const box = html(Checkbox, { id: "own", "aria-describedby": "extra", checked: false, onCheckedChange() {}, label: "Keep", description: "More" });
  assert.match(box, /role="checkbox"[^>]*id="own"[^>]*aria-describedby="extra own-description"/, "its own description joins the ids it was given");
  assert.match(html(Checkbox, { checked: false, onCheckedChange() {}, ariaLabel: "Use Codex" }), /role="checkbox"[^>]*aria-label="Use Codex"/, "a check without a visible label takes ariaLabel");
});

test("SettingToggle leaves the name to its visible label and badge, and the detail to the description", () => {
  const out = html(SettingToggle, { label: "Watch agents", badge: "Experimental", detail: "Reads status.", checked: false, onChange() {} });
  const control = checkControl(out, "Watch agents");
  assert.equal(control.ariaLabel, undefined);
  assert.equal(control.description, "Reads status.");
  assert.match(out, /class="ui-check-label">Watch agents <span data-slot="badge"[^>]*>Experimental<\/span><\/label>/);
  const named = html(SettingToggle, { label: "Daily report", ariaLabel: "Daily report: run on a schedule", checked: false, onChange() {} });
  assert.equal(checkControl(named, "Daily report").ariaLabel, "Daily report: run on a schedule", "an ariaLabel that adds context after the label applies");
});

test("a badge's tone shows without a dot; a label replaces a bare count for screen readers", () => {
  assert.match(html(Badge, { tone: "danger" }, "Failed"), /class="ui-badge ui-tone-danger ui-badge-soft">Failed</);
  assert.match(html(Badge, { tone: "warning", dot: true }, "Demo"), /class="ui-badge ui-tone-warning"><span class="ui-dot"/, "with a dot, the dot carries the tone");
  assert.match(html(Badge, {}, "Experimental"), /class="ui-badge ui-tone-neutral">Experimental</);
  assert.match(html(Badge, { tone: "warning", label: "3 need you" }, "3"),
    /<span aria-hidden="true">3<\/span><span data-slot="visually-hidden" class="ui-visually-hidden">3 need you<\/span>/);
  const css = readFileSync(new URL("../src/renderer/ui/ui.css", import.meta.url), "utf8");
  assert.match(css, /\.ui-badge\.ui-badge-soft \{ background: var\(--ui-tone-soft\); color: var\(--ui-tone\); \}/, "a toned text badge is the tone's color on its tint");
  for (const tone of ["info", "success", "warning", "danger", "review"]) assert.match(css, new RegExp(`\\.ui-tone-${tone} \\{ --ui-tone: var\\(--color-${tone}\\); --ui-tone-soft: var\\(--color-${tone}-soft\\); \\}`));
  assert.match(css, /\.ui-visually-hidden \{[^}]*clip: rect\(0 0 0 0\)/);
});

test("a segmented count can carry a tone and a spoken label", () => {
  const out = html(SegmentedControl, { ariaLabel: "Mode", value: "a", onValueChange() {}, options: [{ value: "a", label: "Supervise" }, { value: "b", label: "Prototype", count: 2, countLabel: "2 waiting on you", countTone: "warning" }] });
  assert.match(out, /><span class="ui-segmented-label">Prototype<\/span><span class="ui-segmented-count ui-tone-warning" aria-hidden="true">2<\/span><span data-slot="visually-hidden" class="ui-visually-hidden">2 waiting on you<\/span>/);
  const plain = html(SegmentedControl, { ariaLabel: "Tabs", value: "a", onValueChange() {}, options: [{ value: "a", label: "Focus", count: 3 }] });
  assert.match(plain, /><span class="ui-segmented-label">Focus<\/span><span class="ui-segmented-count">3<\/span><\/button>/);
});

test("Tabs: the chosen tab is selected and controls the one panel shown; other panels stay empty and hidden", () => {
  const out = html(Tabs, { value: "b", onValueChange() {}, className: "layout" },
    createElement(TabList, { "aria-label": "Sections" },
      createElement(Tab, { value: "a" }, "General"),
      createElement(Tab, { value: "b", title: "Help" }, "Agents"),
      createElement(Tab, { value: "c", disabled: true }, "Devices")),
    createElement(TabPanel, { value: "a" }, "General body"),
    createElement(TabPanel, { value: "b" }, "Agents body"));
  assert.match(out, /^<div [^>]*data-slot="tabs" class="ui-tabs layout"/);
  assert.match(out, /<div role="tablist" aria-orientation="horizontal" data-slot="tab-list" class="ui-tab-list" aria-label="Sections"/);
  const tabs = [...out.matchAll(/<button[^>]*role="tab"[^>]*>([^<]*)<\/button>/g)];
  assert.deepEqual(tabs.map((m) => m[1]), ["General", "Agents", "Devices"]);
  assert.ok(tabs.every((m) => /data-slot="tab" class="ui-tab"/.test(m[0])));
  const chosen = tabs[1][0];
  assert.match(chosen, /aria-selected="true"/);
  assert.match(chosen, /data-state="active"/);
  assert.match(chosen, /title="Help"/);
  assert.match(tabs[0][0], /aria-selected="false"/);
  assert.match(tabs[2][0], /disabled=""/);
  const id = (tag, attr) => new RegExp(`${attr}="([^"]+)"`).exec(tag)?.[1];
  const panel = /<div[^>]*role="tabpanel"[^>]*>Agents body<\/div>/.exec(out)?.[0] ?? "";
  assert.ok(panel !== "", "the chosen panel renders its content");
  assert.equal(id(chosen, "aria-controls"), id(panel, "id"), "the tab controls its panel");
  assert.equal(id(panel, "aria-labelledby"), id(chosen, "id"), "the panel is named by its tab");
  assert.match(panel, /data-slot="tab-panel" class="ui-tab-panel"/);
  assert.doesNotMatch(out, /General body/, "an unchosen panel does not mount its content");
  assert.match(out, /<div[^>]*role="tabpanel"[^>]*hidden=""[^>]*><\/div>/);
  // A strip over one shared region names it in place of a panel per tab.
  const shared = html(Tabs, { value: "0", onValueChange() {} }, createElement(TabList, null, createElement(Tab, { value: "0", "aria-controls": "grid" }, "Page 1")));
  assert.match(shared, /role="tab"[^>]*aria-controls="grid"/);
});

test("RadioGroup: one checked item, card and swatch variants, disabled items, and the group's name", () => {
  const out = html(RadioGroup, { "aria-label": "Device", value: "mac", onValueChange() {} },
    createElement(RadioItem, { value: "mac", className: "row" }, "MacBook"),
    createElement(RadioItem, { value: "tower", disabled: true }, "tower"),
    createElement(RadioItem, { value: "green", variant: "swatch", "aria-label": "Green", title: "Green", style: { background: "var(--x)" } }));
  assert.match(out, /^<div role="radiogroup"[^>]*data-slot="radio-group" class="ui-radio-group" aria-label="Device"/);
  const items = [...out.matchAll(/<button[^>]*role="radio"[^>]*>([^<]*)<\/button>/g)];
  assert.equal(items.length, 3);
  assert.match(items[0][0], /aria-checked="true" data-state="checked" value="mac" data-slot="radio-item" data-variant="card" class="ui-radio-item row"/);
  assert.equal(items[0][1], "MacBook", "a card is named by its text");
  assert.match(items[1][0], /aria-checked="false"[^>]*disabled=""[^>]*data-variant="card"/);
  assert.match(items[2][0], /data-variant="swatch"[^>]*aria-label="Green" title="Green" style="background:var\(--x\)"/);
  assert.equal((out.match(/aria-checked="true"/g) ?? []).length, 1);
});

test("ui.css reads tokens only, and every control uses one disabled opacity and the focus ring", () => {
  const css = readFileSync(new URL("../src/renderer/ui/ui.css", import.meta.url), "utf8").replace(/\/\*[\s\S]*?\*\//g, "");
  assert.deepEqual(css.match(/#[0-9a-fA-F]{3,8}\b|rgba?\(\s*\d/g) ?? [], [], "no raw colors");
  for (const control of ["button", "segmented-item", "input", "switch", "checkbox", "tab", "radio-item"]) {
    // A button disabled with a tooltip uses aria-disabled (ui/Button), and dims the same.
    const state = control === "button" ? ':is\\(:disabled, \\[aria-disabled="true"\\]\\)' : ":disabled";
    assert.match(css, new RegExp(`\\.ui-${control}${state} \\{ opacity: var\\(--opacity-disabled\\);`), `${control} dims with --opacity-disabled`);
  }
  assert.match(css, /\.ui-radio-item\[data-variant="card"\]:disabled \{ opacity: 1; color: var\(--color-text-muted\);/, "a disabled card stays readable: its reason is text");
  assert.match(css, /\.ui-input:focus \{ outline: none; border-color: var\(--color-focus\); box-shadow: var\(--focus-ring\); \}/);
  for (const part of ["ui-checkbox", "ui-input"]) assert.match(css, new RegExp(`\\.${part} \\{[^}]*border: 1px solid var\\(--color-control-border\\)`), `${part} has a 3:1 edge`);
  assert.match(css, /\.ui-switch \{[^}]*background: var\(--color-control-border\)/, "an unchecked switch has a 3:1 track");
  assert.match(css, /--radix-dropdown-menu-content-available-height, var\(--radix-context-menu-content-available-height/, "context menus get a max height too");
});

test("Banner: the dot leads the first line only when there is a tone, and actions sit inside the body after the text", () => {
  const plain = renderToStaticMarkup(createElement(Banner, { role: "note" }, "Showing the soonest 50."));
  assert.equal(plain, '<div data-slot="banner" data-tone="neutral" class="ui-banner" role="note"><div class="ui-banner-body"><div class="ui-banner-text">Showing the soonest 50.</div></div></div>');
  const warn = renderToStaticMarkup(createElement(Banner, { tone: "warning", actions: createElement(Button, { size: "sm" }, "Retry") }, "Live updates paused."));
  assert.match(warn, /^<div data-slot="banner" data-tone="warning" class="ui-banner"><span data-slot="status-dot" data-tone="warning"[^>]*><\/span><div class="ui-banner-body"><div class="ui-banner-text">Live updates paused\.<\/div><div class="ui-banner-actions"><button/);
  // Spacing comes from ui.css alone: the dot centers on the first line, and a wrapped line starts under the text.
  const css = readFileSync(new URL("../src/renderer/ui/ui.css", import.meta.url), "utf8");
  assert.match(css, /\.ui-banner > \[data-slot="status-dot"\] \{ margin-top: calc\(\(1lh - 6px\) \/ 2\); \}/);
});

test("Popover: the trigger carries the dialog's ARIA and state; the panel renders in a portal, above dialogs", () => {
  const popover = (open) => html(Popover, { open, onOpenChange() {} },
    createElement(PopoverTrigger, { asChild: true }, createElement(Button, null, "Details")),
    createElement(PopoverContent, { "aria-label": "Details" }, "Inside"));
  assert.match(popover(false), /^<button data-slot="button"[^>]* aria-haspopup="dialog" aria-expanded="false" data-state="closed"><span class="ui-button-label">Details<\/span><\/button>$/);
  const open = popover(true);
  assert.match(open, /aria-expanded="true"[^>]*data-state="open"/);
  assert.doesNotMatch(open, /Inside/, "the panel is a portal, which server rendering skips");
  // An anchor stands in for the trigger as the element the panel is placed by.
  assert.equal(html(Popover, { open: false }, createElement(PopoverAnchor, { className: "spot" })), '<div class="spot"></div>');
  const css = readFileSync(new URL("../src/renderer/ui/ui.css", import.meta.url), "utf8");
  assert.match(css, /\.ui-popover \{\n  z-index: calc\(var\(--z-dialog\) \+ 1\);/, "a popover opened from a sheet stacks above it");
});

test("escapeClaimed: an Escape something handled is claimed; an untouched one is not", async () => {
  const { escapeClaimed } = await import("../dist/renderer/ui/index.js");
  const handled = new Event("keydown", { cancelable: true });
  handled.preventDefault();
  assert.equal(escapeClaimed(handled), true);
  assert.equal(escapeClaimed(new Event("keydown", { cancelable: true })), false);
});

test("ConfirmStrip is named by its visible question, so a screen reader hears it once; Keep comes first", () => {
  const out = html(ConfirmStrip, { message: "Cancel this task? Its agents stay.", action: "Cancel task", danger: true, onKeep() {}, onConfirm() {} });
  const id = /aria-labelledby="([^"]+)"/.exec(out)?.[1];
  assert.ok(id !== undefined, "labelled by an element");
  assert.match(out, new RegExp(`id="${id}" class="ui-confirm-message">Cancel this task\\? Its agents stay\\.<`));
  assert.doesNotMatch(out, /aria-label=|aria-describedby=/, "no second copy of the question");
  assert.match(out, />Keep<\/span><\/button><button[^>]*data-variant="danger"[^>]*><span class="ui-button-label">Cancel task</);
});

test("Disclosure is a native details element with its summary first", () => {
  const out = html(Disclosure, { summary: "Advanced", open: true, className: "x" }, createElement("p", null, "Body"));
  assert.match(out, /^<details data-slot="disclosure" class="ui-disclosure x" open=""><summary class="ui-disclosure-summary">Advanced<\/summary><p>Body<\/p><\/details>$/);
});
