// KAI-335: the agent pane's resolve actions, in the menu its status and its ⋯ button open: Pause or Play,
// what ends the agent or the task (through the same resolve steps as the queue row and Supervise), and the
// role. A paired phone and another Mac's agent get Pause or Play and no more (resolvesHere). The pane may
// show a task the list does not hold (a pane left open from another project), so the resolve steps also
// read the pane's own task.
import { useState } from "react";
import type { KairosBridge } from "./bridge.js";
import type { ListModel } from "./load.js";
import type { AgentModel } from "./agent-state.js";
import type { QueueAgent, QueueTask } from "./api/tasks.js";
import type { RunControl } from "./agent-run.js";
import { roleMenuItems } from "./agent-role.js";
import { agentDisplayTitle } from "./queue/agent-labels.js";
import { describeResolve, otherLiveAgents, resolveItems, resolveMenu, resolvesHere, runItems, type ResolvePlan } from "./supervise/resolve.js";
import { findTask, resolveSteps, type OwnTask } from "./supervise/resolve-steps.js";
import type { MenuItem } from "./ui/index.js";

export type AgentActions = {
  /** The action waiting for its confirm. */
  pending: ResolvePlan | null;
  /** The running action's words ("Archiving…"), shown in place of the status. */
  resolving: string | null;
  /** Why the last action did not go through. */
  error: string | null;
  confirm(): void;
  keep(): void;
  clearError(): void;
  /** The actions, built when the menu opens. */
  items(control: RunControl | null, onRun: () => void, now: number): MenuItem[];
};

type State = { pending: ResolvePlan | null; resolving: string | null; error: string | null };
const IDLE: State = { pending: null, resolving: null, error: null };

/**
 * `model` is the pane's agent: when the pane switches to another agent (a new model), a confirm still
 * waiting, and the last failure, belong to the old one and are dropped. `onSettled` runs after every
 * action, to re-read the pane. A hook, so it sits above the pane's early returns.
 */
export function useAgentActions(bridge: KairosBridge, loads: ListModel, model: AgentModel, onSettled: () => void): AgentActions {
  const [state, setState] = useState<State & { model: AgentModel }>({ ...IDLE, model });
  // React's pattern for state that follows a prop: reset during render, before anything reads it.
  if (state.model !== model) setState({ ...IDLE, model });
  const current = state.model === model ? state : IDLE;
  const update = (change: Partial<State>) => setState((now) => now.model === model ? { ...now, ...change } : now);
  const own: OwnTask = { task: () => (model.current.vm?.task ?? null) as QueueTask | null, subscribe: (listener) => model.subscribe(listener) };
  /** The pane's agent and its task, the list's row first. */
  const target = (): { agent: QueueAgent; task: QueueTask; name: string } | null => {
    const vm = model.current.vm;
    if (vm === null) return null;
    const task = findTask(loads, vm.agent.task_id, own) ?? (vm.task as QueueTask);
    const agent = vm.agent as QueueAgent;
    return { agent, task, name: agentDisplayTitle(agent, { title: task.title, agentCount: task.agents?.length ?? 0 }) };
  };
  const resolve = (plan: ResolvePlan) => {
    const at = target();
    if (at === null) return;
    update({ pending: null, resolving: plan.progress, error: null });
    void describeResolve(plan, at.task, at.agent, resolveSteps(bridge, loads, own), at.name).then((failure) => {
      update({ resolving: null, error: failure });
      onSettled();
    });
  };
  return {
    ...current,
    confirm: () => { if (current.pending !== null) resolve(current.pending); },
    keep: () => update({ pending: null }),
    clearError: () => update({ error: null }),
    items: (control, onRun, now) => {
      const at = target();
      if (at === null) return [];
      if (!resolvesHere(bridge, at.agent)) return runItems(control, onRun);
      return resolveItems({
        plans: resolveMenu(at.task, at.agent, at.name, now), roleItems: roleMenuItems(bridge, loads, at.agent), othersLive: otherLiveAgents(at.task, at.agent),
        control, onRun, onRequest: (plan) => { if (plan.confirm !== null) update({ pending: plan }); else resolve(plan); },
      });
    },
  };
}
