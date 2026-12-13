import type { Session } from "@amoshydra/oktoso-contracts";

/**
 * Inline composer tokens.
 *
 * The composer stays a plain textarea. These helpers parse the text around
 * the caret so the picker can open for `/relay ` (a destination) or `@`
 * (a session reference), and so the highlight layer can paint the same
 * ranges without duplicating the text itself.
 */

export type PickerMode = "relay" | "reference";
export type RelayTokenState = "pending" | "valid" | "invalid";
export type InlineSegmentKind =
  | "text"
  | "reference"
  | `relay-${RelayTokenState}`;

export interface RelayCommand {
  /** Index of the first target character, after `/relay `. */
  start: number;
  /** Index just after the target token; the body starts here. */
  end: number;
  query: string;
  hasBody: boolean;
}

export interface ReferenceToken {
  /** Index of the `@`. */
  start: number;
  /** Index just after the last token character. */
  end: number;
  query: string;
}

export interface PickerContext extends ReferenceToken {
  mode: PickerMode;
}

export interface InlineRelayToken {
  start: number;
  end: number;
  state: RelayTokenState;
}

export interface InlineSegment {
  text: string;
  kind: InlineSegmentKind;
}

export interface InlineSegmentOptions {
  relay?: InlineRelayToken;
  refs?: readonly string[];
}

