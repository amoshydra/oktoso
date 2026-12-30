import { describe, expect, it, vi } from "vitest";
import type { Session, SessionListQuery } from "@amoshydra/oktoso-contracts";
import { ProviderError, type ProviderAdapter } from "@amoshydra/oktoso-providers";
import { MemoryStateStore } from "@amoshydra/oktoso-storage";
import { createLogger } from "../lib/logger";
import { notImplemented } from "../domain/errors";
import type { ProviderRegistry } from "./provider-registry";
import type { TranscriptCacheService } from "./transcript-cache";
import {
  SessionService,
  type SessionServiceOptions,
} from "./session-service";

const logger = createLogger({ level: "silent" });

function makeSession(
  overrides: Partial<Session> & Pick<Session, "ref" | "title">,
): Session {
  return {
    providerID: "test",
    nativeID: overrides.ref.slice(overrides.ref.indexOf(":") + 1),
    status: "idle",
    unread: false,
    updatedAt: 100,
    createdAt: 50,
    ...overrides,
  };
}

function makeRegistry(adapters: ProviderAdapter[]): ProviderRegistry {
  return {
    adapters: () => adapters,
    adapter: (id: string) => adapters.find((adapter) => adapter.id === id),
    get: (id: string) =>
      adapters.some((adapter) => adapter.id === id)
        ? { id, enabled: true, status: "online" }
        : undefined,
    timeoutMs: () => 15_000,
  } as unknown as ProviderRegistry;
}


describe("SessionService.deepSearchMessages", () => {
  it("scans recent sessions on demand without writing transcript cache", async () => {
    const session = makeSession({ ref: "test:ses_deep", title: "Deep" });
    const adapter = {
      id: "test",
      listSessions: async () => ({
        data: [session],
        cursor: { previous: null, next: null },
      }),
      getMessages: async () => ({
        data: [
          {
            id: "m1",
            sessionRef: session.ref,
            role: "assistant",
            createdAt: 10,
            parts: [
              { type: "text", text: "the shipped token is here" },
              { type: "reasoning", text: "hidden token" },
            ],
          },
        ],
        cursor: { previous: null, next: null },
      }),
    } as unknown as ProviderAdapter;
    const service = new SessionService(makeRegistry([adapter]), logger);

    const result = await service.deepSearchMessages({ q: "token" });

    expect(result.complete).toBe(true);
    expect(result.scanned).toBe(1);
    expect(result.data).toMatchObject([
      { ref: session.ref, messageID: "m1", match: "message" },
    ]);
  });
});

describe("SessionService.messages after", () => {
  it("returns only messages newer than the anchor", async () => {
    const calls: unknown[] = [];
    const page = (ids: string[], next: string | null = null) => ({
      data: ids.map((id) => ({
        id,
        sessionRef: "test:ses_a",
        role: "assistant" as const,
        parts: [{ type: "text" as const, text: id }],
        createdAt: 1,
      })),
      cursor: { previous: null, next },
    });
    const adapter = {
      id: "test",
      getMessages: vi.fn(async (_ref, query) => {
        calls.push(query);
        if (query.cursor === "older") return page(["m1", "m2"]);
        return page(["m5", "m4", "m3"], "older");
      }),
    } as unknown as ProviderAdapter;
    const service = new SessionService(makeRegistry([adapter]), logger);

    const result = await service.messages("test:ses_a", {
      after: "m3",
      order: "desc",
      limit: 50,
    });

    expect(result.data.map((message) => message.id)).toEqual(["m5", "m4"]);
    expect(result.cursor).toEqual({ next: null, previous: null });
    expect(calls[0]).toMatchObject({ limit: 200, order: "desc" });

    const withAnchor = await service.messages("test:ses_a", {
      after: "m3",
      includeLast: true,
      order: "desc",
      limit: 50,
    });
    expect(withAnchor.data.map((message) => message.id)).toEqual([
      "m5",
      "m4",
      "m3",
    ]);
  });

  it("pages backwards when the anchor is on an older page", async () => {
    const page = (ids: string[], next: string | null = null) => ({
      data: ids.map((id) => ({
        id,
        sessionRef: "test:ses_a",
        role: "assistant" as const,
        parts: [{ type: "text" as const, text: id }],
        createdAt: 1,
      })),
      cursor: { previous: null, next },
    });
    const adapter = {
      id: "test",
      getMessages: vi.fn(async (_ref, query) =>
        query.cursor
          ? page(["m1", "m0"])
          : page(["m3", "m2"], "older"),
      ),
    } as unknown as ProviderAdapter;
    const service = new SessionService(makeRegistry([adapter]), logger);

    const result = await service.messages("test:ses_a", {
      after: "m0",
      order: "desc",
      limit: 10,
    });

    expect(result.data.map((message) => message.id)).toEqual([
      "m3",
      "m2",
      "m1",
    ]);
  });
});

describe("SessionService.compact", () => {
  it("refuses to compact a running session", async () => {
    const session = makeSession({
      ref: "test:ses_running",
      providerID: "test",
      title: "Running",
      status: "running",
    });
    const compactSession = vi.fn(async () => undefined);
    const adapter = {
      id: "test",
      getSession: async () => ({ ...session }),
      compactSession,
    } as unknown as ProviderAdapter;
    const service = new SessionService(makeRegistry([adapter]), logger);
    await service.get(session.ref);

    await expect(service.compact(session.ref)).rejects.toMatchObject({
      code: "conflict",
    });
    expect(compactSession).not.toHaveBeenCalled();
  });

  it("queues a compaction for an idle session", async () => {
    const session = makeSession({
      ref: "test:ses_idle",
      providerID: "test",
      title: "Idle",
      status: "idle",
    });
    const compactSession = vi.fn(async () => undefined);
    const adapter = {
      id: "test",
      getSession: async () => ({ ...session }),
      compactSession,
    } as unknown as ProviderAdapter;
    const service = new SessionService(makeRegistry([adapter]), logger);
    await service.get(session.ref);

    await service.compact(session.ref);
    expect(compactSession).toHaveBeenCalledWith(
      session.ref,
      expect.any(AbortSignal),
    );
  });
});

describe("SessionService history", () => {
  it("refuses undo when the provider does not advertise it", async () => {
    const adapter = {
      id: "test",
      capabilities: {},
      history: vi.fn(async () => ({ mode: "revert", canUndo: true })),
    } as unknown as ProviderAdapter;
    const service = new SessionService(makeRegistry([adapter]), logger);

    await expect(service.undoLastTurn("test:ses_a")).rejects.toMatchObject({
      code: "not_implemented",
    });
    expect(adapter.history).not.toHaveBeenCalled();
  });

  it("delegates history, undo, redo, and file restore to the adapter", async () => {
    const state = { mode: "revert" as const, canUndo: true, canRedo: false };
    const history = vi.fn(async () => state);
    const undoLastTurn = vi.fn(async () => ({
      mode: "revert" as const,
      canUndo: false,
      canRedo: true,
    }));
    const redoLastTurn = vi.fn(async () => state);
    const restoreHistoryFiles = vi.fn(async () => state);
    const adapter = {
      id: "test",
      capabilities: { undo: true, redo: true, restoreFiles: true },
      history,
      undoLastTurn,
      redoLastTurn,
      restoreHistoryFiles,
    } as unknown as ProviderAdapter;
    const service = new SessionService(makeRegistry([adapter]), logger);

    await expect(service.history("test:ses_a")).resolves.toEqual(state);
    await expect(service.undoLastTurn("test:ses_a")).resolves.toMatchObject({
      canRedo: true,
    });
    await expect(service.redoLastTurn("test:ses_a")).resolves.toEqual(state);
    await expect(
      service.restoreHistoryFiles("test:ses_a"),
    ).resolves.toEqual(state);
    expect(undoLastTurn).toHaveBeenCalledWith(
      "test:ses_a",
      expect.any(AbortSignal),
    );
    expect(redoLastTurn).toHaveBeenCalledWith(
      "test:ses_a",
      expect.any(AbortSignal),
    );
    expect(restoreHistoryFiles).toHaveBeenCalledWith(
      "test:ses_a",
      expect.any(AbortSignal),
    );
  });
});

