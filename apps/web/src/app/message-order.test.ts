import { describe, expect, it } from "vitest";
import type { InboxItem, Message } from "@amoshydra/oktoso-contracts";
import {
  applyMessageDeltas,
  mergeHydratedPage,
  mergeLatestPage,
  mergeLiveMessageUpdates,
  mergeMessageUpdates,
  pendingSteerMessages,
} from "./message-order";

const NOW = 1_800_000_000_000;

function message(
  id: string,
  role: Message["role"],
  createdAt: number,
  text = id,
): Message {
  return {
    id,
    sessionRef: "openwebui:chat_1",
    role,
    parts: [{ type: "text", text }],
    createdAt,
  };
}

function ids(messages: readonly Message[]): string[] {
  return messages.map((entry) => entry.id);
}

function inboxItem(over: Partial<InboxItem> = {}): InboxItem {
  return {
    id: "msg_pending",
    type: "user",
    delivery: "steer",
    text: "Follow up",
    createdAt: NOW,
    ...over,
  };
}

function optimisticMessage(text: string, createdAt: number): Message {
  return {
    ...message("local:1", "user", createdAt, text),
    metadata: {
      optimistic: {
        status: "sent",
        text,
        attachmentIDs: [],
        idempotencyKey: "key-1",
      },
    },
  };
}

describe("pendingSteerMessages", () => {
  it("renders pending steered prompts and ignores queue, synthetic, and empty items", () => {
    const rows = pendingSteerMessages("openwebui:chat_1", [], [
      inboxItem(),
      inboxItem({ id: "msg_queue", delivery: "queue" }),
      inboxItem({ id: "msg_synthetic", type: "synthetic" }),
      inboxItem({ id: "msg_empty", text: "   " }),
    ]);

    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({
      id: "msg_pending",
      role: "user",
      createdAt: NOW,
      parts: [{ type: "text", text: "Follow up" }],
    });
    expect(rows[0]?.metadata).toMatchObject({
      optimistic: {
        status: "steering",
        text: "Follow up",
        delivery: "steer",
      },
    });
  });

  it("skips ids already present in the provider transcript", () => {
    expect(
      pendingSteerMessages(
        "openwebui:chat_1",
        [message("msg_pending", "user", NOW, "Follow up")],
        [inboxItem()],
      ),
    ).toEqual([]);
  });

  it("suppresses the inbox copy while the local optimistic row exists", () => {
    expect(
      pendingSteerMessages(
        "openwebui:chat_1",
        [optimisticMessage("Follow up", NOW - 500)],
        [inboxItem()],
      ),
    ).toEqual([]);
  });

  it("shows the pending row again after a reload drops the local optimistic row", () => {
    const rows = pendingSteerMessages("openwebui:chat_1", [], [
      inboxItem(),
    ]);
    expect(rows.map((entry) => entry.id)).toEqual(["msg_pending"]);
  });
});

describe("mergeLatestPage", () => {
  it("keeps the provider order for same-timestamp prompt and reply", () => {
    // The ids are deliberately reversed: sorting by id would put the reply
    // before the prompt, which is the Open WebUI regression.
    const prompt = message("zz-prompt", "user", NOW, "Prompt");
    const reply = message("aa-reply", "assistant", NOW, "Reply");

    expect(ids(mergeLatestPage([], [prompt, reply]))).toEqual([
      "zz-prompt",
      "aa-reply",
    ]);
  });

  it("keeps loaded older messages before the latest page", () => {
    const older = message("older", "user", NOW - 10_000);
    const prompt = message("prompt", "user", NOW);
    const reply = message("reply", "assistant", NOW);

    expect(ids(mergeLatestPage([older, prompt], [prompt, reply]))).toEqual([
      "older",
      "prompt",
      "reply",
    ]);
  });

  it("keeps held newer messages after the latest page", () => {
    const older = message("older", "user", NOW - 10_000);
    const held = message("held", "assistant", NOW + 10_000);
    const prompt = message("prompt", "user", NOW);
    const reply = message("reply", "assistant", NOW);

    expect(ids(mergeLatestPage([older, held], [prompt, reply]))).toEqual([
      "older",
      "prompt",
      "reply",
      "held",
    ]);
  });

  it("replaces overlapping messages without duplicating them", () => {
    const prompt = message("prompt", "user", NOW, "Old prompt");
    const reply = message("reply", "assistant", NOW, "Old reply");
    const updatedPrompt = message("prompt", "user", NOW, "New prompt");
    const updatedReply = message("reply", "assistant", NOW, "New reply");

    const merged = mergeLatestPage(
      [prompt, reply],
      [updatedPrompt, updatedReply],
    );

    expect(ids(merged)).toEqual(["prompt", "reply"]);
    expect(merged[0]?.parts).toEqual([{ type: "text", text: "New prompt" }]);
    expect(merged[1]?.parts).toEqual([{ type: "text", text: "New reply" }]);
  });

  it("returns the current transcript when the page is empty", () => {
    const current = [message("a", "user", NOW)];
    expect(mergeLatestPage(current, [])).toEqual(current);
  });

  it("returns the page when the transcript is empty", () => {
    const latest = [message("a", "user", NOW)];
    expect(mergeLatestPage([], latest)).toEqual(latest);
  });
});

