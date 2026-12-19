// KAI-295: Settings › Automation › Task cleaner. A button starts kairosd's cleaner over every
// project's open tasks; the report under it lists the tasks it wants an answer on (Archive, Complete or Keep)

// and the ones it archived (Undo). The report is kairosd's, so it survives leaving Settings. The
// page asks for it when it opens and every two seconds while a run is going, never otherwise.
// Complete closes the task as the queue's own Complete does (task.update, status resolved), so kairosd's report
// drops it; this page keeps it listed, with its Undo, until it closes or a new run starts.
import { useEffect, useState, type ReactNode } from "react";
import type { QueueTask } from "../api/tasks.js";
import { runTaskUpdate } from "../queue/task-commands.js";
import { cleanerStatus, decideCleaner, loadCleanerReport, runCleaner, type CleanerItem, type CleanerReport } from "../api/cleaner.js";
import { CLEANER_DEFAULTS, coreModelPatch } from "./harness-core-agents.js";
import { CoreModelRows, CoreProviderPicker } from "./harness-core-models.js";
import { Button, Disclosure } from "../ui/index.js";
import type { SettingsContext } from "./model.js";
import { SettingCaption, SettingRow, SettingsSection } from "./primitives.js";
import { remoteHost } from "@kairos/domain/host";

export const CLEANER_DETAIL = "Archives open tasks that are clearly finished, judging by their agents' logs and commits, and asks you about the doubtful ones. Pinned, scheduled and recently changed tasks are left alone; a task with a running agent is asked about first.";
const POLL_MS = 2_000;

export function TaskCleanerSection(props: { ctx: SettingsContext }) {
  const { bridge, model, intents, settings: s, disabled, change } = props.ctx;
  // KAI-161 shows this card on the phone too. The cleaner answers only the Mac, so the phone gets the pickers alone.
  const mobile = props.ctx.mobile === true || props.ctx.otherDevice !== undefined;
  const provider = s?.["cleaner.provider"] ?? "claude";
  const defaults = CLEANER_DEFAULTS[provider];
  const [report, setReport] = useState<CleanerReport | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const running = report?.running === true;

  // Once when the card opens, then every POLL_MS while a run is going.
  useEffect(() => {
    if (mobile) return;
    let live = true;
    const load = () => loadCleanerReport(bridge).then(
      (next) => { if (live) { setReport(next); setProblem(null); } },
      (error: unknown) => { if (live) setProblem((error as Error).message); },
    );
    void load();
    const timer = running ? setInterval(() => void load(), POLL_MS) : undefined;
    return () => { live = false; clearInterval(timer); };
  }, [bridge, mobile, running]);

  const [completed, setCompleted] = useState<CompletedItem[]>([]);

  const act = async (call: () => Promise<CleanerReport>) => {
    setBusy(true);
    try {
      setReport(await call());
      setProblem(null);
    } catch (error) {
      setProblem((error as Error).message);
    } finally {
      setBusy(false);
    }
  };

  /** Sets a task's status as its queue card would, then reads the report again: it drops closed tasks and takes reopened ones back. */
  const setStatus = async (taskId: string, status: string, label: string): Promise<QueueTask> => {
    const { task } = await bridge.ksp.call("task.get", { task_id: taskId }) as { task: QueueTask };
    const outcome = await runTaskUpdate(bridge, model, task, { status }, label);
    if (!outcome.ok) throw new Error(outcome.message);
    return task;
  };
  const complete = (item: CleanerItem) => void act(async () => {
    const before = await setStatus(item.task_id, "resolved", "Completing…");
    setCompleted((list) => [...list.filter((c) => c.item.task_id !== item.task_id), { item, status: before.status }]);
    return loadCleanerReport(bridge);
  });
  const reopen = ({ item, status }: CompletedItem) => void act(async () => {
    await setStatus(item.task_id, status, "Reopening…");
    setCompleted((list) => list.filter((c) => c.item.task_id !== item.task_id));
    return loadCleanerReport(bridge);
  });

  return (
    <SettingsSection title="Task cleaner" detail={CLEANER_DETAIL}>
      <CoreProviderPicker title="Run the cleaner on" value={provider} disabled={disabled}
        onChange={(p) => { if (p !== null) change({ "cleaner.provider": p, "cleaner.model": null, "cleaner.effort": null }); }} />
      <CoreModelRows provider={provider} model={s?.["cleaner.model"] ?? null} effort={s?.["cleaner.effort"] ?? null}
        fallbackModel={defaults.model} fallbackEffort={defaults.effort} disabled={disabled}
        onModel={(model) => change(coreModelPatch("cleaner", provider, model, s?.["cleaner.effort"] ?? defaults.effort, defaults.model))} onEffort={(effort) => change({ "cleaner.effort": effort })} />
      {mobile ? <SettingCaption>Start the cleaner and answer its questions in Kairos on {props.ctx.otherDevice ?? `your ${remoteHost()}`}, under Settings › Automation.</SettingCaption> : (
        <>
          <SettingRow label="Clean up every project's open tasks" detail={<span role="status">{cleanerStatus(report)}</span>}>
            <Button variant="secondary" disabled={running || busy} onClick={() => { setCompleted([]); void act(() => runCleaner(bridge)); }}>{running ? "Cleaning up…" : "Clean up tasks"}</Button>

          </SettingRow>
          {problem !== null ? <SettingCaption tone="warning">{problem}</SettingCaption> : null}
          {report !== null ? <CleanerReportView report={report} completed={completed} disabled={busy || running}
            onDecide={(ids, archive) => void act(() => decideCleaner(bridge, ids, archive))} onComplete={complete} onReopen={reopen} onOpen={(id) => intents.revealTask?.(id)} /> : null}
        </>
      )}
    </SettingsSection>
  );
}

