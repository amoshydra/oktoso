import type { Message } from "@amoshydra/oktoso-contracts";
import type { ProviderAdapter, ProviderEvent } from "@amoshydra/oktoso-providers";
import type { EventBus } from "./event-bus";
import type { ProviderRegistry } from "./provider-registry";
import type { SessionService } from "./session-service";
import type { AttentionService } from "./attention-service";
import type { Logger } from "../lib/logger";
import { planMessageDelta } from "./message-delta";

export class ProviderEventService {
  private readonly controller = new AbortController();
  private readonly subscriptions = new Map<
    string,
    { adapter: ProviderAdapter; unsubscribe: () => void }
  >();
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly pendingSessionEvents = new Map<string, ProviderEvent>();
  private readonly messageTimers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly pendingMessages = new Map<string, ProviderEvent>();
  /** Last published snapshot of each in-flight streaming message. */
  private readonly liveMessages = new Map<string, Message>();
  private invalidateTimer?: ReturnType<typeof setTimeout>;
  private started = false;

  constructor(
    private readonly registry: ProviderRegistry,
    private readonly eventBus: EventBus,
    private readonly sessions: SessionService,
    private readonly logger: Logger,
    private readonly attention?: AttentionService,
    private readonly coalesceMs = 200,
    private readonly messageCoalesceMs = 200,
    private readonly invalidateMs = 2_000,
  ) {}

  async start(): Promise<void> {
    if (this.started) return;
    this.started = true;

    await this.syncSubscriptions();
  }

  async syncSubscriptions(): Promise<void> {
    if (!this.started) return;
    const adapters = this.registry
      .adapters()
      .filter(
        (adapter) => this.registry.get?.(adapter.id)?.status === "online",
      );
    const active = new Set(adapters.map((adapter) => adapter.id));
    for (const id of [...this.subscriptions.keys()]) {
      if (!active.has(id)) this.unsubscribe(id);
    }
    for (const adapter of adapters) {
      const current = this.subscriptions.get(adapter.id);
      // A provider edit can replace the adapter instance under the same id.
      // The old subscription belongs to the old instance and must be redone,
      // or live events stop after any settings change.
      if (!current || current.adapter !== adapter) await this.subscribe(adapter);
    }
  }

  async subscribe(adapter: ProviderAdapter): Promise<void> {
    if (!this.started || !adapter.subscribe) return;
    this.unsubscribe(adapter.id);
    try {
      const unsubscribe = await adapter.subscribe(
        (event) => this.handle(event),
        this.controller.signal,
      );
      this.subscriptions.set(adapter.id, { adapter, unsubscribe });
    } catch (error) {
      this.logger.warn("Provider event subscription failed", {
        providerID: adapter.id,
        error: error instanceof Error ? error.message : String(error),
      });
    }
  }

  private unsubscribe(id: string): void {
    const entry = this.subscriptions.get(id);
    if (!entry) return;
    this.subscriptions.delete(id);
    try {
      entry.unsubscribe();
    } catch {
      // Ignore provider shutdown errors.
    }
  }

  stop(): void {
    this.controller.abort();
    for (const entry of this.subscriptions.values()) {
      try {
        entry.unsubscribe();
      } catch {
        // Ignore provider shutdown errors.
      }
    }
    this.subscriptions.clear();
    if (this.invalidateTimer) clearTimeout(this.invalidateTimer);
    this.invalidateTimer = undefined;
    for (const timer of this.timers.values()) clearTimeout(timer);
    for (const timer of this.messageTimers.values()) clearTimeout(timer);
    this.timers.clear();
    this.pendingSessionEvents.clear();
    this.messageTimers.clear();
    this.pendingMessages.clear();
    this.liveMessages.clear();
    this.started = false;
  }

  private handle(event: ProviderEvent): void {
    if (
      event.type === "shell.created" ||
      event.type === "shell.updated" ||
      event.type === "shell.deleted"
    ) {
      this.publishShell(event);
      return;
    }

    if (
      event.type === "message.created" ||
      event.type === "message.updated" ||
      event.type === "message.delta"
    ) {
      this.handleMessage(event);
      return;
    }

    this.publishSessionUpdated(event);
  }

  private publishShell(
    event: Extract<
      ProviderEvent,
      { type: "shell.created" | "shell.updated" | "shell.deleted" }
    >,
  ): void {
    const data =
      event.data && typeof event.data === "object"
        ? event.data
        : { value: event.data };
    void this.eventBus
      .publish(event.type, data, {
        ...(event.sessionRef ? { sessionRef: event.sessionRef } : {}),
        shellRef: event.shellRef,
      })
      .catch((error) => {
        this.logger.warn("Failed to publish shell update", {
          shellRef: event.shellRef,
          error: error instanceof Error ? error.message : String(error),
        });
      });
  }

