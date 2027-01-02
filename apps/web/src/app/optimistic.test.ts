import { describe, expect, it } from "vitest";
import type { Attachment, Message } from "@amoshydra/oktoso-contracts";
import {
  acceptedOptimisticStatus,
  createOptimisticMessage,
  isOptimisticMessage,
  optimisticSend,
  reconcileOptimistic,
  updateOptimisticStatus,
} from "./optimistic";

const attachment: Attachment = {
  id: "att_1",
  name: "spec.md",
  mimeType: "text/markdown",
  size: 10,
  createdAt: 1,
};

function realUser(
  text: string,
  createdAt: number,
  id = "provider:message-1",
): Message {
  return {
    id,
    sessionRef: "opencode:ses_a",
    role: "user",
    parts: [
      { type: "text", text },
      { type: "file", name: attachment.name, mimeType: attachment.mimeType },
    ],
    createdAt,
  };
}

describe("optimistic sending", () => {
  it("creates a local user message with a retry key", () => {
    const message = createOptimisticMessage({
      sessionRef: "opencode:ses_a",
      text: "Hello",
      attachments: [attachment],
      idempotencyKey: "key-1",
    });

    expect(isOptimisticMessage(message)).toBe(true);
    expect(message.role).toBe("user");
    expect(message.parts).toEqual([
      { type: "text", text: "Hello" },
      { type: "file", name: "spec.md", mimeType: "text/markdown" },
    ]);
    expect(optimisticSend(message)).toMatchObject({
      status: "sending",
      text: "Hello",
      attachmentIDs: ["att_1"],
      idempotencyKey: "key-1",
    });
  });

  it("keeps a staged image preview URL on the optimistic file part", () => {
    const message = createOptimisticMessage({
      sessionRef: "opencode:ses_a",
      text: "",
      attachments: [
        {
          ...attachment,
          previewUrl: "blob:http://127.0.0.1:5175/preview",
        },
      ],
      idempotencyKey: "key-2",
    });

    expect(message.parts).toEqual([
      {
        type: "file",
        name: "spec.md",
        mimeType: "text/markdown",
        url: "blob:http://127.0.0.1:5175/preview",
      },
    ]);
  });

  it("tracks accepted steering separately from sent", () => {
    const message = createOptimisticMessage({
      sessionRef: "opencode:ses_a",
      text: "Steer",
      attachments: [],
      idempotencyKey: "key-steer",
      delivery: "steer",
    });
    expect(optimisticSend(message)).toMatchObject({
      status: "sending",
      delivery: "steer",
    });
    expect(acceptedOptimisticStatus("steer", "steer", true)).toBe("steering");
    expect(acceptedOptimisticStatus("steer", "steer", false)).toBe("sent");
    expect(acceptedOptimisticStatus(undefined, "steer", true)).toBe("sent");
    expect(acceptedOptimisticStatus("queue", "queue", true)).toBe("sent");

    const pending = updateOptimisticStatus(
      message,
      acceptedOptimisticStatus("steer", "steer", true),
    );
    expect(optimisticSend(pending)).toMatchObject({
      status: "steering",
      delivery: "steer",
    });
  });

  it("tracks sent and failed states", () => {
    const message = createOptimisticMessage({
      sessionRef: "opencode:ses_a",
      text: "Hello",
      attachments: [],
      idempotencyKey: "key-1",
    });

    const failed = updateOptimisticStatus(message, "failed", "Network down");
    expect(optimisticSend(failed)).toMatchObject({
      status: "failed",
      error: "Network down",
    });
    const retried = updateOptimisticStatus(failed, "sending");
    expect(optimisticSend(retried)).toMatchObject({ status: "sending" });
    expect(optimisticSend(retried)?.error).toBeUndefined();
  });

  it("removes a matching optimistic message when the provider echoes it", () => {
    const optimistic = createOptimisticMessage({
      sessionRef: "opencode:ses_a",
      text: "Hello",
      attachments: [attachment],
      idempotencyKey: "key-1",
    });
    const incoming = realUser("Hello", optimistic.createdAt + 1_000);

    expect(reconcileOptimistic([optimistic], [incoming])).toEqual([]);
  });

  it("keeps unmatched or different optimistic messages", () => {
    const optimistic = createOptimisticMessage({
      sessionRef: "opencode:ses_a",
      text: "Hello",
      attachments: [],
      idempotencyKey: "key-1",
    });
    const different = realUser("Something else", optimistic.createdAt);
    const old = realUser("Hello", optimistic.createdAt - 10 * 60_000);

    expect(reconcileOptimistic([optimistic], [different])).toEqual([optimistic]);
    expect(reconcileOptimistic([optimistic], [old])).toEqual([optimistic]);
  });

  it("removes one optimistic row per echo for identical prompts", () => {
    const first = createOptimisticMessage({
      sessionRef: "opencode:ses_a",
      text: "Hello",
      attachments: [attachment],
      idempotencyKey: "key-1",
    });
    const second = createOptimisticMessage({
      sessionRef: "opencode:ses_a",
      text: "Hello",
      attachments: [attachment],
      idempotencyKey: "key-2",
    });
    const at = Math.max(first.createdAt, second.createdAt) + 1_000;

    const afterFirst = reconcileOptimistic(
      [first, second],
      [realUser("Hello", at, "provider:message-1")],
    );
    expect(afterFirst).toHaveLength(1);

    const afterSecond = reconcileOptimistic(
      [first, second],
      [
        realUser("Hello", at, "provider:message-1"),
        realUser("Hello", at + 1_000, "provider:message-2"),
      ],
    );
    expect(afterSecond).toEqual([]);
  });

  it("never matches a real echo older than the optimistic row", () => {
    const optimistic = createOptimisticMessage({
      sessionRef: "opencode:ses_a",
      text: "Hello",
      attachments: [attachment],
      idempotencyKey: "key-1",
    });
    // Inside the five-minute window, so only the ordering guard rejects it.
    const olderEcho = realUser("Hello", optimistic.createdAt - 60_000);

    expect(reconcileOptimistic([optimistic], [olderEcho])).toEqual([
      optimistic,
    ]);
  });

  it("tolerates a small clock skew between browser and provider", () => {
    const optimistic = createOptimisticMessage({
      sessionRef: "opencode:ses_a",
      text: "Hello",
      attachments: [attachment],
      idempotencyKey: "key-1",
    });
    const skewedEcho = realUser("Hello", optimistic.createdAt - 4_000);

    expect(reconcileOptimistic([optimistic], [skewedEcho])).toEqual([]);
  });

  it("ignores ordinary provider messages", () => {
    const message = realUser("Hello", 1);
    expect(isOptimisticMessage(message)).toBe(false);
    expect(optimisticSend(message)).toBeUndefined();
    expect(updateOptimisticStatus(message, "failed")).toBe(message);
  });
});
