import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { DRAFT_DEFAULTS, ProjectSetupService } from "../dist/project-setup/service.js";

test("project setup accepts native absolute folders and keeps folder names inside their parent", async (t) => {
  const root = await mkdtemp(join(tmpdir(), "kairos-project-paths-"));
  t.after(() => rm(root, { recursive: true, force: true }));
  const service = new ProjectSetupService({ support: join(root, "support"), gitPath: "git", ghPath: null,
    runner: async () => ({ code: 1, stdout: "", stderr: "", timedOut: false }) });
  const document = join(root, "notes.md");
  await writeFile(document, "# Notes\n");
  const draft = { ...DRAFT_DEFAULTS, project_id: "01900000-0000-7000-8000-000000000001", name: "Garden", task_prefix: "GDN",
    purpose: "Grow", folder_mode: "new", folder_path: root, new_folder_name: "garden", documents: [document] };
  assert.deepEqual((await service.discover(root)).documents, [document]);
  await service.validate(draft, []);
  await assert.rejects(service.validateWorkingFolder({ ...draft, folder_path: "relative" }), /existing workspace folder/);
  await assert.rejects(service.validateWorkingFolder({ ...draft, new_folder_name: "../escape" }), /without slashes/);
  if (process.platform === "win32") await assert.rejects(service.validateWorkingFolder({ ...draft, new_folder_name: "..\\escape" }), /without slashes/);
  const result = await service.prepare(draft, []);
  assert.equal(result.workspace_path, join(root, "garden"));
  assert.equal(draft.folder_path, result.workspace_path);
});
