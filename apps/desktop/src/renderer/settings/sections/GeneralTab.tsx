// KAI-127 lane 2: Settings › General, in Focus Queue's order (QueueSettingsView.swift generalTab),
// mapped to Kairos: Updates (KAI-195: owed drains) and About Kairos (for FQ's Updates), Projects, Experimental (KAI-231), Keyboard shortcuts,
// Mac restarts, Idle agents, Notifications
// (KAI-118; Capacity and scheduling is on Appearance since KAI-231), Reports (Lane 5), and Tools › Diagnostics. Left out: Markdown files, Bulletin board,
// weekly cleanup, and Connector diagnostics; the lane's result gives the reason for each.
import { isAppProject } from "@kairos/domain/project-rules";
import { isMissingService } from "../../service-version.js";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { DaemonStatus } from "../../bridge.js";
import { getDevelopment } from "../../api/development.js";
import { detectPlatform } from "../../commands/keyboard.js";
import { useListState } from "../../hooks.js";
import { NotificationSettings } from "../../queue/NotificationSettings.js";
import { ProjectWizard } from "../../queue/ProjectWizard.js";
import { SandboxWarning } from "../../shell/SandboxWarning.js"; // KAI-290
import { useViewPrefs, viewPrefs } from "../../shell/view-prefs.js";
import { IDLE_SUSPEND_CHOICES, idleDurationText, idleSuspendMinutes, MAX_AGENTS_CHOICES, maxAgentsSetting, resumeAfterRestart, type CoreSettings } from "../../api/core-agents.js";
import { aboutRows, KAIROSD_LOG_PATH, SETTINGS_FILE_PATH, shortcutGroups, TECHNICAL_ABOUT_LABELS } from "../general-model.js";
import type { HostSlots } from "../../load.js";

import type { SettingsContext } from "../model.js";
import { Button, Disclosure, Field, Kbd, Select, VisuallyHidden } from "../../ui/index.js";
import { refocusIfLost } from "../../ui/focus-return.js";
import { OnlyThere } from "../device/OnlyThere.js"; // KAI-306
import { GroupHeading, SettingCaption, SettingField, SettingRow, SettingsSection, SettingToggle } from "../primitives.js";
import { ReportsSettings } from "./ReportsSettings.js";
import { DataFullNotice } from "../../viewers/DataFullNotice.js";
import { UpdatesCard } from "../../updates/UpdatesCard.js";
import { useCopied } from "../../CopyButton.js";
import { capital, remoteHost } from "@kairos/domain/host";
import { listArchivedProjects, type ArchivedProjectItem } from "../../api/project-lifecycle.js";
import { ArchivedProjects, ArchiveProjectDialog, DeleteProjectDialog, type LifecycleNote } from "./ProjectLifecycleDialogs.js";

/** KAI-340: the Archive or Delete dialog that is open. */
type LifecycleDialog = { projectId: string; name: string } & ({ kind: "archive" } | { kind: "delete"; archived: boolean });

/** A path Kairos cannot open for you: shown in full, selectable, with a Copy button. */
function PathRow(props: { label: string; path: string; detail: string }) {
  const { copied, failed, copy } = useCopied();
  return (
    <div className="general-path">
      <div className="general-path-head">
        <span>{props.label}</span>
        <Button size="sm" variant="ghost" onClick={() => copy(props.path)}>
          {copied ? "Copied" : <>Copy path<VisuallyHidden> of {props.label}</VisuallyHidden></>}
        </Button>
      </div>
      <code className="general-code">{props.path}</code>
      <SettingCaption tone={failed ? "warning" : "muted"}>{failed ? "Copy failed; select the path instead." : props.detail}</SettingCaption>
    </div>
  );
}

