// KAI-340: Settings › General › Projects: what the Archive and Delete dialogs say, and the archived projects.
import assert from "node:assert/strict";
import { test } from "node:test";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ArchivedProjects, LifecycleFacts, archiveFacts, deleteFacts } from "../dist/renderer/settings/sections/ProjectLifecycleDialogs.js";
import { lifecycleErrorMessage, listArchivedProjects, ProjectLifecycleApiError, restoreProject } from "../dist/renderer/api/project-lifecycle.js";

const preview = (over = {}) => ({
  project_id: "p1", name: "Atlas", state: "active", task_prefix: "ATL", action: "archive", running_agents: [], pending_schedules: [],
  counts: { tasks: 3 }, bytes: { archive_bundle: 2048, total_removable: 3 * 1024 * 1024 },
  vault: { exists: false, entry_count: 0 }, preserved: { project_folder: null, repository_paths: [], worktree_count: 0, fallback_workspace_path: null, fallback_workspace_non_empty: false },
  sync: { enabled: false, peer_count: 0, other_holders: [] }, backups_enabled: false, ...over,
});

test("a quiet project's dialogs say what goes and what stays, and nothing about agents, vaults or devices", () => {
  assert.deepEqual(archiveFacts(preview()), {
    lead: "Its 3 tasks and their sessions, files and recordings (3.0 MB) are packed away. You can restore them here later.", changes: [], kept: "Your repositories and worktrees stay as they are.",
  });
  assert.deepEqual(deleteFacts(preview(), false).changes, []);
  assert.match(deleteFacts(preview(), false).lead, /are deleted\. This cannot be undone\.$/);
});

test("running agents, scheduled launches, the vault, devices and backups are named when there are some", () => {
  const busy = preview({ running_agents: [{}], pending_schedules: [{}, {}], vault: { exists: true, entry_count: 1 }, sync: { enabled: true, peer_count: 2, other_holders: [] }, backups_enabled: true });
  assert.deepEqual(archiveFacts(busy).changes, ["1 running agent stops.", "2 scheduled launches are cancelled.", "It is archived on your 2 paired devices too."]);
  assert.match(archiveFacts(busy).kept, /Its vault stays too, encrypted\.$/);
  assert.deepEqual(deleteFacts(busy, false).changes, ["1 running agent stops.", "2 scheduled launches are cancelled.", "Its vault is deleted, with 1 secret.", "Daily backups keep a copy until they rotate out."]);
  assert.equal(archiveFacts(preview({ sync: { enabled: true, peer_count: 1, other_holders: [] } })).changes[0], "It is archived on your paired device too.");
});

test("deleting an archived project speaks of its archive", () => {
  assert.equal(deleteFacts(preview({ state: "archived" }), true).lead, "Its archive (2.0 KB) is deleted. This cannot be undone.");
});

test("a workspace with files in it is shown as staying", () => {
  const html = renderToStaticMarkup(createElement(LifecycleFacts, { facts: archiveFacts(preview()), workspace: "/k/atlas/workspace" }));
  assert.ok(html.includes("stay too: <code"));
  assert.ok(html.includes("/k/atlas/workspace"));
});

test("each archived project has Restore and Delete named after it; none, and there is no list", () => {
  const item = { project_id: "p1", name: "Atlas", archived_at: null, archive_path: null, archive_bytes: 2048, archive_sha256: null, summary: { tasks: 1 } };
  const render = (items) => renderToStaticMarkup(createElement(ArchivedProjects, { bridge: {}, items, onRestored: () => {}, onDelete: () => {} }));
  const html = render([item]);
  for (const text of ["Archived projects (1)", 'aria-label="Restore Atlas"', 'aria-label="Delete Atlas"', "1 task, 2.0 KB"]) assert.ok(html.includes(text), text);
  assert.equal(render([]), "");
});

test("restore sends a prefix only when one was chosen; an older service asks for an update", async () => {
  const calls = [];
  const bridge = { ksp: { call: async (type, body) => { calls.push([type, body]); return type === "project.archive.list" ? { archived: [] } : {}; } } };
  assert.deepEqual(await listArchivedProjects(bridge), []);
  await restoreProject(bridge, "p1");
  await restoreProject(bridge, "p1", null);
  assert.ok(!("task_prefix" in calls[1][1]));
  assert.equal(calls[2][1].task_prefix, null);
  assert.equal(lifecycleErrorMessage(new ProjectLifecycleApiError("E_UNKNOWN_TYPE", "x")), "Update the Kairos service to archive or delete projects.");
});
