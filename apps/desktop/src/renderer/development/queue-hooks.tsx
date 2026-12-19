// KAI-110 lane 4: the development process on task cards, ported from Focus
// Queue's QueueView: the phase chip (here "Phase 0 · Scaffolding & environment")
// whose menu links the task to a step or marks it outside the process, the
// "Waits on" line, and the card menu's "Link to step…" and "Dependencies…"
// sheets. Shown only while the selected project's process is enabled.
import { useState } from "react";
import {
  DEVELOPMENT_PHASES, OUTSIDE_PROCESS_TITLE, PHASE_TITLES, UNPHASED_TITLE, phaseGroup, stepById, stepsIn,
  type DevelopmentPhase, type DevelopmentProcess,
} from "@kairos/domain/development";
import type { QueueTask } from "../api/tasks.js";
import { Sheet } from "../queue/Sheet.js";
import { Button, Checkbox, Field, MenuButton, Select, StatusDot, type MenuItem } from "../ui/index.js";
import type { DevelopmentModel } from "./model.js";
import { dependencyMessage, linkOp, openPrerequisites, phaseTone, stepChipLabel } from "./view.js";

export type CardDevelopment = {
  process: DevelopmentProcess;
  dev: DevelopmentModel;
  /** The project's open tasks in the shown queue order (prerequisite candidates and the Waits on order). */
  openTasks: readonly QueueTask[];
};

const keyOf = (task: QueueTask): string | null => (typeof task.key === "string" && task.key !== "" ? task.key.toUpperCase() : null);

/** Focus Queue's phase menu: each phase's steps, then "Outside the process". */
export function linkMenuItems(process: DevelopmentProcess, taskKey: string, link: (step: string | null) => void): MenuItem[] {
  const current = process.links[taskKey.toUpperCase()];
  const items: MenuItem[] = [];
  for (const phase of DEVELOPMENT_PHASES) {
    items.push({ kind: "section", label: PHASE_TITLES[phase] });
    for (const step of stepsIn(phase)) items.push({ label: step.title, checked: current?.step === step.id, onSelect: () => link(step.id) });
  }
  items.push({ kind: "separator" }, { label: OUTSIDE_PROCESS_TITLE, checked: current !== undefined && current.step === null, onSelect: () => link(null) });
  return items;
}

/** The step chip on a card: the linked step, "No phase yet", or "Outside the process"; its menu links the task. */
export function StepChip(props: { task: QueueTask; development: CardDevelopment; disabled?: boolean }) {
  const { process, dev } = props.development;
  const key = keyOf(props.task);
  if (key === null) return null;
  const group = phaseGroup(key, process);
  const label = stepChipLabel(process, key) ?? UNPHASED_TITLE;
  const tone = phaseTone(process, group.kind === "phase" ? group.phase : null);
  const link = process.links[key];
  return (
    <MenuButton variant="ghost" size="sm" className="dev-step-chip" ariaLabel={`Development step: ${label}${tone === "overdue" ? " (earlier phase)" : ""}`} disabled={props.disabled === true}
      title={link?.step != null ? `Step: ${stepById(link.step, link.phase)?.title ?? link.step}${tone === "overdue" ? " (an earlier phase than the current one)" : ""}. Click to change the phase and step.` : "Click to set the development phase and step"}
      label={<>{tone === "current" ? <StatusDot tone="info" /> : tone === "overdue" ? <StatusDot tone="warning" /> : null}<span className="dev-ellipsis">{label}</span></>} items={() => linkMenuItems(process, key, (step) => void dev.mutate(linkOp(key, step), "Linking…"))} />
  );
}

/** "↳ Waits on KAI-3 → KAI-5": the open tasks this one waits on, in queue order. */
export function WaitsOnLine(props: { task: QueueTask; development: CardDevelopment }) {
  const prerequisites = openPrerequisites(props.development.process, keyOf(props.task), props.development.openTasks, keyOf);
  if (prerequisites.length === 0) return null;
  return (
    <div className="dev-waits" aria-label={`Waits on ${prerequisites.map(keyOf).join(", ")}`}>
      <span aria-hidden="true">↳</span> <strong>Waits on</strong>
      {prerequisites.map((t, i) => <span key={t.task_id}>{i > 0 ? <span aria-hidden="true"> → </span> : " "}<span className="dev-mono" title={t.title}>{keyOf(t)}</span></span>)}
    </div>
  );
}

type SheetProps = { task: QueueTask; development: CardDevelopment; onClose: () => void };

/** "Link to step…": pick the phase and step this task serves, or mark it outside the process. */
export function LinkStepSheet(props: SheetProps) {
  return <Sheet title={`Link ${keyOf(props.task)!} to a step`} onClose={props.onClose}><LinkStepForm {...props} /></Sheet>;
}

