import { describe, expect, it, vi } from "vitest";
import type { Attention, Message } from "@amoshydra/oktoso-contracts";
import type { SessionService } from "./session-service";
import { QuestionService } from "./question-service";

function message(id: string, text: string): Message {
  return {
    id,
    sessionRef: "provider:session",
    role: "assistant",
    parts: [{ type: "text", text }],
    createdAt: 1_793_000_000_000,
  };
}

function questionToolMessage(id: string): Message {
  return {
    id,
    sessionRef: "provider:session",
    role: "assistant",
    parts: [
      {
        type: "tool",
        id: "call_q",
        name: "question",
        status: "running",
        input: {
          questions: [
            {
              header: "Direction",
              question: "Which direction should I take?",
              options: [{ label: "MetaHuman spike" }, { label: "In-house pass" }],
            },
          ],
        },
      },
    ],
    createdAt: 1_793_000_000_000,
  };
}

function formAttention(ref: string, id: string): Attention {
  return {
    id,
    sessionRef: ref,
    type: "question",
    priority: "blocking",
    title: "Model form",
    summary: "Model form · Which model should the next turn use?",
    createdAt: 1_793_000_000_000,
    actions: [{ id: "answer", label: "Submit answer", style: "primary" }],
    fields: [
      {
        id: "model",
        label: "Model",
        type: "select",
        required: true,
        options: [{ value: "sonnet", label: "Claude Sonnet" }],
      },
    ],
  };
}

describe("QuestionService provider tool questions", () => {
  it("maps a question tool call to a chat prompt", async () => {
    const data: Message[] = [
      {
        id: "m2",
        sessionRef: "provider:session",
        role: "assistant",
        parts: [
          {
            type: "tool",
            id: "call_q",
            name: "question",
            status: "running",
            input: {
              questions: [
                {
                  header: "Direction",
                  question: "Which direction should I take?",
                  options: [
                    { label: "MetaHuman spike", description: "Best quality" },
                    { label: "In-house pass" },
                  ],
                },
              ],
            },
          },
        ],
        createdAt: 1_793_000_000_000,
      },
      {
        id: "m1",
        sessionRef: "provider:session",
        role: "user",
        parts: [{ type: "text", text: "Do it" }],
        createdAt: 1_793_000_000_000,
      },
    ];
    const messages = vi.fn(async () => ({
      data,
      cursor: { next: null, previous: null },
    }));
    const service = new QuestionService(
      { messages } as unknown as SessionService,
      { now: () => 1_000 },
    );

    const prompt = await service.get("provider:session");

    expect(prompt?.questions[0]).toMatchObject({
      text: "Which direction should I take?",
      kind: "choice",
      confidence: "high",
      allowsFreeText: true,
    });
    expect(prompt?.questions[0].choices.map((choice) => choice.label)).toEqual([
      "MetaHuman spike",
      "In-house pass",
    ]);
    expect(prompt?.questions[0].choices[0]?.description).toBe("Best quality");
    expect(prompt?.questions[0].choices[1]?.description).toBeUndefined();
    expect(prompt?.messageId).toBe("m2");
  });

  it("keeps every question in a batch tool call", async () => {
    const data: Message[] = [
      {
        id: "m2",
        sessionRef: "provider:session",
        role: "assistant",
        parts: [
          {
            type: "tool",
            id: "call_q",
            name: "question",
            status: "running",
            input: {
              questions: [
                {
                  header: "Branch",
                  question: "Which branch should I use?",
                  options: [{ label: "New branch" }, { label: "Current branch" }],
                },
                {
                  header: "Tests",
                  question: "Should I add tests?",
                  options: [{ label: "Yes" }, { label: "No" }],
                },
                {
                  header: "Commit",
                  question: "Should I commit after the tests pass?",
                  options: [{ label: "Commit" }, { label: "Leave uncommitted" }],
                },
              ],
            },
          },
        ],
        createdAt: 1_793_000_000_000,
      },
      {
        id: "m1",
        sessionRef: "provider:session",
        role: "user",
        parts: [{ type: "text", text: "Go" }],
        createdAt: 1_793_000_000_000,
      },
    ];
    const messages = vi.fn(async () => ({
      data,
      cursor: { next: null, previous: null },
    }));
    const service = new QuestionService(
      { messages } as unknown as SessionService,
      { now: () => 1_000 },
    );

    const prompt = await service.get("provider:session");

    expect(prompt?.questions.map((question) => question.text)).toEqual([
      "Which branch should I use?",
      "Should I add tests?",
      "Should I commit after the tests pass?",
    ]);
    expect(new Set(prompt?.questions.map((question) => question.id)).size).toBe(3);
    expect(prompt?.questions[2]?.choices.map((choice) => choice.label)).toEqual([
      "Commit",
      "Leave uncommitted",
    ]);
  });

  it("marks destructive tool choices for confirmation", async () => {
    const data: Message[] = [
      {
        id: "m2",
        sessionRef: "provider:session",
        role: "assistant",
        parts: [
          {
            type: "tool",
            id: "call_q",
            name: "question",
            status: "running",
            input: {
              question: "Delete the production volume?",
              options: [{ label: "Delete production volume" }, { label: "Cancel" }],
            },
          },
        ],
        createdAt: 1_793_000_000_000,
      },
    ];
    const messages = vi.fn(async () => ({
      data,
      cursor: { next: null, previous: null },
    }));
    const service = new QuestionService(
      { messages } as unknown as SessionService,
      { now: () => 1_000 },
    );

    const prompt = await service.get("provider:session");

    expect(prompt?.questions[0].risk).toBe("destructive");
    expect(prompt?.questions[0].choices[0]).toMatchObject({
      destructive: true,
      requiresConfirmation: true,
    });
  });
});

