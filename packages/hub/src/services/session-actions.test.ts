import { describe, expect, it } from "vitest";
import type {
  Attention,
  QuestionPrompt,
  SendInput,
  SendResult,
  Session,
} from "@amoshydra/oktoso-contracts";
import { MemoryStateStore } from "@amoshydra/oktoso-storage";
import type { AttentionService } from "./attention-service";
import { IdempotencyService } from "./idempotency";
import { SessionActions } from "./session-actions";
import type { QuestionService } from "./question-service";
import type { SessionService } from "./session-service";

function createActions(): {
  actions: SessionActions;
  sent: SendInput[];
} {
  const sent: SendInput[] = [];
  const sessions = {
    sendMessage: async (
      _ref: string,
      input: SendInput,
    ): Promise<SendResult> => {
      sent.push(input);
      return { accepted: true, messageID: `msg_${sent.length}` };
    },
  } as unknown as SessionService;
  const questions = {
    get: async () => undefined,
    invalidate: () => undefined,
  } as unknown as QuestionService;

  return {
    actions: new SessionActions(
      sessions,
      questions,
      new IdempotencyService(new MemoryStateStore()),
    ),
    sent,
  };
}

describe("SessionActions abort", () => {
  it("passes the signal to the session service", async () => {
    const controller = new AbortController();
    const seen: Array<AbortSignal | undefined> = [];
    const sessions = {
      sendMessage: async (
        _ref: string,
        _input: SendInput,
        signal?: AbortSignal,
      ): Promise<SendResult> => {
        seen.push(signal);
        return { accepted: true };
      },
    } as unknown as SessionService;
    const questions = {
      get: async () => undefined,
      invalidate: () => undefined,
    } as unknown as QuestionService;
    const actions = new SessionActions(
      sessions,
      questions,
      new IdempotencyService(new MemoryStateStore()),
    );

    await actions.send(
      "session:1",
      { text: "hello" },
      "key-1",
      controller.signal,
    );

    expect(seen).toEqual([controller.signal]);
  });
});

describe("SessionActions idempotency", () => {
  it("returns the cached result for a retry of the same payload", async () => {
    const { actions, sent } = createActions();

    const first = await actions.send("session:1", { text: "hello" }, "key-1");
    const second = await actions.send("session:1", { text: "hello" }, "key-1");

    expect(second).toEqual(first);
    expect(sent).toHaveLength(1);
  });

  it("sends when a reused key carries a different payload", async () => {
    const { actions, sent } = createActions();

    await actions.send("session:1", { text: "hello" }, "key-1");
    const second = await actions.send(
      "session:1",
      { text: "goodbye" },
      "key-1",
    );

    expect(sent).toHaveLength(2);
    expect(second.messageID).toBe("msg_2");
  });

  it("does not dedupe sends without a key", async () => {
    const { actions, sent } = createActions();

    await actions.send("session:1", { text: "hello" });
    await actions.send("session:1", { text: "hello" });

    expect(sent).toHaveLength(2);
  });

  it("dedupes concurrent sends with the same key", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let calls = 0;
    const sessions = {
      sendMessage: async (): Promise<SendResult> => {
        calls += 1;
        await gate;
        return { accepted: true, messageID: "msg_1" };
      },
    } as unknown as SessionService;
    const questions = {
      get: async () => undefined,
      invalidate: () => undefined,
    } as unknown as QuestionService;
    const actions = new SessionActions(
      sessions,
      questions,
      new IdempotencyService(new MemoryStateStore()),
    );

    const first = actions.send("session:1", { text: "hello" }, "key-1");
    const second = actions.send("session:1", { text: "hello" }, "key-1");
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(calls).toBe(1);
    release();
    expect(await first).toEqual({ accepted: true, messageID: "msg_1" });
    expect(await second).toEqual({ accepted: true, messageID: "msg_1" });
    expect(calls).toBe(1);
  });
});


