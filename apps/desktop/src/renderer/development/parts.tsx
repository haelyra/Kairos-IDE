// KAI-110 lane 4: the pieces the full-screen Process view is built from,
// ported from Focus Queue's ProjectTabView (step markers, artifact and
// guideline chips, the document information menu, steward line, Agent
// contracts, module status) plus the "Next for you" callout and live task
// chips. Text, help and order follow Focus Queue.
import { BookOpenIcon, ChevronDownIcon, ChevronRightIcon, CircleCheckIcon, EllipsisIcon, FileIcon, FileTextIcon, FolderIcon } from "lucide-react";
import { joinDisplayParts } from "@kairos/domain/format-status";
import { useState, type DragEvent, type ReactNode } from "react";
import {
  MODULE_REPOSITORY_FOLDER, MODULE_STATUSES, MODULE_STATUS_TITLES, PHASE_BRIEFS,
  linkedTaskIDs, moduleBlockedBy, moduleStatus, stepGuidelines, stepStatus,
  ARTIFACT_GUIDELINES, MODULE_GUIDELINE, moduleFileDisplayTitle,
  type DevelopmentModule, type DevelopmentModuleStatus, type DevelopmentPhase, type DevelopmentProcess, type DevelopmentStep,
} from "@kairos/domain/development";
import type { ContractStatus, DevelopmentArtifactInfo, DevelopmentGet } from "../api/development.js";
import type { QueueTask } from "../api/tasks.js";
import { Badge, Button, MenuButton, Spinner, StatusDot, type MenuItem, type Tone } from "../ui/index.js";
import { statusLabel, taskStatusTone } from "../queue/queue-view.js";
import type { FileRoot, WorkbenchIntents } from "../workbench/intents.js";
import type { DevelopmentModel, DevelopmentSnapshot } from "./model.js";
import {
  CONTRACTS_FOOTNOTE, CONTRACT_CHIP_TONES, CONTRACT_DESCRIPTIONS, CONTRACT_STEP_TEXT, EXPERIMENTAL_BADGE, EXPERIMENTAL_HELP, MODULE_FILE_DESCRIPTION, MODULE_STATUS_HINT, STEP_HELP,
  artifactDescription, artifactHelp, artifactLabel, artifactState, contractChip, contractOpenPath, generateLabel, guidelineChipLabel, markIncompleteOp, markerAdvanceOp, markerLabel, noteHelp,
  stepArtifacts, stewardCaption, type NextAction,
} from "./view.js";
import { plural } from "../format.js";

/** Everything a Process surface needs from the app. */
export type ProcessContext = {
  dev: DevelopmentModel;
  snap: DevelopmentSnapshot;
  data: DevelopmentGet;
  process: DevelopmentProcess;
  projectId: string;
  projectName: string;
  intents: WorkbenchIntents;
  /** Live queue tasks by uppercase key, for chips (status, agents). */
  tasksByKey: ReadonlyMap<string, QueueTask>;
  /** Shows a task in the queue rail (a chip click). */
  focusTask: (key: string) => void;
  now: number;
};

export const projectRoot = (ctx: ProcessContext): FileRoot => ({ kind: "project", project_id: ctx.projectId });
const busy = (ctx: ProcessContext) => ctx.snap.busy !== null;

export function openProjectDoc(ctx: ProcessContext, path: string): void {
  ctx.intents.openDocument(projectRoot(ctx), path);
}

function openGuideline(ctx: ProcessContext, name: string): void {
  ctx.intents.openGuideline?.(name);
}

// ----------------------------------------------------------------------- steps

/** What the marker's right-click menu and the step's ⋯ menu offer. */
export function stepMenuItems(ctx: ProcessContext, step: DevelopmentStep): MenuItem[] {
  return [{ label: "Mark incomplete", onSelect: () => void ctx.dev.mutate(markIncompleteOp(step.id)) }];
}