describe("SessionService file roots", () => {
  const session = makeSession({
    ref: "test:ses_files",
    providerID: "test",
    title: "Files",
    directory: "/home/me/project",
  });
  const messages = {
    data: [
      {
        id: "msg_1",
        sessionRef: session.ref,
        role: "assistant" as const,
        createdAt: 1,
        parts: [
          {
            type: "tool" as const,
            id: "tool_1",
            name: "write",
            status: "completed",
            input: { path: "/tmp/records/proto.png" },
          },
          {
            type: "tool" as const,
            id: "tool_2",
            name: "write",
            status: "completed",
            input: { path: "/tmp/records/report.html" },
          },
          {
            type: "tool" as const,
            id: "tool_3",
            name: "write",
            status: "completed",
            input: { path: "/tmp/records/style.css" },
          },
          {
            type: "tool" as const,
            id: "tool_4",
            name: "write",
            status: "completed",
            input: { path: "/tmp/records/assets/app.js" },
          },
          {
            type: "tool" as const,
            id: "tool_5",
            name: "write",
            status: "completed",
            input: { path: "/tmp/other/secret.txt" },
          },
        ],
      },
    ],
    cursor: { next: null, previous: null },
  };

  function harness() {
    const readFile = vi.fn(async () => ({
      body: new Uint8Array([1]),
      contentType: "image/png",
    }));
    const fileRoots = vi.fn(async () => [
      "/home/me/project",
      "/home/me/worktrees/one",
    ]);
    const adapter = {
      id: "test",
      capabilities: { files: true },
      getSession: async () => ({ ...session }),
      getMessages: async () => messages,
      listSessions: async () => ({
        data: [],
        cursor: { next: null, previous: null },
      }),
      fileRoots,
      readFile,
    } as unknown as ProviderAdapter;
    const service = new SessionService(makeRegistry([adapter]), logger, {
      previewRoots: ["/tmp/opencode"],
    });
    return { service, readFile, fileRoots };
  }

  it("combines provider roots with configured roots", async () => {
    const { service } = harness();
    await expect(service.fileRoots(session.ref)).resolves.toEqual([
      "/home/me/project",
      "/home/me/worktrees/one",
      "/tmp/opencode",
    ]);
  });

  it("resolves a path under a project worktree", async () => {
    const { service } = harness();
    await expect(
      service.fileTarget(session.ref, "/home/me/worktrees/one/plot.png"),
    ).resolves.toMatchObject({
      root: "/home/me/worktrees/one",
      path: "plot.png",
      exact: false,
    });
  });

  it("resolves an exact recorded artifact outside every root", async () => {
    const { service, readFile } = harness();
    await expect(
      service.fileTarget(session.ref, "/tmp/records/proto.png"),
    ).resolves.toMatchObject({
      root: "/tmp/records",
      path: "proto.png",
      exact: true,
    });

    await service.readFile(session.ref, "/tmp/records/proto.png");
    expect(readFile).toHaveBeenCalledWith(
      expect.objectContaining({
        directory: "/tmp/records",
        path: "proto.png",
      }),
      expect.any(AbortSignal),
    );
  });

  it("lists recorded artifacts under an exact preview directory", async () => {
    const { service } = harness();
    const assets = await service.previewArtifacts("test:ses_files", "/tmp/records");
    expect(assets.sort()).toEqual(
      ["assets/app.js", "proto.png", "report.html", "style.css"].sort(),
    );
    await expect(
      service.previewArtifacts("test:ses_files", "/tmp/other"),
    ).resolves.toEqual(["secret.txt"]);
  });

  it("rejects an unrecorded path outside every root", async () => {
    const { service } = harness();
    await expect(
      service.fileTarget(session.ref, "/etc/passwd"),
    ).rejects.toMatchObject({ code: "invalid_request" });
  });

  it("keeps relative paths anchored to the session", async () => {
    const { service } = harness();
    await expect(
      service.fileTarget(session.ref, "notes/plan.md"),
    ).resolves.toMatchObject({
      root: "/home/me/project",
      path: "notes/plan.md",
      exact: false,
    });
  });
});

describe("SessionService.resolveFile", () => {
  const session = makeSession({
    ref: "test:ses_resolve",
    providerID: "test",
    title: "Resolve",
    directory: "/home/me/project",
  });

  function setup(options: {
    messages?: {
      data: Array<{
        id: string;
        sessionRef: string;
        role: "assistant";
        createdAt: number;
        parts: Array<Record<string, unknown>>;
      }>;
      cursor: { next: null; previous: null };
    };
    findFiles?: ReturnType<typeof vi.fn>;
  } = {}) {
    const findFiles =
      options.findFiles ?? vi.fn(async () => [] as string[]);
    const getMessages = vi.fn(
      async () =>
        options.messages ?? {
          data: [],
          cursor: { next: null, previous: null },
        },
    );
    const adapter = {
      id: "test",
      capabilities: { files: true },
      getSession: async () => ({ ...session }),
      getMessages,
      listSessions: async () => ({
        data: [],
        cursor: { next: null, previous: null },
      }),
      fileRoots: async () => ["/home/me/project"],
      findFiles,
    } as unknown as ProviderAdapter;
    const service = new SessionService(makeRegistry([adapter]), logger);
    return { service, findFiles, getMessages };
  }

  function messageWith(
    parts: Array<Record<string, unknown>>,
  ): {
    data: Array<{
      id: string;
      sessionRef: string;
      role: "assistant";
      createdAt: number;
      parts: Array<Record<string, unknown>>;
    }>;
    cursor: { next: null; previous: null };
  } {
    return {
      data: [
        {
          id: "msg_resolve",
          sessionRef: session.ref,
          role: "assistant",
          createdAt: 1,
          parts,
        },
      ],
      cursor: { next: null, previous: null },
    };
  }

  it("resolves a unique provider search match", async () => {
    const findFiles = vi.fn(async () => ["src/unique.ts"]);
    const { service } = setup({ findFiles });

    await expect(service.resolveFile(session.ref, "unique.ts")).resolves.toEqual({
      status: "resolved",
      path: "src/unique.ts",
      source: "search",
    });
    expect(findFiles).toHaveBeenCalledWith(
      expect.objectContaining({
        ref: session.ref,
        directory: "/home/me/project",
        query: "unique.ts",
      }),
      expect.any(AbortSignal),
    );
  });

  it("skips transcript fetching when provider search resolves", async () => {
    const findFiles = vi.fn(async () => ["src/unique.ts"]);
    const { service, getMessages } = setup({ findFiles });

    await expect(
      service.resolveFile(session.ref, "unique.ts"),
    ).resolves.toMatchObject({ status: "resolved", path: "src/unique.ts" });
    expect(getMessages).not.toHaveBeenCalled();
    expect(service.fileResolutionStats()).toMatchObject({
      searches: 1,
      searchFailures: 0,
      artifactFetches: 0,
      resolved: 1,
    });
  });

  it("filters sorted candidates before applying the limit", async () => {
    const findFiles = vi.fn(async () => [
      "a/status.ts",
      "b/status.ts",
      "c/status.ts",
    ]);
    const { service } = setup({ findFiles });

    await expect(
      service.resolveFile(session.ref, "status.ts", {
        limit: 2,
        filter: "c/",
      }),
    ).resolves.toEqual({
      status: "resolved",
      path: "c/status.ts",
      source: "search",
    });
  });

  it("falls back to recorded artifacts when provider search fails", async () => {
    const findFiles = vi.fn(async () => {
      throw new Error("find unavailable");
    });
    const { service } = setup({
      findFiles,
      messages: messageWith([
        {
          type: "tool",
          id: "tool_edit",
          name: "edit",
          status: "completed",
          input: { path: "src/auth.ts" },
          completedAt: 100,
        },
      ]),
    });

    await expect(
      service.resolveFile(session.ref, "auth.ts"),
    ).resolves.toEqual({
      status: "resolved",
      path: "src/auth.ts",
      source: "artifact",
    });
    expect(service.fileResolutionStats()).toMatchObject({
      searches: 1,
      searchFailures: 1,
      artifactFetches: 1,
      resolved: 1,
    });
  });

  it("prefers an exact relative path over other matches", async () => {
    const findFiles = vi.fn(async () => ["auth.ts", "src/auth.ts"]);
    const { service } = setup({ findFiles });

    await expect(service.resolveFile(session.ref, "auth.ts")).resolves.toEqual({
      status: "resolved",
      path: "auth.ts",
      source: "search",
    });
  });

  it("returns sorted ambiguous candidates with artifact metadata", async () => {
    const { service } = setup({
      messages: messageWith([
        {
          type: "tool",
          id: "tool_edit",
          name: "edit",
          status: "completed",
          input: { path: "src/status.ts" },
          completedAt: 200,
        },
      ]),
      findFiles: vi.fn(async () => ["tests/status.ts", "src/status.ts"]),
    });

    await expect(service.resolveFile(session.ref, "status.ts")).resolves.toEqual({
      status: "ambiguous",
      candidates: [
        {
          path: "src/status.ts",
          source: "artifact",
          operation: "edit",
        },
        {
          path: "tests/status.ts",
          source: "search",
        },
      ],
    });
  });

  it("resolves a recorded artifact outside the session directory", async () => {
    const { service } = setup({
      messages: messageWith([
        {
          type: "tool",
          id: "tool_write",
          name: "write",
          status: "completed",
          input: { path: "/tmp/records/proto.png" },
          completedAt: 300,
        },
      ]),
    });

    await expect(service.resolveFile(session.ref, "proto.png")).resolves.toEqual({
      status: "resolved",
      path: "/tmp/records/proto.png",
      source: "artifact",
    });
  });

  it("returns not_found for traversal and absolute mentions", async () => {
    const findFiles = vi.fn(async () => []);
    const { service } = setup({ findFiles });

    await expect(
      service.resolveFile(session.ref, "../etc/passwd"),
    ).resolves.toEqual({ status: "not_found" });
    await expect(
      service.resolveFile(session.ref, "/etc/passwd"),
    ).resolves.toEqual({ status: "not_found" });
    expect(findFiles).not.toHaveBeenCalled();
  });

  it("caps ambiguous candidates and reports truncation", async () => {
    const { service } = setup({
      findFiles: vi.fn(async () => [
        "a/status.ts",
        "b/status.ts",
        "c/status.ts",
      ]),
    });

    await expect(
      service.resolveFile(session.ref, "status.ts", { limit: 2 }),
    ).resolves.toEqual({
      status: "ambiguous",
      candidates: [
        { path: "a/status.ts", source: "search" },
        { path: "b/status.ts", source: "search" },
      ],
      truncated: true,
    });
  });
});

describe("SessionService session cache", () => {
  it("drops a cached session when the provider returns not found", async () => {
    const session = makeSession({
      ref: "test:ses_gone",
      providerID: "test",
      title: "Deleted session",
    });
    let missing = false;
    const adapter = {
      id: "test",
      getSession: async () => {
        if (missing) {
          throw new ProviderError("not_found", "Session not found", {
            status: 404,
          });
        }
        return { ...session };
      },
    } as unknown as ProviderAdapter;
    const transcripts = {
      forget: vi.fn(async () => undefined),
    } as unknown as TranscriptCacheService;
    const sessions = new SessionService(makeRegistry([adapter]), logger, {
      transcripts,
    });

    await expect(sessions.get(session.ref)).resolves.toMatchObject({
      ref: session.ref,
    });
    expect(sessions.cachedSession(session.ref)).toBeDefined();

    missing = true;
    await expect(sessions.get(session.ref)).rejects.toMatchObject({
      code: "not_found",
    });
    expect(sessions.cachedSession(session.ref)).toBeUndefined();
    expect(transcripts.forget).toHaveBeenCalledWith(session.ref);
  });
});

