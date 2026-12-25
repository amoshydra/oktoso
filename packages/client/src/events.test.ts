import { describe, expect, it } from "vitest";
import type { Message } from "@amoshydra/oktoso-contracts";
import { applyMessageDelta, messageDeltaFromHubEvent } from "./events";

function message(): Message {
  return {
    id: "msg_1",
    sessionRef: "test:ses_1",
    role: "assistant",
    createdAt: 100,
    streaming: true,
    parts: [{ type: "text", text: "Hello" }],
  };
}

describe("applyMessageDelta", () => {
  it("appends text and applies patches", () => {
    const next = applyMessageDelta(message(), {
      messageID: "msg_1",
      streaming: true,
      ops: [
        { op: "append", index: 0, field: "text", offset: 5, value: " world" },
      ],
    });
    expect(next.parts).toEqual([{ type: "text", text: "Hello world" }]);
  });

  it("ignores an append that was already applied (replay)", () => {
    const current = message();
    current.parts = [{ type: "text", text: "Hello world" }];
    const next = applyMessageDelta(current, {
      messageID: "msg_1",
      streaming: true,
      ops: [
        { op: "append", index: 0, field: "text", offset: 5, value: " world" },
      ],
    });
    expect(next.parts).toEqual([{ type: "text", text: "Hello world" }]);
  });

  it("completes an append when a refresh snapshot is ahead of the delta baseline", () => {
    const current = message();
    current.parts = [{ type: "text", text: "Hello world" }];
    const next = applyMessageDelta(current, {
      messageID: "msg_1",
      streaming: true,
      ops: [
        { op: "append", index: 0, field: "text", offset: 5, value: " world!" },
      ],
    });
    expect(next.parts).toEqual([{ type: "text", text: "Hello world!" }]);
  });

  it("ignores an append whose overlap does not match the refreshed text", () => {
    const current = message();
    current.parts = [{ type: "text", text: "Hello there" }];
    const next = applyMessageDelta(current, {
      messageID: "msg_1",
      streaming: true,
      ops: [
        { op: "append", index: 0, field: "text", offset: 5, value: " world" },
      ],
    });
    expect(next.parts).toEqual([{ type: "text", text: "Hello there" }]);
  });

  it("extracts deltas only from message.delta events", () => {
    const event = {
      seq: 1,
      type: "message.delta" as const,
      data: { messageID: "msg_1", ops: [] },
      at: 1,
    };
    expect(messageDeltaFromHubEvent(event)).toEqual({
      messageID: "msg_1",
      ops: [],
    });
    expect(
      messageDeltaFromHubEvent({ ...event, type: "message.updated" }),
    ).toBeUndefined();
  });
});
