// Issue #57: creating a project during the first-run tour moves the tour on. It used to restart.
// CI runs it through test/tour-create-project.test.mjs. Run: node apps/desktop/test/live/demo/screenshot.mjs --scenarios <this file> --out <folder>
const PURPOSE = "textarea[placeholder^='What are you building']";
const next = { clickText: "Next" };
const fill = (label, value) => [{ eval: `document.querySelector("[aria-label='${label}']").focus()` }, { type: value }];
/** Waits until `condition` holds in the page. */
const until = (condition, problem) => ({ eval: `(async () => {
  for (let tries = 0; tries < 50; tries += 1) {
    if (${condition}) return;
    await new Promise((done) => setTimeout(done, 100));
  }
  throw new Error(${JSON.stringify(problem)});
})()` });
const at = (title) => until(`document.querySelector("#tour-title")?.textContent === ${JSON.stringify(title)}`, `the tour is not at "${title}"`);
const PRIMARY = ".pw-footer .primary:not(:disabled)";
/** Presses the wizard's main button on `step`, once that step shows and the button is on. One runner step, so slow machines settle once. */
const advance = (step) => until(`document.querySelector(".pw-steps [aria-current]")?.textContent.includes(${JSON.stringify(step)}) && document.querySelector("${PRIMARY}") !== null && (document.querySelector("${PRIMARY}").click(), true)`, `the wizard cannot go on from ${step}`);

export const SCENARIOS = [
  { name: "tour-create-project", query: { fresh: 1, empty: 1 }, steps: [
    { clickText: "Start tour" }, next, next, next, at("Create your first project"),
    { click: "[aria-label='New project']" },
    ...fill("Project name", "Atlas"), ...fill("Task prefix", "ATL"), { clickText: "Choose…" },
    advance("Project"), advance("Repository"), { waitFor: PURPOSE },
    { eval: `document.querySelector("${PURPOSE}").focus()` }, { type: "Try the wizard" },
    advance("Purpose"), advance("Documents"), advance("Review"),
    at("Add a task"),
  ] },
];