describe("SessionService rename", () => {
  it("updates the session and retitles the cached transcript", async () => {
    const session = makeSession({
      ref: "test:ses_rename",
      providerID: "test",
      title: "Old title",
    });
    const renamed = { ...session, title: "New title", updatedAt: 200 };
    const adapter = {
      id: "test",
      capabilities: { rename: true },
      renameSession: async () => renamed,
    } as unknown as ProviderAdapter;
    const transcripts = {
      retitle: vi.fn(async () => undefined),
    } as unknown as TranscriptCacheService;
    const sessions = new SessionService(makeRegistry([adapter]), logger, {
      transcripts,
    });

    await expect(sessions.rename(session.ref, "New title")).resolves.toMatchObject(
      { title: "New title", updatedAt: 200 },
    );
    expect(sessions.cachedSession(session.ref)?.title).toBe("New title");
    expect(transcripts.retitle).toHaveBeenCalledWith(
      session.ref,
      "New title",
      200,
    );
  });
});

describe("SessionService workspace", () => {
  it("attaches the provider workspace state and caches it", async () => {
    const session = makeSession({
      ref: "test:ses_workspace",
      providerID: "test",
      title: "Missing checkout",
      directory: "/home/me/worktrees/removed",
    });
    const workspaceStatus = vi.fn(async () => ({
      state: "missing" as const,
      directories: ["/home/me/project"],
    }));
    const adapter = {
      id: "test",
      capabilities: { workspace: true },
      getSession: vi.fn(async () => session),
      workspaceStatus,
    } as unknown as ProviderAdapter;
    const sessions = new SessionService(makeRegistry([adapter]), logger);

    const got = await sessions.get(session.ref);

    expect(got.workspace).toEqual({
      state: "missing",
      directories: ["/home/me/project"],
    });
    expect(workspaceStatus).toHaveBeenCalledWith(
      session.ref,
      expect.any(AbortSignal),
    );
    expect(sessions.cachedSession(session.ref)?.workspace?.state).toBe(
      "missing",
    );
  });

  it("omits the workspace when the probe fails", async () => {
    const session = makeSession({
      ref: "test:ses_probe_fail",
      providerID: "test",
      title: "Probe failure",
    });
    const adapter = {
      id: "test",
      capabilities: { workspace: true },
      getSession: vi.fn(async () => session),
      workspaceStatus: vi.fn(async () => {
        throw new ProviderError("internal", "probe failed");
      }),
    } as unknown as ProviderAdapter;
    const sessions = new SessionService(makeRegistry([adapter]), logger);

    const got = await sessions.get(session.ref);

    expect(got.workspace).toBeUndefined();
  });

  it("does not probe when the provider does not advertise workspace", async () => {
    const session = makeSession({
      ref: "test:ses_no_probe",
      providerID: "test",
      title: "No probe",
    });
    const workspaceStatus = vi.fn(async () => ({ state: "attached" as const }));
    const adapter = {
      id: "test",
      capabilities: {},
      getSession: vi.fn(async () => session),
      workspaceStatus,
    } as unknown as ProviderAdapter;
    const sessions = new SessionService(makeRegistry([adapter]), logger);

    await sessions.get(session.ref);

    expect(workspaceStatus).not.toHaveBeenCalled();
  });

  it("keeps the probed workspace across a list refresh", async () => {
    const session = makeSession({
      ref: "test:ses_keep_workspace",
      providerID: "test",
      title: "Missing checkout",
      directory: "/home/me/worktrees/removed",
    });
    const missing = {
      state: "missing" as const,
      directories: ["/home/me/project"],
    };
    const adapter = {
      id: "test",
      capabilities: { workspace: true, rename: true },
      getSession: vi.fn(async () => ({ ...session })),
      listSessions: vi.fn(async () => ({
        data: [{ ...session }],
        cursor: { next: null, previous: null },
      })),
      renameSession: vi.fn(async () => ({ ...session, title: "Renamed" })),
      workspaceStatus: vi.fn(async () => missing),
    } as unknown as ProviderAdapter;
    const sessions = new SessionService(makeRegistry([adapter]), logger);

    await sessions.get(session.ref);
    await sessions.refresh();

    expect(sessions.cachedSession(session.ref)?.workspace).toEqual(missing);

    await expect(sessions.rename(session.ref, "Renamed")).resolves.toMatchObject(
      { title: "Renamed", workspace: missing },
    );
    expect(sessions.cachedSession(session.ref)?.workspace).toEqual(missing);
  });
});

describe("SessionService workspace archive", () => {
  function missingAdapter(overrides: Partial<Session> = {}) {
    const session = makeSession({
      ref: "test:ses_archive",
      providerID: "test",
      title: "Archived checkout",
      directory: "/home/me/worktrees/removed",
      ...overrides,
    });
    return {
      id: "test",
      capabilities: { workspace: true },
      getSession: vi.fn(async () => ({ ...session })),
      workspaceStatus: vi.fn(async () => ({
        state: "missing" as const,
        directories: ["/home/me/project"],
      })),
    } as unknown as ProviderAdapter;
  }

  it("archives a missing session and overlays it in reads and lists", async () => {
    const store = new MemoryStateStore();
    const adapter = missingAdapter();
    const sessions = new SessionService(makeRegistry([adapter]), logger, {
      store,
      now: () => 5_000,
    });

    const archived = await sessions.archive("test:ses_archive");

    expect(archived.workspace).toMatchObject({
      state: "archived",
      archivedAt: 5_000,
      lastDirectory: "/home/me/worktrees/removed",
      directories: ["/home/me/project"],
    });
    expect(
      store.getState().workspaceArchives["test:ses_archive"],
    ).toMatchObject({ state: "archived" });
    await expect(sessions.get("test:ses_archive")).resolves.toMatchObject({
      workspace: { state: "archived" },
      unread: false,
      attention: undefined,
    });
    const page = await sessions.list({});
    expect(
      page.data.find((session) => session.ref === "test:ses_archive")
        ?.workspace?.state,
    ).toBe("archived");
  });

  it("refuses to archive a running or attached session", async () => {
    const store = new MemoryStateStore();
    const running = missingAdapter({ status: "running" });
    const runningSessions = new SessionService(
      makeRegistry([running]),
      logger,
      { store },
    );
    await expect(
      runningSessions.archive("test:ses_archive"),
    ).rejects.toMatchObject({ code: "conflict" });

    const attached = missingAdapter();
    attached.workspaceStatus = vi.fn(async () => ({
      state: "attached" as const,
    }));
    const attachedSessions = new SessionService(
      makeRegistry([attached]),
      logger,
      { store },
    );
    await expect(
      attachedSessions.archive("test:ses_archive"),
    ).rejects.toMatchObject({ code: "conflict" });
  });

  it("unarchives back to the missing state and clears the record", async () => {
    const store = new MemoryStateStore();
    const sessions = new SessionService(
      makeRegistry([missingAdapter()]),
      logger,
      { store },
    );
    await sessions.archive("test:ses_archive");

    const unarchived = await sessions.unarchive("test:ses_archive");

    expect(unarchived.workspace).toMatchObject({
      state: "missing",
      directories: ["/home/me/project"],
    });
    expect(
      store.getState().workspaceArchives["test:ses_archive"],
    ).toBeUndefined();
  });

  it("clears the archive when a session is moved", async () => {
    const store = new MemoryStateStore();
    const adapter = missingAdapter();
    Object.assign(adapter, {
      capabilities: { workspace: true, move: true },
    });
    adapter.moveSession = vi.fn(async () => ({
      ...makeSession({
        ref: "test:ses_archive",
        providerID: "test",
        title: "Archived checkout",
        directory: "/home/me/project",
      }),
    }));
    const sessions = new SessionService(makeRegistry([adapter]), logger, {
      store,
    });
    await sessions.archive("test:ses_archive");

    const moved = await sessions.move("test:ses_archive", {
      directory: "/home/me/project",
    });

    expect(moved.workspace).toEqual({ state: "attached" });
    expect(
      store.getState().workspaceArchives["test:ses_archive"],
    ).toBeUndefined();
  });
});

describe("SessionService move", () => {
  it("updates the cached session directory", async () => {
    const session = makeSession({
      ref: "test:ses_move",
      providerID: "test",
      title: "Move me",
      directory: "/home/me/old",
    });
    const moved = {
      ...session,
      directory: "/home/me/new",
      project: "new",
      updatedAt: 200,
    };
    const moveSession = vi.fn(async () => moved);
    const adapter = {
      id: "test",
      capabilities: { move: true },
      moveSession,
    } as unknown as ProviderAdapter;
    const sessions = new SessionService(makeRegistry([adapter]), logger);

    await expect(
      sessions.move(session.ref, { directory: "/home/me/new" }),
    ).resolves.toMatchObject({ directory: "/home/me/new" });
    expect(moveSession).toHaveBeenCalledWith(
      session.ref,
      { directory: "/home/me/new" },
      expect.any(AbortSignal),
    );
    expect(sessions.cachedSession(session.ref)?.directory).toBe("/home/me/new");
  });

  it("refuses when the provider does not advertise move", async () => {
    const session = makeSession({
      ref: "test:ses_no_move",
      providerID: "test",
      title: "Stay put",
    });
    const adapter = {
      id: "test",
      capabilities: {},
    } as unknown as ProviderAdapter;
    const sessions = new SessionService(makeRegistry([adapter]), logger);

    await expect(
      sessions.move(session.ref, { directory: "/home/me/new" }),
    ).rejects.toMatchObject({ code: "not_implemented" });
  });
});

