import type { Session } from "@amoshydra/oktoso-contracts";
import {
  readSessionCache,
  readSessionsCache,
  writeSessionCache,
  writeSessionsCache,
} from "./offline-cache";
import { updateRouteCache } from "./route-cache";

interface SessionsListCache {
  sessions: Session[];
  cursor: string | null;
}

function markRead(sessions: Session[], ref: string): Session[] | undefined {
  if (!sessions.some((session) => session.ref === ref && session.unread)) {
    return undefined;
  }
  return sessions.map((session) =>
    session.ref === ref && session.unread
      ? { ...session, unread: false }
      : session,
  );
}

/**
 * Opening a session marks it read on the hub, but older cached session lists
 * only revalidate page 1. Patch the cached header, offline page, and route list
 * so a row loaded from a deeper page clears immediately on return.
 */
export function markSessionReadInClientCaches(ref: string): void {
  const cached = readSessionCache(ref);
  if (cached?.unread) writeSessionCache({ ...cached, unread: false });

  const list = readSessionsCache();
  if (list) {
    const sessions = markRead(list.sessions, ref);
    if (sessions) writeSessionsCache({ sessions, cursor: list.cursor });
  }

  updateRouteCache<SessionsListCache>(
    "/sessions",
    "sessions-list",
    (current) => {
      const sessions = markRead(current.sessions, ref);
      return sessions ? { ...current, sessions } : current;
    },
  );
}
