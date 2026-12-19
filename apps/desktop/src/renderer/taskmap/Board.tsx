// KAI-130: the Kanban board. One column per task status; dragging a card to
// another column changes its status through task.update with the revision
// the user saw (queue/task-commands.ts), so a change made elsewhere is a
// conflict, never overwritten. Cancelling asks first, as the card's Cancel
// task does; a closed task only reopens (kairosd's task rules).
import { useLayoutEffect, useRef, useState, type CSSProperties, type DragEvent, type RefObject } from "react";
import type { KairosBridge } from "../bridge.js";
import type { QueueTask } from "../api/tasks.js";
import type { ListModel } from "../load.js";
import { taskHandle } from "../queue/queue-view.js";
import { runTaskUpdate } from "../queue/task-commands.js";
import { Button, ConfirmStrip } from "../ui/index.js";
import { boardMove, type BoardColumn, type BoardStatus } from "./model.js";
import { TaskStatusGlyph } from "../queue/glyphs.js";
import { MapCard } from "./parts.js";
import { plural } from "../format.js";

const DRAG_TYPE = "application/x-kairos-board-task";

export function Board(props: {
  bridge: KairosBridge;
  model: ListModel;
  columns: BoardColumn[];
  closedState: "loading" | "ready" | { error: string };
  blocked: ReadonlyMap<string, readonly QueueTask[]>;
  selectedId: string | null;
  now: number;
  stale: boolean;
  /** A search is on: empty columns stay full width, so the board does not reflow as the query changes. */
  searching: boolean;
  onSelect: (task: QueueTask | null) => void;
  onOpen: (task: QueueTask) => void;
  onRetryClosed: () => void;
  onMessage: (text: string | null) => void;
}) {
  const { columns } = props;
  const [dragging, setDragging] = useState<QueueTask | null>(null);
  const [over, setOver] = useState<BoardStatus | null>(null);
  const [confirm, setConfirm] = useState<QueueTask | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  const apply = (task: QueueTask, status: BoardStatus, label: string) => {
    setBusy(task.task_id);
    props.onMessage(null);
    void runTaskUpdate(props.bridge, props.model, task, { status }, label).then((outcome) => {
      setBusy(null);
      if (!outcome.ok) props.onMessage(`${taskHandle(task)}: ${outcome.message}`);
    });
  };
  const drop = (status: BoardStatus, taskId: string) => {
    setOver(null);
    setDragging(null);
    const task = columns.flatMap((c) => c.tasks).find((t) => t.task_id === taskId);
    if (task === undefined) return;
    const move = boardMove(task, status);
    if (move.kind === "refused") props.onMessage(move.reason);
    else if (move.kind === "confirm-cancel") setConfirm(task);
    else if (move.kind === "update") apply(task, move.status, move.label);
  };
  const canDrop = (status: BoardStatus) => dragging !== null && boardMove(dragging, status).kind !== "refused";
  // An empty column (its count read) is a narrow strip with its glyph, name and count; it still takes drops.
  const strip = (column: BoardColumn) => !props.searching && column.tasks.length === 0 && (!column.closed || props.closedState === "ready");
  const board = useRef<HTMLDivElement>(null);
  const columnWidth = useWholeColumns(board, columns.map((c) => (strip(c) ? "s" : "f")).join(""));

  return (
    <div className="tm-board-wrap">
      {confirm !== null ? (
        <ConfirmStrip className="tm-confirm" action="Cancel task" danger
          message={<>Cancel <b>{taskHandle(confirm)}</b> “{confirm.title}”? It moves to Cancelled; reopen it later from that column.</>}
          returnTo={() => document.querySelector<HTMLElement>(`.tm-card[data-task-id="${CSS.escape(confirm.task_id)}"]`)}
          onKeep={() => setConfirm(null)} onConfirm={() => { const t = confirm; setConfirm(null); apply(t, "cancelled", "Cancelling…"); }} />
      ) : null}
      <div ref={board} className="tm-board" data-scrolls={columnWidth !== null ? "" : undefined}
        style={columnWidth !== null ? ({ "--tm-column-width": `${columnWidth}px` } as CSSProperties) : undefined}
        onClick={() => props.onSelect(null)}>
        {columns.map((column) => {
          const dropOk = canDrop(column.status);
          const narrow = strip(column);
          return (
            <section key={column.status} className={`tm-column${narrow ? " strip" : ""}${over === column.status && dropOk ? " drop" : ""}${dragging !== null && !dropOk && dragging.status !== column.status ? " no-drop" : ""}`}
              aria-label={`${column.title}: ${plural(column.tasks.length, "task")}`}
              onDragOver={(e: DragEvent<HTMLElement>) => {
                if (!e.dataTransfer.types.includes(DRAG_TYPE) || !dropOk) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = "move";
                if (over !== column.status) setOver(column.status);
              }}
              onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setOver((o) => (o === column.status ? null : o)); }}
              onDrop={(e: DragEvent<HTMLElement>) => {
                if (!e.dataTransfer.types.includes(DRAG_TYPE)) return;
                e.preventDefault();
                drop(column.status, e.dataTransfer.getData(DRAG_TYPE));
              }}>
              <header className="tm-column-head">
                <TaskStatusGlyph status={column.status} size={14} />
                <span className="tm-column-title">{column.title}</span>
                <span className="tm-count">{column.closed && props.closedState !== "ready" ? "" : column.tasks.length}</span>
              </header>
              {narrow ? null : <div className="tm-column-body">
                {column.closed && props.closedState === "loading" ? <div className="tm-empty">Loading…</div>
                  : column.closed && typeof props.closedState === "object" ? <div className="tm-empty">{props.closedState.error} <Button variant="ghost" size="sm" onClick={props.onRetryClosed}>Retry</Button></div>
                  : column.tasks.length === 0 ? <div className="tm-empty">{dragging !== null && dropOk ? "Drop here" : "No tasks"}</div>
                  : column.tasks.map((task) => (
                    <MapCard key={task.task_id} task={task} variant="board" now={props.now}
                      selected={task.task_id === props.selectedId}
                      blockedBy={props.blocked.get(task.task_id) ?? []}
                      draggable={!props.stale && busy !== task.task_id}
                      onSelect={props.onSelect} onOpen={props.onOpen}
                      onDragStart={(t, e) => { e.dataTransfer.setData(DRAG_TYPE, t.task_id); e.dataTransfer.effectAllowed = "move"; setDragging(t); props.onMessage(null); }}
                      onDragEnd={() => { setDragging(null); setOver(null); }} />
                  ))}
              </div>}
            </section>
          );
        })}
      </div>
    </div>
  );
}

