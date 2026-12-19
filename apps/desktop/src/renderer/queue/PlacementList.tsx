// KAI-239: the launches New Task and New Agent handed over when their sheets closed: waiting, being
// placed, asking which task they belong to (KAI-152), failed, or just finished. It shows in the queue
// rail's footer, floating over the workbench while the rail is hidden, and on the phone's Tasks screen.
import { XIcon } from "lucide-react";
import type { KairosBridge } from "../bridge.js";
import type { TaskMatch } from "../launch-options.js";
import { Button, IconButton, Spinner, StatusDot, type Tone } from "../ui/index.js";
import { placementQueueFor, usePlacements, type PlacementJob, type PlacementQueue } from "./placement-queue.js";

/** KAI-152: task matching found a likely open task but is not sure, so the user decides before the agent starts. */
export function MatchQuestion(props: { match: TaskMatch; onJoin: () => void; onKeep: () => void }) {
  const { task_key: key, title } = props.match;
  return (
    <div className="fq-match-question" role="group" aria-label="Likely open task">
      <span>This may belong to <strong>{key}</strong> · {title}</span>
      <div className="fq-match-actions">
        <Button size="sm" variant="primary" onClick={props.onJoin}>Add to {key}</Button>
        <Button size="sm" onClick={props.onKeep}>Create a new task</Button>
      </div>
    </div>
  );
}

const TONE: Record<PlacementJob["state"]["phase"], Tone> = { queued: "neutral", running: "info", ask: "warning", done: "success", failed: "danger", review: "warning" };

function stateText(job: PlacementJob): string {
  const { state } = job;
  switch (state.phase) {
    case "queued": return "Queued";
    case "running": return state.label;
    case "ask": return "Waiting for your answer";
    // "Created KAI-106 · <title>" under a row already titled <title> says the key alone.
    case "done": return state.text.replace(` · ${job.title}`, "");
    case "failed": return state.message;
    case "review": return "Needs a human: Kairos could not tell whether this launch finished. Check the task list before launching it again.";
  }
}

export function PlacementRow(props: { job: PlacementJob; queue: PlacementQueue }) {
  const { job, queue } = props;
  const { state } = job;
  const dismissTitle = state.phase === "done" ? "Dismiss" : state.phase === "queued" ? "Cancel this launch; the prompt stays in Drafts" : "Dismiss; the prompt stays in Drafts";
  return (
    <li className="fq-placement" data-tone={TONE[state.phase]}>
      <div className="fq-placement-head">
        <span className="fq-placement-mark">{state.phase === "running" ? <Spinner /> : <StatusDot tone={TONE[state.phase]} />}</span>
        <span className="fq-placement-title" title={job.title}>{job.title}</span>
        {job.open !== null ? <Button size="sm" variant="ghost" onClick={() => queue.open(job.id)}>Open</Button> : null}
        {state.phase === "failed" ? <Button size="sm" variant="ghost" onClick={() => queue.retry(job.id)}>Retry</Button> : null}
        {state.phase !== "running" ? <IconButton size="sm" label={dismissTitle} icon={<XIcon />} onClick={() => queue.dismiss(job.id)} /> : null}
      </div>
      <div className="fq-placement-meta"><span>{job.context}</span><span className="fq-placement-state">{stateText(job)}</span></div>
      {state.phase === "ask" ? <MatchQuestion match={state.match} onJoin={() => queue.answer(job.id, { join: state.match })} onKeep={() => queue.answer(job.id, { join: null })} /> : null}
    </li>
  );
}

export function PlacementList(props: { bridge: KairosBridge; floating?: boolean }) {
  const queue = placementQueueFor(props.bridge);
  const jobs = usePlacements(queue);
  if (jobs.length === 0) return null;
  return (
    <ul className={`fq-placements${props.floating === true ? " floating" : ""}`} aria-label="Agents being placed" aria-live="polite">
      {jobs.map((job) => <PlacementRow key={job.id} job={job} queue={queue} />)}
    </ul>
  );
}
