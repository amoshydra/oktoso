import { describe, expect, it } from "vitest";
import type { Message } from "@amoshydra/oktoso-contracts";
import { buildChat } from "./chat-model";
import { newerSpeechAfter, speechQueueFromPosition } from "./speech";

function message(
  id: string,
  role: Message["role"],
  text: string,
  createdAt: number,
  streaming = false,
): Message {
  return {
    id,
    role,
    parts: [{ type: "text", text }],
    createdAt,
    streaming,
  } as Message;
}

const messages: Message[] = [
  message("u1", "user", "First prompt", 1),
  message("a1", "assistant", "First reply", 2),
  message("u2", "user", "Second prompt", 3),
  message("a2", "assistant", "Second reply", 4),
  message("a3", "assistant", "Third reply", 5),
];
const build = buildChat(messages);

function start(id: string): number {
  const at = build.messageStarts[id];
  if (at === undefined) throw new Error(`missing ${id}`);
  return at;
}

describe("G2 speech position", () => {
  it("reads the bottom visible assistant reply, then newer replies", () => {
    const queue = speechQueueFromPosition(
      messages,
      build.lineMessages,
      start("a1"),
      1,
    );
    expect(queue.map((item) => item.id)).toEqual(["a1", "a2", "a3"]);
  });

  it("chooses the bottom assistant when two replies are visible", () => {
    const queue = speechQueueFromPosition(
      messages,
      build.lineMessages,
      start("a2") - 1,
      3,
    );
    expect(queue[0]?.id).toBe("a2");
    expect(queue.map((item) => item.id)).toEqual(["a2", "a3"]);
  });

  it("keeps speech indices aligned across synthetic notices", () => {
    const mixed: Message[] = [
      message("u1", "user", "First prompt", 1),
      {
        ...message("s1", "system", "", 2),
        parts: [
          {
            type: "synthetic",
            description: "Relay from other",
            text: "relay body",
          },
        ],
      } as Message,
      message("a1", "assistant", "First reply", 3),
    ];
    const mixedBuild = buildChat(mixed);
    const queue = speechQueueFromPosition(
      mixed,
      mixedBuild.lineMessages,
      mixedBuild.messageStarts.a1,
      2,
    );
    expect(queue.map((item) => item.id)).toEqual(["a1"]);
    expect(queue[0]?.index).toBe(2);
  });

  it("skips a streaming reply and falls back to the last complete visible one", () => {
    const streaming = messages.map((entry) =>
      entry.id === "a2" ? { ...entry, streaming: true } : entry,
    );
    const streamingBuild = buildChat(streaming);
    const queue = speechQueueFromPosition(
      streaming,
      streamingBuild.lineMessages,
      streamingBuild.messageStarts.a2 - 4,
      5,
    );
    expect(queue[0]?.id).toBe("a1");
  });

  it("returns no queue when the window has no assistant reply", () => {
    const queue = speechQueueFromPosition(
      messages,
      build.lineMessages,
      start("u1"),
      1,
    );
    expect(queue).toEqual([]);
  });

  it("finds replies that arrive after the last queued one", () => {
    const queue = newerSpeechAfter(messages, "a2");
    expect(queue.map((item) => item.id)).toEqual(["a3"]);
    expect(newerSpeechAfter(messages, "a3")).toEqual([]);
  });
});
