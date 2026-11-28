import type { AssistantTurn } from "@amoshydra/oktoso-contracts";

export function startOfDay(ts: number): number {
  const date = new Date(ts);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

export function timeLabel(ts: number): string {
  return new Date(ts).toLocaleTimeString(undefined, {
    hour: "2-digit",
    minute: "2-digit",
  });
}

/**
 * The first and last clock time of an activity group.
 *
 * A same-minute range collapses to one time. A range that crosses midnight
 * carries the date on both ends so the reader never has to guess the day.
 */
export function activityTimeLabel(start: number, end?: number): string {
  if (end === undefined || end <= start) return timeLabel(start);
  const first = timeLabel(start);
  const last = timeLabel(end);
  if (first === last) return first;
  if (startOfDay(start) === startOfDay(end)) {
    return `${first} – ${last}`;
  }
  const date = (ts: number) =>
    new Date(ts).toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
    });
  return `${date(start)} ${first} – ${date(end)} ${last}`;
}

export function dayLabel(ts: number): string {
  const day = startOfDay(ts);
  const today = startOfDay(Date.now());
  if (day === today) return "Today";
  const yesterday = new Date(today);
  yesterday.setDate(yesterday.getDate() - 1);
  if (day === yesterday.getTime()) return "Yesterday";
  return new Date(ts).toLocaleDateString(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
  });
}

/** The session's last activity, not the answer time. */
export function asOfLabel(ts: number): string {
  if (startOfDay(ts) === startOfDay(Date.now())) return timeLabel(ts);
  return `${new Date(ts).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  })} ${timeLabel(ts)}`;
}

/**
 * A compaction is dated, not timed: only one from today earns a clock time.
 * Same branch as the session stamp so the two clauses read alike.
 */
export function historyLabel(ts: number): string {
  if (startOfDay(ts) === startOfDay(Date.now())) return timeLabel(ts);
  return new Date(ts).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
  });
}

/** One evidence line: what the answer read, and how stale it is. */
export function turnMetaParts(turn: AssistantTurn): string[] {
  const parts: string[] = [];
  if (turn.context) {
    const {
      scope,
      messages,
      sessions,
      running,
      omitted,
      attention,
      asOf,
      failures,
      historyAt,
      search,
      toolCalls,
    } = turn.context;
    if (scope === "global") {
      if (attention !== undefined && attention > 0) {
        parts.push(
          `${attention} attention ${attention === 1 ? "item" : "items"}`,
        );
      }
      if (running !== undefined && running > 0) {
        parts.push(`${running} running`);
      }
      if (messages !== undefined && messages > 0) {
        parts.push(`Read ${messages} ${messages === 1 ? "turn" : "turns"}`);
      }
    } else if (sessions !== undefined) {
      parts.push(`Read ${sessions} ${sessions === 1 ? "session" : "sessions"}`);
    } else if (messages !== undefined && messages > 0) {
      parts.push(`Read ${messages} ${messages === 1 ? "turn" : "turns"}`);
    }
    if (toolCalls !== undefined && toolCalls > 0) {
      parts.push(`${toolCalls} tool ${toolCalls === 1 ? "call" : "calls"}`);
    }
    if (omitted !== undefined && omitted > 0) {
      parts.push(`${omitted} older omitted`);
    }
    if (failures !== undefined && failures > 0) {
      parts.push(`${failures} ${failures === 1 ? "failure" : "failures"}`);
    }
    if (search !== undefined && search > 0) {
      parts.push(`${search} search ${search === 1 ? "hit" : "hits"}`);
    }
    if (asOf !== undefined) {
      parts.push(`session as of ${asOfLabel(asOf)}`);
    }
    if (historyAt !== undefined) {
      parts.push(`history ${historyLabel(historyAt)}`);
    }
    if (scope !== "global" && attention !== undefined && attention > 0) {
      parts.push(`${attention} attention ${attention === 1 ? "item" : "items"}`);
    }
  }
  if (turn.usage) {
    parts.push(
      `${turn.usage.promptTokens} in · ${turn.usage.completionTokens} out`,
    );
  }
  return parts;
}
