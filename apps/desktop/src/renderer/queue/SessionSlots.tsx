// KAI-166: this computer's agent session slots in the queue. On 2026-12-07 its terminal host sat at 64
// of 64 and a new launch failed with an opaque E_LIMIT_SESSIONS. The header shows "Agents N/M" and,
// from 8 slots left, a banner says what happens at the cap. KAI-178: the cap follows the computer's
// memory or Settings › Maximum agents. KAI-308: the text names the computer, because an agent launched
// for a cluster node takes a slot here too.
// The count comes from ListModel (capacity.get, read on session start and end), never polling.
import type { HostSlots } from "../load.js";
import { Banner } from "../ui/index.js";
import { remoteHost } from "@kairos/domain/host";

/** From this many free slots or fewer, the count turns amber and the banner shows. */
export const SLOTS_WARN_MARGIN = 8;

export type SlotsTone = "ok" | "warn" | "full";

export function slotsTone(slots: HostSlots): SlotsTone {
  if (slots.used >= slots.max) return "full";
  return slots.max - slots.used <= SLOTS_WARN_MARGIN ? "warn" : "ok";
}

/** What makes room: raising the cap is offered only when the running host would take more. */
function remedy(slots: HostSlots): string {
  const raise = slots.hostMax !== undefined && slots.max < slots.hostMax;
  return raise ? "raise Maximum agents, or turn on Suspend idle agents in Settings" : "or turn on Suspend idle agents in Settings";
}

/** The banner text, or null while there is room. */
export function slotsWarning(slots: HostSlots): string | null {
  const tone = slotsTone(slots);
  if (tone === "full") return `All ${slots.max} agent slots on this ${remoteHost()} are in use. End an agent to start a new one, ${remedy(slots)}.`;
  if (tone === "warn") {
    const left = slots.max - slots.used;
    return `${left} of ${slots.max} agent slots left on this ${remoteHost()}. End agents you no longer need, ${remedy(slots)}.`;

  }
  return null;
}

export function SlotCount(props: { slots: HostSlots | null | undefined }) {
  if (!props.slots) return null;
  const { used, max, memoryStrained } = props.slots;
  const tone = slotsTone(props.slots);
  const title = tone === "full"
    ? `Every agent session slot on this ${remoteHost()} is taken (${used} of ${max}). New agents cannot start until one ends.`
    : `${used} of ${max} agent session slots in use on this ${remoteHost()}. Agents launched for a cluster node count here too.`;
  const memory = memoryStrained === true ? ` Memory is under pressure, so more agents may slow this ${remoteHost()} down.` : "";
  return <span className={`fq-slots tone-${tone === "ok" && memoryStrained === true ? "warn" : tone}`} title={title + memory} aria-label={`Agents ${used} of ${max}`}>Agents {used}/{max}</span>;
}

export function SlotsBanner(props: { slots: HostSlots | null | undefined }) {
  if (!props.slots) return null;
  const text = slotsWarning(props.slots);
  if (text === null) return null;
  // A full host is a limit, not a failure: warning at both levels; the text says which.
  return <Banner role="status" tone="warning">{text}</Banner>;
}
