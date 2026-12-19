// The right-hand inspector (KAI-087 region, KAI-091 lane 3): the selected
// task's details, like Focus Queue's task details popover. The queue rail
// publishes the selected task (queue/selection.ts): the card the user last
// clicked, else the task of the open agent. Read-only apart from the context
// button (the plan heads that tree, KAI-112), which go through WorkbenchIntents. Children, when given,
// replace the details. KAI-130 QChat port: a Details · Chat switch shows the task's own
// orchestrator chat (Focus Queue's per-task chat) in place of the details.
import { FolderIcon } from "lucide-react";
import { useContext, useState, type ReactNode } from "react";
import { BridgeContext, type KairosBridge } from "../bridge.js";
import { QChatPanel } from "../qchat/QChatPanel.js";
import { formatStateAge, joinDisplayParts, statusTone } from "@kairos/domain/format-status";
import type { ListModel, ListState } from "../load.js";
import { useListState, useNow } from "../hooks.js";
import { useWorkbenchIntents } from "../workbench/intents.js";
import { useQueueSelection } from "../queue/selection.js";
import { useViewPrefs } from "./view-prefs.js";
import { agentsDone, formatTimestamp, statusLabel, taskHandle, taskPriority } from "../queue/queue-view.js";
import { agentTitle } from "../queue/AgentRow.js";
import { Button, SegmentedControl } from "../ui/index.js";

export function Inspector(props: {
  title?: string; children?: ReactNode;
  /** The open agent's task, else the task Review shows: used while the rail (which publishes the selection) has none, as after a restart with it closed. A closed rail keeps its last selection. */
  agentTask?: { model: ListModel; taskId: string | null };
  /** False while the user has hidden the rail: its selection is out of sight, so the open agent's task leads. A rail
   *  that steps aside on a narrow window to make room for this panel keeps the lead: the user just picked from it. */
  railShown?: boolean;
}) {
  const rail = useQueueSelection();
  const agentLeads = props.agentTask !== undefined && (rail.taskId === null || (props.railShown === false && props.agentTask.taskId !== null));
  const selection = agentLeads ? props.agentTask! : rail;
  const { experimental } = useViewPrefs();
  const bridge = useContext(BridgeContext);
  // The switch stays where the user left it as the selection moves between tasks.
  const [pane, setPane] = useState<"details" | "chat">("details");
  const task = props.children === undefined && selection.model !== null && selection.taskId !== null;
  // The Orchestrator chat is part of Queue chat, an experimental feature.
  const chat = task && bridge !== null && experimental && pane === "chat";
  return (
    <div className={`inspector${chat ? " chat" : ""}`}>
      {task && bridge !== null && experimental ? (
        <SegmentedControl className="inspector-tabs" size="sm" ariaLabel="Task details or chat" value={pane} onValueChange={setPane}
          options={[{ value: "details", label: "Details" }, { value: "chat", label: "Chat", title: "Chat with the Orchestrator about this task" }]} />
      ) : <h3>{props.title ?? "Task details"}</h3>}
      {props.children ?? (selection.model !== null && selection.taskId !== null
        ? (chat ? <TaskChat model={selection.model} taskId={selection.taskId} bridge={bridge!} /> : <TaskInspector model={selection.model} taskId={selection.taskId} />)
        : <p className="muted">Select a task to see its details here.</p>)}
    </div>
  );
}

/** The selected task's orchestrator chat (kairosd conversation task:KEY). */
function TaskChat(props: { model: ListModel; taskId: string; bridge: KairosBridge }) {
  const state = useListState(props.model);
  const task = findTask(state, props.taskId);
  if (task === null) return <p className="muted">That task is no longer in this project's queue.</p>;
  if (typeof task.key !== "string" || task.key === "") return <p className="muted">This task has no key yet, so it has no chat.</p>;
  return (
    <div className="inspector-chat">
      <div className="inspector-chat-task" title={task.title}><span className="inspector-key">{task.key}</span> {task.title}</div>
      <QChatPanel key={task.key} bridge={props.bridge} target={{ kind: "task", key: task.key }} />
    </div>
  );
}

function findTask(state: ListState, taskId: string) {
  return state.tasks.find((t) => t.task_id === taskId) ?? state.closedTasks?.find((t) => t.task_id === taskId) ?? null;
}

function TaskInspector(props: { model: ListModel; taskId: string }) {
  const state = useListState(props.model);
  const intents = useWorkbenchIntents();
  const now = useNow();
  const task = findTask(state, props.taskId);
  if (task === null) return <p className="muted">That task is no longer in this project's queue.</p>;
  const handle = taskHandle(task);
  const agents = task.agents ?? [];
  const { done, total } = agentsDone(agents);
  return (
    <div className="inspector-task">
      <h3 className="inspector-title">{task.title}</h3>
      <p className="inspector-meta">
        <span className="inspector-key">{handle}</span><span>{statusLabel(task.status)}</span><span>{taskPriority(task)} priority</span>{task.pinned === true ? <span>pinned</span> : null}
      </p>
      {task.summary != null && task.summary !== "" ? <p className="inspector-summary">{task.summary}</p> : <p className="muted">No summary yet.</p>}
      <Button size="sm" className="inspector-context" icon={<FolderIcon />} onClick={() => intents.openFiles({ kind: "task", task_id: task.task_id }, `${handle} files`)}>Files</Button>
      <h4>{total > 0 ? joinDisplayParts(["Agents", `${done}/${total} done`]) : "Agents"}</h4>
      {agents.length === 0 ? <p className="muted">No agents yet.</p> : (
        <ul className="inspector-agents">
          {agents.map((agent) => (
            <li key={agent.agent_id}>
              <button type="button" className="inspector-agent" onClick={() => intents.openAgent(agent.agent_id)} title="Open this agent's terminal">
                <span className="inspector-agent-title">{agentTitle(agent, { title: task.title, summary: task.summary ?? null, agentCount: agents.length })}</span>
                {agent.status == null ? <span className="muted">status unknown</span>
                  : <span className={`inspector-agent-status tone-${statusTone(agent.status, agent.attention)}`}>{formatStateAge(agent.status, now, agent.attention)}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
      <h4>Details</h4>
      <dl>
        <dt>Created</dt><dd>{formatTimestamp(task.created_at)}</dd>
        <dt>Updated</dt><dd>{formatTimestamp(task.updated_at)}</dd>
      </dl>
    </div>
  );
}
