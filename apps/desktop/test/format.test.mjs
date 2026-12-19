// The renderer's shared display formats: one way to write an age and a size.
import assert from "node:assert/strict";
import { test } from "node:test";
import { formatBytes, timeAgo } from "../dist/renderer/format.js";

test("timeAgo writes an age in the domain's units, from an ISO time or epoch milliseconds", () => {
  const now = Date.parse("2026-12-11T12:00:00Z");
  assert.equal(timeAgo(null, now), null);
  assert.equal(timeAgo(undefined, now), null);
  assert.equal(timeAgo("", now), null);
  assert.equal(timeAgo(now - 3_000, now), "just now");
  assert.equal(timeAgo(now + 60_000, now), "just now", "a clock ahead of this one is not a negative age");
  assert.equal(timeAgo(now - 42_000, now), "42 s ago");
  assert.equal(timeAgo("2026-12-11T11:15:00Z", now), "45 min ago");
  assert.equal(timeAgo("2026-12-10T12:00:00Z", now), "24 h ago");
  assert.equal(timeAgo("2026-12-08T12:00:00Z", now), "3 d ago");
});

test("formatBytes writes B, KB, and MB, and nothing for an unknown size", () => {
  assert.deepEqual([formatBytes(512), formatBytes(2048), formatBytes(3 * 1024 * 1024)], ["512 B", "2.0 KB", "3.0 MB"]);
  assert.equal(formatBytes(null), "");
  assert.equal(formatBytes(undefined), "");
});
