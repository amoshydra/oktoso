import type { HubEvent } from "@amoshydra/oktoso-contracts";
import type { StateStore } from "@amoshydra/oktoso-storage";
import type { Logger } from "../lib/logger";

export interface EventBusOptions {
  bufferSize?: number;
  heartbeatMs?: number;
  persistMs?: number;
  now?: () => number;
}

type Listener = (event: HubEvent) => void;

export interface ReplayResult {
  events: HubEvent[];
  gap: boolean;
  latestSeq: number;
}

/**
 * Monotonic in-process event log. The replay buffer is intentionally
 * memory-only and bounded. The sequence is checkpointed on a short timer
 * instead of rewriting the full state document for every provider delta.
 */
export class EventBus {
  private seq = 0;
  private persistedSeq = 0;
  private readonly buffer: HubEvent[] = [];
  private readonly listeners = new Set<Listener>();
  private queue: Promise<void> = Promise.resolve();
  private persistTimer?: ReturnType<typeof setTimeout>;
  private persisting?: Promise<void>;
  private readonly bufferSize: number;
  private readonly heartbeatMs: number;
  private readonly persistMs: number;
  private readonly now: () => number;

  constructor(
    private readonly store: StateStore,
    private readonly logger: Logger,
    options: EventBusOptions = {},
  ) {
    this.bufferSize = options.bufferSize ?? 500;
    this.heartbeatMs = options.heartbeatMs ?? 15_000;
    this.persistMs = options.persistMs ?? 1_000;
    this.now = options.now ?? Date.now;
  }

  async init(): Promise<void> {
    this.seq = this.store.getState().lastSeq;
    this.persistedSeq = this.seq;
  }

  get lastSeq(): number {
    return this.seq;
  }

  get subscriberCount(): number {
    return this.listeners.size;
  }

  get bufferLength(): number {
    return this.buffer.length;
  }

  get heartbeatIntervalMs(): number {
    return this.heartbeatMs;
  }

  publish(
    type: HubEvent["type"],
    data: unknown,
    options: {
      sessionRef?: string;
      attentionID?: string;
      shellRef?: string;
    } = {},
  ): Promise<HubEvent> {
    let result!: HubEvent;
    const run = this.queue.then(async () => {
      const seq = this.seq + 1;
      const event: HubEvent = {
        seq,
        type,
        data,
        at: this.now(),
        ...(options.sessionRef ? { sessionRef: options.sessionRef } : {}),
        ...(options.attentionID ? { attentionID: options.attentionID } : {}),
        ...(options.shellRef ? { shellRef: options.shellRef } : {}),
      };

      this.seq = seq;
      this.buffer.push(event);
      while (this.buffer.length > this.bufferSize) this.buffer.shift();
      result = event;
      for (const listener of this.listeners) {
        try {
          listener(event);
        } catch (error) {
          this.logger.error("Event listener failed", {
            error: error instanceof Error ? error.message : String(error),
          });
        }
      }
      this.schedulePersist();
    });
    this.queue = run.then(
      () => undefined,
      (error) => {
        this.logger.error("Event publish failed", {
          error: error instanceof Error ? error.message : String(error),
        });
      },
    );
    return run.then(() => result);
  }

  /**
   * Persist the latest sequence immediately. Shutdown awaits this so a clean
   * stop keeps the cursor without paying a full state write per event.
   */
  async flush(): Promise<void> {
    await this.queue;
    for (;;) {
      if (this.persistTimer) {
        clearTimeout(this.persistTimer);
        this.persistTimer = undefined;
      }
      if (this.persisting) {
        await this.persisting.catch(() => undefined);
        continue;
      }
      if (this.seq <= this.persistedSeq) return;
      try {
        await this.persistNow();
      } catch (error) {
        if (this.persistTimer) {
          clearTimeout(this.persistTimer);
          this.persistTimer = undefined;
        }
        throw error;
      }
    }
  }

  private schedulePersist(): void {
    if (this.persistTimer || this.persisting) return;
    const timer = setTimeout(() => {
      this.persistTimer = undefined;
      void this.persistNow().catch((error) => {
        this.logger.error("Event sequence persist failed", {
          error: error instanceof Error ? error.message : String(error),
        });
      });
    }, this.persistMs);
    timer.unref?.();
    this.persistTimer = timer;
  }

  private persistNow(): Promise<void> {
    if (this.persisting) return this.persisting;
    const target = this.seq;
    if (target <= this.persistedSeq) return Promise.resolve();
    let run!: Promise<void>;
    run = this.store
      .setLastSeq(target)
      .then(() => {
        this.persistedSeq = Math.max(this.persistedSeq, target);
      })
      .finally(() => {
        if (this.persisting === run) this.persisting = undefined;
        if (this.seq > this.persistedSeq) this.schedulePersist();
      });
    this.persisting = run;
    return run;
  }

  replay(after: number): ReplayResult {
    const latestSeq = this.seq;
    if (after > latestSeq) return { events: [], gap: true, latestSeq };
    if (this.buffer.length === 0) {
      return { events: [], gap: after < latestSeq, latestSeq };
    }

    const oldest = this.buffer[0]!.seq;
    if (after < oldest - 1) return { events: [], gap: true, latestSeq };
    return {
      events: this.buffer.filter((event) => event.seq > after),
      gap: false,
      latestSeq,
    };
  }

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }
}
