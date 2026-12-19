import { describe, expect, it } from "vitest";
import { artifactPathsFromMessages } from "@amoshydra/oktoso-contracts";
import type { Message, MessagePart } from "@amoshydra/oktoso-contracts";
import {
  artifactPathsIncremental,
  createTranscriptDerivationsTracker,
  subagentRefsIncremental,
} from "./transcript-derivations";

function tool(
  name: string,
  input: Record<string, unknown>,
  extra: Partial<Extract<MessagePart, { type: "tool" }>> = {},
): Extract<MessagePart, { type: "tool" }> {
  return {
    type: "tool",
    id: `tool_${name}`,
    name,
    status: "completed",
    input,
    ...extra,
  };
}

function message(id: string, parts: MessagePart[]): Message {
  return {
    id,
    sessionRef: "provider.test:ses_demo",
    role: "assistant",
    createdAt: 1_700_000_000_000,
    parts,
  } as Message;
}

describe("artifactPathsIncremental", () => {
  it("matches the whole-transcript derivation", () => {
    const messages = [
      message("a", [tool("read", { path: "src/a.ts" }), tool("bash", { command: "ls" })]),
      message("b", [tool("edit", { filePath: "/repo/src/b.ts" })]),
      message("c", [tool("write", { file: "docs/c.md" })]),
    ];

    expect(artifactPathsIncremental(messages, "/repo").sort()).toEqual(
      artifactPathsFromMessages(messages, "/repo").sort(),
    );
  });

  it("keeps paths per message across repeated calls", () => {
    const first = message("a", [tool("read", { path: "src/a.ts" })]);
    const messages = [first];

    expect(artifactPathsIncremental(messages, "/repo")).toEqual(["/repo/src/a.ts"]);
    // Same array, same objects: hit the per-message cache.
    expect(artifactPathsIncremental(messages, "/repo")).toEqual(["/repo/src/a.ts"]);

    const updated = message("a", [tool("read", { path: "src/a.ts" }), tool("write", { path: "src/b.ts" })]);
    expect(artifactPathsIncremental([updated], "/repo").sort()).toEqual([
      "/repo/src/a.ts",
      "/repo/src/b.ts",
    ]);
  });

  it("resolves against the directory it is given", () => {
    const messages = [message("a", [tool("read", { path: "src/a.ts" })])];
    expect(artifactPathsIncremental(messages, "/repo")).toEqual(["/repo/src/a.ts"]);
    expect(artifactPathsIncremental(messages, "/other")).toEqual(["/other/src/a.ts"]);
  });
});

describe("subagentRefsIncremental", () => {
  it("collects subagent session refs, sorted and unique", () => {
    const messages = [
      message("a", [
        tool("task", {}, { metadata: { sessionID: "ses_2" } }),
        tool("read", { path: "src/a.ts" }),
      ]),
      message("b", [
        tool("subagent", {}, { metadata: { sessionID: "ses_1" } }),
        tool("task", {}, { metadata: { sessionID: "ses_2" } }),
      ]),
    ];

    expect(subagentRefsIncremental(messages, "provider.test")).toEqual([
      "provider.test:ses_1",
      "provider.test:ses_2",
    ]);
  });

  it("returns nothing without a provider id", () => {
    const messages = [
      message("a", [tool("task", {}, { metadata: { sessionID: "ses_1" } })]),
    ];
    expect(subagentRefsIncremental(messages, undefined)).toEqual([]);
  });
});

describe("createTranscriptDerivationsTracker", () => {
  it("keeps artifact paths and subagent refs content-stable across text updates", () => {
    const tracker = createTranscriptDerivationsTracker();
    const base = [
      message("a", [
        tool("read", { path: "src/a.ts" }),
        tool("task", {}, { metadata: { sessionID: "ses_1" } }),
      ]),
    ];
    const paths = tracker.artifactPaths(base, "/repo");
    const refs = tracker.subagentRefs(base, "provider.test");
    expect(paths).toEqual(["/repo/src/a.ts"]);
    expect(refs).toEqual(["provider.test:ses_1"]);

    const streaming = [...base, message("b", [{ type: "text", text: "partial" }])];
    expect(tracker.artifactPaths(streaming, "/repo")).toBe(paths);
    expect(tracker.subagentRefs(streaming, "provider.test")).toBe(refs);

    const streamedAgain = [...base, message("b", [{ type: "text", text: "done" }])];
    expect(tracker.artifactPaths(streamedAgain, "/repo")).toBe(paths);
    expect(tracker.subagentRefs(streamedAgain, "provider.test")).toBe(refs);
  });

  it("updates incrementally for prepends, additions, removals, and directory changes", () => {
    const tracker = createTranscriptDerivationsTracker();
    const latest = [
      message("c", [
        tool("write", { file: "docs/c.md" }),
        tool("subagent", {}, { metadata: { sessionID: "ses_2" } }),
      ]),
    ];
    expect(tracker.artifactPaths(latest, "/repo")).toEqual(["/repo/docs/c.md"]);
    expect(tracker.subagentRefs(latest, "provider.test")).toEqual([
      "provider.test:ses_2",
    ]);

    const older = [
      message("a", [tool("read", { path: "src/a.ts" })]),
      message("b", [tool("task", {}, { metadata: { sessionID: "ses_1" } })]),
    ];
    const prepended = [...older, ...latest];
    expect(tracker.artifactPaths(prepended, "/repo").sort()).toEqual(
      artifactPathsIncremental(prepended, "/repo").sort(),
    );
    expect(tracker.subagentRefs(prepended, "provider.test")).toEqual(
      subagentRefsIncremental(prepended, "provider.test"),
    );

    const edited = [
      older[0]!,
      older[1]!,
      message("c", [
        tool("write", { file: "docs/c.md" }),
        tool("edit", { path: "src/d.ts" }),
        tool("subagent", {}, { metadata: { sessionID: "ses_3" } }),
      ]),
    ];
    const editedPaths = tracker.artifactPaths(edited, "/repo");
    expect(editedPaths.sort()).toEqual(
      artifactPathsIncremental(edited, "/repo").sort(),
    );
    expect(tracker.subagentRefs(edited, "provider.test")).toEqual(
      subagentRefsIncremental(edited, "provider.test"),
    );
    const trimmed = edited.slice(1);
    expect(tracker.artifactPaths(trimmed, "/repo").sort()).toEqual(
      artifactPathsIncremental(trimmed, "/repo").sort(),
    );
    expect(tracker.artifactPaths(trimmed, "/other").sort()).toEqual(
      artifactPathsIncremental(trimmed, "/other").sort(),
    );
  });
});
