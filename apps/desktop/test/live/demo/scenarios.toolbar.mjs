// KAI-240: the window toolbar stays on one line, with nothing overlapping and no control lost, from
// the 640 px minimum window up. Each scenario checks that in the page (a failed check fails the scenario) and takes a
// picture. Run: node apps/desktop/test/live/demo/screenshot.mjs --scenarios <this file> --out <folder>

const skipTour = { clickAll: ".tour-skip" };
const wait = (ms) => ({ eval: `new Promise((r) => setTimeout(r, ${ms}))` });
const openTask = [{ waitFor: ".sv-tile-head" }, { eval: `document.querySelector(".sv-tile-head").dispatchEvent(new MouseEvent("dblclick", { bubbles: true, cancelable: true }))` }, { waitFor: ".sv-back" }];
/** Radix menus open on pointerdown, which a scripted click() does not send. */
const openMenu = (label) => ({ eval: `document.querySelector("[aria-label='${label}']").dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerType: "mouse" }))` });
const inspector = [openMenu("View options"), { clickText: "Task details" }];
/** Wider text, as Linux's default font is. */
const wideFont = { eval: `(() => { const s = new CSSStyleSheet(); s.replaceSync(".shell-toolbar, .shell-toolbar * { letter-spacing: 0.07em; }"); document.adoptedStyleSheets = [...document.adoptedStyleSheets, s]; })()` };
/** Any size change refits; the font step above changes none. */
const nudge = { eval: `(() => { const bar = document.querySelector(".shell-toolbar"); bar.style.width = "50%"; return new Promise((r) => setTimeout(() => { bar.style.width = ""; setTimeout(r, 100); }, 100)); })()` };

const check = { eval: `(async () => {
  await new Promise((r) => setTimeout(r, 150));
  const bar = document.querySelector(".shell-toolbar");
  const shown = (el) => el !== null && el.getBoundingClientRect().width > 0 && el.getBoundingClientRect().height > 0;
  const parts = [...bar.querySelectorAll("button, .title, .sv-task, .sv-counts")].filter(shown);
  const name = (el) => (el.getAttribute("aria-label") ?? el.textContent).trim();
  const box = bar.getBoundingClientRect();
  const bad = [];
  for (const el of parts) {
    const r = el.getBoundingClientRect();
    if (r.left < box.left || r.right > box.right || r.top < box.top || r.bottom > box.bottom) bad.push(name(el) + " leaves the bar");
    const range = document.createRange(); range.selectNodeContents(el);
    if (new Set([...range.getClientRects()].filter((q) => q.width > 0 && q.height > 8).map((q) => Math.round((q.top + q.bottom) / 8))).size > 2) bad.push(name(el) + " wraps");
    for (const other of parts) {
      if (other === el || el.contains(other) || other.contains(el)) continue;
      const o = other.getBoundingClientRect();
      if (r.left < o.right - 0.5 && o.left < r.right - 0.5 && r.top < o.bottom && o.top < r.bottom) bad.push(name(el) + " overlaps " + name(other));
    }
  }
  const texts = parts.map(name);
  const has = (...any) => any.some((want) => texts.some((text) => text.startsWith(want)));
  if (!has("Task queue")) bad.push("no queue toggle");
  if (!has("View options")) bad.push("no View menu");
  if (!has("Work mode") && !(has("Supervise") && has("Review"))) bad.push("no mode switch");
  // What the bar does not show is in the View menu at every width.
  bar.querySelector("[aria-label='View options']").dispatchEvent(new PointerEvent("pointerdown", { bubbles: true, button: 0, pointerType: "mouse" }));
  await new Promise((r) => setTimeout(r, 150));
  const items = [...document.querySelectorAll(".ui-menu-item")].map((el) => el.textContent.trim());
  document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape", bubbles: true }));
  for (const want of ["Task details", "Reset layout", "Replay tour"]) if (!items.some((text) => text.startsWith(want))) bad.push("no " + want + " in the View menu");
  if (bad.length > 0) throw new Error("toolbar [" + bar.dataset.fit + "]: " + bad.join("; "));
})()` };

const WIDTHS = [640, 900, 1024, 1440];
const both = (name, steps, query = {}) => WIDTHS.flatMap((width) => ["dark", "light"].map((colorScheme) => (
  { name: `toolbar-${name}-${width}-${colorScheme}`, width, colorScheme, query: { fresh: 1, ...query }, steps: [skipTour, ...steps, wait(300), check] })));
const dark = (name, steps, query) => both(name, steps, query).filter((s) => s.colorScheme === "dark");

export const SCENARIOS = [
  ...both("tasks", []),
  ...both("task", openTask),
  ...both("review", [{ clickText: "Review" }]),
  ...dark("pill", openTask, { drain: 1 }),
  ...dark("inspector", [...openTask, ...inspector]),
  ...dark("wide-font", [...openTask, wideFont, nudge]),
];
