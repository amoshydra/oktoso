import { createHash } from "node:crypto";
import type {
  AnswerChoice,
  Attention,
  AttentionField,
  PendingQuestion,
  QuestionPrompt,
  QuestionRisk,
} from "@amoshydra/oktoso-contracts";
import { isDestructiveText, isSensitiveText } from "../lib/destructive";

const GENERIC_FIELD_LABEL = /^(?:answer|reply|response|question|value|input)$/i;

function record(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function trimmed(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

function payloadDetail(payload: unknown): string | undefined {
  const raw = record(payload);
  if (!raw) return undefined;
  return (
    trimmed(raw.question) ?? trimmed(raw.description) ?? trimmed(raw.message)
  );
}

/**
 * The enriched provider question summary is `<provider title> · <detail>`;
 * the detail is the user-facing prompt. Older attention items may have only a
 * plain summary.
 */
function summaryDetail(summary: string): string | undefined {
  const value = summary.trim();
  if (!value) return undefined;
  const separator = value.lastIndexOf(" · ");
  return trimmed(separator >= 0 ? value.slice(separator + 3) : value);
}

function questionText(
  item: Attention,
  field: AttentionField,
  index: number,
  fieldCount: number,
): string {
  const description = trimmed(field.description);
  const label = trimmed(field.label);
  if (fieldCount === 1) {
    const detail =
      description ?? payloadDetail(item.payload) ?? summaryDetail(item.summary);
    if (detail) return detail;
    return label ?? item.title;
  }
  if (index === 0 && !description) {
    const detail = payloadDetail(item.payload) ?? summaryDetail(item.summary);
    if (detail) return detail;
  }
  return description ?? label ?? summaryDetail(item.summary) ?? item.title;
}

function formChoice(
  questionID: string,
  index: number,
  label: string,
  description: string | undefined,
  kind: "choice" | "boolean",
): AnswerChoice {
  const destructive = isDestructiveText(label);
  const sensitive = isSensitiveText(label);
  return {
    id: `${questionID}:c${index}`,
    label: label.length > 80 ? `${label.slice(0, 79)}…` : label,
    text: label,
    ...(description ? { description } : {}),
    kind,
    source: "explicit",
    ...(destructive ? { destructive: true, requiresConfirmation: true } : {}),
    ...(sensitive ? { sensitive: true } : {}),
  };
}

function fieldChoices(
  questionID: string,
  field: AttentionField,
): { kind: PendingQuestion["kind"]; choices: AnswerChoice[] } {
  if (field.type === "boolean") {
    return {
      kind: "boolean",
      choices: [
        formChoice(questionID, 0, "Yes", undefined, "boolean"),
        formChoice(questionID, 1, "No", undefined, "boolean"),
      ],
    };
  }
  if (field.type === "select" || field.type === "multiselect") {
    const options = field.options ?? [];
    if (options.length > 0) {
      return {
        kind: "choice",
        choices: options.map((option, index) =>
          formChoice(
            questionID,
            index,
            trimmed(option.label) ?? trimmed(option.value) ?? "Option",
            trimmed(option.description),
            "choice",
          ),
        ),
      };
    }
  }
  return { kind: "freeform", choices: [] };
}

function riskFor(question: string, choices: AnswerChoice[]): QuestionRisk {
  if (
    isDestructiveText(question) ||
    choices.some((choice) => choice.destructive === true)
  ) {
    return "destructive";
  }
  if (
    isSensitiveText(question) ||
    choices.some((choice) => choice.sensitive === true)
  ) {
    return "sensitive";
  }
  return "normal";
}

function fieldQuestion(
  item: Attention,
  field: AttentionField,
  index: number,
  fieldCount: number,
): PendingQuestion {
  const questionID = `${item.id}:q${index}`;
  const text = questionText(item, field, index, fieldCount);
  const { kind, choices } = fieldChoices(questionID, field);
  const risk = riskFor(text, choices);
  if (risk === "destructive") {
    for (const choice of choices) {
      if (choice.kind === "boolean" && choice.text === "Yes") {
        choice.destructive = true;
        choice.requiresConfirmation = true;
      }
    }
  }
  const label = trimmed(field.label);
  const context =
    (fieldCount === 1 || index === 0) &&
    label &&
    label !== text &&
    !GENERIC_FIELD_LABEL.test(label)
      ? label
      : undefined;
  return {
    id: questionID,
    text,
    ...(context ? { context } : {}),
    kind,
    choices,
    allowsFreeText: true,
    allowsVoice: false,
    multiSelect: field.type === "multiselect",
    risk,
    confidence: "high",
    source: "explicit",
  };
}

/**
 * Project a provider-native question form into the pending-question prompt
 * shared by the web, glasses, assistant, and reply surfaces.
 *
 * Provider forms are explicit blocking questions: their fields, options, and
 * attention id are authoritative. Prose questions are never inferred here.
 */
export function attentionQuestionPrompt(
  item: Attention,
  now: number,
): QuestionPrompt | undefined {
  if (item.type !== "question") return undefined;
  if (!item.actions.some((action) => action.id === "answer")) return undefined;
  const fields = item.fields ?? [];
  const fallbackText =
    summaryDetail(item.summary) ?? trimmed(item.title) ?? "Provider question";
  const fallbackRisk = riskFor(fallbackText, []);
  const questions: PendingQuestion[] =
    fields.length > 0
      ? fields.map((field, index) =>
          fieldQuestion(item, field, index, fields.length),
        )
      : [
          {
            id: `${item.id}:q0`,
            text: fallbackText,
            kind: "freeform",
            choices: [],
            allowsFreeText: true,
            allowsVoice: false,
            multiSelect: false,
            risk: fallbackRisk,
            confidence: "high",
            source: "explicit",
          },
        ];
  const revision = createHash("sha256")
    .update(
      JSON.stringify({
        id: item.id,
        summary: item.summary,
        fields,
        actions: item.actions,
        createdAt: item.createdAt,
      }),
    )
    .digest("hex")
    .slice(0, 12);
  return {
    sessionRef: item.sessionRef,
    // The provider attention id is the stable handle for every field answer.
    messageId: item.id,
    revision,
    askedAt: item.createdAt,
    questions,
    attentionID: item.id,
    generatedAt: now,
  };
}
