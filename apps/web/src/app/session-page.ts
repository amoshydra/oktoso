import type { Session } from "@amoshydra/oktoso-contracts";

/** The rows on screen and the cursor that fetches the page after them. */
export interface SessionListPage {
  sessions: Session[];
  cursor: string | null;
}

/**
 * Fold a freshly fetched first page into the rows already on screen.
 *
 * The first paint and a silent revalidation both request page 1. Merging, not
 * replacing, keeps the deeper pages the reader already loaded, so "Load more"
 * does not collapse under them. The server lists newest first, so the refreshed
 * page leads, the older rows follow, and a ref appears once.
 *
 * The cursor never moves back towards page 1: if any deeper page was loaded, or
 * the list already reached the end, the existing cursor wins. Only a list that
 * is still exactly one page long can adopt the page's new cursor.
 */
export function mergeSessionPage(
  current: SessionListPage,
  page: SessionListPage,
): SessionListPage {
  // A page with no next cursor is the whole list. It is authoritative: a row
  // missing from it was archived or deleted, not merely pushed to page two.
  if (page.cursor === null) return page;
  const seen = new Set(page.sessions.map((session) => session.ref));
  const deeper =
    current.cursor !== null || current.sessions.length > page.sessions.length;
  return {
    sessions: [
      ...page.sessions,
      ...current.sessions.filter((session) => !seen.has(session.ref)),
    ],
    cursor: deeper ? current.cursor : page.cursor,
  };
}
