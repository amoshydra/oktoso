export interface RunawayRepetition {
  /** Character offset where the repeated run begins. */
  start: number;
  /** Character offset after the kept first unit(s) of the run. */
  safeEnd: number;
}

const REPETITION_WORD_PATTERN = /[\p{L}\p{N}]+(?:['’_-][\p{L}\p{N}]+)*/gu;
const TAIL_SCAN_CHARS = 1_000;

interface RepetitionToken {
  key: string;
  start: number;
  end: number;
}

function tokenize(text: string, offset: number): RepetitionToken[] {
  return Array.from(text.matchAll(REPETITION_WORD_PATTERN), (match) => ({
    key: match[0].toLowerCase(),
    start: offset + match.index!,
    end: offset + match.index! + match[0].length,
  }));
}

interface TailRepetition extends RunawayRepetition {
  /** True when the repeated run reaches the first token in the slice. */
  atSliceStart: boolean;
}

function detectTail(
  tokens: RepetitionToken[],
): TailRepetition | undefined {
  const total = tokens.length;
  if (total < 4) return undefined;
  for (let period = 1; period <= 6; period += 1) {
    const minRepeats = period === 1 ? 6 : period <= 2 ? 4 : 3;
    const needed = period * minRepeats;
    if (total < needed) continue;
    let periodic = true;
    for (
      let index = total - needed + period;
      index < total;
      index += 1
    ) {
      if (tokens[index]!.key !== tokens[index - period]!.key) {
        periodic = false;
        break;
      }
    }
    if (!periodic) continue;
    let first = total - needed;
    while (first - period >= 0 && tokens[first]!.key === tokens[first - period]!.key) {
      first -= period;
    }
    const keepUnits = period === 1 ? 1 : 2;
    const lastKept = tokens[first + keepUnits * period - 1];
    if (!lastKept) continue;
    return {
      start: tokens[first]!.start,
      safeEnd: lastKept.end,
      atSliceStart: first <= period,
    };
  }
  return undefined;
}

/**
 * Detect a short word sequence repeated back-to-back at the end of text.
 * Formatter models can fall into a repetition loop on punctuation-heavy input
 * (for example repeatedly saying "curly brace"); stopping at this tail keeps
 * the spoken version finite and lets the read-aloud pipeline cancel the model.
 */
export function findRunawayRepetition(
  text: string,
): RunawayRepetition | undefined {
  const tailStart = Math.max(0, text.length - TAIL_SCAN_CHARS);
  const tailTokens = tokenize(text.slice(tailStart), tailStart);
  const tailMatch = detectTail(tailTokens);
  if (!tailMatch) return undefined;
  if (tailStart === 0 || !tailMatch.atSliceStart) return tailMatch;
  return detectTail(tokenize(text, 0));
}

/** Trim a runaway repeated suffix while keeping at most its first unit(s). */
export function trimRunawayRepetition(text: string): string {
  const repeat = findRunawayRepetition(text);
  if (!repeat) return text;
  return text.slice(0, repeat.safeEnd).trimEnd();
}
