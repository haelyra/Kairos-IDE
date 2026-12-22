// KAI-193 L4: the Devices and sync screen (M21 section 10), under Settings › Devices next to
// M12's phone pairing. Your Macs (switch, GitHub, join and approve), the device-by-project
// matrix, and a project's detail. It reads through SyncStore, which marks rows a kairosd does
// not have yet as missing; those parts say "not available yet" and never raise a dialog.
import { RotateCwIcon } from "lucide-react";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import { useNow } from "../hooks.js";
import { Button, Spinner, StatusDot, Switch } from "../ui/index.js";
import { DeviceUpdatesDialog } from "../updates/UpdatesCard.js";
import type { FileRoot, WorkbenchIntents } from "../workbench/intents.js";
import { cellFor, cellText, clockTime, columns, headerFacts, projectRows, repoLine, repoName, syncLiveLine } from "./model.js";
import { AddToMacSheet, ApproveSheet, JoinSheetBody, RemoveSheet, RevokeSheet, SyncSheet } from "./sheets.js";
import type { SyncStore, SyncView } from "./store.js";
import type { CatalogProject, Cell, ConflictFile, Host, PendingJoin, Peers } from "./types.js";

export function useSyncView(store: SyncStore): SyncView {
  return useSyncExternalStore((notify) => store.subscribe(notify), () => store.current, () => store.current);
}

export const NOT_YET = "not available yet";

export type ScreenSheet =
  | { kind: "add"; projectId: string }
  | { kind: "remove"; projectId: string }
  | { kind: "join" }
  | { kind: "approve"; joinId: string }
  | { kind: "revoke"; hostId: string }
  | { kind: "update"; hostId: string };