/** A task completed from this page, and the status Undo gives back. */
export type CompletedItem = { item: CleanerItem; status: string };

/** The interactive report: the questions first, then what was completed and archived, folded away. A task's key and title show it in the sidebar. */
export function CleanerReportView(props: {
  report: CleanerReport; completed: readonly CompletedItem[]; disabled: boolean;
  onDecide(taskIds: string[], archive: boolean): void; onComplete(item: CleanerItem): void; onReopen(done: CompletedItem): void; onOpen(taskId: string): void;
}) {
  const { report, completed, disabled, onDecide, onComplete, onReopen, onOpen } = props;
  const asked = report.items.filter((i) => i.outcome === "ask");
  const archived = report.items.filter((i) => i.outcome === "archived");
  const row = (item: CleanerItem, actions: ReactNode) => (
    <li key={item.task_id} className="settings-cleaner-item">
      <div className="settings-cleaner-text">
        <Button variant="link" className="settings-cleaner-open" tooltip="Show in the sidebar" onClick={() => onOpen(item.task_id)}><strong>{item.key}</strong> {item.title}</Button>
        <small>{item.project_name} · {item.reason}</small>
      </div>
      <div className="settings-cleaner-actions">{actions}</div>
    </li>
  );
  const question = (item: CleanerItem) => row(item, (
    <>
      <Button variant="secondary" size="sm" aria-label={`Archive ${item.key}`} tooltip="Hide it from the queue; its status stays" disabled={disabled} onClick={() => onDecide([item.task_id], true)}>Archive</Button>
      <Button variant="secondary" size="sm" aria-label={`Complete ${item.key}`} tooltip="Mark it done" disabled={disabled} onClick={() => onComplete(item)}>Complete</Button>
      <Button variant="ghost" size="sm" aria-label={`Keep ${item.key}`} tooltip="Leave it in the queue" disabled={disabled} onClick={() => onDecide([item.task_id], false)}>Keep</Button>
    </>
  ));
  const undo = (item: CleanerItem, verb: string, onUndo: () => void) => row(item, <Button variant="ghost" size="sm" aria-label={`Undo ${verb} ${item.key}`} disabled={disabled} onClick={onUndo}>Undo</Button>);
  return (
    <>
      {report.error !== null ? <SettingCaption tone="warning">Part of the run failed: {report.error}</SettingCaption> : null}
      {asked.length > 0 ? (
        <div className="settings-cleaner-group">
          <div className="settings-cleaner-head">
            <span>Done with these? ({asked.length})</span>
            {asked.length > 1 ? <Button variant="secondary" size="sm" disabled={disabled} onClick={() => onDecide(asked.map((i) => i.task_id), true)}>Archive all</Button> : null}

          </div>
          <ul className="settings-cleaner-list" aria-label="Tasks to decide">{asked.map(question)}</ul>
        </div>
      ) : null}
      {report.held_back > 0 ? <SettingCaption>{report.held_back} more doubtful {report.held_back === 1 ? "task was" : "tasks were"} left out. Clean up again to see {report.held_back === 1 ? "it" : "them"}.</SettingCaption> : null}
      {completed.length > 0 ? (
        <Disclosure className="settings-cleaner-group" summary={`Completed (${completed.length})`}>
          <ul className="settings-cleaner-list" aria-label="Completed tasks">{completed.map((c) => undo(c.item, "completing", () => onReopen(c)))}</ul>
        </Disclosure>
      ) : null}
      {archived.length > 0 ? (
        <Disclosure className="settings-cleaner-group" summary={`Archived (${archived.length})`}>
          <ul className="settings-cleaner-list" aria-label="Archived tasks">{archived.map((i) => undo(i, "archiving", () => onDecide([i.task_id], false)))}</ul>
        </Disclosure>

      ) : null}
    </>
  );
}
