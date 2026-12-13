import { describe, expect, it } from "vitest";
import { artifactPathsFromMessages } from "@amoshydra/oktoso-contracts";
import type { Message, MessagePart } from "@amoshydra/oktoso-contracts";
import {
  artifactPathsIncremental,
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
