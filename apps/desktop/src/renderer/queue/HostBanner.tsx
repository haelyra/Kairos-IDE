// M16 section 4.3: host-scoped attention (host_unresponsive, unmanaged) in one
// banner above the list: the newest record as a plain sentence (its raw kind, reason and summary in
// the tooltip), how many more are open, and Acknowledge.
// No Terminate: an unmanaged session has no durable record (M1 section 7).
// KAI-193 L5: a Mac asking to join (reason peer_join) gets Review, which opens Settings › Devices on
// its approval sheet through L4's SyncStore.requestApproval.
import { useRef, useState } from "react";
import type { AttentionRecord } from "@kairos/ksp/ksp";
import { joinDisplayParts } from "@kairos/domain/format-status";
import type { KairosBridge } from "../bridge.js";
import { runCommand } from "../commands.js";
import { isPeerJoinAttention } from "../devices-sync/store.js";
import { Banner, Button } from "../ui/index.js";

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

/**
 * The newest host record as a sentence. Host faults are kind runtime_fault with the fault as the
 * reason (domain attention FAULT_SCOPES); a Mac's join request carries its own summary.
 */
export function hostSentence(record: AttentionRecord): string {
  const reason = record["reason"];
  const summary = String(record["summary"] ?? "").trim();
  if (reason === "host_unresponsive") return "The terminal host is not responding.";
  if (reason === "unmanaged") return "A terminal session is running that Kairos did not start. Inspect or end it from the CLI.";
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
  const [pending, setPending] = useState(false);
  const locked = useRef(false);
  const [error, setError] = useState<string | null>(null);
  const open = props.records.filter(OPEN_RECORD);
  if (open.length === 0) return null;
  const newest = open[open.length - 1]!;
  const id = String(newest["attention_id"]);
  const done = acked.has(id) || newest["acknowledged_at"] != null;
  const acknowledge = (record: AttentionRecord) => {
    if (locked.current) return;
    locked.current = true; setPending(true); setError(null);
    void runCommand({
      type: "attention.set",
      progressLabel: "Acknowledging…",
      call: (type, body) => props.bridge.ksp.call(type, body),
      body: (commandId) => ({ command_id: commandId, op: "acknowledge", attention_id: record["attention_id"] }),
      onPhase: (p) => {
        if (p.phase === "done") {
          locked.current = false; setPending(false);
          setAcked((s) => new Set(s).add(String(record["attention_id"])));
        } else if (p.phase === "failed") { locked.current = false; setPending(false); setError(p.message); }
        else if (p.phase === "review") setError("Needs a human");
      },
    }).catch((reason: unknown) => { locked.current = false; setPending(false); setError((reason as Error).message); });
  };
  return (
    <Banner tone="warning" title={hostDetail(newest)} actions={<>
      <Button size="sm" variant="secondary" disabled={pending || done} onClick={() => acknowledge(newest)}>{done ? "Acknowledged" : pending ? "Acknowledging…" : "Acknowledge"}</Button>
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
