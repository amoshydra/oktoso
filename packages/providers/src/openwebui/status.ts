import type { SessionStatus } from "@amoshydra/oktoso-contracts";

/**
 * A run that has not touched the chat for this long is treated as stuck.
 * Open WebUI can leave `active` or an unfinished assistant message behind
 * after the task dies; without a staleness rule the composer stays in Steer
 * mode forever. Matches the OpenCode adapter's window.
 */
export const STALE_OPENWEBUI_RUNNING_MS = 30 * 60_000;

/**
 * The one status derivation for both the chat list and a chat detail.
 *
 * The two Open WebUI endpoints expose different fields: the list has `active`,
 * the detail has the current branch. Neither is complete. The list therefore
 * uses `active`, the detail uses the last message, and a sticky error keeps a
 * failure visible on list rows that were never fetched in detail.
 */
export function openWebUIStatus(input: {
  last?: { role?: string; done?: boolean; error?: unknown } | undefined;
  active?: boolean;
  /** Chat revision in milliseconds, used to expire a stuck run. */
  updatedAt?: number;
  now?: number;
}): SessionStatus {
  if (input.last?.error) return "error";
  const unfinished =
    input.last?.role === "assistant" && input.last.done === false;
  if (!unfinished && input.active !== true) return "idle";
  const now = input.now ?? Date.now();
  if (
    input.updatedAt !== undefined &&
    now - input.updatedAt > STALE_OPENWEBUI_RUNNING_MS
  ) {
    return "idle";
  }
  return "running";
}

/**
 * Unread is only available on the list summary. A detail read must not invent
 * it: no known summary means the hub read marker is authoritative.
 */
export function isOpenWebUIUnread(
  summary:
    | { last_read_at?: number | null; updated_at?: number }
    | undefined,
): boolean {
  return Boolean(
    summary && (summary.last_read_at ?? 0) < (summary.updated_at ?? 0),
  );
}
