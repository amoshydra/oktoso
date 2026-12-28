import { describe, expect, it } from "vitest";
import {
  compactionPart,
  liveActivityStep,
  messageSegments,
  stepMetric,
  stepStatus,
  stepsFromMessages,
  stepsFromParts,
  subagentRef,
  toolKind,
} from "./activity";
import type { MessagePart } from "@amoshydra/oktoso-contracts";

function tool(
  name: string,
  extra: Partial<Extract<MessagePart, { type: "tool" }>> = {},
): Extract<MessagePart, { type: "tool" }> {
  return {
    type: "tool",
    id: `tool_${name}`,
    name,
    status: "completed",
    ...extra,
  };
}

describe("toolKind", () => {
  it("maps provider tool names to step families", () => {
    expect(toolKind("shell")).toBe("shell");
    expect(toolKind("bash")).toBe("shell");
    expect(toolKind("execute")).toBe("execute");
    expect(toolKind("read")).toBe("read");
    expect(toolKind("write")).toBe("write");
    expect(toolKind("apply_patch")).toBe("edit");
    expect(toolKind("grep")).toBe("search");
    expect(toolKind("glob")).toBe("search");
    expect(toolKind("webfetch")).toBe("fetch");
    expect(toolKind("websearch")).toBe("fetch");
    expect(toolKind("subagent")).toBe("subagent");
    expect(toolKind("task")).toBe("subagent");
    expect(toolKind("mystery")).toBe("other");
  });
});

describe("messageSegments", () => {
  it("keeps reasoning before the answer it produced", () => {
    const segments = messageSegments([
      { type: "reasoning", text: "thinking" },
      tool("shell"),
      { type: "text", text: "Done." },
    ]);
    expect(segments.map((segment) => segment.kind)).toEqual([
      "steps",
      "content",
    ]);
    expect(segments[0]?.parts).toHaveLength(2);
    expect(segments[1]?.parts).toEqual([{ type: "text", text: "Done." }]);
  });

  it("keeps text that precedes a tool call in front of it", () => {
    const segments = messageSegments([
      { type: "text", text: "Let me check." },
      tool("read"),
    ]);
    expect(segments.map((segment) => segment.kind)).toEqual([
      "content",
      "steps",
    ]);
  });

  it("groups consecutive runs and records the start index", () => {
    const segments = messageSegments([
      { type: "text", text: "One" },
      { type: "text", text: "Two" },
      { type: "reasoning", text: "think" },
      { type: "text", text: "Three" },
    ]);
    expect(segments).toEqual([
      {
        kind: "content",
        parts: [
          { type: "text", text: "One" },
          { type: "text", text: "Two" },
        ],
      },
      { kind: "steps", parts: [{ type: "reasoning", text: "think" }], start: 2 },
      { kind: "content", parts: [{ type: "text", text: "Three" }] },
    ]);
  });
});

describe("stepStatus", () => {
  it("normalizes provider statuses", () => {
    expect(stepStatus(tool("read"))).toBe("completed");
    expect(stepStatus(tool("read", { status: "running" }))).toBe("running");
    expect(stepStatus(tool("read", { status: "pending" }))).toBe("running");
    expect(stepStatus(tool("read", { status: "error" }))).toBe("error");
    expect(stepStatus(tool("read", { status: "failed" }))).toBe("error");
  });
});

