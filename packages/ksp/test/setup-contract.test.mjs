// Concrete setup bodies behind existing public registry refs. Run after normal build/type generation.
import assert from "node:assert/strict";
import { test } from "node:test";
import { ksp } from "@kairos/ksp";
import { kspBrowserRegistry } from "@kairos/ksp/browser/schemas";

const registry = new ksp.KspRegistry();
const fixtures = ksp.loadFixtures();
const writes = ["project.create", "project.add_repository", "task.create"];
const uuid = "0193a6f0-7c1e-7d2a-9b3c-4d5e6f708191";
function sample(type, direction) {
  const fixture = fixtures.valid.find((entry) => entry.type === type && entry.direction === direction);
  assert.ok(fixture, `${type} ${direction} has a valid fixture`);
  return structuredClone(fixture.body);
}
function violation(type, direction, body, pointer, keyword) {
  const error = registry.validateBody(type, direction, body);
  assert.ok(error, `${type} ${direction} must refuse the body`);
  assert.deepEqual([error.pointer, error.keyword], [pointer, keyword]);
}

test("project path contracts agree for POSIX, Windows drive and UNC paths", () => {
  const draft = { project_id: uuid, name: "Garden", task_prefix: "GDN", folder_mode: "existing", folder_path: "/repo", purpose: "Garden" };
  const cases = (path) => [
    ["project.discover", "request", { path }],
    ["project.discover", "response", { repository_path: path, remotes: [], documents: [path] }],
    ["project.github_check", "request", { directory: path, repository: "garden", create: true }],
    ["project.choose_path", "response", { paths: [path] }],
    ["project.setup", "response", { ...sample("project.setup", "response"), project_dir: path }],
    ["project.validate", "request", { draft: { ...draft, documents: [path] }, scope: "all" }],
    ["project.add_repository", "request", { command_id: uuid, project_id: uuid, path }],
  ];
  for (const local of [registry, kspBrowserRegistry()]) {
    for (const path of ["/", "/Users/me/repo", "C:\\repo", "C:/repo", "\\\\server\\share\\repo"]) {
      for (const [type, direction, body] of cases(path)) assert.equal(local.validateBody(type, direction, body), null, `${type} ${direction}: ${path}`);
    }
    for (const path of ["", "repo", "C:repo", "\\repo", "./repo", `/${"x".repeat(4096)}`]) {
      for (const [type, direction, body] of cases(path)) assert.ok(local.validateBody(type, direction, body), `${type} ${direction}: ${path}`);
    }
  }
});

test("setup uses existing authenticated Mutation rows and common receipt/command constraints", () => {
  for (const type of writes) {
    const row = registry.lookup(type);
    assert.equal(row.class, "Mutation");
    assert.deepEqual(row.roles, ["desktop", "cli"]);
    assert.deepEqual(row.hook_tokens, []);
    assert.equal(row.kind, "req");
    assert.equal(row.core, false);
    assert.equal(row.since_minor, 0);
    assert.equal(row.capability, null);
    const file = type === "project.add_repository" ? "workspaces" : "identity";
    assert.equal(row.request, `${file}.schema.json#/$defs/${type}.request`);
    assert.equal(row.response, `${file}.schema.json#/$defs/${type}.response`);
    assert.ok(registry.schemas.requiredNames(row.request).has("command_id"));
    assert.ok(registry.schemas.requiredNames(row.response).has("receipt"));
    // Existing negative fixtures contain no newly required body fields. Their original
    // command/receipt errors must still win, so concrete fields cannot mask these checks.
    violation(type, "request", {}, "/command_id", "required");
    violation(type, "request", { command_id: "x".repeat(65) }, "/command_id", "maxLength");
    const receipt = sample(type, "response").receipt;
    violation(type, "response", { receipt: { ...receipt, input_hash: "BAD" } }, "/receipt/input_hash", "pattern");
  }
});

test("setup rejects blank and oversized names, relative repository paths and unsafe task keys", () => {
  const project = sample("project.create", "request");
  for (const name of [" ", "\t\n"]) violation("project.create", "request", { ...project, name }, "/name", "pattern");
  assert.equal(registry.validateBody("project.create", "request", { ...project, name: "A".repeat(200) }), null);
  violation("project.create", "request", { ...project, name: "A".repeat(201) }, "/name", "maxLength");
  const repository = sample("project.add_repository", "request");
  violation("project.add_repository", "request", { ...repository, path: "relative/repo" }, "/path", "pattern");
  violation("project.add_repository", "request", { ...repository, integration_ref: " " }, "/integration_ref", "pattern");
  const task = sample("task.create", "request");
  violation("task.create", "request", { ...task, key: "../unsafe" }, "/key", "pattern");
  violation("task.create", "request", { ...task, title: " " }, "/title", "pattern");
});

test("setup preserves unknown-field admission while refusing malformed known fields", () => {
  for (const type of writes) {
    const body = sample(type, "request");
    const extended = { ...body, future_setup_option: { arbitrary: [null, true, 1] } };
    assert.equal(registry.validateBody(type, "request", extended), null);
    violation(type, "request", { ...extended, command_id: 123 }, "/command_id", "type");
    const response = sample(type, "response");
    assert.equal(registry.validateBody(type, "response", {
      ...response, future_result: true, receipt: { ...response.receipt, future_receipt: { audit: 1 } },
    }), null);
  }
});

test("task.list keeps its existing Query grants and paging bounds with concrete filters", () => {
  const row = registry.lookup("task.list");
  assert.equal(row.class, "Query");
  assert.deepEqual(row.roles, ["desktop", "cli", "hook"]);
  assert.deepEqual(row.hook_tokens, ["report"]);
  assert.equal(registry.validateBody("task.list", "request", {}), null);
  const body = { project_id: uuid, statuses: ["backlog", "in-progress", "qa", "resolved", "cancelled"], limit: 500, cursor: null };
  assert.equal(registry.validateBody("task.list", "request", body), null);
  violation("task.list", "request", { ...body, limit: 501 }, "/limit", "maximum");
  violation("task.list", "request", { ...body, limit: 0 }, "/limit", "minimum");
  violation("task.list", "request", { ...body, statuses: ["invented"] }, "/statuses/0", "enum");
  const task = sample("task.create", "response");
  delete task.receipt;
  assert.equal(registry.validateBody("task.list", "response", { tasks: Array(500).fill(task), next_cursor: null }), null);
  violation("task.list", "response", { tasks: Array(501).fill(task), next_cursor: null }, "/tasks", "maxItems");
  const noKey = { ...task };
  delete noKey.key;
  violation("task.list", "response", { tasks: [noKey], next_cursor: null }, "/tasks/0/key", "required");
});