/** The step's round marker: a click advances it (pending → done → accepted); right-click offers Mark incomplete. */
export function StepMarker(props: { ctx: ProcessContext; step: DevelopmentStep; disabled?: boolean }) {
  const { ctx, step } = props;
  const status = stepStatus(ctx.process, step);
  return (
    <MenuButton className={`dev-marker ${status}`} ariaLabel={markerLabel(step, status)} title={STEP_HELP[status]} disabled={props.disabled === true || busy(ctx)}
      label={<i aria-hidden="true" />}
      onPrimary={() => void ctx.dev.mutate(markerAdvanceOp(step.id, status))}
      items={() => stepMenuItems(ctx, step)} />
  );
}

/**
 * The step's ⋯ menu, so Mark incomplete is reachable by keyboard as well as by right-clicking the
 * marker. Only on the current phase's started steps; it shows on hover, on focus and while open.
 */
export function StepMenu(props: { ctx: ProcessContext; step: DevelopmentStep; disabled?: boolean }) {
  const { ctx, step } = props;
  if (props.disabled === true || stepStatus(ctx.process, step) === "pending") return null;
  return (
    <MenuButton variant="ghost" size="sm" iconOnly className="dev-step-menu" align="end" ariaLabel={`${step.title}: more actions`} disabled={busy(ctx)}
      label={<EllipsisIcon />} items={() => stepMenuItems(ctx, step)} />
  );
}

/** Marks one optional step ("Optional"). The feature itself is marked experimental by its tab label, "Process (experimental)". */
export function ExperimentalBadge() {
  return <Badge title={EXPERIMENTAL_HELP}>{EXPERIMENTAL_BADGE}</Badge>;
}

/** The contract line, the module files chip, or the artifact chips, then guideline chips. */
export function StepDocuments(props: { ctx: ProcessContext; step: DevelopmentStep }) {
  const { ctx, step } = props;
  const guidelines = ctx.process.planningGuidelines === true ? stepGuidelines(step) : [];
  let documents: ReactNode = null;
  if (step.id === "contract") documents = <div className="dev-caption">{CONTRACT_STEP_TEXT}</div>;
  else if (step.id === "modules" || step.id === "phase0-qa" || step.id === "build") documents = <ModuleFolderChip ctx={ctx} />;
  else {
    const artifacts = stepArtifacts(ctx.data, step);
    if (artifacts.length > 0) documents = <ArtifactChips ctx={ctx} step={step} artifacts={artifacts} />;
  }
  return (
    <>
      {documents}
      {guidelines.length > 0 ? (
        <div className="dev-chip-row">
          {guidelines.map((name) => (
            <Button key={name} variant="ghost" size="sm" icon={<BookOpenIcon />} title={`Open ${name}: the file's format, generator prompt, self-check, and your review checklist. Experimental.`}
              aria-label={`Open ${name}`} onClick={() => openGuideline(ctx, name)}>
              {guidelineChipLabel(name, guidelines.length)}
            </Button>
          ))}
        </div>
      ) : null}
    </>
  );
}

export function StepNote(props: { source: string | undefined; note: string }) {
  return <div className="dev-note" title={noteHelp(props.source)}>{props.note}</div>;
}

/** One chip per document: a check once reviewed, a page with text once written, disabled until the file exists. */
export function ArtifactChips(props: { ctx: ProcessContext; step: DevelopmentStep; artifacts: DevelopmentArtifactInfo[] }) {
  const { ctx, step } = props;
  return (
    <div className="dev-chip-row dev-chip-grid">
      {props.artifacts.map((a) => {
        const state = artifactState(a);
        const icon = state === "checked" ? <CircleCheckIcon /> : state === "exists" ? <FileTextIcon /> : <FileIcon />;
        return (
          <span key={a.artifact} className="dev-chip-pair">
            <Button variant="ghost" size="sm" icon={icon} disabled={!a.exists} title={artifactHelp(a)} aria-label={artifactLabel(a)}
              data-artifact={a.artifact} data-artifact-state={state} onClick={() => openProjectDoc(ctx, a.file)}>
              {a.artifact}
            </Button>
            <DocumentInfoMenu ctx={ctx} description={artifactDescription(a.artifact, step)} taskKeys={linkedTaskIDs(ctx.process, { step: step.id })}
              guidelines={ARTIFACT_GUIDELINES[a.artifact] !== undefined ? [ARTIFACT_GUIDELINES[a.artifact]!] : []} open={a.exists ? () => openProjectDoc(ctx, a.file) : null} name={a.file} />
          </span>
        );
      })}
    </div>
  );
}

