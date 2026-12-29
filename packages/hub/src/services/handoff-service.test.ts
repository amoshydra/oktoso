import { describe, expect, it, vi } from "vitest";
import {
  DEFAULT_HANDOFF_POLICY,
  type HandoffPolicy,
  type HubEvent,
  type Message,
  type Session,
} from "@amoshydra/oktoso-contracts";
import { MemoryStateStore } from "@amoshydra/oktoso-storage";
import type { EventBus } from "./event-bus";
import { HandoffService } from "./handoff-service";
import type { SessionActions } from "./session-actions";
import type { SessionService } from "./session-service";

const source: Session = {
  ref: "desktop-opencode:ses_source",
  providerID: "desktop-opencode",
  nativeID: "ses_source",
  title: "GPU Orchestrator",
  project: "atlas",
  status: "idle",
  unread: false,
  updatedAt: 2,
  createdAt: 1,
};

const target: Session = {
  ref: "desktop-opencode:ses_target",
  providerID: "desktop-opencode",
  nativeID: "ses_target",
  title: "3D Kitchen",
  project: "atlas",
  status: "idle",
  unread: false,
  updatedAt: 2,
  createdAt: 1,
};

function setup(
  sendResult: { accepted: boolean; messageID?: string } = {
    accepted: true,
    messageID: "msg_1",
  },
  queueResult: boolean | Error | Promise<boolean> = true,
  idFactory: () => string = () => "hnd_test",
  clock: () => number = () => 1_000,
  extraSessions: Session[] = [],
) {
  const store = new MemoryStateStore();
  const send = vi.fn(async () => sendResult);
  const listeners = new Set<(event: HubEvent) => void>();
  const publish = vi.fn(
    async (
      type: HubEvent["type"],
      data: unknown,
      options: { sessionRef?: string } = {},
    ) => {
      const event: HubEvent = {
        seq: 1,
        type,
        data,
        at: 1_000,
        ...(options.sessionRef ? { sessionRef: options.sessionRef } : {}),
      };
      for (const listener of listeners) listener(event);
      return event;
    },
  );
  const emitMessage = (
    message: Message,
    type: "created" | "updated" = "created",
  ) => {
    const event: HubEvent = {
      seq: 2,
      type: type === "created" ? "message.created" : "message.updated",
      data: { message },
      at: 1_000,
      sessionRef: message.sessionRef,
    };
    for (const listener of listeners) listener(event);
  };
  const queueSynthetic = vi.fn(
    async (_ref: string, input: Record<string, unknown>) => {
      if (queueResult instanceof Error) throw queueResult;
      if (queueResult instanceof Promise) {
        const metadata = input.metadata as
          | Record<string, unknown>
          | undefined;
        // Only hold the automatic reply; the root send still queues its
        // best-effort receipt immediately.
        return metadata?.autoApproved === true ? queueResult : true;
      }
      return queueResult;
    },
  );
  const messages = vi.fn(async () => ({
    data: [] as Message[],
    cursor: { next: null, previous: null },
  }));
  const sessions = {
    messages,
    get: vi.fn(async (ref: string) => {
      if (ref === source.ref) return source;
      if (ref === target.ref) return target;
      const extra = extraSessions.find((session) => session.ref === ref);
      if (extra) return extra;
      throw new Error("not found");
    }),
    list: vi.fn(async () => ({
      data: [source, target],
      cursor: { next: null, previous: null },
    })),
    queueSynthetic,
  } as unknown as SessionService;
  const service = new HandoffService({
    store,
    sessions,
    actions: { send } as unknown as SessionActions,
    events: {
      publish,
      subscribe: (listener: (event: HubEvent) => void) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    } as unknown as EventBus,
    now: clock,
    idFactory,
  });
  const emitEvent = (event: HubEvent) => {
    for (const listener of listeners) listener(event);
  };
  return {
    service,
    store,
    send,
    publish,
    queueSynthetic,
    emitMessage,
    emitEvent,
    messages,
  };
}

async function waitFor(predicate: () => boolean): Promise<void> {
  for (let attempt = 0; attempt < 500; attempt += 1) {
    if (predicate()) return;
    await new Promise((resolve) => setTimeout(resolve, 1));
  }
  throw new Error("timed out waiting for the handoff state");
}

