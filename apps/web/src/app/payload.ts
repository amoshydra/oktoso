/**
 * Large-payload policy.
 *
 * One inline budget covers message text, fenced code, tool output, whole-message
 * JSON, and base64. A payload above it never becomes a transcript text node; it
 * becomes a stub with Open/Copy/Download, and the code reader is a deliberate
 * second step. The pure helpers here are DOM-free so they can be tested.
 */

export const INLINE_LIMIT = 65_536;
export const READER_LIMIT = 1_048_576;
export const BASE64_RUN_LIMIT = 4_096;
export const DATA_URL_LIMIT = 65_536;
export const PREVIEW_LIMIT = 8_000_000;
export const FORMATTED_LIMIT = 256_000;

const MAX_JSON_DOCUMENT_LENGTH = 512_000;

export type PayloadKind = "code" | "json" | "message" | "base64" | "image";

export interface PayloadStub {
  /** Offsets into the raw provider message, so Copy and the reader stay exact. */
  start: number;
  end: number;
  kind: PayloadKind;
  title: string;
  language?: string;
  mime?: string;
  /** Lines in the raw payload. */
  lines: number;
  /** UTF-16 length; ASCII payloads are byte-for-byte. */
  bytes: number;
  /** Decoded size for base64 and data URLs. */
  decoded?: number;
  /** The larger source range a run stub replaces (a whole fence). */
  replaceStart?: number;
  replaceEnd?: number;
  /** Why a code fence is stubbed: its size or an embedded base64 run. */
  reason?: "size" | "base64";
}

export interface PayloadPlan {
  whole?: PayloadStub;
  runs: PayloadStub[];
  /** The whole message is a small JSON document; format it before display. */
  json: boolean;
}

/**
 * A message whose whole body (outer whitespace aside) is a JSON object or
 * array. Scalars are intentionally excluded: `42`, `true`, or `"text"` is a
 * sentence, not a document.
 */
export function isJsonDocument(text: string): boolean {
  const trimmed = text.trim();
  if (
    trimmed.length < 2 ||
    trimmed.length > MAX_JSON_DOCUMENT_LENGTH ||
    !(
      (trimmed.startsWith("{") && trimmed.endsWith("}")) ||
      (trimmed.startsWith("[") && trimmed.endsWith("]"))
    )
  ) {
    return false;
  }
  try {
    JSON.parse(trimmed);
    return true;
  } catch {
    return false;
  }
}

/**
 * Pretty-print with whitespace only. Strings, escapes, key order, duplicate
 * keys, and numeric spelling are copied verbatim; JSON.parse/stringify would
 * change all of those.
 */
export function formatJsonSource(source: string): string {
  const out: string[] = [];
  let depth = 0;
  let inString = false;
  let escaped = false;

  const newline = () => {
    out.push("\n", "  ".repeat(depth));
  };
  const nextSignificant = (from: number): string => {
    for (let i = from + 1; i < source.length; i += 1) {
      const char = source[i];
      if (char === " " || char === "\n" || char === "\r" || char === "\t") {
        continue;
      }
      return char;
    }
    return "";
  };

  for (let i = 0; i < source.length; i += 1) {
    const char = source[i];
    if (inString) {
      out.push(char);
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') {
      inString = true;
      out.push(char);
      continue;
    }
    if (char === " " || char === "\n" || char === "\r" || char === "\t") {
      continue;
    }
    if (char === "{" || char === "[") {
      const closer = char === "{" ? "}" : "]";
      if (nextSignificant(i) === closer) {
        out.push(char, closer);
        i += 1;
        continue;
      }
      out.push(char);
      depth += 1;
      newline();
      continue;
    }
    if (char === "}" || char === "]") {
      depth = Math.max(0, depth - 1);
      newline();
      out.push(char);
      continue;
    }
    if (char === ",") {
      out.push(",");
      newline();
      continue;
    }
    if (char === ":") {
      out.push(": ");
      continue;
    }
    out.push(char);
  }

  return out.join("");
}

