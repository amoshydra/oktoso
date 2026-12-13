import { describe, expect, it } from "vitest";
import type { Session } from "@amoshydra/oktoso-contracts";
import {
  runningSubagents,
  sessionStatusDotClass,
  sessionStatusText,
} from "./session-status";

function session(
  status: Session["status"],
  runningSubagents?: number,
): Pick<Session, "status" | "runningSubagents"> {
  return runningSubagents === undefined
    ? { status }
    : { status, runningSubagents };
}

describe("session status presentation", () => {
  it("keeps the solid dot for a session running its own turn", () => {
    expect(sessionStatusDotClass(session("running"))).toBe(
      "session-status-dot running",
    );
    expect(sessionStatusText(session("running"))).toBe("running");
  });

  it("hollows the dot when subagents carry the run", () => {
    expect(sessionStatusDotClass(session("running", 3))).toBe(
      "session-status-dot running delegated",
    );
    expect(sessionStatusText(session("running", 3))).toBe(
      "running in 3 subagents",
    );
  });

  it("uses the singular for one running subagent", () => {
    expect(sessionStatusText(session("running", 1))).toBe(
      "running in 1 subagent",
    );
  });

  it("ignores a stale count on a non-running row", () => {
    expect(runningSubagents(session("error", 2))).toBe(0);
    expect(sessionStatusDotClass(session("error", 2))).toBe(
      "session-status-dot error",
    );
    expect(sessionStatusText(session("error", 2))).toBe("error");
  });

  it("treats a zero count as a normal running row", () => {
    expect(sessionStatusDotClass(session("running", 0))).toBe(
      "session-status-dot running",
    );
    expect(sessionStatusText(session("running", 0))).toBe("running");
  });

  it("keeps idle and offline dots plain", () => {
    expect(sessionStatusDotClass(session("idle"))).toBe(
      "session-status-dot idle",
    );
    expect(sessionStatusDotClass(session("offline"))).toBe(
      "session-status-dot offline",
    );
  });
});
