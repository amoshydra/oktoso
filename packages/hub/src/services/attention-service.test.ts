import { describe, expect, it, vi } from "vitest";
import type { Attention, Session } from "@amoshydra/oktoso-contracts";
import { MemoryStateStore } from "@amoshydra/oktoso-storage";
import type { ProviderRegistry } from "./provider-registry";
import type { SessionService } from "./session-service";
import type { EventBus } from "./event-bus";
import type { Logger } from "../lib/logger";
import { AttentionService } from "./attention-service";

const now = 1_793_000_000_000;

function session(overrides: Partial<Session> = {}): Session {
  return {
    ref: "desktop-opencode:ses_main",
    providerID: "desktop-opencode",
    nativeID: "ses_main",
    title: "Main session",
    status: "idle",
    unread: false,
    updatedAt: now - 1_000,
    createdAt: now - 10_000,
    ...overrides,
  };
}

function attention(
  id: string,
  sessionRef: string,
  type: Attention["type"],
): Attention {
  return {
    id,
    sessionRef,
    type,
    priority: type === "unread" ? "normal" : "blocking",
    title: id,
    summary: id,
    createdAt: now,
    actions: [],
  };
}

const logger = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
} as unknown as Logger;

describe("AttentionService subagent policy", () => {
  it("suppresses child unread and error noise but keeps child blocking items", async () => {
    const parentRef = "desktop-opencode:ses_main";
    const childRef = "desktop-opencode:ses_child";
    const childErrorRef = "desktop-opencode:ses_child_error";
    const rootUnreadRef = "desktop-opencode:ses_root_unread";
    const sessions = [
      session({ ref: parentRef, unread: true, updatedAt: now - 1_000 }),
      session({
        ref: rootUnreadRef,
        nativeID: "ses_root_unread",
        unread: true,
        updatedAt: now - 950,
      }),
      session({
        ref: childRef,
        nativeID: "ses_child",
        parentRef,
        unread: true,
        updatedAt: now - 900,
      }),
      session({
        ref: childErrorRef,
        nativeID: "ses_child_error",
        parentRef,
        status: "error",
        updatedAt: now - 800,
      }),
    ];
    const providerItems = [
      attention("permission-root", parentRef, "permission"),
      attention("permission-child", childRef, "permission"),
      attention("question-child", childRef, "question"),
    ];

    const registry = {
      adapters: () => [
        {
          id: "desktop-opencode",
          listAttention: async () => providerItems,
        },
      ],
      timeoutMs: () => 15_000,
    } as unknown as ProviderRegistry;
    const sessionService = {
      list: async () => ({
        data: sessions,
        cursor: { previous: null, next: null },
      }),
      markRead: async () => undefined,
      invalidate: () => undefined,
    } as unknown as SessionService;
    const store = new MemoryStateStore();
    const eventBus = {
      publish: async () => ({}),
    } as unknown as EventBus;
    const service = new AttentionService(
      registry,
      sessionService,
      store,
      eventBus,
      logger,
      { now: () => now },
    );

    await service.refresh();
    const page = await service.list();

    expect(page.data.some((item) => item.id === "permission-root")).toBe(true);
    expect(
      page.data.find((item) => item.id === "permission-child"),
    ).toMatchObject({ parentRef });
    expect(
      page.data.find((item) => item.id === "question-child"),
    ).toMatchObject({ parentRef });

    expect(
      page.data.some(
        (item) => item.type === "unread" && item.sessionRef === rootUnreadRef,
      ),
    ).toBe(true);
    expect(
      page.data.some(
        (item) => item.type === "unread" && item.sessionRef === parentRef,
      ),
    ).toBe(false);
    expect(
      page.data.some(
        (item) => item.type === "unread" && item.sessionRef === childRef,
      ),
    ).toBe(false);
    expect(
      page.data.some(
        (item) =>
          item.type === "error" && item.sessionRef === childErrorRef,
      ),
    ).toBe(false);
  });

  it("scopes attention directories to the owning provider", async () => {
    const desktopDir = "/home/me/oktoso";
    const remoteDir = "/Users/user/repos/work/research";
    const sessions = [
      session({
        ref: "desktop-opencode:ses_desktop",
        providerID: "desktop-opencode",
        nativeID: "ses_desktop",
        status: "running",
        directory: desktopDir,
      }),
      session({
        ref: "fishbowl:ses_remote",
        providerID: "fishbowl",
        nativeID: "ses_remote",
        status: "running",
        directory: remoteDir,
      }),
    ];
    const calls = new Map<string, string[]>();
    const adapters = [
      {
        id: "desktop-opencode",
        listAttention: vi.fn(async (directories: string[]) => {
          calls.set("desktop-opencode", directories);
          return [];
        }),
      },
      {
        id: "fishbowl",
        listAttention: vi.fn(async (directories: string[]) => {
          calls.set("fishbowl", directories);
          return [];
        }),
      },
    ];

    const registry = {
      adapters: () => adapters,
      timeoutMs: () => 15_000,
    } as unknown as ProviderRegistry;
    const sessionService = {
      list: async () => ({
        data: sessions,
        cursor: { previous: null, next: null },
      }),
      cached: () => sessions,
      markRead: async () => undefined,
      invalidate: () => undefined,
    } as unknown as SessionService;
    const store = new MemoryStateStore();
    const eventBus = {
      publish: async () => ({}),
    } as unknown as EventBus;
    const service = new AttentionService(
      registry,
      sessionService,
      store,
      eventBus,
      logger,
      { now: () => now },
    );

    await service.refresh();

    expect(calls.get("desktop-opencode")).toEqual([desktopDir]);
    expect(calls.get("fishbowl")).toEqual([remoteDir]);
  });

  it("scans an idle session directory on a cold start so a pending question survives a restart", async () => {
    const directory = "/home/me/atlas";
    const sessionRef = "desktop-opencode:ses_idle";
    const sessions = [
      session({
        ref: sessionRef,
        nativeID: "ses_idle",
        title: "atlas - test questions",
        status: "idle",
        directory,
      }),
    ];
    const calls: string[][] = [];
    const item = attention("question-idle", sessionRef, "question");
    const adapter = {
      id: "desktop-opencode",
      listAttention: vi.fn(async (directories: string[]) => {
        calls.push(directories);
        return [item];
      }),
    };
    const registry = {
      adapters: () => [adapter],
      timeoutMs: () => 15_000,
    } as unknown as ProviderRegistry;
    const sessionService = {
      list: async () => ({
        data: sessions,
        cursor: { previous: null, next: null },
      }),
      // The in-memory cache is empty immediately after a hub restart.
      cached: () => [],
      markRead: async () => undefined,
      invalidate: () => undefined,
    } as unknown as SessionService;
    const service = new AttentionService(
      registry,
      sessionService,
      new MemoryStateStore(),
      { publish: async () => ({}) } as unknown as EventBus,
      logger,
      { now: () => now },
    );

    await service.refresh();

    expect(calls[0]).toEqual([directory]);
    expect(
      (await service.list()).data.find((entry) => entry.id === "question-idle"),
    ).toMatchObject({ type: "question", sessionRef, title: "atlas - test questions" });
  });

  it("polls an idle session directory after a warm start when asked to refresh that session", async () => {
    const directory = "/home/me/atlas";
    const sessionRef = "desktop-opencode:ses_idle";
    const sessions = [
      session({
        ref: sessionRef,
        nativeID: "ses_idle",
        title: "atlas - test questions",
        status: "running",
        directory,
      }),
    ];
    const calls: string[][] = [];
    const item = attention("question-idle", sessionRef, "question");
    let pending = false;
    const adapter = {
      id: "desktop-opencode",
      listAttention: vi.fn(async (directories: string[]) => {
        calls.push(directories);
        return pending && directories.includes(directory) ? [item] : [];
      }),
    };
    const registry = {
      adapters: () => [adapter],
      timeoutMs: () => 15_000,
    } as unknown as ProviderRegistry;
    const sessionService = {
      list: async () => ({
        data: sessions.map((entry) => ({ ...entry })),
        cursor: { previous: null, next: null },
      }),
      cached: () => sessions.map((entry) => ({ ...entry })),
      markRead: async () => undefined,
      invalidate: () => undefined,
    } as unknown as SessionService;
    const service = new AttentionService(
      registry,
      sessionService,
      new MemoryStateStore(),
      { publish: async () => ({}) } as unknown as EventBus,
      logger,
      { now: () => now },
    );

    await service.refresh();
    // The form is created after the hub synced and the session is now idle,
    // so the normal warm refresh never revisits its directory.
    sessions[0]!.status = "idle";
    pending = true;
    await service.refresh();
    expect((await service.list()).data.some((entry) => entry.id === item.id)).toBe(
      false,
    );

    await service.refreshSession(sessionRef);

    expect(calls.at(-1)).toEqual([directory]);
    expect((await service.list()).data.find((entry) => entry.id === item.id)).toMatchObject({
      type: "question",
      sessionRef,
      title: "atlas - test questions",
    });
  });

  it("keeps cached blocking items and stops calling an offline provider", async () => {
    let status: "online" | "offline" = "online";
    let calls = 0;
    const item = attention(
      "desktop-opencode:permission:ses_main:per_1",
      "desktop-opencode:ses_main",
      "permission",
    );
    const adapter = {
      id: "desktop-opencode",
      listAttention: async () => {
        calls += 1;
        return [item];
      },
    };
    const registry = {
      adapters: () => [adapter],
      get: (id: string) => ({ id, enabled: true, status }),
      timeoutMs: () => 1_000,
    } as unknown as ProviderRegistry;
    const sessionService = {
      list: async () => ({
        data: [session()],
        cursor: { previous: null, next: null },
      }),
      markRead: async () => undefined,
      invalidate: () => undefined,
    } as unknown as SessionService;
    const service = new AttentionService(
      registry,
      sessionService,
      new MemoryStateStore(),
      { publish: async () => ({}) } as unknown as EventBus,
      logger,
      { now: () => now, ttlMs: 60_000 },
    );

    await service.refresh();
    expect(calls).toBe(1);
    expect((await service.list()).data.map((entry) => entry.id)).toContain(
      item.id,
    );

    status = "offline";
    service.invalidate();
    await service.refresh();

    expect(calls).toBe(1);
    expect((await service.list()).data.map((entry) => entry.id)).toContain(
      item.id,
    );
  });
});