describe("SessionService editMessage", () => {
  it("calls the provider and invalidates the cached transcript", async () => {
    const editMessage = vi.fn(async () => ({
      accepted: true,
      messageID: "assistant_sibling",
    }));
    const adapter = {
      id: "test",
      capabilities: { branchEdit: true },
      editMessage,
    } as unknown as ProviderAdapter;
    const transcripts = {
      forget: vi.fn(async () => undefined),
    } as unknown as TranscriptCacheService;
    const sessions = new SessionService(makeRegistry([adapter]), logger, {
      transcripts,
    });

    await expect(
      sessions.editMessage("test:ses_edit", {
        messageId: "message_1",
        text: "Edited message",
      }),
    ).resolves.toEqual({ accepted: true, messageID: "assistant_sibling" });
    expect(editMessage).toHaveBeenCalledWith(
      "test:ses_edit",
      { messageId: "message_1", text: "Edited message" },
      expect.any(AbortSignal),
    );
    expect(transcripts.forget).toHaveBeenCalledWith("test:ses_edit");
  });

  it("refuses when the provider does not advertise branch editing", async () => {
    const adapter = {
      id: "test",
      capabilities: {},
    } as unknown as ProviderAdapter;
    const sessions = new SessionService(makeRegistry([adapter]), logger);

    await expect(
      sessions.editMessage("test:ses_edit", {
        messageId: "message_1",
        text: "Edited message",
      }),
    ).rejects.toMatchObject({ code: "not_implemented" });
  });
});

describe("SessionService read markers", () => {  it("keeps a session read across provider refreshes until new activity", async () => {
    const session: Session = {
      ref: "test:ses_1",
      providerID: "test",
      nativeID: "ses_1",
      title: "Read marker test",
      status: "idle",
      unread: true,
      updatedAt: 100,
      createdAt: 50,
    };
    const adapter = {
      id: "test",
      listSessions: async () => ({
        data: [{ ...session }],
        cursor: { next: null, previous: null },
      }),
      getSession: async () => ({ ...session }),
      markRead: async () => undefined,
    } as unknown as ProviderAdapter;
    const registry = {
      adapters: () => [adapter],
      adapter: (id: string) => (id === "test" ? adapter : undefined),
      timeoutMs: () => 15_000,
    } as unknown as ProviderRegistry;
    const store = new MemoryStateStore();
    const sessions = new SessionService(registry, logger, {
      store,
      ttlMs: 60_000,
    });

    await sessions.refresh();
    expect((await sessions.list({})).data[0]?.unread).toBe(true);

    await sessions.markRead(session.ref);
    expect(store.getState().readMarkers[session.ref]).toMatchObject({
      updatedAt: 100,
    });

    sessions.invalidate();
    await sessions.refresh();
    expect((await sessions.list({})).data[0]?.unread).toBe(false);

    session.updatedAt = 200;
    sessions.invalidate();
    await sessions.refresh();
    expect((await sessions.list({})).data[0]?.unread).toBe(true);
  });

  it("skips a full state write when the read marker already covers the revision", async () => {
    const session: Session = {
      ref: "test:ses_repeat_read",
      providerID: "test",
      nativeID: "ses_repeat_read",
      title: "Repeat read",
      status: "idle",
      unread: true,
      updatedAt: 100,
      createdAt: 50,
    };
    const adapter = {
      id: "test",
      listSessions: async () => ({
        data: [{ ...session }],
        cursor: { next: null, previous: null },
      }),
      getSession: async () => ({ ...session }),
      markRead: async () => undefined,
    } as unknown as ProviderAdapter;
    const store = new MemoryStateStore();
    const sessions = new SessionService(makeRegistry([adapter]), logger, {
      store,
      ttlMs: 60_000,
    });

    await sessions.refresh();
    await sessions.markRead(session.ref);
    const updates = vi.spyOn(store, "update");
    await sessions.markRead(session.ref);
    expect(updates).not.toHaveBeenCalled();
  });

  it("does not lower a read marker when an older snapshot finishes later", async () => {
    const session: Session = {
      ref: "test:ses_slow_read",
      providerID: "test",
      nativeID: "ses_slow_read",
      title: "Slow read marker",
      status: "idle",
      unread: true,
      updatedAt: 100,
      createdAt: 50,
    };
    const adapter = {
      id: "test",
      listSessions: async () => ({
        data: [{ ...session }],
        cursor: { next: null, previous: null },
      }),
      getSession: async () => ({ ...session }),
      markRead: async () => undefined,
    } as unknown as ProviderAdapter;
    const registry = {
      adapters: () => [adapter],
      adapter: (id: string) => (id === "test" ? adapter : undefined),
      timeoutMs: () => 15_000,
    } as unknown as ProviderRegistry;
    const store = new MemoryStateStore();
    const sessions = new SessionService(registry, logger, {
      store,
      ttlMs: 60_000,
    });

    await sessions.refresh();
    await sessions.markRead(session.ref);
    expect(store.getState().readMarkers[session.ref]).toMatchObject({
      updatedAt: 100,
    });

    await store.update((state) => {
      state.readMarkers[session.ref] = { readAt: 1_000, updatedAt: 200 };
    });
    await sessions.markRead(session.ref);
    expect(store.getState().readMarkers[session.ref]).toMatchObject({
      updatedAt: 200,
    });
  });
  it("can exclude child sessions from the session list", async () => {
    const root: Session = {
      ref: "test:ses_root",
      providerID: "test",
      nativeID: "ses_root",
      title: "Root session",
      status: "idle",
      unread: false,
      updatedAt: 200,
      createdAt: 100,
    };
    const child: Session = {
      ...root,
      ref: "test:ses_child",
      nativeID: "ses_child",
      title: "Child session",
      parentRef: root.ref,
      unread: true,
      updatedAt: 300,
    };
    const adapter = {
      id: "test",
      listSessions: async () => ({
        data: [root, child],
        cursor: { next: null, previous: null },
      }),
    } as unknown as ProviderAdapter;
    const registry = {
      adapters: () => [adapter],
      adapter: (id: string) => (id === "test" ? adapter : undefined),
      timeoutMs: () => 15_000,
    } as unknown as ProviderRegistry;
    const sessions = new SessionService(registry, logger);

    const all = (await sessions.list({})).data;
    expect(all).toHaveLength(2);
    expect(all.find((session) => session.ref === child.ref)?.unread).toBe(
      false,
    );
    expect((await sessions.list({ scope: "root" })).data).toEqual([
      expect.objectContaining({ ref: root.ref }),
    ]);
  });
});

describe("SessionService create", () => {
  function createAdapter(overrides: Record<string, unknown> = {}) {
    const calls: string[] = [];
    const adapter = {
      id: "test",
      capabilities: { create: true, send: true, attach: false },
      async createSession(input: { title: string }) {
        calls.push(`create:${input.title}`);
        return makeSession({ ref: "test:ses_created", title: input.title });
      },
      async sendMessage(ref: string, input: { text: string }) {
        calls.push(`send:${ref}:${input.text}`);
        return { accepted: true, messageID: "msg_1" };
      },
      ...overrides,
    } as unknown as ProviderAdapter;
    return { adapter, calls };
  }

  it("creates a session without sending when there is no text", async () => {
    const { adapter, calls } = createAdapter();
    const sessions = new SessionService(makeRegistry([adapter]), logger);

    const created = await sessions.create({
      providerID: "test",
      title: "Empty session",
    });

    expect(created.ref).toBe("test:ses_created");
    expect(calls).toEqual(["create:Empty session"]);
  });

  it("sends the first prompt after creating the session", async () => {
    const { adapter, calls } = createAdapter();
    const sessions = new SessionService(makeRegistry([adapter]), logger);

    const created = await sessions.create({
      providerID: "test",
      title: "Nightly review",
      text: "  Review the repository.  ",
    });

    expect(created.ref).toBe("test:ses_created");
    expect(calls).toEqual([
      "create:Nightly review",
      "send:test:ses_created:Review the repository.",
    ]);
    expect((await sessions.list({})).data).toHaveLength(1);
  });

  it("passes the created session's model with the first prompt", async () => {
    const sent: Array<string | undefined> = [];
    const adapter = {
      id: "test",
      capabilities: { create: true, send: true, attach: false },
      async createSession(input: { title: string }) {
        return makeSession({
          ref: "test:ses_created",
          title: input.title,
          model: "commandcode/deepseek/deepseek-v4.1-flash",
        });
      },
      async sendMessage(
        _ref: string,
        input: { text: string; model?: string },
      ) {
        sent.push(input.model);
        return { accepted: true, messageID: "msg_1" };
      },
    } as unknown as ProviderAdapter;
    const sessions = new SessionService(makeRegistry([adapter]), logger);

    await sessions.create({
      providerID: "test",
      title: "Modeled session",
      text: "Hello",
    });

    expect(sent).toEqual(["commandcode/deepseek/deepseek-v4.1-flash"]);
  });

  it("keeps the provider error code when the first prompt fails", async () => {
    const { adapter } = createAdapter({
      async sendMessage() {
        throw new ProviderError("rate_limited", "provider said no", {
          status: 429,
        });
      },
    });
    const sessions = new SessionService(makeRegistry([adapter]), logger);

    const failure = await sessions
      .create({
        providerID: "test",
        title: "First prompt fails",
        text: "Hello",
      })
      .catch((error: unknown) => error);

    expect(failure).toBeInstanceOf(ProviderError);
    expect(failure).toMatchObject({
      code: "rate_limited",
      status: 429,
      retryable: false,
      details: { ref: "test:ses_created" },
      message: expect.stringContaining("test:ses_created"),
    });
  });

  it("marks a created session's prompt failure as not retryable", async () => {
    const { adapter } = createAdapter({
      async sendMessage() {
        throw notImplemented("This provider stopped mid-send");
      },
    });
    const sessions = new SessionService(makeRegistry([adapter]), logger);

    const failure = await sessions
      .create({
        providerID: "test",
        title: "Partial failure",
        text: "Hello",
      })
      .catch((error: unknown) => error);

    expect(failure).toMatchObject({
      code: "not_implemented",
      status: 501,
      retryable: false,
      details: { ref: "test:ses_created" },
    });
    expect((await sessions.list({})).data).toHaveLength(1);
  });

  it("names an unknown provider instead of blaming its capabilities", async () => {
    const { adapter } = createAdapter();
    const sessions = new SessionService(makeRegistry([adapter]), logger);

    await expect(
      sessions.create({ providerID: "ghost", title: "Unknown provider" }),
    ).rejects.toMatchObject({
      code: "not_found",
      status: 404,
      message: "Provider not found: ghost",
    });
  });

  it("refuses a first prompt when the provider cannot send", async () => {
    const { adapter, calls } = createAdapter({
      capabilities: { create: true, send: false, attach: false },
    });
    const sessions = new SessionService(makeRegistry([adapter]), logger);

    await expect(
      sessions.create({
        providerID: "test",
        title: "Cannot send",
        text: "Hello",
      }),
    ).rejects.toThrow(/cannot send messages/);
    expect(calls).toEqual([]);
  });

  it("returns the running session after the first prompt", async () => {
    const { adapter } = createAdapter();
    const sessions = new SessionService(makeRegistry([adapter]), logger);

    const created = await sessions.create({
      providerID: "test",
      title: "Running",
      text: "Hello",
    });

    expect(created.status).toBe("running");
  });
});

