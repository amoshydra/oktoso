import { mkdtemp, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Message, MessagePage, Session } from "@amoshydra/oktoso-contracts";
import { MemoryStateStore } from "@amoshydra/oktoso-storage";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createLogger } from "../lib/logger";
import { TranscriptCacheService } from "./transcript-cache";

const logger = createLogger({ level: "silent" });
const roots: string[] = [];

async function root(): Promise<string> {
  const path = await mkdtemp(join(tmpdir(), "oktoso-transcripts-"));
  roots.push(path);
  return join(path, "transcripts");
}

afterEach(async () => {
  await Promise.all(
    roots.splice(0).map((path) => rm(path, { recursive: true, force: true })),
  );
});

function session(overrides: Partial<Session> = {}): Session {
  return {
    ref: "test:ses_1",
    providerID: "test",
    nativeID: "ses_1",
    title: "Session one",
    project: "oktoso",
    status: "idle",
    unread: false,
    updatedAt: 100,
    createdAt: 50,
    ...overrides,
  };
}

function message(id: string, createdAt: number, text = "hello"): Message {
  return {
    id,
    sessionRef: "test:ses_1",
    role: "assistant",
    parts: [{ type: "text", text }],
    createdAt,
  };
}

function page(messages: Message[], next: string | null = null): MessagePage {
  return { data: messages, cursor: { previous: null, next } };
}

async function setup(
  options: { enabled?: boolean; now?: () => number; maxSessions?: number } = {},
) {
  const directory = await root();
  const store = new MemoryStateStore();
  if (options.enabled) {
    await store.update((state) => {
      state.transcriptCache = {
        enabled: true,
        ttlDays: 7,
        maxSessions: options.maxSessions ?? 200,
      };
    });
  }
  const service = new TranscriptCacheService({
    root: directory,
    store,
    logger,
    ...(options.now ? { now: options.now } : {}),
  });
  await service.init();
  return { service, store, directory };
}