describe("AttentionService blocking summaries", () => {
  it("keeps the strongest prompt per session and ignores unread and error", async () => {
    const rootRef = "desktop-opencode:ses_root";
    const childRef = "desktop-opencode:ses_child";
    const errorRef = "desktop-opencode:ses_error";
    const sessions = [
      session({ ref: rootRef, updatedAt: now - 1_000 }),
      session({
        ref: childRef,
        nativeID: "ses_child",
        parentRef: rootRef,
        updatedAt: now - 900,
      }),
      session({
        ref: errorRef,
        nativeID: "ses_error",
        status: "error",
        updatedAt: now - 800,
      }),
    ];
    const providerItems = [
      attention("permission-root", rootRef, "permission"),
      attention("question-root", rootRef, "question"),
      attention("unread-root", rootRef, "unread"),
      attention("question-child", childRef, "question"),
    ];

    const registry = {
      adapters: () => [
        {
          id: "desktop-opencode",
          listAttention: async () => providerItems,
        },
      ],
      timeoutMs: () => 15_000,
    } as unknown as ProviderRegistry;
    const sessionService = {
      list: async () => ({
        data: sessions,
        cursor: { previous: null, next: null },
      }),
      markRead: async () => undefined,
      invalidate: () => undefined,
    } as unknown as SessionService;
    const service = new AttentionService(
      registry,
      sessionService,
      new MemoryStateStore(),
      { publish: async () => ({}) } as unknown as EventBus,
      logger,
      { now: () => now },
    );

    await service.refresh();
    const summaries = service.blockingSummaries();

    expect(summaries.get(rootRef)).toEqual({
      type: "permission",
      priority: "blocking",
    });
    expect(summaries.get(childRef)).toEqual({
      type: "question",
      priority: "blocking",
    });
    expect(summaries.has(errorRef)).toBe(false);
    expect(summaries.size).toBe(2);
  });
});

