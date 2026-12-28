import type { Attention } from "@amoshydra/oktoso-contracts";
import { describe, expect, it } from "vitest";
import { attentionQuestionPrompt } from "./native-question";

function attention(overrides: Partial<Attention> = {}): Attention {
  return {
    id: "desktop-opencode:form:ses_index:frm_1",
    sessionRef: "desktop-opencode:ses_index",
    type: "question",
    priority: "blocking",
    title: "Refactor session index",
    summary: "Choose the next model · Which model should the next turn use?",
    createdAt: 1000,
    actions: [
      { id: "answer", label: "Submit answer", style: "primary" },
      { id: "dismiss", label: "Cancel request", style: "danger" },
    ],
    fields: [
      {
        id: "model",
        label: "Model",
        type: "select",
        required: true,
        options: [
          { value: "claude-sonnet", label: "Claude Sonnet" },
          { value: "deepseek", label: "DeepSeek", description: "Faster" },
        ],
      },
      {
        id: "remember",
        label: "Remember this choice",
        type: "boolean",
        required: false,
      },
    ],
    payload: {
      id: "frm_1",
      sessionID: "ses_index",
      title: "Choose the next model",
      description: "Which model should the next turn use?",
      fields: [],
    },
    ...overrides,
  };
}

describe("provider-native attention questions", () => {
  it("maps OpenCode form fields, options, and boolean choices", () => {
    const prompt = attentionQuestionPrompt(attention(), 2000);
    expect(prompt).toMatchObject({
      sessionRef: "desktop-opencode:ses_index",
      messageId: "desktop-opencode:form:ses_index:frm_1",
      attentionID: "desktop-opencode:form:ses_index:frm_1",
      askedAt: 1000,
      generatedAt: 2000,
    });
    expect(prompt?.questions).toHaveLength(2);
    expect(prompt?.questions[0]).toMatchObject({
      id: "desktop-opencode:form:ses_index:frm_1:q0",
      text: "Which model should the next turn use?",
      context: "Model",
      kind: "choice",
      allowsFreeText: true,
      multiSelect: false,
      confidence: "high",
      source: "explicit",
    });
    expect(prompt?.questions[0]?.choices).toEqual([
      {
        id: "desktop-opencode:form:ses_index:frm_1:q0:c0",
        label: "Claude Sonnet",
        text: "Claude Sonnet",
        kind: "choice",
        source: "explicit",
      },
      {
        id: "desktop-opencode:form:ses_index:frm_1:q0:c1",
        label: "DeepSeek",
        text: "DeepSeek",
        description: "Faster",
        kind: "choice",
        source: "explicit",
      },
    ]);
    expect(prompt?.questions[1]).toMatchObject({
      id: "desktop-opencode:form:ses_index:frm_1:q1",
      text: "Remember this choice",
      kind: "boolean",
      allowsFreeText: true,
    });
    expect(prompt?.questions[1]?.choices.map((choice) => choice.text)).toEqual(
      ["Yes", "No"],
    );
  });

  it("uses the Hermes clarify question instead of the generic Answer field", () => {
    const prompt = attentionQuestionPrompt(
      attention({
        id: "rpi-hermes:clarify:run_1:prompt_1",
        sessionRef: "rpi-hermes:run_1",
        title: "Hermes question",
        summary: "Hermes question · Which target should Hermes use?",
        fields: [
          {
            id: "answer",
            label: "Answer",
            type: "select",
            required: true,
            options: [
              { value: "pi-1", label: "pi-1" },
              { value: "pi-2", label: "pi-2" },
            ],
            custom: true,
          },
        ],
        payload: { runID: "run_1", promptID: "prompt_1" },
      }),
      2000,
    );
    expect(prompt?.attentionID).toBe("rpi-hermes:clarify:run_1:prompt_1");
    expect(prompt?.questions[0]).toMatchObject({
      text: "Which target should Hermes use?",
      kind: "choice",
      allowsFreeText: true,
      source: "explicit",
    });
    expect(prompt?.questions[0]?.context).toBeUndefined();
    expect(prompt?.questions[0]?.choices.map((choice) => choice.text)).toEqual([
      "pi-1",
      "pi-2",
    ]);
  });

  it("marks destructive form answers for confirmation and changes revision", () => {
    const destructive = attentionQuestionPrompt(
      attention({
        summary: "Choose · Delete the production volume?",
        fields: [
          {
            id: "confirm",
            label: "Delete the production volume?",
            type: "boolean",
            required: true,
          },
        ],
        payload: undefined,
      }),
      2000,
    );
    expect(destructive?.questions[0]?.risk).toBe("destructive");
    expect(destructive?.questions[0]?.choices[0]).toMatchObject({
      text: "Yes",
      destructive: true,
      requiresConfirmation: true,
    });

    const changed = attentionQuestionPrompt(
      attention({
        fields: [
          {
            id: "model",
            label: "Model",
            type: "select",
            required: true,
            options: [{ value: "other", label: "Other" }],
          },
        ],
      }),
      2000,
    );
    const original = attentionQuestionPrompt(attention(), 2000);
    expect(changed?.revision).not.toBe(original?.revision);
  });

  it("ignores non-question items and questions without an answer action", () => {
    expect(
      attentionQuestionPrompt(attention({ type: "permission" }), 2000),
    ).toBeUndefined();
    expect(
      attentionQuestionPrompt(
        attention({ actions: [{ id: "dismiss", label: "Cancel" }] }),
        2000,
      ),
    ).toBeUndefined();
  });
});