/**
 * When the columns do not all fit at their minimum width, the board scrolls sideways. This picks the
 * width that fills the first screen with whole columns, the next column showing only its edge
 * (--tm-column-peek, less than the column's header padding, so no header word is cut) as the sign
 * that the board scrolls; scroll snapping then keeps each column start on the board's edge.
 * Null when every column fits: then the columns share the width in CSS.
 * `shape` changes when a column turns into a strip or back, which changes the widths to measure.
 */
function useWholeColumns(ref: RefObject<HTMLDivElement | null>, shape: string): number | null {
  const [width, setWidth] = useState<number | null>(null);
  useLayoutEffect(() => {
    const el = ref.current;
    if (el === null) return;
    const measure = () => {
      const style = getComputedStyle(el);
      const gap = parseFloat(style.columnGap) || 0;
      const padStart = parseFloat(style.paddingLeft);
      const peek = parseFloat(style.getPropertyValue("--tm-column-peek")) || 0;
      const items = [...el.children] as HTMLElement[];
      const full = items.filter((item) => !item.classList.contains("strip"));
      if (full.length === 0) return setWidth(null);
      const min = parseFloat(getComputedStyle(full[0]!).minWidth);
      const content = el.clientWidth - padStart - parseFloat(style.paddingRight);
      // Try k whole columns on the first screen, most first; the strips among them keep their width.
      for (let k = full.length; k >= 1; k--) {
        const shown = k === full.length ? items : items.slice(0, items.indexOf(full[k]!));
        const strips = shown.reduce((sum, item) => sum + (item.classList.contains("strip") ? item.offsetWidth : 0), 0);
        const room = k === full.length ? content - (shown.length - 1) * gap - strips : el.clientWidth - padStart - peek - shown.length * gap - strips;
        if (room / k >= min) return setWidth(k === full.length ? null : room / k);
      }
      setWidth(null);
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [ref, shape]);
  return width;
}
