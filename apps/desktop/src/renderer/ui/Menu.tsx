// Menus, on Radix: keyboard navigation, typeahead, focus return and collision-aware placement.
//
// MenuButton takes its items as data (MenuItem), built when the menu opens, so the items
// always read current state and a closed menu costs nothing. With `onPrimary`, a click runs that
// action and the menu opens on right-click instead (a context menu at the pointer). With
// `contextMenu`, a right-click opens the same menu at the pointer as well as a click below it.
//
// Item kinds:
//   item       an action; `checked` makes it an on/off toggle with a check
//   radio      one choice of a single-choice group (a priority, a sort order); radio items next
//              to each other with the same `group` form one group, and the `checked` one is chosen
//   submenu    a nested menu; its `items` are built when it opens. It opens beside its row, or under
//              it in a window too narrow for two menus side by side
//   section    a small heading over the items after it
//   note       plain text above the actions (a document's description)
//   separator  a line between groups
import { CheckIcon, ChevronDownIcon, ChevronRightIcon } from "lucide-react";
import { ContextMenu, DropdownMenu } from "radix-ui";

import { Fragment, useEffect, useRef, useState, type MouseEvent as ReactMouseEvent, type ReactNode } from "react";
import type { ButtonSize } from "./Button.js";
import { cx } from "./cx.js";
import { Tooltip } from "./Tooltip.js";
import { useMediaQuery } from "./use-media-query.js";

export type MenuActionItem = { kind?: "item"; label: string; onSelect: () => void; checked?: boolean; disabled?: boolean; danger?: boolean; hint?: string };
export type MenuRadioItem = { kind: "radio"; group: string; label: string; checked: boolean; onSelect: () => void; disabled?: boolean; hint?: string };
export type MenuSubmenuItem = { kind: "submenu"; label: string; items: MenuItems; hint?: string; disabled?: boolean };

export type MenuItem =
  | MenuActionItem
  | MenuRadioItem
  | MenuSubmenuItem
  | { kind: "section"; label: string }
  | { kind: "note"; label: string }
  | { kind: "separator" };

/** A menu's items, or a function that builds them when the menu opens. */
export type MenuItems = MenuItem[] | (() => MenuItem[]);

/** Joins groups of items with a separator between those that have any. */
export const menuGroups = (...groups: MenuItem[][]): MenuItem[] =>
  groups.filter((group) => group.length > 0).flatMap((group, i) => i === 0 ? group : [{ kind: "separator" as const }, ...group]);

/** A menu is portaled, but React passes its events up to the trigger's ancestors: a right-click
 *  on an open menu must not reach a context-menu area around its trigger and open another. */
const stopContextMenu = (event: ReactMouseEvent) => event.stopPropagation();

export type MenuButtonProps = {
  label: ReactNode;
  ariaLabel: string;
  /** The trigger's look, as Button's; "text" reads as words (an agent's status), with no box, and
   *  `className` gives it its size, weight and color. Without a variant the trigger is unstyled (older call sites). */
  variant?: "ghost" | "secondary" | "text";
  size?: ButtonSize;
  /** A square trigger holding only an icon (a ⋯ menu). Its tooltip is `title`, or `ariaLabel` without one.
   *  `ariaLabel` starts with the tooltip's words, so someone who says what they see (Voice Control)
   *  reaches it: title "Task options", ariaLabel "Task options for KAI-12". */
  iconOnly?: boolean;
  className?: string;
  title?: string;
  disabled?: boolean;
  align?: "start" | "end";
  items: MenuItems;
  onPrimary?: () => void;
  /** A right-click opens the same menu too, at the pointer. */
  contextMenu?: boolean;
  /**
   * The menu closed with its trigger hidden (a choice swapped it for another control), so focus
   * cannot go back to it: the owner gives it to the control that stands in.
   */
  onTriggerHidden?: () => void;
};

/**
 * The item parts a menu renders with. Dropdown and context menus share them; only the root,
 * trigger and content differ. Tests pass plain stand-ins, since Radix renders menu content in a
 * portal that server rendering skips.
 */
export type MenuParts = Pick<typeof DropdownMenu, "Item" | "Group" | "CheckboxItem" | "RadioGroup" | "RadioItem" | "Separator" | "Label" | "Sub" | "SubTrigger" | "SubContent" | "Portal">;

type Row = Exclude<MenuItem, MenuRadioItem> | { kind: "radio-group"; group: string; items: MenuRadioItem[] };

/** Gathers radio items that sit next to each other with the same group into one row. */
function rows(items: MenuItem[]): Row[] {
  const out: Row[] = [];
  for (const item of items) {
    if (item.kind !== "radio") { out.push(item); continue; }
    const last = out[out.length - 1];
    if (last !== undefined && last.kind === "radio-group" && last.group === item.group) last.items.push(item);
    else out.push({ kind: "radio-group", group: item.group, items: [item] });
  }
  return out;
}

const resolve = (items: MenuItems): MenuItem[] => (typeof items === "function" ? items() : items);

