// KAI-340: Settings › General › Projects: the Archive and Delete dialogs, and the archived projects.
// Each dialog says only what applies to this project, so a line about agents or a vault means there are some.
import { useEffect, useState, type FormEvent } from "react";
import { remoteHost } from "@kairos/domain/host";
import type { KairosBridge } from "../../bridge.js";
import {
  archiveProject, deleteProject, lifecycleErrorMessage, previewProjectLifecycle, ProjectLifecycleApiError, restoreProject,
  type ArchivedProjectItem, type ProjectLifecyclePreview,
} from "../../api/project-lifecycle.js";
import { formatBytes, plural } from "../../format.js";
import { Button, Dialog, Disclosure, Field, SegmentedControl, TextInput } from "../../ui/index.js";
import { SettingCaption, SettingRow } from "../primitives.js";
import { useFocusAfterEdit } from "../../ui/focus-return.js";

/** What happened, for the line under the project; `workspace` is a folder whose files stayed on disk. */
export type LifecycleNote = { text: string; workspace: string | null };

const stops = (preview: ProjectLifecyclePreview): string[] => {
  const agents = preview.running_agents.length, launches = preview.pending_schedules.length;
  return [
    ...(agents > 0 ? [`${plural(agents, "running agent")} ${agents === 1 ? "stops" : "stop"}.`] : []),
    ...(launches > 0 ? [`${plural(launches, "scheduled launch", "scheduled launches")} ${launches === 1 ? "is" : "are"} cancelled.`] : []),
  ];
};

const kept = (preview: ProjectLifecyclePreview): string =>
  `Your repositories and worktrees stay as they are${preview.preserved.project_folder === null ? "" : `, and so does the project folder, ${preview.preserved.project_folder}`}.`;

/** The Archive dialog's sentences: what is put away, what stops, what stays. */
export function archiveFacts(preview: ProjectLifecyclePreview): { lead: string; changes: string[]; kept: string } {
  const peers = preview.sync.peer_count;
  return {
    lead: `Its ${plural(preview.counts.tasks, "task")} and their sessions, files and recordings (${formatBytes(preview.bytes.total_removable)}) are packed away. You can restore them here later.`,
    changes: [...stops(preview), ...(peers > 0 ? [`It is archived on your ${peers === 1 ? "paired device" : `${peers} paired devices`} too.`] : [])],
    kept: `${kept(preview)}${preview.vault.exists ? " Its vault stays too, encrypted." : ""}`,
  };
}

/** The Delete dialog's sentences. An archived project has only its archive left to delete. */
export function deleteFacts(preview: ProjectLifecyclePreview, archived: boolean): { lead: string; changes: string[]; kept: string } {
  const secrets = preview.vault.entry_count;
  return {
    lead: archived ? `Its archive (${formatBytes(preview.bytes.archive_bundle)}) is deleted. This cannot be undone.`
      : `Its ${plural(preview.counts.tasks, "task")} and their sessions, files and recordings (${formatBytes(preview.bytes.total_removable)}) are deleted. This cannot be undone.`,
    changes: [
      ...(archived ? [] : stops(preview)),
      ...(preview.vault.exists ? [`Its vault is deleted, with ${secrets === 0 ? "no secrets in it" : plural(secrets, "secret")}.`] : []),
      ...(preview.backups_enabled ? ["Daily backups keep a copy until they rotate out."] : []),
    ],
    kept: kept(preview),
  };
}

/** The facts as text, with the workspace whose files stay. Separate from the dialogs so tests can render it. */
export function LifecycleFacts(props: { facts: { lead: string; changes: string[]; kept: string }; workspace: string | null }) {
  const { lead, changes, kept: stays } = props.facts;
  return (
    <>
      <p>{lead}</p>
      {changes.length > 0 ? <ul>{changes.map((line) => <li key={line}>{line}</li>)}</ul> : null}
      <p>{stays}</p>
      {props.workspace !== null ? <p>The files in its workspace stay too: <code className="general-code">{props.workspace}</code></p> : null}
    </>
  );
}

const workspaceOf = (preview: ProjectLifecyclePreview): string | null =>
  preview.preserved.fallback_workspace_non_empty ? preview.preserved.fallback_workspace_path : null;

type Loaded = { preview: ProjectLifecyclePreview | null; error: string | null };