export function DevicesSyncScreen(props: {
  store: SyncStore;
  /** Project names from the queue, for rows when sync.catalog is missing. */
  projectNames?: ReadonlyMap<string, string>;
  intents?: Pick<WorkbenchIntents, "openDocument">;
  /** Opens M12's Remote access (phone pairing). */
  onOpenPhones?: () => void;
  /** KAI-231: reloads the queue from the coordinator; a user action, never polling. */
  onReloadQueue?: () => void;
  reloading?: boolean;
  /** Test and harness seeds; the app passes none. */
  initial?: { detail?: string; sheet?: ScreenSheet; conflicts?: ConflictFile[] | "missing" };
  now?: number;
}) {
  const { store } = props;
  const view = useSyncView(store);
  const liveNow = useNow(10_000);
  const now = props.now ?? liveNow;
  const [detail, setDetail] = useState<string | null>(props.initial?.detail ?? null);
  // A clicked peer_join attention item (App.tsx) asks for its approval sheet through the store:
  // taken at mount if it came first, else from the store's notification.
  const [sheet, setSheet] = useState<ScreenSheet | null>(() => {
    if (props.initial?.sheet !== undefined) return props.initial.sheet;
    const joinId = store.current.approval;
    return joinId === null ? null : { kind: "approve", joinId };
  });

  useEffect(() => {
    void store.refresh();
    return store.watch();
  }, [store]);
  useEffect(() => {
    store.clearApproval();
    return store.subscribe((next) => {
      if (next.approval === null) return;
      setSheet({ kind: "approve", joinId: next.approval });
      store.clearApproval();
    });
  }, [store]);

  const names = props.projectNames ?? EMPTY_NAMES;
  const cols = useMemo(() => columns(view.status, view.phones), [view.status, view.phones]);
  const rows = useMemo(() => projectRows(view.catalog, view.status, names), [view.catalog, view.status, names]);
  const me = cols[0]!;
  const detailProject = rows.find((r) => r.projectId === detail) ?? null;
  const sheetProject = sheet !== null && (sheet.kind === "add" || sheet.kind === "remove") ? rows.find((r) => r.projectId === sheet.projectId) ?? null : null;
  const notHere = rows.filter((p) => cellFor(p, me, cols, view.status).kind === "not_here");

  return (
    <div className="devices-sync" data-testid="devices-sync">
      <YourMacs view={view} store={store} onJoin={() => setSheet({ kind: "join" })} onReview={(j) => setSheet({ kind: "approve", joinId: j.joinId })} />

      <section className="settings-card ds-matrix-card" aria-label="Projects on each device">
        <MatrixTitle reloading={props.reloading === true} {...(props.onReloadQueue !== undefined ? { onReloadQueue: props.onReloadQueue } : {})} />
        {view.statusRow === "missing" && view.catalogRow === "missing" ? (
          <p className="ds-muted" data-state="missing">The device matrix is {NOT_YET} on this device. It arrives with a Kairos update.</p>
        ) : view.statusRow === "loading" && view.catalogRow === "loading" ? (
          <p className="ds-muted">Loading…</p>
        ) : (
          <Matrix cols={cols} rows={rows} view={view} now={now} selected={detail}
            onSelect={(id) => setDetail((d) => (d === id ? null : id))}
            onAdd={(id) => setSheet({ kind: "add", projectId: id })}
            onUpdate={(hostId) => setSheet({ kind: "update", hostId })}
            {...(view.peers?.member === true ? { onRevoke: (hostId: string) => setSheet({ kind: "revoke", hostId }) } : {})} />
        )}
        {/* R3 L4-m2: the reason is on the line itself, and "previous reading" only when there is one. */}
        {view.readError !== null ? (
          <p className="ds-muted ds-error-line">{view.status !== null || view.catalog !== null ? "Last read failed; showing the previous reading" : "Did not load"}: {view.readError}</p>
        ) : null}
      </section>

      {detailProject !== null ? (
        <ProjectDetail project={detailProject} cols={cols} view={view} store={store} now={now} intents={props.intents}
          initialConflicts={props.initial?.conflicts}
          onRemove={() => setSheet({ kind: "remove", projectId: detailProject.projectId })}
          onAdd={() => setSheet({ kind: "add", projectId: detailProject.projectId })}
          onClose={() => setDetail(null)} />
      ) : null}

      <section className="settings-card" aria-label="Phones">
        <div className="settings-card-title"><h3>Phones</h3></div>
        <p className="settings-card-detail">An iPhone, iPad or Android phone pairs with one device through Remote access and sees the projects that device holds. It cannot run agents itself.</p>
        {props.onOpenPhones !== undefined ? <div className="settings-card-body"><Button className="ds-start" onClick={props.onOpenPhones}>Open Remote access</Button></div> : null}
      </section>

      {sheet?.kind === "add" && sheetProject !== null ? <AddToMacSheet store={store} project={sheetProject} onClose={() => setSheet(null)} /> : null}
      {sheet?.kind === "remove" && sheetProject !== null ? <RemoveSheet store={store} project={sheetProject} onClose={() => setSheet(null)} /> : null}
      {sheet?.kind === "join" ? <JoinSheet store={store} view={view} notHere={notHere} onClose={() => setSheet(null)} /> : null}
      {sheet?.kind === "revoke" ? (() => {
        const host = cols.find((h) => h.hostId === sheet.hostId);
        return host === undefined ? null : <RevokeSheet store={store} hostId={host.hostId} label={host.label} onClose={() => setSheet(null)} />;
      })() : null}
      {sheet?.kind === "update" ? (() => {
        const host = cols.find((h) => h.hostId === sheet.hostId && h.kind === "mac");
        return host === undefined ? null : <DeviceUpdatesDialog bridge={store.bridge} hostId={host.hostId} device={host.label} versions={versionLine(host, me)} onClose={() => setSheet(null)} />;
      })() : null}
      {sheet?.kind === "approve" ? (() => {
        const join = view.peers?.pendingJoins.find((j) => j.joinId === sheet.joinId);
        return join === undefined ? null : <ApproveSheet store={store} join={join} onClose={() => setSheet(null)} />;
      })() : null}
    </div>
  );
}

/** "Runs Kairos 0.9.1; this device runs 0.9.4", or null when they are the same or not known. */
function versionLine(host: Host, me: Host): string | null {
  return host.kairosVersion === null || me.kairosVersion === null || host.kairosVersion === me.kairosVersion ? null : `Runs Kairos ${host.kairosVersion}; this device runs ${me.kairosVersion}.`;
}

const EMPTY_NAMES: ReadonlyMap<string, string> = new Map();