function AboutCard(props: { ctx: SettingsContext }) {
  const { bridge } = props.ctx;
  const [status, setStatus] = useState<DaemonStatus | null>(null);
  const [checks, setChecks] = useState(0);
  useEffect(() => {
    const run = { live: true };
    bridge.daemon.status()
      .then((next) => { if (run.live) setStatus(next); })
      .catch((error: unknown) => { if (run.live) setStatus({ state: "failed", remediation: (error as Error).message }); });
    return () => { run.live = false; };
  }, [bridge, checks]);
  // A service on its way up is asked again by itself until it settles; a button would only race it.
  const settling = status?.state === "starting" || status?.state === "recovering";
  const rows = aboutRows(status);
  const technical = rows.filter((row) => TECHNICAL_ABOUT_LABELS.has(row.label));
  useEffect(() => {
    if (!settling) return;
    const timer = setTimeout(() => setChecks((n) => n + 1), 2_000);
    return () => clearTimeout(timer);
  }, [settling, status]);
  return (
    <SettingsSection title="Version">
      <dl className="general-info">
        {rows.filter((row) => !TECHNICAL_ABOUT_LABELS.has(row.label)).map((row) => (
          <div key={row.label}><dt>{row.label}</dt><dd>{row.value}</dd></div>
        ))}
      </dl>
      {technical.length > 0 ? (
        <Disclosure summary="Technical details">
          <dl className="general-info">
            {technical.map((row) => <div key={row.label}><dt>{row.label}</dt><dd>{row.value}</dd></div>)}
          </dl>
        </Disclosure>
      ) : null}
      {/* A running service needs no second look; Check again is for one that is not answering. */}
      {status !== null && (status.state === "failed" || status.state === "absent") ? (
        <div className="settings-actions">
          <Button size="sm" onClick={() => { setStatus(null); setChecks((n) => n + 1); }} title="Ask the Kairos service again">Check again</Button>
        </div>
      ) : null}
    </SettingsSection>
  );
}

