// KAI-240: which parts the window toolbar gives up, in which order. Nothing it gives up is an action:
// Reset layout, Process and the walkthrough are in the View menu at every width. The measuring runs
// in a browser: live/demo/scenarios.toolbar.mjs.
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { FIT_STEPS, stepsToFit } from "../dist/renderer/shell/toolbar-fit.js";
import { ModeSwitcher } from "../dist/renderer/workbench/Workbench.js";

test("the bar takes the fewest steps that fit, in order, and every step when none is enough", () => {
  assert.deepEqual(FIT_STEPS, ["counts", "pills", "tight", "modes", "process", "title", "marks"], "a pill that asks for the user keeps its words longest");
  assert.deepEqual(stepsToFit(() => true), []);
  assert.deepEqual(stepsToFit((steps) => steps.length >= 2), ["counts", "pills"]);
  assert.deepEqual(stepsToFit(() => false), FIT_STEPS);
  const width = { counts: 120, pills: 60, tight: 16, modes: 90, title: 100, marks: 80 };
  const need = (over) => (steps) => steps.reduce((n, s) => n + width[s], 0) >= over;
  assert.deepEqual(stepsToFit(need(260)), ["counts", "pills", "modes"], "with the switch as a menu, its tighter padding is not needed");
});

test("each step has its rule, and the bar has no fixed-width thresholds", () => {
  const css = readFileSync(new URL("../src/renderer/shell/shell.css", import.meta.url), "utf8");
  for (const step of FIT_STEPS) assert.match(css, new RegExp(`header\\.shell-toolbar\\[data-fit~="${step}"\\]`), step);
  assert.doesNotMatch(css, /@container toolbar/);
});

test("the mode switch also renders as one menu button that names the mode and keeps the waiting count", () => {
  const html = renderToStaticMarkup(createElement(ModeSwitcher, { mode: "review", onMode: () => {}, badges: { prototype: 2 }, prototype: true }));
  assert.match(html, /role="radiogroup"[^>]*aria-label="Work mode"/);
  assert.match(html, /class="[^"]*wb-mode-menu[^"]*"[^>]*aria-label="Work mode: Review"[^>]*><span class="ui-button-label">Review<\/span><span data-slot="badge" data-tone="warning"[^>]*><span aria-hidden="true">2<\/span><span[^>]*>2 waiting on you<\/span>/);
});
