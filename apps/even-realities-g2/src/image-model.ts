import type { Message } from "@amoshydra/oktoso-contracts";
import { messageImageRefs } from "@amoshydra/oktoso-wearable-core";

export { messageImageRefs, type ExtractedImage } from "@amoshydra/oktoso-wearable-core";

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
