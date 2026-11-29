import { createSpeechSegmenter, type SpeechSegmenter } from "./segmenter";
import { stripMarkdownForSpeech } from "./text";

export interface SpeechStreamSegmenterOptions {
  /** Maximum characters for the first segment. */
  firstChunkChars?: number;
  /** Target characters for later segments. */
  chunkChars?: number;
  /** Hard cap for the complete streamed text. */
  maxChars?: number;
  /** Do not start the first audio request on a fragment shorter than this. */
  minFirstChars?: number;
}

export type SpeechStreamSegmenter = SpeechSegmenter;

/** Create the incremental formatter segmenter used by `/prepare/stream`. */
export function createSpeechStreamSegmenter(
  options: SpeechStreamSegmenterOptions = {},
): SpeechStreamSegmenter {
  return createSpeechSegmenter({
    ...options,
    mode: "stream",
    cleanText: (value) => stripMarkdownForSpeech(value).text,
  });
}