describe("mergeHydratedPage", () => {
  it("keeps older cached history, refreshes overlaps, and drops stale rows", () => {
    const older = message("older", "user", NOW - 20_000, "Older");
    const refreshed = message("prompt", "user", NOW - 10_000, "Prompt");
    const stale = message("prompt", "user", NOW - 10_000, "Stale prompt");
    const removed = message("removed", "assistant", NOW - 5_000, "Removed");
    const latest = [
      refreshed,
      message("reply", "assistant", NOW, "Reply"),
    ];

    expect(ids(mergeHydratedPage([older, stale, removed], latest))).toEqual([
      "older",
      "prompt",
      "reply",
    ]);
    expect(
      mergeHydratedPage([older, stale, removed], latest)[1]?.parts,
    ).toEqual([{ type: "text", text: "Prompt" }]);
  });

  it("keeps unmatched optimistic sends and reconciles echoed ones", () => {
    const optimistic = {
      ...message("local:1", "user", NOW, "Queued"),
      metadata: {
        optimistic: {
          status: "sending",
          text: "Queued",
          attachmentIDs: [],
          idempotencyKey: "k",
        },
      },
    };
    const echoed = message("real", "user", NOW, "Echoed");
    const echoedOptimistic = {
      ...message("local:2", "user", NOW, "Echoed"),
      metadata: {
        optimistic: {
          status: "sending",
          text: "Echoed",
          attachmentIDs: [],
          idempotencyKey: "k2",
        },
      },
    };
    const merged = mergeHydratedPage(
      [optimistic, echoedOptimistic],
      [echoed],
    );
    expect(ids(merged)).toEqual(["real", "local:1"]);
  });

  it("clears stale cached rows when the provider returns an empty page", () => {
    const optimistic = {
      ...message("local:1", "user", NOW, "Queued"),
      metadata: {
        optimistic: {
          status: "sending",
          text: "Queued",
          attachmentIDs: [],
          idempotencyKey: "k",
        },
      },
    };
    expect(ids(mergeHydratedPage([message("a", "user", NOW), optimistic], []))).toEqual([
      "local:1",
    ]);
  });
});

