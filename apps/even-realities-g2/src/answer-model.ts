import {
  replyConfigForSurface,
  type AnswerChoice,
  type AssistantView,
  type PendingQuestion,
  type QuestionPrompt,
  type SendAnswer,
} from "@amoshydra/oktoso-contracts";
import { clampLine, wrapText } from "@amoshydra/oktoso-wearable-core";

export type AnswerAction =
  | "question"
  | "voice"
  | "suggested"
  | "failure"
  | "attention"
  | "batch"
  | "read"
  | "stop"
  | "send"
  | "cancel"
  | "back";

export const READER_VISIBLE_LINES = 7;

export interface ReaderView {
  header: string;
  body: string;
  footer: string;
  offset: number;
  total: number;
}

export type AnswerRow =
  | { kind: "choice"; label: string; choice: AnswerChoice }
  | { kind: "action"; label: string; action: AnswerAction }
  | { kind: "answer"; label: string; questionIndex: number };

export interface AnswerRowOptions {
  /** The hub has a usable transcription endpoint. */
  voice?: boolean;
  /** The hub has a usable reply model for candidate answers. */
  suggested?: boolean;
  /** The chat is showing a recoverable failure the user can inspect. */
  failure?: boolean;
}

/**
 * What the suggestions screen will do with a tapped candidate: send it, or
 * store it as one batch question's answer.
 */
export type SuggestionTarget =
  | { kind: "answer" }
  | { kind: "batch"; questionId: string };

/** The question a suggestions request must target, if any. */
export function suggestionQuestionId(
  target: SuggestionTarget | undefined,
): string | undefined {
  return target?.kind === "batch" ? target.questionId : undefined;
}

/**
 * A provider choice that stands for "none of these": its label is an
 * instruction to type, not an answer. Sending the literal sentinel would tell
 * the agent "Other" instead of what the user meant.
 */
/**
 * Match the whole label, not a prefix: "Other database" is a real choice,
 * "Other" is the free-answer escape.
 */
const FREE_ANSWER_SENTINEL =
  /^(?:other|something else|custom|none of these|type (?:your|an) own(?: answer)?)\s*[.!?…]*$/i;

export function isFreeAnswerSentinel(choice: AnswerChoice): boolean {
  return (
    FREE_ANSWER_SENTINEL.test(choice.label.trim()) ||
    FREE_ANSWER_SENTINEL.test(choice.text.trim())
  );
}

/** Candidate answers are model text; the answer screen hides them when the
 * G2 reply model is disabled or missing a base URL/model. When no G2 override
 * is configured, the glasses inherit the web reply model. */
export function replyModelConfigured(view: AssistantView | undefined): boolean {
  if (!view) return false;
  const reply = replyConfigForSurface(view, "g2");
  return Boolean(
    reply.enabled && reply.baseUrl.trim() && reply.model.trim(),
  );
}

/**
 * Text-only row grammar: numbered values are answers, chevrons open a page or
 * an action. The host gives every row the same chrome, so this is the only
 * distinction available in monochrome.
 */
const ACTION_PREFIX = "› ";

export function actionRow(action: AnswerAction, label: string): AnswerRow {
  return { kind: "action", action, label: clampLine(`${ACTION_PREFIX}${label}`, 54) };
}

/**
 * True when a text needs the two-line summary plus the reader. Questions and
 * reply suggestions share the row grammar, so they share this check too.
 */
export function textOverflows(text: string): boolean {
  return wrapText(text, 54, 1000).length > 2;
}

export function questionOverflows(questionText: string): boolean {
  return textOverflows(questionText);
}

/**
 * Whether the rendered question summary loses text. The single-answer summary
 * prefixes the question with `Q`, so a question that wraps to two raw lines can
 * still overflow the two-line summary. The context line has the same issue.
 */
export function questionSummaryOverflows(
  question: PendingQuestion,
  prefix = "",
): boolean {
  const lines = wrapText(`${prefix}${question.text}`, 54, 1000);
  if (lines.length > 2) return true;
  return Boolean(
    question.context &&
      lines.length < 2 &&
      wrapText(question.context, 54, 1000).length > 1,
  );
}

/** The full text behind `Read question…`, including the context line. */
export function questionReaderText(question: PendingQuestion): string {
  return question.context
    ? `${question.text}\n\n${question.context}`
    : question.text;
}

