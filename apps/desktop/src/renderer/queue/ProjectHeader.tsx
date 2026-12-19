// The project header: the project switcher (New project is in its menu), the rail's own controls
// (New task and the View menu, passed in), and Settings. The connection shows only when it is not
// live, and the slot count only when slots run low. Reload lives in Settings › Devices (KAI-231).
import { ChevronDownIcon, SettingsIcon } from "lucide-react";
import { joinDisplayParts } from "@kairos/domain/format-status";
import { isAppProject } from "@kairos/domain/project-rules";
import type { ProjectView } from "@kairos/ksp/ksp";
import type { ReactNode } from "react";
import type { ListState } from "../load.js";
import { useNow } from "../hooks.js";
import { Button, IconButton, MenuButton, StatusDot, Tooltip, VisuallyHidden, type MenuItem } from "../ui/index.js";
import { timeAgo } from "../format.js";
import { detectPlatform, formatShortcut, RESERVED_SHORTCUTS } from "../commands/keyboard.js";
import { SlotCount, slotsTone } from "./SessionSlots.js";

export type Connection = { tone: "live" | "degraded" | "down" | "connecting"; text: string; title: string };

export function connectionState(state: ListState, now: number): Connection {
  const exact = state.syncedAt === null ? "never" : new Date(state.syncedAt).toLocaleTimeString();
  if (state.phase === "failed") return { tone: "down", text: "Tasks not loaded", title: state.error ?? "Kairos could not load your tasks" };
  if (state.phase === "loading" || state.phase === "idle") return { tone: "connecting", text: state.syncedAt === null ? "Connecting…" : "Reconnecting…", title: `Last synced ${exact}` };
  if (!state.subscriptionActive) return { tone: "degraded", text: joinDisplayParts(["Not live", `synced ${timeAgo(state.syncedAt, now) ?? "never"}`]), title: `Live updates paused. Last synced ${exact}` };
  return { tone: "live", text: joinDisplayParts(["Live", `synced ${timeAgo(state.syncedAt, now) ?? "never"}`]), title: `Live updates on. Last change ${exact}` };
}

/** KAI-187: All first, then every other project in the coordinator's order. */
export function orderedProjects<T extends { project_id: string }>(projects: readonly T[]): T[] {
  const app = projects.find((p) => isAppProject(p.project_id));
  return app === undefined ? [...projects] : [app, ...projects.filter((p) => p !== app)];
}

export function ProjectHeader(props: {
  state: ListState; onSelectProject: (projectId: string) => void; onNewProject: () => void; onAddRepository?: () => void; onRefresh?: () => void; onSettings?: () => void;
  /** The rail's controls, between the project and Settings. */
  children?: ReactNode;
}) {
  const { state } = props;
  const now = useNow();
  const project = state.projects.find((p) => p.project_id === state.selectedProjectId) ?? null;
  const connection = connectionState(state, now);
  const item = (p: ProjectView): MenuItem => ({ kind: "radio", group: "project", label: p.name, checked: p.project_id === state.selectedProjectId, onSelect: () => props.onSelectProject(p.project_id) });
  // KAI-187: All, the app-scope project, leads the menu above a divider; it owns no repository.
  const ordered = orderedProjects(state.projects);
  const app = ordered[0] !== undefined && isAppProject(ordered[0].project_id) ? ordered[0] : null;
  const projectItems = (): MenuItem[] => [
    ...(app === null ? [] : [item(app), { kind: "separator" as const }]),
    ...ordered.filter((p) => p !== app).map(item),
    { kind: "separator" as const },
    ...(project !== null && !isAppProject(project.project_id) && props.onAddRepository !== undefined ? [{ label: `Add repository to ${project.name}…`, onSelect: props.onAddRepository }] : []),
    { label: "New project…", onSelect: props.onNewProject },
  ];
  const tone = connection.tone === "down" ? "danger" : "warning";
  // KAI-178: memory pressure shows the count too, amber, with the reason in its tooltip.
  const slotsLow = state.hostSlots !== null && state.hostSlots !== undefined && (slotsTone(state.hostSlots) !== "ok" || state.hostSlots.memoryStrained === true);
  return (
    <div className="fq-project-header">
      <MenuButton className="fq-project-name project-name" ariaLabel={`Project: ${project?.name ?? "none"}. Switch project`} title="Switch project"
        label={<><span>{project?.name ?? "No project"}</span><ChevronDownIcon /></>} items={projectItems} />
      <span className="spacer" />
      {/* A live connection is the normal state and shows nothing. */}
      {connection.tone === "live" ? null : (
        <Tooltip content={connection.title}>
          <span className={`fq-connection tone-${connection.tone}`}>
            <StatusDot tone={tone} />
            <span>{connection.text}</span>
            {/* The tooltip's details (the load error, the last sync) for screen readers, which never hover. */}
            <VisuallyHidden>{`. ${connection.title}`}</VisuallyHidden>
          </span>
        </Tooltip>
      )}
      {slotsLow ? <SlotCount slots={state.hostSlots} /> : null}
      {props.children}
      {props.onSettings !== undefined ? <IconButton size="sm" label="Settings" tooltip={`Settings (${formatShortcut(RESERVED_SHORTCUTS["settings.open"]!, detectPlatform())})`} icon={<SettingsIcon />} onClick={props.onSettings} /> : null}
    </div>
  );
}

/** KAI-128: Focus Queue's capacity-panel "· N scheduled" link (CapacityView.swift); hidden at 0, as there. */
export function ScheduledLink(props: { count: number; onOpen?: () => void }) {
  if (props.count <= 0) return null;
  const text = `· ${props.count} scheduled`;
  if (props.onOpen === undefined) return <span className="fq-scheduled-link">{text}</span>;
  return (
    <Button variant="ghost" size="sm" className="fq-scheduled-link" aria-label={`Open schedule, ${props.count} scheduled`} title="Open the schedule timeline" onClick={props.onOpen}>{text}</Button>
  );
}
