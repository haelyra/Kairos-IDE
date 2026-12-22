// KAI-340: archiving, restoring and deleting a project in Settings › General. The demo daemon has one
// archived project, Watch app, whose old task prefix (KAI) another project uses now.

const skipTour = { clickAll: ".tour-skip" };
const wait = (ms) => ({ eval: `new Promise((r) => setTimeout(r, ${ms}))` });
const projects = [skipTour, { click: "[aria-label='Settings']" }, { waitFor: "#project-settings" }, { eval: "document.querySelector('#project-settings').scrollIntoView({ block: 'start' })" }];
/** Focuses the button first, as Tab would: the dialog gives the keyboard back to it. */
const press = (text) => [{ eval: `[...document.querySelectorAll("button")].find((b) => b.textContent === ${JSON.stringify(text)}).focus()` }, { clickText: text }];
const archivedList = [...projects, { waitFor: "#project-settings [data-slot='disclosure']" }, { click: "#project-settings [data-slot='disclosure'] > summary" }, { waitFor: "[data-archived]" }];
const focusIs = (find, what) => ({ eval: `(async () => { for (let i = 0; i < 30; i++) { if (document.activeElement === ${find}) return; await new Promise((r) => setTimeout(r, 100)); } throw new Error("the keyboard is not on ${what}, but on " + document.activeElement.outerHTML.slice(0, 120)); })()` });
const says = (text) => ({ eval: `(async () => { for (let i = 0; i < 30; i++) { if (document.querySelector("#project-settings [role='status']").textContent.includes(${JSON.stringify(text)})) return; await new Promise((r) => setTimeout(r, 100)); } throw new Error("the card does not say ${text}"); })()` });
const archive = [...projects, ...press("Archive project…"), { waitFor: "[role='dialog'] ul" }];
const remove = [...projects, ...press("Delete project…"), { waitFor: "[role='dialog'] input" }];

export const SCENARIOS = [
  { name: "project-archive", query: { fresh: 1 }, steps: archive },
  { name: "project-archive-light", query: { fresh: 1 }, colorScheme: "light", steps: archive },
  { name: "project-delete", query: { fresh: 1 }, steps: remove },
  { name: "project-delete-light", query: { fresh: 1 }, colorScheme: "light", steps: [...remove, { type: "Kairos" }, wait(100)] },
  { name: "project-archived-done", query: { fresh: 1 }, steps: [...archive, { clickText: "Archive project" }, says("Archived Kairos."), focusIs(`[...document.querySelectorAll("button")].find((b) => b.textContent === "Archive project…")`, "the Archive button")] },
  { name: "project-deleted-done", query: { fresh: 1 }, steps: [...remove, { type: "Kairos" }, wait(100), { click: "[role='dialog'] button[type='submit']" }, says("Deleted Kairos."), { waitFor: "#project-settings .general-path" }] },
  { name: "project-archived-list", query: { fresh: 1 }, steps: archivedList },
  { name: "project-archived-prefix", query: { fresh: 1 }, steps: [...archivedList, { click: "[aria-label='Restore Watch app']" }, { waitFor: ".general-archived-prefix" }] },
  // The row goes with its button, so the keyboard moves to the project list.
  { name: "project-restored", query: { fresh: 1 }, steps: [...archivedList, { click: "[aria-label='Restore Watch app']" }, { waitFor: ".general-archived-prefix" }, { type: "WAT" }, wait(100), { click: ".general-archived-prefix button[type='submit']" }, says("Restored Watch app."),
    focusIs(`document.querySelector("#project-settings select")`, "the project list")] },
  { name: "project-delete-archived", query: { fresh: 1 }, steps: [...archivedList, { eval: `document.querySelector("[aria-label='Delete Watch app']").focus()` }, { click: "[aria-label='Delete Watch app']" }, { waitFor: "[role='dialog'] input" }, { type: "Watch app" }, wait(100), { click: "[role='dialog'] button[type='submit']" }, says("Deleted Watch app."),
    focusIs(`document.querySelector("#project-settings select")`, "the project list")] },
];