describe("HandoffService", () => {
  it("creates a pending handoff with source and target metadata", async () => {
    const { service, publish } = setup();
    const handoff = await service.propose({
      sourceRef: source.ref,
      targetRef: target.ref,
      message: "Implement THREED_LAUNCH_OPTIONS.",
      reason: "Follow-up from the orchestrator.",
    });
    expect(handoff).toMatchObject({
      id: "hnd_test",
      sourceRef: source.ref,
      sourceTitle: "GPU Orchestrator",
      targetRef: target.ref,
      targetTitle: "3D Kitchen",
      targetProviderID: "desktop-opencode",
      targetProject: "atlas",
      status: "pending",
      message: "Implement THREED_LAUNCH_OPTIONS.",
    });
    expect(service.list({ sourceRef: source.ref })).toHaveLength(1);
    expect(publish).toHaveBeenCalledWith(
      "handoff.created",
      { handoff },
      { sessionRef: source.ref },
    );
  });

  it("sets a thread root id on a new handoff", async () => {
    const { service } = setup();
    const handoff = await service.propose({
      sourceRef: source.ref,
      targetRef: target.ref,
      message: "Implement THREED_LAUNCH_OPTIONS.",
    });
    expect(handoff.threadId).toBe("hnd_test");
    expect(handoff.replyTo).toBeUndefined();
  });

  it("replies to a sent handoff in the same thread", async () => {
    const ids = ["hnd_parent", "hnd_reply"];
    const { service } = setup(undefined, undefined, () => ids.shift() ?? "hnd_extra");
    const parent = await service.propose({
      sourceRef: source.ref,
      targetRef: target.ref,
      message: "Did the lease release?",
    });
    await service.approve(parent.id);
    const reply = await service.reply(parent.id, {
      sourceRef: target.ref,
      message: "Yes. The lease released cleanly.",
      evidence: "lease ae0e52fd",
    });
    expect(reply).toMatchObject({
      id: "hnd_reply",
      sourceRef: target.ref,
      sourceTitle: "3D Kitchen",
      targetRef: source.ref,
      targetTitle: "GPU Orchestrator",
      status: "pending",
      threadId: parent.id,
      replyTo: parent.id,
      message: "Yes. The lease released cleanly.",
      evidence: "lease ae0e52fd",
    });
    expect(service.list({ sourceRef: target.ref })).toHaveLength(1);
    expect(service.list({ threadId: parent.id })).toHaveLength(2);
  });

  it("rejects a reply from a session that is not the original target", async () => {
    const ids = ["hnd_parent", "hnd_reply"];
    const { service } = setup(undefined, undefined, () => ids.shift() ?? "hnd_extra");
    const parent = await service.propose({
      sourceRef: source.ref,
      targetRef: target.ref,
      message: "Did the lease release?",
    });
    await service.approve(parent.id);
    await expect(
      service.reply(parent.id, {
        sourceRef: source.ref,
        message: "Wrong sender.",
      }),
    ).rejects.toThrow(/Only the target session/);
  });

  it("rejects a reply before the parent is sent", async () => {
    const { service } = setup();
    const parent = await service.propose({
      sourceRef: source.ref,
      targetRef: target.ref,
      message: "Not sent yet.",
    });
    await expect(
      service.reply(parent.id, {
        sourceRef: target.ref,
        message: "Too early.",
      }),
    ).rejects.toThrow(/Only a sent handoff/);
  });

  it("resolves the source from a caller native session ID", async () => {
    const { service } = setup();
    const handoff = await service.propose({
      sourceRef: undefined,
      callerSessionId: "ses_source",
      targetRef: target.ref,
      message: "Do the follow-up.",
    });
    expect(handoff.sourceRef).toBe(source.ref);
  });

  it("rejects a self handoff", async () => {
    const { service } = setup();
    await expect(
      service.propose({
        sourceRef: source.ref,
        targetRef: source.ref,
        message: "Nope",
      }),
    ).rejects.toThrow(/cannot hand off work to itself/);
  });

  it("approves by sending once with an idempotency key", async () => {
    const { service, send, publish, queueSynthetic } = setup();
    await service.propose({
      sourceRef: source.ref,
      targetRef: target.ref,
      message: "Initial.",
      evidence: "queue entry 90",
    });
    const sent = await service.approve("hnd_test", "Final instruction.");
    expect(send).toHaveBeenCalledWith(
      target.ref,
      {
        text: expect.stringMatching(
          /Final instruction\.[\s\S]*Handoff-ID: hnd_test[\s\S]*Reply only if you need/,
        ),
      },
      "handoff:hnd_test",
    );
    const firstSend = send.mock.calls[0] as unknown as
      | [string, { text: string }, string]
      | undefined;
    const sentText = firstSend?.[1].text ?? "";
    expect(sentText).toContain(
      'Cross-session handoff from "GPU Orchestrator"',
    );
    expect(sentText).toContain(source.ref);
    expect(sentText).toContain("another agent, not by your user");
    expect(sentText).toContain("The owner approved this message");
    expect(sentText).toContain("normal permissions and safety checks");
    expect(sentText).toContain("do not send a relay reply");
    expect(sentText).not.toContain("handoff_reply");
    expect(sent.status).toBe("sent");
    expect(sent.sentMessageID).toBe("msg_1");
    expect(sent.receiptQueuedAt).toBe(1_000);
    expect(queueSynthetic).toHaveBeenCalledWith(
      source.ref,
      expect.objectContaining({
        description: "Handoff sent to 3D Kitchen",
        text: expect.stringContaining("Evidence: queue entry 90"),
        metadata: expect.objectContaining({
          handoffID: "hnd_test",
          targetRef: target.ref,
          message: "Final instruction.",
          evidence: "queue entry 90",
        }),
      }),
    );
    const receipt = queueSynthetic.mock.calls[0]?.[1] as {
      text?: string;
      id?: string;
    };
    expect(receipt.text).not.toContain("Final instruction.");
    expect(receipt.id).toMatch(/^msg_handoff_/);
    expect(publish).toHaveBeenLastCalledWith(
      "handoff.updated",
      { handoff: sent },
      { sessionRef: source.ref },
    );
  });

  it("captures a reply that starts just before sentAt", async () => {
    const { service, emitMessage } = setup();
    const parent = await service.propose({
      sourceRef: source.ref,
      targetRef: target.ref,
      message: "Did the lease release?",
    });
    await service.approve(parent.id);
    const sent = service.get(parent.id);
    emitMessage(
      {
        id: "msg_fast_reply",
        sessionRef: target.ref,
        role: "assistant",
        createdAt: (sent?.sentAt ?? 1_000) - 3,
        completedAt: (sent?.sentAt ?? 1_000) + 50,
        parts: [
          {
            type: "text",
            text: `<oktoso-relay-reply id="hnd_test">\nYes.\n</oktoso-relay-reply>`,
          },
        ],
      },
      "updated",
    );
    await waitFor(() => service.list({ threadId: parent.id }).length === 2);
    expect(
      service.list({ threadId: parent.id }).find((entry) => entry.replyTo === parent.id)
        ?.message,
    ).toBe("Yes.");
  });

  it("marks a status relay as no-answer and omits the reply block", async () => {
    const { service, send } = setup();
    const status = await service.propose({
      sourceRef: source.ref,
      targetRef: target.ref,
      message: "Status: the fixture migration is staged.",
      expectsReply: false,
    });
    await service.approve(status.id);
    const text = (send.mock.calls[0] as unknown as [string, { text: string }])[1]
      .text;
    expect(text).toContain("No reply is expected for this message");
    expect(text).not.toContain("<oktoso-relay-reply");
    expect(service.get(status.id)?.expectsReply).toBe(false);
  });

  it("records agent provenance when the transport supplies it", async () => {
    const { service } = setup();
    const handoff = await service.propose({
      sourceRef: source.ref,
      targetRef: target.ref,
      message: "Initial.",
      createdBy: "agent",
      createdByRef: source.ref,
    });
    expect(handoff.createdBy).toBe("agent");
    expect(handoff.createdByRef).toBe(source.ref);
  });

  it("keeps a sent handoff when the receipt cannot be queued", async () => {
    const { service, queueSynthetic } = setup(
      { accepted: true, messageID: "msg_1" },
      new Error("receipt unavailable"),
    );
    await service.propose({
      sourceRef: source.ref,
      targetRef: target.ref,
      message: "Initial.",
    });
    const sent = await service.approve("hnd_test");
    expect(sent.status).toBe("sent");
    expect(sent.receiptQueuedAt).toBeUndefined();
    expect(queueSynthetic).toHaveBeenCalledTimes(1);
  });

  it("backfills a receipt once for a sent handoff", async () => {
    const { service, queueSynthetic } = setup(
      { accepted: true, messageID: "msg_1" },
      false,
    );
    await service.propose({
      sourceRef: source.ref,
      targetRef: target.ref,
      message: "Initial.",
    });
    const sent = await service.approve("hnd_test");
    expect(sent.receiptQueuedAt).toBeUndefined();

    queueSynthetic.mockResolvedValueOnce(true);
    const receipt = await service.queueReceipt("hnd_test");
    expect(receipt.receiptQueuedAt).toBe(1_000);
    expect(queueSynthetic).toHaveBeenCalledTimes(2);

    const again = await service.queueReceipt("hnd_test");
    expect(again.receiptQueuedAt).toBe(1_000);
    expect(queueSynthetic).toHaveBeenCalledTimes(2);
  });

  it("refuses a receipt before the handoff is sent", async () => {
    const { service } = setup();
    await service.propose({
      sourceRef: source.ref,
      targetRef: target.ref,
      message: "Initial.",
    });
    await expect(service.queueReceipt("hnd_test")).rejects.toThrow(
      /Only a sent handoff/,
    );
  });

  it("keeps a failed send editable and retryable", async () => {
    const { service, send } = setup();
    await service.propose({
      sourceRef: source.ref,
      targetRef: target.ref,
      message: "Initial.",
    });
    send.mockRejectedValueOnce(new Error("provider down"));
    const failed = await service.approve("hnd_test");
    expect(failed.status).toBe("failed");
    expect(failed.error).toContain("provider down");
    const updated = await service.update("hnd_test", "Retry instruction.");
    expect(updated.message).toBe("Retry instruction.");
    expect(updated.error).toBeUndefined();
  });

  it("edits a sent handoff record without changing its sent time", async () => {
    const { service } = setup();
    await service.propose({
      sourceRef: source.ref,
      targetRef: target.ref,
      message: "Initial.",
    });
    const sent = await service.approve("hnd_test");
    const updated = await service.update("hnd_test", "Corrected record.");
    expect(updated.status).toBe("sent");
    expect(updated.message).toBe("Corrected record.");
    expect(updated.sentAt).toBe(sent.sentAt);
  });

  it("cancels a pending handoff and refuses to send it", async () => {
    const { service, send } = setup();
    await service.propose({
      sourceRef: source.ref,
      targetRef: target.ref,
      message: "Initial.",
    });
    const cancelled = await service.cancel("hnd_test");
    expect(cancelled.status).toBe("cancelled");
    expect(cancelled.cancelReason).toBe("manual");
    await expect(service.approve("hnd_test")).rejects.toThrow(/cancelled/);
    expect(send).not.toHaveBeenCalled();
  });

  it("aborts a pending proposal when the source receives a user message", async () => {
    const { service, emitMessage } = setup();
    await service.propose({
      sourceRef: source.ref,
      targetRef: target.ref,
      message: "Initial proposal.",
    });
    emitMessage(
      {
        id: "msg_user",
        sessionRef: source.ref,
        role: "user",
        createdAt: 1_001,
        parts: [{ type: "text", text: "new direction" }],
      },
      "updated",
    );
    await waitFor(
      () =>
        service.list({ sourceRef: source.ref })[0]?.status === "cancelled",
    );
    expect(service.list({ sourceRef: source.ref })[0]?.cancelReason).toBe(
      "session-advanced",
    );
    expect(service.list({ sourceRef: source.ref })).toHaveLength(1);
  });

  it("does not abort for an update to an older user message", async () => {
    const { service, emitMessage } = setup();
    await service.propose({
      sourceRef: source.ref,
      targetRef: target.ref,
      message: "Initial proposal.",
    });
    emitMessage(
      {
        id: "msg_old",
        sessionRef: source.ref,
        role: "user",
        createdAt: 999,
        parts: [{ type: "text", text: "old message" }],
      },
      "updated",
    );
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(service.list({ sourceRef: source.ref })[0]?.status).toBe("pending");
  });

  it("does not abort a proposal for another session or an assistant message", async () => {
    const { service, emitMessage } = setup();
    await service.propose({
      sourceRef: source.ref,
      targetRef: target.ref,
      message: "Initial.",
    });
    emitMessage({
      id: "msg_assistant",
      sessionRef: source.ref,
      role: "assistant",
      createdAt: 1_001,
      parts: [{ type: "text", text: "working on it" }],
    });
    emitMessage({
      id: "msg_other",
      sessionRef: "desktop-opencode:ses_other",
      role: "user",
      createdAt: 1_002,
      parts: [{ type: "text", text: "elsewhere" }],
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(service.list({ sourceRef: source.ref })[0]?.status).toBe("pending");
  });

  it("leaves a sent handoff alone when the source receives a user message", async () => {
    const { service, emitMessage } = setup();
    await service.propose({
      sourceRef: source.ref,
      targetRef: target.ref,
      message: "Initial.",
    });
    await service.approve("hnd_test");
    emitMessage({
      id: "msg_user",
      sessionRef: source.ref,
      role: "user",
      createdAt: 1_001,
      parts: [{ type: "text", text: "new direction" }],
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(service.list({ sourceRef: source.ref })[0]?.status).toBe("sent");
  });
});

describe("HandoffService automatic replies", () => {
  const autoPolicy: HandoffPolicy = {
    ...DEFAULT_HANDOFF_POLICY,
    enabled: true,
    delivery: "turn",
  };

  function ids(...values: string[]): () => string {
    return () => values.shift() ?? "hnd_extra";
  }

  async function sentRoot(
    service: HandoffService,
    options: {
      auto?: boolean;
      message?: string;
      expectsReply?: boolean;
    } = {},
  ) {
    const parent = await service.propose({
      sourceRef: source.ref,
      targetRef: target.ref,
      message: options.message ?? "Did the lease release?",
      autoApproveReplies: options.auto === true,
      ...(options.expectsReply !== undefined
        ? { expectsReply: options.expectsReply }
        : {}),
    });
    await service.approve(parent.id);
    return parent;
  }

  it("waits for the owner while automatic replies are off", async () => {
    const { service, send } = setup(undefined, undefined, ids("hnd_root", "hnd_reply"));
    const parent = await sentRoot(service, { auto: true });
    const reply = await service.reply(parent.id, { message: "Yes." });
    expect(reply).toMatchObject({
      status: "pending",
      autoApprovalReason: "Automatic replies are off.",
    });
    expect(reply.autoApprovedAt).toBeUndefined();
    expect(service.get(parent.id)).toMatchObject({
      replyState: "pending",
      replyAutoApprovalReason: "Automatic replies are off.",
    });
    expect(service.get(parent.id)?.replyAutoApprovedAt).toBeUndefined();
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("waits when this thread is not opted in", async () => {
    const { service } = setup(undefined, undefined, ids("hnd_root", "hnd_reply"));
    await service.updatePolicy(autoPolicy);
    const parent = await sentRoot(service);
    const reply = await service.reply(parent.id, { message: "Yes." });
    expect(reply.status).toBe("pending");
    expect(reply.autoApprovalReason).toBe(
      "This thread is not set to auto-approve.",
    );
  });

  it("sends an opted-in text reply without the owner", async () => {
    const { service, send } = setup(undefined, undefined, ids("hnd_root", "hnd_reply"));
    await service.updatePolicy(autoPolicy);
    const parent = await sentRoot(service, { auto: true });
    const reply = await service.reply(parent.id, {
      message: "Yes. The lease released cleanly.",
      evidence: "lease ae0e52fd",
    });
    expect(reply.status).toBe("sent");
    expect(reply.autoApprovedAt).toBe(1_000);
    expect(reply.autoApprovalReason).toBeUndefined();
    expect(service.get(parent.id)).toMatchObject({
      replyState: "sent",
      replyAutoApprovedAt: 1_000,
    });
    expect(service.get(parent.id)?.replyAutoApprovalReason).toBeUndefined();
    expect(send).toHaveBeenLastCalledWith(
      source.ref,
      {
        text: expect.stringMatching(
          /Yes\. The lease released cleanly\.[\s\S]*Handoff-ID: hnd_reply/,
        ),
      },
      "handoff:hnd_reply",
    );
    const replySend = send.mock.calls[1] as unknown as
      | [string, { text: string }, string]
      | undefined;
    const replyText = replySend?.[1].text ?? "";
    expect(replyText).toContain('Cross-session handoff from "3D Kitchen"');
    expect(replyText).toContain("automatic replies for this thread");
    expect(replyText).not.toContain("The owner approved this message");
  });

  it("returns a second reply while the first is still sending", async () => {
    let release: (value: boolean) => void = () => undefined;
    const gate = new Promise<boolean>((resolve) => {
      release = resolve;
    });
    const { service } = setup(
      undefined,
      gate,
      ids("hnd_root", "hnd_one", "hnd_two"),
    );
    await service.updatePolicy({
      ...autoPolicy,
      delivery: "synthetic",
      cooldownSeconds: 0,
      maxThreadReplies: 2,
    });
    const parent = await sentRoot(service, {
      auto: true,
      expectsReply: false,
    });
    const first = service.reply(parent.id, { message: "First." });
    await new Promise((resolve) => setTimeout(resolve, 0));
    const second = await service.reply(parent.id, { message: "Second." });
    expect(second.status).toBe("pending");
    expect(second.autoApprovalReason).toContain("already running");
    release(true);
    expect((await first).status).toBe("sent");
  });

  it("stops at the per-thread automatic reply limit", async () => {
    const { service, send } = setup(
      undefined,
      undefined,
      ids("hnd_root", "hnd_one", "hnd_two"),
    );
    await service.updatePolicy({ ...autoPolicy, maxThreadReplies: 1 });
    const parent = await sentRoot(service, { auto: true });
    const first = await service.reply(parent.id, { message: "First." });
    const second = await service.reply(parent.id, { message: "Second." });
    expect(first.status).toBe("sent");
    expect(second.status).toBe("pending");
    expect(second.autoApprovalReason).toContain("Thread limit reached");
    expect(send).toHaveBeenCalledTimes(2);
  });

  it("shares the pair budget across both directions", async () => {
    const { service, send } = setup(
      undefined,
      undefined,
      ids("hnd_root", "hnd_reply", "hnd_back", "hnd_back_reply"),
    );
    await service.updatePolicy({ ...autoPolicy, maxPairHour: 1 });
    const parent = await sentRoot(service, { auto: true });
    const reply = await service.reply(parent.id, { message: "First." });
    expect(reply.status).toBe("sent");

    const back = await service.propose({
      sourceRef: target.ref,
      targetRef: source.ref,
      message: "One more check.",
      autoApproveReplies: true,
    });
    await service.approve(back.id);
    const backReply = await service.reply(back.id, { message: "Second." });
    expect(backReply.sourceRef).toBe(source.ref);
    expect(backReply.status).toBe("pending");
    expect(backReply.autoApprovalReason).toContain(
      "this pair has used 1 of 1",
    );
    expect(send).toHaveBeenCalledTimes(3);
  });

  it("applies a cooldown between automatic replies", async () => {
    let now = 1_000;
    const { service } = setup(
      undefined,
      undefined,
      ids("hnd_root", "hnd_one", "hnd_two"),
      () => now,
    );
    await service.updatePolicy({ ...autoPolicy, cooldownSeconds: 30 });
    const parent = await sentRoot(service, { auto: true });
    const first = await service.reply(parent.id, { message: "First." });
    now += 1_000;
    const second = await service.reply(parent.id, { message: "Second." });
    expect(first.status).toBe("sent");
    expect(second.status).toBe("pending");
    expect(second.autoApprovalReason).toContain("Cooldown");
    now += 30_000;
    const third = await service.reply(parent.id, { message: "Third." });
    expect(third.status).toBe("sent");
  });

  it("expires an old thread", async () => {
    let now = 1_000;
    const { service } = setup(
      undefined,
      undefined,
      ids("hnd_root", "hnd_reply"),
      () => now,
    );
    await service.updatePolicy({ ...autoPolicy, threadTtlHours: 1 });
    const parent = await sentRoot(service, { auto: true });
    now += 2 * 60 * 60 * 1_000;
    const reply = await service.reply(parent.id, { message: "Late." });
    expect(reply.status).toBe("pending");
    expect(reply.autoApprovalReason).toBe("This handoff thread expired.");
  });

  it("blocks an oversized automatic reply", async () => {
    const { service } = setup(undefined, undefined, ids("hnd_root", "hnd_reply"));
    await service.updatePolicy({ ...autoPolicy, maxChars: 200 });
    const parent = await sentRoot(service, { auto: true });
    const reply = await service.reply(parent.id, { message: "x".repeat(201) });
    expect(reply.status).toBe("pending");
    expect(reply.autoApprovalReason).toContain("longer than 200 characters");
  });

  it("stops when the thread token budget is spent", async () => {
    const { service } = setup(undefined, undefined, ids("hnd_root", "hnd_reply"));
    await service.updatePolicy({
      ...autoPolicy,
      maxChars: 8_000,
      maxThreadTokens: 1_000,
    });
    const parent = await sentRoot(service, { auto: true });
    const reply = await service.reply(parent.id, {
      message: "x".repeat(4_004),
    });
    expect(reply.status).toBe("pending");
    expect(reply.autoApprovalReason).toContain("Token budget reached");
  });

  it("limits cross-project replies unless the scope is all projects", async () => {
    const elsewhere: Session = {
      ...source,
      ref: "desktop-opencode:ses_other",
      nativeID: "ses_other",
      project: "other",
    };
    const { service } = setup(
      undefined,
      undefined,
      ids("hnd_root", "hnd_reply"),
      undefined,
      [elsewhere],
    );
    await service.updatePolicy(autoPolicy);
    const parent = await service.propose({
      sourceRef: elsewhere.ref,
      targetRef: target.ref,
      message: "Cross-project question.",
      autoApproveReplies: true,
    });
    await service.approve(parent.id);
    const blocked = await service.reply(parent.id, { message: "Yes." });
    expect(blocked.status).toBe("pending");
    expect(blocked.autoApprovalReason).toBe(
      "Automatic replies are limited to the same project.",
    );

    await service.updatePolicy({ ...autoPolicy, scope: "all" });
    const allowed = await service.reply(parent.id, { message: "Yes again." });
    expect(allowed.status).toBe("sent");
  });

  it("does not let a manual approval consume the automatic budget", async () => {
    const { service } = setup(
      undefined,
      undefined,
      ids("hnd_root", "hnd_one", "hnd_two", "hnd_three"),
    );
    await service.updatePolicy({
      ...autoPolicy,
      maxThreadReplies: 2,
      cooldownSeconds: 0,
    });
    const parent = await sentRoot(service, { auto: true });
    const first = await service.reply(parent.id, { message: "First." });
    expect(first.status).toBe("sent");

    await service.updatePolicy({
      ...autoPolicy,
      maxThreadReplies: 2,
      cooldownSeconds: 30,
    });
    const second = await service.reply(parent.id, { message: "Second." });
    expect(second.autoApprovalReason).toContain("Cooldown");
    expect(service.get(parent.id)?.replyAutoApprovalReason).toContain(
      "Cooldown",
    );
    const manual = await service.approve(second.id);
    expect(manual.status).toBe("sent");
    expect(manual.autoApprovedAt).toBeUndefined();
    expect(manual.autoApprovalReason).toBeUndefined();
    expect(service.get(parent.id)).toMatchObject({ replyState: "sent" });
    expect(service.get(parent.id)?.replyAutoApprovedAt).toBeUndefined();
    expect(service.get(parent.id)?.replyAutoApprovalReason).toBeUndefined();

    await service.updatePolicy({
      ...autoPolicy,
      maxThreadReplies: 2,
      cooldownSeconds: 0,
    });
    const third = await service.reply(parent.id, { message: "Third." });
    expect(third.status).toBe("sent");
    expect(third.autoApprovedAt).toBe(1_000);
  });

  it("starts a turn for an expected reply even when synthetic delivery is configured", async () => {
    const { service, send, queueSynthetic } = setup(
      undefined,
      true,
      ids("hnd_root", "hnd_reply"),
    );
    await service.updatePolicy({ ...autoPolicy, delivery: "synthetic" });
    const parent = await sentRoot(service, { auto: true });
    const reply = await service.reply(parent.id, { message: "Yes." });
    expect(reply.status).toBe("sent");
    expect(reply.autoApprovedAt).toBe(1_000);
    expect(send).toHaveBeenLastCalledWith(
      source.ref,
      { text: expect.stringContaining("Yes.") },
      "handoff:hnd_reply",
    );
    expect(
      queueSynthetic.mock.calls.some(([, input]) => {
        const metadata = (input as { metadata?: Record<string, unknown> })
          .metadata;
        return metadata?.autoApproved === true;
      }),
    ).toBe(false);
  });

  it("queues a synthetic notice for a status-only thread without starting a turn", async () => {
    const { service, send, queueSynthetic } = setup(
      undefined,
      true,
      ids("hnd_root", "hnd_reply"),
    );
    await service.updatePolicy({ ...autoPolicy, delivery: "synthetic" });
    const parent = await sentRoot(service, {
      auto: true,
      expectsReply: false,
    });
    const reply = await service.reply(parent.id, { message: "Yes." });
    expect(reply.status).toBe("sent");
    expect(reply.autoApprovedAt).toBe(1_000);
    expect(queueSynthetic).toHaveBeenLastCalledWith(
      source.ref,
      expect.objectContaining({
        text: expect.stringContaining("Yes."),
        metadata: expect.objectContaining({
          handoffID: "hnd_reply",
          autoApproved: true,
        }),
      }),
    );
    const syntheticCall =
      queueSynthetic.mock.calls[queueSynthetic.mock.calls.length - 1]?.[1] as
        | { text?: string }
        | undefined;
    const syntheticText = syntheticCall?.text ?? "";
    expect(syntheticText).toContain('Cross-session handoff from "3D Kitchen"');
    expect(syntheticText).toContain("automatic replies for this thread");
    expect(syntheticText).toContain("Handoff-ID: hnd_reply");
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("waits when the provider cannot take a synthetic reply", async () => {
    const { service, send } = setup(
      undefined,
      false,
      ids("hnd_root", "hnd_reply"),
    );
    await service.updatePolicy({ ...autoPolicy, delivery: "synthetic" });
    const parent = await sentRoot(service, {
      auto: true,
      expectsReply: false,
    });
    const reply = await service.reply(parent.id, { message: "Yes." });
    expect(reply.status).toBe("pending");
    expect(reply.autoApprovalReason).toContain("without starting a turn");
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("pauses every automatic reply without turning the policy off", async () => {
    const { service } = setup(undefined, undefined, ids("hnd_root", "hnd_reply"));
    await service.updatePolicy({ ...autoPolicy, paused: true });
    const parent = await sentRoot(service, { auto: true });
    const reply = await service.reply(parent.id, { message: "Yes." });
    expect(reply.status).toBe("pending");
    expect(reply.autoApprovalReason).toBe("All automatic replies are paused.");
  });

  it("toggles thread opt-in on the thread root", async () => {
    const { service } = setup(undefined, undefined, ids("hnd_root", "hnd_reply"));
    await service.updatePolicy(autoPolicy);
    const parent = await sentRoot(service);
    const enabled = await service.setThreadAuto(parent.id, true);
    expect(enabled.autoApproveReplies).toBe(true);
    const reply = await service.reply(parent.id, { message: "Yes." });
    expect(reply.status).toBe("sent");

    await service.setThreadAuto(parent.id, false);
    const blocked = await service.reply(parent.id, { message: "Again." });
    expect(blocked.status).toBe("pending");
    expect(blocked.autoApprovalReason).toBe(
      "This thread is not set to auto-approve.",
    );
  });

  it("counts only automatic sends in the policy usage view", async () => {
    const { service } = setup(
      undefined,
      undefined,
      ids("hnd_root", "hnd_auto", "hnd_manual", "hnd_waiting"),
    );
    await service.updatePolicy(autoPolicy);
    const parent = await sentRoot(service, { auto: true });
    await service.reply(parent.id, { message: "Automatic." });
    await service.updatePolicy({ ...autoPolicy, paused: true });
    const manual = await service.reply(parent.id, { message: "Manual." });
    await service.approve(manual.id);
    const waiting = await service.reply(parent.id, { message: "Waiting." });
    expect(waiting.status).toBe("pending");

    const view = service.policyView();
    expect(view.usage.hour).toBe(1);
    expect(view.usage.day).toBe(1);
    expect(view.usage.recent.map((entry) => entry.id)).toEqual(["hnd_auto"]);
  });

  it("captures an in-band Handoff-Reply block from a completed target assistant turn", async () => {
    const { service, emitMessage } = setup(
      undefined,
      undefined,
      ids("hnd_root", "hnd_inband"),
    );
    const parent = await sentRoot(service);

    // Streaming chunks must not trigger an incomplete reply.
    emitMessage(
      {
        id: "msg_target_1",
        sessionRef: target.ref,
        role: "assistant",
        createdAt: 1_500,
        streaming: true,
        parts: [
          {
            type: "text",
            text: `Working...\n\nHandoff-Reply: ${parent.id}\nPartial answer`,
          },
        ],
      },
      "updated",
    );
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(service.list({ replyTo: parent.id } as never)).toHaveLength(1);

    // A non-target session cannot spoof a reply for this handoff.
    emitMessage(
      {
        id: "msg_wrong_sender",
        sessionRef: source.ref,
        role: "assistant",
        createdAt: 1_600,
        parts: [
          {
            type: "text",
            text: `Handoff-Reply: ${parent.id}\nSpoofed from source`,
          },
        ],
      },
      "updated",
    );
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(service.list({ threadId: parent.id })).toHaveLength(1);

    // Completed assistant message on the target session creates the reply once.
    const completed: Message = {
      id: "msg_target_1",
      sessionRef: target.ref,
      role: "assistant",
      createdAt: 1_500,
      completedAt: 1_700,
      parts: [
        {
          type: "text",
          text: [
            "I verified the trace over SSH.",
            "",
            "---",
            `Handoff-Reply: ${parent.id}`,
            "Confirmed: 8.1M rtw89 lines and 51 GiB available RAM.",
          ].join("\n"),
        },
      ],
    };
    emitMessage(completed, "updated");
    emitMessage(completed, "updated");
    await waitFor(() => service.list({ threadId: parent.id }).length === 2);

    const replies = service
      .list({ threadId: parent.id })
      .filter((entry) => entry.replyTo === parent.id);
    expect(replies).toHaveLength(1);
    expect(replies[0]).toMatchObject({
      id: "hnd_inband",
      sourceRef: target.ref,
      targetRef: source.ref,
      replyTo: parent.id,
      threadId: parent.id,
      status: "pending",
      createdBy: "agent",
      createdByRef: target.ref,
      message: "Confirmed: 8.1M rtw89 lines and 51 GiB available RAM.",
    });
  });

  it("creates a pending relay from an in-band oktoso-relay block", async () => {
    const { service, emitMessage } = setup(undefined, undefined, ids("hnd_relay"));
    const message: Message = {
      id: "msg_source_relay",
      sessionRef: source.ref,
      role: "assistant",
      createdAt: 2_000,
      completedAt: 2_100,
      parts: [
        {
          type: "text",
          text: [
            "Drafting the relay.",
            "",
            `<oktoso-relay to="${target.ref}">`,
            "Ask: Check the boot -1 trace.",
            "Evidence: 8.1M rtw89 lines.",
            "Reply with: root cause and safe checks.",
            "</oktoso-relay>",
          ].join("\n"),
        },
      ],
    };
    emitMessage(message, "updated");
    emitMessage(message, "updated");
    await waitFor(() => service.list({ sourceRef: source.ref }).length === 1);

    const relay = service.list({ sourceRef: source.ref })[0];
    expect(relay).toMatchObject({
      id: "hnd_relay",
      sourceRef: source.ref,
      targetRef: target.ref,
      status: "pending",
      createdBy: "agent",
      createdByRef: source.ref,
      message:
        "Ask: Check the boot -1 trace.\nEvidence: 8.1M rtw89 lines.\nReply with: root cause and safe checks.",
    });
  });

  it("recovers an uncaptured reply from the target transcript on startup", async () => {
    const { service, messages } = setup(
      undefined,
      undefined,
      ids("hnd_root", "hnd_recovered"),
    );
    const parent = await sentRoot(service);
    messages.mockResolvedValue({
      data: [
        {
          id: "msg_recovered",
          sessionRef: target.ref,
          role: "assistant",
          createdAt: 2_000,
          completedAt: 2_100,
          parts: [
            {
              type: "text",
              text: `Recovered answer.\n\n<oktoso-relay-reply id="${parent.id}">\nThe lease released cleanly.\n</oktoso-relay-reply>`,
            },
          ],
        },
      ],
      cursor: { next: null, previous: null },
    });

    await expect(service.recoverInBandReplies()).resolves.toBe(1);
    const reply = service
      .list({ threadId: parent.id })
      .find((entry) => entry.id === "hnd_recovered");
    expect(reply).toMatchObject({
      status: "pending",
      replyTo: parent.id,
      message: "The lease released cleanly.",
    });
  });

  it("resolves a short relay code and reports the reply state to the source", async () => {
    const { service, publish, emitMessage } = setup(
      undefined,
      undefined,
      ids(
        "hnd_9fe0a960-9bf1-4231-87b0-07f3992cf972",
        "hnd_short_reply",
      ),
    );
    const parent = await sentRoot(service);
    emitMessage(
      {
        id: "msg_short_code",
        sessionRef: target.ref,
        role: "assistant",
        createdAt: 2_000,
        completedAt: 2_100,
        parts: [
          {
            type: "text",
            text: `<oktoso-relay-reply id="hnd_9fe0a960">\nShort code reply.\n</oktoso-relay-reply>`,
          },
        ],
      },
      "updated",
    );
    await waitFor(() => service.list({ threadId: parent.id }).length === 2);
    const root = service.list({ sourceRef: source.ref })[0];
    expect(root?.replyState).toBe("pending");
    // Reads and events use the same shape as the list.
    expect(service.get(parent.id)?.replyState).toBe("pending");

    const reply = service
      .list({ threadId: parent.id })
      .find((entry) => entry.id === "hnd_short_reply");
    expect(reply).toMatchObject({
      replyTo: parent.id,
      message: "Short code reply.",
    });
    await service.approve(reply!.id);
    expect(service.list({ sourceRef: source.ref })[0]?.replyState).toBe("sent");
    expect(service.get(parent.id)?.replyState).toBe("sent");
    const rootEvent = publish.mock.calls
      .filter(
        ([type, data]) =>
          type === "handoff.updated" &&
          (data as { handoff?: { id?: string } }).handoff?.id === parent.id,
      )
      .at(-1);
    expect(
      (rootEvent?.[1] as { handoff?: { replyState?: string } }).handoff
        ?.replyState,
    ).toBe("sent");

    // A later turn is still a reply row; it must report its own answer state.
    emitMessage({
      id: "msg_short_code_tail",
      sessionRef: source.ref,
      role: "assistant",
      createdAt: 3_000,
      completedAt: 3_100,
      parts: [
        {
          type: "text",
          text: `<oktoso-relay-reply id="hnd_short_re">\nTail reply.\n</oktoso-relay-reply>`,
        },
      ],
    });
    await waitFor(
      () => service.list({ threadId: parent.id }).length === 3,
    );
    expect(
      service.list({ sourceRef: target.ref }).find((entry) => entry.id === reply!.id)
        ?.replyState,
    ).toBe("pending");
  });

  it("captures an outbound relay proposal on a turn-complete event", async () => {
    const { service, messages, emitEvent } = setup();
    messages.mockResolvedValue({
      data: [
        {
          id: "msg_relay_draft",
          sessionRef: source.ref,
          role: "assistant",
          createdAt: 2_000,
          completedAt: 2_100,
          parts: [
            {
              type: "text",
              text: `<oktoso-relay to="${target.ref}">\nAsk: Implement the report.\nEvidence: none.\n</oktoso-relay>`,
            },
          ],
        },
      ],
      cursor: { next: null, previous: null },
    });
    emitEvent({
      seq: 3,
      type: "session.updated",
      sessionRef: source.ref,
      data: { eventType: "session.execution.succeeded" },
      at: 2_100,
    });
    await waitFor(() => service.list({ sourceRef: source.ref }).length === 1);
    expect(service.list({ sourceRef: source.ref })[0]).toMatchObject({
      status: "pending",
      targetRef: target.ref,
      message: "Ask: Implement the report.\nEvidence: none.",
    });
  });

  it("still recovers an inbound reply on a non-complete update", async () => {
    let counter = 0;
    const { service, messages, emitEvent } = setup(
      undefined,
      undefined,
      () => `hnd_${(counter += 1)}`,
    );
    const parent = await service.propose({
      sourceRef: source.ref,
      targetRef: target.ref,
      message: "Did it finish?",
    });
    await service.approve(parent.id);
    messages.mockResolvedValue({
      data: [
        {
          id: "msg_delta_reply",
          sessionRef: target.ref,
          role: "assistant",
          createdAt: 2_000,
          completedAt: 2_100,
          parts: [
            {
              type: "text",
              text: `<oktoso-relay-reply id="${parent.id}">\nYes.\n</oktoso-relay-reply>`,
            },
          ],
        },
      ],
      cursor: { next: null, previous: null },
    });
    emitEvent({
      seq: 3,
      type: "session.updated",
      sessionRef: target.ref,
      data: { eventType: "message.part.delta" },
      at: 2_100,
    });
    await waitFor(() => service.list({ threadId: parent.id }).length === 2);
    expect(
      service.list({ threadId: parent.id }).find((entry) => entry.replyTo === parent.id)
        ?.message,
    ).toBe("Yes.");
  });

  it("ignores non-complete session updates", async () => {
    const { service, messages, emitEvent } = setup();
    emitEvent({
      seq: 3,
      type: "session.updated",
      sessionRef: source.ref,
      data: { eventType: "session.tool.input.started" },
      at: 2_000,
    });
    await new Promise((resolve) => setTimeout(resolve, 400));
    expect(messages).not.toHaveBeenCalled();
    expect(service.list({ sourceRef: source.ref })).toHaveLength(0);
  });

  it("publishes a visible failure for an unmatchable reply block", async () => {
    const { service, emitMessage, publish } = setup();
    emitMessage(
      {
        id: "msg_bad_code",
        sessionRef: target.ref,
        role: "assistant",
        createdAt: 2_000,
        completedAt: 2_100,
        parts: [
          {
            type: "text",
            text: `<oktoso-relay-reply id="hnd_missing_code">\nLost.\n</oktoso-relay-reply>`,
          },
        ],
      },
      "updated",
    );
    await waitFor(() =>
      publish.mock.calls.some((call) => call[0] === "handoff.capture_failed"),
    );
    expect(service.list({ threadId: "hnd_missing_code" })).toHaveLength(0);
  });

  it("ignores an echoed relay request as a proposal", async () => {
    const { service, emitMessage } = setup();
    emitMessage(
      {
        id: "msg_echo",
        sessionRef: source.ref,
        role: "assistant",
        createdAt: 2_000,
        parts: [
          {
            type: "text",
            text: [
              "[Oktoso Hub — Draft a Peer Relay]",
              `<oktoso-relay to="${target.ref}">`,
              "Ask: echo",
              "</oktoso-relay>",
            ].join("\n"),
          },
        ],
      },
      "updated",
    );
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(service.list({ sourceRef: source.ref })).toHaveLength(0);
  });

  it("auto-approves an in-band Handoff-Reply when the thread is opted in", async () => {
    const { service, send, emitMessage } = setup(
      undefined,
      undefined,
      ids("hnd_root", "hnd_inband_auto"),
    );
    await service.updatePolicy(autoPolicy);
    const parent = await sentRoot(service, { auto: true });

    emitMessage(
      {
        id: "msg_target_auto",
        sessionRef: target.ref,
        role: "assistant",
        createdAt: 2_000,
        completedAt: 2_100,
        parts: [
          {
            type: "text",
            text: `Done.\n\nHandoff-Reply: ${parent.id}\nYes, the lease released.`,
          },
        ],
      },
      "updated",
    );
    await waitFor(
      () =>
        service
          .list({ threadId: parent.id })
          .find((entry) => entry.id === "hnd_inband_auto")?.status === "sent",
    );
    expect(send).toHaveBeenCalledTimes(2);
  });
});

describe("HandoffService read-only sources and transcript scan", () => {
  const readOnlySource: Session = {
    ...source,
    ref: "rpi-hermes:ses_telegram",
    providerID: "rpi-hermes",
    nativeID: "ses_telegram",
    origin: "telegram",
    readOnly: true,
  };
  const proposalText = `<oktoso-relay to="${target.ref}">\nAsk: Check the lease.\n</oktoso-relay>`;

  it("scans a read-only transcript and sends the proposal one-way", async () => {
    const { service, store, messages, send, queueSynthetic } = setup(
      undefined,
      undefined,
      () => "hnd_scan",
      () => 5_000,
      [readOnlySource],
    );
    messages.mockResolvedValue({
      data: [
        {
          id: "msg_old",
          sessionRef: readOnlySource.ref,
          role: "user",
          createdAt: 1_000,
          parts: [{ type: "text", text: "Please relay this." }],
        },
        {
          id: "msg_proposal",
          sessionRef: readOnlySource.ref,
          role: "assistant",
          createdAt: 2_000,
          completedAt: 2_100,
          parts: [{ type: "text", text: proposalText }],
        },
      ],
      cursor: { next: null, previous: null },
    });

    const captured = await service.scanSession(readOnlySource.ref);
    expect(captured).toHaveLength(1);
    const handoff = service.list({ sourceRef: readOnlySource.ref })[0];
    expect(handoff).toMatchObject({
      id: "hnd_scan",
      sourceRef: readOnlySource.ref,
      targetRef: target.ref,
      expectsReply: false,
      createdBy: "agent",
    });

    await service.approve("hnd_scan");
    expect(send).toHaveBeenCalledWith(
      target.ref,
      { text: expect.stringContaining("Check the lease.") },
      "handoff:hnd_scan",
    );
    expect(queueSynthetic).not.toHaveBeenCalled();
    expect(service.get("hnd_scan")?.status).toBe("sent");
    expect(store.getState().handoffScans).toHaveLength(1);
  });

  it("marks transcript scans as non-recording so they never write cache/index files", async () => {
    const { service, messages } = setup(
      undefined,
      undefined,
      () => "hnd_scan_options",
      () => 5_000,
      [readOnlySource],
    );
    messages.mockResolvedValue({
      data: [],
      cursor: { next: null, previous: null },
    });

    await service.scanSession(readOnlySource.ref);
    expect(messages).toHaveBeenLastCalledWith(
      readOnlySource.ref,
      { limit: 10, order: "desc" },
      { recordTranscript: false },
    );

    await service.captureInBandReplyOnIdle(readOnlySource.ref);
    expect(messages).toHaveBeenLastCalledWith(
      readOnlySource.ref,
      { limit: 5, order: "desc" },
      { recordTranscript: false },
    );
  });

  it("does not resurface a cancelled proposal after a restart-style rescan", async () => {
    const { service, messages, store } = setup(
      undefined,
      undefined,
      () => "hnd_once",
      () => 5_000,
      [readOnlySource],
    );
    const page = (id: string) => ({
      data: [
        {
          id,
          sessionRef: readOnlySource.ref,
          role: "assistant" as const,
          createdAt: 2_000,
          completedAt: 2_100,
          parts: [{ type: "text" as const, text: proposalText }],
        },
      ],
      cursor: { next: null, previous: null },
    });
    messages.mockResolvedValue(page("msg_first"));
    const [first] = await service.scanSession(readOnlySource.ref);
    expect(first?.id).toBe("hnd_once");
    await service.cancel(first!.id);
    expect(store.getState().handoffScans).toHaveLength(1);

    // Different message id, same text: persisted fingerprint still dedupes.
    messages.mockResolvedValue(page("msg_second_id"));
    expect(await service.scanSession(readOnlySource.ref)).toEqual([]);
    expect(
      service.list({ sourceRef: readOnlySource.ref, status: "pending" }),
    ).toHaveLength(0);
  });

  it("ignores incomplete rows and cancels a pending card older than a new user turn", async () => {
    let clock = 1_000;
    const { service, messages } = setup(
      undefined,
      undefined,
      () => "hnd_stale",
      () => clock,
      [readOnlySource],
    );
    const pending = await service.propose({
      sourceRef: readOnlySource.ref,
      targetRef: target.ref,
      message: "Old question.",
    });
    expect(pending.status).toBe("pending");
    messages.mockResolvedValue({
      data: [
        {
          id: "msg_user_new",
          sessionRef: readOnlySource.ref,
          role: "user",
          createdAt: 2_000,
          parts: [{ type: "text", text: "Moving on." }],
        },
        {
          id: "msg_partial",
          sessionRef: readOnlySource.ref,
          role: "assistant",
          createdAt: 3_000,
          parts: [{ type: "text", text: proposalText }],
        },
      ],
      cursor: { next: null, previous: null },
    });

    expect(await service.scanSession(readOnlySource.ref)).toEqual([]);
    expect(service.get(pending.id)?.status).toBe("cancelled");
    expect(
      service.list({ sourceRef: readOnlySource.ref, status: "pending" }),
    ).toHaveLength(0);
  });

  it("rejects a read-only target and a reply back into a read-only source", async () => {
    const { service, emitMessage, publish } = setup(
      undefined,
      undefined,
      () => "hnd_readonly",
      () => 5_000,
      [readOnlySource],
    );
    await expect(
      service.propose({
        sourceRef: source.ref,
        targetRef: readOnlySource.ref,
        message: "Go there.",
      }),
    ).rejects.toThrow(/read-only/);

    const parent = await service.propose({
      sourceRef: readOnlySource.ref,
      targetRef: target.ref,
      message: "One-way handover.",
    });
    expect(parent.expectsReply).toBe(false);
    await service.approve(parent.id);
    await expect(
      service.reply(parent.id, {
        sourceRef: target.ref,
        message: "Answered.",
      }),
    ).rejects.toThrow(/read-only/);

    emitMessage(
      {
        id: "msg_readonly_reply",
        sessionRef: target.ref,
        role: "assistant",
        createdAt: 6_000,
        completedAt: 6_100,
        parts: [
          {
            type: "text",
            text: `<oktoso-relay-reply id="${parent.id}">\nAnswer.</oktoso-relay-reply>`,
          },
        ],
      },
      "updated",
    );
    await waitFor(() =>
      publish.mock.calls.some(
        ([type, data]) =>
          type === "handoff.capture_failed" &&
          (data as { reason?: string }).reason?.includes("read-only") === true,
      ),
    );
    expect(service.list({ threadId: parent.id })).toHaveLength(1);
  });

  it("reports a captured proposal whose target is read-only", async () => {
    const { service, emitMessage, publish } = setup(
      undefined,
      undefined,
      () => "hnd_readonly_target",
      () => 5_000,
      [readOnlySource],
    );
    emitMessage({
      id: "msg_to_readonly",
      sessionRef: source.ref,
      role: "assistant",
      createdAt: 2_000,
      completedAt: 2_100,
      parts: [
        {
          type: "text",
          text: `<oktoso-relay to="${readOnlySource.ref}">\nAsk: Try it.\n</oktoso-relay>`,
        },
      ],
    });
    await waitFor(() =>
      publish.mock.calls.some(
        ([type, data]) =>
          type === "handoff.capture_failed" &&
          (data as { reason?: string }).reason?.includes("read-only") === true,
      ),
    );
    expect(service.list({ sourceRef: source.ref })).toHaveLength(0);
  });

  it("does not recapture a cancelled reply from the old transcript", async () => {
    let counter = 0;
    const { service, messages, store } = setup(
      undefined,
      undefined,
      () => `hnd_${(counter += 1)}`,
      () => 5_000,
    );
    const parent = await service.propose({
      sourceRef: source.ref,
      targetRef: target.ref,
      message: "Did the lease release?",
    });
    await service.approve(parent.id);
    // Simulate a legacy pending reply (captured before fingerprint storage).
    const legacy = await service.reply(parent.id, {
      sourceRef: target.ref,
      message: "Yes.",
    });
    await service.cancel(legacy.id);
    expect(store.getState().handoffScans).toHaveLength(0);

    messages.mockResolvedValue({
      data: [
        {
          id: "msg_cancelled_reply",
          sessionRef: target.ref,
          role: "assistant",
          createdAt: 6_000,
          completedAt: 6_100,
          parts: [
            {
              type: "text",
              text: `<oktoso-relay-reply id="${parent.id}">\nYes.\n</oktoso-relay-reply>`,
            },
          ],
        },
      ],
      cursor: { next: null, previous: null },
    });

    expect(await service.scanSession(target.ref)).toEqual([]);
    const rows = service.list({ threadId: parent.id });
    expect(rows).toHaveLength(2);
    expect(rows.find((row) => row.replyTo === parent.id)?.status).toBe(
      "cancelled",
    );
    expect(store.getState().handoffScans).toHaveLength(1);
  });
});
