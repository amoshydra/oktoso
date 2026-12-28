import { describe, expect, it } from "vitest";
import type { Message, MessagePart } from "@amoshydra/oktoso-contracts";
import {
  activityStepsFor,
  groupTranscript,
  mergePendingMessages,
  mergeQueuedNotices,
} from "./TranscriptViews";

function activityMessage(
  id: string,
  output: MessagePart,
): Message {
  return {
    id,
    sessionRef: "provider.test:ses_demo",
    role: "assistant",
    createdAt: 1_700_000_000_000,
    parts: [output],
  };
}

describe("groupTranscript", () => {
  it("defers activity step derivation until the row is mounted", () => {
    let outputReads = 0;
    const toolPart = {
      type: "tool" as const,
      id: "call_1",
      name: "read",
      status: "completed" as const,
      input: { path: "src/a.ts" },
    } as Extract<MessagePart, { type: "tool" }>;
    Object.defineProperty(toolPart, "output", {
      enumerable: true,
      get() {
        outputReads += 1;
        return "one\ntwo";
      },
    });

    const items = groupTranscript([activityMessage("m1", toolPart)]);
    const item = items.find((entry) => entry.kind === "activity");
    expect(item?.kind).toBe("activity");
    if (!item || item.kind !== "activity") throw new Error("missing activity");
    expect("steps" in item).toBe(false);
    expect(outputReads).toBe(0);

    const steps = activityStepsFor(item);
    expect(steps.map((step) => step.kind)).toEqual(["read"]);
    expect(outputReads).toBeGreaterThan(0);
    expect(activityStepsFor(item)).toBe(steps);
  });

  it("groups a synthetic system message as its own transcript row", () => {
    const message: Message = {
      id: "msg_synthetic",
      sessionRef: "provider.test:ses_demo",
      role: "system",
      createdAt: 1_700_000_000_000,
      parts: [
        {
          type: "synthetic",
          description: "Handoff reply from demo",
          text: "Done.",
          metadata: { handoffID: "hnd_test" },
        },
      ],
    };
    const items = groupTranscript([message]);
    const item = items.find((entry) => entry.kind === "synthetic");
    expect(item).toMatchObject({
      kind: "synthetic",
      key: "synthetic:msg_synthetic",
      message: { id: "msg_synthetic" },
    });
  });

  it("merges queued synthetic inbox notices by time and skips delivered ids", () => {
    const delivered: Message = {
      id: "msg_delivered",
      sessionRef: "provider.test:ses_demo",
      role: "system",
      createdAt: 1_000,
      parts: [{ type: "synthetic", text: "old" }],
    };
    const queued: Message = {
      id: "msg_queued",
      sessionRef: "provider.test:ses_demo",
      role: "system",
      createdAt: 2_000,
      parts: [{ type: "synthetic", text: "queued", metadata: { queued: true } }],
    };
    const duplicate: Message = {
      ...delivered,
      parts: [{ type: "synthetic", text: "duplicate" }],
    };
    const merged = mergeQueuedNotices([delivered], [queued, duplicate]);
    expect(merged.map((message) => message.id)).toEqual([
      "msg_delivered",
      "msg_queued",
    ]);
  });

  it("merges pending steered user rows by time and skips delivered ids", () => {
    const delivered: Message = {
      id: "msg_delivered",
      sessionRef: "provider.test:ses_demo",
      role: "user",
      createdAt: 1_000,
      parts: [{ type: "text", text: "already here" }],
    };
    const pending: Message = {
      id: "msg_pending",
      sessionRef: "provider.test:ses_demo",
      role: "user",
      createdAt: 3_000,
      parts: [{ type: "text", text: "waiting for step" }],
    };
    const later: Message = {
      id: "msg_later",
      sessionRef: "provider.test:ses_demo",
      role: "assistant",
      createdAt: 4_000,
      parts: [{ type: "text", text: "reply" }],
    };
    const duplicate: Message = {
      ...pending,
      parts: [{ type: "text", text: "duplicate" }],
    };

    const merged = mergePendingMessages([delivered, later], [pending, duplicate]);

    expect(merged.map((message) => message.id)).toEqual([
      "msg_delivered",
      "msg_pending",
      "msg_later",
    ]);
  });
});
