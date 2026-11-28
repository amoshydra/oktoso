export type DiffLineKind = "context" | "add" | "remove";

export interface DiffLine {
  kind: DiffLineKind;
  text: string;
  /** 1-based line number in the old block; absent on added lines. */
  oldLine?: number;
  /** 1-based line number in the new block; absent on removed lines. */
  newLine?: number;
}

export interface LineDiff {
  lines: DiffLine[];
  adds: number;
  removes: number;
}

/** Keep the diff believable before the edit blocks grow into megabytes. */
const MAX_CELLS = 1_000_000;

function splitLines(text: string): string[] {
  const normalized = text.replace(/\r\n?/g, "\n");
  if (!normalized) return [];
  const lines = normalized.split("\n");
  if (lines.at(-1) === "") lines.pop();
  return lines;
}

function middleDiff(
  oldLines: string[],
  newLines: string[],
): DiffLine[] {
  const n = oldLines.length;
  const m = newLines.length;
  if (n === 0) {
    return newLines.map((text) => ({ kind: "add" as const, text }));
  }
  if (m === 0) {
    return oldLines.map((text) => ({ kind: "remove" as const, text }));
  }
  if ((n + 1) * (m + 1) > MAX_CELLS) {
    return [
      ...oldLines.map((text) => ({ kind: "remove" as const, text })),
      ...newLines.map((text) => ({ kind: "add" as const, text })),
    ];
  }

  const width = m + 1;
  const table = new Uint32Array((n + 1) * width);
  for (let i = 1; i <= n; i += 1) {
    for (let j = 1; j <= m; j += 1) {
      table[i * width + j] =
        oldLines[i - 1] === newLines[j - 1]
          ? table[(i - 1) * width + j - 1] + 1
          : Math.max(
              table[(i - 1) * width + j],
              table[i * width + j - 1],
            );
    }
  }

  const reversed: DiffLine[] = [];
  let i = n;
  let j = m;
  while (i > 0 || j > 0) {
    if (
      i > 0 &&
      j > 0 &&
      oldLines[i - 1] === newLines[j - 1]
    ) {
      reversed.push({ kind: "context", text: oldLines[i - 1]! });
      i -= 1;
      j -= 1;
    } else if (
      i > 0 &&
      (j === 0 ||
        table[(i - 1) * width + j] >= table[i * width + j - 1])
    ) {
      reversed.push({ kind: "remove", text: oldLines[i - 1]! });
      i -= 1;
    } else {
      reversed.push({ kind: "add", text: newLines[j - 1]! });
      j -= 1;
    }
  }
  return orderChanges(reversed.reverse());
}

/**
 * A unified diff lists removals before additions inside one changed block.
 * LCS backtracking can interleave them; keep the block order stable.
 */
function orderChanges(lines: DiffLine[]): DiffLine[] {
  const ordered: DiffLine[] = [];
  let block: DiffLine[] = [];
  const flush = () => {
    if (block.length === 0) return;
    ordered.push(
      ...block.filter((line) => line.kind === "remove"),
      ...block.filter((line) => line.kind === "add"),
    );
    block = [];
  };
  for (const line of lines) {
    if (line.kind === "context") {
      flush();
      ordered.push(line);
    } else {
      block.push(line);
    }
  }
  flush();
  return ordered;
}

/**
 * A line diff for the two blocks an edit tool reports.
 *
 * Common prefix and suffix lines stay as context, so whitespace and imported
 * lines around a small change do not turn the whole block into a noisy diff.
 * Line numbers are relative to the edited snippet; the provider does not give
 * the original file offsets in this payload.
 */
export function diffLines(oldText: string, newText: string): LineDiff {
  const oldLines = splitLines(oldText);
  const newLines = splitLines(newText);
  const prefix: DiffLine[] = [];
  let start = 0;
  while (
    start < oldLines.length &&
    start < newLines.length &&
    oldLines[start] === newLines[start]
  ) {
    prefix.push({ kind: "context", text: oldLines[start]! });
    start += 1;
  }

  let oldEnd = oldLines.length;
  let newEnd = newLines.length;
  while (
    oldEnd > start &&
    newEnd > start &&
    oldLines[oldEnd - 1] === newLines[newEnd - 1]
  ) {
    oldEnd -= 1;
    newEnd -= 1;
  }

  const middle = middleDiff(
    oldLines.slice(start, oldEnd),
    newLines.slice(start, newEnd),
  );
  const suffix: DiffLine[] = [];
  for (let index = oldEnd; index < oldLines.length; index += 1) {
    suffix.push({ kind: "context", text: oldLines[index]! });
  }

  let oldLine = 0;
  let newLine = 0;
  let adds = 0;
  let removes = 0;
  const lines = [...prefix, ...middle, ...suffix].map((line) => {
    if (line.kind !== "add") oldLine += 1;
    if (line.kind !== "remove") newLine += 1;
    if (line.kind === "add") adds += 1;
    if (line.kind === "remove") removes += 1;
    return {
      ...line,
      ...(line.kind === "add" ? {} : { oldLine }),
      ...(line.kind === "remove" ? {} : { newLine }),
    };
  });

  return { lines, adds, removes };
}