type DocumentInfo = { ctx: ProcessContext; description: string; taskKeys: string[]; guidelines: string[]; open: (() => void) | null; name: string; actions?: MenuItem[] };

/** Focus Queue's PlanningDocumentInformationMenu: description, Open and the document's other actions, Linked tasks, Guideline files. */
export function DocumentInfoMenu(props: DocumentInfo) {
  return <MenuButton variant="ghost" size="sm" iconOnly ariaLabel={`Document information: ${props.name}`} title="Document information" label={<EllipsisIcon />} items={() => documentInfoItems(props)} />;
}

/** The document information menu's items, built when it opens. */
export function documentInfoItems(props: DocumentInfo): MenuItem[] {
  const { ctx } = props;
  return [
    { kind: "note", label: props.description },
    { kind: "separator" },
    props.open !== null ? { label: "Open document", onSelect: props.open } : { kind: "note", label: "Document not created yet" },
    ...(props.actions ?? []),
    { kind: "section", label: "Linked tasks" },
    ...(props.taskKeys.length === 0 ? [{ kind: "note" as const, label: "No linked tasks" }]
      : props.taskKeys.map((key) => { const title = ctx.data.tickets.find((t) => t.id === key)?.title; return { label: title !== undefined ? `${key}: ${title}` : key, onSelect: () => ctx.focusTask(key) }; })),
    { kind: "section", label: "Guideline files" },
    ...(props.guidelines.length === 0 ? [{ kind: "note" as const, label: "No bundled guideline for this document" }]
      : props.guidelines.map((name) => ({ label: name, onSelect: () => openGuideline(ctx, name) }))),
  ];
}

// ----------------------------------------------------------------------- module files

export function openModuleFile(ctx: ProcessContext, file: { file: string; path: string; location: "repository" | "project" }): void {
  let target: { root: FileRoot; path: string };
  if (file.location === "repository") target = { root: { kind: "repository", project_id: ctx.projectId }, path: `${MODULE_REPOSITORY_FOLDER}/${file.file}` };
  else {
    const dir = ctx.data.project_dir.endsWith("/") ? ctx.data.project_dir : `${ctx.data.project_dir}/`;
    target = { root: projectRoot(ctx), path: file.path.startsWith(dir) ? file.path.slice(dir.length) : `modules/${file.file}` };
  }
  ctx.intents.openDocument(target.root, target.path);
}

/** "Module files · 4": shows or hides the module folder's files under the step. */
export function ModuleFolderChip(props: { ctx: ProcessContext }) {
  const { ctx } = props;
  const [open, setOpen] = useState(false);
  const count = ctx.data.module_files.length;
  return (
    <>
      <div className="dev-chip-row">
        <Button variant="ghost" size="sm" icon={<FolderIcon />} trailing={open ? <ChevronDownIcon size={12} /> : <ChevronRightIcon size={12} />} aria-expanded={open} title="Browse the module folder: each module's design (I/O) file."
          onClick={() => setOpen((v) => !v)}>
          {count === 0 ? "Module files" : `Module files · ${count}`}
        </Button>
      </div>
      {open ? <ModuleFilesList ctx={ctx} /> : null}
    </>
  );
}

