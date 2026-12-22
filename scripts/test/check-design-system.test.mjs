// The design-system check's drift baseline: counts may only go down, and --update
// refuses to raise one unless --allow-increase is passed.
import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";

const repo = fileURLToPath(new URL("../..", import.meta.url));
const CSS = "apps/desktop/src/renderer/queue/queue.css";

/** A checkout with the real script and tokens, one feature stylesheet, and the given baseline. */
function tree(css, baseline) {
  const dir = mkdtempSync(join(tmpdir(), "kairos-design-"));
  const put = (path, body) => { mkdirSync(dirname(join(dir, path)), { recursive: true }); writeFileSync(join(dir, path), body); };
  mkdirSync(join(dir, "scripts"), { recursive: true });
  copyFileSync(join(repo, "scripts/check-design-system.mjs"), join(dir, "scripts/check-design-system.mjs"));
  put("apps/desktop/src/renderer/theme/tokens.css", readFileSync(join(repo, "apps/desktop/src/renderer/theme/tokens.css"), "utf8"));
  put(CSS, css);
  if (baseline !== undefined) put("scripts/design-system-baseline.json", JSON.stringify(baseline));
  return dir;
}

const run = (dir, ...args) => spawnSync(process.execPath, [join(dir, "scripts/check-design-system.mjs"), ...args], { encoding: "utf8" });
const baselineOf = (dir) => JSON.parse(readFileSync(join(dir, "scripts/design-system-baseline.json"), "utf8"));
const TWO_COLORS = ".a { color: #fff; } .b { color: #000; }\n";

test("a count above the baseline fails, keyed by the file's forward-slash path", (t) => {
  const dir = tree(TWO_COLORS, { [CSS]: { "raw color": 1 } });
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const result = run(dir);
  assert.equal(result.status, 1);
  assert.match(result.stderr, /apps\/desktop\/src\/renderer\/queue\/queue\.css: 2 raw color \(allowed 1\)/);
});

test("--update refuses to raise a count and leaves the baseline as it was", (t) => {
  const dir = tree(TWO_COLORS, { [CSS]: { "raw color": 1 } });
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const result = run(dir, "--update");
  assert.equal(result.status, 1);
  assert.match(result.stderr, /--update would raise these counts/);
  assert.equal(baselineOf(dir)[CSS]["raw color"], 1);
});

test("--update with --allow-increase writes the higher count", (t) => {
  const dir = tree(TWO_COLORS, { [CSS]: { "raw color": 1 } });
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  assert.equal(run(dir, "--update", "--allow-increase").status, 0);
  assert.equal(baselineOf(dir)[CSS]["raw color"], 2);
});

test("--update lowers a count without the flag", (t) => {
  const dir = tree(".a { color: var(--color-text); }\n", { [CSS]: { "raw color": 3 } });
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  assert.equal(run(dir, "--update").status, 0);
  assert.equal(baselineOf(dir)[CSS], undefined);
});

test("a missing baseline fails until --update writes the first one", (t) => {
  const dir = tree(TWO_COLORS);
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const missing = run(dir);
  assert.equal(missing.status, 1);
  assert.match(missing.stderr, /design-system-baseline\.json is missing/);
  assert.equal(run(dir, "--update").status, 0);
  assert.equal(baselineOf(dir)[CSS]["raw color"], 2);
});
