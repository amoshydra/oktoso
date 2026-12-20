export type SpeechSegmenterMode = "batch" | "stream";

export interface SpeechSegmenterOptions {
  mode?: SpeechSegmenterMode;
  /** Maximum characters for the first segment. */
  firstChunkChars?: number;
  /** Target characters for later segments. */
  chunkChars?: number;
  /** Hard cap for the complete text. */
  maxChars?: number;
  /** Do not start the first audio request on a fragment shorter than this. */
  minFirstChars?: number;
  /** Text cleaner applied before a segment is emitted. */
  cleanText?: (value: string) => string;
}

export interface SpeechSegmenter {
  /** Feed text or formatter deltas; returns segments completed by this call. */
  push(delta: string): string[];
  /** Flush the trailing text as the final segment. */
  flush(): string[];
  readonly segments: readonly string[];
  readonly text: string;
  readonly truncated: boolean;
}

const DEFAULTS = {
  firstChunkChars: 350,
  chunkChars: 900,
  maxChars: 8_000,
  minFirstChars: 40,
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
 * Split spoken text at sentence boundaries.
 *
 * `batch` packs complete sentences and waits for the caller to flush.
 * `stream` may emit the first clause early, before a sentence ends, so TTS can
 * start while the formatter is still writing. Both modes share the same
 * sentence, clause, chunk-cap, and Markdown-cleaning rules.
 */
export function createSpeechSegmenter(
  options: SpeechSegmenterOptions = {},
): SpeechSegmenter {
  const mode = options.mode ?? "stream";
  const firstLimit = clamp(
    options.firstChunkChars,
    40,
    20_000,
    DEFAULTS.firstChunkChars,
  );
  const chunkLimit = clamp(
    options.chunkChars,
    40,
    20_000,
    DEFAULTS.chunkChars,
  );
  const maxChars = clamp(options.maxChars, 40, 20_000, DEFAULTS.maxChars);
  const minFirst = clamp(
    options.minFirstChars,
    1,
    firstLimit,
    mode === "batch" ? firstLimit : DEFAULTS.minFirstChars,
  );
  const cleanText = options.cleanText ?? ((value: string) => value);

  const segments: string[] = [];
  let pending = "";
  let current = "";
  let total = 0;
  let truncated = false;
  let first = true;

  const limit = () => (first ? firstLimit : chunkLimit);

  function clean(value: string): string {
    return cleanText(value).replace(/\s+/g, " ").trim();
  }

  function emit(value: string, output: string[]): boolean {
    const text = clean(value);
    if (!text) return false;
    const separator = segments.length > 0 ? 1 : 0;
    const remaining = maxChars - total - separator;
    if (remaining <= 0) {
      truncated = true;
      return false;
    }
    if (text.length > remaining) {
      const cut = text.slice(0, remaining);
      const boundary = Math.max(
        cut.lastIndexOf(". "),
        cut.lastIndexOf("! "),
        cut.lastIndexOf("? "),
        cut.lastIndexOf(" "),
      );
      const kept = (boundary > Math.floor(remaining * 0.5)
        ? cut.slice(0, boundary)
        : cut
      ).trim();
      if (kept) {
        segments.push(kept);
        total += kept.length + separator;
        output.push(kept);
      }
      truncated = true;
      return false;
    }
    segments.push(text);
    total += text.length + separator;
    output.push(text);
    return true;
  }

  function lastClause(text: string): number {
    return Math.max(
      text.lastIndexOf(", "),
      text.lastIndexOf("; "),
      text.lastIndexOf(": "),
      text.lastIndexOf("，"),
      text.lastIndexOf("；"),
      text.lastIndexOf("："),
      text.lastIndexOf("、"),
    );
  }

  function chooseBoundary(text: string, at: number): number {
    const window = text.slice(0, at);
    const clause = lastClause(window);
    if (clause >= Math.floor(at * 0.5)) return clause + 1;
    const space = window.lastIndexOf(" ");
    if (space > 0) return space;
    if (clause > 0) return clause + 1;
    return at;
  }

  function splitCurrent(output: string[]): void {
    while (current.length > limit()) {
      const at = chooseBoundary(current, limit());
      const head = current.slice(0, at).trim();
      current = current.slice(at).trim();
      if (head) emit(head, output);
      if (first) first = false;
      if (truncated) {
        current = "";
        return;
      }
    }
  }

  function takePendingPrefix(output: string[]): boolean {
    if (truncated) return false;
    const candidate = current ? `${current} ${pending}` : pending;
    if (!candidate) return false;
    const at = limit();
    let cut = 0;
    if (first) {
      if (candidate.length >= at) {
        cut = chooseBoundary(candidate, at);
      } else {
        const clause = lastClause(candidate);
        if (clause >= minFirst) cut = clause + 1;
      }
    } else if (candidate.length >= at) {
      cut = chooseBoundary(candidate, at);
    }
    if (cut <= 0) return false;
    const head = candidate.slice(0, cut).trim();
    const tail = candidate.slice(cut).trimStart();
    current = "";
    pending = tail;
    if (!head) return false;
    emit(head, output);
    if (first) first = false;
    if (truncated) {
      current = "";
      pending = "";
    }
    return true;
  }

  function appendSentence(sentence: string, output: string[]): void {
    const text = clean(sentence);
    if (!text) return;
    if (!current) {
      current = text;
    } else {
      const next = `${current} ${text}`;
      if (next.length <= limit()) {
        current = next;
      } else {
        emit(current, output);
        if (first) first = false;
        current = text;
      }
    }

    if (current.length > limit()) {
      splitCurrent(output);
      first = false;
      current = current.trim();
      return;
    }

    if (first && current.length >= minFirst) {
      emit(current, output);
      current = "";
      first = false;
    }
  }

  function push(delta: string): string[] {
    if (truncated) return [];
    const output: string[] = [];
    pending += delta;

    if (mode === "stream") {
      takePendingPrefix(output);
    }

    for (;;) {
      const match = /(?:[。！？]|[.!?](?=\s))/u.exec(pending);
      if (!match) break;
      const boundary = match.index + match[0].length;
      const sentence = pending.slice(0, boundary);
      pending = pending.slice(boundary).replace(/^\s+/, "");
      appendSentence(sentence, output);
      if (truncated) {
        pending = "";
        current = "";
        break;
      }
    }

    if (mode === "stream") {
      takePendingPrefix(output);
      while (!truncated && pending.length + current.length >= limit()) {
        const before = pending.length + current.length;
        takePendingPrefix(output);
        if (pending.length + current.length === before) break;
      }
    }
    return output;
  }

  function flush(): string[] {
    if (truncated) {
      pending = "";
      current = "";
      return [];
    }
    const output: string[] = [];
    if (pending.trim()) {
      current = current ? `${current} ${pending}` : pending;
      pending = "";
    }
    if (!current.trim()) return output;
    if (current.length > limit()) {
      splitCurrent(output);
    }
    if (current.trim()) {
      emit(current, output);
      current = "";
    }
    first = false;
    return output;
  }

  return {
    push,
    flush,
    get segments() {
      return segments;
    },
    get text() {
      return segments.join(" ");
    },
    get truncated() {
      return truncated;
    },
  };
}