/** The module folder: each module's design file plus shared files, as links. */
export function ModuleFilesList(props: { ctx: ProcessContext }) {
  const { ctx } = props;
  const files = ctx.data.module_files;
  if (files.length === 0) return <div className="dev-caption">No module files yet. Module design files live in <code>modules/</code> in the project folder or <code>docs/modules/</code> in the repository.</div>;
  return (
    <ul className="dev-module-files">
      {files.map((f) => (
        <li key={`${f.location}:${f.file}`}>
          <Button variant="link" title={f.path} onClick={() => openModuleFile(ctx, f)}>{moduleFileDisplayTitle(f.module_id, f.title).replaceAll("`", "")}</Button>
          {f.one_line !== "" ? <span className="dev-caption"> · {f.one_line}</span> : null}
        </li>
      ))}
    </ul>
  );
}

// ----------------------------------------------------------------------- steward

export function StewardLine(props: { ctx: ProcessContext }) {
  const { ctx } = props;
  const run = ctx.process.steward;
  const running = ctx.snap.stewardRunning;
  const failed = run?.error !== undefined;
  return (
    <div className="dev-steward" data-failed={failed ? "" : undefined}>
      {running ? <Spinner /> : null}
      <span className="dev-steward-text">{stewardCaption(run, running, ctx.now)}</span>
      <Button variant="ghost" size="sm" disabled={running || busy(ctx)} title="Link new tasks and project files to steps now with the placement model"
        aria-label="Sync development process from tasks and files" onClick={() => void ctx.dev.sync()}>
        Sync
      </Button>
    </div>
  );
}

// ----------------------------------------------------------------------- contracts

export function ContractsCard(props: { ctx: ProcessContext }) {
  const { ctx } = props;
  const contracts = ctx.snap.contracts;
  const generate = generateLabel(contracts);
  return (
    <>
      <div className="dev-row">
        <h3>Agent contracts</h3>
        <span className="spacer" />
        {ctx.snap.generating ? <span className="dev-caption dev-row"><Spinner /> Drafting…</span> : (
          <Button variant="ghost" size="sm" disabled={contracts === null || busy(ctx)} title={generate.help} aria-label={`${generate.label} agent contracts`}
            onClick={() => void ctx.dev.generateContracts()}>{generate.label}</Button>
        )}
      </div>
      <div className="dev-chip-stack dev-chip-grid">
        {contracts === null ? <span className="dev-caption">Contract status needs the updated Kairos service.</span> : contracts.contracts.map((status) => <ContractChipView key={status.role} ctx={ctx} status={status} />)}
        {contracts?.review_file !== undefined ? (
          <Button variant="link" title="Lint results and the generator's notes from the last generation" onClick={() => openProjectDoc(ctx, contracts.review_file!)}>Review notes</Button>
        ) : null}
      </div>
      <div className="dev-caption">{CONTRACTS_FOOTNOTE}</div>
    </>
  );
}

/** Discard draft and Revoke sign-off: in the chip's right-click menu and in its ⋯ menu. */
export function contractActions(ctx: ProcessContext, status: ContractStatus): MenuItem[] {
  return [
    ...(status.has_draft ? [{ label: "Discard draft", onSelect: () => void ctx.dev.discardDraft(status.role) }] : []),
    ...(status.signoff !== undefined ? [{ label: "Revoke sign-off", danger: true, onSelect: () => void ctx.dev.revokeContract(status.role) }] : []),
  ];
}

function ContractChipView(props: { ctx: ProcessContext; status: ContractStatus }) {
  const { ctx, status } = props;
  const chip = contractChip(status, ctx.now);
  const path = contractOpenPath(status);
  const items = (): MenuItem[] => [
    ...(chip.openable ? [{ label: "Open", onSelect: () => openProjectDoc(ctx, path) }] : []),
    ...contractActions(ctx, status),
  ];
  const details = joinDisplayParts([chip.label, ...(status.has_draft && status.state !== "missing" ? ["draft"] : []), ...(status.lint.length > 0 ? [`${status.lint.length} lint`] : [])]);
  return (
    <span className="dev-chip-pair">
      <MenuButton variant="ghost" size="sm" ariaLabel={`${status.role === "engineering" ? "Engineering" : "Orchestrator"} contract, ${chip.label}${status.has_draft ? ", draft waiting" : ""}`}
        title={chip.help} disabled={!chip.openable && status.signoff === undefined}
        // With nothing to open, a click opens the menu (its sign-off actions) instead of doing nothing.
        {...(chip.openable ? { onPrimary: () => openProjectDoc(ctx, path) } : {})}
        items={items}
        label={<><StatusDot tone={CONTRACT_CHIP_TONES[chip.tone]} /><span className="dev-mono">{status.file.split("/").pop()}</span><span className="dev-muted">{details}</span></>} />
      <DocumentInfoMenu ctx={ctx} description={CONTRACT_DESCRIPTIONS[status.role]} taskKeys={linkedTaskIDs(ctx.process, { step: "contract" })} guidelines={[]}
        open={chip.openable ? () => openProjectDoc(ctx, path) : null} name={status.file} actions={contractActions(ctx, status)} />
    </span>
  );
}

