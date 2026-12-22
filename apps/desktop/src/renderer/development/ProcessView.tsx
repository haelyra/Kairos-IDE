// KAI-110 lane 4: the full-screen Process view, workbench panel kind
// Mobile counterpart: none. The phone's Process tab was removed (KAI-186, the maintainer 2026-12-10).
// "development". It opens maximized over the grid and follows the selected
// project. Top: a phase timeline (progress, current phase, tasks running
// ahead, moves with a confirm). Center: step lanes of the viewed phase with
// live linked-task chips; dragging a task onto a step links it, onto
// "Outside the process" links it with no step, back onto the tray unlinks
// it. Status edits apply only to the current phase, as in Focus Queue. The
// Modules phase shows one card per module instead (canvas fb-3), shaped like a
// Focus task card with the module's tasks as its rows; its status menu keeps
// the sequential gate. Right: Steward, Agent contracts, the current phase's
// tasks in dependency order, and the project map.
import { ChevronDownIcon, ChevronRightIcon, Maximize2Icon, WaypointsIcon } from "lucide-react";
import { useState, type DragEvent } from "react";
import { joinDisplayParts } from "@kairos/domain/format-status";
import {
  DEVELOPMENT_PHASES, MODULE_STATUSES, MODULE_STATUS_TITLES, PHASE_TITLES, STEP_STATUS_LABELS,
  effectiveModuleReviewOrder, moduleBlockedBy, stepStatus, stepsIn, tasksAhead,
  type DevelopmentModule, type DevelopmentPhase,
} from "@kairos/domain/development";
import { useBridge, type KairosBridge } from "../bridge.js";
import type { ListModel } from "../load.js";
import { Button, IconButton } from "../ui/index.js";
import type { HostPanelProps } from "../workbench/panel-props.js";
import { useWorkbenchIntents, type WorkbenchIntents } from "../workbench/intents.js";
import { useWorkbenchServices } from "../workbench/services.js";
import { useProcess } from "./context.js";
import type { DevelopmentModel } from "./model.js";
import {
  ContractsCard, ErrorLine, ExperimentalBadge, MODULE_TONES, NextCallout, PhaseBrief, StepDocuments, StepMarker, StepMenu, StepNote, StewardLine, TASK_DRAG_TYPE, TaskChip,
  ModuleFileRow, ModuleStatusMenu, moduleStatusOf, runNext, type ProcessContext,
} from "./parts.js";
import { MoveConfirm, ProcessHeading, ProcessOff } from "./ProcessTab.js";
import {
  NO_MODULES_TEXT, OVERDUE_TEXT, aheadText, dependencyList, linkOp, looseModuleTaskKeys, moduleLinkOp, moduleTaskKeys, moduleTaskTag, moduleTitle, nextForYou, phaseProgress, stepTaskKeys, unlinkedTickets,
} from "./view.js";
import { readStored, writeStored } from "../storage.js";

/** Drag-to-link: a human link to a step, or step null for "Outside the process". */
export function linkTask(dev: DevelopmentModel, taskKey: string, step: string | null): Promise<boolean> {
  return dev.mutate(linkOp(taskKey, step), "Linking…");
}

/** Dropping a linked task back on the tray removes its link. */
export function unlinkTask(dev: DevelopmentModel, taskKey: string): Promise<boolean> {
  return dev.mutate({ kind: "unlink", task_key: taskKey.toUpperCase() }, "Unlinking…");
}

function useDrop(types: string, onDrop: (value: string) => void) {
  const [over, setOver] = useState(false);
  return {
    over,
    props: {
      onDragOver: (e: DragEvent) => { if (!e.dataTransfer.types.includes(types)) return; e.preventDefault(); e.dataTransfer.dropEffect = "link"; if (!over) setOver(true); },
      onDragLeave: () => setOver(false),
      onDrop: (e: DragEvent) => { if (!e.dataTransfer.types.includes(types)) return; e.preventDefault(); setOver(false); const value = e.dataTransfer.getData(types); if (value !== "") onDrop(value); },
    },
  };
}

