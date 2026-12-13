import type { Session } from "@amoshydra/oktoso-contracts";

type StatusFields = Pick<Session, "status" | "runningSubagents">;

/** Running subagents that put this row in the delegated-running state. */
export function runningSubagents(session: StatusFields): number {
  return session.status === "running"
    ? Math.max(0, session.runningSubagents ?? 0)
    : 0;
}

/**
 * The status dot's classes. A session running through a descendant gets the
 * hollow mark; a session running its own turn keeps the solid dot. A blocking
 * prompt renders a separate question glyph from the row.
 */
export function sessionStatusDotClass(session: StatusFields): string {
  return `session-status-dot ${session.status}${
    runningSubagents(session) > 0 ? " delegated" : ""
  }`;
}

/**
 * The status word used in accessible names. The shape is only a visual
 * shortcut; this string carries the real family state.
 */
export function sessionStatusText(session: StatusFields): string {
  const below = runningSubagents(session);
  if (below === 0) return session.status;
  return below === 1
    ? "running in 1 subagent"
    : `running in ${below} subagents`;
}
