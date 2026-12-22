// KAI-122 lane C: the task queue rail follows the work mode. Supervise shows it; Review and
// Prototype close it so their file hierarchy takes the left edge. The user's toggle works in
// every mode and holds until the next mode change.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement, useContext } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { railClosed, railFloatsIn, railForMode, railInMode, railShownIn, railToggled } from "../dist/renderer/shell/rail-visibility.js";
import { AppShell } from "../dist/renderer/shell/AppShell.js";
import { LayerAbovePage } from "../dist/renderer/ui/index.js";
import { ShellToolbar } from "../dist/renderer/shell/ShellToolbar.js";

test("only Supervise opens with the queue rail", () => {
  assert.equal(railShownIn("supervise"), true);
  assert.equal(railShownIn("review"), false);
  assert.equal(railShownIn("prototype"), false);
});

test("startup follows the first mode on screen, including a restored Review or Prototype layout", () => {
  assert.deepEqual(railForMode("supervise"), { mode: "supervise", visible: true });
  assert.deepEqual(railForMode("review"), { mode: "review", visible: false });
  assert.deepEqual(railForMode("prototype"), { mode: "prototype", visible: false });
  // The controller starts in Supervise and patches the restored mode in once Dockview binds.
  assert.deepEqual(railInMode(railForMode("supervise"), "review"), { mode: "review", visible: false });
});

test("the same mode keeps the state object, so the renderer sees no change", () => {
  const state = railForMode("review");
  assert.equal(railInMode(state, "review"), state);
});

test("a mode change applies the new mode's default, whatever the user chose before", () => {
  let state = railForMode("supervise");
  state = railInMode(state, "review");
  assert.equal(state.visible, false, "entering Review closes the queue");
  state = railToggled(state, "review");
  assert.equal(state.visible, true, "the toggle brings the queue back in Review");
  state = railInMode(state, "review");
  assert.equal(state.visible, true, "the toggle holds while the mode stays");
  state = railInMode(state, "prototype");
  assert.equal(state.visible, false, "Prototype closes it again");
  state = railToggled(railToggled(state, "prototype"), "prototype");
  assert.equal(state.visible, false, "toggling twice hides it again");
  state = railInMode(state, "supervise");
  assert.equal(state.visible, true, "returning to Supervise reopens the queue");
  state = railToggled(state, "supervise");
  assert.equal(state.visible, false, "the user can hide it in Supervise");
  assert.equal(railInMode(state, "supervise").visible, false, "and it stays hidden there");
  assert.equal(railInMode(railInMode(state, "review"), "supervise").visible, true, "until a mode change resets it");
});

test("a toggle applies to the mode on screen even when the stored state still names an older mode", () => {
  // The toggle reads the controller's mode, which may be ahead of the last render.
  const stale = railForMode("supervise");
  assert.deepEqual(railToggled(stale, "review"), { mode: "review", visible: true });
  assert.deepEqual(railToggled(stale, "supervise"), { mode: "supervise", visible: false });
});

test("on a narrow window, Review and Prototype float the rail over the work; Supervise keeps it beside", () => {
  assert.equal(railFloatsIn("review", true), true);
  assert.equal(railFloatsIn("prototype", true), true);
  assert.equal(railFloatsIn("supervise", true), false);
  assert.equal(railFloatsIn("review", false), false, "a wide window has room beside the work");
  const opened = railToggled(railForMode("review"), "review");
  assert.deepEqual(railClosed(opened, "review"), { mode: "review", visible: false }, "a pick closes it");
  const closed = railForMode("review");
  assert.equal(railClosed(closed, "review"), closed, "closing a closed rail changes nothing");
  // Pages read whether the floating rail takes Escape before them (usePageEscape); the tour's callout comes first.
  const Page = () => `page escape ${useContext(LayerAbovePage) ? "waits" : "acts"}`;
  const render = (sidebarFloating, tourOpen = false) => renderToStaticMarkup(createElement(AppShell, { sidebar: "s", content: createElement(Page), sidebarFloating, tourOpen }));
  assert.match(render(true), /<aside class="shell-sidebar floating">.*page escape waits/s);
  assert.match(render(false), /<aside class="shell-sidebar">.*page escape acts/s);
  assert.match(render(true, true), /page escape acts/, "during the tour the floating rail does not hold Escape back");
});

test("the toolbar toggle's pressed state follows the rail; its name stays", () => {
  const render = (visible) => renderToStaticMarkup(createElement(ShellToolbar, { sidebarVisible: visible, onToggleSidebar: () => {} }));
  const shown = render(railInMode(railToggled(railForMode("review"), "review"), "review").visible);
  assert.match(shown, /aria-label="Task queue" aria-pressed="true"/);
  const hidden = render(railForMode("review").visible);
  assert.match(hidden, /aria-label="Task queue" aria-pressed="false"/);
});
