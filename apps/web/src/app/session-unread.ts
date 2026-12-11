import type { Session } from "@amoshydra/oktoso-contracts";

/**
 * A subagent is implementation detail for its parent task. Even if a provider
 * reports one as unread, the UI must never present it as user unread.
 */
export function isSessionUnread(
  session: Pick<Session, "parentRef" | "unread"> & {
    workspace?: Session["workspace"];
  },
): boolean {
  if (session.workspace?.state === "archived") return false;
  return Boolean(session.unread && !session.parentRef);
}