export function lineCount(text: string): number {
  if (text.length === 0) return 0;
  let lines = 1;
  for (let i = 0; i < text.length; i += 1) {
    if (text.charCodeAt(i) === 10) lines += 1;
  }
  return lines;
}

export function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

export function languageLabel(language: string | undefined): string {
  if (!language) return "Code";
  const labels: Record<string, string> = {
    ts: "TypeScript",
    tsx: "TSX",
    js: "JavaScript",
    jsx: "JSX",
    mjs: "JavaScript",
    cjs: "JavaScript",
    json: "JSON",
    jsonc: "JSONC",
    sh: "Shell",
    bash: "Shell",
    zsh: "Shell",
    py: "Python",
    python: "Python",
    go: "Go",
    rust: "Rust",
    sql: "SQL",
    yaml: "YAML",
    yml: "YAML",
    html: "HTML",
    xml: "XML",
    css: "CSS",
    diff: "Diff",
  };
  return labels[language.toLowerCase()] ?? language;
}

export function mimeLabel(mime: string | undefined): string {
  if (!mime) return "Image";
  const labels: Record<string, string> = {
    "image/png": "PNG image",
    "image/jpeg": "JPEG image",
    "image/webp": "WebP image",
    "image/gif": "GIF image",
    "image/avif": "AVIF image",
    "image/svg+xml": "SVG image",
  };
  return labels[mime.toLowerCase()] ?? "Image";
}

interface FenceRegion {
  start: number;
  end: number;
  contentStart: number;
  contentEnd: number;
  language: string;
  lines: number;
}

interface Range {
  start: number;
  end: number;
}

const DATA_URL_RE =
  /data:([a-z0-9.+-]+\/[a-z0-9.+-]+)?;base64,([A-Za-z0-9+/=]+)/gi;
const BASE64_RUN_RE =
  /(?<![A-Za-z0-9+/=])[A-Za-z0-9+/]{4096,}={0,2}(?![A-Za-z0-9+/=])/g;
const BASE64_DOCUMENT_RE = /^[A-Za-z0-9+/]+={0,2}$/;

function fenceRegions(text: string): FenceRegion[] {
  const lines: Array<{ text: string; start: number }> = [];
  let offset = 0;
  for (const line of text.split("\n")) {
    lines.push({ text: line, start: offset });
    offset += line.length + 1;
  }

  const regions: FenceRegion[] = [];
  for (let index = 0; index < lines.length; index += 1) {
    const opening = /^ {0,3}(`{3,}|~{3,})(.*)$/.exec(lines[index].text);
    if (!opening) continue;
    const marker = opening[1];
    const character = marker[0];
    const language = opening[2].trim().split(/\s+/)[0] ?? "";
    let closing = lines.length;
    for (let scan = index + 1; scan < lines.length; scan += 1) {
      const candidate = /^ {0,3}(`{3,}|~{3,})\s*$/.exec(lines[scan].text);
      if (
        candidate &&
        candidate[1][0] === character &&
        candidate[1].length >= marker.length
      ) {
        closing = scan;
        break;
      }
    }
    const contentStart = lines[index].start + lines[index].text.length + 1;
    const contentEnd =
      closing < lines.length ? lines[closing].start : text.length;
    const end =
      closing < lines.length
        ? lines[closing].start + lines[closing].text.length
        : text.length;
    regions.push({
      start: lines[index].start,
      end,
      contentStart,
      contentEnd,
      language,
      lines: lineCount(text.slice(contentStart, contentEnd).replace(/\n$/, "")),
    });
    index = closing;
  }
  return regions;
}

export function fenceSpans(text: string): Range[] {
  return fenceRegions(text).map(({ start, end }) => ({ start, end }));
}

function dataUrlRanges(text: string): Range[] {
  const ranges: Range[] = [];
  DATA_URL_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = DATA_URL_RE.exec(text))) {
    ranges.push({ start: match.index, end: match.index + match[0].length });
  }
  return ranges;
}

