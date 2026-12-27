import type {
  GlassTranscriptPage,
  Message,
  MessagePage,
  MessagesQuery,
} from "@amoshydra/oktoso-contracts";
import {
  compactGlassMessage,
  hasReadableContent,
} from "@amoshydra/oktoso-wearable-core";

/** Raw provider messages fetched per scan page. */
export const GLASS_TRANSCRIPT_PAGE_SIZE = 50;
/** Match the 2,000-message transcript ceiling used by the web and assistant. */
export const GLASS_TRANSCRIPT_MAX_PAGES = 40;

export interface GlassTranscriptOptions {
  cursor?: string;
  /** Test seams; production uses the 50/40 defaults. */
  pageSize?: number;
  maxPages?: number;
}

export type GlassMessagePageFetcher = (
  query: MessagesQuery,
) => Promise<MessagePage>;

/**
 * Scan provider transcript pages newest-first until the first page with a
 * readable display row. Activity-only rows are projected away, keeping only a
 * compact newest-assistant carrier and lightweight tool markers for activity
 * state. The response cursor continues from the last scanned raw page so
 * older projected pages remain reachable.
 */
export async function loadGlassTranscriptPage(
  fetchPage: GlassMessagePageFetcher,
  options: GlassTranscriptOptions = {},
): Promise<GlassTranscriptPage> {
  const pageSize = options.pageSize ?? GLASS_TRANSCRIPT_PAGE_SIZE;
  const maxPages = options.maxPages ?? GLASS_TRANSCRIPT_MAX_PAGES;
  const collected: Message[] = [];
  let cursor = options.cursor;
  let nextCursor: string | null = null;
  let latestAssistantSeen = false;
  let foundDisplay = false;

  for (let pageIndex = 0; pageIndex < maxPages; pageIndex += 1) {
    const page = await fetchPage({
      limit: pageSize,
      order: "desc",
      ...(cursor ? { cursor } : {}),
    });
    for (const message of page.data) {
      const display = hasReadableContent(message);
      if (message.role === "assistant") {
        const newestAssistant = !latestAssistantSeen;
        latestAssistantSeen = true;
        if (display) {
          foundDisplay = true;
          const projected = compactGlassMessage(message);
          if (projected) collected.push(projected);
        } else if (newestAssistant) {
          const projected = compactGlassMessage(message);
          if (projected) collected.push(projected);
        }
        continue;
      }
      if (display) {
        foundDisplay = true;
        const projected = compactGlassMessage(message);
        if (projected) collected.push(projected);
        continue;
      }
      if (message.role === "tool") {
        const projected = compactGlassMessage(message);
        if (projected) collected.push(projected);
      }
    }
    nextCursor = page.cursor.next ?? null;
    if (foundDisplay) break;
    if (!nextCursor) break;
    cursor = nextCursor;
  }

  return {
    data: [...collected].reverse(),
    cursor: { next: nextCursor, previous: null },
  };
}
