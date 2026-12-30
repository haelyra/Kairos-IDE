import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { resolveBinary } from "../dist/launch/resolve-binary.js";
import { readWindowsEnvironment, windowsPath } from "../dist/launch/windows-path.js";

test("Windows PATH merges machine then user, expanding current variables case-insensitively", () => {
  const env = { Path: "C:\\inherited", UserProfile: "C:\\Users\\Ada", SHARED: "old" };
  const current = {
    machine: { pAtH: "%SystemRoot%\\system32;%SHARED%\\machine", SYSTEMROOT: "C:\\Windows", Shared: "C:\\machine" },
    user: { PATH: "%USERPROFILE%\\bin;%tools%\\cli;%missing%\\bin", TOOLS: "%UserProfile%\\tools", shared: "C:\\user" },
  };
  assert.equal(windowsPath(env, current), "C:\\Windows\\system32;C:\\machine\\machine;C:\\Users\\Ada\\bin;C:\\Users\\Ada\\tools\\cli;%missing%\\bin;C:\\inherited");
  assert.equal(windowsPath(env, null), env.Path);
  assert.equal(windowsPath({}, { machine: {}, user: {} }), "");
  assert.equal(windowsPath({}, { machine: {}, user: { Path: "%A%", A: "%B%", B: "%A%" } }), "%A%");
});

test("Windows resolution reads PATH again after the daemon starts", { skip: process.platform !== "win32" }, () => {
  const home = mkdtempSync(join(tmpdir(), "kres-refresh-"));
  try {
    const added = join(home, "added");
    mkdirSync(added);
    const binary = join(added, "kairos-path-test.cmd");
    writeFileSync(binary, "@exit /b 0\r\n");
    const env = { USERPROFILE: home, Path: "" };
    const current = { machine: {}, user: { Path: "" } };
    const find = () => resolveBinary("kairos-path-test", env, () => null, [], "win32", () => current);
    assert.equal(find(), null);
    current.user.Path = "%userprofile%\\added";
    assert.equal(find(), binary);
    assert.equal(env.Path, "", "the daemon's original environment remains unchanged");
    assert.equal(resolveBinary("../invalid", env, () => null, [], "win32", () => { throw new Error("must not read registry"); }), null);
  } finally { rmSync(home, { recursive: true, force: true }); }
});

test("Windows registry reader returns current machine and user environments", { skip: process.platform !== "win32" }, () => {
  const current = readWindowsEnvironment();
  assert.ok(current);
  assert.ok(Object.keys(current.machine).some((key) => key.toUpperCase() === "PATH"));
});