function inside(ranges: Range[], position: number): boolean {
  return ranges.some(
    (range) => position >= range.start && position < range.end,
  );
}

function base64RunRanges(text: string): Range[] {
  const urls = dataUrlRanges(text);
  const ranges: Range[] = [];
  BASE64_RUN_RE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = BASE64_RUN_RE.exec(text))) {
    const start = match.index;
    const end = start + match[0].length;
    if (inside(urls, start)) continue;
    ranges.push({ start, end });
  }
  return ranges;
}

function wholeDataUrl(text: string): { mime: string; decoded: number } | null {
  const trimmed = text.trim();
  const match = /^data:([a-z0-9.+-]+\/[a-z0-9.+-]+)?;base64,([A-Za-z0-9+/=]+)$/i.exec(
    trimmed,
  );
  if (!match) return null;
  return {
    mime: match[1]?.toLowerCase() ?? "application/octet-stream",
    decoded: decodedSize(match[2].length),
  };
}

function decodedSize(encodedLength: number): number {
  return Math.max(0, Math.floor(encodedLength * 0.75));
}

function stub(
  text: string,
  start: number,
  end: number,
  kind: PayloadKind,
  title: string,
  extra: Partial<PayloadStub> = {},
): PayloadStub {
  const value = text.slice(start, end);
  return {
    start,
    end,
    kind,
    title,
    lines: lineCount(value),
    bytes: value.length,
    ...extra,
  };
}

/**
 * Decide what the transcript should show. A whole stub returns nothing else; a
 * run stub returns offsets for prose that keeps its surrounding text. Large
 * fences are replaced whole while their neighboring prose stays.
 */
export function planPayload(text: string): PayloadPlan {
  const trimmed = text.trim();
  const small = text.length <= INLINE_LIMIT;

  if (isJsonDocument(text)) {
    if (small) return { runs: [], json: true };
    return {
      whole: stub(text, 0, text.length, "json", "JSON"),
      runs: [],
      json: false,
    };
  }

  if (
    trimmed.length >= BASE64_RUN_LIMIT &&
    BASE64_DOCUMENT_RE.test(trimmed) &&
    trimmed.length % 4 === 0
  ) {
    return {
      whole: stub(text, 0, text.length, "base64", "Base64 data", {
        decoded: decodedSize(trimmed.length),
      }),
      runs: [],
      json: false,
    };
  }

  const dataUrl = wholeDataUrl(text);
  if (dataUrl && text.length > DATA_URL_LIMIT) {
    return {
      whole: stub(text, 0, text.length, "image", mimeLabel(dataUrl.mime), {
        mime: dataUrl.mime,
        decoded: dataUrl.decoded,
      }),
      runs: [],
      json: false,
    };
  }

  const fences = fenceRegions(text);
  const blobs = base64RunRanges(text);
  const payloads: PayloadStub[] = [];
  const replaced: Range[] = [];

  const stubbedFence = (
    fence: FenceRegion,
    reason: "size" | "base64",
  ): PayloadStub => {
    const content = text.slice(fence.contentStart, fence.contentEnd);
    return {
      start: fence.contentStart,
      end: fence.contentEnd,
      replaceStart: fence.start,
      replaceEnd: fence.end,
      kind: "code",
      title: languageLabel(fence.language),
      language: fence.language || undefined,
      lines: lineCount(content.replace(/\n$/, "")),
      bytes: content.length,
      reason,
    };
  };

  for (const fence of fences) {
    const contentLength = fence.contentEnd - fence.contentStart;
    const containsBlob = blobs.some(
      (run) => run.start >= fence.contentStart && run.end <= fence.contentEnd,
    );
    if (contentLength > INLINE_LIMIT || containsBlob) {
      payloads.push(
        stubbedFence(fence, contentLength > INLINE_LIMIT ? "size" : "base64"),
      );
      replaced.push({ start: fence.start, end: fence.end });
    }
  }

  const outsideFences = blobs.filter(
    (run) =>
      !replaced.some(
        (range) => run.start >= range.start && run.end <= range.end,
      ),
  );

  for (const run of outsideFences) {
    payloads.push(
      stub(text, run.start, run.end, "base64", "Base64 data", {
        decoded: decodedSize(run.end - run.start),
        replaceStart: run.start,
        replaceEnd: run.end,
      }),
    );
    replaced.push(run);
  }

  const remaining =
    text.length -
    replaced.reduce((total, range) => total + (range.end - range.start), 0);

  if (remaining > INLINE_LIMIT) {
    return {
      whole: stub(text, 0, text.length, "message", "Message"),
      runs: [],
      json: false,
    };
  }

  if (payloads.length > 0) {
    return {
      runs: payloads.sort((left, right) => left.start - right.start),
      json: false,
    };
  }

  return { runs: [], json: false };
}

