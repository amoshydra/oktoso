import type {
  Attention,
  AttentionField,
  SendInput,
} from "@amoshydra/oktoso-contracts";

/**
 * A provider-native question form that a human still has to answer.
 *
 * OpenCode queues a plain prompt sent while its form is pending; it does not
 * deliver the text to the form or the model. Only the provider's form reply
 * resolves it, so the hub has to recognize this state before sending.
 */
export function isPendingAnswerForm(item: Attention): boolean {
  return (
    item.type === "question" &&
    (item.fields?.length ?? 0) > 0 &&
    item.actions.some((action) => action.id === "answer")
  );
}

export function pickPendingAnswerForm(
  items: Attention[],
  sessionRef: string,
): Attention | undefined {
  return items.find(
    (item) => item.sessionRef === sessionRef && isPendingAnswerForm(item),
  );
}

function normalizeLabel(value: string): string {
  return value
    .trim()
    .toLowerCase()
    .replace(/[.!?…]+$/g, "")
    .replace(/\s+/g, " ");
}

function answerTexts(input: SendInput): string[] {
  const text = input.text.trim();
  if (!text) return [];
  if (input.answers && input.answers.length > 1) {
    // A batch is one numbered message; split it back into per-question values.
    const lines = input.text
      .split(/\r?\n/)
      .map((line) => line.replace(/^\s*\d+[.)]\s*/, "").trim())
      .filter(Boolean);
    if (lines.length !== input.answers.length) return [];
    return lines;
  }
  return [text];
}

function mapFieldValue(
  field: AttentionField,
  raw: string,
): unknown | undefined {
  const text = raw.trim();
  if (!text) return undefined;
  const normalized = normalizeLabel(text);
  const option = field.options?.find(
    (candidate) =>
      normalizeLabel(candidate.label) === normalized ||
      normalizeLabel(candidate.value) === normalized,
  );

  if (field.type === "select") {
    // Provider question forms accept a free-form answer even when they also
    // list options; only an exact option gets its provider value.
    return option ? option.value : text;
  }
  if (field.type === "multiselect") {
    const parts = text
      .split(/\s*,\s*/)
      .map((part) => part.trim())
      .filter(Boolean);
    const values: string[] = [];
    for (const part of parts) {
      const normalizedPart = normalizeLabel(part);
      const match = field.options?.find(
        (candidate) =>
          normalizeLabel(candidate.label) === normalizedPart ||
          normalizeLabel(candidate.value) === normalizedPart,
      );
      values.push(match ? match.value : part);
    }
    return values.length > 0 ? values : undefined;
  }
  if (field.type === "text" || field.type === "textarea") {
    return text;
  }
  if (field.type === "number") {
    const value = Number(text);
    // Keep non-numeric voice/text replies as the provider's free-form answer.
    return Number.isFinite(value) ? value : text;
  }
  if (field.type === "boolean") {
    if (["true", "yes", "y", "1", "on"].includes(normalized)) return true;
    if (["false", "no", "n", "0", "off"].includes(normalized)) return false;
    if (option) return option.value === "true";
    return text;
  }
  return text;
}

/**
 * Map a chat/answer payload onto a provider form's fields. Provider-native
 * questions always accept a free-form answer: an exact option maps to its
 * value, while any other text is submitted as the free-form value instead of
 * failing the send.
 */
export function formFieldsForSend(
  item: Attention,
  input: SendInput,
): Record<string, unknown> | undefined {
  if (!isPendingAnswerForm(item)) return undefined;
  const fields = item.fields ?? [];
  const texts = answerTexts(input);
  if (fields.length === 0 || texts.length === 0) return undefined;
  if (fields.length === 1) {
    const field = fields[0]!;
    const value = mapFieldValue(field, texts[0]!);
    if (value === undefined) return undefined;
    return { [field.id]: value };
  }

  const values: Record<string, unknown> = {};
  let cursor = 0;
  for (const field of fields) {
    const hasText = cursor < texts.length;
    if (!hasText && !field.required) continue;
    const raw = hasText
      ? texts[cursor]!
      : texts[texts.length - 1]!;
    const value = mapFieldValue(field, raw);
    if (value === undefined) continue;
    values[field.id] = value;
    if (hasText) cursor += 1;
  }
  return Object.keys(values).length > 0 ? values : undefined;
}