/** Live sync health: a spinner while it starts or stops, warning only where the user has to act (paused, degraded), no mark otherwise. */
function LiveMark(props: { phase: Peers["phase"] }) {
  const { phase } = props;
  if (phase === "starting" || phase === "stopping") return <Spinner />;
  return phase === "paused" || phase === "degraded" ? <StatusDot tone="warning" /> : null;
}

/**
 * The matrix's heading and Reload task queue (KAI-231). The task queue does not hear about projects and
 * tasks another Mac synced, so the user reads it again beside the projects. It sits outside the matrix
 * states, so it works while sync is missing, loading, or failed.
 */
export function MatrixTitle(props: { onReloadQueue?: () => void; reloading?: boolean }) {
  return (
    <div className="settings-card-title">
      <h3>Projects on each device</h3>
      {props.onReloadQueue !== undefined ? (
        <>
          <span className="ds-spacer" />
          <Button variant="ghost" size="sm" icon={<RotateCwIcon />} tooltip="Read the task queue again, to show projects and tasks another device just synced"
            disabled={props.reloading === true} onClick={props.onReloadQueue}>Reload task queue</Button>
        </>
      ) : null}
    </div>
  );
}

export function YourMacs(props: { view: SyncView; store: SyncStore; onJoin: () => void; onReview: (join: PendingJoin) => void }) {
  const { view, store } = props;
  // The switch and live health are L2's (peer.list); L1's sync.status feeds the matrix.
  const peers = view.peers;
  return (
    <section className="settings-card" aria-label="Your devices">
      <div className="settings-card-title"><h3>Your devices</h3></div>
      <p className="settings-card-detail">Keep the same projects, tasks, and task documents on every device signed in to your GitHub account. Devices sync directly over Tailscale.</p>
      <div className="settings-card-body">
        {view.peersRow === "missing" ? (
          <p className="ds-muted" data-state="missing">Syncing between devices is {NOT_YET} on this device. It arrives with a Kairos update.</p>
        ) : peers !== null && !peers.available ? (
          <p className="ds-muted" data-state="missing">{peers.note ?? `Syncing between devices is ${NOT_YET} on this device.`}</p>
        ) : peers === null ? (
          <p className="ds-muted">{view.peersRow === "failed" ? `Sync status did not load${view.readError !== null ? `: ${view.readError}` : "."}` : "Loading…"}</p>
        ) : (
          <>
            <div className="ds-switch-row">
              <Switch label="Sync projects with my other devices" checked={peers.enabled} disabled={view.saving} onCheckedChange={(on) => void store.setEnabled(on)} />
              {view.saving ? <span className="ds-muted">Saving…</span> : null}
            </div>
            {view.error !== null ? <p className="ds-error" role="alert">Could not save: {view.error}</p> : null}
            {/* Live health, kept apart from the saved switch as M12 keeps them; nothing when it would only repeat the switch. */}
            {syncLiveLine(peers) !== null ? <div className="ds-live" data-phase={peers.phase}><LiveMark phase={peers.phase} />{syncLiveLine(peers)}</div> : null}
            {peers.enabled ? <p className="ds-muted">Sync also keeps Remote access on, so your other devices can reach this one.</p> : null}
            {/* M21 section 7: large evidence files arrive when opened, unless this is on. A service
                without the setting shows nothing: a switch that is not there yet is not news. */}
            {peers.keepAllEvidence !== null ? (
              <div className="ds-switch-row ds-sub">
                <Switch label="Keep all evidence on this device" description="Otherwise large screenshots and recordings download when you open them."
                  checked={peers.keepAllEvidence} disabled={view.saving} onCheckedChange={(on) => void store.setKeepAllEvidence(on)} />
              </div>
            ) : null}
            {/* KAI-343: hidden, like the one above, when the service has no such setting. */}
            {peers.autoUpdatePeers != null ? (
              <div className="ds-switch-row ds-sub">
                <Switch label="Update my other devices when this one updates" description="When Kairos restarts here to update, it restarts on your connected devices too, and their agents pause until it finishes."
                  checked={peers.autoUpdatePeers} disabled={view.saving} onCheckedChange={(on) => void store.setAutoUpdatePeers(on)} />
              </div>
            ) : null}
          </>
        )}
        <GithubLine view={view} onRecheck={() => void store.recheckGithub()} />
        {peers !== null && peers.available && peers.enabled ? <JoinLine peers={peers} onJoin={props.onJoin} onReview={props.onReview} /> : null}
      </div>
    </section>
  );
}