export interface StubActions {
  canOpen: boolean;
  canCopy: boolean;
  canPreview: boolean;
}

export function stubActions(value: PayloadStub): StubActions {
  return {
    canOpen:
      (value.kind === "code" ||
        value.kind === "json" ||
        value.kind === "message") &&
      value.bytes <= READER_LIMIT,
    canCopy: value.bytes <= READER_LIMIT,
    canPreview: value.kind === "image" && (value.decoded ?? 0) <= PREVIEW_LIMIT,
  };
}

export function stubDetail(value: PayloadStub): string {
  switch (value.kind) {
    case "base64":
      return "Base64 is not rendered inline.";
    case "image":
      return "Data image; decoded only when previewed.";
    case "code":
      return value.reason === "base64"
        ? "The code contains a base64 run and is not rendered inline."
        : `Above the ${formatBytes(INLINE_LIMIT)} inline budget.`;
    default:
      return `Above the ${formatBytes(INLINE_LIMIT)} inline budget.`;
  }
}

function escapeAttribute(value: string): string {
  return value
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;");
}

/** HTML for a stub. All text here is app-controlled, never provider content. */
export function payloadStubHtml(value: PayloadStub): string {
  const actions = stubActions(value);
  const size = formatBytes(value.bytes);
  const decoded =
    value.decoded !== undefined
      ? `<span class="payload-stub-size">${formatBytes(value.decoded)} decoded</span>`
      : "";
  const lineLabel =
    value.kind === "code" || value.kind === "json" || value.kind === "message"
      ? `<span class="payload-stub-lines">${value.lines.toLocaleString()} lines</span>`
      : "";
  const open = actions.canOpen
    ? `<button class="payload-stub-open" type="button" data-payload-open>Open</button>`
    : "";
  const preview = actions.canPreview
    ? `<button class="payload-stub-open" type="button" data-payload-preview>Preview</button>`
    : "";
  const copy = actions.canCopy
    ? `<button class="payload-stub-action" type="button" data-payload-copy>Copy raw</button>`
    : "";
  return `<div class="payload-stub" data-payload-start="${value.start}" data-payload-end="${value.end}" data-payload-kind="${value.kind}" data-payload-title="${escapeAttribute(
    value.title,
  )}" data-payload-language="${escapeAttribute(
    value.language ?? "",
  )}" data-payload-mime="${escapeAttribute(
    value.mime ?? "",
  )}" data-payload-bytes="${value.bytes}" data-payload-decoded="${
    value.decoded ?? 0
  }">
  <div class="payload-stub-main">
    <div class="payload-stub-head">
      <span class="payload-stub-kind">${escapeAttribute(value.title)}</span>
      <span class="payload-stub-size">${size}</span>
      ${decoded}
      ${lineLabel}
    </div>
    <p class="payload-stub-detail">${stubDetail(value)}</p>
  </div>
  <div class="payload-stub-actions">
    ${preview}
    ${open}
    ${copy}
    <button class="payload-stub-action" type="button" data-payload-download>Download</button>
    <span class="sr-only" role="status" aria-live="polite" data-payload-status></span>
  </div>
</div>`;
}
