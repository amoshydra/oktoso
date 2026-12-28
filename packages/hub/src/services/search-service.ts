import type {
  SearchPage,
  SearchQuery,
  SearchResult,
} from "@amoshydra/oktoso-contracts";
import { snippetAround, type SearchHit, type SearchIndexService } from "./search-index";
import type { SessionService } from "./session-service";
import type { TranscriptCacheService } from "./transcript-cache";

/** Hard ceiling on the candidates one query may rank. */
const MAX_CANDIDATES = 500;

export interface SearchServiceOptions {
  index: SearchIndexService;
  sessions: SessionService;
  /** Optional: used to re-snippet a deep match whose stored excerpt misses it. */
  cache?: TranscriptCacheService;
  /** Whether the transcript cache is on; the UI uses it to explain empties. */
  enabled?: () => boolean;
}

/**
 * Turns index hits into API rows.
 *
 * Sessions dedupe by ref and keep their best-scoring message; the messages
 * scope returns one row per matching message.
 *
 * Results are returned in one page. The ranking score is recomputed from live
 * corpus statistics, so a cursor over an offset or a score cannot stay stable
 * while transcripts are written; the limit (up to 200) is the page.
 */
export class SearchService {
  constructor(private readonly options: SearchServiceOptions) {}

  async search(query: SearchQuery, signal?: AbortSignal): Promise<SearchPage> {
    const limit = query.limit ?? 20;
    const scope = query.scope ?? "all";
    // Dedupe can collapse many message hits into one session row, so rank the
    // full candidate set before trimming to the page.
    const wanted = MAX_CANDIDATES;

    const hits = this.options.index.search(query.q, {
      limit: wanted,
      ...(query.provider ? { providerID: query.provider } : {}),
      ...(scope === "messages"
        ? { kind: "message" as const }
        : { scope: "session" as const }),
    });

    const best = new Map<string, SearchHit>();
    for (const hit of hits) {
      if (scope === "messages" && hit.kind === "title") continue;
      const key =
        scope === "messages" ? `${hit.ref}#${hit.messageID ?? hit.createdAt}` : hit.ref;
      const current = best.get(key);
      if (!current || hit.score > current.score) best.set(key, hit);
    }

    const rows: SearchResult[] = [];
    for (const hit of best.values()) {
      const session = this.options.sessions.peek(hit.ref);
      if (this.options.sessions.isArchived(hit.ref)) continue;
      if (
        query.status &&
        this.options.sessions.statusFor(hit.ref) !== query.status
      ) {
        continue;
      }
      const directory = session?.directory;
      rows.push({
        ref: hit.ref,
        title: hit.title,
        providerID: hit.providerID,
        ...(hit.project ? { project: hit.project } : {}),
        ...(directory ? { directory } : {}),
        updatedAt: hit.updatedAt,
        ...(hit.snippet ? { snippet: hit.snippet } : {}),
        match: hit.kind === "title" ? "session" : "message",
        ...(hit.messageID ? { messageID: hit.messageID } : {}),
        ...(hit.role ? { role: hit.role as SearchResult["role"] } : {}),
        ...(hit.createdAt ? { createdAt: hit.createdAt } : {}),
        score: hit.score,
      });
    }

    let deepInfo: { scanned: number; complete: boolean } | undefined;
    if (query.deep && scope !== "sessions") {
      const deep = await this.options.sessions.deepSearchMessages({
        q: query.q,
        ...(query.provider ? { provider: query.provider } : {}),
        ...(query.status ? { status: query.status } : {}),
        ...(signal ? { signal } : {}),
      });
      deepInfo = { scanned: deep.scanned, complete: deep.complete };
      const seen = new Set(
        rows.map((row) => `${row.ref}#${row.messageID ?? row.createdAt}`),
      );
      for (const row of deep.data) {
        const key = `${row.ref}#${row.messageID ?? row.createdAt}`;
        if (seen.has(key)) continue;
        seen.add(key);
        rows.push(row);
      }
    }

    rows.sort(
      (left, right) =>
        (right.score ?? 0) - (left.score ?? 0) ||
        right.updatedAt - left.updatedAt ||
        left.ref.localeCompare(right.ref) ||
        (left.messageID ?? "").localeCompare(right.messageID ?? ""),
    );

    const page = rows.slice(0, limit);
    await this.refreshSnippets(page, query.q);
    return {
      data: page,
      cursor: { previous: null, next: null },
      ready: this.options.index.stats().ready,
      enabled: this.options.enabled ? this.options.enabled() : true,
      ...(deepInfo ? { deep: deepInfo } : {}),
    };
  }

  /**
   * A document's stored excerpt is its first 200 characters, so a deep match
   * can land outside it. When the transcript is still cached, re-cut the
   * snippet from the message text; otherwise the stored excerpt stands.
   */
  private async refreshSnippets(page: SearchResult[], query: string): Promise<void> {
    const cache = this.options.cache;
    if (!cache || page.length === 0) return;
    const terms = query.toLowerCase();
    await Promise.all(
      page.map(async (row) => {
        if (!row.snippet || row.snippet.toLowerCase().includes(terms)) return;
        if (!row.messageID) return;
        const transcript = await cache.read(row.ref, { touch: false });
        const message = transcript?.messages.find(
          (entry) => entry.id === row.messageID,
        );
        if (message) row.snippet = snippetAround(message.text, query);
      }),
    );
  }
}
