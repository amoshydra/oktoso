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
/** Wall-clock scan budget; older pages remain reachable through the cursor. */
export const GLASS_TRANSCRIPT_MAX_MS = 5_000;

export interface GlassTranscriptOptions {
  cursor?: string;
  /** Abort the scan when the client disconnects. */
  signal?: AbortSignal;
  /** Test seams; production uses the defaults. */
  pageSize?: number;
  maxPages?: number;
  maxMs?: number;
}

export type GlassMessagePageFetcher = (
  query: MessagesQuery,
  signal?: AbortSignal,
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
  const deadline = Date.now() + (options.maxMs ?? GLASS_TRANSCRIPT_MAX_MS);
  const collected: Message[] = [];
  let cursor = options.cursor;
  let nextCursor: string | null = null;
  let latestAssistantSeen = false;
  let foundDisplay = false;

  for (let pageIndex = 0; pageIndex < maxPages; pageIndex += 1) {
    if (options.signal?.aborted) break;
    if (pageIndex > 0 && Date.now() >= deadline) break;
    let page: MessagePage;
    try {
      page = await fetchPage(
        {
          limit: pageSize,
          order: "desc",
          ...(cursor ? { cursor } : {}),
        },
        options.signal,
      );
    } catch (error) {
      if (pageIndex === 0) throw error;
      // Keep the partial projection and leave the failed page's cursor so a
      // later request can resume instead of discarding the transcript.
      nextCursor = cursor ?? null;
      break;
    }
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

  const data = foundDisplay
    ? collected
    : collected.filter((message) => message.role !== "tool");
  return {
    data: [...data].reverse(),
    cursor: { next: nextCursor, previous: null },
  };
}