describe("SessionService resilience", () => {
  it("pages through every provider list page instead of truncating at one page", async () => {
    const first = makeSession({
      ref: "test:ses_page_1",
      title: "First page",
      updatedAt: 300,
    });
    const second = makeSession({
      ref: "test:ses_page_2",
      title: "Second page",
      updatedAt: 200,
    });
    const calls: Array<string | undefined> = [];
    const adapter = {
      id: "test",
      listSessions: async (query: { cursor?: string }) => {
        calls.push(query.cursor);
        return query.cursor === "page-2"
          ? {
              data: [second],
              cursor: { next: null, previous: "page-1" },
            }
          : {
              data: [first],
              cursor: { next: "page-2", previous: null },
            };
      },
    } as unknown as ProviderAdapter;
    const sessions = new SessionService(makeRegistry([adapter]), logger);

    await sessions.refresh();
    const page = await sessions.list({});

    expect(calls).toEqual([undefined, "page-2"]);
    expect(page.data.map((session) => session.ref)).toEqual([
      first.ref,
      second.ref,
    ]);
  });

  it("returns cached sessions immediately while a stale refresh is slow", async () => {
    const cached = makeSession({
      ref: "test:cached",
      title: "Cached session",
    });
    let slow = false;
    let release: (() => void) | undefined;
    let markStarted: (() => void) | undefined;
    const started = new Promise<void>((resolve) => {
      markStarted = resolve;
    });
    const adapter = {
      id: "test",
      listSessions: async () => {
        if (slow) {
          markStarted?.();
          await new Promise<void>((resolve) => {
            release = resolve;
          });
        }
        return {
          data: [cached],
          cursor: { next: null, previous: null },
        };
      },
    } as unknown as ProviderAdapter;
    const sessions = new SessionService(makeRegistry([adapter]), logger, {
      ttlMs: 60_000,
      coldStartWaitMs: 50,
    });

    await sessions.refresh();
    slow = true;
    sessions.invalidate();

    const before = Date.now();
    const page = await sessions.list({});
    const elapsed = Date.now() - before;

    expect(page.data).toEqual([expect.objectContaining({ ref: cached.ref })]);
    expect(elapsed).toBeLessThan(200);

    await started;
    release?.();
    await new Promise((resolve) => setTimeout(resolve, 20));
  });

  it("skips an offline provider and keeps its cached sessions", async () => {
    let badStatus: "online" | "offline" = "online";
    let badCalls = 0;
    const goodSession = makeSession({
      ref: "good:ses_good",
      providerID: "good",
      title: "Good session",
    });
    const badSession = makeSession({
      ref: "bad:ses_bad",
      providerID: "bad",
      title: "Cached bad session",
    });
    const adapters = [
      {
        id: "bad",
        listSessions: async () => {
          badCalls += 1;
          return {
            data: [badSession],
            cursor: { next: null, previous: null },
          };
        },
      },
      {
        id: "good",
        listSessions: async () => ({
          data: [goodSession],
          cursor: { next: null, previous: null },
        }),
      },
    ] as unknown as ProviderAdapter[];
    const registry = {
      adapters: () => adapters,
      adapter: (id: string) => adapters.find((adapter) => adapter.id === id),
      get: (id: string) => ({
        id,
        enabled: true,
        status: id === "bad" ? badStatus : "online",
      }),
      timeoutMs: () => 1_000,
    } as unknown as ProviderRegistry;
    const sessions = new SessionService(registry, logger, { ttlMs: 60_000 });

    await sessions.refresh();
    expect(badCalls).toBe(1);

    badStatus = "offline";
    sessions.invalidate();
    await sessions.refresh();

    expect(badCalls).toBe(1);
    const page = await sessions.list({});
    expect(page.data.map((session) => session.ref)).toEqual(
      expect.arrayContaining([goodSession.ref, badSession.ref]),
    );
  });

  it("returns a partial page when a cold-start provider is slow", async () => {
    const goodSession = makeSession({
      ref: "good:ses_good",
      providerID: "good",
      title: "Good session",
    });
    const adapters = [
      {
        id: "good",
        listSessions: async () => ({
          data: [goodSession],
          cursor: { next: null, previous: null },
        }),
      },
      {
        id: "slow",
        listSessions: async (
          _query: SessionListQuery,
          signal: AbortSignal,
        ) =>
          new Promise((_resolve, reject) => {
            signal.addEventListener(
              "abort",
              () => reject(new Error("sync deadline")),
              { once: true },
            );
          }),
      },
    ] as unknown as ProviderAdapter[];
    const sessions = new SessionService(makeRegistry(adapters), logger, {
      coldStartWaitMs: 40,
      syncTimeoutMs: 120,
      ttlMs: 60_000,
    });

    const before = Date.now();
    const page = await sessions.list({});
    const elapsed = Date.now() - before;

    expect(page.data.map((session) => session.ref)).toEqual([goodSession.ref]);
    expect(elapsed).toBeGreaterThanOrEqual(30);
    expect(elapsed).toBeLessThan(500);

    await new Promise((resolve) => setTimeout(resolve, 150));
    expect((await sessions.list({})).data.map((session) => session.ref)).toEqual([
      goodSession.ref,
    ]);
  });
});

describe("SessionService search", () => {
  it("queries providers for sessions outside the recent cache", async () => {
    const recent = makeSession({
      ref: "test:recent",
      title: "Recent sync",
      updatedAt: 200,
    });
    const archived = makeSession({
      ref: "test:archived",
      title: "Archived folder chat",
      updatedAt: 100,
    });
    const calls: SessionListQuery[] = [];
    const adapter = {
      id: "test",
      listSessions: async (query: SessionListQuery) => {
        calls.push(query);
        return {
          data: query.q ? [archived] : [recent],
          cursor: { next: null, previous: null },
        };
      },
    } as unknown as ProviderAdapter;
    const sessions = new SessionService(
      makeRegistry([adapter]),
      logger,
      { ttlMs: 60_000 },
    );

    await sessions.refresh();
    const page = await sessions.list({ q: "archived" });

    expect(page.data).toEqual([
      expect.objectContaining({ ref: archived.ref }),
    ]);
    expect(calls.some((call) => call.q === "archived")).toBe(true);
  });

  it("merges cached matches with provider results and deduplicates", async () => {
    const cached = makeSession({
      ref: "test:cached",
      title: "Archived cache hit",
      updatedAt: 100,
    });
    const providerOnly = makeSession({
      ref: "test:older",
      title: "Archived provider hit",
      updatedAt: 300,
    });
    const adapter = {
      id: "test",
      listSessions: async (query: SessionListQuery) => ({
        data: query.q ? [cached, providerOnly] : [cached],
        cursor: { next: null, previous: null },
      }),
    } as unknown as ProviderAdapter;
    const sessions = new SessionService(makeRegistry([adapter]), logger, {
      ttlMs: 60_000,
    });

    await sessions.refresh();
    const page = await sessions.list({ q: "archived" });

    expect(page.data.map((session) => session.ref)).toEqual([
      providerOnly.ref,
      cached.ref,
    ]);
  });

  it("applies provider, status, and root filters after provider search", async () => {
    const root = makeSession({
      ref: "a:root",
      providerID: "a",
      title: "Match root",
      status: "idle",
      updatedAt: 300,
    });
    const child = makeSession({
      ref: "a:child",
      providerID: "a",
      title: "Match child",
      status: "running",
      parentRef: root.ref,
      updatedAt: 200,
    });
    const other = makeSession({
      ref: "b:other",
      providerID: "b",
      title: "Match other",
      updatedAt: 400,
    });
    const calls: string[] = [];
    const adapterA = {
      id: "a",
      listSessions: async (query: SessionListQuery) => {
        if (query.q) calls.push("a");
        return {
          data: [root, child],
          cursor: { next: null, previous: null },
        };
      },
    } as unknown as ProviderAdapter;
    const adapterB = {
      id: "b",
      listSessions: async (query: SessionListQuery) => {
        if (query.q) calls.push("b");
        return {
          data: [other],
          cursor: { next: null, previous: null },
        };
      },
    } as unknown as ProviderAdapter;
    const sessions = new SessionService(
      makeRegistry([adapterA, adapterB]),
      logger,
    );

    // The running child upgrades the root, so both status and root filters
    // run against the family status rather than the provider's own row.
    const page = await sessions.list({
      q: "match",
      provider: "a",
      status: "running",
      scope: "root",
    });

    expect(page.data.map((session) => session.ref)).toEqual([root.ref]);
    expect(calls).toEqual(["a"]);
  });

  it("keeps results from healthy providers when one search fails", async () => {
    const healthy = makeSession({
      ref: "b:match",
      providerID: "b",
      title: "Match from b",
    });
    const failing = {
      id: "a",
      listSessions: async () => {
        throw new Error("offline");
      },
    } as unknown as ProviderAdapter;
    const adapterB = {
      id: "b",
      listSessions: async () => ({
        data: [healthy],
        cursor: { next: null, previous: null },
      }),
    } as unknown as ProviderAdapter;
    const sessions = new SessionService(
      makeRegistry([failing, adapterB]),
      logger,
    );

    const page = await sessions.list({ q: "match" });

    expect(page.data).toEqual([
      expect.objectContaining({ ref: healthy.ref }),
    ]);
    expect(page.warnings).toEqual([
      { providerID: "a", message: "offline" },
    ]);
  });
});
;