function usePreview(bridge: KairosBridge, projectId: string, action: "archive" | "delete"): Loaded {
  const [loaded, setLoaded] = useState<Loaded>({ preview: null, error: null });
  useEffect(() => {
    const run = { live: true };
    previewProjectLifecycle(bridge, projectId, action)
      .then((preview) => { if (run.live) setLoaded({ preview, error: null }); })
      .catch((error: unknown) => { if (run.live) setLoaded({ preview: null, error: lifecycleErrorMessage(error) }); });
    return () => { run.live = false; };
  }, [bridge, projectId, action]);
  return loaded;
}

type DialogProps = { bridge: KairosBridge; projectId: string; projectName: string; onClose: () => void; onDone: (note: LifecycleNote) => void };

export function ArchiveProjectDialog(props: DialogProps) {
  const { bridge, projectId, projectName } = props;
  const { preview, error } = usePreview(bridge, projectId, "archive");
  const [failed, setFailed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const archive = () => {
    setBusy(true);
    setFailed(null);
    archiveProject(bridge, projectId)
      .then((done) => props.onDone({ text: `Archived ${done.name}. Restore it from Archived projects.`, workspace: done.preserved_workspace_path }))
      .catch((why: unknown) => { setFailed(lifecycleErrorMessage(why)); setBusy(false); });
  };
  return (
    // It stays open while it works, so the result has somewhere to show.
    <Dialog title={`Archive ${projectName}?`} onClose={() => { if (!busy) props.onClose(); }} footer={
      <>
        <Button onClick={props.onClose} disabled={busy}>Cancel</Button>
        <Button variant="primary" onClick={archive} disabled={busy || preview === null}>{busy ? "Archiving…" : "Archive project"}</Button>
      </>}>
      <div className="general-lifecycle">
        {preview !== null ? <LifecycleFacts facts={archiveFacts(preview)} workspace={workspaceOf(preview)} /> : error === null ? <p>Checking what the project holds…</p> : null}
        {failed ?? error ? <p role="alert" className="general-lifecycle-error">{failed ?? error}</p> : null}
      </div>
    </Dialog>
  );
}

const DELETE_FORM = "delete-project-form";

export function DeleteProjectDialog(props: DialogProps & { archived: boolean; onArchiveInstead?: () => void }) {
  const { bridge, projectId, projectName } = props;
  const { preview, error } = usePreview(bridge, projectId, "delete");
  const [scope, setScope] = useState<"local" | "everywhere">("local");
  const [typed, setTyped] = useState("");
  const [failed, setFailed] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ready = preview !== null && typed === projectName && !busy;
  const remove = (event: FormEvent) => {
    event.preventDefault();
    if (!ready) return;
    setBusy(true);
    setFailed(null);
    deleteProject(bridge, projectId, scope, typed)
      .then((done) => props.onDone({ text: `Deleted ${done.name}${scope === "everywhere" ? " from all your devices" : ""}.`, workspace: done.preserved_workspace_path }))
      .catch((why: unknown) => { setFailed(lifecycleErrorMessage(why)); setBusy(false); });
  };
  return (
    <Dialog title={`Delete ${projectName}?`} dismissOnOutsideClick={false} onClose={() => { if (!busy) props.onClose(); }} footer={
      <>
        {props.onArchiveInstead !== undefined ? <Button variant="ghost" onClick={props.onArchiveInstead} disabled={busy}>Archive instead</Button> : null}
        <Button onClick={props.onClose} disabled={busy}>Cancel</Button>
        <Button type="submit" form={DELETE_FORM} variant="danger" disabled={!ready}>{busy ? "Deleting…" : "Delete project"}</Button>
      </>}>
      <form id={DELETE_FORM} className="general-lifecycle" onSubmit={remove}>
        {preview !== null ? (
          <>
            <LifecycleFacts facts={deleteFacts(preview, props.archived)} workspace={workspaceOf(preview)} />
            {preview.sync.peer_count > 0 ? (
              <div className="general-lifecycle-scope">
                <span>Delete from</span>
                <SegmentedControl ariaLabel="Delete from" value={scope} onValueChange={setScope} disabled={busy}
                  options={[{ value: "local", label: `This ${remoteHost()}` }, { value: "everywhere", label: preview.sync.peer_count === 1 ? "Both devices" : `All ${preview.sync.peer_count + 1} devices` }]} />
              </div>
            ) : null}
            <Field label={`Type ${projectName} to confirm`}>
              {(id) => <TextInput id={id} value={typed} disabled={busy} autoFocus autoComplete="off" spellCheck={false} onChange={(e) => setTyped(e.target.value)} />}
            </Field>
          </>
        ) : error === null ? <p>Checking what the project holds…</p> : null}
        {failed ?? error ? <p role="alert" className="general-lifecycle-error">{failed ?? error}</p> : null}
      </form>
    </Dialog>
  );
}

export function ArchivedProjects(props: {
  bridge: KairosBridge;
  items: ArchivedProjectItem[];
  onRestored: (note: LifecycleNote) => void;
  onDelete: (item: ArchivedProjectItem) => void;
}) {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [failed, setFailed] = useState<{ id: string; message: string } | null>(null);
  // The prefix typed for a project whose old one another project uses now.
  const [prefix, setPrefix] = useState<{ id: string; value: string } | null>(null);
  // Cancel or Escape gives focus back to the project's Restore button.
  const [asked, setAsked] = useState<string | null>(null);
  if (prefix !== null && prefix.id !== asked) setAsked(prefix.id);
  useFocusAfterEdit(prefix !== null, () => document.querySelector<HTMLElement>(`[data-archived="${asked ?? ""}"] button`));
  if (props.items.length === 0) return null;

  const restore = (item: ArchivedProjectItem, taskPrefix?: string | null) => {
    setBusyId(item.project_id);
    setFailed(null);
    restoreProject(props.bridge, item.project_id, taskPrefix)
      .then(() => { setPrefix(null); props.onRestored({ text: `Restored ${item.name}.`, workspace: null }); })
      .catch((error: unknown) => {
        // The first time, the field and its hint say what to do; an error is for a new prefix that is taken too.
        if (taskPrefix === undefined && error instanceof ProjectLifecycleApiError && error.details?.["code"] === "prefix_in_use") setPrefix({ id: item.project_id, value: "" });
        else setFailed({ id: item.project_id, message: lifecycleErrorMessage(error) });
      })
      .finally(() => setBusyId(null));
  };

  return (
    <Disclosure summary={`Archived projects (${props.items.length})`}>
      <div className="general-archived">
        {props.items.map((item) => {
          const id = item.project_id, busy = busyId === id;
          const error = failed?.id === id ? failed.message : null;
          if (prefix?.id === id) {
            const old = item.summary?.former_task_prefix ?? null;
            const typed = prefix.value.trim();
            return (
              <form key={id} aria-label={`Restore ${item.name}`} onSubmit={(e) => { e.preventDefault(); if (busyId === null) restore(item, typed === "" ? null : typed); }}
                onKeyDown={(e) => { if (e.key === "Escape") { e.stopPropagation(); setPrefix(null); setFailed(null); } }}>
                <Field label={`New task prefix for ${item.name}`} error={error}
                  hint={`Another project uses ${old === null || old === "" ? "its old prefix" : old} now. Leave this empty to restore without a prefix.`}>
                  {(field, describedBy) => (
                    <div className="general-archived-prefix">
                      <TextInput id={field} aria-describedby={describedBy} value={prefix.value} maxLength={5} autoFocus autoComplete="off" spellCheck={false} onChange={(e) => setPrefix({ id, value: e.target.value.toUpperCase() })} />
                      <Button type="submit" disabled={busyId !== null}>{busy ? "Restoring…" : "Restore"}</Button>
                      <Button variant="ghost" onClick={() => { setPrefix(null); setFailed(null); }}>Cancel</Button>
                    </div>
                  )}
                </Field>
              </form>
            );
          }
          const facts = [
            item.archived_at === null ? null : `Archived ${new Date(item.archived_at).toLocaleDateString()}`,
            item.summary?.tasks === undefined ? null : plural(item.summary.tasks, "task"),
            item.archive_bytes === null ? null : formatBytes(item.archive_bytes),
          ].filter((fact) => fact !== null);
          return (
            <div key={id} data-archived={id}>
              <SettingRow label={item.name} detail={facts.join(", ")}>
                <Button size="sm" disabled={busyId !== null} aria-label={`Restore ${item.name}`} onClick={() => restore(item)}>{busy ? "Restoring…" : "Restore"}</Button>
                <Button size="sm" variant="ghost" disabled={busyId !== null} aria-label={`Delete ${item.name}`} onClick={() => props.onDelete(item)}>Delete…</Button>
              </SettingRow>
              {error !== null ? <SettingCaption tone="warning"><span role="alert">{error}</span></SettingCaption> : null}
            </div>
          );
        })}
      </div>
    </Disclosure>
  );
}
