/**
 * Pure layout math for the windowed transcript.
 *
 * The transcript has variable-height rows (Markdown, activity groups, images,
 * inline editors). Height is measured per row after mount; every other row is
 * estimated until it has been seen. These helpers keep offset, range, spacer,
 * and anchor decisions deterministic and unit-testable.
 */
import type { TranscriptItem } from "./TranscriptViews";

export const TRANSCRIPT_OVERSCAN_PX = 600;

export interface TranscriptRange {
  /** First mounted row in the visible + overscan range. */
  start: number;
  /** Exclusive end of the visible + overscan range. */
  end: number;
}

export type TranscriptSegment =
  | { kind: "spacer"; key: string; height: number }
  | { kind: "row"; key: string; index: number };

export interface TranscriptAnchor {
  key: string;
  /** Viewport-top offset from the row's top; may be negative above the row. */
  delta: number;
}

export function transcriptItemKey(item: TranscriptItem): string {
  switch (item.kind) {
    case "message":
      return item.message.id;
    case "activity":
      return item.key;
    default:
      return item.key;
  }
}

export function transcriptItemMessageIds(item: TranscriptItem): string[] {
  switch (item.kind) {
    case "message":
    case "compaction":
    case "shell":
    case "synthetic":
      return [item.message.id];
    case "activity":
      return item.messages.map((message) => message.id);
    default:
      return [];
  }
}

/** A starting height for a row that has not been measured yet. */
export function estimateTranscriptHeight(item: TranscriptItem): number {
  switch (item.kind) {
    case "date":
      return 36;
    case "message":
      return 180;
    case "activity":
      return 130;
    case "compaction":
      return 100;
    case "shell":
      return 110;
    case "synthetic":
      return 80;
    case "handoff":
      return 220;
  }
}

/**
 * Prefix sums of row heights. `offsets[i]` is the top of row `i`; the last
 * entry is the total content height.
 */
export function transcriptOffsets(
  items: readonly TranscriptItem[],
  keys: readonly string[],
  heights: ReadonlyMap<string, number>,
): number[] {
  const offsets = new Array<number>(items.length + 1);
  offsets[0] = 0;
  for (let index = 0; index < items.length; index += 1) {
    const key = keys[index]!;
    const height =
      heights.get(key) ?? estimateTranscriptHeight(items[index]!);
    offsets[index + 1] = offsets[index]! + height;
  }
  return offsets;
}

/** The row containing `scrollY`, clamped to a valid index when non-empty. */
export function transcriptRowAt(
  offsets: readonly number[],
  scrollY: number,
): number {
  const count = offsets.length - 1;
  if (count <= 0) return 0;
  if (scrollY <= 0) return 0;
  if (scrollY >= offsets[count]!) return count - 1;
  let low = 0;
  let high = count - 1;
  let result = 0;
  while (low <= high) {
    const middle = (low + high) >> 1;
    if (offsets[middle]! <= scrollY) {
      result = middle;
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }
  return Math.min(result, count - 1);
}

/** Visible rows plus a fixed pixel overscan above and below. */
export function visibleTranscriptRange(
  offsets: readonly number[],
  scrollTop: number,
  viewportHeight: number,
  overscan = TRANSCRIPT_OVERSCAN_PX,
): TranscriptRange {
  const count = offsets.length - 1;
  if (count <= 0) return { start: 0, end: 0 };
  const top = scrollTop - overscan;
  const bottom = scrollTop + Math.max(0, viewportHeight) + overscan;
  const start = transcriptRowAt(offsets, Math.max(0, top));
  const end = Math.min(count, transcriptRowAt(offsets, Math.max(0, bottom - 0.001)) + 1);
  return {
    start: Math.max(0, Math.min(start, count - 1)),
    end: Math.max(start + 1, Math.min(count, end)),
  };
}

export function transcriptAnchor(
  offsets: readonly number[],
  keys: readonly string[],
  scrollY: number,
): TranscriptAnchor | undefined {
  if (keys.length === 0) return undefined;
  const index = transcriptRowAt(offsets, scrollY);
  const key = keys[index];
  if (!key) return undefined;
  return { key, delta: scrollY - offsets[index]! };
}

export function anchorScrollTop(
  offsets: readonly number[],
  keys: readonly string[],
  anchor: TranscriptAnchor,
): number | undefined {
  const index = keys.indexOf(anchor.key);
  if (index < 0) return undefined;
  return offsets[index]! + anchor.delta;
}

export function centerRowScrollTop(
  offsets: readonly number[],
  index: number,
  viewportHeight: number,
): number | undefined {
  const count = offsets.length - 1;
  if (index < 0 || index >= count) return undefined;
  const height = offsets[index + 1]! - offsets[index]!;
  return offsets[index]! + height / 2 - viewportHeight / 2;
}

/**
 * Build the mounted segments for a window. Ordinary rows are contiguous;
 * pinned rows outside the viewport become additional segments separated by
 * spacers, so bounded mounting does not drop focus, an editor, or a locate
 * target.
 */
export function buildTranscriptSegments(
  keys: readonly string[],
  offsets: readonly number[],
  range: TranscriptRange,
  pinnedKeys: ReadonlySet<string> = new Set(),
): TranscriptSegment[] {
  const count = keys.length;
  if (count === 0) return [];

  const indices = new Set<number>();
  const start = Math.max(0, Math.min(range.start, count - 1));
  const end = Math.max(start + 1, Math.min(count, range.end));
  for (let index = start; index < end; index += 1) indices.add(index);

  if (pinnedKeys.size > 0) {
    for (let index = 0; index < count; index += 1) {
      if (pinnedKeys.has(keys[index]!)) indices.add(index);
    }
  }

  const sorted = [...indices].sort((left, right) => left - right);
  const segments: TranscriptSegment[] = [];
  let previous = -1;
  for (const index of sorted) {
    const gapStart = previous < 0 ? 0 : offsets[previous + 1]!;
    const gapHeight = offsets[index]! - gapStart;
    if (gapHeight > 0.5) {
      segments.push({
        kind: "spacer",
        key: `spacer:${previous}:${index}`,
        height: gapHeight,
      });
    }
    segments.push({ kind: "row", key: keys[index]!, index });
    previous = index;
  }
  const tailHeight = offsets[count]! - offsets[previous + 1]!;
  if (tailHeight > 0.5) {
    segments.push({ kind: "spacer", key: "spacer:tail", height: tailHeight });
  }
  return segments;
}

/** Map every message id in the timeline (including activity groups) to its row. */
export function transcriptMessageIndex(
  items: readonly TranscriptItem[],
): Map<string, number> {
  const map = new Map<string, number>();
  items.forEach((item, index) => {
    for (const id of transcriptItemMessageIds(item)) map.set(id, index);
  });
  return map;
}
