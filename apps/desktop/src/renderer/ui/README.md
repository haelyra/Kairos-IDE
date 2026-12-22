# Kairos design system

The renderer's look comes from three layers. Each layer uses only the one below it.

1. **Tokens**, in `../theme/tokens.css`: every color, size, space, radius, shadow and duration, as CSS
   variables. Colors use `light-dark()`, so one variable serves both themes.
2. **Components**, in this folder: buttons, menus, dialogs, form controls, segmented controls,
   tabs, radio groups, badges, popovers, tooltips, page headers, confirmations and disclosures. Behavior (focus, keyboard, ARIA, placement) comes from
   [Radix](https://www.radix-ui.com/primitives); the look comes from `ui.css`, which reads tokens only.
3. **Features**, in the other folders (`queue/`, `supervise/`, `settings/` …): screens built from
   components. A feature stylesheet arranges things (flex, grid, gaps, widths). It does not restyle
   a component.

## What the interface is for

Kairos runs agents so its user can spend attention only where their judgment changes the result.
Every screen follows from that.

- **Only what needs the user is loud.** An agent that waits for an answer or an approval takes the
  warning color and says what it needs, in its own words when it has them. Working, idle and done
  are calm, in muted text. Nothing else uses the warning or danger colors.
- **Status reads the same everywhere.** The rail, Supervise, the toolbar, the phone and
  notifications use the same words, with the time in that state.
- **Show less by default.** Each control and line of text has to help often. The rest goes in a
  menu or in Settings with a good default. A control for one item shows on hover, on keyboard
  focus and on the selected item, and always on a touch screen.
- **One way to do each thing.** One menu for an item's actions, one place for each setting. When
  two controls do the same thing, one of them goes.
- **Words over icons, icons over badges.** An icon alone has a tooltip and an accessible name. A
  badge is for a fact the user scans across a list, such as a priority.
- **Not in the interface:** gradients, glows, colored shadows and pulsing animation; emoji or
  decorative icons in labels; all-caps labels; cards inside cards; marketing words; more than one
  accent color on a screen; placeholders that explain the feature instead of showing an example.

Before a screen is done, check it in light and dark, with the keyboard alone, at the 640 × 400
minimum window and at 1440 × 900, and on the phone layout.

## What to use

| Need | Use | Not |
|---|---|---|
| An action | `Button` (`primary` once per view, `secondary`, `ghost`, `danger`) | a raw `<button>` with its own CSS |
| A ghost button under or beside plain text (Stop syncing under a Mac's facts) | `Button flush`: its icon or label starts on the text's edge | a hand-written negative margin, which forgets the 1 px border |
| A name inside a sentence that opens something (a file in a reply) | `TextLink`: it wraps with the text | `Button` with `link`, which stays on one line |
| An action shown as an icon | `IconButton` (its `label` is the tooltip and the accessible name) | an icon with only a `title` |
| An icon | a `…Icon` component from `lucide-react` (`PlusIcon`, `ChevronDownIcon`). It is 14px (`LucideProvider` at the app roots), 16px in an `IconButton` and 14px in a small one (ui.css); pass `size={12}` only beside metadata text or as a caret | an inline `<svg>` (scripts/check-design-system.mjs fails it) |
| A list of actions or choices | `MenuButton` with `items` as data; `variant="ghost" size="sm" iconOnly` for a ⋯ menu. A single choice (a priority, a sort order) is `kind: "radio"` items; a nested list is `kind: "submenu"` | a hand-made popover |
| 2 to 4 views or modes | `SegmentedControl` | a row of toggled buttons |
| Views of one area, one at a time (Settings' sections, chat tabs, pages) | `Tabs` with `TabList`, `Tab` and a `TabPanel` per tab; tabs over one shared region give each `Tab` its `aria-controls` instead; a close button goes beside its `Tab`, never inside | buttons with `role="tab"` and hand-written arrow keys |
| One choice whose options show more than a word (a device, a color) | `RadioGroup` with `RadioItem`s (`variant="card"` or `"swatch"`) | buttons with `role="radio"` |
| A modal | `Dialog` | a fixed `div` with a backdrop |
| A form's Cancel and submit buttons | `FormActions` (stays visible in a dialog) | a `div` of buttons after the fields |
| A floating panel beside a control (details, a small form, a search) | `Popover` with a `PopoverTrigger` (or a `PopoverAnchor` to place it by another element) and a `PopoverContent` with an `aria-label` | a portal placed with `getBoundingClientRect` and a document `mousedown` listener |
| A form field | `Field` around `TextInput`, `TextArea`, `Select`, `Switch` or `Checkbox` | a label and input styled per screen |
| A state | `StatusDot`, `Badge` (give a bare count a `label`, such as "3 need you") | a colored span |
| A message above content (paused updates, a failed load, a request to approve) | `Banner` with a `tone` when it is a warning or failure, and its buttons in `actions` (`link` or `sm` buttons) | a tinted box with its own dot and spacing |
| Text only screen readers need | `VisuallyHidden` | `aria-label` on a span, which screen readers ignore |
| A keyboard shortcut | `Kbd` | text in a span |
| Something loading | `Spinner` | a feature's own rotating CSS |
| A right-click menu on a row | `ContextMenuArea` with the row's `items` | a hand-positioned popover |
| A page over the workbench (Settings, Schedule, the task map) | `PageHeader` (back chevron, title, actions) with `usePageEscape` and `useFocusReturn` | a page's own header, close button and Escape listener |
| An inline "are you sure?" | `ConfirmStrip` | a row of buttons that swaps in for the menu |
| A section folded behind one line ("Advanced", "Past reports") | `Disclosure` | a raw `<details>` with its own summary styles |
| Lines added and removed | `DiffCounts` | "+4 −0" built by hand |

Import from `ui/index.js` only.

## Rules

- **Text is a solid color.** Use `--color-text` or `--color-text-muted`; `--color-text-faint` is
  for placeholders and disabled text only. Never dim text with `opacity`: it lowers contrast
  unevenly and fails the contrast check. `opacity` is for disabled controls
  (`--opacity-disabled`) and for showing or hiding an element.
- **Color carries meaning.** Gray is the default. A status color (`--color-warning`,
  `--color-danger`, `--color-review` …) appears only where the user has to act or look.
  The accent marks the one primary action and the focused item.
- **Sizes come from the scale.** Font sizes are `--text-xs` (12 px, the smallest) to `--text-2xl`;
  body text is `--text-base` (14 px). Spacing is `--space-*`, control heights `--control-sm/md/lg`.
- **Show less by default.** A control that most people never change belongs in Settings or
  behind a menu or an Options toggle, with a good default. Hover-only controls (the ⋯ on a card)
  also appear on keyboard focus and on the selected item.
- **Sticky bars sit on the scroller's edge.** A sticky offset counts from inside the scroller's
  padding, so `top: 0` in a padded scroller leaves a strip that content scrolls through. Name the
  scroller's padding as a custom property and have the bar undo it in both its offset and its
  margin, as the queue rail's header (`--rail-pad-*`, queue.css) and a dialog form's `FormActions`
  row (`--dialog-body-pad-*`, ui.css) do: `top: calc(-1 * var(--rail-pad-top))` with the same
  negative margin. Never repeat the padding's value by hand.
- **Pages give focus back.** A page that opens over the workbench (Settings, Schedule, the task
  map) calls `useFocusReturn()`, so closing it returns focus to whatever opened it, as a dialog does.
- **Inline editors and confirmations give focus back.** An inline editor calls
  `useFocusAfterEdit()` with the element it replaced; an inline "are you sure?" is a
  `ConfirmStrip`, which takes focus on Keep, keeps on Escape and returns focus when it closes.
- **Nothing overlaps at the smallest window.** The window can be 640 × 400. A row of controls
  decides what gives way: a title shrinks to an ellipsis, a label turns into its icon (a container
  query on the row hides the label with `clip-path`, so screen readers still read it, and the
  tooltip names it), or the row wraps. Controls themselves keep their size (`flex-shrink: 0`).
  The screenshot runner's layout audit (`--size 640x400`) reports overlaps and a page wider than
  the window.
- **Logic stays out of portals.** Menus, dialogs and popovers render through portals, which
  `renderToStaticMarkup` does not output. Build menu items in a plain function
  (`railViewItems`, `resolveItems`) and put a dialog's content in its own component, so tests
  can render and check them.

## Component conventions

- **One element, native props.** A component wraps one element and takes that element's props
  (`ComponentProps<"button">`), spreading them last, so `aria-*`, `title`, handlers and `ref` all
  pass through. Its props type is exported as `<Name>Props`.
- **`data-slot` names the part** (`button`, `menu-trigger`, `switch`, `field` …). Feature CSS
  that must reach a component selects `[data-slot="…"]`, never its internal class names.
- **State is in data attributes.** Radix sets `data-state` (`open`, `checked`, `on`) and
  `data-disabled`; buttons add `data-variant` and `data-size`. Style states with these, not
  with extra class props.
- **Data in, not markup.** Menus take `items` as a function returning `MenuItem[]`, built
  when the menu opens (a submenu's items when the submenu opens). Below 600 px a submenu
  opens under its row instead of beside it. Right-click menus on rows use
  `ContextMenuArea` with the same items.
- **Names come from visible text.** A `Switch` or `Checkbox` is named by its `label` and described
  by its `description`; `ariaLabel` is only for a control with no visible label. Inside a `Field`,
  pass the Field's `id` and `aria-describedby` to the control.
- **Tooltips** share one `TooltipProvider` at the app root (`main.tsx`), so moving between
  tooltips shows the next at once. `IconButton` and an `iconOnly` `MenuButton` show their name in
  one; `Button` takes a `tooltip` for a shortcut or a longer hint. A disabled `IconButton`, or a
  disabled `Button` with a `tooltip`, stays hoverable and focusable (`aria-disabled`) so its tooltip
  still opens: say there why it is off.

## Adding a component

Add one when the same piece appears on two screens. Put it in this folder with a header
comment saying when to use it, give it a `ui-` class in `ui.css` that reads tokens only, export
it from `index.ts`, and keep `className` for layout. Prefer a Radix primitive for anything
with focus or keyboard behavior.

## Checks

`pnpm run check:design` (part of `ci:fast`, `ci:quick` and `verify`) runs
`scripts/check-design-system.mjs`:

- **Contrast:** every text token on every surface, in both themes, with APCA. Body text needs
  Lc 75 or more (and at most 92 in dark mode), muted text Lc 60 to 73, faint text Lc 45 (faint is
  for placeholders and disabled text only), tooltip text Lc 75 to 92. The edge of an unfilled
  control (`--color-control-border`: a checkbox, an unchecked switch, an input) needs 3:1 against
  every surface.
- **Drift:** raw colors (hex, `rgb()`, `hsl()`, `oklch()`, `white`, `black`), pixel font sizes
  (also in the `font` shorthand), off-scale spacing (negative too), literal z-index values (use a
  `--z-*` layer; a local order between siblings stays literal and counted), `border-radius: 50%`
  (use `--radius-full`), opacity-dimmed text and `.ui-*` class selectors (use a component's props,
  or its `data-slot` and `data-variant`) in feature CSS,
  and raw `<button>`, `<input>`, `<select>`, `<textarea>` and `<details>` elements (range, color, file and
  hidden inputs are exempt), hand-made widgets (menu, dialog, tab, radio, switch and listbox roles,
  `aria-modal`, `createPortal`) and inline font sizes in feature components, counted per file
  against `scripts/design-system-baseline.json`. A count may only go down. After moving a screen
  onto the components, run `node scripts/check-design-system.mjs --update` to lower its numbers,
  and `--report` to list what remains.