describe("AttentionService acknowledgement identity", () => {
  function harness(initial: Session[]) {
    const sessions = initial.map((entry) => ({ ...entry }));
    const store = new MemoryStateStore();
    const events: Array<{ type: string; data: Attention }> = [];
    const registry = {
      adapters: () => [
        { id: "desktop-opencode", listAttention: async () => [] },
      ],
      timeoutMs: () => 15_000,
    } as unknown as ProviderRegistry;
    const sessionService = {
      list: async () => ({
        data: sessions.map((entry) => ({ ...entry })),
        cursor: { previous: null, next: null },
      }),
      markRead: async (ref: string) => {
        const session = sessions.find((entry) => entry.ref === ref);
        if (session) session.unread = false;
      },
      invalidate: () => undefined,
    } as unknown as SessionService;
    const eventBus = {
      publish: async (type: string, data: Attention) => {
        events.push({ type, data });
        return {};
      },
    } as unknown as EventBus;
    const service = new AttentionService(
      registry,
      sessionService,
      store,
      eventBus,
      logger,
      { now: () => now, ttlMs: 60_000 },
    );
    return { service, sessions, store, events };
  }

  async function items(service: AttentionService): Promise<Attention[]> {
    return (await service.list()).data;
  }

  it("keeps one id across a revision bump", async () => {
    const error = session({ status: "error" });
    const h = harness([error]);
    await h.service.refresh();
    const first = (await items(h.service)).find((item) => item.type === "error");
    expect(first?.id).toBe("desktop-opencode:error:ses_main");

    h.sessions[0]!.updatedAt = now - 500;
    await h.service.refresh();
    const second = (await items(h.service)).find((item) => item.type === "error");
    expect(second?.id).toBe(first?.id);
  });

  it("keeps an error dismissed until it stops being an error", async () => {
    const h = harness([session({ status: "error" })]);
    await h.service.refresh();
    const id = (await items(h.service)).find((item) => item.type === "error")!
      .id;
    await h.service.act(id, "dismiss");
    expect((await items(h.service)).some((item) => item.type === "error")).toBe(
      false,
    );

    // A revision bump alone must not bring the dismissed alert back.
    h.sessions[0]!.updatedAt = now - 500;
    await h.service.refresh();
    expect((await items(h.service)).some((item) => item.type === "error")).toBe(
      false,
    );

    h.sessions[0]!.status = "idle";
    await h.service.refresh();
    expect(Object.keys(h.store.getState().attention)).toHaveLength(0);

    h.sessions[0]!.status = "error";
    h.sessions[0]!.updatedAt = now - 400;
    await h.service.refresh();
    expect((await items(h.service)).some((item) => item.type === "error")).toBe(
      true,
    );
  });

  it("re-raises unread only for newer activity", async () => {
    const h = harness([session({ unread: true })]);
    await h.service.refresh();
    const id = (await items(h.service)).find((item) => item.type === "unread")!
      .id;
    await h.service.act(id, "mark_read");
    expect((await items(h.service)).some((item) => item.type === "unread")).toBe(
      false,
    );

    h.sessions[0]!.unread = true;
    h.sessions[0]!.updatedAt = now - 1_000;
    await h.service.refresh();
    expect((await items(h.service)).some((item) => item.type === "unread")).toBe(
      false,
    );

    h.sessions[0]!.updatedAt = now - 500;
    await h.service.refresh();
    expect((await items(h.service)).some((item) => item.type === "unread")).toBe(
      true,
    );
  });

  it("drops acknowledgements when the session disappears", async () => {
    const h = harness([session({ unread: true })]);
    await h.service.refresh();
    const id = (await items(h.service)).find((item) => item.type === "unread")!
      .id;
    await h.service.act(id, "dismiss");
    expect(h.store.getState().attention[id]).toBeDefined();

    h.sessions.length = 0;
    await h.service.refresh();
    expect(h.store.getState().attention[id]).toBeUndefined();
  });

  it("removes pre-upgrade revision ids and caps the map", async () => {
    const h = harness([session()]);
    await h.store.update((state) => {
      state.attention["desktop-opencode:unread:ses_main:1793000000000"] = {
        acknowledgedAt: now,
      };
      for (let index = 0; index < 505; index += 1) {
        state.attention[`desktop-opencode:permission:req_${index}`] = {
          acknowledgedAt: now + index,
        };
      }
    });

    await h.service.refresh();

    const acked = h.store.getState().attention;
    expect(
      acked["desktop-opencode:unread:ses_main:1793000000000"],
    ).toBeUndefined();
    expect(Object.keys(acked).length).toBeLessThanOrEqual(500);
  });
});