/** The Link to step sheet's contents, separate so tests can render them (the sheet is a portal). */
export function LinkStepForm(props: SheetProps) {
  const { process, dev } = props.development;
  const key = keyOf(props.task)!;
  const current = process.links[key];
  const [phase, setPhase] = useState<DevelopmentPhase>(current?.phase ?? process.currentPhase);
  const [message, setMessage] = useState<string | null>(null);
  const choose = async (step: string | null) => {
    const ok = await dev.mutate(linkOp(key, step), "Linking…");
    if (ok) props.onClose(); else setMessage(dev.current.message);
  };
  // The phase's steps, then Outside the process (a link with no step), as one list.
  const rows: { step: string | null; title: string; summary: string }[] = [
    ...stepsIn(phase).map((step) => ({ step: step.id, title: step.title, summary: step.summary })),
    { step: null, title: OUTSIDE_PROCESS_TITLE, summary: "For work that serves no step." },
  ];
  return (
    <>
      <p className="dev-caption">{props.task.title}</p>
      <Field label="Phase">
        {(id) => (
          <Select id={id} value={phase} onChange={(e) => setPhase(e.target.value as DevelopmentPhase)}>
            {DEVELOPMENT_PHASES.map((p) => <option key={p} value={p}>{p === process.currentPhase ? `${PHASE_TITLES[p]} (current)` : PHASE_TITLES[p]}</option>)}
          </Select>
        )}
      </Field>
      {/* Each row links the task when picked; the linked one is marked current. Raw buttons, since a row holds a title and a summary. */}
      <div className="dev-sheet-list" role="group" aria-label={`${PHASE_TITLES[phase]} steps`}>
        {rows.map((row) => (
          <button key={row.step ?? "outside"} type="button" aria-current={current !== undefined && current.step === row.step ? "true" : undefined} className="dev-sheet-option" onClick={() => void choose(row.step)}>
            <strong>{row.title}</strong><span className="dev-caption">{row.summary}</span>
          </button>
        ))}
      </div>
      {message !== null ? <div className="dev-error" role="alert">{message}</div> : null}
      <div className="dev-sheet-actions">
        {current !== undefined ? <Button onClick={() => void dev.mutate({ kind: "unlink", task_key: key }, "Unlinking…").then((ok) => { if (ok) props.onClose(); })}>Unlink</Button> : null}
        <span className="spacer" />
        <Button onClick={props.onClose}>Done</Button>
      </div>
    </>
  );
}

/** "Dependencies…": the other open tasks of the project, checked when this one waits on them. */
export function DependenciesSheet(props: SheetProps) {
  return <Sheet title={`${keyOf(props.task)!} depends on`} onClose={props.onClose}><DependenciesForm {...props} /></Sheet>;
}

/** The Dependencies sheet's contents, separate so tests can render them. */
export function DependenciesForm(props: SheetProps) {
  const { process, dev, openTasks } = props.development;
  const key = keyOf(props.task)!;
  const candidates = openTasks.filter((t) => t.task_id !== props.task.task_id && keyOf(t) !== null);
  const prerequisites = process.dependencies[key] ?? [];
  const [message, setMessage] = useState<string | null>(null);
  const toggle = async (other: string, enabled: boolean) => {
    const next = enabled ? [...prerequisites, other] : prerequisites.filter((p) => p !== other);
    const ok = await dev.mutate({ kind: "set_dependencies", task_key: key, prerequisites: next }, "Saving…");
    setMessage(ok ? dependencyMessage(key, other, enabled) : dev.current.message);
  };
  return (
    <>
      <p className="dev-caption">{props.task.title}</p>
      <div className="dev-sheet-list">
        {candidates.length === 0 ? <p className="dev-caption">No other open tasks</p> : candidates.map((t) => {
          const other = keyOf(t)!;
          return <Checkbox key={t.task_id} checked={prerequisites.includes(other)} onCheckedChange={(on) => void toggle(other, on)} label={<><span className="dev-mono">{other}</span> · {t.title}</>} />;
        })}
      </div>
      {message !== null ? <div className="dev-caption" role="status">{message}</div> : null}
      <div className="dev-sheet-actions"><span className="spacer" /><Button variant="primary" onClick={props.onClose}>Done</Button></div>
    </>
  );
}

/** The queue's phase heading between groups in Phase order (Focus Queue PhaseHeading). */
export function PhaseHeading(props: { title: string; count: number }) {
  return <div className="dev-phase-heading" role="heading" aria-level={3}><span>{props.title}</span><span className="dev-caption">{props.count}</span></div>;
}