/**
 * The detail text shown on the REVIEW and READ screens for a choice. A tool
 * option's description wins over the short label; otherwise the full answer
 * text is shown.
 */
export function choiceReviewText(choice: AnswerChoice): string {
  return (
    choice.description?.trim() || choice.text.trim() || choice.label.trim()
  );
}

export function buildReviewSummary(text: string): string {
  const lines = wrapText(text, 54, 1000);
  const body = lines.slice(0, 2);
  if (lines.length > 2) {
    const last = body[1] ?? "";
    body[1] = last.length < 53 ? `${last}…` : `${last.slice(0, 52)}…`;
  }
  return body.join("\n");
}

export function buildReviewRows(text: string): AnswerRow[] {
  const lines = wrapText(text, 54, 1000);
  const rows: AnswerRow[] = [actionRow("send", "Send")];
  if (lines.length > 2) rows.push(actionRow("read", "Read full text…"));
  rows.push(actionRow("back", "Back"));
  return rows;
}

export function buildReaderView(
  header: string,
  text: string,
  offset = 0,
): ReaderView {
  const lines = wrapText(text, 54, 1000);
  const total = lines.length;
  const maxOffset = Math.max(0, total - READER_VISIBLE_LINES);
  const clampedOffset = Math.min(Math.max(0, offset), maxOffset);
  const visible = lines.slice(
    clampedOffset,
    clampedOffset + READER_VISIBLE_LINES,
  );
  const first = total === 0 ? 0 : clampedOffset + 1;
  const last = Math.min(total, clampedOffset + READER_VISIBLE_LINES);
  const counter = `${first}-${last}/${total}`;
  return {
    header: clampLine(header, 40),
    body: visible.join("\n"),
    footer: `Swipe read · Back ×2 · ${counter}`,
    offset: clampedOffset,
    total,
  };
}

export function buildAnswerRows(
  question: PendingQuestion,
  prompt: QuestionPrompt,
  options: AnswerRowOptions = {},
): AnswerRow[] {
  if (prompt.attentionID) {
    return [
      actionRow("attention", "Answer in Inbox"),
      ...failureRows(options),
    ];
  }

  if (prompt.questions.length > 1) {
    // The phone batch card is always on the phone surface, so the glass only
    // offers the one-question-at-a-time path.
    const count = prompt.questions.length;
    return [
      actionRow("batch", `Answer ${count} questions`),
      ...failureRows(options),
    ];
  }

  const questionRow: AnswerRow | undefined = questionSummaryOverflows(
    question,
    "Q  ",
  )
    ? actionRow("question", "Read question…")
    : undefined;
  const choices: AnswerRow[] = question.choices
    .filter((choice) => !isFreeAnswerSentinel(choice))
    .slice(0, 6)
    .map((choice, index) => ({
      kind: "choice" as const,
      label: clampLine(`${index + 1}  ${choice.label}`, 54),
      choice,
    }));

  // Typing is a phone surface: the phone card and composer own free text, so
  // the glass never grows a Type row.
  const voiceRow: AnswerRow | undefined = options.voice
    ? actionRow("voice", "Speak answer")
    : undefined;
  const suggestedRow: AnswerRow | undefined = options.suggested
    ? actionRow("suggested", "Suggested answers")
    : undefined;

  const rows: AnswerRow[] = [];
  if (questionRow) rows.push(questionRow);
  rows.push(...choices);
  if (choices.length === 0) {
    // Free-form: voice is the fastest glass path, and no choice sits under the
    // first tap, so it is safe to lead with it.
    if (voiceRow) rows.push(voiceRow);
  } else {
    // With choices present the first tap must never open the microphone.
    if (voiceRow) rows.push(voiceRow);
  }
  if (suggestedRow) rows.push(suggestedRow);
  rows.push(...failureRows(options));
  return rows;
}

function failureRows(options: AnswerRowOptions): AnswerRow[] {
  return options.failure ? [actionRow("failure", "Failure")] : [];
}

/**
 * One question of a batch. Choices are numbered from 1 for this question; the
 * action rows below the fold keep Back reachable on every step. The phone batch
 * card is a separate surface, so the glass has no phone row. A sentinel is a
 * free-text escape here too, and voice follows the free-text row so the first
 * tap never opens the microphone by accident.
 */
