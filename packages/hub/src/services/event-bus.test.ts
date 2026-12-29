import { describe, expect, it, vi } from "vitest";
import { MemoryStateStore } from "@amoshydra/oktoso-storage";
import { EventBus } from "./event-bus";
import { createLogger } from "../lib/logger";

const logger = createLogger({ level: "silent" });

describe("EventBus", () => {
  it("assigns monotonic sequences and replays events", async () => {
    const store = new MemoryStateStore();
    const bus = new EventBus(store, logger, { now: () => 100 });
    await bus.init();

    await bus.publish("session.updated", { title: "one" }, { sessionRef: "a" });
    await bus.publish("session.updated", { title: "two" }, { sessionRef: "b" });

    expect(bus.lastSeq).toBe(2);
    expect(bus.replay(0)).toMatchObject({
      gap: false,
      events: [{ seq: 1 }, { seq: 2 }],
    });
    expect(bus.replay(1).events).toHaveLength(1);
    expect(store.getState().lastSeq).toBe(0);
    await bus.flush();
    expect(store.getState().lastSeq).toBe(2);
  });

  it("coalesces sequence persistence instead of rewriting state per event", async () => {
    const store = new MemoryStateStore();
    const updates = vi.spyOn(store, "update");
    const sequenceWrites = vi.spyOn(store, "setLastSeq");
    const bus = new EventBus(store, logger, { persistMs: 60_000 });
    await bus.init();

    await Promise.all(
      Array.from({ length: 20 }, () => bus.publish("message.delta", {})),
    );

    expect(updates).not.toHaveBeenCalled();
    expect(sequenceWrites).not.toHaveBeenCalled();
    await bus.flush();
    expect(sequenceWrites).toHaveBeenCalledTimes(1);
    expect(sequenceWrites).toHaveBeenCalledWith(20);
    expect(store.getState().lastSeq).toBe(20);
  });

  it("checkpoints the sequence on the coalesce timer", async () => {
    vi.useFakeTimers();
    try {
      const store = new MemoryStateStore();
      const bus = new EventBus(store, logger, { persistMs: 1_000 });
      await bus.init();

      await bus.publish("provider.status", {});
      expect(store.getState().lastSeq).toBe(0);
      await vi.advanceTimersByTimeAsync(1_000);
      expect(store.getState().lastSeq).toBe(1);
    } finally {
      vi.useRealTimers();
    }
  });

  it("reports a gap when the cursor is behind the buffer", async () => {
    const store = new MemoryStateStore();
    const bus = new EventBus(store, logger, { bufferSize: 2 });
    await bus.init();

    await bus.publish("error", { n: 1 });
    await bus.publish("error", { n: 2 });
    await bus.publish("error", { n: 3 });

    expect(bus.replay(0).gap).toBe(true);
    expect(bus.replay(2).events).toHaveLength(1);
  });

  it("preserves the sequence across bus restarts", async () => {
    const store = new MemoryStateStore();
    const first = new EventBus(store, logger);
    await first.init();
    await first.publish("session.read", {});
    await first.flush();

    const second = new EventBus(store, logger);
    await second.init();
    expect(second.lastSeq).toBe(1);
    const event = await second.publish("session.read", {});
    expect(event.seq).toBe(2);
    await second.flush();
  });

  it("notifies subscribers and stops after unsubscribe", async () => {
    const store = new MemoryStateStore();
    const bus = new EventBus(store, logger);
    await bus.init();
    const received: number[] = [];
    const unsubscribe = bus.subscribe((event) => received.push(event.seq));

    await bus.publish("provider.status", {});
    unsubscribe();
    await bus.publish("provider.status", {});

    expect(received).toEqual([1]);
    expect(bus.subscriberCount).toBe(0);
  });
});