describe("TranscriptCacheService", () => {
  it("keeps nothing while the cache is off", async () => {
    const { service, store } = await setup();

    await service.record(session(), page([message("m1", 1)]));

    expect(await service.read("test:ses_1")).toBeUndefined();
    expect(await service.all()).toEqual([]);
    expect(store.getState().transcriptCache.enabled).toBe(false);
    expect(service.stats().sessions).toBe(0);
  });

  it("stores a read and reports it in the stats", async () => {
    const { service } = await setup({ enabled: true });

    await service.record(
      session(),
      page([message("m1", 1, "first"), message("m2", 2, "second")]),
    );

    const cached = await service.read("test:ses_1");
    expect(cached?.ref).toBe("test:ses_1");
    expect(cached?.title).toBe("Session one");
    expect(cached?.updatedAt).toBe(100);
    expect(cached?.complete).toBe(true);
    expect(cached?.messages.map((item) => item.id)).toEqual(["m1", "m2"]);
    expect(service.stats()).toMatchObject({
      sessions: 1,
      completeSessions: 1,
    });
    expect(service.stats().bytes).toBeGreaterThan(0);
  });

  it("merges a later page of the same revision without duplicating messages", async () => {
    const { service } = await setup({ enabled: true });

    await service.record(session(), page([message("m2", 2)], "older"));
    expect((await service.read("test:ses_1"))?.complete).toBe(false);

    await service.record(
      session(),
      page([message("m1", 1), message("m2", 2)], null),
    );

    const cached = await service.read("test:ses_1");
    expect(cached?.messages.map((item) => item.id)).toEqual(["m1", "m2"]);
    expect(cached?.complete).toBe(true);
  });

  it("replaces the transcript when the provider revision changes", async () => {
    const { service } = await setup({ enabled: true });

    await service.record(session(), page([message("m1", 1, "old")]));
    await service.record(
      session({ updatedAt: 200 }),
      page([message("m9", 9, "new")]),
    );

    const cached = await service.read("test:ses_1");
    expect(cached?.updatedAt).toBe(200);
    expect(cached?.messages.map((item) => item.id)).toEqual(["m9"]);
  });

  it("drops a transcript past its TTL", async () => {
    let now = 1_000;
    const { service } = await setup({ enabled: true, now: () => now });

    await service.record(session(), page([message("m1", 1)]));
    now += 8 * 24 * 60 * 60 * 1_000;

    expect(await service.read("test:ses_1")).toBeUndefined();
    expect(service.stats().sessions).toBe(0);
  });

  it("evicts the least recently used transcript past the session cap", async () => {
    let now = 1_000;
    const { service, store } = await setup({ enabled: true, now: () => now });
    await store.update((state) => {
      state.transcriptCache = { enabled: true, ttlDays: 7, maxSessions: 10 };
    });

    for (let index = 0; index < 11; index += 1) {
      now += 1_000;
      await service.record(
        session({ ref: `test:ses_${index}`, nativeID: `ses_${index}` }),
        page([message(`m${index}`, index)]),
      );
    }

    expect(service.stats().sessions).toBe(10);
    expect(await service.read("test:ses_0")).toBeUndefined();
    expect(await service.read("test:ses_10")).toBeDefined();
  });

  it("deletes stored transcripts when the cache is turned off", async () => {
    const { service, directory } = await setup({ enabled: true });

    await service.record(session(), page([message("m1", 1)]));
    const view = await service.update({ enabled: false });

    expect(view.settings.enabled).toBe(false);
    expect(view.stats.sessions).toBe(0);
    expect(await service.read("test:ses_1")).toBeUndefined();

    const leftover = await readdir(directory).catch(() => [] as string[]);
    expect(leftover.filter((name) => name !== "index.json")).toEqual([]);
  });

  it("clears without touching provider state", async () => {
    const { service } = await setup({ enabled: true });

    await service.record(session(), page([message("m1", 1)]));
    await service.clear();

    expect(service.stats().sessions).toBe(0);
    expect(await service.all()).toEqual([]);
    expect(service.settings().enabled).toBe(true);
  });


  it("keeps every page when two records for one session race", async () => {
    const { service } = await setup({ enabled: true });

    await Promise.all([
      service.record(session(), page([message("m1", 1)], "older")),
      service.record(session(), page([message("m2", 2)], null)),
    ]);

    const cached = await service.read("test:ses_1");
    expect(cached?.messages.map((item) => item.id).sort()).toEqual(["m1", "m2"]);
  });

  it("persists the index after a limit change", async () => {
    const { service, directory } = await setup({ enabled: true });
    for (let index = 0; index < 11; index += 1) {
      await service.record(
        session({ ref: `test:ses_${index}`, nativeID: `ses_${index}` }),
        page([message(`m${index}`, index)]),
      );
    }

    await service.update({ maxSessions: 10 });
    const onDisk = JSON.parse(
      await readFile(join(directory, "index.json"), "utf8"),
    ) as { entries: Record<string, unknown> };
    expect(Object.keys(onDisk.entries)).toHaveLength(10);
  });

  it("persists the last use time so LRU survives a restart", async () => {
    let now = 1_000;
    const { service, store, directory } = await setup({
      enabled: true,
      maxSessions: 10,
      now: () => now,
    });
    const record = async (
      target: TranscriptCacheService,
      ref: string,
      at: number,
    ) => {
      now = at;
      await target.record(
        session({ ref, nativeID: ref.replace("test:", "") }),
        page([message(`m-${ref}`, at)]),
      );
    };

    for (let index = 0; index < 10; index += 1) {
      await record(service, `test:ses_${index}`, 1_000 + index);
    }
    now = 2_000;
    await service.read("test:ses_0");
    await service.whenIdle();

    const restarted = new TranscriptCacheService({
      root: directory,
      store,
      logger,
      now: () => now,
    });
    await restarted.init();
    await record(restarted, "test:ses_plus", 3_000);

    expect(restarted.stats().sessions).toBe(10);
    // The refreshed transcript survives; the one written right after it goes.
    expect(await restarted.read("test:ses_0")).toBeDefined();
    expect(await restarted.read("test:ses_1")).toBeUndefined();
  });

  it("serves nothing while the cache is off", async () => {
    const { service } = await setup({ enabled: true });
    await service.record(session(), page([message("m1", 1)]));
    await service.update({ enabled: false });

    expect(await service.read("test:ses_1")).toBeUndefined();
    expect(await service.all()).toEqual([]);
  });

  it("drops orphan files and abandoned temp files at start", async () => {
    const { directory } = await setup({ enabled: true });
    await writeFile(join(directory, "deadbeef.json"), "{}", { mode: 0o600 });
    await writeFile(join(directory, "leftover.tmp"), "{}", { mode: 0o600 });

    const restarted = new TranscriptCacheService({
      root: directory,
      store: new MemoryStateStore(),
      logger,
    });
    await restarted.init();

    const names = await readdir(directory);
    expect(names).not.toContain("deadbeef.json");
    expect(names).not.toContain("leftover.tmp");
  });

  it("stores text only, never tool output or reasoning", async () => {
    const { service } = await setup({ enabled: true });
    const rich: Message = {
      id: "m1",
      sessionRef: "test:ses_1",
      role: "assistant",
      createdAt: 1,
      parts: [
        { type: "reasoning", text: "hidden thinking" },
        { type: "text", text: "visible answer" },
        { type: "tool", id: "call_1", name: "bash", status: "completed" },
      ],
    };

    await service.record(session(), page([rich]));
    const cached = await service.read("test:ses_1");

    expect(cached?.messages).toHaveLength(1);
    expect(cached?.messages[0]?.text).toBe("visible answer");
    expect(JSON.stringify(cached)).not.toContain("hidden thinking");
    expect(JSON.stringify(cached)).not.toContain("bash");
  });

  it("caps a single transcript and marks it truncated", async () => {
    const { service } = await setup({ enabled: true });
    const huge = "x".repeat(1_100_000);

    await service.record(session(), page([message("m1", 1, huge)]));

    const cached = await service.read("test:ses_1");
    expect(cached?.truncated).toBe(true);
  });

  it("keeps the search index in step with the cache", async () => {
    const { service } = await setup({ enabled: true });
    const updated: string[] = [];
    const removed: string[] = [];
    let clears = 0;
    service.attachSearch({
      async update(transcript: { ref: string }) {
        updated.push(transcript.ref);
      },
      async remove(ref: string) {
        removed.push(ref);
      },
      async clear() {
        clears += 1;
      },
    } as never);

    await service.record(session(), page([message("m1", 1)]));
    expect(updated).toEqual(["test:ses_1"]);

    await service.update({ enabled: false });
    expect(clears).toBe(1);
    expect(await service.read("test:ses_1")).toBeUndefined();
  });

  it("reindexes a title change that keeps the provider revision", async () => {
    const { service } = await setup({ enabled: true });
    const updated: string[] = [];
    service.attachSearch({
      async update(transcript: { ref: string }) {
        updated.push(transcript.ref);
      },
      async remove() {},
      async clear() {},
    } as never);

    await service.record(session({ title: "Old title" }), page([message("m1", 1)]));
    await service.record(session({ title: "New title" }), page([message("m1", 1)]));
    await service.record(session({ title: "New title" }), page([message("m1", 1)]));

    expect(updated).toEqual(["test:ses_1", "test:ses_1"]);
    expect((await service.read("test:ses_1"))?.title).toBe("New title");
  });

  it("hands the index a full pass when the cache is enabled", async () => {
    const { service } = await setup();
    let reconciled = 0;
    service.attachSearch({
      async update() {},
      async remove() {},
      async clear() {},
      async reconcile() {
        reconciled += 1;
      },
    } as never);

    await service.update({ enabled: true });

    expect(reconciled).toBe(1);
  });

  it("tells the search index when a transcript expires", async () => {
    let now = 1_000;
    const { service } = await setup({ enabled: true, now: () => now });
    const removed: string[] = [];
    service.attachSearch({
      async update() {},
      async remove(ref: string) {
        removed.push(ref);
      },
      async clear() {},
    } as never);

    await service.record(session(), page([message("m1", 1)]));
    now += 8 * 24 * 60 * 60 * 1_000;
    await service.read("test:ses_1");

    expect(removed).toEqual(["test:ses_1"]);
  });

  it("ignores a corrupt index instead of failing to start", async () => {
    const store = new MemoryStateStore();
    const directory = await root();
    const { mkdir } = await import("node:fs/promises");
    await mkdir(directory, { recursive: true });
    await writeFile(join(directory, "index.json"), "{not json", { mode: 0o600 });

    const service = new TranscriptCacheService({
      root: directory,
      store,
      logger,
    });
    await service.init();

    expect(service.stats().sessions).toBe(0);
  });

  it("does not count a startup sweep as recent use", async () => {
    let now = 1_000;
    const { service, directory } = await setup({ enabled: true, now: () => now });
    await service.record(session({ ref: "test:old" }), page([message("m1", 1)]));
    now = 2_000;
    await service.record(session({ ref: "test:fresh" }), page([message("m2", 2)]));
    now = 3_000;
    await service.read("test:old");
    await service.whenIdle();

    const readIndex = async () =>
      JSON.parse(await readFile(join(directory, "index.json"), "utf8")) as {
        entries: Record<string, { lastUsedAt: number }>;
      };
    const before = await readIndex();

    await service.all();
    await service.whenIdle();
    const after = await readIndex();

    expect(after.entries["test:old"]?.lastUsedAt).toBe(
      before.entries["test:old"]?.lastUsedAt,
    );
    expect(after.entries["test:fresh"]?.lastUsedAt).toBe(
      before.entries["test:fresh"]?.lastUsedAt,
    );
  });

  it("coalesces index writes instead of rewriting per transcript", async () => {
    vi.useFakeTimers();
    try {
      const { service, directory } = await setup({ enabled: true });
      const indexPath = join(directory, "index.json");
      const before = JSON.parse(await readFile(indexPath, "utf8")) as {
        entries: Record<string, unknown>;
      };

      await service.record(
        session({ ref: "test:ses_a", nativeID: "ses_a" }),
        page([message("m1", 1)]),
      );
      await service.record(
        session({ ref: "test:ses_b", nativeID: "ses_b" }),
        page([message("m2", 2)]),
      );

      const pending = JSON.parse(await readFile(indexPath, "utf8")) as {
        entries: Record<string, unknown>;
      };
      expect(pending.entries).toEqual(before.entries);

      await service.whenIdle();
      const flushed = JSON.parse(await readFile(indexPath, "utf8")) as {
        entries: Record<string, unknown>;
      };
      expect(Object.keys(flushed.entries).sort()).toEqual([
        "test:ses_a",
        "test:ses_b",
      ]);
    } finally {
      vi.useRealTimers();
    }
  });

  it("reports the bytes it actually writes", async () => {
    const { service, directory } = await setup({ enabled: true });
    await service.record(
      session(),
      page([message("m1", 1, "a reasonably long message body")]),
    );

    const entries = service.stats();
    const names = await readdir(directory);
    let fileBytes = 0;
    for (const name of names) {
      if (name === "index.json") continue;
      fileBytes += (await stat(join(directory, name))).size;
    }

    expect(entries.bytes).toBe(fileBytes);
  });
});