describe("QuestionService native forms", () => {
  it("returns a provider-native attention question without scanning prose", async () => {
    const messages = vi.fn(async () => ({
      data: [message("m1", "Should I switch to the mirror?")],
      cursor: { next: null, previous: null },
    }));
    const attentionList = vi.fn(async () => ({
      data: [formAttention("provider:form", "provider:form:frm_1")],
    }));
    const service = new QuestionService(
      { messages } as unknown as SessionService,
      { now: () => 1_000, attention: { list: attentionList } },
    );

    const prompt = await service.get("provider:form");

    expect(messages).not.toHaveBeenCalled();
    expect(prompt).toMatchObject({
      sessionRef: "provider:form",
      messageId: "provider:form:frm_1",
      attentionID: "provider:form:frm_1",
      questions: [{ text: "Which model should the next turn use?" }],
    });
    expect(prompt?.questions[0]?.choices.map((choice) => choice.text)).toEqual([
      "Claude Sonnet",
    ]);
  });

  it("ignores prose questions when no provider question exists", async () => {
    const messages = vi.fn(async () => ({
      data: [message("m1", "Done. Should I switch to the mirror?")],
      cursor: { next: null, previous: null },
    }));
    const attentionList = vi.fn(async () => ({ data: [] }));
    const service = new QuestionService(
      { messages } as unknown as SessionService,
      { now: () => 1_000, attention: { list: attentionList } },
    );

    expect(await service.get("provider:prose")).toBeNull();
    expect(messages).toHaveBeenCalledTimes(1);
    await expect(service.summaries(["provider:prose"])).resolves.toEqual({
      data: [],
      failed: [],
    });
  });
});

describe("QuestionService summaries", () => {
  it("returns compact summaries and reports provider failures", async () => {
    const messages = vi.fn(async (ref: string) => {
      if (ref === "provider:offline") throw new Error("provider offline");
      return {
        data: [questionToolMessage(`${ref}:m1`)],
        cursor: { next: null, previous: null },
      };
    });
    const service = new QuestionService(
      { messages } as unknown as SessionService,
      { now: () => 1_000, summaryTtlMs: 5_000 },
    );

    const result = await service.summaries([
      "provider:one",
      "provider:offline",
    ]);
    expect(result.failed).toEqual(["provider:offline"]);
    expect(result.data).toHaveLength(1);
    expect(result.data[0]).toMatchObject({
      sessionRef: "provider:one",
      questionCount: 1,
      text: "Which direction should I take?",
    });
  });

  it("reuses a summary until its TTL expires", async () => {
    let now = 1_000;
    const messages = vi.fn(async (ref: string) => ({
      data: [questionToolMessage(`${ref}:m1`)],
      cursor: { next: null, previous: null },
    }));
    const service = new QuestionService(
      { messages } as unknown as SessionService,
      { now: () => now, summaryTtlMs: 5_000 },
    );

    await service.summaries(["provider:one"]);
    await service.summaries(["provider:one"]);
    expect(messages).toHaveBeenCalledTimes(1);

    now = 6_000;
    await service.summaries(["provider:one"]);
    expect(messages).toHaveBeenCalledTimes(2);
  });
});