function ProjectsCard(props: { ctx: SettingsContext; onWizard: () => void }) {
  const { ctx } = props;
  const list = useListState(ctx.model);
  const projects = list.projects;
  const [chosen, setChosen] = useState<string | null>(null);
  // Focus Queue: the queue's project first, then the first one; a removed project falls back.
  const projectId = chosen !== null && projects.some((p) => p.project_id === chosen) ? chosen : list.selectedProjectId ?? projects[0]?.project_id ?? null;
  const project = projects.find((p) => p.project_id === projectId) ?? null;
  const [folder, setFolder] = useState<{ projectId: string; path: string | null; error: string | null } | null>(null);
  const [archived, setArchived] = useState<ArchivedProjectItem[]>([]);
  const [dialog, setDialog] = useState<LifecycleDialog | null>(null);
  const [note, setNote] = useState<LifecycleNote | null>(null);
  // KAI-187: All has no project folder or process; its folder is the user scope.
  const appScope = isAppProject(projectId);
  // KAI-161: on the phone the card names the Mac's projects; their folders and files stay on the Mac.
  const mobile = ctx.mobile === true;
  const loadArchived = useCallback(() => {
    if (mobile) return;
    listArchivedProjects(ctx.bridge)
      .then((items) => setArchived(items))
      .catch(() => { /* Older kairosd without archive support: keep list hidden. */ });
  }, [ctx.bridge, mobile]);
  useEffect(() => { loadArchived(); }, [loadArchived]);
  // Restoring or deleting an archived project takes its row away, and focus with it: it goes to the project list.
  const projectSelect = useRef<HTMLSelectElement>(null);
  useEffect(() => {
    if (note === null) return;
    const frame = refocusIfLost(() => projectSelect.current);
    return () => cancelAnimationFrame(frame);
  }, [note, archived]);
  const act = (next: LifecycleDialog) => { setNote(null); setDialog(next); };
  const finish = (done: LifecycleNote) => {
    setDialog(null);
    setNote(done);
    loadArchived();
    void ctx.model.load();
  };
  useEffect(() => {
    if (mobile || projectId === null || isAppProject(projectId)) return;
    const run = { live: true };
    getDevelopment(ctx.bridge, projectId)
      .then((view) => { if (run.live) setFolder({ projectId, path: typeof view.project_dir === "string" ? view.project_dir : null, error: null }); })
      .catch((error: unknown) => { if (run.live) setFolder({ projectId, path: null, error: isMissingService(error) ? "needs the updated Kairos service" : (error as Error).message }); });
    return () => { run.live = false; };
  }, [ctx.bridge, projectId, mobile]);
  const shownFolder = folder !== null && folder.projectId === projectId ? folder : null;
  const { experimental } = useViewPrefs();

  /** Settings covers the workbench, so opening something returns to it. */
  const open = (action: () => void) => { action(); ctx.close(); };
  const root = projectId === null ? null : { kind: "project" as const, project_id: projectId };
  /** KAI-183: project files open in Review's project layout (the project folder's tree), not beside a selected task. */
  const openProjectFile = (path: string | null, title: string) => {
    if (root === null) return;
    if (ctx.intents.openProjectDocument !== undefined) ctx.intents.openProjectDocument(root.project_id, path, path === null ? undefined : title);
    else if (path === null) ctx.intents.openFiles(root, title);
    else ctx.intents.openDocument(root, path, title);
  };

  return (
    <SettingsSection title="Projects" id="project-settings"
      detail={mobile ? `Add or change projects in Kairos on your ${remoteHost()}.` : "Choose a project to see its folder and files. Opening a file or view returns to the workbench to show it."}>
      {project === null || root === null ? (
        <SettingCaption>Add a project to organize tasks by repository.</SettingCaption>
      ) : (
        <>
          <Field className="general-project" label="Project">
            {(id) => (
              <Select id={id} ref={projectSelect} aria-label={`Project: ${project.name}`} value={project.project_id} onChange={(e) => setChosen(e.target.value)}>
                {projects.map((p) => <option key={p.project_id} value={p.project_id}>{p.name}</option>)}
              </Select>
            )}
          </Field>
          <div className="general-project-facts">
            {project.project_id === list.selectedProjectId ? <span>Active in the queue</span> : null}
            {project.task_prefix !== undefined && project.task_prefix !== null && project.task_prefix !== "" ? <span>Task IDs: {project.task_prefix}-###</span> : null}
            {appScope ? <span className="general-project-folder">All shows every project's tasks and holds tasks that belong to no project. Its memory holds your own facts, which brief every agent in every project.</span> : mobile ? null : <span className="general-project-folder">
              {shownFolder === null ? "Project folder: loading…"
                : shownFolder.path !== null ? <>Project folder: <code className="general-code">{shownFolder.path}</code></>
                : `Project folder unavailable: ${shownFolder.error ?? "the Kairos service did not report it"}`}
            </span>}
          </div>
          {mobile ? null : <DataFullNotice bridge={ctx.bridge} root={root} />}{/* KAI-240 */}
          {mobile ? null : <div className="settings-actions" role="group" aria-label="Open project files">
            <Button size="sm" onClick={() => open(() => openProjectFile(null, `${project.name} files`))} title="The project folder: plan, memory, and documents">Files</Button>
            {appScope ? null : <Button size="sm" onClick={() => open(() => openProjectFile("plan.md", `${project.name} plan`))} title="plan.md in the project folder">Plan</Button>}
            <Button size="sm" onClick={() => open(() => openProjectFile("data.md", appScope ? "Your memory" : `${project.name} memory`))}
              title={appScope ? "data.md: your facts, used to brief every agent in every project" : "data.md: this project's facts"}>Memory</Button>
            {appScope ? null : <Button size="sm" onClick={() => open(() => ctx.intents.openFiles({ kind: "repository", project_id: project.project_id }, `${project.name} repository`))} title="The project's repository, read-only">Repository</Button>}
            {experimental && ctx.intents.openDevelopment !== undefined && !appScope ? (
              <Button size="sm" tooltip="The project's phases, steps and modules, in Process"
                onClick={() => open(() => {
                  if (project.project_id !== list.selectedProjectId) void ctx.model.selectProject(project.project_id);
                  ctx.intents.openDevelopment?.();
                })}>Dev plan</Button>
            ) : null}
          </div>}
          {!mobile && experimental && project.project_id !== list.selectedProjectId && !appScope ? <SettingCaption>Dev plan makes this project active in the queue; the other buttons do not.</SettingCaption> : null}
          {mobile || appScope ? null : (
            <div className="settings-actions" role="group" aria-label="Put the project away">
              <Button size="sm" onClick={() => act({ kind: "archive", projectId: project.project_id, name: project.name })}>Archive project…</Button>
              <Button size="sm" onClick={() => act({ kind: "delete", projectId: project.project_id, name: project.name, archived: false })}>Delete project…</Button>
            </div>
          )}
        </>
      )}
      {/* Always there, so a screen reader announces the text when it comes. */}
      <div role="status" className="general-lifecycle-note">{note !== null ? <SettingCaption>{note.text}</SettingCaption> : null}</div>
      {note !== null && note.workspace !== null ? <PathRow label="Workspace kept" path={note.workspace} detail="Its files are still on disk." /> : null}
      {dialog?.kind === "archive" ? <ArchiveProjectDialog bridge={ctx.bridge} projectId={dialog.projectId} projectName={dialog.name} onClose={() => setDialog(null)} onDone={finish} /> : null}
      {dialog?.kind === "delete" ? <DeleteProjectDialog bridge={ctx.bridge} projectId={dialog.projectId} projectName={dialog.name} archived={dialog.archived} onClose={() => setDialog(null)} onDone={finish}
        {...(dialog.archived ? {} : { onArchiveInstead: () => act({ kind: "archive", projectId: dialog.projectId, name: dialog.name }) })} /> : null}
      {mobile ? null : (
        <div className="settings-actions">
          <Button size="sm" onClick={props.onWizard}>New project…</Button>
        </div>
      )}
      {mobile ? null : <ArchivedProjects bridge={ctx.bridge} items={archived} onRestored={finish}
        onDelete={(item) => act({ kind: "delete", projectId: item.project_id, name: item.name, archived: true })} />}
    </SettingsSection>
  );
}

/** KAI-231: features still being built stay hidden until this is on. Per device (shell/view-prefs.ts). */
function ExperimentalCard() {
  const { experimental } = useViewPrefs();
  return (
    <SettingsSection title="Experimental" detail="Features still being built: Queue chat, Process › Dev plan, the project map, agent contracts and scopes.">
      <SettingToggle label="Show experimental features" checked={experimental}
        onChange={(next) => viewPrefs.update({ experimental: next })} />
    </SettingsSection>
  );
}

function ShortcutsCard() {
  const { experimental } = useViewPrefs();
  const groups = useMemo(() => shortcutGroups(detectPlatform(), experimental), [experimental]);
  return (
    <SettingsSection title="Keyboard shortcuts"
      detail="Shortcuts that work while Kairos is in front. Every other key goes to the focused terminal or editor.">
      {groups.map((group) => (
        <div key={group.title} className="general-shortcut-group">
          <h4 className="general-subheading">{group.title}</h4>
          {group.rows.map((row) => (
            <SettingRow key={row.id} label={row.title} detail={row.detail === "" ? undefined : row.detail}>
              <Kbd>{row.keys}</Kbd>
            </SettingRow>
          ))}
        </div>
      ))}
    </SettingsSection>
  );
}


/**
 * KAI-159 (D1, D4): what happens to the agents when this Mac restarts, logs out, or shuts down.
 * Kairos always closes them safely first; this switch decides whether they come back on their own.
 */
export function RestartCard(props: { ctx: SettingsContext }) {
  const { ctx } = props;
  return (
    <SettingsSection title={`${capital(remoteHost())} restarts`}
      detail="Before macOS restarts, logs out, or shuts down, Kairos interrupts each agent, ends its CLI, and closes its terminal, so nothing is cut off mid-write.">
      <SettingToggle label="Resume agents after a restart" checked={resumeAfterRestart(ctx.settings)} disabled={ctx.disabled}
        detail="On: every agent a restart, logout, or lost terminal host ended comes back by itself, in its own pane and conversation. Work that was running is not replayed. Off: each one waits for you to press Resume."
        onChange={(next) => ctx.change({ "sessions.resume_after_restart": next })} />
    </SettingsSection>
  );
}

/** KAI-317: the live database is the only copy unless this is on (backups.enabled); kairosd then keeps exactly one. */
export function BackupCard(props: { ctx: SettingsContext }) {
  const { ctx } = props;
  return (
    <SettingsSection title="Database backup" detail={`Kairos keeps one database on ${ctx.otherDevice ?? `this ${remoteHost()}`}, always up to date.`}>
      <SettingToggle label="Keep a daily backup" checked={ctx.settings?.["backups.enabled"] ?? false} disabled={ctx.disabled}
        detail="One extra copy, replaced each day, as large as the database. Turning this off deletes the copy within the hour."
        onChange={(next) => ctx.change({ "backups.enabled": next })} />
    </SettingsSection>
  );
}

/** KAI-166: the one-sentence tradeoff under Settings › Suspend idle agents. */
export const IDLE_SUSPEND_TRADEOFF = "Closes agents that have waited for you this long to free their session slot and memory; Resume brings back the same conversation in a few seconds, but anything still running in their terminal stops, and they can't receive messages until resumed.";

/**
 * KAI-166: Settings › Suspend idle agents (sessions.idle_suspend_minutes). Off by default. kairosd
 * applies it only to agents a resume brings back into the same conversation; an agent launched with
 * its own --exit-when-idle keeps that.
 */
export function IdleAgentsCard(props: { ctx: SettingsContext }) {
  const { ctx } = props;
  const current = idleSuspendMinutes(ctx.settings);
  const choices = IDLE_SUSPEND_CHOICES.includes(current) ? IDLE_SUSPEND_CHOICES : [...IDLE_SUSPEND_CHOICES, current];
  return (
    <SettingsSection title="Idle agents" detail="Each running agent takes one of the terminal host's session slots, whether or not it is working.">
      <SettingField label="Suspend idle agents after" detail={IDLE_SUSPEND_TRADEOFF}>
        {(id, describedBy) => (
          <Select id={id} aria-describedby={describedBy} value={current === null ? "off" : String(current)} disabled={ctx.disabled}
            onChange={(e) => ctx.change({ "sessions.idle_suspend_minutes": e.target.value === "off" ? null : Number(e.target.value) })}>
            {choices.map((minutes) => <option key={minutes ?? "off"} value={minutes === null ? "off" : String(minutes)}>{idleDurationText(minutes)}</option>)}
          </Select>
        )}
      </SettingField>
    </SettingsSection>
  );
}

/**
 * KAI-178: Settings › Maximum agents (sessions.max_agents). Auto, the default, scales with the
 * computer's memory. `slots` is the queue's own reading, so this asks kairosd for nothing. It is about
 * this computer, so another device's page (KAI-306) passes null and the card names that device.
 */
export function MaxAgentsSetting(props: { ctx: SettingsContext; slots: HostSlots | null }) {
  const { ctx, slots } = props;
  const current = maxAgentsSetting(ctx.settings);
  const choices = MAX_AGENTS_CHOICES.includes(current) ? MAX_AGENTS_CHOICES : [...MAX_AGENTS_CHOICES, current];
  const wanted = current ?? slots?.auto;
  // A host started before KAI-178 keeps its 64 until it restarts, whatever is chosen here.
  const held = slots?.hostMax !== undefined && wanted !== undefined && wanted > slots.hostMax ? slots.hostMax : null;
  const there = ctx.otherDevice === undefined;
  return (
    <SettingsSection title="Maximum agents" detail={`How many agents ${there ? `this ${remoteHost()}` : ctx.otherDevice} runs at once, counting agents launched ${there ? "here" : "there"} for a cluster node.`}>
      <SettingField label="Run at most" detail={`Auto allows about 4 agents per GB of memory, and at least 64. Lowering it stops nothing that runs.${held === null ? "" : ` The terminal host running now stops at ${held}; the higher limit starts when an update restarts it.`}`}>
        {(id, describedBy) => (
          <Select id={id} aria-describedby={describedBy} value={current === null ? "auto" : String(current)} disabled={ctx.disabled}
            onChange={(e) => ctx.change(maxAgentsPatch(e.target.value))}>
            {choices.map((n) => <option key={n ?? "auto"} value={n === null ? "auto" : String(n)}>{n === null ? slots?.auto === undefined ? "Auto" : `Auto (${slots.auto})` : String(n)}</option>)}
          </Select>
        )}
      </SettingField>
    </SettingsSection>
  );
}

/** The change a choice in Run at most makes: only its own key. */
export const maxAgentsPatch = (value: string): Partial<CoreSettings> => ({ "sessions.max_agents": value === "auto" ? null : Number(value) });

function MaxAgentsCard(props: { ctx: SettingsContext }) {
  return <MaxAgentsSetting ctx={props.ctx} slots={useListState(props.ctx.model).hostSlots} />;
}

function DiagnosticsCard(props: { ctx: SettingsContext }) {
  // The files are on the Mac, so the phone shows only the token measurements.
  const mobile = props.ctx.mobile === true;
  return (
    <SettingsSection title="Diagnostics" detail={mobile ? "Inspect token use." : "Inspect token use, or find the configuration file for options that have no control here."}>
      <div className="settings-actions">
        <Button size="sm" data-opens="analytics" onClick={props.ctx.openAnalytics} tooltip="Local prompt and agent token measurements">Token analytics</Button>
      </div>
      {mobile ? null : <>
      <SandboxWarning bridge={props.ctx.bridge} full />
      <PathRow label="Advanced configuration" path={SETTINGS_FILE_PATH}
        detail="The Kairos service's settings file. Open it in an editor; the service reads it again on the next prompt or launch and drops keys it does not know." />
      <PathRow label="Kairos service log" path={KAIROSD_LOG_PATH}
        detail="What the Kairos service did, with its errors. Open it in Console or a terminal." />
      </>}
    </SettingsSection>
  );
}

export function GeneralTab(props: { ctx: SettingsContext }) {
  const { ctx } = props;
  const [wizard, setWizard] = useState(false);
  if (ctx.otherDevice !== undefined) {
    return (
      <>
        <NotificationSettings device={ctx.otherDevice} settings={ctx.settings as Record<string, unknown> | null} disabled={ctx.disabled}
          change={(changes) => ctx.change(changes as Partial<CoreSettings>)} />
        <IdleAgentsCard ctx={ctx} />
        {/* Absent from a Kairos older than KAI-178, which would refuse the change. */}
        {ctx.settings !== null && "sessions.max_agents" in ctx.settings ? <MaxAgentsSetting ctx={ctx} slots={null} /> : null}
        <RestartCard ctx={ctx} />
        {/* Absent from a Kairos older than KAI-317. */}
        {ctx.settings !== null && "backups.enabled" in ctx.settings ? <BackupCard ctx={ctx} /> : null}
        <OnlyThere device={ctx.otherDevice} items={["Project folders", "Keyboard shortcuts", "Experimental features", "Reports", "Updates and the installed version", "Diagnostics"]} />
      </>
    );
  }
  return (
    <>
      {/* What people change most comes first; the build's facts (updates, version, diagnostics) last.
          The title bar's update pill already says when an update is waiting. */}
      <NotificationSettings settings={ctx.settings as Record<string, unknown> | null} disabled={ctx.disabled}
        change={(changes) => ctx.change(changes as Partial<CoreSettings>)} />
      <IdleAgentsCard ctx={ctx} />
      <MaxAgentsCard ctx={ctx} />
      <RestartCard ctx={ctx} />
      <BackupCard ctx={ctx} />
      <ProjectsCard ctx={ctx} onWizard={() => setWizard(true)} />
      {ctx.mobile === true ? null : <ShortcutsCard />}
      <ExperimentalCard />
      <GroupHeading title="Reports" />
      <ReportsSettings ctx={ctx} />
      <GroupHeading title="About" />
      <UpdatesCard ctx={ctx} />
      <AboutCard ctx={ctx} />
      <DiagnosticsCard ctx={ctx} />
      {/* The wizard's dialog closes on Escape without claiming the key; claim it here (React events
          bubble through its portal) so Settings stays open. */}
      {wizard ? (
        <div onKeyDown={(e) => { if (e.key === "Escape") e.preventDefault(); }}>
          <ProjectWizard bridge={ctx.bridge} model={ctx.model} onClose={() => setWizard(false)} />
        </div>
      ) : null}
    </>
  );
}