function ItemBody(props: { label: string; checked: boolean; hint?: string | undefined; trailing?: ReactNode }) {
  return (
    <>
      <span className="ui-menu-check" aria-hidden="true">{props.checked ? <CheckIcon size={12} /> : null}</span>
      <span className="ui-menu-label">{props.label}</span>
      {props.hint !== undefined ? <span className="ui-menu-hint">{props.hint}</span> : null}
      {props.trailing}
    </>
  );
}

/** Too narrow for a menu and its submenu side by side. */
const NARROW_WINDOW = "(max-width: 600px)";

/** A menu's items, built from `items` when this renders (when the menu or submenu opens). */
export function MenuItemList(props: { items: MenuItems; parts: MenuParts }) {
  const P = props.parts;
  const narrow = useMediaQuery(NARROW_WINDOW);
  // In a narrow window one submenu is open at a time, so the menu stays short.
  const [opened, setOpened] = useState<number | null>(null);
  return rows(resolve(props.items)).map((item, i) => {
    if (item.kind === "separator") return <P.Separator key={i} className="ui-menu-separator" />;
    if (item.kind === "section") return <P.Label key={i} className="ui-menu-section">{item.label}</P.Label>;
    if (item.kind === "note") return <P.Label key={i} className="ui-menu-note">{item.label}</P.Label>;
    if (item.kind === "radio-group") {
      const chosen = item.items.findIndex((radio) => radio.checked);
      return (
        <P.RadioGroup key={i} value={chosen >= 0 ? String(chosen) : ""}>
          {item.items.map((radio, j) => (
            <P.RadioItem key={j} value={String(j)} className="ui-menu-item" disabled={radio.disabled === true} onSelect={radio.onSelect}>
              <ItemBody label={radio.label} checked={radio.checked} hint={radio.hint} />
            </P.RadioItem>
          ))}
        </P.RadioGroup>
      );
    }
    if (item.kind === "submenu" && narrow) {
      const open = opened === i;
      return (
        <Fragment key={i}>
          <P.Item className="ui-menu-item" data-submenu="" aria-expanded={open} disabled={item.disabled === true}
            onSelect={(event) => { event.preventDefault(); setOpened(open ? null : i); }}>
            <ItemBody label={item.label} checked={false} hint={item.hint} trailing={<span className="ui-menu-chevron" aria-hidden="true">{open ? <ChevronDownIcon size={12} /> : <ChevronRightIcon size={12} />}</span>} />
          </P.Item>
          {open ? <P.Group className="ui-menu-nested" aria-label={item.label}><MenuItemList items={item.items} parts={P} /></P.Group> : null}
        </Fragment>
      );
    }
    if (item.kind === "submenu") {
      return (
        <P.Sub key={i}>
          <P.SubTrigger className="ui-menu-item" data-submenu="" disabled={item.disabled === true}>
            <ItemBody label={item.label} checked={false} hint={item.hint} trailing={<span className="ui-menu-chevron" aria-hidden="true"><ChevronRightIcon size={12} /></span>} />
          </P.SubTrigger>
          <P.Portal>
            <P.SubContent data-slot="menu" className="ui-menu" sideOffset={4} alignOffset={-4} collisionPadding={8}>
              <MenuItemList items={item.items} parts={P} />
            </P.SubContent>
          </P.Portal>
        </P.Sub>
      );
    }
    const variant = item.danger === true ? "danger" : undefined;
    const body = <ItemBody label={item.label} checked={item.checked === true} hint={item.hint} />;
    return item.checked !== undefined ? (
      <P.CheckboxItem key={i} className="ui-menu-item" data-variant={variant} checked={item.checked} disabled={item.disabled === true} onSelect={item.onSelect}>{body}</P.CheckboxItem>
    ) : (
      <P.Item key={i} className="ui-menu-item" data-variant={variant} disabled={item.disabled === true} onSelect={item.onSelect}>{body}</P.Item>
    );
  });
}

const contextParts = ContextMenu as unknown as MenuParts;

/** After a menu closes, focus returns to its trigger; its tooltip waits this long before it may open. */
const TOOLTIP_AFTER_MENU_MS = 400;

/**
 * When a menu closes, Radix returns focus to its trigger. An item that opened an editor (Rename…,
 * Search tasks) has already focused it, and taking focus back would blur and close that editor.
 */
function keepMovedFocus(event: Event): void {
  const active = typeof document === "undefined" ? null : document.activeElement;
  if (active !== null && active !== document.body && active.closest("[data-slot='menu']") === null) event.preventDefault();
}

