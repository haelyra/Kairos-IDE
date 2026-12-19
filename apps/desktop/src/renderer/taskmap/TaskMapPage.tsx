// KAI-130: the task map, a page over the workbench (the larger pane) like
// Settings (KAI-127). The queue rail's Tree · Board · Grid row opens it (Devices, KAI-307, is beside them on the page);
// Escape, the back button, the same tab again, or any workbench action
// (a mode, an agent) returns to the workbench. It is not a Dockview panel:
// Supervise holds agents only (KAI-123), so a panel would switch the mode.
//
// It reads the same loaded list as the rail (subscribe, then snapshot; no
// polling) and the development process's dependencies (the data behind
// Phase order and a card's Dependencies…). Selecting a task selects it in
// the rail; double-click opens its lead agent.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { joinDisplayParts } from "@kairos/domain/format-status";
import type { KairosBridge } from "../bridge.js";
import type { QueueAgent, QueueTask } from "../api/tasks.js";
import { useThisDeviceLabel } from "../device-origin.js";
import { useListState, useNow } from "../hooks.js";
import type { ListModel } from "../load.js";
import { requestReveal, tasksByKey } from "../development/context.js";
import { developmentFor, processProjectOf, useDevelopment } from "../development/model.js";
import { useLaunchDevices } from "../queue/LaunchDevices.js";

import { taskHandle } from "../queue/queue-view.js";
import { useQueueSelection } from "../queue/selection.js";
import { leadAgent } from "../supervise/model.js";
import { Banner, Button, PageHeader, SegmentedControl, TextInput, useFocusReturn, usePageEscape } from "../ui/index.js";
import type { WorkbenchIntents } from "../workbench/intents.js";
import { Board } from "./Board.js";
import { DependencyTree } from "./DependencyTree.js";
import { DeviceBoard } from "./DeviceBoard.js";
import { GridList } from "./GridList.js";
import { boardColumns, deviceColumns, gridGroups, mapTasks, openPrerequisites, readPrefs, savePrefs, TASK_MAP_HINTS, TASK_MAP_LABELS, TASK_MAP_VIEWS, treeGraph, type MapScope, type TaskMapPrefs, type TaskMapView } from "./model.js";

import type { Orientation } from "./tree-layout.js";
import { plural } from "../format.js";

