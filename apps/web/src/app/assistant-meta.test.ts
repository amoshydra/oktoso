import { describe, expect, it } from "vitest";
import type { AssistantTurn } from "@amoshydra/oktoso-contracts";
import {
  activityTimeLabel,
  historyLabel,
  timeLabel,
  turnMetaParts,
} from "./assistant-meta";

function turn(context: AssistantTurn["context"]): AssistantTurn {
  return {
    id: "atn_1",
    threadId: "ath_1",
    role: "assistant",
    text: "answer",
    createdAt: Date.now(),
    context,
  };
}

describe("assistant evidence line", () => {
  it("places the history clause after the session stamp", () => {
    const asOf = Date.now() - 2 * 60_000;
    const historyAt = Date.now() - 7 * 86_400_000;
    const parts = turnMetaParts(
      turn({ messages: 4, omitted: 0, failures: 1, asOf, historyAt }),
    );

    const session = parts.findIndex((part) => part.startsWith("session as of "));
    const history = parts.findIndex((part) => part.startsWith("history "));
    expect(session).toBeGreaterThanOrEqual(0);
    expect(history).toBe(session + 1);
    expect(parts[history]).toBe(`history ${historyLabel(historyAt)}`);
  });

  it("counts session summaries for project and global scopes", () => {
    const parts = turnMetaParts(
      turn({
        scope: "project",
        sessions: 12,
        omitted: 7,
        asOf: Date.now(),
        attention: 1,
      }),
    );
    expect(parts[0]).toBe("Read 12 sessions");
    expect(parts).toContain("7 older omitted");
    expect(parts).toContain("1 attention item");
  });

  it("reports cross-session search hits", () => {
    const parts = turnMetaParts(
      turn({ messages: 2, search: 3, asOf: Date.now() }),
    );
    expect(parts).toContain("3 search hits");
  });

  it("reports inbox and running counts for the global scope", () => {
    const parts = turnMetaParts(
      turn({ scope: "global", attention: 2, running: 1, asOf: Date.now() }),
    );
    expect(parts[0]).toBe("2 attention items");
    expect(parts).toContain("1 running");
    expect(parts.some((part) => part.startsWith("Read "))).toBe(false);
  });

  it("dates an older compaction and only times a same-day one", () => {
    const older = Date.now() - 7 * 86_400_000;
    expect(historyLabel(older)).toBe(
      new Date(older).toLocaleDateString(undefined, {
        month: "short",
        day: "numeric",
      }),
    );
    expect(historyLabel(older)).not.toBe(timeLabel(older));
    expect(historyLabel(Date.now())).toBe(timeLabel(Date.now()));
  });

  it("omits the clause when the answer used no compaction", () => {
    const parts = turnMetaParts(turn({ messages: 2, asOf: Date.now() }));
    expect(parts.some((part) => part.startsWith("history "))).toBe(false);
  });
});

describe("activity time range", () => {
  it("shows the first and last time on the same day", () => {
    const start = new Date(2026, 10, 28, 7, 13).getTime();
    const end = new Date(2026, 10, 28, 7, 18).getTime();
    expect(activityTimeLabel(start, end)).toBe(
      `${timeLabel(start)} – ${timeLabel(end)}`,
    );
  });

  it("collapses a same-minute range and a missing end", () => {
    const start = new Date(2026, 10, 28, 7, 13).getTime();
    const end = new Date(2026, 10, 28, 7, 13, 40).getTime();
    expect(activityTimeLabel(start, end)).toBe(timeLabel(start));
    expect(activityTimeLabel(start)).toBe(timeLabel(start));
  });

  it("adds dates when the range crosses midnight", () => {
    const start = new Date(2026, 10, 27, 23, 58).getTime();
    const end = new Date(2026, 10, 28, 0, 4).getTime();
    const label = activityTimeLabel(start, end);
    expect(label).toContain("Nov 27");
    expect(label).toContain("Nov 28");
    expect(label).toContain(timeLabel(start));
    expect(label).toContain(timeLabel(end));
  });
});
