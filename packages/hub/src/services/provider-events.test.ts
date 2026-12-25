import { afterEach, describe, expect, it, vi } from "vitest";
import type { HubEvent, Message } from "@amoshydra/oktoso-contracts";
import { OpenCodeAdapter, type ProviderAdapter, type ProviderEvent } from "@amoshydra/oktoso-providers";
import { MemoryStateStore } from "@amoshydra/oktoso-storage";
import {
  createFakeProviderServer,
  type FakeProviderServer,
} from "@amoshydra/oktoso-testing";
import { createLogger } from "../lib/logger";
import { EventBus } from "./event-bus";
import type { ProviderRegistry } from "./provider-registry";
import type { SessionService } from "./session-service";
import { ProviderEventService } from "./provider-events";

const logger = createLogger({ level: "silent" });
const servers: FakeProviderServer[] = [];

afterEach(async () => {
  await Promise.all(servers.splice(0).map((server) => server.close()));
});

describe("ProviderEventService", () => {
  it("forwards message snapshots and coalesces rapid updates", async () => {
    const store = new MemoryStateStore();
    const bus = new EventBus(store, logger);
    await bus.init();

    let emit: ((event: ProviderEvent) => void) | undefined;
    const adapter = {
      id: "fake",
      subscribe: async (onEvent: (event: ProviderEvent) => void) => {
        emit = onEvent;
        return () => undefined;
      },
    } as unknown as ProviderAdapter;
    const registry = {
      adapters: () => [adapter],
      get: (id: string) => ({ id, enabled: true, status: "online" }),
    } as unknown as ProviderRegistry;
    const sessions = {
      invalidate: () => undefined,
    } as unknown as SessionService;

    const service = new ProviderEventService(
      registry,
      bus,
      sessions,
      logger,
      undefined,
      10,
      15,
    );
    await service.start();

    emit!({
      type: "message.created",
      sessionRef: "fake:ses_1",
      data: { message: message("partial") },
      at: 1,
    });
    emit!({
      type: "message.updated",
      sessionRef: "fake:ses_1",
      data: { message: message("complete") },
      at: 2,
    });
    await wait(40);

    const messageEvents = bus
      .replay(0)
      .events.filter(
        (event) =>
          event.type === "message.created" || event.type === "message.updated",
      );
    expect(messageEvents).toHaveLength(1);
    expect(messageEvents[0]?.data).toMatchObject({
      message: {
        id: "msg_1",
        parts: [{ type: "text", text: "complete" }],
      },
    });
    expect(
      bus.replay(0).events.some((event) => event.type === "session.updated"),
    ).toBe(false);

    emit!({
      type: "session.updated",
      sessionRef: "fake:ses_1",
      data: { eventType: "session.idle" },
      at: 3,
    });
    await wait(30);
    expect(
      bus
        .replay(0)
        .events.some(
          (event) =>
            event.type === "session.updated" &&
            event.sessionRef === "fake:ses_1",
        ),
    ).toBe(true);

    service.stop();
  });

  it("streams compact deltas until the final full snapshot", async () => {
    const store = new MemoryStateStore();
    const bus = new EventBus(store, logger);
    await bus.init();

    let emit: ((event: ProviderEvent) => void) | undefined;
    const adapter = {
      id: "fake",
      subscribe: async (onEvent: (event: ProviderEvent) => void) => {
        emit = onEvent;
        return () => undefined;
      },
    } as unknown as ProviderAdapter;
    const registry = {
      adapters: () => [adapter],
      get: (id: string) => ({ id, enabled: true, status: "online" }),
    } as unknown as ProviderRegistry;
    const sessions = {
      invalidate: () => undefined,
    } as unknown as SessionService;
    const service = new ProviderEventService(
      registry,
      bus,
      sessions,
      logger,
      undefined,
      10,
      5,
    );
    await service.start();

    emit!({
      type: "message.created",
      sessionRef: "fake:ses_1",
      data: { message: message("Hello") },
      at: 1,
    });
    await wait(20);
    emit!({
      type: "message.updated",
      sessionRef: "fake:ses_1",
      data: { message: message("Hello world") },
      at: 2,
    });
    await wait(20);
    emit!({
      type: "message.updated",
      sessionRef: "fake:ses_1",
      data: { message: { ...message("Hello world!"), streaming: undefined } },
      at: 3,
    });
    await wait(20);

    const events = bus.replay(0).events;
    expect(events.map((event) => event.type)).toEqual([
      "message.created",
      "message.delta",
      "message.updated",
    ]);
    expect(events[0]?.data).toMatchObject({
      message: { parts: [{ type: "text", text: "Hello" }] },
    });
    expect(events[1]?.data).toEqual({
      messageID: "msg_1",
      ops: [{ op: "append", index: 0, field: "text", offset: 5, value: " world" }],
    });
    expect(events[2]?.data).toMatchObject({
      message: {
        id: "msg_1",
        parts: [{ type: "text", text: "Hello world!" }],
      },
    });
    expect(
      (events[2]?.data as { message: Message }).message.streaming,
    ).toBeUndefined();
    service.stop();
  });

  it("publishes bounded updates during a continuous stream and keeps the final snapshot", async () => {
    const store = new MemoryStateStore();
    const bus = new EventBus(store, logger);
    await bus.init();

    let emit: ((event: ProviderEvent) => void) | undefined;
    const adapter = {
      id: "fake",
      subscribe: async (onEvent: (event: ProviderEvent) => void) => {
        emit = onEvent;
        return () => undefined;
      },
    } as unknown as ProviderAdapter;
    const registry = {
      adapters: () => [adapter],
      get: (id: string) => ({ id, enabled: true, status: "online" }),
    } as unknown as ProviderRegistry;
    const sessions = {
      invalidate: () => undefined,
    } as unknown as SessionService;

    const service = new ProviderEventService(
      registry,
      bus,
      sessions,
      logger,
      undefined,
      10,
      25,
    );
    await service.start();

    emit!({
      type: "message.created",
      sessionRef: "fake:ses_1",
      data: { message: message("s") },
      at: 1,
    });
    for (let index = 2; index <= 30; index += 1) {
      await wait(5);
      emit!({
        type: "message.updated",
        sessionRef: "fake:ses_1",
        data: { message: message("s".repeat(index)) },
        at: index,
      });
    }
    emit!({
      type: "message.updated",
      sessionRef: "fake:ses_1",
      data: { message: { ...message("final"), streaming: undefined } },
      at: 31,
    });
    await wait(60);

    const events = bus
      .replay(0)
      .events.filter((event) => event.type.startsWith("message."));
    expect(events.length).toBeGreaterThanOrEqual(2);
    expect(events.length).toBeLessThanOrEqual(12);
    expect(events.some((event) => event.type === "message.delta")).toBe(true);
    const final = events.findLast(
      (event) =>
        event.type === "message.created" || event.type === "message.updated",
    );
    expect(final?.data).toMatchObject({
      message: {
        id: "msg_1",
        parts: [{ type: "text", text: "final" }],
      },
    });
    expect(
      (final?.data as { message: Message }).message.streaming,
    ).toBeUndefined();
    service.stop();
  });

  it("publishes bounded session updates during a continuous stream", async () => {
    const store = new MemoryStateStore();
    const bus = new EventBus(store, logger);
    await bus.init();

    let emit: ((event: ProviderEvent) => void) | undefined;
    const adapter = {
      id: "fake",
      subscribe: async (onEvent: (event: ProviderEvent) => void) => {
        emit = onEvent;
        return () => undefined;
      },
    } as unknown as ProviderAdapter;
    const registry = {
      adapters: () => [adapter],
      get: (id: string) => ({ id, enabled: true, status: "online" }),
    } as unknown as ProviderRegistry;
    const sessions = {
      invalidate: () => undefined,
    } as unknown as SessionService;

    const service = new ProviderEventService(
      registry,
      bus,
      sessions,
      logger,
      undefined,
      25,
      10,
    );
    await service.start();

    for (let index = 0; index < 30; index += 1) {
      emit!({
        type: "session.updated",
        sessionRef: "fake:ses_1",
        data: { eventType: index === 29 ? "last" : `step.${index}` },
        at: index,
      });
      await wait(5);
    }
    await wait(60);

    const events = bus
      .replay(0)
      .events.filter(
        (event) =>
          event.type === "session.updated" &&
          event.sessionRef === "fake:ses_1",
      );
    expect(events.length).toBeGreaterThanOrEqual(2);
    expect(events.length).toBeLessThanOrEqual(10);
    expect((events.at(-1)?.data as { eventType?: string }).eventType).toBe(
      "last",
    );
    service.stop();
  });

  it("coalesces cache invalidation instead of invalidating on every event", async () => {
    const store = new MemoryStateStore();
    const bus = new EventBus(store, logger);
    await bus.init();

    let emit: ((event: ProviderEvent) => void) | undefined;
    const adapter = {
      id: "fake",
      subscribe: async (onEvent: (event: ProviderEvent) => void) => {
        emit = onEvent;
        return () => undefined;
      },
    } as unknown as ProviderAdapter;
    const registry = {
      adapters: () => [adapter],
      get: (id: string) => ({ id, enabled: true, status: "online" }),
    } as unknown as ProviderRegistry;
    const sessions = {
      invalidate: vi.fn(),
    } as unknown as SessionService;
    const attention = {
      invalidate: vi.fn(),
    } as unknown as import("./attention-service").AttentionService;

    const service = new ProviderEventService(
      registry,
      bus,
      sessions,
      logger,
      attention,
      10,
      15,
      25,
    );
    await service.start();

    emit!({
      type: "session.updated",
      sessionRef: "fake:ses_1",
      data: { eventType: "session.idle" },
      at: 1,
    });
    emit!({
      type: "session.updated",
      sessionRef: "fake:ses_2",
      data: { eventType: "session.idle" },
      at: 2,
    });

    expect(sessions.invalidate).not.toHaveBeenCalled();
    expect(attention.invalidate).not.toHaveBeenCalled();

    await wait(50);

    expect(sessions.invalidate).toHaveBeenCalledTimes(1);
    expect(attention.invalidate).toHaveBeenCalledTimes(1);

    service.stop();
  });

  it("forwards a live OpenCode message snapshot end to end", async () => {
    const fake = await createFakeProviderServer({ kind: "opencode", port: 0 });
    servers.push(fake);
    const store = new MemoryStateStore();
    const bus = new EventBus(store, logger);
    await bus.init();

    const adapter = new OpenCodeAdapter({
      id: "live",
      baseUrl: fake.url,
      password: "secret",
    });
    const registry = {
      adapters: () => [adapter],
      get: (id: string) => ({ id, enabled: true, status: "online" }),
    } as unknown as ProviderRegistry;
    const sessions = {
      invalidate: () => undefined,
    } as unknown as SessionService;
    const service = new ProviderEventService(
      registry,
      bus,
      sessions,
      logger,
      undefined,
      10,
      15,
    );
    await service.start();
    await wait(100);

    const received: HubEvent[] = [];
    const unsubscribe = bus.subscribe((event) => received.push(event));
    const response = await fetch(`${fake.url}/api/session/ses_auth/prompt`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ text: "live streaming" }),
    });
    expect(response.status).toBe(200);

    await waitFor(() =>
      received.some(
        (event) =>
          (event.type === "message.created" || event.type === "message.updated") &&
          JSON.stringify(event.data).includes("Fake reply: live streaming"),
      ),
    );

    const event = received.findLast(
      (candidate) =>
        candidate.type === "message.created" ||
        candidate.type === "message.updated",
    );
    expect((event?.data as { message: Message }).message.parts).toContainEqual({
      type: "text",
      text: "Fake reply: live streaming",
    });

    unsubscribe();
    service.stop();
  });
});