export function TaskMapPage(props: { bridge: KairosBridge; model: ListModel; intents: WorkbenchIntents; view: TaskMapView; onView: (view: TaskMapView) => void; onClose: () => void }) {
  const { bridge, model, intents, view, onClose } = props;
  useFocusReturn();
  const state = useListState(model);
  const dev = useMemo(() => developmentFor(bridge, model), [bridge, model]);
  const devState = useDevelopment(dev);
  const now = useNow(60_000);
  const [prefs, setPrefsState] = useState<TaskMapPrefs>(readPrefs);
  const setPrefs = (patch: Partial<TaskMapPrefs>) => setPrefsState((p) => { const next = { ...p, ...patch }; savePrefs(next); return next; });
  const [query, setQuery] = useState("");
  const [message, setMessage] = useState<string | null>(null);
  const project = state.projects.find((p) => p.project_id === state.selectedProjectId) ?? null;
  // All (the app project) spans every project; dependencies are per project, so it loads none.
  const allScope = processProjectOf(state.selectedProjectId) === null;

  // The enabled process of the shown project, as Phase order uses it.
  const processOn = devState.data?.process?.enabled === true && devState.projectId === state.selectedProjectId;
  const dependencies = processOn ? devState.data!.process!.dependencies : null;

  // Completed tasks load on demand (as the rail's Completed tab does); the board and "All" need them.
  const needClosed = view === "board" || prefs.scope === "all";
  useEffect(() => {
    if (needClosed && state.phase === "ready" && state.closedTasks === null && state.closedError === null) void model.expandClosed();
  }, [needClosed, state.phase, state.closedTasks, state.closedError, model]);
  const closedState: "loading" | "ready" | { error: string } = state.closedTasks !== null ? "ready" : state.closedError !== null ? { error: state.closedError } : "loading";

  const byKey = useMemo(() => tasksByKey(state.tasks, state.closedTasks), [state.tasks, state.closedTasks]);
  const blocked = useMemo(() => openPrerequisites([...state.tasks, ...(state.closedTasks ?? [])], dependencies), [state.tasks, state.closedTasks, dependencies]);
  const graph = useMemo(() => treeGraph(state.tasks, state.closedTasks, dependencies, prefs.scope), [state.tasks, state.closedTasks, dependencies, prefs.scope]);
  const columns = useMemo(() => boardColumns(state.tasks, state.closedTasks, query), [state.tasks, state.closedTasks, query]);
  const groups = useMemo(() => gridGroups(state.tasks, state.closedTasks, prefs.scope, query), [state.tasks, state.closedTasks, prefs.scope, query]);
  // KAI-307: launch.devices is read once, when the view opens; agents carry their own device.
  const thisMac = useThisDeviceLabel();
  const { state: known } = useLaunchDevices(bridge, view === "devices");
  const devices = useMemo(() => view !== "devices" ? [] : deviceColumns(mapTasks(state.tasks, state.closedTasks, prefs.scope), known.devices, thisMac, query, now),
    [view, state.tasks, state.closedTasks, prefs.scope, known.devices, thisMac, query, now]);

  // Selection: the rail's selected task, or the one picked here until the rail's changes again.
  const rail = useQueueSelection();
  const railTaskId = rail.model === model ? rail.taskId : null;
  const [picked, setPicked] = useState<{ id: string | null; rail: string | null } | null>(null);
  const selectedId = picked !== null && picked.rail === railTaskId ? picked.id : railTaskId;
  const select = useCallback((task: QueueTask | null) => {
    setPicked({ id: task?.task_id ?? null, rail: railTaskId });
    // The rail shows the task too (its tab, selected, scrolled to), where its actions are.
    if (task !== null && typeof task.key === "string" && task.key !== "") requestReveal(task.key);
  }, [railTaskId]);
  const open = useCallback((task: QueueTask, agents: readonly QueueAgent[] = task.agents ?? []) => {
    const lead = leadAgent(agents);
    if (lead !== null) intents.openAgent(lead.agent_id);
    else intents.openDocument({ kind: "task", task_id: task.task_id }, "plan.md", `${taskHandle(task)} plan`);
  }, [intents]);

  // Opening the page is the user's act, so it takes focus; Escape returns to the workbench
  // unless a menu, a sheet, or the palette claimed it first (as Settings does).
  const pageRef = useRef<HTMLDivElement>(null);
  useEffect(() => { pageRef.current?.focus({ preventScroll: true }); }, []);
  usePageEscape(() => pageRef.current, onClose);

  const counts = view === "tree"
    // The dependency count only when there are some: none (or none loaded) is the note below, said once.
    // The tree shows open tasks unless "All" adds linked completed ones: the count says which.
    ? joinDisplayParts([plural(graph.tasks.length, graph.tasks.every((t) => t.status !== "resolved" && t.status !== "cancelled") ? "open task" : "task"), ...(graph.edges.length > 0 ? [`${graph.edges.length} dependenc${graph.edges.length === 1 ? "y" : "ies"}`] : [])])
    : view === "devices" ? joinDisplayParts([plural(devices.filter((d) => d.kind !== "none").length, "device"), plural(groups.reduce((n, g) => n + g.tasks.length, 0), "task")])
    : plural(view === "board" ? columns.reduce((n, c) => n + c.tasks.length, 0) : groups.reduce((n, g) => n + g.tasks.length, 0), "task");

  const scopeChoices: { value: MapScope; label: string; title: string }[] = [
    { value: "open", label: "Open", title: "Only open tasks: Backlog, In progress, QA" },
    { value: "all", label: "All", title: view === "tree" ? "Open tasks, and completed tasks that have dependencies (dimmed)" : "Open and completed tasks" },
  ];
  const directions: { value: Orientation; label: string; title: string }[] = [
    { value: "lr", label: "Horizontal", title: "Prerequisites left, dependents right" },
    { value: "tb", label: "Vertical", title: "Prerequisites above, dependents below; fits the width and scrolls down" },
  ];
  const dependencyNote = view !== "tree" || project === null ? null
    : allScope ? "Dependencies are set per project. Pick a project from the All menu to see them."
    : devState.phase === "unavailable" ? "Dependencies need the updated Kairos service."
    : devState.phase === "failed" ? "Kairos could not load this project's dependencies."
    : devState.phase !== "ready" ? null
    : !processOn ? "Dependencies come from the development process, which is off for this project. Turn it on in the Process view, then set them from a task's ⋯ menu › Dependencies…"
    : graph.edges.length === 0 ? "No dependencies between these tasks yet. Set them from a task's ⋯ menu › Dependencies… in the queue."
    : null;

  return (
    <div className="taskmap-page" ref={pageRef} tabIndex={-1} aria-label="Task map">
      <PageHeader className="taskmap-header" title={project === null ? "No project" : project.name} subtitle={counts} onBack={onClose}
        actions={
          <TextInput type="search" className="tm-search" value={query} placeholder="Search tasks…" aria-label="Search tasks by title, key, or summary"
            spellCheck={false} autoComplete="off"
            onChange={(e) => setQuery(e.target.value)} onKeyDown={(e) => { if (e.key === "Escape" && query !== "") { e.preventDefault(); setQuery(""); } }} />
        }>
        <SegmentedControl ariaLabel="Task map views" value={view} onValueChange={props.onView}
          options={TASK_MAP_VIEWS.map((v) => ({ value: v, label: TASK_MAP_LABELS[v], title: TASK_MAP_HINTS[v] }))} />
        {/* The tree shows a completed task only when it links to another, so without dependencies "All" would change nothing. */}
        {view === "grid" || view === "devices" || (view === "tree" && dependencies !== null) ? (
          <SegmentedControl ariaLabel="Tasks shown" value={prefs.scope} onValueChange={(scope) => setPrefs({ scope })} options={scopeChoices} />
        ) : null}
        {view === "tree" && graph.edges.length > 0 ? (
          <SegmentedControl className="tm-orient" ariaLabel="Layout direction" value={prefs.orientation} onValueChange={(orientation) => setPrefs({ orientation })} options={directions} />
        ) : null}
        {/* Search stays at the right edge in every view (actions); the view's own controls sit beside the view switcher. */}
      </PageHeader>
      {state.stale ? <Banner className="tm-banner" role="status" tone="warning">Live updates paused. The map may be out of date.</Banner> : null}
      {message !== null ? <Banner className="tm-banner" role="status" actions={<Button variant="link" onClick={() => setMessage(null)}>Dismiss</Button>}>{message}</Banner> : null}
      {dependencyNote !== null ? (
        // Open Process view only where the Process view can turn the process on; an older coordinator has none to open.
        <Banner className="tm-banner" role="note" actions={devState.phase === "failed" ? <Button variant="link" onClick={() => void dev.refresh()}>Retry</Button>
          : !processOn && devState.phase === "ready" && intents.openDevelopment !== undefined
          ? <Button variant="link" onClick={() => intents.openDevelopment?.()}>Open Process view</Button> : null}>{dependencyNote}</Banner>
      ) : null}
      {view === "devices" && known.phase === "failed" ? <Banner className="tm-banner" role="note">{known.note}, so only devices with tasks are shown.</Banner> : null}
      <div className="taskmap-body">
        {project === null ? <div className="pane-empty">Choose a project in the queue.</div>
          : state.phase === "loading" && state.tasks.length === 0 ? <div className="pane-empty">Loading…</div>
          : view === "tree" ? (
            graph.tasks.length === 0 ? <div className="pane-empty">{prefs.scope === "open" ? "No open tasks." : closedState === "loading" ? "Loading…" : "No tasks yet."}</div>
              : <DependencyTree graph={graph} byKey={byKey} dependencies={dependencies} blocked={blocked} orientation={prefs.orientation} loading={!allScope && (devState.phase === "idle" || devState.phase === "loading")}
                selectedId={selectedId} query={query} onSelect={select} onOpen={open} />
          ) : view === "board" ? (
            <Board bridge={bridge} model={model} columns={columns} closedState={closedState} blocked={blocked} selectedId={selectedId} now={now} stale={state.stale} searching={query.trim() !== ""}
              onSelect={select} onOpen={open} onRetryClosed={() => void model.expandClosed()} onMessage={setMessage} />
          ) : view === "devices" ? (
            <DeviceBoard columns={devices} blocked={blocked} selectedId={selectedId} now={now} filtered={query.trim() !== ""} onSelect={select} onOpen={open}
              closedNote={prefs.scope !== "all" ? null : closedState === "loading" ? "Loading completed tasks…" : typeof closedState === "object" ? closedState.error : null} />
          ) : (
            groups.length === 0 ? <div className="pane-empty">{query.trim() !== "" ? `No tasks match “${query.trim()}”.` : prefs.scope === "open" ? "No open tasks." : "No tasks yet."}</div>
              : <GridList groups={groups} blocked={blocked} selectedId={selectedId} now={now} onSelect={select} onOpen={open}
                closedNote={prefs.scope === "all" && closedState === "loading" ? "Loading completed tasks…" : typeof closedState === "object" && prefs.scope === "all" ? closedState.error : null} />
          )}
      </div>
    </div>
  );
}
