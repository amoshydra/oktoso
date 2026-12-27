import type { SpeechSummaryRequest } from "./text";

/**
 * System instruction paired with the user formatter prompt. Keeping the
 * language/script rule in the system role prevents the model from translating
 * non-Latin text (especially Chinese phrases inside English replies).
 */
export const SPEECH_FORMATTER_SYSTEM_PROMPT =
  "You format assistant replies for text-to-speech. Preserve the language and writing script of every sentence and phrase exactly as written. English stays English, Chinese stays Chinese, and mixed-language replies stay mixed. Never translate, transliterate, or romanize in either direction. Do not remove any phrase. Only change the form so it can be listened to.";

/**
 * Prompt for an LLM-backed spoken version of an assistant reply.
 *
 * The raw reply is included because code and file names can be important
 * context. The model is asked to preserve the reply's detail and only change
 * the form so it can be listened to; it is not asked to summarize or compress.
 * The module never calls a model itself.
 */
/**
 * A short script-specific reminder placed next to the reply so the model
 * keeps non-Latin text in its original characters, including mixed-language
 * replies where it is tempted to translate a foreign-language span.
 */
function languageReminder(reply: string): string {
  if (/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(reply)) {
    const script = /[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(reply)
      ? "Japanese"
      : "Chinese";
    return `The reply contains ${script} text. Keep every ${script} character and phrase in its original ${script} wording and script; do not translate or romanize it, even inside English or other-language sentences.`;
  }
  if (/\p{Script=Hangul}/u.test(reply)) {
    return "The reply contains Korean text. Keep every Korean character and phrase in its original Korean wording and script; do not translate or romanize it.";
  }
  return "Keep the reply's original language and script; do not translate any part of it.";
}

export function buildSpeechSummaryPrompt(
  request: SpeechSummaryRequest,
): string {
  const reply = request.rawText.trim();
  return [
    "IMPORTANT: Preserve the reply's original language and writing system in the output. Chinese text must remain Chinese characters; do not translate it to English or convert it to pinyin. Mixed-language replies must keep every phrase in its original language.",
    "Rewrite the assistant reply for listening.",
    "Return only the spoken version: no Markdown, preamble, quotation marks, or fenced code blocks.",
    "The spoken version must not exceed " + request.maxChars + " characters. This is a ceiling, not a target; do not pad or repeat material to reach it.",
    "Preserve every factual detail, decision, number, date, name, instruction, caveat, and next action. Do not shorten, compress, or omit parts of the reply except as needed to stay within the limit. Do not add new facts, advice, or a conclusion.",
    "Preserve the reply's language and writing system everywhere, including mixed-language replies. Never translate, transliterate, romanize, or replace Chinese characters, Japanese kana or kanji, Korean Hangul, or any other non-Latin script with English or pinyin, even when the surrounding text is in another language. If the reply is in Chinese, the entire spoken version must be in Chinese characters. If the reply mixes languages, keep each phrase in its original language and script and translate nothing.",
    "Keep the original order and meaning. If the reply is already plain conversational prose, keep it nearly verbatim.",
    "Turn headings, lists, links, and inline code into natural spoken sentences. Read link labels, not URLs.",
    "Use code blocks and tables as context. Describe what they do or show, including their key inputs, outputs, and values; do not read punctuation or every line verbatim.",
    "Never spell punctuation or code symbols as words (for example: curly brace, slash, underscore, colon, quote, backtick, or bracket). Read inline JSON or code only for its meaningful fields and values, or describe it briefly; do not narrate braces or punctuation.",
    "Never repeat the same word or phrase. Produce one finite spoken version with a clear ending.",
    "Language reminder: " + languageReminder(reply),
    "",
    reply
      ? [
          "Full reply:",
          reply,
          "",
          "Output the spoken version in the reply's original language(s) and script(s); do not translate any phrase.",
        ].join("\n")
      : "The reply was empty. Say that briefly.",
  ].join("\n");
}
