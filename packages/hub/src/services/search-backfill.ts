import type { Session } from "@amoshydra/oktoso-contracts";
import type { Logger } from "../lib/logger";
import type { SearchIndexService } from "./search-index";
import type { SessionService } from "./session-service";
import {
  projectMessages,
  type CachedMessage,
  type CachedTranscript,
} from "./transcript-cache";

const LIST_PAGE_SIZE = 200;
const MAX_LIST_PAGES = 100;
const MAX_MESSAGE_PAGES = 2;
const MAX_MESSAGES_PER_SESSION = 120;
const MAX_CHARS_PER_SESSION = 120_000;
const MAX_CHARS_PER_MESSAGE = 20_000;
const DEFAULT_INTERVAL_MS = 60_000;
const DEFAULT_IDLE_MS = 15_000;

export interface SearchBackfillOptions {
  sessions: SessionService;
  index: SearchIndexService;
  logger: Logger;
  /** Backfill only while the local transcript/index setting is on. */
  enabled: () => boolean;
  /** Search horizon, matching the cache setting. */
  maxSessions?: () => number;
  now?: () => number;
  intervalMs?: number;
  idleMs?: number;
  /** Small pause between provider reads so backfill stays low priority. */
  gapMs?: number;
}

export interface SearchBackfillResult {
  scanned: number;
  indexed: number;
  skipped: number;
  failed: number;
}

/**
 * Populate the search index with text-only snapshots of listed sessions that
 * were never opened through the transcript cache. Full transcripts stay out of
 * the transaction cache; only the inverted index and snippets are retained.
 */
export class SearchBackfillService {
  private readonly now: () => number;
  private readonly maxSessions: () => number;
  private readonly intervalMs: number;
  private readonly idleMs: number;
  private readonly gapMs: number;
  private controller?: AbortController;

  constructor(private readonly options: SearchBackfillOptions) {
    this.now = options.now ?? Date.now;
    this.maxSessions = options.maxSessions ?? (() => 500);
    this.intervalMs = options.intervalMs ?? DEFAULT_INTERVAL_MS;
    this.idleMs = options.idleMs ?? DEFAULT_IDLE_MS;
    this.gapMs = options.gapMs ?? 25;
  }

  start(): void {
    if (this.controller) return;
    const controller = new AbortController();
    this.controller = controller;
    void this.loop(controller.signal);
  }

  stop(): void {
    this.controller?.abort();
    this.controller = undefined;
  }

  async runOnce(
    options: { signal?: AbortSignal; limit?: number } = {},
  ): Promise<SearchBackfillResult> {
    const result: SearchBackfillResult = {
      scanned: 0,
      indexed: 0,
      skipped: 0,
      failed: 0,
    };
    if (!this.options.enabled()) return result;
    const horizon = Math.max(
      1,
      Math.floor(options.limit ?? this.maxSessions()),
    );
    const sessions = await this.listSessions(horizon, options.signal);
    result.scanned = sessions.length;
    for (const session of sessions) {
      if (options.signal?.aborted || !this.options.enabled()) break;
      if (this.options.index.indexedRevision(session.ref) === session.updatedAt) {
        result.skipped += 1;
        continue;
      }
      try {
        const page = await this.options.sessions.indexMessages(session.ref, {
          maxPages: MAX_MESSAGE_PAGES,
          maxMessages: MAX_MESSAGES_PER_SESSION * 4,
          ...(options.signal ? { signal: options.signal } : {}),
        });
        if (options.signal?.aborted || !this.options.enabled()) break;
        const transcript = buildSearchTranscript(
          session,
          page.messages,
          page.complete,
          this.now(),
        );
        await this.options.index.update(transcript, { source: "backfill" });
        result.indexed += 1;
      } catch (error) {
        if (options.signal?.aborted) break;
        result.failed += 1;
        this.options.logger.warn("Search index backfill failed", {
          providerID: session.providerID,
          ref: session.ref,
          error: error instanceof Error ? error.message : String(error),
        });
      }
      await yieldToLoop();
      if (this.gapMs > 0) {
        try {
          await sleep(this.gapMs, options.signal ?? new AbortController().signal);
        } catch {
          break;
        }
      }
    }
    return result;
  }

  private async listSessions(
    limit: number,
    signal?: AbortSignal,
  ): Promise<Session[]> {
    const collected: Session[] = [];
    const seenCursors = new Set<string>();
    let cursor: string | undefined;
    for (
      let pageIndex = 0;
      pageIndex < MAX_LIST_PAGES && collected.length < limit;
      pageIndex += 1
    ) {
      if (signal?.aborted) break;
      const page = await this.options.sessions.list({
        limit: LIST_PAGE_SIZE,
        ...(cursor ? { cursor } : {}),
      });
      collected.push(...page.data);
      if (collected.length >= limit) break;
      const next = page.cursor.next ?? undefined;
      if (!next || seenCursors.has(next)) break;
      seenCursors.add(next);
      cursor = next;
    }
    return collected.slice(0, limit);
  }

  private async loop(signal: AbortSignal): Promise<void> {
    while (!signal.aborted) {
      let delay = this.idleMs;
      if (this.options.enabled()) {
        try {
          await this.runOnce({ signal });
        } catch (error) {
          if (signal.aborted) return;
          this.options.logger.warn("Search index backfill run failed", {
            error: error instanceof Error ? error.message : String(error),
          });
        }
        delay = this.intervalMs;
      }
      try {
        await sleep(delay, signal);
      } catch {
        return;
      }
    }
  }
}

function buildSearchTranscript(
  session: Session,
  messages: Parameters<typeof projectMessages>[0],
  complete: boolean,
  storedAt: number,
): CachedTranscript {
  let truncated = !complete;
  const projected = projectMessages(messages).map((message) => {
    if (message.text.length <= MAX_CHARS_PER_MESSAGE) return message;
    truncated = true;
    return { ...message, text: message.text.slice(0, MAX_CHARS_PER_MESSAGE) };
  });
  let chars = 0;
  const kept: CachedMessage[] = [];
  for (let index = projected.length - 1; index >= 0; index -= 1) {
    const message = projected[index]!;
    if (kept.length >= MAX_MESSAGES_PER_SESSION) {
      truncated = true;
      break;
    }
    if (kept.length > 0 && chars + message.text.length > MAX_CHARS_PER_SESSION) {
      truncated = true;
      break;
    }
    chars += message.text.length;
    kept.push(message);
  }
  kept.reverse();
  return {
    ref: session.ref,
    updatedAt: session.updatedAt,
    providerID: session.providerID,
    ...(session.title ? { title: session.title } : {}),
    ...(session.project ? { project: session.project } : {}),
    complete: complete && !truncated,
    truncated,
    messages: kept,
    storedAt,
  };
}

function yieldToLoop(): Promise<void> {
  return new Promise((resolve) => setImmediate(resolve));
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal.aborted) {
      reject(signal.reason);
      return;
    }
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", abort);
      resolve();
    }, ms);
    const abort = () => {
      clearTimeout(timer);
      reject(signal.reason);
    };
    signal.addEventListener("abort", abort, { once: true });
  });
}
