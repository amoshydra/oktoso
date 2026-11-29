export interface SpeechStripResult {
  text: string;
  codeBlocks: number;
  inlineCode: number;
  tables: number;
  images: number;
  urls: number;
  htmlTags: number;
  emoji: number;
}

export interface SpeechTextNotes {
  originalChars: number;
  spokenChars: number;
  codeBlocks: number;
  inlineCode: number;
  tables: number;
  images: number;
  urls: number;
  htmlTags: number;
  emoji: number;
  summaryRequested: boolean;
  summaryUsed: boolean;
  summaryFailed: boolean;
  truncated: boolean;
  stageFailures: number;
}

export interface SpeechTextDocument {
  text: string;
  segments: string[];
  notes: SpeechTextNotes;
}

export interface SpeechSummaryRequest {
  rawText: string;
  /** The Markdown-stripped draft, before any summary is applied. */
  strippedText: string;
  codeBlocks: number;
  inlineCode: number;
  tables: number;
  images: number;
  urls: number;
  maxChars: number;
}

export type SpeechSummarizer = (
  request: SpeechSummaryRequest,
) => Promise<string | undefined> | string | undefined;

export interface SpeechStageContext {
  rawText: string;
  notes: SpeechTextNotes;
}

/**
 * A text transform between Markdown stripping and chunking.
 *
 * Stages are deliberately small: a stage may add pronunciation fixes, remove
 * more content, or insert pauses. The TTS engine stays out of this layer.
 */
export interface SpeechTextStage {
  id: string;
  apply(
    text: string,
    context: SpeechStageContext,
  ): string | Promise<string>;
}

export interface SpeechPrepareOptions {
  /** Maximum spoken characters when no summary is used. */
  maxChars?: number;
  /** Target characters for one audio request. */
  chunkChars?: number;
  /** Smaller target for the first audio request, so playback starts sooner. */
  firstChunkChars?: number;
  /** Ask the summarizer when the raw reply reaches this length. */
  summaryThreshold?: number;
  /** Optional LLM-backed summary hook; the caller owns the model call. */
  summarize?: SpeechSummarizer;
  /** Extra transforms run after stripping and an optional summary. */
  stages?: SpeechTextStage[];
}

export const SPEECH_TEXT_DEFAULTS = {
  maxChars: 8_000,
  chunkChars: 900,
  firstChunkChars: 900,
  summaryThreshold: 2_000,
};

function clamp(
  value: number | undefined,
  min: number,
  max: number,
  fallback: number,
): number {
  if (value === undefined || !Number.isFinite(value)) return fallback;
  return Math.min(max, Math.max(min, Math.floor(value)));
}

/**
 * Turn Markdown into speakable prose.
 *
 * Fenced code blocks, tables, HTML tags, and emoji are removed rather than
 * read aloud. Inline code, bare URLs, and HTML text content survive because
 * they are often the part the reader wants to hear. Link labels and image alt
 * text survive too.
 */