describe("SessionActions provider form answers", () => {
  const ref = "desktop-opencode:ses_form";

  function prompt(): QuestionPrompt {
    return {
      sessionRef: ref,
      messageId: "msg_q",
      revision: "msg_q:rev",
      askedAt: 1,
      generatedAt: 2,
      questions: [
        {
          id: "msg_q:q0",
          text: "Which model should the next turn use?",
          kind: "choice",
          choices: [
            {
              id: "msg_q:q0:0",
              label: "Claude Sonnet",
              text: "Claude Sonnet",
              kind: "choice",
              source: "explicit",
            },
          ],
          allowsFreeText: true,
          allowsVoice: false,
          multiSelect: false,
          risk: "normal",
          confidence: "high",
          source: "explicit",
        },
      ],
    };
  }

  function formItem(options: { custom?: boolean } = {}): Attention {
    return {
      id: "desktop-opencode:form:ses_form:frm_1",
      sessionRef: ref,
      type: "question",
      priority: "blocking",
      title: "Choose the next model",
      summary: "Which model should the next turn use?",
      createdAt: 1,
      actions: [{ id: "answer", label: "Submit answer", style: "primary" }],
      fields: [
        {
          id: "model",
          label: "Model",
          type: "select",
          required: true,
          options: [
            { value: "claude-sonnet", label: "Claude Sonnet" },
            { value: "deepseek-v4.1-flash", label: "DeepSeek V4.1 Flash" },
          ],
          ...(options.custom ? { custom: true } : {}),
        },
      ],
    };
  }

  function setup(
    options: {
      items?: Attention[];
      stale?: Attention;
      prompt?: QuestionPrompt;
    } = {},
  ) {
    const sent: SendInput[] = [];
    const actions: Array<{ id: string; action: string; input: unknown }> = [];
    let items = options.items ?? [];
    let refreshCalls = 0;
    const sessions = {
      sendMessage: async (_ref: string, input: SendInput) => {
        sent.push(input);
        return { accepted: true, messageID: `msg_${sent.length}` } satisfies SendResult;
      },
    } as unknown as SessionService;
    const questions = {
      get: async () => options.prompt ?? prompt(),
      invalidate: () => undefined,
    } as unknown as QuestionService;
    const refreshRefs: string[] = [];
    const attention = {
      list: async () => ({ data: items }),
      refreshSession: async (ref: string) => {
        refreshCalls += 1;
        refreshRefs.push(ref);
        if (options.stale) {
          items = [...items, options.stale];
          options.stale = undefined;
        }
      },
      act: async (id: string, action: string, input?: unknown) => {
        actions.push({ id, action, input });
        items = items.filter((item) => item.id !== id);
      },
    } as unknown as AttentionService;
    const service = new SessionActions(
      sessions,
      questions,
      new IdempotencyService(new MemoryStateStore()),
      attention,
    );
    return {
      service,
      sent,
      actions,
      refreshCalls: () => refreshCalls,
      refreshRefs,
    };
  }

  it("submits a metadata answer through the provider form action", async () => {
    const { service, sent, actions } = setup({ items: [formItem()] });
    const result = await service.send(ref, {
      text: "Claude Sonnet",
      answer: {
        questionId: "msg_q:q0",
        messageId: "msg_q",
        revision: "msg_q:rev",
        source: "choice",
      },
    });

    expect(result).toMatchObject({ accepted: true });
    expect(sent).toEqual([]);
    expect(actions).toEqual([
      {
        id: "desktop-opencode:form:ses_form:frm_1",
        action: "answer",
        input: { fields: { model: "claude-sonnet" } },
      },
    ]);
  });

  it("maps a plain voice transcript onto a custom field", async () => {
    const { service, sent, actions } = setup({
      items: [formItem({ custom: true })],
    });
    await service.send(ref, {
      text: "I meant to say, add approver flow for the glass app also.",
    });

    expect(sent).toEqual([]);
    expect(actions).toHaveLength(1);
    expect(actions[0]?.input).toEqual({
      fields: {
        model: "I meant to say, add approver flow for the glass app also.",
      },
    });
  });

  it("accepts an unmatched message as a free-form answer", async () => {
    const { service, sent, actions } = setup({ items: [formItem()] });

    const result = await service.send(ref, { text: "Something unrelated." });

    expect(result).toMatchObject({ accepted: true });
    expect(sent).toEqual([]);
    expect(actions).toEqual([
      {
        id: "desktop-opencode:form:ses_form:frm_1",
        action: "answer",
        input: { fields: { model: "Something unrelated." } },
      },
    ]);
  });

  it("refreshes the target session before answering with metadata", async () => {
    const { service, sent, actions, refreshCalls, refreshRefs } = setup({
      stale: formItem(),
    });
    await service.send(ref, {
      text: "Claude Sonnet",
      answer: {
        questionId: "msg_q:q0",
        messageId: "msg_q",
        revision: "msg_q:rev",
        source: "choice",
      },
    });

    expect(refreshCalls()).toBe(1);
    expect(refreshRefs).toEqual([ref]);
    expect(sent).toEqual([]);
    expect(actions).toHaveLength(1);
  });

  it("maps a numbered batch answer onto multiple provider form fields", async () => {
    const batch = prompt();
    batch.questions.push({
      id: "msg_q:q1",
      text: "What should we call it?",
      kind: "freeform",
      choices: [],
      allowsFreeText: true,
      allowsVoice: false,
      multiSelect: false,
      risk: "normal",
      confidence: "high",
      source: "explicit",
    });
    const form = formItem();
    form.fields = [
      ...(form.fields ?? []),
      {
        id: "name",
        label: "Name",
        type: "text",
        required: true,
      },
    ];
    const { service, sent, actions } = setup({
      items: [form],
      prompt: batch,
    });

    await service.send(ref, {
      text: "1. Claude Sonnet\n2. Atlas",
      answers: [
        {
          questionId: "msg_q:q0",
          messageId: "msg_q",
          revision: "msg_q:rev",
          choiceId: "msg_q:q0:0",
          source: "choice",
        },
        {
          questionId: "msg_q:q1",
          messageId: "msg_q",
          revision: "msg_q:rev",
          source: "text",
        },
      ],
    });

    expect(sent).toEqual([]);
    expect(actions).toEqual([
      {
        id: "desktop-opencode:form:ses_form:frm_1",
        action: "answer",
        input: {
          fields: {
            model: "claude-sonnet",
            name: "Atlas",
          },
        },
      },
    ]);
  });

  it("keeps ordinary messages on the provider prompt path", async () => {
    const { service, sent, actions } = setup();
    await service.send(ref, { text: "hello" });

    expect(actions).toEqual([]);
    expect(sent).toEqual([{ text: "hello" }]);
  });
});

