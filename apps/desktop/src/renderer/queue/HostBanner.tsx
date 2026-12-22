// M16 section 4.3: host-scoped attention (host_unresponsive, unmanaged) in one
// banner above the list: the newest record as a plain sentence (its raw kind, reason and summary in
// the tooltip), how many more are open, and Dismiss.
// No Terminate: an unmanaged session has no durable record (M1 section 7).
// KAI-193 L5: a Mac asking to join (reason peer_join) gets Review, which opens Settings › Devices on
// its approval sheet through L4's SyncStore.requestApproval.
// KAI-333: a record that acknowledging resolves (a sync-conflict notice, a host fault) gets Dismiss,
// which clears it, and Dismiss all when several are open; any other kind keeps Acknowledge, since it
// clears only when its condition ends (Dismiss N others then clears the records behind it). Dismiss all
// leaves out a Mac asking to join: its prompt and Review stay until someone answers it.
import { useRef, useState } from "react";
import type { AttentionRecord } from "@kairos/ksp/ksp";
import { joinDisplayParts } from "@kairos/domain/format-status";
import { acknowledgeResolves } from "@kairos/domain/notifications";
import type { KairosBridge } from "../bridge.js";
import { runCommand } from "../commands.js";
import { plural } from "../format.js";
import { isPeerJoinAttention } from "../devices-sync/store.js";
import { Banner, Button } from "../ui/index.js";
import { refocusRail } from "./rail-focus.js";

/** Review's message when no pending join matches the item any more (approved or denied elsewhere). */
export const JOIN_GONE = "This request has expired";

/** Review on a peer_join item: false from requestApproval means the join is gone, said in the banner. */
export async function reviewJoin(onReviewJoin: (attentionId: string) => Promise<boolean>, attentionId: string): Promise<string | null> {
  try {
    return (await onReviewJoin(attentionId)) ? null : JOIN_GONE;
  } catch (reason) {
    return (reason as Error).message;
  }
}

const OPEN_RECORD = (r: AttentionRecord): boolean => r["resolved_at"] == null;

/** Acknowledges the records one after another, stopping at the first that does not finish. */
export async function acknowledgeInOrder(records: readonly AttentionRecord[], acknowledgeOne: (record: AttentionRecord) => Promise<{ phase: string }>): Promise<number> {
  let done = 0;
  for (const record of records) {
    if ((await acknowledgeOne(record)).phase !== "done") break;
    done += 1;
  }
  return done;
}

/**
 * The newest host record as a sentence. Host faults are kind runtime_fault with the fault as the
 * reason (domain attention FAULT_SCOPES); a Mac's join request carries its own summary.
 */
export function hostSentence(record: AttentionRecord): string {
  const reason = record["reason"];
  const summary = String(record["summary"] ?? "").trim();
  if (reason === "host_unresponsive") return "The terminal host is not responding.";
  if (reason === "unmanaged") {
    // Kairos keeps no record of it, so no Kairos command ends it: the sentence names it and says so.
    const session = record["host_session_id"] == null ? "" : ` (session ${String(record["host_session_id"])})`;
    return `A terminal session that Kairos did not start is running${session}. Kairos does not manage it.`;
  }
  return summary !== "" ? summary : "Kairos needs your attention.";
}

/** The record's raw kind, reason and summary, for the banner's tooltip. */
export function hostDetail(record: AttentionRecord): string {
  const parts = [String(record["kind"] ?? "attention"), record["reason"] == null ? null : String(record["reason"]), record["host_session_id"] == null ? null : `session ${String(record["host_session_id"])}`];
  const summary = String(record["summary"] ?? "").trim();
  return `${joinDisplayParts(parts.filter((p): p is string => p !== null))}${summary === "" ? "" : `: ${summary}`}`;
}

export function HostBanner(props: { bridge: KairosBridge; records: AttentionRecord[]; onReviewJoin?: ((attentionId: string) => Promise<boolean>) | undefined }) {
  const [acked, setAcked] = useState<Set<string>>(new Set());
  const [pending, setPending] = useState<"one" | "all" | null>(null);
  const locked = useRef(false);
  const [error, setError] = useState<string | null>(null);
  // A dismissed record leaves at once; kairosd's resolved_at follows with the next list.
  const open = props.records.filter((r) => OPEN_RECORD(r) && !(acknowledgeResolves(r) && acked.has(String(r["attention_id"]))));
  if (open.length === 0) return null;
  const newest = open[open.length - 1]!;
  const id = String(newest["attention_id"]);
  const canDismiss = acknowledgeResolves(newest);
  // What Dismiss all clears: every open record that a dismiss resolves, except a Mac asking to join.
  const sweep = open.filter((r) => acknowledgeResolves(r) && !isPeerJoinAttention(r));
  const sweepsNewest = sweep.includes(newest);
  const done = !canDismiss && (acked.has(id) || newest["acknowledged_at"] != null);
  const acknowledgeOne = (record: AttentionRecord) => runCommand({
    type: "attention.set",
    progressLabel: acknowledgeResolves(record) ? "Dismissing…" : "Acknowledging…",
    call: (type, body) => props.bridge.ksp.call(type, body),
    body: (commandId) => ({ command_id: commandId, op: "acknowledge", attention_id: record["attention_id"] }),
    onPhase: (p) => {
      if (p.phase === "done") setAcked((s) => new Set(s).add(String(record["attention_id"])));
      else if (p.phase === "failed") setError(p.message);
      else if (p.phase === "review") setError("Needs a human");
    },
  });
  const act = async (records: AttentionRecord[], which: "one" | "all", button: HTMLElement) => {
    const banner = button.closest("[data-slot='banner']");
    if (locked.current) return;
    locked.current = true; setPending(which); setError(null);
    try {
      await acknowledgeInOrder(records, acknowledgeOne);
    } catch (reason) {
      setError((reason as Error).message);
    } finally {
      locked.current = false; setPending(null);
      // The keyboard goes on to the next record's button, else to the rail.
      refocusRail(() => banner?.isConnected === true ? banner.querySelector<HTMLElement>("button:not(:disabled)") : null);
    }
  };
  const label = canDismiss
    ? pending === "one" ? "Dismissing…" : "Dismiss"
    : done ? "Acknowledged" : pending === "one" ? "Acknowledging…" : "Acknowledge";
  const allLabel = pending === "all" ? "Dismissing…" : sweepsNewest ? `Dismiss all ${sweep.length}` : `Dismiss ${plural(sweep.length, "other")}`;
  return (
    <Banner tone="warning" title={hostDetail(newest)} actions={<>
      <Button size="sm" variant="secondary" disabled={pending !== null || done} onClick={(e) => void act([newest], "one", e.currentTarget)}>{label}</Button>
      {sweep.length > (sweepsNewest ? 1 : 0)
        ? <Button size="sm" variant="ghost" disabled={pending !== null} onClick={(e) => void act(sweep, "all", e.currentTarget)}>{allLabel}</Button>
        : null}
      {props.onReviewJoin !== undefined && isPeerJoinAttention(newest)
        ? <Button size="sm" variant="secondary" className="fq-review-join" onClick={() => { setError(null); void reviewJoin(props.onReviewJoin!, id).then(setError); }}>Review</Button>
        : null}
      {error !== null ? <span className="mark-error">{error}</span> : null}
    </>}>
      {hostSentence(newest)}
      {open.length > 1 ? <span className="muted"> ({open.length - 1} more)</span> : null}
    </Banner>
  );
}
