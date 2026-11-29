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
  const reply = request.rawText.trim();
  return [
    "Prepare an assistant reply to be read aloud.",
    "Return only the spoken summary: no Markdown, preamble, quotation marks, or fenced code blocks.",
    "Keep decisions, outcomes, names, numbers, dates, inline code, links, and the next action.",
    "Use the full reply as context, including code blocks, tables, and formatting. If a block is the point, describe what it does or shows instead of reading it line by line.",
    "Do not read fenced code blocks, tables, logs, or long identifiers aloud verbatim.",
    "Use two to four short sentences and stay under " + limit + " characters.",
    "",
    reply
      ? ["Full reply (may include code, tables, and formatting):", reply].join(
          "\n",
        )
      : "The reply was empty. Say that briefly.",
  ].join("\n");
}
