import type { Session } from "@amoshydra/oktoso-contracts";

/**
 * A subagent is implementation detail for its parent task. Even if a provider
 * reports one as unread, the UI must never present it as user unread.
 */
export function isSessionUnread(
  session: Pick<Session, "parentRef" | "unread">,
): boolean {
  return Boolean(session.unread && !session.parentRef);
}
