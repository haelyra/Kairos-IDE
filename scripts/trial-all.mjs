// Trial only: runs every ci:fast test file and lists all failures.
import { execFileSync, spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import { selectTests, splitTestPath } from "./ci-fast.mjs";
const files = execFileSync("git", ["diff", "--name-only", "origin/main...HEAD"], { encoding: "utf8" }).trim().split("\n");
const { run } = selectTests(files, { exists: existsSync, read: (p) => readFileSync(p, "utf8") });
const bad = [];
for (const path of run) {
  const { workspace, file } = splitTestPath(path);
  const r = spawnSync(process.execPath, ["--test", "--test-concurrency=1", "--test-timeout=120000", "--test-reporter=tap", file], { cwd: workspace, encoding: "utf8" });
  const n = (k) => Number(new RegExp(`^# ${k} (\\d+)`, "m").exec(r.stdout)?.[1] ?? 0);
  if (r.status !== 0 || n("pass") === 0) { bad.push(path); console.log(`ALLFAIL ${path} pass=${n("pass")} fail=${n("fail")} skipped=${n("skipped")}`); for (const l of r.stdout.split("\n").filter((x) => /^\s*not ok|^\s+error:/.test(x)).slice(0, 12)) console.log(`ALLFAIL    ${l.trim().slice(0, 260)}`); }
}
console.log(`ALLFAIL total ${bad.length} of ${run.length}`);