function GithubLine(props: { view: SyncView; onRecheck: () => void }) {
  const { github, githubRow } = props.view;
  if (githubRow === "missing") return <div className="ds-line" data-state="missing"><span className="ds-key">GitHub</span><span className="ds-muted">Account status {NOT_YET}</span></div>;
  if (github === null) return null;
  return (
    <div className="ds-line">
      <span className="ds-key">GitHub</span>
      {github.state === "signed_in" ? <span>Signed in as {github.login ?? "your account"}</span>
        : github.state === "missing" ? <span className="ds-warn">GitHub CLI is not installed. In Terminal, run <code>brew install gh</code>, then <code>gh auth login</code>.</span>
        : github.state === "signed_out" ? <span className="ds-warn">Not signed in. In Terminal, run <code>gh auth login</code> with the account your other devices use.</span>
        : <span className="ds-warn">{github.guidance ?? "Kairos could not read your GitHub account."}</span>}
      {github.state !== "signed_in" ? <Button size="sm" className="ds-line-action" onClick={props.onRecheck}>Check again</Button> : null}
    </div>
  );
}

function JoinLine(props: { peers: Peers; onJoin: () => void; onReview: (join: PendingJoin) => void }) {
  const { peers } = props;
  return (
    <>
      {peers.pendingJoins.map((join) => (
        <div key={join.joinId} className="ds-line ds-join" role="status">
          <span className="ds-key">Request</span>
          <span>{join.label} wants to sync your projects</span>
          <Button variant="primary" size="sm" className="ds-line-action" onClick={() => props.onReview(join)}>Review</Button>
        </div>
      ))}
      {!peers.member ? (
        <div className="ds-line">
          <span className="ds-key">Other devices</span>
          <span>{peers.myJoin?.state === "pending" ? `Waiting for approval on ${peers.myJoin.memberLabel ?? "another device"}` : peers.joinable.length > 0 ? "Your other devices are syncing" : "No other device is syncing yet"}</span>
          <Button size="sm" className="ds-line-action" onClick={props.onJoin}>{peers.myJoin?.state === "pending" ? "Show code" : "Join"}</Button>
        </div>
      ) : null}
    </>
  );
}

export function JoinSheet(props: { store: SyncStore; view: SyncView; notHere: CatalogProject[]; onClose: () => void }) {
  const { store, view } = props;
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [addAll, setAddAll] = useState(true);
  const peers = view.peers;
  // Add all is offered after joining, checked by default (M21 section 9). Only the sheet's own
  // button runs it: Escape, a backdrop click or Close dismisses without cloning anything (R3 L4-M3).
  const done = () => {
    if (peers?.myJoin?.state === "approved" && addAll && props.notHere.length > 0) void store.addAll(props.notHere.map((p) => p.projectId));
    props.onClose();
  };
  return (
    <SyncSheet title="Join your other devices" onClose={props.onClose}>
      <JoinSheetBody joinable={peers?.joinable ?? []} myJoin={peers?.myJoin ?? null} busy={busy} error={error} addAll={addAll} notInstalled={props.notHere.length}
        onAddAll={setAddAll} onClose={props.onClose} onDone={done}
        onJoin={(id) => {
          setBusy(true);
          void store.joinRequest(id).then((r) => { setBusy(false); if (!r.ok) setError(r.missing ? `Joining is ${NOT_YET} on this device.` : r.message); });
        }} />
    </SyncSheet>
  );
}

