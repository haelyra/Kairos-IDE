// The installed app keeps talking to the running Kairos service until the next service install,
// so a request the app knows can be one the service (E_UNKNOWN_TYPE) or this app's relay
// (E_IPC_DENIED, "not on the desktop allowlist") does not have yet. Views show a quiet
// "needs the updated Kairos service" note for it instead of an error.
const MISSING = /E_UNKNOWN_TYPE|E_IPC_DENIED|not on the desktop allowlist/;

/** True when a failure (an error, or its code or message as a string) means the service does not have this request yet. */
export function isMissingService(error: unknown): boolean {
  if (typeof error === "string") return MISSING.test(error);
  const e = error as { code?: unknown; message?: unknown } | null;
  return (typeof e?.code === "string" && MISSING.test(e.code)) || (typeof e?.message === "string" && MISSING.test(e.message));
}
