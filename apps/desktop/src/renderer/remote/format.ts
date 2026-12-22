// Display text for remote access (KAI-094 strategy sections 4.1 and 4.2).
// Pure functions, so every wording rule has a direct test.
import { joinDisplayParts } from "@kairos/domain/format-status";
import { inferPlatform, platformLabel } from "../devices-sync/parse.js";
import { timeAgo } from "../format.js";
import type { Access, Check, Device, ProjectScope, RemoteStatus } from "./types.js";
import type { RemoteView } from "./store.js";

export type PillTone = "busy" | "attention";

/**
 * The sidebar footer pill: shown only while remote access starts or needs the user. Off, on and
 * healthy, or a coordinator without remote access show none; Settings › Devices › Phones opens
 * the panel at any time.
 */
export function pillLabel(view: RemoteView): { text: string; tone: PillTone } | null {
  const { status } = view;
  if (view.phase === "unsupported" || status === null || !status.enabled) return null;
  if (status.phase === "starting") return { text: "Remote starting…", tone: "busy" };
  if (status.phase === "on" && firstFailure(status.checks) === null) return null;
  return { text: "Remote needs attention", tone: "attention" };
}

export function firstFailure(checks: Check[]): Check | null {
  return checks.find((c) => c.state === "fail") ?? null;
}

/**
 * The checklist as shown: rows after the first failure render as skipped even
 * if a stale row says otherwise (strategy section 4.1 item 2).
 */
export function displayChecks(checks: Check[]): Check[] {
  let failed = false;
  return checks.map((check) => {
    if (failed) return check.state === "skipped" ? check : { ...check, state: "skipped", fix: null };
    if (check.state === "fail") failed = true;
    return check;
  });
}

/** The live line under the switch. It describes health; the switch itself shows saved intent. */
export function liveLine(status: RemoteStatus): { text: string; tone: "off" | "busy" | "on" | "degraded"; url: string | null } {
  if (!status.enabled) {
    return status.phase === "off" ? { text: "Off", tone: "off", url: null } : { text: "Turning off…", tone: "busy", url: null };
  }
  const failure = firstFailure(status.checks);
  // The checklist below names the failed check and its fix, so this line does not repeat it.
  if (failure !== null) return { text: "Not reachable", tone: "degraded", url: null };
  if (status.phase === "on" && status.url !== null) {
    const url = status.url.replace(/\/$/, "");
    return { text: url, tone: "on", url };
  }
  if (status.phase === "starting" || status.phase === "off") return { text: "Starting…", tone: "busy", url: null };
  return { text: "Not reachable: reconnecting to Tailscale", tone: "degraded", url: null };
}

/**
 * The line under the checklist: "All 8 checks passed, checked 2 min ago" when nothing failed or is
 * still running, else when it was checked (the failed rows above say the rest).
 */
export function checkedLine(checks: Check[], checkedAt: string | null, now: number): string {
  const rows = displayChecks(checks);
  const when = ago(checkedAt, now);
  if (rows.length === 0 || rows.some((c) => c.state === "fail" || c.state === "pending")) return `Checked ${when}`;
  const passed = rows.filter((c) => c.state === "ok").length;
  const skipped = rows.length - passed;
  if (skipped === 0) return `All ${passed} ${passed === 1 ? "check" : "checks"} passed, checked ${when}`;
  return `${passed} of ${rows.length} checks passed, ${skipped} skipped, checked ${when}`;
}

export const ACCESS_LABEL: Record<Access, string> = { observe: "Observe", respond: "Respond", operate: "Operate" };

/** One level's whole meaning, for when it is read alone (the pair dialog's hint and tooltips). */
export const ACCESS_SUMMARY: Record<Access, string> = {
  observe: "See tasks, agents, and terminals.",
  respond: "See tasks, agents, and terminals, answer approvals and questions, and create tasks.",
  operate: "Everything Respond allows, plus typing into terminals and starting or stopping agents.",
};

export function scopeLabel(scope: ProjectScope, projects: ReadonlyArray<{ project_id: string; name: string }>): string {
  if (scope === "all") return "All projects";
  if (scope.length === 0) return "No projects";
  return scope.map((id) => projects.find((p) => p.project_id === id)?.name ?? id).join(", ");
}

/** timeAgo's "2 min ago"; "never" without a time. */
export function ago(iso: string | null, now: number): string {
  return iso === null ? "never" : timeAgo(iso, now) ?? "unknown";
}

/** m:ss for the pairing countdown. */
export function countdown(ms: number): string {
  const s = Math.ceil(Math.max(0, ms) / 1_000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

export function deviceMeta(device: Device, projects: ReadonlyArray<{ project_id: string; name: string }>, now: number): string {
  // The access level has its own menu beside this line. Connected is the normal case and gets no
  // mark; only a device that is away says when it was last seen.
  const parts = [platformLabel(inferPlatform(device.label, device.platform), device.label), device.tailscale_login, scopeLabel(device.project_scope, projects), device.connected ? null : `last seen ${ago(device.last_seen_at, now)}`]
    .filter((part): part is string => part !== null);
  // M20-C14: display parts join through the shared formatter's separator.
  return joinDisplayParts(parts);
}
