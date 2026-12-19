// KAI-130: small pieces the task map views share: the agents line and the task card the board and
// the grid draw, and the device icons of the board by device (KAI-307). The card carries no status
// mark of its own: the board column or grid section it sits in names the status, with the queue's
// status glyph (TaskStatusGlyph).
import { attentionRecordWord, joinDisplayParts, leadAttention } from "@kairos/domain/format-status";
import { CircleDashedIcon, LaptopIcon, ServerIcon } from "lucide-react";
import type { DragEvent, MouseEvent } from "react";
import type { QueueAgent, QueueTask } from "../api/tasks.js";
import { statusLabel, taskHandle, taskPriority } from "../queue/queue-view.js";
import { StatusDot } from "../ui/index.js";
import { plural, timeAgo } from "../format.js";
import type { DeviceKind } from "./model.js";

export const DEVICE_ICONS: Record<DeviceKind, typeof LaptopIcon> = { "this-mac": LaptopIcon, mac: LaptopIcon, node: ServerIcon, none: CircleDashedIcon };

/**
 * The agents line: when an agent waits on the user, what for, in the status line's words, after a
 * warning dot ("needs approval"); otherwise how many agents. One fact, so a narrow card never cuts
 * it; the count is in the tooltip then.
 */
export function AgentsChip(props: { agents: readonly QueueAgent[] }) {
  const { agents } = props;
  if (agents.length === 0) return null;
  const lead = leadAttention(agents.flatMap((a) => a.attention ?? []));
  const count = plural(agents.length, "agent");

  return (
    <span className="tm-agents" data-attention={lead !== null} title={lead !== null ? joinDisplayParts([attentionRecordWord(lead), count]) : undefined}>
      {lead !== null ? <StatusDot tone="warning" /> : null}<span className="tm-agents-text">{lead !== null ? attentionRecordWord(lead) : count}</span>
    </span>
  );
}

/**
 * A task as a card (board and grid). Click selects it in the queue rail;
 * double-click (or Enter) opens its lead agent.
 */
export function MapCard(props: {
  task: QueueTask;
  variant: "board" | "grid";
  selected: boolean;
  blockedBy: readonly QueueTask[];
  now: number;
  draggable?: boolean;
  /** KAI-307: the agents this card stands for; every agent of the task unless the view shows one device's. */
  agents?: readonly QueueAgent[];
  /** KAI-307: the other devices the task's agents work on. */
  alsoOn?: readonly string[] | undefined;
  onSelect: (task: QueueTask) => void;
  onOpen: (task: QueueTask) => void;
  onDragStart?: (task: QueueTask, e: DragEvent<HTMLDivElement>) => void;
  onDragEnd?: () => void;
}) {
  const { task } = props;
  const agents = props.agents ?? task.agents ?? [];
  const priority = taskPriority(task);
  const closed = task.status === "resolved" || task.status === "cancelled";
  const handle = taskHandle(task);
  const age = props.variant === "grid" ? timeAgo(task.updated_at, props.now) : null;
  const select = (e: MouseEvent) => { e.stopPropagation(); props.onSelect(task); };
  return (
    <div
      className={`tm-card ${props.variant}${closed ? " closed" : ""}${props.selected ? " selected" : ""}`}
      data-task-id={task.task_id}
      role="button"
      tabIndex={0}
      aria-label={`${handle}: ${task.title}`}
      aria-pressed={props.selected}
      draggable={props.draggable === true}
      onDragStart={props.onDragStart !== undefined ? (e) => props.onDragStart!(task, e) : undefined}
      onDragEnd={props.onDragEnd}
      onClick={select}
      onDoubleClick={(e) => { e.stopPropagation(); props.onOpen(task); }}
      onKeyDown={(e) => { if (e.key === "Enter") props.onOpen(task); else if (e.key === " ") { e.preventDefault(); props.onSelect(task); } }}
      title={`${handle}: ${task.title}\nClick to show it in the queue; double-click to open its agent`}
    >
      <div className="tm-card-head">
        <span className="fq-key">{handle}</span>
        {priority === "critical" || priority === "high" ? <span className="tm-priority">{priority === "critical" ? "Critical" : "High"}</span> : null}
      </div>
      <div className="tm-card-title">{task.title}</div>
      {props.variant === "grid" && typeof task.summary === "string" && task.summary.trim() !== "" ? <div className="tm-card-summary">{task.summary}</div> : null}
      {/* Key, title, then state, in that order on every card. */}
      <AgentsChip agents={agents} />
      {props.alsoOn !== undefined && props.alsoOn.length > 0 ? <div className="tm-card-also" title={`Agents of this task also work on ${props.alsoOn.join(", ")}`}>Also on {props.alsoOn.join(", ")}</div> : null}

      {props.blockedBy.length > 0 ? (
        <div className="tm-card-waits" title={`Waits on ${props.blockedBy.map((t) => `${taskHandle(t)} (${statusLabel(t.status)})`).join(", ")}`}>
          Waits on {props.blockedBy.slice(0, 3).map(taskHandle).join(", ")}{props.blockedBy.length > 3 ? ` +${props.blockedBy.length - 3}` : ""}
        </div>
      ) : null}
      {age !== null ? (
        <div className="tm-card-foot"><span className="tm-age" title={task.updated_at ?? undefined}>Updated {age}</span></div>
      ) : null}
    </div>
  );
}
