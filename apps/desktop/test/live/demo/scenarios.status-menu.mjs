// KAI-335: the status in an agent's pane, and in a Supervise pane, opens the agent's menu.
// Run: node apps/desktop/test/live/demo/screenshot.mjs --scenarios <this file> --out <folder>
const skipTour = { clickAll: ".tour-skip" };
const wait = (ms) => ({ eval: `new Promise((r) => setTimeout(r, ${ms}))` });
/** Clicks the status (or right-clicks it, with `type` "contextmenu") and checks that the whole menu is on top, inside the window, with the actions in it. */
const open = (selector, type = "click") => ({ eval: `(async () => {
  const button = [...document.querySelectorAll(${JSON.stringify(selector)})].find((el) => el.getClientRects().length > 0);
  if (button === undefined) throw new Error("no status button");
  // A menu opens on pointerdown, as a real click starts; a context menu on the contextmenu event.
  if (${JSON.stringify(type)} === "click") button.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerType: "mouse" }));
  else button.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true, button: 2, clientX: button.getBoundingClientRect().left + 4, clientY: button.getBoundingClientRect().bottom - 2 }));
  await new Promise((r) => setTimeout(r, 200));
  const menu = document.querySelector("[data-slot=menu]");
  if (menu === null) throw new Error("no menu");
  const labels = [...menu.querySelectorAll("[role^=menuitem]")].map((el) => el.textContent.trim());
  for (const label of ["Agent done", "Archive agent"]) if (!labels.includes(label)) throw new Error("no " + label + ", only: " + labels.join(" | "));
  const box = menu.getBoundingClientRect();
  if (box.top < 0 || box.left < 0 || box.bottom > innerHeight || box.right > innerWidth) throw new Error("the menu leaves the window");
  for (const y of [box.top + 8, box.bottom - 8]) if (!menu.contains(document.elementFromPoint(box.left + 20, y))) throw new Error("something covers the menu");
})()` });
const choose = (label) => ({ eval: `(() => { const item = [...document.querySelectorAll("[data-slot=menu] [role^=menuitem]")].find((el) => el.textContent.trim() === ${JSON.stringify(label)}); if (item === undefined) throw new Error("no item"); item.click(); })()` });
const scenario = (name, steps, query = {}) => ({ name: `status-menu-${name}`, width: 1440, colorScheme: "dark", query: { fresh: 1, ...query }, steps: [skipTour, ...steps] });
const inPane = [{ agent: "working" }, { clickText: "Review" }];
const PANE = ".status-line[aria-haspopup=menu]";
const TILE = ".sv-state[aria-haspopup=menu]";

export const SCENARIOS = [
  scenario("pane", [...inPane, { waitFor: PANE }, wait(300), open(PANE)]),
  scenario("pane-confirm", [...inPane, { waitFor: PANE }, wait(300), open(PANE), choose("Archive agent"), { waitFor: ".header [role=alertdialog]" }]),
  scenario("pane-terminate", [...inPane, { waitFor: PANE }, wait(300), open(PANE), choose("Terminate session…"), { waitFor: ".header [role=alertdialog]" }]),
  scenario("pane-right-click", [...inPane, { waitFor: PANE }, wait(300), open(PANE, "contextmenu")]),
  scenario("supervise", [{ waitFor: TILE }, wait(300), open(TILE)]),
  scenario("supervise-right-click", [{ waitFor: TILE }, wait(300), open(TILE, "contextmenu")]),
];
