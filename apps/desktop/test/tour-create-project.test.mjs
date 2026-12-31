// Issue #57 as a node test: live/demo/scenarios.tour.mjs, run in headless Chrome against the
// in-memory demo daemon. It needs Google Chrome (KAIROS_CHROME overrides the path); without it
// the test reports a skip with the reason, never a pass.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { CHROME, chromeAvailable } from "./live/four-panel/chrome.mjs";

const demo = (name) => fileURLToPath(new URL(`./live/demo/${name}`, import.meta.url));

test("creating a project during the first-run tour moves the tour on", { skip: chromeAvailable() ? false : `Google Chrome is not at ${CHROME}` }, (t) => {
  const out = mkdtempSync(join(tmpdir(), "kairos-tour-"));
  t.after(() => rmSync(out, { recursive: true, force: true }));
  const run = spawnSync(process.execPath, [demo("screenshot.mjs"), "--scenarios", demo("scenarios.tour.mjs"), "--out", out, "--no-build"],
    { encoding: "utf8", env: { ...process.env, KAIROS_CHROME: CHROME }, timeout: 115_000 }); // Under ci:fast's 120 s per test.
  assert.equal(run.status, 0, `${run.error?.message ?? ""}\n${run.stdout}${run.stderr}`);
});