// ----------------------------------------------------------------------- modules

export function moduleStatusOf(ctx: ProcessContext, module: DevelopmentModule): DevelopmentModuleStatus {
  const linked = linkedTaskIDs(ctx.process, { module: module.id });
  return moduleStatus(module, linked.some((key) => ctx.data.tickets.find((t) => t.id === key)?.isOpen === true));
}

/** A module's state as a dot tone: gray until work starts, then info, review once QA verified, success once accepted. */
export const MODULE_TONES: Record<DevelopmentModuleStatus, Tone> = { planned: "neutral", inProgress: "info", implemented: "info", qaVerified: "review", criteriaAccepted: "success" };

export function ModuleStatusMenu(props: { ctx: ProcessContext; module: DevelopmentModule }) {
  const { ctx, module } = props;
  const status = moduleStatusOf(ctx, module);
  const blockedBy = moduleBlockedBy(ctx.process, module.id);
  const items = (): MenuItem[] => [
    { kind: "section", label: "Module status" },
    ...MODULE_STATUSES.map((option) => ({
      label: MODULE_STATUS_TITLES[option], checked: option === status, disabled: option === "criteriaAccepted" && blockedBy !== null,
      onSelect: () => void ctx.dev.mutate({ kind: "set_module_status", module_id: module.id, status: option }),
    })),
    { kind: "separator" },
    { kind: "note", label: blockedBy !== null ? `Accept ${blockedBy.name}'s criteria first; reviews are sequential.` : MODULE_STATUS_HINT },
  ];
  return (
    <MenuButton variant="ghost" size="sm" ariaLabel={`Status of ${module.name}: ${MODULE_STATUS_TITLES[status]}`} align="end"
      title="Module status. Click to choose a state; an earlier state undoes completion." disabled={busy(ctx)} items={items}
      label={<><StatusDot tone={MODULE_TONES[status]} />{MODULE_STATUS_TITLES[status]}<ChevronDownIcon size={12} /></>} />
  );
}

/** A module's design file: opens it when written, else names it as not written; the info menu explains it. */
export function ModuleFileRow(props: { ctx: ProcessContext; module: DevelopmentModule }) {
  const { ctx, module } = props;
  const fileName = module.file?.split("/").pop();
  const file = fileName === undefined ? undefined : ctx.data.module_files.find((f) => f.file === fileName || f.tracked_as === module.id);
  if (module.file === undefined || module.file === "") return null;
  return (
    <div className="dev-row dev-doc-row">
      <Button variant="link" disabled={file === undefined}
        title={file !== undefined ? `Open ${file.path}` : `Not written yet: ${module.file}`} aria-label={file === undefined ? `${module.file}, not written yet` : `Open ${module.file}`}
        onClick={() => { if (file !== undefined) openModuleFile(ctx, file); }}>
        <span className="dev-mono">{file !== undefined ? `${file.location === "repository" ? "docs/modules" : "modules"}/${file.file}` : module.file}</span>
      </Button>
      <DocumentInfoMenu ctx={ctx} description={MODULE_FILE_DESCRIPTION} taskKeys={linkedTaskIDs(ctx.process, { module: module.id })} guidelines={[MODULE_GUIDELINE]}
        open={file !== undefined ? () => openModuleFile(ctx, file) : null} name={module.file} />
    </div>
  );
}

