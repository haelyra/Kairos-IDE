// KAI-127 lane 1: Settings › Automation › Agent contracts (experimental: HarnessTab shows it only
// while Experimental is on). Focus Queue's card opens its
// built-in contracts; Kairos's role contracts are per project (api/development-tools.ts), so this
// card shows the selected project's engineering and orchestration contracts, their state (the Process
// view's contract chip, development/view.ts), an Open button for each, and the way to the Process
// view, where they are generated and signed off.
import { isAppProject } from "@kairos/domain/project-rules";
import { useEffect, useState } from "react";
import { loadContracts, type ContractsView } from "../api/development-tools.js";
import { contractChip, contractOpenPath, CONTRACT_CHIP_TONES, CONTRACT_TITLES } from "../development/view.js";
import { useListState } from "../hooks.js";
import { useViewPrefs } from "../shell/view-prefs.js";
import type { SettingsContext } from "./model.js";
import { Badge, Button } from "../ui/index.js";
import { SettingCaption, SettingRow, SettingsSection } from "./primitives.js";
import { remoteHost } from "@kairos/domain/host";

const CHIP_TONE = CONTRACT_CHIP_TONES;

export const CONTRACTS_DETAIL = "The project's rules for agents (agent-contract.md) and for lead agents and the Orchestrator (orchestration.md). Only a signed-off contract reaches them; its Kairos CLI section follows your installed Kairos until you edit and sign it.";

/** onlyInUse: shown only when the selected project has a written contract (experimental features off). */
export function AgentContractsSection(props: { ctx: SettingsContext; onlyInUse?: boolean }) {
  const { ctx } = props;
  const { experimental } = useViewPrefs();
  const list = useListState(ctx.model);
  // KAI-187: All has no development process, so it has no contracts of its own.
  const projectId = isAppProject(list.selectedProjectId) ? null : list.selectedProjectId ?? null;
  const project = list.projects.find((p) => p.project_id === projectId) ?? null;
  // One answer per project, so a switch never shows the previous project's contracts or error.
  const [view, setView] = useState<{ projectId: string; contracts: ContractsView | null; error: string | null } | null>(null);
  // KAI-161: the phone shows this section without reading the project's files.
  const mobile = ctx.mobile === true;
  useEffect(() => {
    if (mobile || projectId === null) return;
    const run = { live: true };
    loadContracts(ctx.bridge, projectId)
      .then((contracts) => { if (run.live) setView({ projectId, contracts, error: null }); })
      .catch((e: unknown) => { if (run.live) setView({ projectId, contracts: null, error: `Contracts did not load: ${(e as Error).message}` }); });
    return () => { run.live = false; };
  }, [ctx.bridge, projectId, mobile]);
  const current = view !== null && view.projectId === projectId ? view : null;
  const contracts = current?.contracts?.contracts ?? null;
  const error = current?.error ?? null;
  const openProcess = ctx.intents.openDevelopment;
  // KAI-183: a contract opens in Review's project layout (the project folder's tree beside it), editable.
  const openContract = (path: string) => {
    if (projectId === null) return;
    if (ctx.intents.openProjectDocument !== undefined) ctx.intents.openProjectDocument(projectId, path);
    else ctx.intents.openDocument({ kind: "project", project_id: projectId }, path);
  };

  // Signed contracts reach agents even with experimental features off, so their list stays visible then.
  if (props.onlyInUse === true && !(contracts?.some((status) => status.state !== "missing") ?? false)) return null;
  return (
    <SettingsSection title="Agent contracts" badge="Experimental" detail={CONTRACTS_DETAIL}>
      {mobile ? <SettingCaption>Review, generate, and sign off a project&apos;s contracts on your {remoteHost()}, in Settings › Automation or the Process view.</SettingCaption> : null}
      {mobile ? null : <>
      {projectId === null ? <SettingCaption>Select a project in the queue to see its contracts.</SettingCaption> : null}
      {projectId !== null && contracts === null && error === null ? <SettingCaption>Loading {project?.name ?? "the project"}&apos;s contracts…</SettingCaption> : null}
      {contracts?.map((status) => {
        const chip = contractChip(status);
        const path = contractOpenPath(status);
        return (
          <SettingRow key={status.role} label={CONTRACT_TITLES[status.role]}
            detail={<span title={chip.help}><span className="settings-mono">{status.file}</span>{status.has_draft && status.state !== "missing" ? " · draft" : ""}</span>}>
            <Badge tone={CHIP_TONE[chip.tone]}>{chip.label}</Badge>
            <Button size="sm" disabled={!chip.openable} title={chip.openable ? chip.help : "Not written yet. Generate drafts in the Process view."}
              aria-label={`Open the ${CONTRACT_TITLES[status.role].toLowerCase()} contract`}
              onClick={() => openContract(path)}>Open</Button>
          </SettingRow>
        );
      }) ?? null}
      {error !== null ? <SettingCaption tone="warning">{error}</SettingCaption> : null}
      {projectId !== null && openProcess !== undefined && experimental ? (
        <div className="settings-actions">
          <Button size="sm" onClick={() => openProcess()}>Open Process view</Button>
        </div>
      ) : null}
      {projectId !== null && experimental ? <SettingCaption>Generate and sign off contracts in the Process view; saving one in the viewer also signs it off.</SettingCaption> : null}
      </>}
    </SettingsSection>
  );
}