describe("SessionService lineage", () => {
  function lineageAdapter(sessions: Session[]) {
    const byRef = new Map(sessions.map((entry) => [entry.ref, entry]));
    return {
      id: "test",
      capabilities: { create: false, send: false, attach: false },
      async listSessions() {
        return {
          data: [...sessions],
          cursor: { next: null, previous: null },
        };
      },
      async getSession(ref: string) {
        const found = byRef.get(ref);
        if (!found) throw new Error("not found");
        return found;
      },
    } as unknown as ProviderAdapter;
  }

  function pagedLineageAdapter(pages: Session[][]) {
    const byRef = new Map(pages.flat().map((entry) => [entry.ref, entry]));
    return {
      id: "test",
      capabilities: { list: true, create: false, send: false, attach: false },
      async listSessions(query: SessionListQuery) {
        const index = query.cursor ? Number(query.cursor) : 0;
        return {
          data: [...(pages[index] ?? [])],
          cursor: {
            next: index + 1 < pages.length ? String(index + 1) : null,
            previous: null,
          },
        };
      },
      async getSession(ref: string) {
        const found = byRef.get(ref);
        if (!found) throw new Error("not found");
        return found;
      },
    } as unknown as ProviderAdapter;
  }

  const base = (ref: string, overrides: Partial<Session> = {}): Session =>
    makeSession({
      ref,
      title: ref,
      ...overrides,
    });

  it("resolves ancestors and descendants around the current session", async () => {
    const root = base("test:a", { createdAt: 1, updatedAt: 1 });
    const branch = base("test:b", { parentRef: root.ref, createdAt: 2, updatedAt: 2 });
    const current = base("test:c", { parentRef: branch.ref, createdAt: 3, updatedAt: 3 });
    const child = base("test:d", { parentRef: current.ref, createdAt: 4, updatedAt: 4 });
    const sibling = base("test:e", { parentRef: root.ref, createdAt: 5, updatedAt: 5 });
    const sessions = new SessionService(
      makeRegistry([lineageAdapter([root, branch, current, child, sibling])]),
      logger,
    );

    const lineage = await sessions.lineage(current.ref);

    expect(lineage.root).toBe(root.ref);
    expect(lineage.current).toBe(current.ref);
    expect(lineage.truncated).toBe(false);
    expect(lineage.nodes.map((node) => [node.ref, node.depth, node.current])).toEqual([
      [root.ref, 0, false],
      [branch.ref, 1, false],
      [sibling.ref, 1, false],
      [current.ref, 2, true],
      [child.ref, 3, false],
    ]);
  });

  it("tracks forks and nested forks as lineage children", async () => {
    const root = base("test:a", { createdAt: 1, updatedAt: 1 });
    const fork = base("test:f1", {
      forkRef: root.ref,
      createdAt: 2,
      updatedAt: 2,
    });
    const nested = base("test:f2", {
      forkRef: fork.ref,
      createdAt: 3,
      updatedAt: 3,
    });
    const subagent = base("test:s", {
      parentRef: root.ref,
      createdAt: 4,
      updatedAt: 4,
    });
    const sessions = new SessionService(
      makeRegistry([lineageAdapter([root, fork, nested, subagent])]),
      logger,
    );

    const lineage = await sessions.lineage(fork.ref);

    expect(lineage.root).toBe(root.ref);
    expect(lineage.current).toBe(fork.ref);
    expect(
      lineage.nodes.map((node) => [
        node.ref,
        node.depth,
        node.current,
        node.forkRef,
      ]),
    ).toEqual([
      [root.ref, 0, false, undefined],
      [fork.ref, 1, true, root.ref],
      [subagent.ref, 1, false, undefined],
      [nested.ref, 2, false, fork.ref],
    ]);
  });

  it("keeps sibling forks under the same source", async () => {
    const root = base("test:a", { createdAt: 1, updatedAt: 1 });
    const current = base("test:f1", {
      forkRef: root.ref,
      createdAt: 2,
      updatedAt: 2,
    });
    const sibling = base("test:f2", {
      forkRef: root.ref,
      createdAt: 3,
      updatedAt: 3,
    });
    const sessions = new SessionService(
      makeRegistry([lineageAdapter([root, current, sibling])]),
      logger,
    );

    const lineage = await sessions.lineage(current.ref);

    expect(
      lineage.nodes.map((node) => [node.ref, node.depth, node.current]),
    ).toEqual([
      [root.ref, 0, false],
      [current.ref, 1, true],
      [sibling.ref, 1, false],
    ]);
  });

  it("pages the provider for forks outside the recent-session cache", async () => {
    const fillers = Array.from({ length: 200 }, (_, index) =>
      base(`test:fill-${index}`, {
        createdAt: 100 + index,
        updatedAt: 100 + index,
      }),
    );
    const root = base("test:a", { createdAt: 1, updatedAt: 1 });
    const current = base("test:f1", {
      forkRef: root.ref,
      createdAt: 2,
      updatedAt: 2,
    });
    const sibling = base("test:f2", {
      forkRef: root.ref,
      createdAt: 3,
      updatedAt: 3,
    });
    const sessions = new SessionService(
      makeRegistry([
        pagedLineageAdapter([fillers, [root, current, sibling]]),
      ]),
      logger,
    );

    const lineage = await sessions.lineage(current.ref);

    expect(lineage.truncated).toBe(false);
    expect(
      lineage.nodes.map((node) => [node.ref, node.depth, node.current]),
    ).toEqual([
      [root.ref, 0, false],
      [current.ref, 1, true],
      [sibling.ref, 1, false],
    ]);
  });

  it("walks a fork of a subagent back to the family root", async () => {
    const root = base("test:a", { createdAt: 1, updatedAt: 1 });
    const subagent = base("test:s", {
      parentRef: root.ref,
      createdAt: 2,
      updatedAt: 2,
    });
    const fork = base("test:f", {
      forkRef: subagent.ref,
      createdAt: 3,
      updatedAt: 3,
    });
    const sessions = new SessionService(
      makeRegistry([lineageAdapter([root, subagent, fork])]),
      logger,
    );

    const lineage = await sessions.lineage(fork.ref);

    expect(lineage.root).toBe(root.ref);
    expect(
      lineage.nodes.map((node) => [node.ref, node.depth, node.current]),
    ).toEqual([
      [root.ref, 0, false],
      [subagent.ref, 1, false],
      [fork.ref, 2, true],
    ]);
  });

  it("stops at a cycle that crosses fork and parent edges", async () => {
    const a = base("test:a", { forkRef: "test:b", createdAt: 1 });
    const b = base("test:b", { parentRef: a.ref, createdAt: 2 });
    const sessions = new SessionService(
      makeRegistry([lineageAdapter([a, b])]),
      logger,
    );

    const lineage = await sessions.lineage(a.ref);

    expect(lineage.nodes.map((node) => node.ref).sort()).toEqual([
      "test:a",
      "test:b",
    ]);
  });

  it("stops at a cycle instead of looping", async () => {
    const a = base("test:a", { parentRef: "test:c", createdAt: 1 });
    const b = base("test:b", { parentRef: a.ref, createdAt: 2 });
    const c = base("test:c", { parentRef: b.ref, createdAt: 3 });
    const sessions = new SessionService(
      makeRegistry([lineageAdapter([a, b, c])]),
      logger,
    );

    const lineage = await sessions.lineage(b.ref);

    expect(lineage.nodes.map((node) => node.ref).sort()).toEqual([
      "test:a",
      "test:b",
      "test:c",
    ]);
  });

  it("treats a missing ancestor as the root", async () => {
    const current = base("test:orphan", { parentRef: "test:gone", createdAt: 1 });
    const sessions = new SessionService(
      makeRegistry([lineageAdapter([current])]),
      logger,
    );

    const lineage = await sessions.lineage(current.ref);

    expect(lineage.root).toBe(current.ref);
    expect(lineage.nodes).toHaveLength(1);
  });

  it("caps a huge family and says it is partial", async () => {
    const root = base("test:root", { createdAt: 0 });
    const children = Array.from({ length: 120 }, (_, index) =>
      base(`test:child-${index}`, {
        parentRef: root.ref,
        createdAt: index + 1,
      }),
    );
    const sessions = new SessionService(
      makeRegistry([lineageAdapter([root, ...children])]),
      logger,
    );

    const lineage = await sessions.lineage(root.ref);

    expect(lineage.truncated).toBe(true);
    expect(lineage.nodes).toHaveLength(100);
  });
});

