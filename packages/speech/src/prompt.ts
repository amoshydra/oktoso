import type { SpeechSummaryRequest } from "./text";

/**
 * Prompt for an LLM-backed spoken version of an assistant reply.
 *
 * The raw reply is included because code and file names can be important
 * context. The model is asked to preserve the reply's detail and only change
 * the form so it can be listened to; it is not asked to summarize or compress.
 * The module never calls a model itself.
 */
export function buildSpeechSummaryPrompt(
  request: SpeechSummaryRequest,
): string {
  const reply = request.rawText.trim();
  return [
    "Rewrite the assistant reply for listening.",
    "Return only the spoken version: no Markdown, preamble, quotation marks, or fenced code blocks.",
    "The spoken version must not exceed " + request.maxChars + " characters. This is a hard limit, not a target; do not pad or repeat material to reach it.",
    "Preserve every factual detail, decision, number, date, name, instruction, caveat, and next action. Do not shorten, compress, or omit parts of the reply except as needed to stay within the limit. Do not add new facts, advice, or a conclusion.",
    "Keep the original order and meaning. If the reply is already plain conversational prose, keep it nearly verbatim.",
    "Turn headings, lists, links, and inline code into natural spoken sentences. Read link labels, not URLs.",
    "Use code blocks and tables as context. Describe what they do or show, including their key inputs, outputs, and values; do not read punctuation or every line verbatim.",
    "",
    reply
      ? ["Full reply:", reply].join("\n")
      : "The reply was empty. Say that briefly.",
  ].join("\n");
}