function Timeline(props: { ctx: ProcessContext; viewed: DevelopmentPhase; onView: (p: DevelopmentPhase) => void; onMove: (p: DevelopmentPhase) => void }) {
  const { ctx } = props;
  const current = DEVELOPMENT_PHASES.indexOf(ctx.process.currentPhase);
  const ahead = tasksAhead(ctx.process, ctx.data.tickets);
  return (
    <ol className="dev-timeline" aria-label="Phase timeline">
      {DEVELOPMENT_PHASES.map((phase, index) => {
        const progress = phaseProgress(ctx.process, phase);
        const open = Object.entries(ctx.process.links).filter(([key, l]) => l.phase === phase && l.step !== null && ctx.data.tickets.find((t) => t.id === key)?.isOpen === true).length;
        // A phase is done only when its steps are all accepted; an earlier phase left open is overdue and says so.
        const complete = progress.total > 0 && progress.accepted === progress.total;
        const state = index === current ? "current" : complete ? "done" : index < current ? "overdue" : "future";
        return (
          <li key={phase} className={`dev-tl ${state}${phase === props.viewed ? " viewed" : ""}`}>
            <button type="button" className="dev-tl-main" aria-pressed={phase === props.viewed} onClick={() => props.onView(phase)}>
              <span className="dev-tl-dot" aria-hidden="true" />
              <span className="dev-tl-bar" aria-hidden="true"><i style={{ width: `${progress.total === 0 ? 0 : Math.round((progress.accepted / progress.total) * 100)}%` }} /></span>
              <span className="dev-tl-name">{PHASE_TITLES[phase]}</span>
              <span className="dev-caption">{joinDisplayParts([...(state === "overdue" ? [OVERDUE_TEXT] : []), `${progress.accepted}/${progress.total} steps accepted`, `${open} open ${open === 1 ? "task" : "tasks"}`])}</span>
            </button>
            {ahead !== null && ahead.phase === phase ? <span className="dev-caption" title={ahead.taskIDs.join(", ")}>{aheadText(ahead)}</span> : null}
            {state === "current" ? <span className="dev-tl-current">Current phase</span>
              : <Button variant="link" disabled={ctx.snap.busy !== null} onClick={() => props.onMove(phase)}>Move here…</Button>}
          </li>
        );
      })}
    </ol>
  );
}

function StepLane(props: { ctx: ProcessContext; phase: DevelopmentPhase; stepId: string }) {
  const { ctx, phase } = props;
  const step = stepsIn(phase).find((s) => s.id === props.stepId)!;
  const editable = phase === ctx.process.currentPhase;
  const status = stepStatus(ctx.process, step);
  const keys = stepTaskKeys(ctx.process, phase, step.id);
  const drop = useDrop(TASK_DRAG_TYPE, (key) => void linkTask(ctx.dev, key, step.id));
  const note = ctx.process.steps[step.id]?.note;
  return (
    <section className={`dev-lane${drop.over ? " drop" : ""}`} aria-label={`${step.title}, ${STEP_STATUS_LABELS[status]}`} data-step-id={step.id} {...drop.props}>
      <header className="dev-lane-head">
        <StepMarker ctx={ctx} step={step} disabled={!editable} />
        <div className="dev-lane-name">
          <div className="dev-step-title">{step.title}{step.isExperimental ? <ExperimentalBadge /> : null}</div>
          <div className="dev-caption">{STEP_STATUS_LABELS[status]}</div>
        </div>
        <StepMenu ctx={ctx} step={step} disabled={!editable} />
      </header>
      <div className="dev-caption">{step.summary}</div>
      {editable ? <StepDocuments ctx={ctx} step={step} /> : null}
      {note !== undefined && note !== "" ? <StepNote source={ctx.process.steps[step.id]?.source} note={note} /> : null}
      <div className="dev-lane-tasks">
        {keys.length === 0 ? <div className="dev-caption">Drop a task here to link it.</div> : keys.map((key) => <TaskChip key={key} ctx={ctx} taskKey={key} draggable />)}
      </div>
    </section>
  );
}

