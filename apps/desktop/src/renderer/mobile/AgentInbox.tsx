// The phone's Agent tab before an agent is open: every agent of the project, the ones that need the
// user first, then failed, waiting for review, working, and the rest. Each row is the queue's own
// AgentRow, so the name and status read as they do on the Tasks tab; a tap opens the agent.
import { statusTone, type StatusTone } from "@kairos/domain/format-status";
import type { KairosBridge } from "../bridge.js";
import { useListState, useNow } from "../hooks.js";
import type { ListModel } from "../load.js";
import { AgentRow } from "../queue/AgentRow.js";
import { isArchivedAgent } from "../supervise/model.js";
import { Empty } from "./common.js";

/** Lower comes first: what needs the user, then what failed, then what waits for review, then work in progress. */
const RANK: Partial<Record<StatusTone, number>> = { "needs-you": 0, error: 1, review: 2, working: 3 };

export function AgentInbox(props: { bridge: KairosBridge; model: ListModel; onOpenAgent: (agentId: string) => void }) {
  const state = useListState(props.model);
  const now = useNow(60_000); // archiving is by age; a minute is fine-grained enough
  const rows = state.tasks.flatMap((task) => {
    const agents = task.agents ?? [];
    const context = { title: task.title, summary: task.summary ?? null, agentCount: agents.length };
    return agents.filter((agent) => !isArchivedAgent(agent, now)).map((agent) => ({ agent, context, rank: RANK[statusTone(agent.status ?? null, agent.attention)] ?? 4 }));
  }).sort((a, b) => a.rank - b.rank);
  if (rows.length === 0) return <div className="m-screen"><Empty>No agents yet. Start one from a task on the Tasks tab.</Empty></div>;
  return (
    <div className="m-screen">
      {/* The Tasks tab's container, so the rail's stylesheet styles the rows the same way. */}
      <div className={`queue-rail m-queue${state.stale ? " stale" : ""}`}>
        <div className="fq-agents m-inbox">
          {rows.map(({ agent, context }) => (
            <AgentRow key={agent.agent_id} bridge={props.bridge} model={props.model} agent={agent} selected={false} stale={state.stale}
              task={context} compact onOpen={() => props.onOpenAgent(agent.agent_id)} />
          ))}
        </div>
      </div>
    </div>
  );
}
