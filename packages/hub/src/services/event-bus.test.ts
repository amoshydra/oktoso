import { describe, expect, it, vi } from "vitest";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { JsonStateStore, MemoryStateStore } from "@amoshydra/oktoso-storage";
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
    expect(bus.durableSeq).toBeGreaterThanOrEqual(2);
    expect(bus.replay(0)).toMatchObject({
      gap: false,
      events: [{ seq: 1 }, { seq: 2 }],
    });
    expect(bus.replay(1).events).toHaveLength(1);
    expect(store.getState().lastSeq).toBe(bus.durableSeq);
  });

  it("reserves sequence blocks instead of rewriting state per event", async () => {
    const store = new MemoryStateStore();
    const updates = vi.spyOn(store, "update");
    const bus = new EventBus(store, logger, { seqBlockSize: 64 });
    await bus.init();

    await Promise.all(
      Array.from({ length: 100 }, () => bus.publish("message.delta", {})),
    );

    // 100 events fit in two 64-wide reservations, not 100 full writes.
    expect(updates).toHaveBeenCalledTimes(2);
    expect(bus.lastSeq).toBe(100);
    expect(bus.durableSeq).toBeGreaterThanOrEqual(100);
    expect(store.getState().lastSeq).toBe(bus.durableSeq);
  });

  it("does not reuse sequences across restarts or rollback to older state", async () => {
    const store = new MemoryStateStore();
    const first = new EventBus(store, logger, { seqBlockSize: 4 });
    await first.init();
    await first.publish("error", {});
    await first.publish("error", {});
    await first.publish("error", {});
    expect(first.lastSeq).toBe(3);
    expect(store.getState().lastSeq).toBe(4);

    // Simulate a crashed restart: only the durable high-water mark survived.
    const second = new EventBus(store, logger, { seqBlockSize: 4 });
    await second.init();
    expect(second.lastSeq).toBe(4);
    const next = await second.publish("error", {});
    expect(next.seq).toBe(5);
    expect(second.replay(3).gap).toBe(true);
  });

  it("persists a reservation before issuing events so a crash cannot reuse sequences", async () => {
    const root = await mkdtemp(join(tmpdir(), "oktoso-event-bus-"));
    try {
      const filePath = join(root, "state.json");
      const firstStore = await JsonStateStore.open({ filePath });
      const first = new EventBus(firstStore, logger, { seqBlockSize: 4 });
      await first.init();
      expect((await first.publish("error", {})).seq).toBe(1);
      await firstStore.close();

      const persisted = JSON.parse(
        await readFile(filePath, "utf8"),
      ) as { lastSeq: number };
      expect(persisted.lastSeq).toBe(4);

      const restartedStore = await JsonStateStore.open({ filePath });
      const restarted = new EventBus(restartedStore, logger, {
        seqBlockSize: 4,
      });
      await restarted.init();
      expect(restarted.lastSeq).toBe(4);
      expect((await restarted.publish("error", {})).seq).toBe(5);
      expect(restarted.replay(1).gap).toBe(true);
      await restartedStore.close();
    } finally {
      await rm(root, { recursive: true, force: true });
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
    const first = new EventBus(store, logger, { seqBlockSize: 16 });
    await first.init();
    await first.publish("session.read", {});
    await first.flush();
    const firstSeq = first.lastSeq;

    const second = new EventBus(store, logger, { seqBlockSize: 16 });
    await second.init();
    expect(second.lastSeq).toBeGreaterThanOrEqual(firstSeq);
    const event = await second.publish("session.read", {});
    expect(event.seq).toBeGreaterThan(firstSeq);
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