export function buildBatchQuestionRows(
  question: PendingQuestion,
  options: AnswerRowOptions = {},
): AnswerRow[] {
  const choices: AnswerRow[] = question.choices
    .filter((choice) => !isFreeAnswerSentinel(choice))
    .slice(0, 6)
    .map((choice, index) => ({
      kind: "choice" as const,
      label: clampLine(`${index + 1}  ${choice.label}`, 54),
      choice,
    }));

  const rows: AnswerRow[] = [];
  if (questionSummaryOverflows(question)) {
    rows.push(actionRow("question", "Read question…"));
  }
  rows.push(...choices);
  // Free text is typed on the phone; the glass batch has no Type row.
  if (options.voice) rows.push(actionRow("voice", "Speak answer"));
  if (options.suggested) {
    rows.push(actionRow("suggested", "Suggested answers"));
  }
  rows.push(actionRow("back", "Back"));
  return rows;
}

export type BatchStep =
  | { screen: "batch"; index: number }
  | { screen: "batch-review" };

/**
 * The step after answering question `index`. The flow only advances after an
 * answer, so the last question lands on review with every entry present.
 */
export function batchStepAfter(index: number, total: number): BatchStep {
  const next = index + 1;
  return next > 0 && next < total
    ? { screen: "batch", index: next }
    : { screen: "batch-review" };
}

/** The first question without an answer, or undefined for a complete batch. */
export function firstMissingBatchAnswer(
  answers: Array<{ text: string; choice?: AnswerChoice } | undefined>,
): number | undefined {
  const index = answers.findIndex(
    (answer) => (answer?.choice?.text ?? answer?.text ?? "").trim() === "",
  );
  return index === -1 ? undefined : index;
}

/**
 * Review rows double as edit targets: the number leads the answer, and the
 * last two rows send the batch or step back into the questions.
 */
export function buildBatchReviewRows(
  answers: Array<{ text: string }>,
): AnswerRow[] {
  const rows: AnswerRow[] = answers.map((answer, index) => ({
    kind: "answer" as const,
    label: clampLine(
      `${index + 1}  ${answer.text.trim() || "No answer yet"}`,
      54,
    ),
    questionIndex: index,
  }));
  rows.push(actionRow("send", "Send all"));
  rows.push(actionRow("back", "Back"));
  return rows;
}

export function buildAnswerSummary(
  question: PendingQuestion,
  prompt?: QuestionPrompt,
): string {
  const multiple = (prompt?.questions.length ?? 0) > 1;
  const prefix = multiple ? "Q1  " : "Q  ";
  const lines = wrapText(`${prefix}${question.text}`, 54, 2);
  if (!multiple && lines.length < 2 && question.context) {
    lines.push(clampLine(question.context, 54));
  }
  if (
    multiple &&
    lines.length < 2 &&
    prompt &&
    prompt.questions.length > 1
  ) {
    lines.push(clampLine(`+${prompt.questions.length - 1} more`, 54));
  }
  return lines.join("\n");
}

export interface BatchAnswerDraft {
  questionId: string;
  text: string;
  choice?: AnswerChoice;
}

export function composeBatchAnswer(drafts: BatchAnswerDraft[]): string {
  return drafts
    .map((draft, index) => `${index + 1}. ${draft.text.trim()}`)
    .join("\n");
}

export function buildBatchAnswerMetadata(
  prompt: QuestionPrompt,
  drafts: BatchAnswerDraft[],
): SendAnswer[] {
  return drafts.map((draft) => ({
    questionId: draft.questionId,
    messageId: prompt.messageId,
    revision: prompt.revision,
    ...(draft.choice ? { choiceId: draft.choice.id } : {}),
    source: draft.choice
      ? draft.choice.kind === "boolean"
        ? "boolean"
        : "choice"
      : "text",
  }));
}

export function buildAnswerMetadata(
  prompt: QuestionPrompt,
  choice?: AnswerChoice,
): SendAnswer | undefined {
  const question = prompt.questions[0];
  if (!question) return undefined;
  return {
    questionId: question.id,
    messageId: prompt.messageId,
    revision: prompt.revision,
    ...(choice ? { choiceId: choice.id } : {}),
    source: choice
      ? choice.kind === "boolean"
        ? "boolean"
        : "choice"
      : "text",
  };
}
