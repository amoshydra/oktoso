import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Session } from "@amoshydra/oktoso-contracts";
import { afterEach, describe, expect, it } from "vitest";
import { createLogger } from "../lib/logger";
import type { CachedTranscript } from "./transcript-cache";
import { SearchIndexService } from "./search-index";
import { SearchService } from "./search-service";
import type { SessionService } from "./session-service";

const logger = createLogger({ level: "silent" });
const roots: string[] = [];

afterEach(async () => {
  await Promise.all(
    roots.splice(0).map((path) => rm(path, { recursive: true, force: true })),
  );
});

function transcript(
  overrides: Partial<CachedTranscript> & { ref: string },
): CachedTranscript {
  return {
    updatedAt: 100,
    providerID: "desktop-opencode",
    title: "Session",
    project: "oktoso",
    complete: true,
    truncated: false,
    messages: [],
    storedAt: 1_000,
    ...overrides,
  };
}

function message(id: string, text: string, at = 1) {
  return { id, role: "assistant" as const, createdAt: at, text };
}

async function setup(
  entries: CachedTranscript[],
  options: {
    sessions?: Session[];
    deepSearchMessages?: SessionService["deepSearchMessages"];
  } = {},
) {
  const root = await mkdtemp(join(tmpdir(), "oktoso-search-service-"));
  roots.push(root);
  const index = new SearchIndexService({ root, logger });
  await index.init(entries);
  const sessions = new Map(
    (options.sessions ?? []).map((session) => [session.ref, session]),
  );
  const service = new SearchService({
    index,
    sessions: {
      peek: (ref: string) => sessions.get(ref),
      statusFor: (ref: string) => sessions.get(ref)?.status,
      isArchived: () => false,
      deepSearchMessages:
        options.deepSearchMessages ??
        (async () => ({ data: [], scanned: 0, complete: true })),
    } as unknown as SessionService,
  });
  return { service, index };
}

function session(overrides: Partial<Session> & { ref: string }): Session {
  return {
    providerID: "desktop-opencode",
    nativeID: "ses_1",
    title: "Session",
    status: "idle",
    unread: false,
    updatedAt: 100,
    createdAt: 50,
    ...overrides,
  };
}