describe("SessionActions relay command", () => {
  function relayActions() {
    const sent: SendInput[] = [];
    const sessions = {
      get: async (ref: string) => {
        if (ref === "desktop:ses_source") {
          return {
            ref,
            nativeID: "ses_source",
            providerID: "desktop",
            title: "GPU Orchestrator",
            status: "idle",
            unread: false,
            updatedAt: 1,
            createdAt: 1,
          } as Session;
        }
        if (ref === "termux:ses_target") {
          return {
            ref,
            nativeID: "ses_target",
            providerID: "termux",
            title: "Termux",
            project: "android",
            status: "idle",
            unread: false,
            updatedAt: 1,
            createdAt: 1,
          } as Session;
        }
        throw new Error("not found");
      },
      sendMessage: async (_ref: string, input: SendInput) => {
        sent.push(input);
        return { accepted: true, messageID: "msg_1" } as SendResult;
      },
    } as unknown as SessionService;
    const questions = {
      get: async () => undefined,
      invalidate: () => undefined,
    } as unknown as QuestionService;
    return {
      actions: new SessionActions(
        sessions,
        questions,
        new IdempotencyService(new MemoryStateStore()),
      ),
      sent,
    };
  }

  it("expands /relay with the target and a multi-line body", async () => {
    const { actions, sent } = relayActions();
    await actions.send("desktop:ses_source", {
      text: "/relay termux:ses_target\nCheck the boot -1 trace.\n\nline two",
    });
    expect(sent).toHaveLength(1);
    const text = sent[0]?.text ?? "";
    expect(text).toContain("[Oktoso Hub — Draft a Peer Relay]");
    expect(text).toContain('Target session: "Termux" (termux:ses_target)');
    expect(text).toContain('<oktoso-relay to="termux:ses_target">');
    expect(text).toContain("<user-relay-request>");
    expect(text).toContain("Check the boot -1 trace.\n\nline two");
  });

  it("rejects an unknown target or a self relay", async () => {
    const { actions } = relayActions();
    await expect(
      actions.send("desktop:ses_source", {
        text: "/relay unknown:ses_missing\nhello",
      }),
    ).rejects.toThrow(/Relay target not found/);
    await expect(
      actions.send("desktop:ses_source", {
        text: "/relay desktop:ses_source\nhello",
      }),
    ).rejects.toThrow(/cannot relay to itself/);
  });
});