export function stripMarkdownForSpeech(input: string): SpeechStripResult {
  let codeBlocks = 0;
  let inlineCode = 0;
  let tables = 0;
  let images = 0;
  let urls = 0;
  let htmlTags = 0;
  let emoji = 0;
  const inlineCodes: string[] = [];

  let text = input.replace(/\r\n?/g, "\n");

  // Fenced code, closed first, then an unclosed trailing fence.
  text = text.replace(
    /^ {0,3}(```|~~~)[^\n]*\n[\s\S]*?^ {0,3}\1[ \t]*$/gm,
    () => {
      codeBlocks += 1;
      return "\n";
    },
  );
  text = text.replace(
    /^ {0,3}(```|~~~)[^\n]*\n[\s\S]*$/m,
    () => {
      codeBlocks += 1;
      return "\n";
    },
  );

  // Pipe tables. A single header/separator pair is enough to call it a table.
  text = text.replace(
    /(?:^[ \t]*\|.*\|[ \t]*(?:\n|$)){2,}/gm,
    () => {
      tables += 1;
      return "\n";
    },
  );

  // Inline code is content, not markup. Protect it from the later HTML and
  // Markdown clean-up, then restore it before returning.
  text = text.replace(/`+([^`]*?)`+/g, (_match, content: string) => {
    inlineCode += 1;
    const index = inlineCodes.push(content.trim()) - 1;
    return `\uE000${index}\uE001`;
  });

  // Images and links: keep the meaningful label, drop the destination.
  text = text.replace(
    /!\[([^\]]*)\]\([^)]+\)/g,
    (_match, alt: string) => {
      images += 1;
      urls += 1;
      return alt.trim();
    },
  );
  text = text.replace(
    /\[([^\]]+)\]\([^)]+\)/g,
    (_match, label: string) => {
      urls += 1;
      return label;
    },
  );
  text = text.replace(
    /\[([^\]]+)\]\[[^\]]*\]/g,
    (_match, label: string) => label,
  );
  text = text.replace(/^[ \t]*\[[^\]]+\]:[ \t]*\S+.*$/gm, "");

  // Autolinks: drop the angle brackets but keep the visible URL.
  text = text.replace(/<(https?:\/\/[^\s<>]+)>/g, "$1");

  // HTML: keep text and image alt text; the tags themselves are not spoken.
  text = text.replace(
    /<img\b[^>]*\balt\s*=\s*(["'])(.*?)\1[^>]*>/gi,
    (_match, _quote: string, alt: string) => {
      images += 1;
      htmlTags += 1;
      return alt;
    },
  );
  text = text.replace(/<br\s*\/?>/gi, "\n");
  text = text.replace(/<[^>]+>/g, () => {
    htmlTags += 1;
    return "";
  });

  // Bare URLs are visible text, so keep them and their punctuation.
  text = text.replace(/\bhttps?:\/\/[^\s<>()]+/g, (match) => {
    urls += 1;
    return match;
  });

  // Markdown structure markers.
  text = text.replace(/^[ \t]{0,3}#{1,6}[ \t]+/gm, "");
  text = text.replace(/^[ \t]{0,3}>[ \t]?/gm, "");
  text = text.replace(/^[ \t]{0,3}(?:[-*+]|\d+[.)])[ \t]+/gm, "");
  text = text.replace(/^[ \t]{0,3}([-*_])(?:[ \t]*\1){2,}[ \t]*$/gm, "");
  text = text.replace(/^[ \t]*\[[ xX]\][ \t]+/gm, "");

  // Emphasis, kept conservative so identifiers keep their underscores.
  text = text.replace(/\*\*([^*]+)\*\*/g, "$1");
  text = text.replace(/__([^_]+)__/g, "$1");
  text = text.replace(
    /(^|[\s(])\*(?!\s)([^*]+?)(?<!\s)\*(?=$|[\s).,!?:;])/g,
    "$1$2",
  );
  text = text.replace(
    /(^|[\s(])_(?!\s)([^_]+?)(?<!\s)_(?=$|[\s).,!?:;])/g,
    "$1$2",
  );
  text = text.replace(/~~([^~]+)~~/g, "$1");

  // Emoji carry no useful speech.
  text = text.replace(
    /[\p{Extended_Pictographic}\uFE0F\u200D]/gu,
    () => {
      emoji += 1;
      return "";
    },
  );

  text = text
    .replace(/[ \t]+/g, " ")
    .replace(/ *\n */g, "\n")
    .replace(/\n{2,}/g, "\n")
    .replace(/ +([.,!?;:])/g, "$1")
    .replace(
      /\uE000(\d+)\uE001/g,
      (_match, index: string) => inlineCodes[Number(index)] ?? "",
    )
    .trim();

  return { text, codeBlocks, inlineCode, tables, images, urls, htmlTags, emoji };
}

/**
 * Split at sentence boundaries, then at spaces for a single oversized
 * sentence. The result is the unit handed to the TTS engine.
 */
export function chunkSpeech(text: string, maxChars: number): string[] {
  const limit = Math.max(40, Math.floor(maxChars));
  const normalized = text.replace(/\s+/g, " ").trim();
  if (!normalized) return [];
  if (normalized.length <= limit) return [normalized];

  const sentences = normalized
    .split(/(?<=[.!?])\s+/)
    .map((sentence) => sentence.trim())
    .filter(Boolean);
  const chunks: string[] = [];
  let current = "";

  for (const sentence of sentences) {
    if (sentence.length > limit) {
      if (current) {
        chunks.push(current);
        current = "";
      }
      chunks.push(...splitLongSentence(sentence, limit));
      continue;
    }
    const next = current ? `${current} ${sentence}` : sentence;
    if (next.length > limit) {
      chunks.push(current);
      current = sentence;
    } else {
      current = next;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

function splitLongSentence(sentence: string, maxChars: number): string[] {
  const chunks: string[] = [];
  let current = "";
  for (const word of sentence.split(/\s+/).filter(Boolean)) {
    if (word.length > maxChars) {
      if (current) {
        chunks.push(current);
        current = "";
      }
      for (let at = 0; at < word.length; at += maxChars) {
        chunks.push(word.slice(at, at + maxChars));
      }
      continue;
    }
    const next = current ? `${current} ${word}` : word;
    if (next.length > maxChars) {
      chunks.push(current);
      current = word;
    } else {
      current = next;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}

/**
 * Prepare one assistant reply for speech.
 *
 * The summarizer is deliberately injected: the module has no API client,
 * model, or key. The hub can wire it to the assistant endpoint, and a test can
 * use a deterministic stub. If the summary fails, the stripped text is read
 * instead of failing the whole turn.
 */
export async function prepareSpeech(
  input: string,
  options: SpeechPrepareOptions = {},
): Promise<SpeechTextDocument> {
  const rawText = input.trim();
  const stripped = stripMarkdownForSpeech(input);
  const maxChars = clamp(
    options.maxChars,
    200,
    20_000,
    SPEECH_TEXT_DEFAULTS.maxChars,
  );
  const chunkChars = clamp(
    options.chunkChars,
    120,
    maxChars,
    Math.min(SPEECH_TEXT_DEFAULTS.chunkChars, maxChars),
  );
  const firstChunkChars = clamp(
    options.firstChunkChars,
    120,
    chunkChars,
    Math.min(SPEECH_TEXT_DEFAULTS.firstChunkChars, chunkChars),
  );
  const summaryThreshold = clamp(
    options.summaryThreshold,
    0,
    20_000,
    SPEECH_TEXT_DEFAULTS.summaryThreshold,
  );
  const notes: SpeechTextNotes = {
    originalChars: input.length,
    spokenChars: 0,
    codeBlocks: stripped.codeBlocks,
    inlineCode: stripped.inlineCode,
    tables: stripped.tables,
    images: stripped.images,
    urls: stripped.urls,
    htmlTags: stripped.htmlTags,
    emoji: stripped.emoji,
    summaryRequested: false,
    summaryUsed: false,
    summaryFailed: false,
    truncated: false,
    stageFailures: 0,
  };

  if (!rawText) {
    return { text: "", segments: [], notes };
  }

  let text = stripped.text;
  const summaryRequested =
    Boolean(options.summarize) &&
    (input.length >= summaryThreshold ||
      (text.length < 40 &&
        (stripped.codeBlocks > 0 || stripped.tables > 0)));
  notes.summaryRequested = summaryRequested;

  if (summaryRequested && options.summarize) {
    try {
      const summary = (
        await options.summarize({
          rawText: input,
          strippedText: stripped.text,
          codeBlocks: stripped.codeBlocks,
          inlineCode: stripped.inlineCode,
          tables: stripped.tables,
          images: stripped.images,
          urls: stripped.urls,
          maxChars,
        })
      )?.trim();
      if (summary) {
        const summaryStripped = stripMarkdownForSpeech(summary).text;
        text = summaryStripped || summary;
        notes.summaryUsed = true;
      } else {
        notes.summaryFailed = true;
      }
    } catch {
      notes.summaryFailed = true;
    }
  }

  for (const stage of options.stages ?? []) {
    try {
      const next = await stage.apply(text, { rawText: input, notes });
      if (typeof next === "string") text = next;
    } catch {
      notes.stageFailures += 1;
    }
  }

  text = text.trim();
  if (text.length > maxChars) {
    const cut = text.slice(0, maxChars);
    const boundary = Math.max(
      cut.lastIndexOf(". "),
      cut.lastIndexOf("! "),
      cut.lastIndexOf("? "),
      cut.lastIndexOf("\n"),
    );
    text =
      boundary > Math.floor(maxChars * 0.5)
        ? cut.slice(0, boundary + 1).trim()
        : cut.trim();
    notes.truncated = true;
  }

  const segments = chunkSpeech(text, chunkChars);
  notes.spokenChars = text.length;
  return {
    text,
    segments:
      firstChunkChars < chunkChars
        ? shortenFirstSegment(segments, firstChunkChars)
        : segments,
    notes,
  };
}

function shortenFirstSegment(
  segments: string[],
  limit: number,
): string[] {
  const first = segments[0];
  if (!first || first.length <= limit) return segments;
  const cut = first.slice(0, limit);
  const sentence = Math.max(
    cut.lastIndexOf(". "),
    cut.lastIndexOf("! "),
    cut.lastIndexOf("? "),
  );
  const boundary =
    sentence >= Math.floor(limit * 0.5)
      ? sentence + 1
      : cut.lastIndexOf(" ");
  const head = first
    .slice(0, boundary >= Math.floor(limit * 0.5) ? boundary : limit)
    .trim();
  const tail = first.slice(head.length).trim();
  return tail ? [head, tail, ...segments.slice(1)] : [head, ...segments.slice(1)];
}
