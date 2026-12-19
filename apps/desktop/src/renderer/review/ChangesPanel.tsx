// KAI-091 lane 9 (outline 3.7, M14 Review mode): an agent worktree's changed files against its
// Mobile counterpart: mobile/ReviewScreen.tsx (parity.ts row "review", KAI-186).
// workspace base, grouped by status with +/- counts. Clicking a file opens its diff through
// WorkbenchIntents. It loads on mount, on Refresh, and when its tab shows again; it never polls
// and never moves focus by itself (M14 focus rules B).
// KAI-221: the header is the "Edit files" toggle. While on, a changed file opens editable (its
// changed lines marked) instead of as a diff; a deleted file, with nothing to edit, still diffs.
import { PencilIcon, RotateCwIcon } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import type { KairosBridge } from "../bridge.js";
import { Button, DiffCounts, IconButton } from "../ui/index.js";
import type { WorkbenchIntents } from "../workbench/intents.js";
import { describeError, groupChanges, rangeLabel, renameParts, splitPath, totals, type ErrorLike } from "./changes-model.js";
import { listChanges, type DiffEntry, type DiffList } from "./diff-api.js";

export type ChangesState =
  | { phase: "loading" }
  | { phase: "error"; message: string }
  | { phase: "ready"; list: DiffList; refreshing: boolean; refreshError: string | null };

export type ChangesViewProps = {
  /** Names the list for assistive tech, such as "Changes · Fix login · claude". */
  title: string;
  state: ChangesState;
  /** KAI-221: whether "Edit files" is on. */
  editing: boolean;
  /** Null when this host cannot open files editable. */
  onEditFiles: (() => void) | null;
  selected: string | null;
  onOpen: (entry: DiffEntry) => void;
  onRefresh: () => void;
};


