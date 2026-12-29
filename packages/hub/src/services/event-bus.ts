import type { HubEvent } from "@amoshydra/oktoso-contracts";
import type { StateStore } from "@amoshydra/oktoso-storage";
import type { Logger } from "../lib/logger";

export interface EventBusOptions {
  bufferSize?: number;
  heartbeatMs?: number;
  /** How many future sequence numbers one durable reservation covers. */
  seqBlockSize?: number;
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
 * memory-only and bounded. Each boot starts at the durable high-water mark
 * persisted in hub state, and publishes reserve a future sequence block before
 * issuing beyond the previous mark. A crash therefore skips unused numbers
 * instead of reissuing old ones, and normal provider deltas do not rewrite
 * the full state document.
 */
export class EventBus {
  private static readonly DEFAULT_SEQ_BLOCK = 4_096;
  private seq = 0;
  private reservedSeq = 0;
  private readonly buffer: HubEvent[] = [];
  private readonly listeners = new Set<Listener>();
  private queue: Promise<void> = Promise.resolve();
  private readonly bufferSize: number;
  private readonly heartbeatMs: number;
  private readonly seqBlockSize: number;
  private readonly now: () => number;

  constructor(
    private readonly store: StateStore,
    private readonly logger: Logger,
    options: EventBusOptions = {},
  ) {
    this.bufferSize = options.bufferSize ?? 500;
    this.heartbeatMs = options.heartbeatMs ?? 15_000;
    this.seqBlockSize = options.seqBlockSize ?? EventBus.DEFAULT_SEQ_BLOCK;
    this.now = options.now ?? Date.now;
  }

  async init(): Promise<void> {
    this.seq = this.store.getState().lastSeq;
    this.reservedSeq = this.seq;
  }

  get lastSeq(): number {
    return this.seq;
  }

  /** Durable high-water mark; always >= lastSeq after a successful publish. */
  get durableSeq(): number {
    return this.reservedSeq;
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
      const nextSeq = this.seq + 1;
      if (nextSeq > this.reservedSeq) {
        const reserved = nextSeq + this.seqBlockSize - 1;
        await this.store.update((state) => {
          state.lastSeq = reserved;
        });
        this.reservedSeq = reserved;
      }
      const seq = nextSeq;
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

  /** Wait for queued publishes so shutdown can close storage safely. */
  async flush(): Promise<void> {
    await this.queue;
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