// ----------------------------------------------------------------------- next for you

export function NextCallout(props: { ctx: ProcessContext; next: NextAction | null; onAction: (next: NextAction) => void }) {
  const { next } = props;
  if (next === null) return null;
  const action = next.kind === "review" ? "Open" : next.kind === "accept" ? "Accept" : next.kind === "sign" ? "Open" : next.kind === "advance" ? "Advance" : null;
  return (
    <section className="dev-next" aria-label="Next for you">
      <div className="dev-next-body">
        <div className="dev-caption">Next for you</div>
        <div className="dev-next-title">{next.title}</div>
        <div className="dev-caption">{next.detail}</div>
      </div>
      {action !== null ? <Button variant="primary" size="sm" disabled={busy(props.ctx)} onClick={() => props.onAction(next)}>{action}</Button> : null}
    </section>
  );
}

/** Runs a Next for you action: Open the document, Accept the step, Advance (the caller confirms). */
export function runNext(ctx: ProcessContext, next: NextAction, confirmMove: (phase: DevelopmentPhase) => void): void {
  switch (next.kind) {
    case "review": openProjectDoc(ctx, next.artifact.file); return;
    case "accept": void ctx.dev.mutate({ kind: "set_step_status", step: next.step.id, status: "accepted" }); return;
    case "sign": openProjectDoc(ctx, contractOpenPath(next.contract)); return;
    case "advance": confirmMove(next.phase); return;
    case "current": return;
  }
}

export function PhaseBrief(props: { phase: DevelopmentPhase }) {
  return <div className="dev-caption">{PHASE_BRIEFS[props.phase]}</div>;
}

export function ErrorLine(props: { ctx: ProcessContext }) {
  const { ctx } = props;
  if (ctx.snap.message === null) return null;
  return (
    <div className="dev-error" role="status">
      <span>{ctx.snap.message}</span>
      <Button variant="link" onClick={() => ctx.dev.dismissMessage()}>Dismiss</Button>
    </div>
  );
}

// ----------------------------------------------------------------------- task chips

export const TASK_DRAG_TYPE = "application/x-kairos-dev-task";

/**
 * A live task chip: status dot, key, title, agent count; a click shows the task in the queue.
 * A raw button because it is also the drag source that links the task to a step.
 */
export function TaskChip(props: { ctx: ProcessContext; taskKey: string; draggable?: boolean; tag?: string | null }) {
  const { ctx, taskKey } = props;
  const ticket = ctx.data.tickets.find((t) => t.id === taskKey);
  const live = ctx.tasksByKey.get(taskKey);
  const status = live?.status ?? ticket?.status ?? "backlog";
  const agents = live?.agents?.length ?? 0;
  const title = live?.title ?? ticket?.title ?? taskKey;
  const open = ticket?.isOpen ?? (status === "backlog" || status === "in-progress" || status === "qa");
  const drag = props.draggable === true ? {
    draggable: true,
    onDragStart: (e: DragEvent<HTMLButtonElement>) => { e.dataTransfer.setData(TASK_DRAG_TYPE, taskKey); e.dataTransfer.effectAllowed = "link"; },
  } : {};
  return (
    <button type="button" className="dev-task-chip" data-closed={open ? undefined : ""} data-task-key={taskKey} title={joinDisplayParts([`${taskKey}: ${title}`, statusLabel(status), ...(agents > 0 ? [plural(agents, "agent")] : [])])}
      onClick={() => ctx.focusTask(taskKey)} {...drag}>
      <StatusDot tone={taskStatusTone(status)} />
      <span className="dev-mono dev-muted">{taskKey}</span>
      <span className="dev-task-title">{title}</span>
      {props.tag != null ? <Badge>{props.tag}</Badge> : null}
      {agents > 0 ? <span className="dev-caption">{agents} {agents === 1 ? "agent" : "agents"}</span> : null}
    </button>
  );
}
