// Focus Queue's card "New Agent" (KAI-099). The button opens the New Agent
// sheet (Sheets.tsx NewAgentSheet): a prompt, a name, and the launch options
// New Task shares (Codex, Claude, Kimi, Shell with model, effort, and "Start
// the agent with this prompt"). KAI-239: the sheet closes on Launch and the
// placement queue shows the launch's progress, so the button is ready for the next agent.
import { UserPlusIcon } from "lucide-react";
import { Button } from "../ui/index.js";
import { useState } from "react";
import type { TaskView } from "@kairos/ksp/ksp";
import type { KairosBridge } from "../bridge.js";
import { LAUNCH_PROFILES, rememberedProfile } from "../launch-options.js";
import { NewAgentSheet, PromptDraftEntry } from "./Sheets.js";
import type { TaskPromptDraft } from "./task-drafts.js";

/**
 * The New agent button with its drafts list: it only asks to open the sheet, with the draft the
 * user picked (null for an empty prompt). A task card owns the sheet itself, so the sheet stays
 * open while the card loses its selection and this button unmounts.
 */
export function NewAgentTrigger(props: { task: TaskView; onOpen: (draft: TaskPromptDraft | null) => void }) {
  return (
    <div className="fq-new-agent" onClick={(e) => e.stopPropagation()}>
      <div className="fq-split">
        <PromptDraftEntry projectId={props.task.project_id} taskId={props.task.task_id} onChoose={(draft) => props.onOpen(draft)}>
          {(drafts) => (
            <Button {...drafts.aria} size="sm" variant="ghost" icon={<UserPlusIcon />} className="fq-split-main" onClick={() => props.onOpen(null)}
              title={drafts.showing ? undefined : `Start a ${LAUNCH_PROFILES[rememberedProfile()].label} agent on this task with a prompt`}>New agent</Button>
          )}
        </PromptDraftEntry>
      </div>
    </div>
  );
}

/** The trigger with its own sheet, for places that stay mounted while the sheet is open. */
export function NewAgentButton(props: {
  bridge: KairosBridge;
  task: TaskView;
  onLaunched: (agentId: string) => void;
  onSucceeded?: () => void;
  dimensions?: (() => { cols: number; rows: number }) | undefined;
  /** Opens the sheet at first render (the 1.9a LaunchButton shape). */
  defaultOpen?: boolean;
}) {
  const [sheet, setSheet] = useState<{ draft: TaskPromptDraft | null } | null>(props.defaultOpen === true ? { draft: null } : null);
  return (
    <>
      <NewAgentTrigger task={props.task} onOpen={(draft) => setSheet({ draft })} />
      {sheet !== null ? (
        <NewAgentSheet key={props.task.task_id} bridge={props.bridge} task={props.task} initialDraft={sheet.draft} onClose={() => setSheet(null)} onLaunched={props.onLaunched}
          onSucceeded={props.onSucceeded} dimensions={props.dimensions} />
      ) : null}
    </>
  );
}