describe("SearchService", () => {
  it("dedupes sessions and keeps the best message", async () => {
    const { service } = await setup([
      transcript({
        ref: "a:1",
        title: "Auth work",
        messages: [
          message("m1", "the gateway drops the token", 10),
          message("m2", "token token token everywhere", 20),
        ],
      }),
      transcript({
        ref: "b:2",
        title: "Other",
        messages: [message("m3", "token handling", 30)],
      }),
    ]);

    const page = await service.search({ q: "token", scope: "sessions" });

    expect(page.data).toHaveLength(2);
    expect(page.data.map((row) => row.ref).sort()).toEqual(["a:1", "b:2"]);
    const first = page.data[0]!;
    expect(first.messageID).toBeDefined();
    expect(first.match).toBe("message");
    expect(first.snippet).toContain("token");
    expect(page.ready).toBe(true);
  });

  it("returns one row per message in the messages scope", async () => {
    const { service } = await setup([
      transcript({
        ref: "a:1",
        messages: [
          message("m1", "token one", 10),
          message("m2", "token two", 20),
        ],
      }),
    ]);

    const page = await service.search({ q: "token", scope: "messages" });

    expect(page.data).toHaveLength(2);
    expect(page.data.map((row) => row.messageID).sort()).toEqual(["m1", "m2"]);
  });

  it("marks a title match as a session row", async () => {
    const { service } = await setup([
      transcript({
        ref: "a:1",
        title: "Gateway migration",
        messages: [message("m1", "unrelated words")],
      }),
    ]);

    const page = await service.search({ q: "migration", scope: "sessions" });

    expect(page.data).toHaveLength(1);
    expect(page.data[0]).toMatchObject({ match: "session", ref: "a:1" });
    expect(page.data[0]?.messageID).toBeUndefined();
  });

  it("returns one page and no next cursor", async () => {
    const { service } = await setup(
      Array.from({ length: 5 }, (_, index) =>
        transcript({
          ref: `s:${index}`,
          title: `Session ${index}`,
          messages: [message(`m${index}`, `shared term ${index}`, index)],
        }),
      ),
    );

    const page = await service.search({ q: "shared", limit: 2 });
    expect(page.data).toHaveLength(2);
    expect(page.cursor).toEqual({ previous: null, next: null });

    const full = await service.search({ q: "shared", limit: 200 });
    expect(new Set(full.data.map((row) => row.ref)).size).toBe(5);
  });

  it("ignores a legacy cursor instead of paging on a moving score", async () => {
    const { service } = await setup([
      transcript({
        ref: "s:0",
        messages: [message("m0", "shared term")],
      }),
    ]);

    const page = await service.search({
      q: "shared",
      limit: 2,
      cursor: "nonsense",
    });
    expect(page.data.map((row) => row.ref)).toEqual(["s:0"]);
    expect(page.cursor).toEqual({ previous: null, next: null });
  });

  it("filters by provider and session status", async () => {
    const { service } = await setup(
      [
        transcript({
          ref: "a:1",
          providerID: "p1",
          messages: [message("m1", "shared token")],
        }),
        transcript({
          ref: "b:2",
          providerID: "p2",
          messages: [message("m2", "shared token")],
        }),
      ],
      {
        sessions: [
          session({ ref: "a:1", status: "error" }),
          session({ ref: "b:2", status: "idle" }),
        ],
      },
    );

    const byProvider = await service.search({ q: "shared", provider: "p1" });
    expect(byProvider.data.map((row) => row.ref)).toEqual(["a:1"]);

    const byStatus = await service.search({ q: "shared", status: "idle" });
    expect(byStatus.data.map((row) => row.ref)).toEqual(["b:2"]);
  });

  it("merges bounded deep-search results and reports the scan coverage", async () => {
    const { service } = await setup(
      [transcript({ ref: "a:1", messages: [message("m1", "token cached")] })],
      {
        sessions: [session({ ref: "b:2", title: "Deep session" })],
        deepSearchMessages: async () => ({
          data: [
            {
              ref: "b:2",
              title: "Deep session",
              providerID: "desktop-opencode",
              updatedAt: 100,
              snippet: "…token live…",
              match: "message",
              messageID: "m_deep",
              role: "assistant",
              createdAt: 20,
              score: 1,
            },
          ],
          scanned: 1,
          complete: false,
        }),
      },
    );

    const page = await service.search({
      q: "token",
      scope: "messages",
      deep: true,
    });

    expect(page.data.map((row) => row.ref).sort()).toEqual(["a:1", "b:2"]);
    expect(page.deep).toEqual({ scanned: 1, complete: false });
  });

  it("returns metadata from the session cache", async () => {
    const { service } = await setup(
      [transcript({ ref: "a:1", messages: [message("m1", "shared token")] })],
      {
        sessions: [
          session({
            ref: "a:1",
            directory: "/home/me/oktoso",
            project: "oktoso",
          }),
        ],
      },
    );

    const page = await service.search({ q: "shared" });
    expect(page.data[0]?.directory).toBe("/home/me/oktoso");
  });
});

describe("SearchService page filling", () => {
  it("dedupes message hits without shrinking the session page", async () => {
    const { service } = await setup([
      transcript({
        ref: "s:many",
        title: "Many",
        messages: [
          message("m1", "shared token token token", 3),
          message("m2", "shared token token token", 2),
          message("m3", "shared token token token", 1),
        ],
      }),
      transcript({
        ref: "s:one",
        title: "One",
        messages: [message("m4", "shared token", 1)],
      }),
    ]);

    const page = await service.search({ q: "shared", scope: "sessions", limit: 2 });

    expect(page.data.map((row) => row.ref).sort()).toEqual([
      "s:many",
      "s:one",
    ]);
  });
});
