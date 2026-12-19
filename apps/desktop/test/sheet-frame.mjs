// Sheets render in a ui/Dialog portal, which server rendering skips. Tests render a sheet's
// contents component (NewTaskForm, ProjectWizardForm, ...) for markup, and read the frame from
// element trees here: the <Sheet> element a sheet component returns, the <Dialog> element that
// Sheet returns, and which sheet a screen opens.
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Sheet } from "../dist/renderer/queue/Sheet.js";

/**
 * The element tree `Component` returns for `props`, without rendering its child components;
 * hooks run inside a server render. For a sheet component this is its <Sheet> element.
 */
export function elementTree(Component, props) {
  let element = null;
  const Probe = () => { element = Component(props); return null; };
  renderToStaticMarkup(createElement(Probe));
  return element;
}

/** The first element of component `type` in an element tree, or null. */
export function findElement(node, type) {
  if (Array.isArray(node)) {
    for (const child of node) {
      const found = findElement(child, type);
      if (found !== null) return found;
    }
    return null;
  }
  if (node === null || typeof node !== "object" || !("props" in node)) return null;
  if (node.type === type) return node;
  return findElement(node.props.children, type);
}

/** The <Dialog> element of a <Sheet> element: its title, size and className. */
export const sheetDialog = (frame) => Sheet(frame.props);

/**
 * The New task / New agent composer's agent chip menu, as data: the items its menu shows on open
 * (Agent, Model, Effort, Permissions sections), built from useLaunchChoices(bridge).
 */
export async function agentChipItems(bridge) {
  const { AgentChip, useLaunchChoices } = await import("../dist/renderer/queue/Sheets.js");
  let chip = null;
  const Probe = () => { chip = AgentChip({ choices: useLaunchChoices(bridge) }); return null; };
  renderToStaticMarkup(createElement(Probe));
  return { label: chip.props.ariaLabel, items: chip.props.items() };
}

/**
 * The agent chip's menu for given launch choices ({ profile, choices, choose, setChoices }) and
 * Settings permission defaults, without a bridge. `labels` lists every item's label.
 */
export async function chipMenu(choices, permissionDefaults) {
  const { AgentChip } = await import("../dist/renderer/queue/Sheets.js");
  const chip = AgentChip({ choices, ...(permissionDefaults !== undefined ? { permissionDefaults } : {}) });
  const items = chip.props.items();
  return { label: chip.props.ariaLabel, items, labels: items.filter((item) => item.label !== undefined).map((item) => item.label) };
}

/** The labels of one section of a menu's items ("Agent", "Model", "Effort", "Permissions"). */
export function menuSection(items, section) {
  const start = items.findIndex((item) => item.kind === "section" && item.label === section);
  if (start < 0) return [];
  const rest = items.slice(start + 1);
  const end = rest.findIndex((item) => item.kind !== undefined && item.kind !== "item" && item.kind !== "radio");
  return (end < 0 ? rest : rest.slice(0, end)).map((item) => (item.checked ? `${item.label} ✓` : item.label));
}