export function Matrix(props: {
  cols: readonly Host[];
  rows: readonly CatalogProject[];
  view: Pick<SyncView, "status">;
  now: number;
  selected: string | null;
  onSelect: (projectId: string) => void;
  onAdd: (projectId: string) => void;
  /** Present on a member device: each other host's header offers Stop syncing (peer.revoke). */
  onRevoke?: (hostId: string) => void;
  /** Opens another device's updates (KAI-343). This device's are in Settings › General. */
  onUpdate?: (hostId: string) => void;
}) {
  const { cols, rows, now } = props;
  const me = cols[0]!;
  return (
    <div className="ds-matrix-scroll">
      <table className="ds-matrix">
        <thead>
          <tr>
            <th scope="col" className="ds-corner">Project</th>
            {cols.map((host) => (
              <th key={host.hostId} scope="col" className={`ds-host ${host.kind}`} data-host={host.hostId}>
                <span className="ds-host-name">{host.kind === "this" ? `${host.label} (this device)` : host.label}</span>
                {/* The model only when the name does not already say it ("Mac mini" over "Mac mini (M4)" adds just the chip). */}
                {host.model !== null && !host.model.startsWith(host.label) ? <span className="ds-fact">{host.model}</span> : null}
                {headerFacts(host, me, now).map((f) => <span key={f.text} className="ds-fact" data-tone={f.tone}>{f.text}</span>)}
              </th>
            ))}
          </tr>
          {/* The actions get a row of their own, so they line up however many facts a device has. */}
          {(props.onRevoke !== undefined || props.onUpdate !== undefined) && cols.some((host) => host.kind === "mac") ? (
            <tr className="ds-actions">
              <td />
              {cols.map((host) => (
                <td key={host.hostId}>
                  {host.kind === "mac" && props.onUpdate !== undefined ? <Button variant="ghost" size="sm" flush onClick={() => props.onUpdate!(host.hostId)}>Updates…</Button> : null}
                  {host.kind === "mac" && props.onRevoke !== undefined ? <Button variant="ghost" size="sm" flush onClick={() => props.onRevoke!(host.hostId)}>Stop syncing</Button> : null}
                </td>
              ))}
            </tr>
          ) : null}
        </thead>
        <tbody>
          {rows.length === 0 ? <tr><td colSpan={cols.length + 1} className="ds-muted">No projects yet.</td></tr> : null}
          {rows.map((project) => (
            <tr key={project.projectId} className={props.selected === project.projectId ? "selected" : undefined}>
              <th scope="row">
                <button type="button" className="ds-project" aria-expanded={props.selected === project.projectId} onClick={() => props.onSelect(project.projectId)}>
                  {project.name}
                </button>
              </th>
              {cols.map((host) => (
                <MatrixCell key={host.hostId} cell={cellFor(project, host, cols, props.view.status)} host={host}
                  onAdd={() => props.onAdd(project.projectId)} onOpen={() => props.onSelect(project.projectId)} />
              ))}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

/** A cell's words, a spinner only while it syncs, and its action as a flush ghost button, the same as each Mac's Stop syncing. */
export function MatrixCell(props: { cell: Cell; host: Host; onAdd?: () => void; onOpen?: () => void }) {
  const { cell, host } = props;
  const text = cellText(cell);
  return (
    <td className="ds-cell" data-state={cell.kind} data-tone={text.tone}>
      <span className="ds-cell-label">{text.tone === "busy" ? <span className="ds-cell-mark"><Spinner /></span> : null}{text.label}</span>
      {text.detail !== null ? <span className="ds-cell-detail">{text.detail}</span> : null}
      {cell.kind === "not_here" && host.kind === "this" && props.onAdd !== undefined ? (
        <Button variant="ghost" size="sm" flush className="ds-cell-action" onClick={props.onAdd}>Add to this device</Button>
      ) : null}
      {cell.kind === "conflict" && props.onOpen !== undefined ? <Button variant="ghost" size="sm" flush className="ds-cell-action" onClick={props.onOpen}>Show copies</Button> : null}
    </td>
  );
}

/** "from Mac mini": the Mac the copy's version came from (L3's copy_origin host ID). */
function conflictFrom(file: ConflictFile, macs: readonly Host[]): string | null {
  const label = macs.find((h) => h.hostId === file.copyOrigin)?.label ?? null;
  return label === null ? null : `from ${label}`;
}

function conflictRoot(file: ConflictFile, projectId: string): FileRoot | null {
  if (file.scope === "task") return file.ownerId === null ? null : { kind: "task", task_id: file.ownerId };
  if (file.scope === "project") return { kind: "project", project_id: file.ownerId ?? projectId };
  return null;
}

export function ProjectDetail(props: {
  project: CatalogProject;
  cols: readonly Host[];
  view: Pick<SyncView, "status">;
  store: SyncStore;
  now: number;
  intents?: Pick<WorkbenchIntents, "openDocument"> | undefined;
  initialConflicts?: ConflictFile[] | "missing" | undefined;
  onAdd: () => void;
  onRemove: () => void;
  onClose: () => void;
}) {
  const { project, cols, store } = props;
  const macs = cols.filter((h) => h.kind !== "phone");
  const me = cols[0]!;
  const [conflicts, setConflicts] = useState<ConflictFile[] | "missing" | "loading" | string>(props.initialConflicts ?? "loading");
  useEffect(() => {
    if (props.initialConflicts !== undefined) return;
    const run = { live: true };
    void store.conflicts(project.projectId).then((r) => {
      if (run.live) setConflicts("files" in r ? r.files : "missing" in r ? "missing" : r.error);
    });
    return () => { run.live = false; };
  }, [store, project.projectId, props.initialConflicts]);

  const origins = [...new Set(project.hosts.flatMap((h) => h.repositories.map((r) => r.originUrl)))].sort();
  // Only the Macs with agents running are listed; a row per idle Mac would say "none" again and again.
  const running = macs.map((host) => ({ host, n: project.hosts.find((h) => h.hostId === host.hostId)?.runningAgents ?? 0 })).filter((r) => r.n > 0);
  const hereKind = cellFor(project, me, cols, props.view.status).kind;
  const installedHere = hereKind !== "not_here" && hereKind !== "offline";

  return (
    <section className="settings-card ds-detail" aria-label={`${project.name} on each device`}>
      <div className="settings-card-title">
        <h3>{project.name}</h3>
        <span className="ds-spacer" />
        {installedHere ? <Button onClick={props.onRemove}>Remove from this device</Button>
          : hereKind === "not_here" ? <Button variant="primary" onClick={props.onAdd}>Add to this device</Button> : null}
        <Button variant="ghost" onClick={props.onClose} aria-label="Close project detail">Close</Button>
      </div>
      {origins.length > 0 ? <h4>Repositories</h4> : null}
      {origins.map((origin) => (
        <div key={origin} className="ds-repo">
          <div className="ds-repo-name">{repoName(origin)}</div>
          <ul>
            {macs.map((host) => {
              const repo = project.hosts.find((h) => h.hostId === host.hostId)?.repositories.find((r) => r.originUrl === origin) ?? null;
              return (
                <li key={host.hostId}>
                  <span>{repoLine(host.label, repo?.path == null ? null : repo.mainHead, repo?.ahead ?? null, repo?.behind ?? null)}</span>
                  {repo?.path != null ? <code className="ds-path">{repo.path}</code> : null}
                </li>
              );
            })}
          </ul>
        </div>
      ))}
      <h4>Running agents</h4>
      {running.length === 0 ? <p className="ds-muted">None</p> : (
        <ul className="ds-agents">
          {running.map(({ host, n }) => <li key={host.hostId}>{host.label}: {n} running</li>)}
        </ul>
      )}
      <h4>Conflict copies</h4>
      {conflicts === "loading" ? <p className="ds-muted">Loading…</p>
        : conflicts === "missing" ? <p className="ds-muted" data-state="missing">Conflict copies are {NOT_YET} on this device.</p>
        : typeof conflicts === "string" ? <p className="ds-muted">Did not load: {conflicts}</p>
        : conflicts.length === 0 ? <p className="ds-muted">None</p>
        : (
          <ul className="ds-conflicts">
            {conflicts.map((file) => {
              const root = conflictRoot(file, project.projectId);
              return (
                <li key={`${file.scope}/${file.ownerId ?? ""}/${file.conflictPath}`}>
                  <span>{file.taskKey !== null ? `${file.taskKey}: ${file.path}` : file.path}</span>
                  <span className="ds-muted">{[conflictFrom(file, macs), clockTime(file.createdAt, props.now)].filter((p) => p !== null).join(", ")}</span>
                  {root !== null && props.intents !== undefined ? (
                    <Button variant="ghost" size="sm" onClick={() => props.intents!.openDocument(root, file.conflictPath, file.conflictPath.split("/").pop())}>Open copy</Button>
                  ) : root === null && file.scope === "user" ? (
                    // R3 L4-m3: no file root reaches the support folder's user/ files yet, so say where the copy is.
                    <code className="ds-path" title="In the Kairos support folder">user/{file.conflictPath}</code>
                  ) : null}
                </li>
              );
            })}
          </ul>
        )}
    </section>
  );
}