function UnlinkedTray(props: { ctx: ProcessContext }) {
  const { ctx } = props;
  const unlinked = unlinkedTickets(ctx.data);
  const tray = useDrop(TASK_DRAG_TYPE, (key) => { if (ctx.process.links[key] !== undefined) void unlinkTask(ctx.dev, key); });
  const outside = useDrop(TASK_DRAG_TYPE, (key) => void linkTask(ctx.dev, key, null));
  const outsideKeys = Object.entries(ctx.process.links).filter(([key, l]) => l.step === null && ctx.data.tickets.find((t) => t.id === key)?.isOpen === true).map(([key]) => key).sort();
  return (
    <div className="dev-tray-row">
      <section className={`dev-tray${tray.over ? " drop" : ""}`} aria-label="Unlinked tasks" {...tray.props}>
        <div className="dev-row"><strong>Unlinked tasks</strong><span className="dev-caption">{unlinked.length} open · drag onto a step to link</span></div>
        <div className="dev-tray-chips">
          {unlinked.length === 0 ? <span className="dev-caption">Every open task is linked.</span> : unlinked.map((t) => <TaskChip key={t.id} ctx={ctx} taskKey={t.id} draggable />)}
        </div>
      </section>
      <section className={`dev-outside${outside.over ? " drop" : ""}`} aria-label="Outside the process" {...outside.props}>
        <div className="dev-row"><strong>Outside the process</strong><span className="dev-caption">{outsideKeys.length}</span></div>
        <div className="dev-tray-chips">
          {outsideKeys.length === 0 ? <span className="dev-caption">Drop a task here when it serves no step.</span> : outsideKeys.map((key) => <TaskChip key={key} ctx={ctx} taskKey={key} draggable />)}
        </div>
      </section>
    </div>
  );
}

/**
 * The Modules phase (the maintainer, canvas fb-3): one card per module, shaped like a
 * Focus task card, the module in a task's place and its tasks in the agents'
 * place. Cards follow the review order; a status menu sets the module's state
 * (Criteria accepted waits while sequential review blocks it), and a task
 * dropped on a card links to that module. Above them sit the phase's two steps.
 */
function ModulesPhase(props: { ctx: ProcessContext; editable: boolean }) {
  const { ctx } = props;
  const sequential = effectiveModuleReviewOrder(ctx.process) === "sequential";
  const loose = looseModuleTaskKeys(ctx.data);
  const looseDrop = useDrop(TASK_DRAG_TYPE, (key) => void ctx.dev.mutate(moduleLinkOp(ctx.process, key, null), "Linking…"));
  return (
    <section className="dev-modules-phase" aria-label="Modules">
      <div className="dev-module-steps">
        {stepsIn("implementation").map((step) => {
          const status = stepStatus(ctx.process, step);
          return (
            <div key={step.id} className="dev-module-step" data-step-id={step.id}>
              <StepMarker ctx={ctx} step={step} disabled={!props.editable} />
              <strong>{step.title}</strong>
              <span className="dev-caption">{STEP_STATUS_LABELS[status]}</span>
              <StepMenu ctx={ctx} step={step} disabled={!props.editable} />
            </div>
          );
        })}
        <span className="spacer" />
        <span className="dev-caption">{sequential ? "Sequential review: each module waits on the one before it" : "Parallel review"}</span>
      </div>
      {ctx.process.modules.length === 0 ? <div className="dev-caption">{NO_MODULES_TEXT}</div> : null}
      <div className="dev-module-cards">
        {ctx.process.modules.map((module, index) => <ModuleCard key={module.id} ctx={ctx} module={module} index={sequential ? index + 1 : null} />)}
        <section className={`fq-card dev-module-card loose${looseDrop.over ? " drop" : ""}`} aria-label="No module yet" {...looseDrop.props}>
          <div className="dev-row"><strong className="dev-module-card-title">No module yet</strong><span className="spacer" /><span className="dev-caption">{loose.length} open</span></div>
          <div className="dev-module-tasks">
            {loose.length === 0 ? <div className="dev-caption">Every module task names its module.</div>
              : loose.map((key) => <TaskChip key={key} ctx={ctx} taskKey={key} draggable tag={moduleTaskTag(ctx.process, key)} />)}
          </div>
        </section>
      </div>
    </section>
  );
}

