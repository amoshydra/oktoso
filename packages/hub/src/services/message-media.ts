import type { Message, MessagePage, MessagePart } from "@amoshydra/oktoso-contracts";
import type { AttachmentStore } from "./attachment-store";

/** Only keep tiny inline images; larger reads load from the media endpoint. */
const MIN_DATA_URL_CHARS = 8_192;
const DATA_URL =
  /^data:image\/([a-z0-9.+-]+);base64,([A-Za-z0-9+/=]+)$/i;

type MediaStore = Pick<AttachmentStore, "stageMedia">;

/**
 * Replace large base64 images inside tool outputs/file parts with hub media
 * URLs. A read-heavy session can otherwise carry tens of megabytes of image
 * bytes in every message page, even though the transcript shows thumbnails
 * lazily.
 */
export async function compactMessagePage(
  page: MessagePage,
  store: MediaStore,
): Promise<MessagePage> {
  const cache = new Map<string, Promise<string | undefined>>();
  const compactString = (value: string): Promise<string | undefined> => {
    if (!value.startsWith("data:image/") || value.length < MIN_DATA_URL_CHARS) {
      return Promise.resolve(undefined);
    }
    const existing = cache.get(value);
    if (existing) return existing;
    const pending = (async () => {
      const match = DATA_URL.exec(value);
      if (!match) return undefined;
      const mimeType = `image/${match[1]!.toLowerCase()}`;
      const bytes = Buffer.from(match[2]!, "base64");
      if (bytes.byteLength === 0) return undefined;
      const id = await store
        .stageMedia(new Uint8Array(bytes), mimeType)
        .catch(() => undefined);
      return id ? `/api/v1/media/${id}` : undefined;
    })();
    cache.set(value, pending);
    return pending;
  };

  const compactValue = async (
    value: unknown,
  ): Promise<{ value: unknown; changed: boolean }> => {
    if (typeof value === "string") {
      const replacement = await compactString(value);
      return replacement === undefined
        ? { value, changed: false }
        : { value: replacement, changed: true };
    }
    if (Array.isArray(value)) {
      let changed = false;
      const items = await Promise.all(
        value.map(async (item) => {
          const next = await compactValue(item);
          if (next.changed) changed = true;
          return next.value;
        }),
      );
      return changed ? { value: items, changed: true } : { value, changed: false };
    }
    if (!value || typeof value !== "object") {
      return { value, changed: false };
    }
    const record = value as Record<string, unknown>;
    let changed = false;
    const entries = await Promise.all(
      Object.entries(record).map(async ([key, child]) => {
        const next = await compactValue(child);
        if (next.changed) changed = true;
        return [key, next.value] as const;
      }),
    );
    return changed
      ? { value: Object.fromEntries(entries), changed: true }
      : { value, changed: false };
  };

  const compactPart = async (part: MessagePart): Promise<MessagePart> => {
    if (part.type === "tool" && part.output !== undefined) {
      const next = await compactValue(part.output);
      return next.changed ? ({ ...part, output: next.value } as MessagePart) : part;
    }
    if (part.type === "file" && part.url !== undefined) {
      const replacement = await compactString(part.url);
      return replacement === undefined ? part : ({ ...part, url: replacement } as MessagePart);
    }
    return part;
  };

  let changed = false;
  const data: Message[] = await Promise.all(
    page.data.map(async (message) => {
      const parts = await Promise.all(message.parts.map(compactPart));
      if (parts.some((part, index) => part !== message.parts[index])) {
        changed = true;
        return { ...message, parts };
      }
      return message;
    }),
  );
  return changed ? { ...page, data } : page;
}