function message(text: string): Message {
  return {
    id: "msg_1",
    sessionRef: "fake:ses_1",
    role: "assistant",
    parts: [{ type: "text", text }],
    createdAt: 1,
    streaming: true,
  };
}

async function wait(ms: number): Promise<void> {
  await new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitFor(check: () => boolean, timeoutMs = 2_000): Promise<void> {
  const started = Date.now();
  while (!check()) {
    if (Date.now() - started > timeoutMs) {
      throw new Error("Timed out waiting for condition");
    }
    await wait(20);
  }
}

describe("ProviderEventService shell events", () => {
  it("publishes hub shell events with the shell ref and optional session", async () => {
    const store = new MemoryStateStore();
    const bus = new EventBus(store, logger);
    await bus.init();

    let emit: ((event: ProviderEvent) => void) | undefined;
    const adapter = {
      id: "fake",
      subscribe: async (onEvent: (event: ProviderEvent) => void) => {
        emit = onEvent;
        return () => undefined;
      },
    } as unknown as ProviderAdapter;
    const registry = {
      adapters: () => [adapter],
      get: (id: string) => ({ id, enabled: true, status: "online" }),
    } as unknown as ProviderRegistry;
    const sessions = {
      invalidate: () => undefined,
    } as unknown as SessionService;

    const service = new ProviderEventService(
      registry,
      bus,
      sessions,
      logger,
      undefined,
      10,
      15,
    );
    await service.start();

    emit!({
      type: "shell.created",
      shellRef: "fake:sh_1",
      sessionRef: "fake:ses_1",
      data: { shell: { id: "fake:sh_1", status: "running" } },
      at: 1,
    });
    emit!({
      type: "shell.updated",
      shellRef: "fake:sh_1",
      data: { shellID: "sh_1", status: "exited" },
      at: 2,
    });
    emit!({
      type: "shell.deleted",
      shellRef: "fake:sh_1",
      data: { shellID: "sh_1" },
      at: 3,
    });
    await wait(30);

    const events = bus
      .replay(0)
      .events.filter((event) => event.type.startsWith("shell."));
    expect(events).toHaveLength(3);
    expect(events[0]).toMatchObject({
      type: "shell.created",
      sessionRef: "fake:ses_1",
      shellRef: "fake:sh_1",
      data: { shell: { status: "running" } },
    });
    expect(events[1]).toMatchObject({
      type: "shell.updated",
      shellRef: "fake:sh_1",
      data: { status: "exited" },
    });
    expect(events[1]?.sessionRef).toBeUndefined();
    expect(events[2]).toMatchObject({
      type: "shell.deleted",
      shellRef: "fake:sh_1",
    });

    service.stop();
  });
});

describe("ProviderEventService adapter replacement", () => {
  it("resubscribes when the registry swaps the adapter instance", async () => {
    const store = new MemoryStateStore();
    const bus = new EventBus(store, logger);
    await bus.init();

    let firstSubscribed = 0;
    let firstUnsubscribed = 0;
    let secondSubscribed = 0;
    const first = {
      id: "fake",
      subscribe: async () => {
        firstSubscribed += 1;
        return () => {
          firstUnsubscribed += 1;
        };
      },
    } as unknown as ProviderAdapter;
    const second = {
      id: "fake",
      subscribe: async () => {
        secondSubscribed += 1;
        return () => undefined;
      },
    } as unknown as ProviderAdapter;
    let current = first;
    const registry = {
      adapters: () => [current],
      get: (id: string) => ({ id, enabled: true, status: "online" }),
    } as unknown as ProviderRegistry;
    const sessions = {
      invalidate: () => undefined,
    } as unknown as SessionService;
    const service = new ProviderEventService(
      registry,
      bus,
      sessions,
      logger,
    );

    await service.start();
    expect(firstSubscribed).toBe(1);

    current = second;
    await service.syncSubscriptions();

    expect(firstUnsubscribed).toBe(1);
    expect(secondSubscribed).toBe(1);
    service.stop();
  });
});