function ModuleCard(props: { ctx: ProcessContext; module: DevelopmentModule; index: number | null }) {
  const { ctx, module } = props;
  const status = moduleStatusOf(ctx, module);
  const rank = MODULE_STATUSES.indexOf(status);
  const blockedBy = moduleBlockedBy(ctx.process, module.id);
  const keys = moduleTaskKeys(ctx.process, module.id);
  const done = keys.filter((key) => ctx.data.tickets.find((t) => t.id === key)?.isOpen === false).length;
  const [open, setOpen] = useState(true);
  const drop = useDrop(TASK_DRAG_TYPE, (key) => void ctx.dev.mutate(moduleLinkOp(ctx.process, key, module.id), "Linking…"));
  return (
    <section className={`fq-card dev-module-card tone-${MODULE_TONES[status]}${drop.over ? " drop" : ""}`} aria-label={moduleTitle(module)} data-module-id={module.id} {...drop.props}>
      <div className="dev-row">
        {props.index !== null ? <span className="dev-module-order" title="Review order">{props.index}</span> : null}
        <strong className="dev-module-card-title">{moduleTitle(module)}</strong>
        <span className="spacer" />
        <ModuleStatusMenu ctx={ctx} module={module} />
      </div>
      <div className="dev-module-track" role="img" aria-label={`${MODULE_STATUS_TITLES[status]}, step ${rank + 1} of ${MODULE_STATUSES.length}`}>
        {MODULE_STATUSES.map((s, i) => <span key={s} className={i <= rank ? "on" : undefined} title={MODULE_STATUS_TITLES[s]} />)}
      </div>
      {blockedBy !== null ? <div className="dev-caption">Waits on {moduleTitle(blockedBy)}: accept its criteria first (sequential review).</div> : null}
      <ModuleFileRow ctx={ctx} module={module} />
      <div className="dev-module-tasks">
        <div className="dev-row">
          <Button variant="ghost" size="sm" flush icon={open ? <ChevronDownIcon size={12} /> : <ChevronRightIcon size={12} />} aria-expanded={open} onClick={() => setOpen((v) => !v)}>Tasks ({keys.length})</Button>
          <span className="spacer" />
          {keys.length > 0 ? <span className="dev-caption">{done}/{keys.length} done</span> : null}
        </div>
        {open ? (keys.length === 0 ? <div className="dev-caption">No tasks yet. Drop one here to link it to this module.</div>
          : keys.map((key) => <TaskChip key={key} ctx={ctx} taskKey={key} draggable tag={moduleTaskTag(ctx.process, key)} />)) : null}
      </div>
    </section>
  );
}

function DependencyCard(props: { ctx: ProcessContext }) {
  const { ctx } = props;
  const list = dependencyList(ctx.data, ctx.process.currentPhase);
  const shown = list.slice(0, 14);
  return (
    <section className="fq-card dev-side-card" aria-label="Dependency order">
      <h3>Waits on · {PHASE_TITLES[ctx.process.currentPhase]}</h3>
      {list.length === 0 ? <div className="dev-caption">No open tasks in this phase.</div> : null}
      {shown.map((t) => {
        const waits = (ctx.process.dependencies[t.id] ?? []);
        return (
          <button key={t.id} type="button" className="dev-dep" onClick={() => ctx.focusTask(t.id)} title={t.title}>
            <span className="dev-mono dev-muted">{t.id}</span>
            <span className="dev-ellipsis">{t.title}</span>
            {waits.length > 0 ? <span className="dev-caption">waits on {waits.join(", ")}</span> : null}
          </button>
        );
      })}
      {list.length > shown.length ? <div className="dev-caption">+{list.length - shown.length} more</div> : null}
    </section>
  );
}

const GRID_KEY = "kairos.process.lanesGrid";
function rememberedGrid(): boolean {
  return readStored(GRID_KEY) === "1";
}