const RELAY_PREFIX = /^(\s*)\/relay\s+/i;
const REFERENCE_TRIGGER = /(^|[\s([{"'])@([A-Za-z0-9_.:/-]*)/g;
const TOKEN_CHAR = /[A-Za-z0-9_.:/-]/;

/**
 * Match a relay command at the start of the message.
 *
 * A bare `/relay` is not a command: the argument space is what turns it on,
 * so deleting the space closes the picker instead of leaving an empty one.
 */
export function relayCommand(draft: string): RelayCommand | undefined {
  const prefix = RELAY_PREFIX.exec(draft);
  if (!prefix) return undefined;
  const start = prefix[0].length;
  const token = /^\S*/.exec(draft.slice(start))![0];
  const end = start + token.length;
  return {
    start,
    end,
    query: token,
    hasBody: draft.slice(end).trim().length > 0,
  };
}

/** True when the caret is somewhere inside the target token. */
export function relayCommandAt(
  command: RelayCommand | undefined,
  caret: number,
): boolean {
  return Boolean(command && caret >= command.start && caret <= command.end);
}

/**
 * Match an `@` session reference that contains the caret.
 *
 * `foo@bar` is an email, not a reference: the `@` must follow the start of the
 * draft, whitespace, or an opening bracket/quote.
 */
export function referenceToken(
  draft: string,
  caret: number,
): ReferenceToken | undefined {
  REFERENCE_TRIGGER.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = REFERENCE_TRIGGER.exec(draft))) {
    const start = match.index + match[1]!.length;
    const end = start + 1 + (match[2] ?? "").length;
    if (start > caret) return undefined;
    if (caret > start && caret <= end) {
      return { start, end, query: match[2] ?? "" };
    }
    REFERENCE_TRIGGER.lastIndex = end;
  }
  return undefined;
}

/** Which picker, if any, belongs at this caret. */
export function pickerContext(
  draft: string,
  caret: number,
): PickerContext | undefined {
  const relay = relayCommand(draft);
  if (relayCommandAt(relay, caret)) {
    return {
      mode: "relay",
      start: relay!.start,
      end: relay!.end,
      query: relay!.query,
    };
  }
  const reference = referenceToken(draft, caret);
  return reference ? { mode: "reference", ...reference } : undefined;
}

/** Shared search rule for both picker modes. */
export function sessionMatches(session: Session, query: string): boolean {
  const value = query.trim().toLowerCase();
  if (!value) return true;
  const colon = value.indexOf(":");
  if (colon >= 0) {
    const provider = value.slice(0, colon);
    const rest = value.slice(colon + 1);
    if (session.providerID.toLowerCase() !== provider) return false;
    if (!rest) return true;
    return [session.title, session.nativeID, session.ref, session.project]
      .filter((part): part is string => Boolean(part))
      .some((part) => part.toLowerCase().includes(rest));
  }
  return [
    session.title,
    session.project,
    session.providerID,
    session.ref,
    session.nativeID,
  ]
    .filter((part): part is string => Boolean(part))
    .some((part) => part.toLowerCase().includes(value));
}

/**
 * Relay excludes the current session (a message cannot be relayed to itself).
 * A reference includes it, because mentioning yourself is harmless.
 */
export function filterSessions(
  sessions: readonly Session[],
  query: string,
  mode: PickerMode,
  currentRef: string,
): Session[] {
  return sessions.filter((session) => {
    if (mode === "relay" && session.ref === currentRef) return false;
    return sessionMatches(session, query);
  });
}

interface PlainChunk {
  text: string;
  start: number;
  code: boolean;
}

/** Split fenced and inline code out so refs there are never highlighted. */
function splitCode(draft: string): PlainChunk[] {
  const chunks: PlainChunk[] = [];
  let index = 0;
  let plainStart = 0;

  const push = (end: number, code: boolean) => {
    chunks.push({
      text: draft.slice(plainStart, end),
      start: plainStart,
      code,
    });
  };

  while (index < draft.length) {
    if (draft.startsWith("```", index)) {
      if (index > plainStart) push(index, false);
      const close = draft.indexOf("```", index + 3);
      const end = close === -1 ? draft.length : close + 3;
      chunks.push({ text: draft.slice(index, end), start: index, code: true });
      index = end;
      plainStart = end;
      continue;
    }
    if (draft[index] === "`") {
      const newline = draft.indexOf("\n", index + 1);
      const close = draft.indexOf("`", index + 1);
      if (close !== -1 && (newline === -1 || close < newline)) {
        if (index > plainStart) push(index, false);
        chunks.push({
          text: draft.slice(index, close + 1),
          start: index,
          code: true,
        });
        index = close + 1;
        plainStart = index;
        continue;
      }
    }
    index += 1;
  }
  if (plainStart < draft.length) push(draft.length, false);
  return chunks.filter((chunk) => chunk.text.length > 0);
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/**
 * Compiled matcher per refs array.
 *
 * The composer reuses one memoized refs array for the whole session, so the
 * escape-and-sort pass does not repeat on every keystroke. Arrays are treated
 * as immutable: a caller that rebuilds the list each render simply gets a new
 * entry.
 */
const refPatternCache = new WeakMap<readonly string[], RegExp | null>();

function refPattern(refs: readonly string[]): RegExp | null {
  if (refPatternCache.has(refs)) return refPatternCache.get(refs) ?? null;
  const escaped = [...new Set(refs)]
    .filter(Boolean)
    .sort((left, right) => right.length - left.length)
    .map(escapeRegExp);
  const pattern =
    escaped.length === 0 ? null : new RegExp(escaped.join("|"), "g");
  refPatternCache.set(refs, pattern);
  return pattern;
}

/** Exact known refs in one plain-text run, longest first. */
export function knownRefsInText(
  text: string,
  refs: readonly string[],
): Array<{ start: number; end: number; ref: string }> {
  const pattern = refPattern(refs);
  if (!pattern) return [];
  // The pattern is cached per refs array, and a global regex keeps state
  // between uses: rewind it before the scan.
  pattern.lastIndex = 0;
  const found: Array<{ start: number; end: number; ref: string }> = [];
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(text))) {
    const start = match.index;
    const end = start + match[0].length;
    const before = text[start - 1];
    const after = text[end];
    if (before && TOKEN_CHAR.test(before)) continue;
    if (after && TOKEN_CHAR.test(after)) continue;
    found.push({ start, end, ref: match[0] });
  }
  return found;
}

function overlaps(
  left: { start: number; end: number },
  right: { start: number; end: number },
): boolean {
  return left.start < right.end && right.start < left.end;
}

/**
 * Render the draft as plain text plus highlighted ranges. The relay target
 * wins over a reference at the same range; code is never highlighted.
 */
export function inlineSegments(
  draft: string,
  options: InlineSegmentOptions = {},
): InlineSegment[] {
  const refs = options.refs ?? [];
  const spans: Array<{ start: number; end: number; kind: InlineSegmentKind }> =
    [];

  if (options.relay && options.relay.end > options.relay.start) {
    spans.push({
      start: options.relay.start,
      end: options.relay.end,
      kind: `relay-${options.relay.state}`,
    });
  }

  for (const chunk of splitCode(draft)) {
    if (chunk.code) continue;
    for (const found of knownRefsInText(chunk.text, refs)) {
      const start = chunk.start + found.start;
      const end = chunk.start + found.end;
      if (spans.some((span) => overlaps(span, { start, end }))) continue;
      spans.push({ start, end, kind: "reference" });
    }
  }

  spans.sort((left, right) => left.start - right.start);
  const segments: InlineSegment[] = [];
  let cursor = 0;
  for (const span of spans) {
    if (span.start < cursor) continue;
    if (span.start > cursor) {
      segments.push({ text: draft.slice(cursor, span.start), kind: "text" });
    }
    segments.push({ text: draft.slice(span.start, span.end), kind: span.kind });
    cursor = span.end;
  }
  if (cursor < draft.length) {
    segments.push({ text: draft.slice(cursor), kind: "text" });
  }
  return segments;
}
