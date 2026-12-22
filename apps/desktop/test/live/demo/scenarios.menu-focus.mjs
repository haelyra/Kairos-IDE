// KAI-240 (bug 19): after a choice in a menu the keyboard focus is back on the menu's button, unless
// the choice opened a field or dialog that takes it, and the toolbar keeps the focus when it swaps a
// control for another. A failed check fails the scenario.
// Run: node apps/desktop/test/live/demo/screenshot.mjs --scenarios <this file> --out <folder>

const skipTour = { clickAll: ".tour-skip" };
const openTask = [{ waitFor: ".sv-tile-head" }, { eval: `document.querySelector(".sv-tile-head").dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true }))` }, { waitFor: ".sv-back" }];
const wait = (ms) => ({ eval: `new Promise((r) => setTimeout(r, ${ms}))` });

/** Opens the menu at `button`, chooses the item that starts with `label`, and checks where the focus is, at once and later. */
const choose = (button, label, focused) => ({ eval: `(async () => {
  const pause = (ms) => new Promise((r) => setTimeout(r, ms));
  const name = (el) => el === null || el === document.body ? "the page" : (el.getAttribute("aria-label") ?? el.getAttribute("placeholder") ?? el.textContent).trim();
  const trigger = document.querySelector(${JSON.stringify(button)});
  if (trigger === null || trigger.getClientRects().length === 0) throw new Error("no menu button");
  // Menus open on pointerdown, as a real click starts.
  trigger.dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerType: "mouse" }));
  await pause(150);
  const item = [...document.querySelectorAll("[data-slot=menu] .ui-menu-item:not([data-disabled])")].find((el) => el.querySelector(".ui-menu-label")?.textContent.startsWith(${JSON.stringify(label)}));
  if (item === undefined) throw new Error("no item, only: " + [...document.querySelectorAll("[data-slot=menu] .ui-menu-label")].map((el) => el.textContent).join(" | "));
  item.focus();
  item.click();
  // The menu fades out first (--duration-normal); under load that takes longer, so wait for it to go.
  for (let waited = 0; document.querySelector("[data-slot=menu]") !== null; waited += 25) {
    if (waited > 1500) throw new Error("the menu is still open");
    await pause(25);
  }
  for (const ms of [0, 600]) {
    await pause(ms);
    const want = document.querySelector(${JSON.stringify(focused)});
    if (want === null) throw new Error("what should have the focus is not there");
    if (document.activeElement !== want) throw new Error("the focus is on " + name(document.activeElement) + ", not on " + name(want));
  }
})()` });

const scenario = (name, steps, width = 1440, query = {}) => ({ name: `menu-focus-${name}`, width, colorScheme: "dark", query: { fresh: 1, ...query }, steps: [skipTour, ...steps] });
const VIEW = "[aria-label^='View options']";
const TASK = "[aria-label^='Task options for ']";
const AGENT = ".queue-rail [aria-label^='Agent options for ']";
const PROJECT = "[aria-label^='Project: ']";