describe("SessionService pagination", () => {
  function setup(sessions: Session[]) {
    const adapter = {
      id: "test",
      capabilities: {},
      listSessions: async () => ({
        data: sessions.map((session) => ({ ...session })),
        cursor: { next: null, previous: null },
      }),
    } as unknown as ProviderAdapter;
    const service = new SessionService(makeRegistry([adapter]), logger, {
      ttlMs: 60 * 60 * 1_000,
    });
    return { service, sessions };
  }

  function page(refs: string[], updatedAt: number) {
    return refs.map((ref) =>
      makeSession({
        ref,
        title: ref,
        updatedAt,
        createdAt: updatedAt - 10,
      }),
    );
  }

  it("does not repeat or skip after a row below the anchor moves up", async () => {
    const { service } = setup([
      ...page(["test:ses_a"], 500),
      ...page(["test:ses_b"], 400),
      ...page(["test:ses_c"], 300),
      ...page(["test:ses_d"], 200),
      ...page(["test:ses_e"], 100),
    ]);
    await service.refresh();

    const first = await service.list({ limit: 2 });
    expect(first.data.map((session) => session.ref)).toEqual([
      "test:ses_a",
      "test:ses_b",
    ]);
    expect(first.cursor.next).not.toBeNull();

    // A row below the anchor becomes the newest. An offset cursor would now
    // return ses_b again and drop a row.
    service.cachedSession("test:ses_c")!.updatedAt = 600;

    const second = await service.list({
      limit: 2,
      cursor: first.cursor.next ?? undefined,
    });
    expect(second.data.map((session) => session.ref)).toEqual([
      "test:ses_d",
      "test:ses_e",
    ]);
  });

  it("orders ties by ref and keeps them across the page boundary", async () => {
    const { service } = setup([
      ...page(["test:ses_tie_b"], 300),
      ...page(["test:ses_tie_a"], 300),
      ...page(["test:ses_low"], 200),
    ]);
    await service.refresh();

    const first = await service.list({ limit: 2 });
    expect(first.data.map((session) => session.ref)).toEqual([
      "test:ses_tie_a",
      "test:ses_tie_b",
    ]);
    const second = await service.list({
      limit: 2,
      cursor: first.cursor.next ?? undefined,
    });
    expect(second.data.map((session) => session.ref)).toEqual([
      "test:ses_low",
    ]);
  });

  it("still accepts a legacy offset cursor", async () => {
    const { service } = setup([
      ...page(["test:ses_a"], 500),
      ...page(["test:ses_b"], 400),
      ...page(["test:ses_c"], 300),
    ]);
    await service.refresh();

    const cursor = Buffer.from(
      JSON.stringify({ v: 1, offset: 1 }),
      "utf8",
    ).toString("base64url");
    const legacy = await service.list({ limit: 2, cursor });
    expect(legacy.data.map((session) => session.ref)).toEqual([
      "test:ses_b",
      "test:ses_c",
    ]);
  });

  it("rejects a corrupt cursor", async () => {
    const { service } = setup(page(["test:ses_a"], 500));
    await service.refresh();
    await expect(
      service.list({ limit: 2, cursor: "not-a-cursor" }),
    ).rejects.toMatchObject({ code: "invalid_request" });
  });
});

describe("SessionService provider rename", () => {
  it("reindexes a title change seen on refresh", async () => {
    let title = "Old title";
    const session = makeSession({
      ref: "test:ses_provider_rename",
      providerID: "test",
      title,
      updatedAt: 100,
    });
    const adapter = {
      id: "test",
      capabilities: {},
      listSessions: async () => ({
        data: [{ ...session, title }],
        cursor: { next: null, previous: null },
      }),
    } as unknown as ProviderAdapter;
    const transcripts = {
      retitle: vi.fn(async () => undefined),
    } as unknown as TranscriptCacheService;
    const sessions = new SessionService(makeRegistry([adapter]), logger, {
      transcripts,
      ttlMs: 60 * 60 * 1_000,
    });

    await sessions.refresh();
    expect(transcripts.retitle).not.toHaveBeenCalled();

    title = "New title";
    await sessions.refresh();

    expect(transcripts.retitle).toHaveBeenCalledWith(
      "test:ses_provider_rename",
      "New title",
      100,
    );
    expect(sessions.cachedSession("test:ses_provider_rename")?.title).toBe(
      "New title",
    );
  });
});

describe("SessionService delete", () => {
  it("removes the session, its children, and hub-owned state", async () => {
    const parent = makeSession({
      ref: "test:ses_parent",
      title: "Parent",
    });
    const child = makeSession({
      ref: "test:ses_child",
      title: "Child",
      parentRef: parent.ref,
    });
    const deleteSession = vi.fn(async () => undefined);
    const adapter = {
      id: "test",
      capabilities: { delete: true },
      listSessions: async () => ({
        data: [parent, child],
        cursor: { next: null, previous: null },
      }),
      deleteSession,
    } as unknown as ProviderAdapter;
    const transcripts = {
      forget: vi.fn(async () => undefined),
    } as unknown as TranscriptCacheService;
    const store = new MemoryStateStore();
    await store.update((state) => {
      state.readMarkers[parent.ref] = { readAt: 1, updatedAt: 1 };
      state.drafts[parent.ref] = { text: "draft", updatedAt: 1 };
      state.workspaceArchives[parent.ref] = {
        state: "archived",
        archivedAt: 1,
      };
      state.sessionArchives[parent.ref] = { archivedAt: 1 };
      state.attention["test:unread:ses_parent"] = {
        acknowledgedAt: 1,
        sessionRef: parent.ref,
      };
    });
    const publish = vi.fn(async () => ({}));
    const sessions = new SessionService(makeRegistry([adapter]), logger, {
      transcripts,
      store,
      ttlMs: 60 * 60 * 1_000,
      events: { publish } as unknown as SessionServiceOptions["events"],
    });
    await sessions.refresh();

    await sessions.delete(parent.ref);

    expect(deleteSession).toHaveBeenCalledWith(
      parent.ref,
      expect.any(AbortSignal),
    );
    expect(sessions.cachedSession(parent.ref)).toBeUndefined();
    expect(sessions.cachedSession(child.ref)).toBeUndefined();
    expect(transcripts.forget).toHaveBeenCalledWith(parent.ref);
    expect(store.getState().drafts[parent.ref]).toBeUndefined();
    expect(store.getState().readMarkers[parent.ref]).toBeUndefined();
    expect(store.getState().workspaceArchives[parent.ref]).toBeUndefined();
    expect(store.getState().sessionArchives[parent.ref]).toBeUndefined();
    expect(store.getState().attention["test:unread:ses_parent"]).toBeUndefined();
    expect(publish).toHaveBeenCalledWith(
      "session.deleted",
      expect.objectContaining({ eventType: "session.deleted" }),
      { sessionRef: parent.ref },
    );
  });

  it("refuses a provider without delete", async () => {
    const session = makeSession({ ref: "test:ses_no_delete", title: "No delete" });
    const adapter = {
      id: "test",
      capabilities: {},
      listSessions: async () => ({
        data: [session],
        cursor: { next: null, previous: null },
      }),
    } as unknown as ProviderAdapter;
    const sessions = new SessionService(makeRegistry([adapter]), logger, {
      ttlMs: 60 * 60 * 1_000,
    });
    await sessions.refresh();

    await expect(sessions.delete(session.ref)).rejects.toMatchObject({
      message: "This provider does not support deleting sessions",
    });
  });
});

describe("SessionService session archive", () => {
  it("hides the session from lists but keeps it addressable", async () => {
    const session = makeSession({
      ref: "test:ses_hidden",
      title: "Hidden session",
      unread: true,
      status: "error",
    });
    const adapter = {
      id: "test",
      capabilities: {},
      listSessions: async () => ({
        data: [{ ...session }],
        cursor: { next: null, previous: null },
      }),
      getSession: async () => ({ ...session }),
    } as unknown as ProviderAdapter;
    const store = new MemoryStateStore();
    const publish = vi.fn(async () => ({}));
    const sessions = new SessionService(makeRegistry([adapter]), logger, {
      store,
      ttlMs: 60 * 60 * 1_000,
      events: { publish } as unknown as SessionServiceOptions["events"],
    });
    await sessions.refresh();

    const archived = await sessions.setArchived(session.ref, true);

    expect(archived).toMatchObject({ archived: true, unread: false });
    expect((await sessions.list({})).data).toEqual([]);
    expect(sessions.cached()).toEqual([]);
    const included = await sessions.list({ includeArchived: true });
    expect(included.data.map((row) => row.ref)).toEqual([session.ref]);
    expect((await sessions.get(session.ref)).archived).toBe(true);
    expect(store.getState().sessionArchives[session.ref]?.archivedAt).toBeTypeOf(
      "number",
    );

    await sessions.setArchived(session.ref, false);

    expect((await sessions.list({})).data.map((row) => row.ref)).toEqual([
      session.ref,
    ]);
    expect((await sessions.get(session.ref)).archived).toBeUndefined();
    expect(store.getState().sessionArchives[session.ref]).toBeUndefined();
    expect(publish).toHaveBeenCalledWith(
      "session.updated",
      expect.objectContaining({ eventType: "session.updated" }),
      { sessionRef: session.ref },
    );
  });

  it("drops a hub archive when the provider no longer reports the session", async () => {
    const session = makeSession({
      ref: "test:ses_gone",
      title: "Gone session",
    });
    let rows = [{ ...session }];
    const adapter = {
      id: "test",
      capabilities: {},
      listSessions: async () => ({
        data: rows,
        cursor: { next: null, previous: null },
      }),
      getSession: async () => ({ ...session }),
    } as unknown as ProviderAdapter;
    const store = new MemoryStateStore();
    const sessions = new SessionService(makeRegistry([adapter]), logger, {
      store,
      ttlMs: 60 * 60 * 1_000,
    });
    await sessions.refresh();
    await sessions.setArchived(session.ref, true);
    expect(store.getState().sessionArchives[session.ref]).toBeDefined();

    rows = [];
    await sessions.refresh();

    expect(store.getState().sessionArchives[session.ref]).toBeUndefined();
  });
});

