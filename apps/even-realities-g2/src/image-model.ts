import type { Message } from "@amoshydra/oktoso-contracts";

export interface ChatImage {
  id: string;
  messageID: string;
  url: string;
  name: string;
  mimeType?: string;
  /** Message timestamp, used to disambiguate gallery entries. */
  createdAt?: number;
  /** Message role, shown as gallery context. */
  role?: string;
}

export interface ExtractedImage {
  url: string;
  name: string;
  mimeType?: string;
}

const IMAGE_EXTENSION = /\.(?:png|jpe?g|gif|webp|avif)(?:[?#]|$)/i;
const MARKDOWN_IMAGE = /!\[([^\]]*)\]\(([^)\s]+)(?:\s+["'][^"']*["'])?\)/g;
// Keep a tool output from flooding one message while still exposing a full
// multi-image batch on the glass.
const MAX_IMAGES_PER_MESSAGE = 24;

function isImageReference(url: string, mimeType?: string): boolean {
  if (url.startsWith("data:image/")) return true;
  if (url.startsWith("/api/v1/media/")) return true;
  if (mimeType?.startsWith("image/")) return true;
  return IMAGE_EXTENSION.test(url);
}

function collectFromOutput(
  output: unknown,
  found: ExtractedImage[],
  depth = 0,
): void {
  if (depth > 6 || found.length >= MAX_IMAGES_PER_MESSAGE) return;
  const add = (url: string | undefined, name?: string, mimeType?: string) => {
    if (!url || found.length >= MAX_IMAGES_PER_MESSAGE) return;
    if (found.some((image) => image.url === url)) return;
    if (!isImageReference(url, mimeType)) return;
    found.push({
      url,
      name: name?.trim() || `Image ${found.length + 1}`,
      ...(mimeType ? { mimeType } : {}),
    });
  };
  if (typeof output === "string") {
    // A single token string can be an image reference; prose with spaces is not.
    if (!/\s/.test(output)) add(output);
    return;
  }
  if (Array.isArray(output)) {
    for (const item of output) collectFromOutput(item, found, depth + 1);
    return;
  }
  if (!output || typeof output !== "object") return;
  const record = output as Record<string, unknown>;
  const mimeType =
    typeof record.mimeType === "string"
      ? record.mimeType
      : typeof record.mime === "string"
        ? record.mime
        : typeof record.media_type === "string"
          ? record.media_type
          : undefined;
  const name =
    typeof record.name === "string"
      ? record.name
      : typeof record.filename === "string"
        ? record.filename
        : typeof record.title === "string"
          ? record.title
          : undefined;
  const url =
    typeof record.url === "string"
      ? record.url
      : typeof record.uri === "string"
        ? record.uri
        : undefined;
  if (url) add(url, name, mimeType);
  const source = record.source;
  if (source && typeof source === "object") {
    const nested = source as Record<string, unknown>;
    if (
      nested.type === "base64" &&
      typeof nested.data === "string" &&
      typeof nested.media_type === "string" &&
      nested.media_type.startsWith("image/")
    ) {
      add(`data:${nested.media_type};base64,${nested.data}`, name, nested.media_type);
    } else if (nested.type === "url" && typeof nested.url === "string") {
      add(nested.url, name, mimeType);
    }
  }
  const imageUrl = record.image_url;
  if (imageUrl && typeof imageUrl === "object") {
    const nested = imageUrl as Record<string, unknown>;
    if (typeof nested.url === "string") add(nested.url, name, mimeType);
  }
  for (const key of ["content", "output", "parts"]) {
    if (record[key] !== undefined) collectFromOutput(record[key], found, depth + 1);
  }
}

function collectMarkdownImages(text: string): ExtractedImage[] {
  const found: ExtractedImage[] = [];
  MARKDOWN_IMAGE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = MARKDOWN_IMAGE.exec(text)) !== null) {
    if (found.length >= MAX_IMAGES_PER_MESSAGE) break;
    const name = match[1]?.trim() || `Image ${found.length + 1}`;
    const url = match[2]?.trim();
    if (!url || !isImageReference(url)) continue;
    if (found.some((image) => image.url === url)) continue;
    found.push({ url, name });
  }
  return found;
}

