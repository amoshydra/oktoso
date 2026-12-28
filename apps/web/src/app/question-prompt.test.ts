import { describe, expect, it } from "vitest";
import type { QuestionPrompt } from "@amoshydra/oktoso-contracts";
import {
  questionPromptAnswerInput,
  questionPromptAttention,
} from "./question-prompt";

function prompt(overrides: Partial<QuestionPrompt> = {}): QuestionPrompt {
  return {
    sessionRef: "provider:ses_one",
    messageId: "msg_one",
    revision: "rev_one",
    askedAt: 10,
    generatedAt: 11,
    questions: [
      {
        id: "msg_one:tool:0",
        text: "Which direction should I take?",
        context: "Direction",
        kind: "choice",
        choices: [
          {
            id: "msg_one:tool:0:0",
            label: "Fast",
            text: "Fast path",
            description: "Ship now",
            kind: "choice",
            source: "explicit",
          },
          {
            id: "msg_one:tool:0:1",
            label: "Safe",
            text: "Safe path",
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
    ...overrides,
  };
}

describe("pending tool question prompt", () => {
  it("renders a choice question as a required attention field with custom text", () => {
    const attention = questionPromptAttention(prompt());

    expect(attention.id).toBe("question:msg_one:rev_one");
    expect(attention.type).toBe("question");
    expect(attention.priority).toBe("blocking");
    expect(attention.title).toBe("Direction");
    expect(attention.actions).toEqual([
      { id: "answer", label: "Send answer", style: "primary" },
    ]);
    expect(attention.fields).toEqual([
      {
        id: "msg_one:tool:0",
        label: "Your answer",
        type: "select",
        required: true,
        description: "Which direction should I take?",
        options: [
          { value: "msg_one:tool:0:0", label: "Fast", description: "Ship now" },
          { value: "msg_one:tool:0:1", label: "Safe" },
        ],
        custom: true,
      },
    ]);
  });

  it("keeps every question in a batch and uses text fields for free-form prompts", () => {
    const attention = questionPromptAttention(
      prompt({
        questions: [
          prompt().questions[0]!,
          {
            id: "msg_one:tool:1",
            text: "What should we call it?",
            context: "Name",
            kind: "freeform",
            choices: [],
            allowsFreeText: true,
            allowsVoice: false,
            multiSelect: false,
            risk: "normal",
            confidence: "high",
            source: "explicit",
          },
        ],
      }),
    );

    expect(attention.title).toBe("2 questions");
    expect(attention.actions[0]?.label).toBe("Send 2 answers");
    expect(attention.fields?.map((field) => [field.label, field.type])).toEqual([
      ["Direction", "select"],
      ["Name", "text"],
    ]);
  });

  it("builds single and batch answers with revision metadata", () => {
    const single = prompt();
    expect(
      questionPromptAnswerInput(single, { "msg_one:tool:0": "msg_one:tool:0:0" }),
    ).toEqual({
      text: "Fast path",
      answer: {
        questionId: "msg_one:tool:0",
        messageId: "msg_one",
        revision: "rev_one",
        choiceId: "msg_one:tool:0:0",
        source: "choice",
      },
    });

    const batch = prompt({
      questions: [
        single.questions[0]!,
        {
          id: "msg_one:tool:1",
          text: "What should we call it?",
          context: "Name",
          kind: "freeform",
          choices: [],
          allowsFreeText: true,
          allowsVoice: false,
          multiSelect: false,
          risk: "normal",
          confidence: "high",
          source: "explicit",
        },
      ],
    });
    expect(
      questionPromptAnswerInput(batch, {
        "msg_one:tool:0": "custom answer",
        "msg_one:tool:1": "Atlas",
      }),
    ).toEqual({
      text: "1. custom answer\n2. Atlas",
      answers: [
        {
          questionId: "msg_one:tool:0",
          messageId: "msg_one",
          revision: "rev_one",
          source: "text",
        },
        {
          questionId: "msg_one:tool:1",
          messageId: "msg_one",
          revision: "rev_one",
          source: "text",
        },
      ],
    });
  });

  it("maps a multi-select choice question and joins selected answers", () => {
    const multi = prompt({
      questions: [
        {
          ...prompt().questions[0]!,
          multiSelect: true,
        },
      ],
    });
    const attention = questionPromptAttention(multi);
    expect(attention.fields?.[0]?.type).toBe("multiselect");
    expect(
      questionPromptAnswerInput(multi, {
        "msg_one:tool:0": ["msg_one:tool:0:0", "msg_one:tool:0:1"],
      }),
    ).toEqual({
      text: "Fast path, Safe path",
      answer: {
        questionId: "msg_one:tool:0",
        messageId: "msg_one",
        revision: "rev_one",
        source: "text",
      },
    });
  });

  it("requires an answer for every question", () => {
    expect(questionPromptAnswerInput(prompt(), {})).toBeUndefined();
    const batch = prompt({
      questions: [
        prompt().questions[0]!,
        {
          ...prompt().questions[0]!,
          id: "msg_one:tool:1",
          text: "Second?",
          context: "Second",
          choices: [],
        },
      ],
    });
    expect(
      questionPromptAnswerInput(batch, {
        "msg_one:tool:0": "msg_one:tool:0:1",
      }),
    ).toBeUndefined();
  });
});