describe("SessionService family status", () => {
  function setup(sessions: Session[]) {
    const compactSession = vi.fn(async () => ({}) as never);
    const adapter = {
      id: "test",
      capabilities: { compact: true },
      listSessions: async () => ({
        data: sessions.map((session) => ({ ...session })),
        cursor: { next: null, previous: null },
      }),
      getSession: async (ref: string) => {
        const session = sessions.find((candidate) => candidate.ref === ref);
        if (!session) {
          throw new ProviderError("not_found", "Session not found", {
            status: 404,
          });
        }
        return { ...session };
      },
      compactSession,
    } as unknown as ProviderAdapter;
    const service = new SessionService(makeRegistry([adapter]), logger, {
      ttlMs: 60 * 60 * 1_000,
    });
    return { service, compactSession };
  }

  function family() {
    const root = makeSession({
      ref: "test:root",
      title: "Root",
      updatedAt: 400,
    });
    const child = makeSession({
      ref: "test:child",
      title: "Child",
      parentRef: root.ref,
      updatedAt: 500,
    });
    const grandchild = makeSession({
      ref: "test:grandchild",
      title: "Grandchild",
      parentRef: child.ref,
      status: "running",
      updatedAt: 600,
    });
    return { root, child, grandchild };
  }

  it("marks every ancestor running while a descendant runs", async () => {
    const { root, child, grandchild } = family();
    const { service } = setup([root, child, grandchild]);
    await service.refresh();

    const page = await service.list({ limit: 10 });
    expect(
      page.data.find((session) => session.ref === root.ref),
    ).toMatchObject({ status: "running", runningSubagents: 1 });
    expect(
      page.data.find((session) => session.ref === child.ref),
    ).toMatchObject({ status: "running", runningSubagents: 1 });
    expect(
      page.data.find((session) => session.ref === grandchild.ref)?.runningSubagents,
    ).toBeUndefined();
    await expect(service.get(root.ref)).resolves.toMatchObject({
      status: "running",
      runningSubagents: 1,
    });
    // The cache keeps the provider's raw row so a later refresh is not sticky.
    expect(service.cachedSession(root.ref)?.status).toBe("idle");
  });

  it("counts direct active subagents, not every running descendant", async () => {
    const root = makeSession({
      ref: "test:root",
      title: "Root",
      updatedAt: 400,
    });
    const branch = makeSession({
      ref: "test:branch",
      title: "Branch",
      parentRef: root.ref,
      status: "running",
      updatedAt: 500,
    });
    const nested = makeSession({
      ref: "test:nested",
      title: "Nested",
      parentRef: branch.ref,
      status: "running",
      updatedAt: 600,
    });
    const sibling = makeSession({
      ref: "test:sibling",
      title: "Sibling",
      parentRef: root.ref,
      status: "running",
      updatedAt: 700,
    });
    const { service } = setup([root, branch, nested, sibling]);
    await service.refresh();

    const page = await service.list({ limit: 10 });
    expect(
      page.data.find((session) => session.ref === root.ref),
    ).toMatchObject({ status: "running", runningSubagents: 2 });
  });

  it("keeps the solid mark when the parent runs its own turn", async () => {
    const parent = makeSession({
      ref: "test:parent",
      title: "Parent",
      updatedAt: 300,
    });
    const root = makeSession({
      ref: "test:root",
      title: "Root",
      parentRef: parent.ref,
      status: "running",
      updatedAt: 400,
    });
    const child = makeSession({
      ref: "test:child",
      title: "Child",
      parentRef: root.ref,
      status: "running",
      updatedAt: 500,
    });
    const { service } = setup([parent, root, child]);
    await service.refresh();

    const page = await service.list({ limit: 10 });
    expect(
      page.data.find((session) => session.ref === root.ref),
    ).toMatchObject({ status: "running" });
    expect(
      page.data.find((session) => session.ref === root.ref)?.runningSubagents,
    ).toBeUndefined();
    expect(
      page.data.find((session) => session.ref === parent.ref),
    ).toMatchObject({ status: "running", runningSubagents: 1 });
  });

  it("marks an errored ancestor running while a subagent runs", async () => {
    const root = makeSession({
      ref: "test:root",
      title: "Root",
      status: "error",
      updatedAt: 400,
    });
    const child = makeSession({
      ref: "test:child",
      title: "Child",
      parentRef: root.ref,
      status: "running",
      updatedAt: 500,
    });
    const { service } = setup([root, child]);
    await service.refresh();

    await expect(service.get(root.ref)).resolves.toMatchObject({
      status: "running",
      runningSubagents: 1,
    });
  });

  it("clears the delegated count when the subagent stops", async () => {
    const { root, child, grandchild } = family();
    const { service } = setup([root, child, grandchild]);
    await service.refresh();
    await expect(service.get(root.ref)).resolves.toMatchObject({
      status: "running",
      runningSubagents: 1,
    });

    grandchild.status = "idle";
    await service.refresh();
    const page = await service.list({ limit: 10 });
    expect(page.data.find((session) => session.ref === root.ref)).toMatchObject({
      status: "idle",
    });
    expect(
      page.data.find((session) => session.ref === root.ref)?.runningSubagents,
    ).toBeUndefined();
  });

  it("matches the running filter through descendants", async () => {
    const { root, child, grandchild } = family();
    const sibling = makeSession({
      ref: "test:sibling",
      title: "Sibling",
      updatedAt: 300,
    });
    const { service } = setup([root, child, grandchild, sibling]);
    await service.refresh();

    const page = await service.list({ limit: 10, status: "running" });
    expect(page.data.map((session) => session.ref)).toEqual([
      grandchild.ref,
      child.ref,
      root.ref,
    ]);
  });

  it("does not inherit an error from a failed child", async () => {
    const root = makeSession({
      ref: "test:root",
      title: "Root",
      updatedAt: 400,
    });
    const child = makeSession({
      ref: "test:child",
      title: "Child",
      parentRef: root.ref,
      status: "error",
      updatedAt: 500,
    });
    const { service } = setup([root, child]);
    await service.refresh();

    const page = await service.list({ limit: 10 });
    expect(
      page.data.find((session) => session.ref === root.ref)?.status,
    ).toBe("idle");
    expect(
      page.data.find((session) => session.ref === child.ref)?.status,
    ).toBe("error");
  });

  it("refuses to compact a parent while a subagent runs", async () => {
    const { root, child, grandchild } = family();
    const { service, compactSession } = setup([root, child, grandchild]);
    await service.refresh();

    await expect(service.compact(root.ref)).rejects.toMatchObject({
      code: "conflict",
    });
    expect(compactSession).not.toHaveBeenCalled();
  });
});

describe("SessionService sync and read-only writes", () => {
  it("publishes a session.sync event for rows changed by provider refresh", async () => {
    const row = makeSession({
      ref: "test:ses_telegram",
      title: "Telegram session",
      origin: "telegram",
      readOnly: true,
    });
    const publish = vi.fn(async () => undefined);
    const adapter = {
      id: "test",
      capabilities: {},
      listSessions: vi.fn(async () => ({
        data: [{ ...row }],
        cursor: { next: null, previous: null },
      })),
      getSession: vi.fn(async () => ({ ...row })),
    } as unknown as ProviderAdapter;
    const service = new SessionService(makeRegistry([adapter]), logger, {
      events: { publish } as unknown as SessionServiceOptions["events"],
    });

    await service.refresh();
    expect(publish).not.toHaveBeenCalled();

    row.updatedAt = 200;
    await service.refresh();
    expect(publish).toHaveBeenCalledWith(
      "session.updated",
      expect.objectContaining({
        eventType: "session.sync",
        session: expect.objectContaining({ ref: row.ref, updatedAt: 200 }),
      }),
      { sessionRef: row.ref },
    );
    expect(publish).toHaveBeenCalledTimes(1);
  });

  it("rejects provider writes to a read-only session while reads stay available", async () => {
    const row = makeSession({
      ref: "test:ses_telegram",
      title: "Telegram session",
      origin: "telegram",
      readOnly: true,
    });
    const sendMessage = vi.fn(async () => ({ accepted: true }));
    const renameSession = vi.fn(async () => ({ ...row }));
    const adapter = {
      id: "test",
      capabilities: { send: true, rename: true, markRead: true },
      listSessions: vi.fn(async () => ({
        data: [{ ...row }],
        cursor: { next: null, previous: null },
      })),
      getSession: vi.fn(async () => ({ ...row })),
      getMessages: vi.fn(async () => ({
        data: [],
        cursor: { next: null, previous: null },
      })),
      sendMessage,
      renameSession,
    } as unknown as ProviderAdapter;
    const service = new SessionService(makeRegistry([adapter]), logger);
    await service.refresh();

    await expect(service.sendMessage(row.ref, { text: "hello" })).rejects.toMatchObject({
      code: "conflict",
      message: expect.stringContaining("read-only"),
    });
    await expect(service.rename(row.ref, "New name")).rejects.toMatchObject({
      code: "conflict",
      message: expect.stringContaining("read-only"),
    });
    expect(sendMessage).not.toHaveBeenCalled();
    expect(renameSession).not.toHaveBeenCalled();
    await expect(service.messages(row.ref, { limit: 10 })).resolves.toEqual({
      data: [],
      cursor: { next: null, previous: null },
    });
  });
});