/** Narrows the bar step by step and widens it again: the focus never falls back to the page. */
const refit = (button, widths) => ({ eval: `(async () => {
  const bar = document.querySelector(".shell-toolbar");
  document.querySelector(${JSON.stringify(button)}).focus();
  const seen = [];
  for (const width of ${JSON.stringify(widths)}) {
    bar.style.width = width;
    await new Promise((r) => setTimeout(r, 200));
    const on = document.activeElement;
    seen.push((width || "full") + " [" + bar.dataset.fit + "]: " + (on === document.body ? "the page" : (on.getAttribute("aria-label") ?? on.textContent)));
    if (!bar.contains(on)) throw new Error("the bar lost the focus: " + seen.join("; "));
  }
})()` });
/** One of the app's shortcuts, sent from where the focus is (Ctrl off the Mac). */
const shortcut = (key, shift = false) => ({ eval: `(() => { const mac = /Mac/.test(navigator.platform); (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent("keydown", { key: ${JSON.stringify(key)}, code: "Key" + ${JSON.stringify(key)}.toUpperCase(), shiftKey: ${shift}, metaKey: mac, ctrlKey: !mac, bubbles: true, cancelable: true })); })()` });
/** The focus is on `field` in the pane of the agent whose name is given. */
const focusIn = (field, agent) => ({ eval: `(async () => {
  await new Promise((r) => setTimeout(r, 800));
  const on = document.activeElement, pane = on?.closest(".sv-tile")?.getAttribute("aria-label") ?? "no pane";
  if (!on.matches(${JSON.stringify(field)}) || !pane.includes(${JSON.stringify(agent)})) throw new Error("the focus is on " + on.tagName + " in " + pane);
})()` });
/** Creates a task and asks for the next one before the first sheet has left: the new sheet opens, empty, with the focus. */
const taskAfterTask = (first, second) => ({ eval: `(async () => {
  const mac = /Mac/.test(navigator.platform);
  const press = (el, init) => el.dispatchEvent(new KeyboardEvent("keydown", { metaKey: mac, ctrlKey: !mac, bubbles: true, cancelable: true, ...init }));
  const field = () => document.querySelector("[role=dialog] textarea");
  const write = (el, text) => { Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, "value").set.call(el, text); el.dispatchEvent(new InputEvent("input", { bubbles: true, data: text })); };
  press(document.body, { key: "n", code: "KeyN", shiftKey: true });
  await new Promise((r) => setTimeout(r, 400));
  const old = field();
  // No agent: the demo answers a launch with warnings, which fail a scenario.
  const labelled = (selector, text) => [...document.querySelectorAll("[role=dialog] " + selector)].find((el) => el.textContent.trim().startsWith(text));
  labelled("button", "Options").click();
  await new Promise((r) => setTimeout(r, 100));
  labelled("label", "Start an agent").click();
  await new Promise((r) => setTimeout(r, 100));
  write(old, ${JSON.stringify(first)});
  await new Promise((r) => setTimeout(r, 50));
  press(old, { key: "Enter", code: "Enter" });
  await new Promise((r) => setTimeout(r, 0));
  press(document.body, { key: "n", code: "KeyN", shiftKey: true });
  await new Promise((r) => setTimeout(r, 1500));
  const now = field();
  if (now === null || now === old) throw new Error("no new sheet opened");
  if (document.activeElement !== now) throw new Error("the new sheet lost the focus to " + document.activeElement.tagName);
  if (now.value !== "") throw new Error("the new sheet holds " + now.value);
  write(now, ${JSON.stringify(second)});
})()` });
const WIDTHS = ["800px", "700px", "600px", "520px", "600px", "700px", "800px", ""];

export const SCENARIOS = [
  scenario("view", [...openTask, wait(300), choose(VIEW, "Task details", VIEW)]),
  // 720 px wide, an agent's Review leaves room for all three mode buttons, so the chosen one stands in for the menu's button.
  scenario("mode", [...openTask, wait(300), choose(".wb-mode-menu", "Review", ".wb-mode-switcher [data-state=on]")], 720, { agent: "working" }),
  scenario("refit-view", [...openTask, wait(300), refit(VIEW, WIDTHS)]),
  scenario("refit-mode", [...openTask, wait(300), refit(".wb-mode-switcher [data-state=on]", WIDTHS)]),
  scenario("rename-task", [{ waitFor: TASK }, choose(TASK, "Rename", ".fq-title-input")]),
  scenario("rename-agent", [{ waitFor: AGENT }, choose(AGENT, "Rename agent", "[aria-label='Agent name']")]),
  scenario("edit-summary", [{ waitFor: TASK }, choose(TASK, "Edit summary", "[aria-label='Task summary']")]),
  // ⌘J puts the keyboard where the agent's answer is typed.
  scenario("next-agent", [{ waitFor: ".xterm-screen" }, shortcut("j"), focusIn(".xterm-helper-textarea", "Workbench layout restore")]),
  scenario("task-after-task", [{ waitFor: ".sv-tile-head" }, taskAfterTask("Write the release notes", "Add a retry to the upload")]),
  scenario("new-project", [{ waitFor: PROJECT }, choose(PROJECT, "New", "[placeholder='Project name']")]),
];