export function messageImageRefs(message: Message): ExtractedImage[] {
  const found: ExtractedImage[] = [];
  const add = (image: ExtractedImage): void => {
    if (found.length >= MAX_IMAGES_PER_MESSAGE) return;
    if (found.some((existing) => existing.url === image.url)) return;
    found.push(image);
  };
  for (const part of message.parts) {
    if (part.type === "file") {
      if (!part.url) continue;
      if (!isImageReference(part.url, part.mimeType)) continue;
      add({
        url: part.url,
        name: part.name?.trim() || `Image ${found.length + 1}`,
        ...(part.mimeType ? { mimeType: part.mimeType } : {}),
      });
    } else if (part.type === "text") {
      for (const image of collectMarkdownImages(part.text)) add(image);
    } else if (part.type === "tool") {
      const images: ExtractedImage[] = [];
      collectFromOutput(part.output, images);
      for (const image of images) add(image);
    }
  }
  return found;
}

export function chatImagesForMessage(
  message: Message,
  startIndex = 0,
): ChatImage[] {
  return messageImageRefs(message).map((image, index) => ({
    id: `${message.id}:image:${startIndex + index}`,
    messageID: message.id,
    url: image.url,
    name: image.name,
    ...(image.mimeType ? { mimeType: image.mimeType } : {}),
    createdAt: message.createdAt,
    role: message.role,
  }));
}

/** The file name shown on glass: paths and data URLs never crowd the label. */
export function displayImageName(name: string): string {
  const trimmed = name.trim();
  if (!trimmed || /^data:/i.test(trimmed)) return "Image";
  const parts = trimmed.split(/[\\/]+/).filter(Boolean);
  return parts.length > 0 ? parts[parts.length - 1]! : trimmed;
}

/** Shorten a long file name in the middle so its extension stays visible. */
export function clampMiddle(value: string, maxCharacters: number): string {
  if (maxCharacters <= 0) return "";
  if (value.length <= maxCharacters) return value;
  if (maxCharacters === 1) return "…";
  const keep = maxCharacters - 1;
  const head = Math.ceil(keep / 2);
  const tail = Math.floor(keep / 2);
  return `${value.slice(0, head)}…${value.slice(-tail)}`;
}

export function chatImageList(
  lineImages: ReadonlyArray<string | undefined>,
  images: Readonly<Record<string, ChatImage>>,
): ChatImage[] {
  const seen = new Set<string>();
  const out: ChatImage[] = [];
  for (let index = lineImages.length - 1; index >= 0; index -= 1) {
    const id = lineImages[index];
    if (!id || seen.has(id)) continue;
    const image = images[id];
    if (!image) continue;
    seen.add(id);
    out.push(image);
  }
  return out;
}

/**
 * The newest image line inside the visible transcript window. The chat page
 * paints it as the right-side overlay; scrolling the image line out clears it.
 */
export function imageForViewport(
  lineImages: ReadonlyArray<string | undefined>,
  images: Readonly<Record<string, ChatImage>>,
  offset: number,
  visibleLines: number,
): ChatImage | undefined {
  const start = Math.max(0, offset);
  const end = Math.min(lineImages.length, start + visibleLines);
  for (let index = end - 1; index >= start; index -= 1) {
    const id = lineImages[index];
    if (id && images[id]) return images[id];
  }
  return undefined;
}

/**
 * The chat overlay image for the visible window. At the live bottom, only an
 * image whose line is the newest rendered content shows, so the overlay never
 * covers newer text. While scrolled up, scroll progress maps across the
 * transcript's image sequence and picks the closest image line in view; this
 * lets several images in one assistant message each appear as the reader
 * scrolls instead of one image permanently shadowing its neighbours.
 */
export function chatOverlayImage(
  lines: ReadonlyArray<string>,
  lineImages: ReadonlyArray<string | undefined>,
  images: Readonly<Record<string, ChatImage>>,
  offset: number,
  visibleLines: number,
): ChatImage | undefined {
  const total = lines.length;
  const start = Math.max(0, offset);
  const end = Math.min(total, start + visibleLines);
  if (end >= total) {
    let last = end - 1;
    while (last >= start && !(lines[last] ?? "").trim()) last -= 1;
    const id = last >= start ? lineImages[last] : undefined;
    return id && images[id] ? images[id] : undefined;
  }
  const all = lineImages.flatMap((id, line) =>
    id && images[id] ? [{ id, line, index: 0 }] : [],
  );
  if (all.length === 0) return undefined;
  all.forEach((entry, index) => {
    entry.index = index;
  });
  const visible = all.filter((entry) => entry.line >= start && entry.line < end);
  if (visible.length === 0) return undefined;
  const maxOffset = Math.max(1, total - visibleLines);
  const target = Math.round(
    (start / maxOffset) * Math.max(0, all.length - 1),
  );
  let pick = visible[0]!;
  for (const entry of visible.slice(1)) {
    if (Math.abs(entry.index - target) < Math.abs(pick.index - target)) {
      pick = entry;
    }
  }
  return images[pick.id];
}