  private scheduleInvalidate(): void {
    if (this.invalidateTimer) return;
    this.invalidateTimer = setTimeout(() => {
      this.invalidateTimer = undefined;
      this.sessions.invalidate();
      this.attention?.invalidate();
    }, this.invalidateMs);
  }

  private handleMessage(event: ProviderEvent): void {
    const message = messageFromProviderEvent(event);
    if (!message) {
      this.publishSessionUpdated(event);
      return;
    }

    const key = `${event.sessionRef}:${message.id}`;
    this.pendingMessages.set(key, event);
    // Do not reset an armed timer: a steady token stream would never let it
    // fire. Each message publishes at most once per coalesce window, with the
    // latest snapshot at the end of that window.
    if (this.messageTimers.has(key)) return;

    const timer = setTimeout(() => {
      this.messageTimers.delete(key);
      const latest = this.pendingMessages.get(key);
      this.pendingMessages.delete(key);
      if (!latest) return;
      const latestMessage = messageFromProviderEvent(latest);
      if (!latestMessage) return;
      this.publishMessage(key, latest, latestMessage);
    }, this.messageCoalesceMs);

    this.messageTimers.set(key, timer);
  }

  private publishMessage(
    key: string,
    latest: ProviderEvent,
    message: Message,
  ): void {
    const previous = this.liveMessages.get(key);
    const sessionRef = latest.sessionRef ?? message.sessionRef;
    if (previous && message.streaming === true) {
      const plan = planMessageDelta(previous, message);
      if (plan.kind === "unchanged") return;
      if (plan.kind === "delta") {
        this.rememberLiveMessage(key, message);
        void this.eventBus
          .publish("message.delta", plan.delta, { sessionRef })
          .catch((error) => {
            this.logger.warn("Failed to publish message delta", {
              sessionRef,
              messageID: message.id,
              error: error instanceof Error ? error.message : String(error),
            });
          });
        return;
      }
    }

    const type =
      latest.type === "message.created" && !previous
        ? "message.created"
        : "message.updated";
    if (message.streaming === true) {
      this.rememberLiveMessage(key, message);
    } else {
      this.liveMessages.delete(key);
    }
    void this.eventBus
      .publish(type, { message }, { sessionRef })
      .catch((error) => {
        this.logger.warn("Failed to publish message update", {
          sessionRef,
          messageID: message.id,
          error: error instanceof Error ? error.message : String(error),
        });
      });
  }

  private rememberLiveMessage(key: string, message: Message): void {
    this.liveMessages.delete(key);
    this.liveMessages.set(key, message);
    while (this.liveMessages.size > 500) {
      const oldest = this.liveMessages.keys().next().value;
      if (!oldest) break;
      this.liveMessages.delete(oldest);
    }
  }

  private publishSessionUpdated(event: ProviderEvent): void {
    const sessionRef = event.sessionRef;
    if (!sessionRef) return;
    // Message parts arrive many times a second; only session-level changes
    // need to invalidate the cached session list and attention scan.
    this.scheduleInvalidate();
    const providerID = sessionRef.slice(0, sessionRef.indexOf(":"));
    this.pendingSessionEvents.set(sessionRef, event);
    // Same bounded-window rule as message updates: keep the first timer and
    // publish the latest event when it fires.
    if (this.timers.has(sessionRef)) return;

    const timer = setTimeout(() => {
      this.timers.delete(sessionRef);
      const latest = this.pendingSessionEvents.get(sessionRef);
      this.pendingSessionEvents.delete(sessionRef);
      if (!latest) return;
      const data = latest.data;
      void this.eventBus
        .publish(
          "session.updated",
          {
            providerID,
            eventType:
              data && typeof data === "object" && "eventType" in data
                ? (data as { eventType?: unknown }).eventType
                : latest.type,
          },
          { sessionRef },
        )
        .catch((error) => {
          this.logger.warn("Failed to publish provider update", {
            providerID,
            sessionRef,
            error: error instanceof Error ? error.message : String(error),
          });
        });
    }, this.coalesceMs);

    this.timers.set(sessionRef, timer);
  }
}

function messageFromProviderEvent(event: ProviderEvent): Message | undefined {
  if (!event.data || typeof event.data !== "object") return undefined;
  const message = (event.data as { message?: unknown }).message;
  return message && typeof message === "object" ? (message as Message) : undefined;
}