describe("stepsFromParts", () => {
  it("turns reasoning into a step with a character metric", () => {
    const [step] = stepsFromParts([{ type: "reasoning", text: "x".repeat(1300) }]);
    expect(step).toMatchObject({
      kind: "think",
      label: "Reasoning",
      metric: "1.3k ch",
      status: "completed",
    });
    expect(step?.title).toBe("1,300 characters");
  });

  it("reads shell exit codes and signals", () => {
    const [step] = stepsFromParts([
      tool("shell", { metadata: { exit: 128 } }),
    ]);
    expect(step?.metric).toBe("exit 128");
    expect(step?.title).toBe("exit code 128");

    const [signalled] = stepsFromParts([
      tool("shell", { metadata: { signal: 9 } }),
    ]);
    expect(signalled?.metric).toBe("sig 9");
  });

  it("falls back to duration when a tool has no better number", () => {
    const [step] = stepsFromParts([
      tool("shell", { startedAt: 1000, completedAt: 1576 }),
    ]);
    expect(step?.metric).toBe("576 ms");
    expect(step?.title).toBe("576 ms");
  });

  it("reads search and glob counts", () => {
    const [matches] = stepsFromParts([tool("grep", { metadata: { matches: 49 } })]);
    expect(matches?.metric).toBe("49 hits");

    const [count] = stepsFromParts([tool("glob", { metadata: { count: 12 } })]);
    expect(count?.metric).toBe("12 files");
  });

  it("computes edit line deltas from the patch", () => {
    const [step] = stepsFromParts([
      tool("edit", {
        metadata: {
          files: [{ file: "a.ts", patch: "@@\n--- a\n+++ b\n-one\n+two\n+three" }],
        },
      }),
    ]);
    expect(step?.metric).toBe("+2 −1");
  });

  it("measures write bytes and read lines", () => {
    const [write] = stepsFromParts([tool("write", { input: { content: "abc" } })]);
    expect(write?.metric).toBe("3 B");

    const [read] = stepsFromParts([
      tool("read", { output: "one\ntwo\nthree" }),
    ]);
    expect(read?.metric).toBe("3 ln");
  });


  it("extracts the first image preview from an image-producing tool output", () => {
    const png =
      "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
    const [step] = stepsFromParts([
      tool("read", {
        input: { path: "assets/hero.png" },
        output: [
          { type: "text", text: "Image read successfully" },
          {
            type: "file",
            name: "assets/hero.png",
            mimeType: "image/png",
            url: png,
          },
          {
            type: "file",
            name: "assets/second.png",
            mimeType: "image/png",
            url: "data:image/png;base64,AAAA",
          },
        ],
      }),
    ]);
    expect(step?.preview).toEqual({
      url: png,
      name: "assets/hero.png",
      count: 2,
    });

    const [plain] = stepsFromParts([
      tool("read", { input: { path: "docs/brief.md" }, output: "one\ntwo" }),
    ]);
    expect(plain?.preview).toBeUndefined();
  });

  it("marks subagents as launched without trusting stale metadata", () => {
    const [step] = stepsFromParts([
      tool("subagent", {
        status: "completed",
        metadata: { sessionID: "ses_child", status: "running" },
      }),
    ]);
    // The child session's status decides liveness; the tool metadata keeps the
    // launch-time value forever, so it must not drive the tile.
    expect(step).toMatchObject({
      kind: "subagent",
      status: "completed",
      metric: "launched",
    });
    expect(step?.running).toBeUndefined();
  });

  it("builds the child session reference for a subagent", () => {
    const part = tool("subagent", {
      metadata: { sessionID: "ses_child" },
    }) as Extract<MessagePart, { type: "tool" }>;
    expect(subagentRef(part, "desktop-opencode")).toBe(
      "desktop-opencode:ses_child",
    );
    expect(subagentRef(part, undefined)).toBeUndefined();
  });

  it("keeps reading order across mixed parts", () => {
    const steps = stepsFromParts([
      { type: "reasoning", text: "thinking" },
      tool("read", { id: "r1" }),
      { type: "text", text: "not a step" },
      tool("shell", { id: "s1", metadata: { exit: 0 } }),
    ]);
    expect(steps.map((step) => step.kind)).toEqual(["think", "read", "shell"]);
  });
});

describe("live duration metrics", () => {
  it("marks a running duration fallback live and recomputes it", () => {
    const [step] = stepsFromParts([
      tool("shell", { status: "running", startedAt: 1_000 }),
    ]);
    expect(step?.liveMetric).toBe(true);

    const first = liveActivityStep(step!, 2_500);
    const later = liveActivityStep(step!, 4_500);
    expect(first.metric).toBe("1.5 s");
    expect(first.title).toBe("1,500 ms");
    expect(later.metric).toBe("3.5 s");
    expect(later.title).toBe("3,500 ms");
  });

  it("keeps count metrics static while a step runs", () => {
    const part = tool("read", {
      status: "running",
      startedAt: 1_000,
      output: "one\ntwo",
    });
    expect(stepMetric(part, "read", "running", 4_500)).toEqual({
      label: "2 ln",
      title: "2 lines",
    });

    const [step] = stepsFromParts([part]);
    expect(step?.liveMetric).toBeUndefined();
    expect(liveActivityStep(step!, 4_500)).toBe(step);
  });

  it("stops marking a completed duration as live", () => {
    const [step] = stepsFromParts([
      tool("shell", {
        status: "completed",
        startedAt: 1_000,
        completedAt: 4_576,
      }),
    ]);
    expect(step?.metric).toBe("3.6 s");
    expect(step?.liveMetric).toBeUndefined();
    expect(liveActivityStep(step!, 9_000)).toBe(step);
  });
});

describe("compactionPart", () => {
  it("finds the compaction part on a message", () => {
    const part = {
      type: "compaction" as const,
      reason: "auto",
      status: "completed",
      summary: "## Objective",
    };
    expect(
      compactionPart({ id: "m", sessionRef: "s", role: "system", parts: [part], createdAt: 0 }),
    ).toBe(part);
    expect(
      compactionPart({ id: "m", sessionRef: "s", role: "assistant", parts: [], createdAt: 0 }),
    ).toBeUndefined();
  });
});

describe("stepsFromParts cache", () => {
  it("reuses the step list for the same immutable parts and prefix", () => {
    const parts = [tool("read", { id: "r1", output: "one\ntwo" })];
    const first = stepsFromParts(parts, "m:");
    const second = stepsFromParts(parts, "m:");
    expect(second).toBe(first);
    const otherPrefix = stepsFromParts(parts, "n:");
    expect(otherPrefix).not.toBe(first);
    expect(otherPrefix[0]?.key).toBe("n:r1");
  });
});

describe("stepsFromMessages", () => {
  it("reuses steps for an unchanged message object", () => {
    const message = {
      id: "m",
      sessionRef: "s",
      role: "assistant" as const,
      createdAt: 0,
      parts: [tool("read", { id: "r1" })] as MessagePart[],
    };

    const first = stepsFromMessages([message]);
    const second = stepsFromMessages([message]);

    // Same messages, new array: the step objects are the cached ones.
    expect(second).not.toBe(first);
    expect(second[0]).toBe(first[0]);

    // A replaced message object is a different cache entry.
    const replaced = { ...message, parts: [tool("write", { id: "w1" })] };
    const third = stepsFromMessages([replaced]);
    expect(third[0]?.kind).toBe("write");
  });
});
