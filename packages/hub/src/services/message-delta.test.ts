import { describe, expect, it } from "vitest";
import type { Message } from "@amoshydra/oktoso-contracts";
import { applyMessageDelta } from "@amoshydra/oktoso-client";
import { planMessageDelta } from "./message-delta";

function base(): Message {
  return {
    id: "msg_1",
    sessionRef: "test:ses_1",
    role: "assistant",
    createdAt: 100,
    streaming: true,
    parts: [
      { type: "reasoning", text: "Think" },
      { type: "text", text: "Hello" },
      {
        type: "tool",
        id: "call_1",
        name: "read",
        status: "running",
        input: { path: "src/a.ts" },
        output: "line one\n",
      },
      {
        type: "shell",
        id: "sh_1",
        command: "npm test",
        status: "running",
        background: false,
        output: "PASS a\n",
      },
    ],
  };
}

describe("planMessageDelta", () => {
  it("turns growing text and outputs into append ops", () => {
    const previous = base();
    const next = base();
    next.parts = [
      { type: "reasoning", text: "Thinking" },
      { type: "text", text: "Hello world" },
      {
        type: "tool",
        id: "call_1",
        name: "read",
        status: "completed",
        input: { path: "src/a.ts" },
        output: "line one\nline two\n",
      },
      {
        type: "shell",
        id: "sh_1",
        command: "npm test",
        status: "completed",
        background: false,
        exit: 0,
        output: "PASS a\nPASS b\n",
      },
    ];

    const result = planMessageDelta(previous, next);
    expect(result.kind).toBe("delta");
    if (result.kind !== "delta") return;
    expect(result.delta.ops).toEqual([
      { op: "append", index: 0, field: "text", offset: 5, value: "ing" },
      { op: "append", index: 1, field: "text", offset: 5, value: " world" },
      { op: "append", index: 2, field: "output", offset: 9, value: "line two\n" },
      { op: "patch", index: 2, patch: { status: "completed" } },
      { op: "append", index: 3, field: "output", offset: 7, value: "PASS b\n" },
      { op: "patch", index: 3, patch: { status: "completed", exit: 0 } },
    ]);
    expect(applyMessageDelta(previous, result.delta)).toEqual(next);
  });

  it("reports unchanged when nothing moved", () => {
    expect(planMessageDelta(base(), base())).toEqual({ kind: "unchanged" });
  });

  it("replaces a rewritten part and falls back to full on removed parts", () => {
    const previous = base();
    const rewritten = base();
    rewritten.parts = [
      { type: "reasoning", text: "Think" },
      { type: "text", text: "Rewritten" },
      ...base().parts.slice(2),
    ];
    const rewrite = planMessageDelta(previous, rewritten);
    expect(rewrite.kind).toBe("delta");
    if (rewrite.kind === "delta") {
      expect(rewrite.delta.ops).toContainEqual({
        op: "part",
        index: 1,
        part: { type: "text", text: "Rewritten" },
      });
      expect(applyMessageDelta(previous, rewrite.delta)).toEqual(rewritten);
    }

    const smaller = base();
    smaller.parts = smaller.parts.slice(0, 2);
    expect(planMessageDelta(previous, smaller)).toEqual({ kind: "full" });
  });

  it("carries usage and metadata changes in the delta", () => {
    const previous = base();
    const next = base();
    next.usage = { input: 100, output: 20 };
    next.metadata = { step: 2 };
    const result = planMessageDelta(previous, next);
    expect(result.kind).toBe("delta");
    if (result.kind !== "delta") return;
    expect(result.delta.usage).toEqual({ input: 100, output: 20 });
    expect(result.delta.metadata).toEqual({ step: 2 });
    expect(applyMessageDelta(previous, result.delta)).toEqual(next);
  });
});
