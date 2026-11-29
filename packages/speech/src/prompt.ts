import type { SpeechSummaryRequest } from "./text";

/**
 * Prompt for an LLM-backed spoken summary.
 *
 * The raw reply is included because code and file names can be important
 * context; the instructions tell the model not to read them aloud. The module
 * never calls a model itself.
 */
export function buildSpeechSummaryPrompt(
  request: SpeechSummaryRequest,
): string {
  const limit = Math.min(700, request.maxChars);
  const draft = request.strippedText.trim();
  return [
    "Prepare an assistant reply to be read aloud.",
    "Return only the spoken summary: no Markdown, preamble, quotation marks, or code.",
    "Keep decisions, outcomes, names, numbers, dates, and the next action.",
    "Do not read code blocks, shell commands, file paths, URLs, tables, logs, or long identifiers aloud.",
    "Use two to four short sentences and stay under " + limit + " characters.",
    "",
    draft
      ? ["Spoken draft (code and non-speakable content removed):", draft].join(
          "\n",
        )
      : "The reply contained only code or non-speakable content. Say that briefly.",
  ].join("\n");
}