describe("mergeMessageUpdates", () => {
  it("replaces an existing message in place", () => {
    const first = message("a", "user", NOW, "A");
    const second = message("b", "assistant", NOW, "B");
    const third = message("c", "user", NOW + 1, "C");
    const updatedSecond = message("b", "assistant", NOW, "B updated");

    const merged = mergeMessageUpdates(
      [first, second, third],
      [updatedSecond],
    );

    expect(ids(merged)).toEqual(["a", "b", "c"]);
    expect(merged[1]?.parts).toEqual([
      { type: "text", text: "B updated" },
    ]);
  });

  it("appends new messages in event order", () => {
    const first = message("a", "user", NOW);
    const second = message("b", "assistant", NOW);
    const third = message("c", "user", NOW + 1);
    const fourth = message("d", "assistant", NOW + 1);

    expect(
      ids(mergeMessageUpdates([first, second], [third, fourth])),
    ).toEqual(["a", "b", "c", "d"]);
  });

  it("updates one message and appends another", () => {
    const first = message("a", "user", NOW);
    const second = message("b", "assistant", NOW, "B");
    const updatedSecond = message("b", "assistant", NOW, "B updated");
    const third = message("c", "user", NOW + 1);

    const merged = mergeMessageUpdates(
      [first, second],
      [updatedSecond, third],
    );

    expect(ids(merged)).toEqual(["a", "b", "c"]);
    expect(merged[1]?.parts).toEqual([
      { type: "text", text: "B updated" },
    ]);
  });

  it("does not reorder existing same-timestamp messages", () => {
    const prompt = message("zz-prompt", "user", NOW, "Prompt");
    const reply = message("aa-reply", "assistant", NOW, "Reply");
    const updatedReply = message("aa-reply", "assistant", NOW, "Reply updated");
    const updatedPrompt = message("zz-prompt", "user", NOW, "Prompt updated");

    const merged = mergeMessageUpdates(
      [prompt, reply],
      [updatedReply, updatedPrompt],
    );

    expect(ids(merged)).toEqual(["zz-prompt", "aa-reply"]);
    expect(merged[0]?.parts).toEqual([
      { type: "text", text: "Prompt updated" },
    ]);
    expect(merged[1]?.parts).toEqual([
      { type: "text", text: "Reply updated" },
    ]);
  });

  it("returns the current transcript when there are no updates", () => {
    const current = [message("a", "user", NOW)];
    expect(mergeMessageUpdates(current, [])).toEqual(current);
  });
});

describe("mergeLiveMessageUpdates", () => {
  it("keeps shell and tool parts when a live completion snapshot omits them", () => {
    const existing: Message = {
      ...message("assistant", "assistant", NOW, "Final answer"),
      streaming: true,
      parts: [
        { type: "reasoning", text: "Think" },
        { type: "text", text: "Final answer" },
        {
          type: "shell",
          id: "sh_1",
          command: "pnpm test",
          status: "completed",
          background: true,
          output: "ok",
        },
      ],
    };
    const completion = message("assistant", "assistant", NOW, "Final answer");
    const merged = mergeLiveMessageUpdates([existing], [completion]);
    expect(merged[0]?.parts).toEqual(existing.parts);
    expect(merged[0]?.streaming).toBeUndefined();
  });

  it("accepts authoritative updates that still carry activity parts", () => {
    const existing: Message = {
      ...message("assistant", "assistant", NOW, "Old"),
      streaming: true,
      parts: [
        { type: "text", text: "Old" },
        {
          type: "shell",
          id: "sh_1",
          command: "pnpm test",
          status: "running",
          background: true,
        },
      ],
    };
    const complete = {
      ...message("assistant", "assistant", NOW, "New"),
      parts: [
        { type: "text" as const, text: "New" },
        {
          type: "shell" as const,
          id: "sh_1",
          command: "pnpm test",
          status: "completed",
          background: true,
          output: "ok",
        },
      ],
    };
    const merged = mergeLiveMessageUpdates([existing], [complete]);
    expect(merged[0]?.parts).toEqual(complete.parts);
  });
});

describe("applyMessageDeltas", () => {
  it("applies streaming appends in place without reordering", () => {
    const first = message("a", "user", NOW, "A");
    const second = message("b", "assistant", NOW, "Hello");
    const third = message("c", "user", NOW + 1, "C");

    const merged = applyMessageDeltas([first, second, third], [
      {
        messageID: "b",
        ops: [
          {
            op: "append",
            index: 0,
            field: "text",
            offset: 5,
            value: " world",
          },
        ],
        streaming: true,
      },
    ]);

    expect(ids(merged)).toEqual(["a", "b", "c"]);
    expect(merged[1]?.parts).toEqual([
      { type: "text", text: "Hello world" },
    ]);
    expect(merged[1]?.streaming).toBe(true);
  });

  it("ignores a delta for a message that is not loaded", () => {
    const current = [message("a", "user", NOW)];
    expect(
      applyMessageDeltas(current, [
        { messageID: "missing", ops: [], streaming: true },
      ]),
    ).toBe(current);
  });
});