export function ProcessBoard(props: { ctx: ProcessContext; maximized: boolean | null; onToggleMaximize?: () => void; initialGrid?: boolean; embedded?: boolean }) {
  const { ctx } = props;
  // null follows the current phase, so a move (here, in the rail, or by the steward) shows the new phase's steps.
  const [viewed, setViewed] = useState<DevelopmentPhase | null>(null);
  // the maintainer (canvas fb-1): an expand button lists the step lanes in a grid instead of a side scroll.
  const [grid, setGridState] = useState<boolean>(() => props.initialGrid ?? rememberedGrid());
  const setGrid = (next: boolean) => { setGridState(next); writeStored(GRID_KEY, next ? "1" : "0"); };
  const [moving, setMoving] = useState<DevelopmentPhase | null>(null);
  const phase = viewed !== null && DEVELOPMENT_PHASES.includes(viewed) ? viewed : ctx.process.currentPhase;
  return (
    <div className="dev-full">
      {props.embedded === true ? null : (
        <header className="dev-full-head">
          <h2>Development process</h2>
          <span className="dev-caption">{ctx.projectName} · {PHASE_TITLES[ctx.process.currentPhase]}</span>
          <span className="spacer" />
          <Button variant="ghost" size="sm" icon={<WaypointsIcon />} onClick={() => ctx.intents.openProjectMap?.()} disabled={ctx.intents.openProjectMap === undefined}
            title="Open the task dependency map: every task with its status and agents, plus dotted ghost tasks for planned work no task covers yet">Project map</Button>
          {props.onToggleMaximize !== undefined ? (
            <IconButton size="sm" icon={<Maximize2Icon />} label={props.maximized === true ? "Exit full screen" : "Full screen"} tooltip={props.maximized === true ? "Show the other panels again" : "Fill the workbench with the Process view (⇧⌘D)"}
              onClick={props.onToggleMaximize} />
          ) : null}
        </header>
      )}
      <Timeline ctx={ctx} viewed={phase} onView={(p) => setViewed(p === ctx.process.currentPhase ? null : p)} onMove={setMoving} />
      <MoveConfirm ctx={ctx} phase={moving} onDone={() => setMoving(null)} />
      <div className="dev-full-grid">
        <div className="dev-full-main">
          <NextCallout ctx={ctx} next={nextForYou(ctx.data, ctx.snap.contracts)} onAction={(next) => runNext(ctx, next, setMoving)} />
          <div className="dev-lanes-head">
            {/* the maintainer (canvas fb-2): the timeline above picks the phase; no second row of tabs here. */}
            <span className="dev-section-title">{phase === "implementation" ? "Modules" : `${PHASE_TITLES[phase]} steps`}</span>
            <span className="dev-caption">{phase === ctx.process.currentPhase ? "" : "View only: status edits apply to the current phase"}</span>
            <span className="spacer" />
            {phase === "implementation" ? null : <Button variant="ghost" size="sm" aria-pressed={grid} title="Show every step in a grid instead of side by side" onClick={() => setGrid(!grid)}>Show all steps</Button>}
          </div>
          {phase === "implementation" ? <ModulesPhase ctx={ctx} editable={phase === ctx.process.currentPhase} />
            : <div className={`dev-lanes${grid ? " grid" : ""}`}>{stepsIn(phase).map((step) => <StepLane key={`${phase}:${step.id}`} ctx={ctx} phase={phase} stepId={step.id} />)}</div>}
          <UnlinkedTray ctx={ctx} />
        </div>
        <aside className="dev-full-side">
          <section className="fq-card dev-side-card" aria-label="Steward"><h3>Steward</h3><StewardLine ctx={ctx} /></section>
          <section className="fq-card dev-side-card" aria-label="Agent contracts"><ContractsCard ctx={ctx} /></section>
          <DependencyCard ctx={ctx} />
          <ErrorLine ctx={ctx} />
          <PhaseBrief phase={ctx.process.currentPhase} />
        </aside>
      </div>
    </div>
  );
}

/** The workbench panel: follows the selected project. */
export function DevelopmentPanel(props: HostPanelProps) {
  const bridge = useBridge();
  const intents = useWorkbenchIntents();
  const { model, controller } = useWorkbenchServices();
  const [, setTick] = useState(0);
  const toggle = () => { controller.toggleMaximized(props.panelId); setTick((n) => n + 1); };
  return <DevPlan bridge={bridge} model={model} intents={intents} maximized={controller.isMaximized(props.panelId)} onToggleMaximize={toggle} />;
}

/** The selected project's development plan, or why there is none to show. Embedded, the Process page (KAI-325) has the header. */
export function DevPlan(props: { bridge: KairosBridge; model: ListModel; intents: WorkbenchIntents; maximized?: boolean; onToggleMaximize?: () => void; embedded?: boolean }) {
  const { dev, snap, ctx, projectName } = useProcess(props.bridge, props.model, props.intents);
  if (ctx === null || !ctx.process.enabled) {
    return (
      <div className="dev-full">
        <section className="fq-card dev-card dev-off-card">
          <ProcessHeading detail={snap.phase === "ready" ? "off" : ""} />
          {snap.phase === "failed" ? <div className="dev-error"><span>{snap.error}</span><Button variant="link" onClick={() => void dev.refresh()}>Retry</Button></div>
            : snap.phase === "unavailable" ? <div className="dev-caption">The development process needs the updated Kairos service. <Button variant="link" onClick={() => void dev.refresh()}>Check again</Button></div>
            : snap.projectId === null ? <p className="dev-caption">Each project has its own development plan. Choose a project in the queue to see it.</p>
            : snap.data === null ? <p className="dev-caption">Loading…</p>
            : <ProcessOff dev={dev} snap={snap} projectName={projectName} />}
        </section>
      </div>
    );
  }
  return <ProcessBoard ctx={ctx} maximized={props.maximized ?? null} embedded={props.embedded === true} {...(props.onToggleMaximize !== undefined ? { onToggleMaximize: props.onToggleMaximize } : {})} />;
}