export function MenuButton(props: MenuButtonProps) {
  const iconOnly = props.iconOnly === true;
  // The trigger's tooltip stays shut while its menu is open and just after, when the menu hands
  // focus back: the tooltip would otherwise cover what the menu just changed.
  const [quiet, setQuiet] = useState(false);
  const quietTimer = useRef<number | undefined>(undefined);
  const buttonRef = useRef<HTMLButtonElement>(null);
  const closeAutoFocus = (event: Event) => {
    keepMovedFocus(event);
    const own = buttonRef.current;
    if (event.defaultPrevented || own === null || own.getClientRects().length > 0) return;
    event.preventDefault();
    props.onTriggerHidden?.();
  };
  useEffect(() => () => window.clearTimeout(quietTimer.current), []);
  const onOpenChange = (open: boolean) => {
    // A reopen within the delay cancels the pending end of the quiet spell.
    window.clearTimeout(quietTimer.current);
    if (open) setQuiet(true);
    else quietTimer.current = window.setTimeout(() => setQuiet(false), TOOLTIP_AFTER_MENU_MS);
  };
  const button = (
    <button ref={buttonRef} type="button" data-slot="menu-trigger" data-variant={props.variant} className={props.variant === undefined ? props.className
      : props.variant === "text" ? cx("ui-menu-text", props.className)
      : cx("ui-button", `ui-button-${props.variant}`, `ui-size-${props.size ?? "md"}`, iconOnly && "ui-icon-button", props.className)} aria-label={props.ariaLabel}
      {...(!iconOnly && props.title !== undefined ? { title: props.title } : {})} disabled={props.disabled}
      {...(props.onPrimary !== undefined ? { onClick: (event) => { event.stopPropagation(); props.onPrimary!(); } } : { onClick: (event) => event.stopPropagation() })}>
      {props.label}
    </button>
  );
  // An icon-only trigger shows its name in the ui Tooltip instead of the native title. The tooltip
  // sits inside the menu trigger, so the menu's attributes (data-state="open") win on the button.
  const trigger = iconOnly ? <Tooltip content={props.title ?? props.ariaLabel} suppressed={quiet}>{button}</Tooltip> : button;
  if (props.onPrimary !== undefined) {
    return (
      <ContextMenu.Root modal={false} onOpenChange={onOpenChange}>
        <ContextMenu.Trigger asChild disabled={props.disabled === true}>{trigger}</ContextMenu.Trigger>
        <ContextMenu.Portal>
          <ContextMenu.Content data-slot="menu" className="ui-menu" collisionPadding={8} onClick={(event) => event.stopPropagation()} onContextMenu={stopContextMenu} onCloseAutoFocus={closeAutoFocus}>
            <MenuItemList items={props.items} parts={contextParts} />
          </ContextMenu.Content>
        </ContextMenu.Portal>
      </ContextMenu.Root>
    );
  }
  const dropdownTrigger = <DropdownMenu.Trigger asChild disabled={props.disabled === true}>{trigger}</DropdownMenu.Trigger>;
  return (
    <DropdownMenu.Root modal={false} onOpenChange={onOpenChange}>
      {props.contextMenu === true ? (
        <ContextMenu.Root modal={false} onOpenChange={onOpenChange}>
          <ContextMenu.Trigger asChild disabled={props.disabled === true}>{dropdownTrigger}</ContextMenu.Trigger>
          <ContextMenu.Portal>
            <ContextMenu.Content data-slot="menu" className="ui-menu" collisionPadding={8} onClick={(event) => event.stopPropagation()} onContextMenu={stopContextMenu} onCloseAutoFocus={closeAutoFocus}>
              <MenuItemList items={props.items} parts={contextParts} />
            </ContextMenu.Content>
          </ContextMenu.Portal>
        </ContextMenu.Root>
      ) : dropdownTrigger}
      <DropdownMenu.Portal>
        <DropdownMenu.Content data-slot="menu" className="ui-menu" align={props.align ?? "start"} sideOffset={4} collisionPadding={8} onClick={(event) => event.stopPropagation()} onContextMenu={stopContextMenu} onCloseAutoFocus={closeAutoFocus}>
          <MenuItemList items={props.items} parts={DropdownMenu} />
        </DropdownMenu.Content>
      </DropdownMenu.Portal>
    </DropdownMenu.Root>
  );
}

export type ContextMenuProps = {
  /** The element that opens the menu on right-click (or the context-menu key). One element; it receives the trigger's props. */
  children: ReactNode;
  items: MenuItems;
  /** No menu: a right-click falls through to the browser's. */
  disabled?: boolean;
  /** Runs before the menu opens, with the pointer event: read what the menu acts on at that moment. */
  onOpen?: (event: ReactMouseEvent) => void;
};

/** A right-click menu on an existing element (a list row). Same items as MenuButton. */
export function ContextMenuArea(props: ContextMenuProps) {
  return (
    <ContextMenu.Root modal={false}>
      <ContextMenu.Trigger asChild disabled={props.disabled === true} {...(props.onOpen !== undefined ? { onContextMenu: props.onOpen } : {})}>{props.children}</ContextMenu.Trigger>
      <ContextMenu.Portal>
        <ContextMenu.Content className="ui-menu" data-slot="menu" collisionPadding={8} onClick={(event) => event.stopPropagation()} onContextMenu={stopContextMenu} onCloseAutoFocus={keepMovedFocus}>
          <MenuItemList items={props.items} parts={contextParts} />
        </ContextMenu.Content>
      </ContextMenu.Portal>
    </ContextMenu.Root>
  );
}
