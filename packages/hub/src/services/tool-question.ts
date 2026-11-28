import type { Message } from "@amoshydra/oktoso-contracts";

export interface ToolQuestionChoice {
  label: string;
  description?: string;
}

export interface ToolQuestion {
  header?: string;
  text: string;
  choices: ToolQuestionChoice[];
}

/**
 * A provider `question` tool call is a blocking ask. It is not a text question,
 * so the text question parser cannot see it. Scan newest-first and ignore
 * completed or failed calls.
 */
export interface ToolQuestionMatch {
  message: Message;
  question: ToolQuestion;
}

export function findToolQuestion(
  messages: Message[],
): ToolQuestionMatch | undefined {
  for (const message of messages) {
    if (message.role !== "assistant") continue;
    for (const part of message.parts) {
      if (part.type !== "tool" || part.name !== "question") continue;
      if (part.status === "completed" || part.status === "error") continue;
      const question = parseQuestionToolInput(part.input);
      if (question) return { message, question };
    }
  }
  return undefined;
}

export function extractToolQuestion(
  messages: Message[],
): ToolQuestion | undefined {
  return findToolQuestion(messages)?.question;
}

/**
 * A non-interactive run cancels the question tool with an error, but the call
 * still carries the decision and its options. The user can answer it in prose,
 * so reply suggestions should target it. Only the provider's cancellation
 * message qualifies; a question that failed for another reason is not revived.
 */
const CANCELLED_QUESTION =
  /\b(?:cannot ask (?:the )?user|non-interactive|cancelled the question|canceled the question)\b/i;

export function findCancelledQuestion(
  messages: Message[],
): ToolQuestion | undefined {
  // Newest-first: the cancelled call and the fallback prose belong to the same
  // run, so scan back until the user's next message. A later user turn means
  // the decision was already answered in prose and is no longer pending.
  for (const message of messages) {
    if (message.role === "user") return undefined;
    if (message.role !== "assistant") continue;
    for (const part of message.parts) {
      if (part.type !== "tool" || part.name !== "question") continue;
      if (part.status !== "error") continue;
      const detail =
        typeof part.output === "string"
          ? part.output
          : JSON.stringify(part.output ?? "");
      if (!CANCELLED_QUESTION.test(detail)) continue;
      const question = parseQuestionToolInput(part.input);
      if (question) return question;
    }
  }
  return undefined;
}

export function parseQuestionToolInput(
  input: unknown,
): ToolQuestion | undefined {
  if (!input || typeof input !== "object") return undefined;
  const record = input as Record<string, unknown>;
  const questions = Array.isArray(record.questions) ? record.questions : [];
  const first = questions[0];
  const source =
    first && typeof first === "object"
      ? (first as Record<string, unknown>)
      : record;
  const text =
    typeof source.question === "string"
      ? source.question
      : typeof record.question === "string"
        ? record.question
        : "";
  if (!text.trim()) return undefined;
  const header =
    typeof source.header === "string" && source.header.trim()
      ? source.header.trim()
      : undefined;
  const rawOptions = Array.isArray(source.options)
    ? source.options
    : Array.isArray(record.options)
      ? record.options
      : [];
  const choices = rawOptions
    .map((option) => {
      if (!option || typeof option !== "object") return undefined;
      const item = option as Record<string, unknown>;
      const label =
        typeof item.label === "string"
          ? item.label
          : typeof item.value === "string"
            ? item.value
            : "";
      if (!label.trim()) return undefined;
      const description =
        typeof item.description === "string" && item.description.trim()
          ? item.description.trim()
          : undefined;
      return {
        label: label.trim(),
        ...(description ? { description } : {}),
      };
    })
    .filter(
      (choice): choice is ToolQuestionChoice => Boolean(choice),
    );
  return { text: text.trim(), ...(header ? { header } : {}), choices };
}
