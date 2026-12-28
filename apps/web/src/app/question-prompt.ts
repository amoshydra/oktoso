import type {
  Attention,
  AttentionField,
  QuestionPrompt,
  SendAnswer,
  SendInput,
} from "@amoshydra/oktoso-contracts";

/**
 * Project a pending tool question into the attention-card grammar used by the
 * inline question form. The synthetic id is revision-scoped so a changed
 * question gets a fresh draft instead of reusing stale field values.
 */
export function questionPromptAttention(prompt: QuestionPrompt): Attention {
  const multiple = prompt.questions.length > 1;
  const first = prompt.questions[0]!;
  const title = multiple
    ? `${prompt.questions.length} questions`
    : first.context?.trim() || "Agent question";
  const summary = multiple
    ? "Answer every question below."
    : "Choose an answer or type your own.";
  const fields: AttentionField[] = prompt.questions.map((question, index) => {
    const text = question.text.trim();
    const context = question.context?.trim();
    if (question.choices.length === 0) {
      return {
        id: question.id,
        label: multiple ? (context ?? `Question ${index + 1}`) : "Your answer",
        type: "text",
        required: true,
        placeholder: "Type your answer",
        ...(text ? { description: text } : {}),
      };
    }
    return {
      id: question.id,
      label: multiple ? (context ?? `Question ${index + 1}`) : "Your answer",
      type: question.multiSelect ? "multiselect" : "select",
      required: true,
      ...(text ? { description: text } : {}),
      options: question.choices.map((choice) => ({
        value: choice.id,
        label: choice.label,
        ...(choice.description ? { description: choice.description } : {}),
      })),
      ...(question.allowsFreeText ? { custom: true } : {}),
    };
  });
  return {
    id: `question:${prompt.messageId}:${prompt.revision}`,
    sessionRef: prompt.sessionRef,
    type: "question",
    priority: "blocking",
    title,
    summary,
    createdAt: prompt.askedAt,
    actions: [
      {
        id: "answer",
        label: multiple
          ? `Send ${prompt.questions.length} answers`
          : "Send answer",
        style: "primary",
      },
    ],
    fields,
  };
}

/**
 * Build the hub send input from the synthetic card's field values. Every
 * question in a batch must be answered; the revision metadata lets the hub
 * reject a stale prompt instead of delivering an outdated answer.
 */
export function questionPromptAnswerInput(
  prompt: QuestionPrompt,
  fields: Record<string, unknown>,
): SendInput | undefined {
  const answers: SendAnswer[] = [];
  const texts: string[] = [];
  for (const question of prompt.questions) {
    const raw = fields[question.id];
    const selected = Array.isArray(raw)
      ? raw
          .filter((value): value is string => typeof value === "string")
          .map((value) => value.trim())
          .filter(Boolean)
      : typeof raw === "string"
        ? raw.trim()
          ? [raw.trim()]
          : []
        : [];
    if (selected.length === 0) return undefined;
    const picked = selected.map((value) =>
      question.choices.find((candidate) => candidate.id === value),
    );
    const textsForQuestion = picked.map((choice, index) =>
      choice ? choice.text || choice.label : selected[index]!,
    );
    texts.push(
      question.multiSelect
        ? textsForQuestion.join(", ")
        : textsForQuestion[0]!,
    );
    const choice = selected.length === 1 ? picked[0] : undefined;
    answers.push({
      questionId: question.id,
      messageId: prompt.messageId,
      revision: prompt.revision,
      ...(choice ? { choiceId: choice.id } : {}),
      source: choice
        ? choice.kind === "boolean"
          ? "boolean"
          : choice.kind === "suggestion"
            ? "suggestion"
            : "choice"
        : "text",
    });
  }
  if (answers.length === 0) return undefined;
  const text =
    answers.length === 1
      ? texts[0]!
      : texts.map((line, index) => `${index + 1}. ${line}`).join("\n");
  return answers.length === 1
    ? { text, answer: answers[0]! }
    : { text, answers };
}
