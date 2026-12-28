import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Message, Session, SessionPage } from "@amoshydra/oktoso-contracts";
import { afterEach, describe, expect, it, vi } from "vitest";
import { createLogger } from "../lib/logger";
import { SearchBackfillService } from "./search-backfill";
import { SearchIndexService } from "./search-index";
import type { SessionService } from "./session-service";

const logger = createLogger({ level: "silent" });
const roots: string[] = [];

afterEach(async () => {
  await Promise.all(
    roots.splice(0).map((root) => rm(root, { recursive: true, force: true })),
  );
});

function session(ref: string, updatedAt = 100): Session {
  return {
    ref,
    providerID: "test",
    nativeID: ref.slice(ref.indexOf(":") + 1),
    title: `Session ${ref}`,
    project: "project",
    status: "idle",
    unread: false,
    updatedAt,
    createdAt: 50,
  };
}

function message(id: string, parts: Message["parts"], createdAt = 10): Message {
  return {
    id,
    sessionRef: "test:ses_1",
    role: "assistant",
    parts,
    createdAt,
  };
}

async function setup(options: {
  enabled?: boolean;
  sessions?: Session[];
  messages?: Record<string, Message[]>;
}) {
  const root = await mkdtemp(join(tmpdir(), "oktoso-backfill-"));
  roots.push(root);
  const index = new SearchIndexService({
    root: join(root, "search"),
    logger,
    enabled: () => options.enabled ?? true,
  });
  await index.init([]);
  const sessions = options.sessions ?? [session("test:ses_1")];
  const messages = options.messages ?? {
    "test:ses_1": [
      message("m1", [
        { type: "reasoning", text: "hidden reasoning" },
        { type: "text", text: "visible searchable answer" },
        {
          type: "tool",
          id: "t1",
          name: "read",
          status: "completed",
          output: "hidden tool output",
        },
      ]),
    ],
  };
  const indexMessages = vi.fn(async (ref: string) => ({
    messages: messages[ref] ?? [],
    complete: true,
  }));
  const list = vi.fn(async (query: { limit?: number; cursor?: string }): Promise<SessionPage> => {
    const offset = query.cursor ? Number(query.cursor) : 0;
    const limit = query.limit ?? 200;
    const page = sessions.slice(offset, offset + limit);
    return {
      data: page,
      cursor: {
        next: offset + limit < sessions.length ? String(offset + limit) : null,
        previous: null,
      },
    };
  });
  const fakeSessions = {
    list,
    indexMessages,
  } as unknown as SessionService;
  const worker = new SearchBackfillService({
    sessions: fakeSessions,
    index,
    logger,
    enabled: () => options.enabled ?? true,
    maxSessions: () => 500,
    now: () => 1_000,
  });
  return { worker, index, indexMessages, list, sessions };
}

describe("SearchBackfillService", () => {
  it("indexes text parts only and leaves reasoning and tool output out", async () => {
    const { worker, index, indexMessages } = await setup({});

    const result = await worker.runOnce();

    expect(result).toEqual({ scanned: 1, indexed: 1, skipped: 0, failed: 0 });
    expect(indexMessages).toHaveBeenCalledTimes(1);
    expect(index.search("visible").map((hit) => hit.ref)).toEqual(["test:ses_1"]);
    expect(index.search("hidden")).toEqual([]);
  });

  it("does nothing while the index setting is off", async () => {
    const { worker, index, indexMessages } = await setup({ enabled: false });

    const result = await worker.runOnce();

    expect(result).toEqual({ scanned: 0, indexed: 0, skipped: 0, failed: 0 });
    expect(indexMessages).not.toHaveBeenCalled();
    expect(index.indexedRefs()).toEqual([]);
  });

  it("skips unchanged revisions and reindexes updated sessions", async () => {
    const sessions = [session("test:ses_1", 100)];
    const { worker, indexMessages, index } = await setup({
      sessions,
      messages: { "test:ses_1": [message("m1", [{ type: "text", text: "first" }])] },
    });

    expect((await worker.runOnce()).indexed).toBe(1);
    expect((await worker.runOnce()).skipped).toBe(1);
    expect(indexMessages).toHaveBeenCalledTimes(1);
    expect(index.indexedRevision("test:ses_1")).toBe(100);

    sessions[0] = session("test:ses_1", 200);
    const result = await worker.runOnce();
    expect(result.indexed).toBe(1);
    expect(indexMessages).toHaveBeenCalledTimes(2);
    expect(index.indexedRevision("test:ses_1")).toBe(200);
  });

  it("keeps backfilled entries across a cache reconcile and reload", async () => {
    const { worker, index } = await setup({});
    await worker.runOnce();

    await index.reconcile([]);
    await index.whenIdle();
    const reloaded = new SearchIndexService({
      root: join(roots.at(-1)!, "search"),
      logger,
    });
    await reloaded.init([]);
    await reloaded.reconcile([]);

    expect(reloaded.indexedRevision("test:ses_1")).toBe(100);
    expect(reloaded.search("visible").map((hit) => hit.ref)).toEqual([
      "test:ses_1",
    ]);
  });

  it("continues after a provider read failure", async () => {
    const sessions = [session("test:bad"), session("test:good")];
    const root = await mkdtemp(join(tmpdir(), "oktoso-backfill-fail-"));
    roots.push(root);
    const index = new SearchIndexService({ root, logger });
    await index.init([]);
    const worker = new SearchBackfillService({
      sessions: {
        list: async () => ({ data: sessions, cursor: { previous: null, next: null } }),
        indexMessages: async (ref: string) => {
          if (ref === "test:bad") throw new Error("offline");
          return {
            messages: [message("m1", [{ type: "text", text: "good answer" }])],
            complete: true,
          };
        },
      } as unknown as SessionService,
      index,
      logger,
      enabled: () => true,
      now: () => 1_000,
    });

    const result = await worker.runOnce();

    expect(result).toEqual({ scanned: 2, indexed: 1, skipped: 0, failed: 1 });
    expect(index.search("answer").map((hit) => hit.ref)).toEqual(["test:good"]);
  });
});
