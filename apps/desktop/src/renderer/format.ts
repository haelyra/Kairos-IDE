// Display formats the renderer shares, so every screen writes an age or a size the same way.
import { formatAge } from "@kairos/domain/format-status";

/**
 * How long ago a time was, in the domain's age units: "just now" under 5 seconds, else "12 s ago",
 * "41 min ago", "3 h ago", "2 d ago". Null when the time is missing or unreadable.
 */
export function timeAgo(at: string | number | null | undefined, now: number): string | null {
  const t = typeof at === "string" ? Date.parse(at) : at ?? NaN;
  if (!Number.isFinite(t)) return null;
  const ms = Math.max(0, now - t);
  return ms < 5_000 ? "just now" : `${formatAge(ms)} ago`;
}

/** "1 task", "3 tasks"; `many` for an irregular plural ("2 conflict copies"). */
export const plural = (count: number, one: string, many = `${one}s`): string => `${count} ${count === 1 ? one : many}`;

/** "512 B", "2.0 KB", "3.0 MB"; "" when the size is unknown. */
export function formatBytes(size: number | null | undefined): string {
  if (size === null || size === undefined) return "";
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${(size / 1024).toFixed(1)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}