/** Pure view: the header, the groups, and the notices. Tested with renderToStaticMarkup. */
export function ChangesView(props: ChangesViewProps) {
  const { state } = props;
  const list = state.phase === "ready" ? state.list : null;
  const sum = list === null ? null : totals(list.files);
  return (
    <div className="review-changes" role="region" aria-label={props.title} aria-busy={state.phase === "loading" || (state.phase === "ready" && state.refreshing)}>
      {/* With nothing changed the panel is one sentence and its Refresh; editing and the range need files. */}
      {list !== null && list.files.length === 0 ? null : <div className="review-toolbar">
        <div className="review-heading">
          <Button
            variant="ghost"
            size="sm"
            icon={<PencilIcon />}
            className="review-edit-files"
            aria-pressed={props.editing}
            disabled={props.onEditFiles === null}
            title={props.editing ? "Editing: changed files open editable, changed lines marked. Click to open diffs again" : "Open changed files editable instead of as diffs, changed lines marked"}
            onClick={() => props.onEditFiles?.()}
          >
            Edit files
          </Button>
        </div>
        <IconButton size="sm" label="Refresh changes" icon={<RotateCwIcon />} onClick={props.onRefresh} />
      </div>}
      {sum !== null && sum.files > 0 ? (
        // The tab says Changes, so the count needs no verb. The compared commits, rarely needed and too
        // long for the panel's width, are this line's tooltip.
        <div className="review-summary" title={list === null ? undefined : `${rangeLabel(list)}\nbase ${list.base_oid}${list.head_oid === null ? "" : `, HEAD ${list.head_oid}`}`}>
          <span>{sum.files === 1 ? "1 file" : `${sum.files} files`}</span>
          <DiffCounts additions={sum.additions} deletions={sum.deletions} />
        </div>
      ) : null}
      {state.phase === "loading" ? <div className="review-empty">Loading changes…</div> : null}
      {state.phase === "error" ? <div className="review-notice review-notice-danger" role="alert">{state.message}</div> : null}
      {state.phase === "ready" && state.refreshError !== null ? <div className="review-notice review-notice-danger" role="alert">Refresh failed: {state.refreshError}</div> : null}
      {list !== null && list.truncated ? <div className="review-notice" role="status">Showing the first {list.files.length} changed files; more changed than one list can carry.</div> : null}
      {list !== null && list.counts_truncated === true ? <div className="review-notice" role="status">Some new files were too many bytes to count; they show +0.</div> : null}
      {list !== null && list.files.length === 0 ? <div className="review-empty">No changes against the base commit. <Button variant="link" onClick={props.onRefresh}>Refresh</Button></div> : null}
      {list !== null ? (
        <div className="review-groups">
          {groupChanges(list.files).map((group) => (
            <section key={group.status} className="review-group" aria-label={`${group.label} files`}>
              <h4 className="review-group-head">
                <span>{group.label}</span>
                <span className="review-group-count">{group.files.length}</span>
              </h4>
              <ul className="review-list">
                {group.files.map((entry) => {
                  const { dir, name } = splitPath(entry.path);
                  const selected = props.selected === entry.path;
                  return (
                    <li key={entry.path}>
                      <button
                        type="button"
                        className={`review-row status-${entry.status}${selected ? " selected" : ""}`}
                        aria-current={selected ? "true" : undefined}
                        title={entry.old_path !== null ? `${entry.old_path} → ${entry.path}` : entry.path}
                        onClick={() => props.onOpen(entry)}
                      >
                        <span className="review-path">
                          <span className="review-name">{name}</span>
                          {/* The old name only, from where the paths part, right after the new one; the folder takes what room is left. */}
                          {entry.old_path !== null ? <span className="review-from">from {renameParts(entry.old_path, entry.path).from}</span> : null}
                          {dir !== "" ? <span className="review-dir">{dir}</span> : null}
                        </span>
                        <DiffCounts additions={entry.additions} deletions={entry.deletions} binary={entry.binary} />
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      ) : null}
    </div>
  );
}

export type ChangesPanelProps = {
  bridge: KairosBridge;
  agentId: string;
  intents: WorkbenchIntents;
  /** True while the tab shows; a hidden-then-shown panel reloads once. */
  visible?: boolean;
  title?: string;
  /** KAI-221: Review's "Edit files" toggle, from the workbench controller. */
  editing?: boolean;
  /** Turns the toggle on or off; `except` names the files a turn-on leaves as diffs (deleted ones). */
  onEditing?: (on: boolean, except: readonly string[]) => void;
};

export function ChangesPanel(props: ChangesPanelProps) {
  const { bridge, agentId, intents } = props;
  const [state, setState] = useState<ChangesState>({ phase: "loading" });
  const [selected, setSelected] = useState<string | null>(null);
  const generation = useRef(0);

  const load = useCallback(() => {
    const mine = ++generation.current;
    setState((s) => (s.phase === "ready" ? { ...s, refreshing: true, refreshError: null } : { phase: "loading" }));
    listChanges(bridge, agentId).then(
      (list) => { if (mine === generation.current) setState({ phase: "ready", list, refreshing: false, refreshError: null }); },
      (error: ErrorLike) => {
        if (mine !== generation.current) return;
        const message = describeError(error);
        setState((s) => (s.phase === "ready" ? { ...s, refreshing: false, refreshError: message } : { phase: "error", message }));
      },
    );
  }, [bridge, agentId]);

  const shown = props.visible ?? true;
  const wasShown = useRef<boolean | null>(null);
  useEffect(() => {
    // Load on mount, then once each time a hidden tab shows again.
    if (shown && wasShown.current !== true) load();
    wasShown.current = shown;
  }, [shown, load]);
  // Unmount drops answers still in flight; a remount (React StrictMode) loads again.
  useEffect(() => () => { generation.current += 1; wasShown.current = null; }, []);

  const editing = props.editing === true && intents.editFile !== undefined;
  const open = (entry: DiffEntry) => {
    setSelected(entry.path);
    if (editing && entry.status !== "deleted") intents.editFile!(agentId, entry.path);
    else if (intents.openDiff !== undefined) intents.openDiff(agentId, entry.path, entry.old_path);
    else if (entry.status !== "deleted") intents.openDocument({ kind: "workspace", agent_id: agentId }, entry.path);
  };
  const onEditing = props.onEditing;
  const onEditFiles = onEditing === undefined || intents.editFile === undefined ? null : () => {
    const deleted = state.phase === "ready" ? state.list.files.filter((f) => f.status === "deleted").map((f) => f.path) : [];
    onEditing(!editing, deleted);
  };

  return <ChangesView title={props.title ?? "Changes"} state={state} selected={selected} editing={editing} onEditFiles={onEditFiles} onOpen={open} onRefresh={load} />;
}
