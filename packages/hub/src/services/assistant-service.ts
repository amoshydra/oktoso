import { randomUUID } from "node:crypto";
import { isAbsolute } from "node:path";
import type {
  AssistantAction,
  AssistantActionDecision,
  AssistantActionKind,
  AssistantAnswer,
  AssistantContext,
  AssistantEvent,
  AssistantMessageInput,
  AssistantRun,
  AssistantRunAccepted,
  AssistantModels,
  AssistantScope,
  AssistantSource,
  AssistantStatus,
  AssistantStep,
  AssistantStepKind,
  AssistantThread,
  AssistantThreadDetail,
  AssistantThreadInput,
  AssistantThreadPage,
  AssistantTurn,
  Attention,
  Message,
  MessagePage,
  QuestionPrompt,
  SearchResult,
  Session,
} from "@amoshydra/oktoso-contracts";
import type { StateStore } from "@amoshydra/oktoso-storage";
import type { Logger } from "../lib/logger";
import { badRequest, conflict, notFound } from "../domain/errors";
import { capActivity, RunTrace, type StepSink } from "./activity";
import type { AttentionService } from "./attention-service";
import type { HandoffService } from "./handoff-service";
import type { QuestionService } from "./question-service";
import type { SessionActions } from "./session-actions";
import type { SessionService } from "./session-service";
import type { SearchService } from "./search-service";
import { redactMcpTokens, type McpTokenService } from "../mcp/tokens";
import {
  ACCEPTED_TTL_MS,
  ACTION_TOOL,
  ACTION_TTL_MS,
  GLOBAL_ACTION_TOOL,
  addUsage,
  asksForGlobalSearch,
  ASSISTANT_TOKEN_TOOLS,
  clamp,
  clipHeadTail,
  clipText,
  CONTEXT_SEARCH_HITS,
  dedupeSessions,
  DEEP_HISTORY_BUDGET_MS,
  DEEP_HISTORY_PAGES,
  deepBudget,
  deepNote,
  defaultSummary,
  describeError,
  describeInput,
  describeOutput,
  describeSession,
  digestMessages,
  duration,
  hashPayload,
  HISTORY_PAGE_TIMEOUT_MS,
  HISTORY_SCAN_LIMIT,
  HISTORY_TTL_MS,
  isRetryableModelError,
  isRetryableStatus,
  lastTurnOf,
  matchesRef,
  MAX_CALLS_PER_ROUND,
  MAX_RUNS,
  MAX_SEARCH_CANDIDATES,
  MAX_THREADS,
  MAX_TOOL_RESULT_CHARS,
  MAX_TOOL_RESULTS_TOTAL,
  MAX_TOOL_ROUNDS,
  MAX_TOOL_SESSIONS,
  MAX_TRANSCRIPT_CHARS,
  MAX_TRANSCRIPT_PAGES,
  MAX_TURNS,
  meaningfulQuery,
  modelErrorDetail,
  ModelHttpError,
  MODEL_ATTEMPTS,
  MODEL_RETRY_DELAY_MS,
  MODEL_RETRY_MAX_DELAY_MS,
  newestCompaction,
  numberArg,
  orderSearchHits,
  parseToolArguments,
  queueBusyMessage,
  redact,
  renderContext,
  renderGlobalContext,
  renderIssuedToken,
  renderMessageParts,
  renderProjectContext,
  renderPrompt,
  RUN_RETENTION_MS,
  SEARCH_PAGE_LIMIT,
  sessionRefsIn,
  sourceFromSearchHit,
  stamp,
  stringArg,
  summarizeTool,
  TIMED_OUT,
  toolOutputText,
  TOOL_TRANSCRIPT_LIMIT,
  TRANSCRIPT_BUDGET_MS,
  transcriptWindow,
  trimSlash,
  truncate,
  within,
  zCreateMcpTokenTool,
  zRevealMcpTokenTool,
  type AssistantPrompt,
  type CachedHistory,
  type DeepBudget,
  type DeepStep,
  type HistorySnapshot,
  type HistorySummary,
  type PendingHistoryScan,
  type SessionDigest,
  type Transcript,
} from "./assistant-context";
export { renderContext, type AssistantPrompt };

/**
 * Model settings for the hub agent. Falls back to the reply endpoint/model when
 * the operator did not configure a dedicated one.
 */
export interface AssistantAgentSettings {
  enabled: boolean;
  baseUrl: string;
  model: string;
  timeoutMs: number;
  maxContextMessages: number;
  /** Writes are opt-in per hub. Read-only is the default. */
  allowWrite?: boolean;
  /** Bearer key for a gateway that requires one. */
  apiKey?: string;
  /** Reply settings, used when the agent block leaves a field empty. */
  fallback?: { baseUrl: string; model: string };
}

export interface AssistantAuditEntry {
  time: string;
  threadId: string;
  turnId: string;
  actionId: string;
  kind: AssistantActionKind;
  sessionRef: string;
  event: "proposed" | "confirmed" | "cancelled" | "failed" | "expired";
  ok: boolean;
  error?: string;
  durationMs?: number;
  /** Confirmed payload only: proves what was sent without storing it. */
  payloadHash?: string;
  payloadLength?: number;
  model?: string;
}

export interface AssistantServiceOptions {
  store: StateStore;
  sessions: SessionService;
  actions: SessionActions;
  attention: AttentionService;
  questions: QuestionService;
  /** Optional: transcript search over the cache, used by project/global. */
  search?: SearchService;
  /** Cross-session handoffs the assistant can draft and send. */
  handoffs?: HandoffService;
  /** Short-lived MCP credentials the owner can issue from the global chat. */
  mcpTokens?: McpTokenService;
  logger: Logger;
  /** A getter so a settings save applies to the next run without a restart. */
  settings: AssistantAgentSettings | (() => AssistantAgentSettings);
  now?: () => number;
  fetchImpl?: typeof fetch;
  audit?: (entry: AssistantAuditEntry) => void | Promise<void>;
}

/** The hub may run on POSIX while the provider directory is on Windows. */
function isAbsoluteDirectory(value: string): boolean {
  return (
    isAbsolute(value) ||
    /^[A-Za-z]:[\\/]/.test(value) ||
    value.startsWith("\\\\")
  );
}

interface ToolCall {
  id?: string;
  name: string;
  arguments: string;
}

interface ChatToolCall {
  id: string;
  type: "function";
  function: { name: string; arguments: string };
}

interface ChatMessage {
  role: "system" | "user" | "assistant" | "tool";
  content: string | null;
  tool_calls?: ChatToolCall[];
  tool_call_id?: string;
}

interface ChatToolDefinition {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

interface ToolRun {
  output: string;
  label: string;
  detail?: string;
  metrics?: Record<string, string | number>;
  /** Turns the model actually saw, for the evidence line. */
  reads?: Array<{ ref: string; turn: number }>;
  /** Messages the tool found, for clickable answer references. */
  sources?: AssistantSource[];
}

interface AssistantTools {
  definitions: ChatToolDefinition[];
  run(name: string, argumentsJson: string): Promise<ToolRun>;
  byName(name: string): boolean;
}

interface RunRecord {
  run: AssistantRun;
  events: AssistantEvent[];
  listeners: Set<(event: AssistantEvent) => void>;
  controller: AbortController;
}

/**
 * Hub-owned assistant threads, session scope.
 *
 * M1 answers read-only from injected context. M2 adds exactly one write shape:
 * the model proposes an action, the hub stores it on the turn, and nothing is
 * sent until a human confirms it in the thread.
 */
export class AssistantService {
  private readonly runs = new Map<string, RunRecord>();
  /** A synchronous guard: the async checks below can both pass otherwise. */
  private readonly starting = new Set<string>();
  /** Duplicate POST protection for retried submits. */
  private readonly accepted = new Map<
    string,
    { value: AssistantRunAccepted; at: number }
  >();
  /** Newest provider compaction per session; negative results are cached too. */
  private readonly history = new Map<string, CachedHistory>();
  /** A wide read that is still in flight, shared by every ask for a session. */
  private readonly historyScans = new Map<string, PendingHistoryScan>();
  /** A deep scan runs once per session per process. */
  private readonly deepScanned = new Set<string>();
  private readonly now: () => number;
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly options: AssistantServiceOptions) {
    this.now = options.now ?? (() => Date.now());
    this.fetchImpl = options.fetchImpl ?? fetch;
  }

  /**
   * Called once at startup. A decision interrupted by a restart stayed
   * `deciding` with no one to finish it; mark it failed so the thread is not
   * silently locked.
   */
  async init(): Promise<void> {
    const stale = this.options.store
      .getState()
      .assistantThreads.flatMap((thread) =>
        thread.turns.filter((turn) => turn.action?.status === "deciding"),
      );
    if (stale.length > 0) {
      await this.options.store.update((state) => {
        for (const thread of state.assistantThreads) {
          for (const turn of thread.turns) {
            if (turn.action?.status !== "deciding") continue;
            turn.action = {
              ...turn.action,
              status: "failed",
              error: "The hub restarted while this decision was running",
              decidedAt: this.now(),
            };
          }
        }
      });
    }
    await this.expireStaleActions();
    await this.markInterruptedRuns();
  }

  /**
   * One-time reconstruction for turns written before the as-of stamp existed.
   * The session's last activity at answer time is not stored anywhere, so take
   * the newest provider message at or before the answer. That is the strongest
   * honest bound; when the provider cannot answer, leave the turn unstamped
   * and try again next boot.
   */
  async backfillAsOf(): Promise<number> {
    const threads = this.options.store
      .getState()
      .assistantThreads.filter(
        (thread) =>
          thread.scope.kind === "session" &&
          thread.turns.some(
            (turn) => turn.role === "assistant" && !turn.context?.asOf,
          ),
      );
    let updated = 0;
    for (const thread of threads) {
      if (thread.scope.kind !== "session") continue;
      let page;
      try {
        page = await this.options.sessions.messages(thread.scope.sessionRef, {
          limit: 200,
          order: "desc",
        });
      } catch (error) {
        this.options.logger.warn("assistant as-of backfill skipped", {
          sessionRef: thread.scope.sessionRef,
          error: error instanceof Error ? error.message : String(error),
        });
        continue;
      }
      // Newest first: the first message at or before the answer is the one the
      // session had last written when the answer was assembled.
      const resolved = new Map<string, number>();
      for (const turn of thread.turns) {
        if (turn.role !== "assistant" || turn.context?.asOf) continue;
        const last = page.data.find(
          (message) => message.createdAt <= turn.createdAt,
        );
        resolved.set(turn.id, last?.createdAt ?? turn.createdAt);
      }
      if (resolved.size === 0) continue;
      await this.options.store.update((state) => {
        const target = state.assistantThreads.find(
          (entry) => entry.id === thread.id,
        );
        if (!target) return;
        for (const turn of target.turns) {
          const asOf = resolved.get(turn.id);
          if (asOf === undefined) continue;
          turn.context = { ...(turn.context ?? {}), asOf };
          updated += 1;
        }
      });
    }
    if (updated > 0) {
      this.options.logger.info("assistant as-of backfill complete", { updated });
    }
    return updated;
  }

  /** Pending actions older than a day are closed instead of blocking a thread. */
  async expireStaleActions(): Promise<void> {
    const now = this.now();
    const stale: Array<{
      threadId: string;
      turnId: string;
      action: AssistantAction;
    }> = [];
    for (const thread of this.options.store.getState().assistantThreads) {
      for (const turn of thread.turns) {
        if (
          turn.action?.status === "pending" &&
          now - turn.action.createdAt > ACTION_TTL_MS
        ) {
          stale.push({ threadId: thread.id, turnId: turn.id, action: turn.action });
        }
      }
    }
    if (stale.length === 0) return;
    const ids = new Set(stale.map((entry) => entry.turnId));
    await this.options.store.update((state) => {
      for (const thread of state.assistantThreads) {
        for (const turn of thread.turns) {
          if (!ids.has(turn.id) || turn.action?.status !== "pending") continue;
          turn.action = {
            ...turn.action,
            status: "expired",
            decidedAt: now,
            error: "This action expired before it was confirmed.",
          };
        }
      }
    });
    for (const entry of stale) {
      this.audit(entry.threadId, entry.turnId, entry.action, "expired", false);
    }
  }

  /**
   * A run lives in memory. After a restart, a thread that ends on a user turn
   * has a question with no answer; say so instead of showing a silent gap.
   */
  private async markInterruptedRuns(): Promise<void> {
    const interrupted = this.options.store
      .getState()
      .assistantThreads.filter(
        (thread) => thread.turns[thread.turns.length - 1]?.role === "user",
      );
    if (interrupted.length === 0) return;
    const now = this.now();
    await this.options.store.update((state) => {
      for (const thread of state.assistantThreads) {
        const last = thread.turns[thread.turns.length - 1];
        if (last?.role !== "user") continue;
        thread.turns.push({
          id: `atn_${randomUUID()}`,
          threadId: thread.id,
          role: "assistant",
          text: "",
          error: "The answer was interrupted by a hub restart.",
          createdAt: now,
        });
        thread.updatedAt = now;
        thread.messageCount = thread.turns.length;
      }
    });
  }

  async setThreadModel(
    id: string,
    model: string | null,
  ): Promise<AssistantThread> {
    this.findThread(id);
    const trimmed = model?.trim() || undefined;
    const updated = await this.options.store.update((state) => {
      const target = state.assistantThreads.find((entry) => entry.id === id);
      if (!target) return;
      target.model = trimmed;
      target.updatedAt = this.now();
    });
    const thread = updated.assistantThreads.find((entry) => entry.id === id);
    if (!thread) throw notFound("Thread not found");
    return toThread(thread);
  }

  async listModels(): Promise<AssistantModels> {
    const baseUrl = this.baseUrl();
    const current = this.model();
    if (!baseUrl) return { data: current ? [current] : [], current, baseUrl };
    try {
      const response = await this.fetchImpl(`${trimSlash(baseUrl)}/models`, {
        headers: {
          Accept: "application/json",
          ...(this.apiKey() ? { Authorization: `Bearer ${this.apiKey()}` } : {}),
        },
        signal: AbortSignal.timeout(8_000),
      });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const payload = (await response.json()) as { data?: Array<{ id?: unknown }> };
      const data = Array.isArray(payload.data)
        ? payload.data
            .map((entry) => (typeof entry.id === "string" ? entry.id : undefined))
            .filter((id): id is string => Boolean(id))
        : [];
      return {
        data: data.length > 0 ? data : current ? [current] : [],
        current,
        baseUrl,
      };
    } catch {
      return { data: current ? [current] : [], current, baseUrl };
    }
  }

  private agent(): AssistantAgentSettings {
    const settings = this.options.settings;
    return typeof settings === "function" ? settings() : settings;
  }

  status(): AssistantStatus {
    return {
      enabled: this.ready(),
      model: this.model(),
      readOnly: !this.writesEnabled(),
      canWrite: this.writesEnabled(),
      maxContextMessages: this.agent().maxContextMessages,
    };
  }

  async createThread(input: AssistantThreadInput): Promise<AssistantThread> {
    this.assertReady();
    const existing = this.options.store
      .getState()
      .assistantThreads.find((thread) => sameScope(thread.scope, input.scope));
    if (existing) return toThread(existing);

    const now = this.now();
    let title = input.title?.trim();
    if (!title) title = await this.defaultTitle(input.scope);

    const thread = {
      id: `ath_${randomUUID()}`,
      scope: input.scope,
      title,
      createdAt: now,
      updatedAt: now,
      messageCount: 0,
      turns: [],
    };

    await this.options.store.update((state) => {
      state.assistantThreads.unshift(thread);
      if (state.assistantThreads.length <= MAX_THREADS) return;
      // Evict the least recently used, never a thread that is waiting on a
      // human decision. Locked threads may push the store slightly over the
      // cap; a stranded card is worse than a few extra turns.
      const sorted = [...state.assistantThreads].sort(
        (left, right) => right.updatedAt - left.updatedAt,
      );
      const locked = sorted.filter(hasOpenAction);
      const rest = sorted.filter((entry) => !hasOpenAction(entry));
      const room = Math.max(0, MAX_THREADS - locked.length);
      state.assistantThreads = [...locked, ...rest.slice(0, room)];
    });
    return toThread(thread);
  }

  listThreads(filter: { sessionRef?: string } = {}): AssistantThreadPage {
    const threads = this.options.store
      .getState()
      .assistantThreads.filter(
        (thread) =>
          !filter.sessionRef ||
          (thread.scope.kind === "session" &&
            thread.scope.sessionRef === filter.sessionRef),
      )
      .sort((left, right) => right.updatedAt - left.updatedAt)
      .map(toThread);
    return { data: threads };
  }

  getThread(id: string): AssistantThreadDetail {
    const thread = this.findThread(id);
    return { thread: toThread(thread), turns: thread.turns };
  }

  async deleteThread(id: string): Promise<void> {
    const thread = this.findThread(id);
    for (const run of this.runs.values()) {
      if (run.run.threadId === thread.id && run.run.state === "running") {
        run.controller.abort();
      }
    }
    await this.options.store.update((state) => {
      state.assistantThreads = state.assistantThreads.filter(
        (entry) => entry.id !== id,
      );
    });
  }

  /**
   * Append the user turn and start the run. The run outlives this call: the
   * client connects to the event stream (or reconnects) independently.
   */
  async postMessage(
    threadId: string,
    input: AssistantMessageInput,
    options: { owner?: boolean } = {},
  ): Promise<AssistantRunAccepted> {
    this.assertReady();
    await this.expireStaleActions();
    const key = input.idempotencyKey
      ? `${threadId}:${input.idempotencyKey}`
      : undefined;
    if (key) {
      const cached = this.accepted.get(key);
      if (cached && this.now() - cached.at < ACCEPTED_TTL_MS) {
        return cached.value;
      }
      if (cached) this.accepted.delete(key);
    }
    if (this.starting.has(threadId)) {
      throw conflict("A message is already starting for this thread");
    }
    this.starting.add(threadId);
    try {
      return await this.startRun(threadId, input, key, options.owner === true);
    } finally {
      this.starting.delete(threadId);
    }
  }

  private async startRun(
    threadId: string,
    input: AssistantMessageInput,
    key?: string,
    owner = false,
  ): Promise<AssistantRunAccepted> {
    const thread = this.findThread(threadId);
    const locked = thread.turns.find(
      (turn) =>
        turn.action?.status === "pending" ||
        turn.action?.status === "deciding",
    );
    if (locked) {
      throw conflict("Decide the pending action first", { turnId: locked.id });
    }
    const running = [...this.runs.values()].find(
      (record) => record.run.threadId === threadId && record.run.state === "running",
    );
    if (running) {
      throw conflict("This thread already has a running answer", {
        runId: running.run.id,
      });
    }

    const now = this.now();
    const turn: AssistantTurn = {
      id: `atn_${randomUUID()}`,
      threadId,
      role: "user",
      text: input.text,
      createdAt: now,
    };
    const updated = await this.options.store.update((state) => {
      const target = state.assistantThreads.find((entry) => entry.id === threadId);
      if (!target) return;
      target.turns.push(turn);
      trimTurns(target);
      target.updatedAt = now;
      target.messageCount = target.turns.length;
    });
    const current = updated.assistantThreads.find((entry) => entry.id === threadId);
    if (!current) throw notFound("Thread not found");

    const run: AssistantRun = {
      id: `arn_${randomUUID()}`,
      threadId,
      state: "running",
      startedAt: now,
      model: thread.model?.trim() || this.model(),
    };
    const record: RunRecord = {
      run,
      events: [],
      listeners: new Set(),
      controller: new AbortController(),
    };
    this.runs.set(run.id, record);
    this.pruneRuns();

    void this.execute(record, current.scope, turn.text, owner);

    const accepted: AssistantRunAccepted = {
      run,
      thread: toThread(current),
      turn,
    };
    if (key) {
      this.accepted.set(key, { value: accepted, at: this.now() });
      if (this.accepted.size > 100) {
        const oldest = this.accepted.keys().next().value;
        if (oldest) this.accepted.delete(oldest);
      }
    }
    return accepted;
  }

  stop(runId: string): AssistantRun {
    const record = this.runs.get(runId);
    if (!record) throw notFound("Run not found");
    if (record.run.state === "running") record.controller.abort();
    // Abort is asynchronous: report the state the record is in now.
    return { ...record.run };
  }

  getRun(runId: string): AssistantRun | undefined {
    return this.runs.get(runId)?.run;
  }

  /**
   * Confirm or cancel the action on one turn. This is the only path that
   * writes to a provider, and it is always human-initiated.
   */
  async decide(
    threadId: string,
    turnId: string,
    input: AssistantActionDecision,
  ): Promise<AssistantTurn> {
    await this.expireStaleActions();
    const thread = this.findThread(threadId);
    const turn = thread.turns.find((entry) => entry.id === turnId);
    if (!turn?.action) throw notFound("Action not found");

    // Cancelling needs no GPU, no model, and no provider: it must always work,
    // even after an operator turns writes off. Only confirming is gated.
    if (input.decision === "cancel") {
      const saved = await this.transition(threadId, turnId, "cancelled", (action) => ({
        ...action,
        decidedAt: this.now(),
      }));
      this.audit(threadId, turnId, saved.action!, "cancelled", true);
      return saved;
    }

    if (!this.writesEnabled()) {
      throw conflict("Writes are disabled for the hub assistant");
    }

    const text = input.text?.trim();
    const reason = input.reason?.trim();
    const evidence = input.evidence?.trim();
    const title = input.title?.trim();
    const prompt = input.prompt?.trim();
    // Reserve the action first: two devices can otherwise both pass the
    // pending check and one can report Cancelled for a message that was sent.
    const reserved = await this.transition(threadId, turnId, "deciding", (action) => ({
      ...action,
      ...(text && (action.kind === "send" || action.kind === "handoff")
        ? { text }
        : {}),
      ...(prompt !== undefined && action.kind === "create"
        ? { text: prompt || undefined }
        : {}),
      ...(title && action.kind === "create" ? { title } : {}),
      ...(reason !== undefined && action.kind === "handoff"
        ? { reason: reason || undefined }
        : {}),
      ...(evidence !== undefined && action.kind === "handoff"
        ? { evidence: evidence || undefined }
        : {}),
    }));
    const action = reserved.action!;
    const started = Date.now();
    const payloadHash = hashPayload(action);
    const payloadLength = (action.text ?? "").length;
    try {
      const result = await this.executeAction(action);
      const done = await this.finishDecision(threadId, turnId, {
        status: "done",
        decidedAt: this.now(),
        ...(result ?? {}),
      });
      this.audit(threadId, turnId, done.action!, "confirmed", true, Date.now() - started, {
        payloadHash,
        payloadLength,
      });
      return done;
    } catch (error) {
      const message = describeError(error);
      const details =
        error && typeof error === "object" && "details" in error
          ? (error as { details?: { ref?: unknown } }).details
          : undefined;
      const createdRef =
        typeof details?.ref === "string" ? details.ref : undefined;
      const failed = await this.finishDecision(threadId, turnId, {
        status: "failed",
        error: message,
        ...(createdRef ? { sessionRef: createdRef } : {}),
        decidedAt: this.now(),
      });
      this.audit(
        threadId,
        turnId,
        failed.action!,
        "failed",
        false,
        Date.now() - started,
        { error: message, payloadHash, payloadLength },
      );
      return failed;
    }
  }

  /**
   * Compare-and-set the action status. `from` is always `pending`; the mutator
   * runs only when the stored action is still pending, so a second caller gets
   * a 409 instead of a second send.
   */
  private async transition(
    threadId: string,
    turnId: string,
    to: "deciding" | "cancelled",
    mutate: (action: AssistantAction) => AssistantAction,
  ): Promise<AssistantTurn> {
    let moved = false;
    const updated = await this.options.store.update((state) => {
      const target = state.assistantThreads.find((entry) => entry.id === threadId);
      const turn = target?.turns.find((entry) => entry.id === turnId);
      if (!turn?.action) return;
      if (turn.action.status !== "pending") return;
      turn.action = { ...mutate(turn.action), status: to };
      moved = true;
      target!.updatedAt = this.now();
    });
    if (!moved) {
      const current = updated.assistantThreads
        .find((entry) => entry.id === threadId)
        ?.turns.find((entry) => entry.id === turnId);
      if (!current?.action) throw notFound("Action not found");
      throw conflict("This action is no longer pending", {
        status: current.action.status,
      });
    }
    const turn = updated.assistantThreads
      .find((entry) => entry.id === threadId)
      ?.turns.find((entry) => entry.id === turnId);
    if (!turn) throw notFound("Action not found");
    return turn;
  }

  /** Complete a reserved (`deciding`) action. */
  private async finishDecision(
    threadId: string,
    turnId: string,
    patch: Partial<AssistantAction> & {
      status: "done" | "failed";
      decidedAt: number;
    },
  ): Promise<AssistantTurn> {
    const updated = await this.options.store.update((state) => {
      const target = state.assistantThreads.find((entry) => entry.id === threadId);
      const turn = target?.turns.find((entry) => entry.id === turnId);
      if (!turn?.action) return;
      turn.action = { ...turn.action, ...patch };
      target!.updatedAt = this.now();
    });
    const turn = updated.assistantThreads
      .find((entry) => entry.id === threadId)
      ?.turns.find((entry) => entry.id === turnId);
    if (!turn) throw notFound("Action not found");
    return turn;
  }

  private async executeAction(
    action: AssistantAction,
  ): Promise<
    Partial<
      Pick<
        AssistantAction,
        "handoffID" | "receiptQueuedAt" | "sessionRef" | "sessionTitle"
      >
    > | void
  > {
    switch (action.kind) {
      case "create": {
        const title = action.title?.trim();
        if (!title) throw new Error("The proposed session title is empty");
        if (!action.providerID) throw new Error("The provider is missing");
        if (!action.directory || !isAbsoluteDirectory(action.directory)) {
          throw new Error("The proposed directory is not absolute");
        }
        const created = await this.options.sessions.create({
          providerID: action.providerID,
          title,
          directory: action.directory,
          ...(action.agent ? { agent: action.agent } : {}),
          ...(action.model ? { model: action.model } : {}),
          ...(action.text ? { text: action.text } : {}),
        });
        return {
          sessionRef: created.ref,
          sessionTitle: created.title,
        };
      }
      case "send": {
        const text = action.text?.trim();
        if (!text) throw new Error("The proposed message is empty");
        await this.options.actions.send(
          action.sessionRef,
          { text },
          `assistant:${action.id}`,
        );
        return;
      }
      case "handoff": {
        const text = action.text?.trim();
        if (!text) throw new Error("The proposed handoff is empty");
        if (!action.targetRef) throw new Error("The handoff target is missing");
        const handoffs = this.options.handoffs;
        if (!handoffs) throw new Error("Handoffs are not available");
        const handoff = await handoffs.propose({
          sourceRef: action.sessionRef,
          targetRef: action.targetRef,
          message: text,
          ...(action.reason ? { reason: action.reason } : {}),
          ...(action.evidence ? { evidence: action.evidence } : {}),
        });
        const sent = await handoffs.approve(handoff.id);
        if (sent.status !== "sent") {
          throw new Error(
            sent.error ?? "The target session did not accept the handoff",
          );
        }
        return {
          handoffID: sent.id,
          ...(sent.receiptQueuedAt
            ? { receiptQueuedAt: sent.receiptQueuedAt }
            : {}),
        };
      }
      case "answer": {
        const answers = action.answers ?? [];
        if (answers.length === 0) throw new Error("No answer was chosen");
        await this.options.actions.send(
          action.sessionRef,
          {
            text:
              action.text?.trim() ||
              answers.map((answer) => answer.text ?? answer.label).join(" / "),
            answers: answers.map((answer) => ({
              questionId: answer.questionId,
              messageId: answer.messageId,
              revision: answer.revision,
              choiceId: answer.choiceId,
              source: "choice" as const,
            })),
          },
          `assistant:${action.id}`,
        );
        return;
      }
      case "interrupt": {
        await this.options.sessions.interrupt(action.sessionRef);
        return;
      }
    }
  }

  private async saveAction(
    threadId: string,
    turnId: string,
    action: AssistantAction,
  ): Promise<AssistantTurn> {
    const updated = await this.options.store.update((state) => {
      const target = state.assistantThreads.find((entry) => entry.id === threadId);
      const turn = target?.turns.find((entry) => entry.id === turnId);
      if (!target || !turn) return;
      turn.action = action;
      target.updatedAt = this.now();
    });
    const turn = updated.assistantThreads
      .find((entry) => entry.id === threadId)
      ?.turns.find((entry) => entry.id === turnId);
    if (!turn) throw notFound("Action not found");
    return turn;
  }

  /**
   * Replay the run from `since` and follow it live. Returns an unsubscribe
   * function, or undefined when the run is unknown.
   */
  subscribe(
    runId: string,
    since: number,
    listener: (event: AssistantEvent) => void,
  ): (() => void) | undefined {
    const record = this.runs.get(runId);
    if (!record) return undefined;
    // A reconnect that asks past the end of a finished run must still see the
    // terminal event, or its stream parks on heartbeats forever.
    const start = Math.min(
      Math.max(0, since),
      Math.max(0, record.events.length - 1),
    );
    for (const event of record.events.slice(start)) {
      listener(event);
    }
    if (record.run.state !== "running") return () => undefined;
    record.listeners.add(listener);
    return () => record.listeners.delete(listener);
  }

  // --- run execution -------------------------------------------------------

  private async execute(
    record: RunRecord,
    scope: AssistantScope,
    question: string,
    owner: boolean,
  ): Promise<void> {
    const { logger } = this.options;
    const thread = this.findThread(record.run.threadId);
    const model = thread.model?.trim() || this.model();
    const trace = new RunTrace({
      now: () => this.now(),
      emit: (step) => this.emit(record, { type: "step", step }),
    });
    const sink: StepSink = trace;

    let text = "";
    let usage: AssistantTurn["usage"];
    const sources = new Map<string, AssistantSource>();
    const addSource = (source: AssistantSource) => {
      const key = `${source.ref}:${source.messageID ?? source.createdAt ?? source.title}`;
      if (sources.has(key) || sources.size >= 8) return;
      sources.set(key, source);
    };
    let built:
      | {
          text: string;
          context: AssistantContext;
          targets: Map<string, string>;
          tools?: AssistantTools;
          sources?: AssistantSource[];
          transcriptTurns?: number;
        }
      | undefined;
    try {
      built = await this.buildContext(scope, question, sink, model, owner);
      for (const source of built.sources ?? []) addSource(source);
      const canPropose = this.writesEnabled();
      const history = thread.turns
        .slice(0, -1)
        // A failed attempt leaves an empty assistant turn. Replaying it tells
        // the next model nothing and wastes the small history window.
        .filter((turn) => turn.text.trim().length > 0 && !turn.error)
        .slice(-6)
        .map(
          (turn) =>
            `${turn.role.toUpperCase()}: ${redactMcpTokens(turn.text).slice(0, 400)}`,
        );
      const tools = built.tools;
      const tokenAvailable = Boolean(this.options.mcpTokens);
      const tokenAdmin =
        owner && scope.kind === "global" && tokenAvailable;
      const tokenDenied = tokenAvailable && !tokenAdmin;
      const prompt = renderPrompt(
        redactMcpTokens(built.text),
        question,
        history,
        canPropose,
        scope,
        Boolean(tools),
        tokenAdmin,
        tokenDenied,
      );
      const actionTools: ChatToolDefinition[] = canPropose
        ? [
            {
              type: "function",
              function:
                scope.kind === "global" ? GLOBAL_ACTION_TOOL : ACTION_TOOL,
            },
          ]
        : [];
      const conversation: ChatMessage[] = [
        { role: "system", content: prompt.system },
        { role: "user", content: prompt.user },
      ];
      const modelStep = sink.begin("model", "Model", model);
      const readTurns = new Set<string>();
      let toolCalls = 0;
      let toolChars = 0;
      let exhausted = false;
      let call: ToolCall | undefined;
      let rounds = 0;

      while (rounds < MAX_TOOL_ROUNDS) {
        // The last round (or a spent result budget) closes the tools and asks
        // for the answer, so a loop can never end without prose.
        const finalRound =
          !tools || exhausted || rounds === MAX_TOOL_ROUNDS - 1;
        if (tools && finalRound) {
          conversation.push({
            role: "user",
            content:
              "Stop reading. Answer now from the evidence you have, and name anything still missing.",
          });
        }
        const available = !tools || finalRound
          ? actionTools
          : [...tools.definitions, ...actionTools];
        const result = await this.chatRoundWithRetry(
          conversation,
          record,
          available,
          (delta) => {
            text += delta;
            this.emit(record, { type: "delta", text: delta });
          },
          model,
        );
        usage = addUsage(usage, result.usage);
        rounds += 1;
        if (result.calls.length === 0) break;

        const actionCall = result.calls.find(
          (entry) => entry.name === ACTION_TOOL.name,
        );
        if (actionCall && canPropose) {
          call = actionCall;
          break;
        }
        if (!tools) break;

        conversation.push({
          role: "assistant",
          content: result.text || null,
          tool_calls: result.calls.map((entry, index) => ({
            id: entry.id ?? `call_${rounds}_${index}`,
            type: "function",
            function: { name: entry.name, arguments: entry.arguments },
          })),
        });

        let executed = 0;
        for (const entry of result.calls) {
          const id = entry.id ?? `call_${rounds}_${executed}`;
          if (executed >= MAX_CALLS_PER_ROUND) {
            conversation.push({
              role: "tool",
              tool_call_id: id,
              content: "skipped: the per-round tool limit is reached",
            });
            continue;
          }
          if (!tools.byName(entry.name)) {
            conversation.push({
              role: "tool",
              tool_call_id: id,
              content: `unknown tool ${entry.name}`,
            });
            continue;
          }
          const started = this.now();
          const outcome = await tools.run(entry.name, entry.arguments);
          for (const source of outcome.sources ?? []) addSource(source);
          executed += 1;
          toolCalls += 1;
          toolChars += outcome.output.length;
          for (const read of outcome.reads ?? []) {
            readTurns.add(`${read.ref}:${read.turn}`);
          }
          sink.done(
            "tool",
            outcome.label,
            outcome.detail,
            this.now() - started,
            outcome.metrics,
          );
          conversation.push({
            role: "tool",
            tool_call_id: id,
            content: truncate(outcome.output, MAX_TOOL_RESULT_CHARS),
          });
        }
        if (toolChars >= MAX_TOOL_RESULTS_TOTAL) exhausted = true;
      }

      sink.finish(
        modelStep,
        usage
          ? `${model} · ${usage.promptTokens} in / ${usage.completionTokens} out`
          : model,
        usage
          ? {
              promptTokens: usage.promptTokens,
              completionTokens: usage.completionTokens,
            }
          : undefined,
      );
      // A provider may end the stream cleanly on abort; a stop still wins.
      if (record.controller.signal.aborted) {
        throw new DOMException("The run was stopped", "AbortError");
      }

      const threadId = record.run.threadId;
      if (tools) {
        built.context.messages = readTurns.size;
        built.context.toolCalls = toolCalls;
      }
      if (call) {
        sink.done(
          "tool",
          call.name,
          canPropose ? truncate(call.arguments, 140) : "ignored · writes off",
          undefined,
          { action: call.name, bytes: call.arguments.length },
        );
      }
      if (!text.trim() && !call) {
        text = "I could not finish reading the session. Ask again, or name the turn you mean.";
      }
      if (call && canPropose) {
        const turn = await this.appendActionTurn(
          threadId,
          text,
          call,
          scope,
          built.targets,
          usage,
          built.context,
          trace.items(),
          model,
          [...sources.values()],
        );
        if (turn.action?.status === "pending") {
          this.finishAction(record, turn);
          return;
        }
        this.finish(record, "done", { turn });
        return;
      }

      const turn = await this.appendAnswer(
        threadId,
        text,
        usage,
        undefined,
        built.context,
        trace.items(),
        model,
        [...sources.values()],
      );
      this.finish(record, "done", { turn });
    } catch (error) {
      const message = describeError(error);
      const stopped =
        record.controller.signal.aborted ||
        (error instanceof Error && error.name === "AbortError");
      const state = stopped ? "stopped" : "error";
      if (!stopped) {
        logger.warn("assistant run failed", { runId: record.run.id, error: message });
      }
      trace.settle(stopped ? "cancelled" : "error", message);
      const turn = await this.appendAnswer(
        record.run.threadId,
        text,
        usage,
        message,
        built?.context,
        trace.items(),
        model,
        [...sources.values()],
      );
      this.finish(record, state, { turn, message });
    }
  }

  /**
   * One model round with a single retry for a cold or transient gateway.
   *
   * A retry is safe only before any text reached the reader: replaying a
   * half-streamed answer would duplicate it. User stops never retry.
   */
  private async chatRoundWithRetry(
    messages: ChatMessage[],
    record: RunRecord,
    tools: ChatToolDefinition[] | undefined,
    onDelta: (delta: string) => void,
    model: string,
  ): Promise<{
    usage?: AssistantTurn["usage"];
    calls: ToolCall[];
    text: string;
  }> {
    let lastError: unknown;
    for (let attempt = 0; attempt < MODEL_ATTEMPTS; attempt += 1) {
      let emitted = false;
      try {
        return await this.chatRound(
          messages,
          record,
          tools,
          (delta) => {
            emitted = true;
            onDelta(delta);
          },
          model,
        );
      } catch (error) {
        lastError = error;
        const canRetry =
          attempt < MODEL_ATTEMPTS - 1 &&
          !emitted &&
          !record.controller.signal.aborted &&
          isRetryableModelError(error);
        if (!canRetry) throw error;
        const delayMs =
          lastError instanceof ModelHttpError && lastError.retryAfterMs > 0
            ? Math.min(lastError.retryAfterMs, MODEL_RETRY_MAX_DELAY_MS)
            : MODEL_RETRY_DELAY_MS;
        await new Promise((resolve) => setTimeout(resolve, delayMs));
        if (record.controller.signal.aborted) throw error;
      }
    }
    throw lastError;
  }

  /**
   * One streamed model round.
   *
   * It returns every tool call, not just the first: a round may ask for
   * several reads at once, and the loop decides which it will run.
   */
  private async chatRound(
    messages: ChatMessage[],
    record: RunRecord,
    tools: ChatToolDefinition[] | undefined,
    onDelta: (delta: string) => void,
    model: string,
  ): Promise<{
    usage?: AssistantTurn["usage"];
    calls: ToolCall[];
    text: string;
  }> {
    const response = await this.fetchImpl(
      `${trimSlash(this.baseUrl())}/chat/completions`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "text/event-stream",
          ...(this.apiKey() ? { Authorization: `Bearer ${this.apiKey()}` } : {}),
        },
        body: JSON.stringify({
          model,
          messages,
          temperature: 0.2,
          max_tokens: 800,
          stream: true,
          stream_options: { include_usage: true },
          chat_template_kwargs: { enable_thinking: false },
          ...(tools && tools.length
            ? { tools, tool_choice: "auto" }
            : {}),
        }),
        signal: AbortSignal.any([
          record.controller.signal,
          AbortSignal.timeout(this.agent().timeoutMs),
        ]),
      },
    );

    if (!response.ok) {
      const detail = await modelErrorDetail(response);
      const queueBusy =
        detail.code === "queue_timeout" || detail.code === "queue_full";
      const message = queueBusy
        ? queueBusyMessage(detail)
        : response.status >= 500
          ? "The assistant model is unavailable right now — it may still be loading or the GPU is busy. Try again."
          : `The model returned HTTP ${response.status}`;
      throw new ModelHttpError(message, response.status, {
        // A queue timeout already waited the full gateway budget. Retrying it
        // automatically only doubles the wait; let the user retry explicitly.
        retryable: queueBusy
          ? detail.code !== "queue_timeout"
          : isRetryableStatus(response.status),
        retryAfterMs: detail.retryAfterMs,
      });
    }
    if (!response.body) throw new Error("The model returned no response body");

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let usage: AssistantTurn["usage"] | undefined;
    const pending = new Map<number, ToolCall>();
    let text = "";

    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      let boundary = buffer.indexOf("\n\n");
      while (boundary !== -1) {
        const chunk = buffer.slice(0, boundary);
        buffer = buffer.slice(boundary + 2);
        boundary = buffer.indexOf("\n\n");
        const payload = chunk
          .split("\n")
          .filter((line) => line.startsWith("data:"))
          .map((line) => line.slice(5).trim())
          .join("");
        if (!payload || payload === "[DONE]") continue;
        let parsed: unknown;
        try {
          parsed = JSON.parse(payload);
        } catch {
          continue;
        }

        const choice = (parsed as {
          choices?: Array<{
            delta?: {
              content?: unknown;
              tool_calls?: Array<{
                index?: number;
                id?: string;
                function?: { name?: string; arguments?: string };
              }>;
            };
          }>;
        }).choices?.[0];
        const delta = choice?.delta;
        if (typeof delta?.content === "string" && delta.content.length > 0) {
          text += delta.content;
          onDelta(delta.content);
        }
        for (const chunkCall of delta?.tool_calls ?? []) {
          const index = chunkCall.index ?? 0;
          const current = pending.get(index) ?? { name: "", arguments: "" };
          if (chunkCall.id) current.id = chunkCall.id;
          if (chunkCall.function?.name) current.name += chunkCall.function.name;
          if (chunkCall.function?.arguments) {
            current.arguments += chunkCall.function.arguments;
          }
          pending.set(index, current);
        }

        const reported = (parsed as {
          usage?: { prompt_tokens?: unknown; completion_tokens?: unknown };
        }).usage;
        if (
          typeof reported?.prompt_tokens === "number" &&
          typeof reported?.completion_tokens === "number"
        ) {
          usage = {
            promptTokens: reported.prompt_tokens,
            completionTokens: reported.completion_tokens,
          };
        }
      }
    }
    const calls = [...pending.values()].filter(
      (entry) => entry.name.length > 0,
    );
    return { usage, calls, text };
  }

  private async appendAnswer(
    threadId: string,
    text: string,
    usage?: AssistantTurn["usage"],
    error?: string,
    context?: AssistantContext,
    activity?: AssistantStep[],
    model?: string,
    sources?: AssistantSource[],
  ): Promise<AssistantTurn> {
    return this.appendTurn({
      id: `atn_${randomUUID()}`,
      threadId,
      role: "assistant",
      text: text.trim(),
      createdAt: this.now(),
      runId: this.currentRunId(threadId),
      model: model ?? this.model(),
      ...(usage ? { usage } : {}),
      ...(error ? { error } : {}),
      ...(context ? { context } : {}),
      ...(activity && activity.length > 0 ? { activity } : {}),
      ...(sources && sources.length > 0 ? { sources } : {}),
    });
  }

  private async appendActionTurn(
    threadId: string,
    text: string,
    call: ToolCall,
    scope: AssistantScope,
    targets: Map<string, string>,
    usage?: AssistantTurn["usage"],
    context?: AssistantContext,
    activity?: AssistantStep[],
    model?: string,
    sources?: AssistantSource[],
  ): Promise<AssistantTurn> {
    const action = await this.buildAction(call, scope, targets);
    const turn: AssistantTurn = {
      id: `atn_${randomUUID()}`,
      threadId,
      role: "assistant",
      text: text.trim(),
      createdAt: this.now(),
      runId: this.currentRunId(threadId),
      model: model ?? this.model(),
      action,
      ...(usage ? { usage } : {}),
      ...(context ? { context } : {}),
      ...(activity && activity.length > 0 ? { activity } : {}),
      ...(sources && sources.length > 0 ? { sources } : {}),
    };
    await this.appendTurn(turn);
    // `proposed` is audited even when validation failed, so a bad model turn
    // is visible in the log instead of disappearing.
    this.audit(threadId, turn.id, action, "proposed", action.status === "pending");
    return turn;
  }

  private async appendTurn(turn: AssistantTurn): Promise<AssistantTurn> {
    // Every persisted turn passes through here, so the cap cannot be skipped by
    // a caller that forgot it.
    const safe: AssistantTurn = turn.activity
      ? { ...turn, activity: capActivity(turn.activity) }
      : turn;
    await this.options.store.update((state) => {
      const target = state.assistantThreads.find(
        (entry) => entry.id === safe.threadId,
      );
      if (!target) return;
      target.turns.push(safe);
      trimTurns(target);
      target.updatedAt = turn.createdAt;
      target.messageCount = target.turns.length;
    });
    return safe;
  }

  private async buildAction(
    call: ToolCall,
    scope: AssistantScope,
    targets: Map<string, string>,
  ): Promise<AssistantAction> {
    const base = {
      id: `act_${randomUUID()}`,
      sessionRef: scope.kind === "session" ? scope.sessionRef : "",
      createdAt: this.now(),
    };
    if (call.name !== ACTION_TOOL.name) {
      return {
        ...base,
        kind: "send",
        status: "failed",
        summary: "The model proposed an unknown action.",
        error: `Unknown tool ${call.name}`,
      };
    }

    let args: {
      kind?: unknown;
      text?: unknown;
      summary?: unknown;
      answers?: unknown;
      sessionRef?: unknown;
      targetRef?: unknown;
      reason?: unknown;
      evidence?: unknown;
      providerID?: unknown;
      directory?: unknown;
      title?: unknown;
      agent?: unknown;
      model?: unknown;
    };
    try {
      args = JSON.parse(call.arguments) as typeof args;
    } catch {
      return {
        ...base,
        kind: "send",
        status: "failed",
        summary: "The model's action could not be read.",
        error: "Invalid tool arguments",
      };
    }

    const kind = args.kind;
    if (
      kind !== "send" &&
      kind !== "answer" &&
      kind !== "interrupt" &&
      kind !== "handoff" &&
      kind !== "create"
    ) {
      return {
        ...base,
        kind: "send",
        status: "failed",
        summary: "The model proposed an unknown action.",
        error: "Unknown action kind",
      };
    }

    const summary =
      typeof args.summary === "string" && args.summary.trim().length > 0
        ? args.summary.trim().slice(0, 200)
        : defaultSummary(kind);

    if (kind === "create") {
      if (scope.kind !== "global") {
        return {
          ...base,
          kind,
          status: "failed",
          summary,
          error: "Only the Overview thread can create sessions.",
        };
      }
      const providerID =
        typeof args.providerID === "string" ? args.providerID.trim() : "";
      const directory =
        typeof args.directory === "string" ? args.directory.trim() : "";
      const title =
        typeof args.title === "string"
          ? args.title.trim().slice(0, 200)
          : "";
      const agent =
        typeof args.agent === "string"
          ? args.agent.trim().slice(0, 100) || undefined
          : undefined;
      const model =
        typeof args.model === "string"
          ? args.model.trim().slice(0, 200) || undefined
          : undefined;
      const text =
        typeof args.text === "string"
          ? args.text.trim().slice(0, 4_000) || undefined
          : undefined;
      if (!providerID) {
        return {
          ...base,
          kind,
          status: "failed",
          summary,
          error: "Name a configured provider for the new session.",
        };
      }
      const provider = this.options.sessions.providerInfo?.(providerID);
      if (!provider) {
        return {
          ...base,
          kind,
          status: "failed",
          summary,
          error: "That provider is not connected.",
        };
      }
      if (!provider.create) {
        return {
          ...base,
          kind,
          status: "failed",
          summary,
          error: "That provider cannot create sessions.",
        };
      }
      if (!title) {
        return {
          ...base,
          kind,
          status: "failed",
          summary,
          error: "A session title is required.",
        };
      }
      if (!directory || !isAbsoluteDirectory(directory)) {
        return {
          ...base,
          kind,
          status: "failed",
          summary,
          error: "Use an absolute directory for the new session.",
        };
      }
      return {
        ...base,
        kind,
        status: "pending",
        summary,
        providerID,
        directory,
        title,
        ...(agent ? { agent } : {}),
        ...(model ? { model } : {}),
        ...(text ? { text } : {}),
      };
    }

    if (kind === "handoff") {
      const text = typeof args.text === "string" ? args.text.trim() : "";
      const targetRef =
        typeof args.targetRef === "string" ? args.targetRef.trim() : "";
      const sourceRef =
        scope.kind === "session"
          ? scope.sessionRef
          : typeof args.sessionRef === "string"
            ? args.sessionRef.trim()
            : "";
      const reason =
        typeof args.reason === "string"
          ? args.reason.trim().slice(0, 500) || undefined
          : undefined;
      const evidence =
        typeof args.evidence === "string"
          ? args.evidence.trim().slice(0, 500) || undefined
          : undefined;
      if (!text) {
        return {
          ...base,
          kind,
          status: "failed",
          summary,
          error: "The handoff instruction is empty",
        };
      }
      if (!targetRef) {
        return {
          ...base,
          kind,
          status: "failed",
          summary,
          error: "Name the destination session for the handoff.",
        };
      }
      if (!sourceRef) {
        return {
          ...base,
          kind,
          status: "failed",
          summary,
          error: "Name the source session for the handoff.",
        };
      }
      const source = await this.options.sessions
        .get(sourceRef)
        .catch(() => undefined);
      if (!source) {
        return {
          ...base,
          kind,
          status: "failed",
          summary,
          error: "The source session was not found.",
        };
      }
      const target = await this.options.sessions
        .get(targetRef)
        .catch(() => undefined);
      if (!target) {
        return {
          ...base,
          kind,
          status: "failed",
          summary,
          error: "The destination session was not found.",
        };
      }
      if (source.ref === target.ref) {
        return {
          ...base,
          kind,
          status: "failed",
          summary,
          sessionRef: source.ref,
          sourceTitle: source.title,
          targetRef: target.ref,
          targetTitle: target.title,
          targetProviderID: target.providerID,
          ...(target.project ? { targetProject: target.project } : {}),
          error: "A session cannot hand off work to itself.",
        };
      }
      return {
        ...base,
        kind,
        status: "pending",
        summary,
        sessionRef: source.ref,
        sourceTitle: source.title,
        targetRef: target.ref,
        targetTitle: target.title,
        targetProviderID: target.providerID,
        ...(target.project ? { targetProject: target.project } : {}),
        text: text.slice(0, 4_000),
        ...(reason ? { reason } : {}),
        ...(evidence ? { evidence } : {}),
      };
    }

    if (kind === "send") {
      const text = typeof args.text === "string" ? args.text.trim() : "";
      if (!text) {
        return {
          ...base,
          kind,
          status: "failed",
          summary,
          error: "The proposed message is empty",
        };
      }
      let target = scope.kind === "session" ? scope.sessionRef : "";
      let targetTitle: string | undefined;
      if (scope.kind !== "session") {
        const wanted =
          typeof args.sessionRef === "string" ? args.sessionRef.trim() : "";
        const match = wanted
          ? [...targets.entries()].find(
              ([ref]) => ref === wanted || ref.endsWith(`:${wanted}`),
            )
          : undefined;
        if (!match) {
          return {
            ...base,
            kind,
            status: "failed",
            summary,
            error: "Name one of the sessions in this context as the target.",
          };
        }
        target = match[0];
        targetTitle = match[1];
      }
      return {
        ...base,
        kind,
        status: "pending",
        summary,
        text: text.slice(0, 4_000),
        sessionRef: target,
        ...(targetTitle ? { sessionTitle: targetTitle } : {}),
      };
    }

    if (scope.kind !== "session") {
      return {
        ...base,
        kind,
        status: "failed",
        summary,
        error: "Only a message can be sent from this scope.",
      };
    }

    if (kind === "interrupt") {
      return { ...base, kind, status: "pending", summary };
    }

    const proposed = Array.isArray(args.answers) ? args.answers : [];
    const prompt = await this.options.questions
      .get(scope.sessionRef)
      .catch(() => null);
    if (!prompt) {
      return {
        ...base,
        kind,
        status: "failed",
        summary,
        error: "This session has no pending question",
      };
    }
    const questions = prompt.questions.slice(0, 3).map((question) => ({
      id: question.id,
      text: truncate(question.text, 500),
      risk: question.risk,
      choices: question.choices
        .slice(0, 6)
        .map((choice) => ({ id: choice.id, label: choice.label })),
    }));

    // A permission prompt is answered in the Inbox, where the command and its
    // risk are rendered by the surface that owns them. The assistant must not
    // turn a destructive question into a one-click "Answer".
    if (prompt.questions.some((question) => question.risk !== "normal")) {
      return {
        ...base,
        kind,
        status: "failed",
        summary,
        questions,
        error:
          "This is a permission prompt. Answer it in the Inbox, where the command and its risk are shown.",
      };
    }

    const resolved: AssistantAnswer[] = [];
    for (const item of proposed) {
      if (typeof item !== "object" || item === null) continue;
      const { questionId, choiceId } = item as Record<string, unknown>;
      if (typeof questionId !== "string" || typeof choiceId !== "string") continue;
      const question = prompt.questions.find((entry) => entry.id === questionId);
      const choice = question?.choices.find(
        (entry) => entry.id === choiceId || entry.label === choiceId,
      );
      if (!question || !choice) {
        return {
          ...base,
          kind,
          status: "failed",
          summary,
          error: "That choice is no longer offered",
        };
      }
      resolved.push({
        questionId: question.id,
        choiceId: choice.id,
        label: choice.label,
        text: choice.text,
        messageId: prompt.messageId,
        revision: prompt.revision,
      });
    }
    const missing = prompt.questions.filter(
      (question) => !resolved.some((answer) => answer.questionId === question.id),
    );
    if (resolved.length === 0 || missing.length > 0) {
      return {
        ...base,
        kind,
        status: "failed",
        summary,
        error: "Answer every question in this batch",
      };
    }
    return {
      ...base,
      kind,
      status: "pending",
      summary,
      answers: resolved,
      questions,
      // The provider receives the full option text; labels are truncated for
      // the card, so sending them would post a string ending in "…".
      text: resolved.map((answer) => answer.text).join(" / "),
    };
  }

  private audit(
    threadId: string,
    turnId: string,
    action: AssistantAction,
    event: AssistantAuditEntry["event"],
    ok: boolean,
    durationMs?: number,
    extra: { error?: string; payloadHash?: string; payloadLength?: number } = {},
  ): void {
    if (!this.options.audit) return;
    const entry: AssistantAuditEntry = {
      time: new Date(this.now()).toISOString(),
      threadId,
      turnId,
      actionId: action.id,
      kind: action.kind,
      sessionRef: action.sessionRef,
      event,
      ok,
      model: this.model() || undefined,
      ...(durationMs === undefined ? {} : { durationMs }),
      ...extra,
    };
    try {
      // appendFile returns a promise: a `.catch` is the difference between a
      // failed audit entry and a dead hub.
      void Promise.resolve(this.options.audit(entry)).catch((cause: unknown) => {
        this.options.logger.warn("assistant audit write failed", {
          error: cause instanceof Error ? cause.message : String(cause),
        });
      });
    } catch (cause) {
      this.options.logger.warn("assistant audit write failed", {
        error: cause instanceof Error ? cause.message : String(cause),
      });
    }
  }

  private finish(
    record_: RunRecord,
    state: "done" | "error" | "stopped",
    payload: { turn: AssistantTurn; message?: string },
  ): void {
    record_.run = {
      ...record_.run,
      state,
      finishedAt: this.now(),
      ...(payload.message ? { error: payload.message } : {}),
    };
    if (state === "done") {
      this.emit(record_, { type: "done", run: record_.run, turn: payload.turn });
    } else {
      this.emit(record_, {
        type: "error",
        run: record_.run,
        message: payload.message ?? "The run stopped",
      });
    }
    record_.listeners.clear();
  }

  private finishAction(record_: RunRecord, turn: AssistantTurn): void {
    record_.run = {
      ...record_.run,
      state: "awaiting-confirm",
      finishedAt: this.now(),
    };
    this.emit(record_, { type: "action", run: record_.run, turn });
    record_.listeners.clear();
  }

  private emit(record_: RunRecord, event: AssistantEvent): void {
    record_.events.push(event);
    for (const listener of record_.listeners) {
      try {
        listener(event);
      } catch {
        // A dead SSE client is dropped by its own close handler.
      }
    }
  }

  private pruneRuns(): void {
    const cutoff = this.now() - RUN_RETENTION_MS;
    for (const [id, record_] of this.runs) {
      if (record_.run.finishedAt && record_.run.finishedAt < cutoff) {
        this.runs.delete(id);
      }
    }
    if (this.runs.size <= MAX_RUNS) return;
    const finished = [...this.runs.entries()]
      .filter(([, record_]) => record_.run.state !== "running")
      .sort(
        (left, right) =>
          (left[1].run.startedAt ?? 0) - (right[1].run.startedAt ?? 0),
      );
    for (const [id] of finished) {
      if (this.runs.size <= MAX_RUNS) break;
      this.runs.delete(id);
    }
  }

  // --- context -------------------------------------------------------------

  /**
   * Read-only retrieval across a project or every session.
   *
   * Same contract as the session tools, with a session ref on every read. A
   * ref must be in this thread's scope, and at most three distinct sessions
   * are read per run, so a global question cannot turn into a crawl.
   */
  private crossSessionTools(allowed: Session[]): AssistantTools {
    const byRef = new Map(allowed.map((session) => [session.ref, session]));
    const cache = new Map<string, Transcript>();
    const touched = new Set<string>();
    // The run's allowance for pulling pages older than the initial window,
    // shared by every session it reads.
    const budget = deepBudget();
    // Paging the same query in one run reuses the ranked list, so an offset
    // walk cannot observe a different order between calls.
    const searches = new Map<string, { rows: SearchResult[]; capped: boolean }>();

    const load = async (ref: string): Promise<Transcript> => {
      const cached = cache.get(ref);
      if (cached) return cached;
      const transcript = await this.loadTranscript(ref);
      cache.set(ref, transcript);
      return transcript;
    };

    /** A provider failure becomes a tool result, not a failed run. */
    const safeLoad = async (ref: string): Promise<Transcript | undefined> => {
      try {
        return await load(ref);
      } catch {
        return undefined;
      }
    };

    /** Claim one of the run's session slots before touching a transcript. */
    const claim = (ref: string): string | undefined => {
      if (touched.has(ref)) return undefined;
      if (touched.size >= MAX_TOOL_SESSIONS) {
        return `session budget reached (${MAX_TOOL_SESSIONS} distinct sessions). Answer from what you have.`;
      }
      touched.add(ref);
      return undefined;
    };

    const outside = (ref: string): ToolRun => ({
      output: `session ${ref || "(none)"} is outside this thread's scope`,
      label: "Read session",
    });

    const definitions: ChatToolDefinition[] = [
      {
        type: "function",
        function: {
          name: "list_sessions",
          description:
            "List sessions in this thread's scope with their ref, project, status, and last activity. Use it to find a session by title, project, status, or directory before reading it.",
          parameters: {
            type: "object",
            properties: {
              query: { type: "string" },
              status: { type: "string" },
              project: { type: "string" },
            },
          },
        },
      },
      {
        type: "function",
        function: {
          name: "search_transcript",
          description:
            "Search sessions' transcripts for a literal string. Pass sessionRef to search one session. Returns one row per matching session with a ref and snippet, and says how many matched. Results page: pass offset to continue; when the header says more are available, page before concluding a session does not exist.",
          parameters: {
            type: "object",
            properties: {
              query: { type: "string" },
              sessionRef: { type: "string" },
              limit: { type: "integer", minimum: 1, maximum: 20 },
              offset: { type: "integer", minimum: 0 },
            },
            required: ["query"],
          },
        },
      },
      {
        type: "function",
        function: {
          name: "read_session_turns",
          description:
            "Read numbered turns of one session in full: prose, reasoning, tool input, and tool output. Turns older than the loaded window are numbered 0, -1, -2, ... and are read on demand within the run's budget.",
          parameters: {
            type: "object",
            properties: {
              sessionRef: { type: "string" },
              from: { type: "integer", minimum: -100_000 },
              to: { type: "integer", minimum: -100_000 },
            },
            required: ["sessionRef", "from", "to"],
          },
        },
      },
      {
        type: "function",
        function: {
          name: "list_tool_calls",
          description:
            "Index one session's tool calls: turn, call index, name, status, short input, and how many failed.",
          parameters: {
            type: "object",
            properties: {
              sessionRef: { type: "string" },
              status: { type: "string" },
            },
            required: ["sessionRef"],
          },
        },
      },
      {
        type: "function",
        function: {
          name: "read_tool_output",
          description:
            "Read one tool call's recorded output from a session. Use the turn and call index from list_tool_calls. A turn older than the loaded window is paged back on demand.",
          parameters: {
            type: "object",
            properties: {
              sessionRef: { type: "string" },
              turn: { type: "integer", minimum: -100_000 },
              index: { type: "integer", minimum: 0 },
            },
            required: ["sessionRef", "turn", "index"],
          },
        },
      },
    ];

    const run = async (
      name: string,
      argumentsJson: string,
    ): Promise<ToolRun> => {
      const args = parseToolArguments(argumentsJson);
      if (name === "list_sessions") {
        const query = stringArg(args.query).toLowerCase();
        const status = stringArg(args.status).toLowerCase();
        const project = stringArg(args.project).toLowerCase();
        const kept = allowed.filter((session) => {
          if (status && session.status.toLowerCase() !== status) return false;
          if (project && (session.project ?? "").toLowerCase() !== project) {
            return false;
          }
          if (!query) return true;
          return [
            session.title,
            session.ref,
            session.project,
            session.directory,
            session.agent,
          ]
            .filter(Boolean)
            .some((value) => String(value).toLowerCase().includes(query));
        });
        const shown = kept.slice(0, 40);
        return {
          output: shown.length
            ? shown.map(describeSession).join("\n")
            : "no sessions match",
          label: "Listed sessions",
          detail: `${shown.length}${kept.length > shown.length ? ` of ${kept.length}` : ""} ${shown.length === 1 ? "session" : "sessions"}${query ? ` · “${truncate(query, 60)}”` : ""}`,
          metrics: { sessions: shown.length },
        };
      }

      if (name === "search_transcript") {
        const query = stringArg(args.query);
        const ref = stringArg(args.sessionRef);
        if (!query) return { output: "query is required", label: "Searched sessions" };
        if (ref && !byRef.has(ref)) return outside(ref);
        const limit = clamp(numberArg(args.limit, 10), 1, 20);
        const offset = Math.max(0, numberArg(args.offset, 0));
        const key = `${ref}\u0000${query.toLowerCase()}`;
        let search = searches.get(key);
        if (!search) {
          search = await this.searchSessions(
            query,
            (row) => !ref || row.ref === ref,
            ref ? [byRef.get(ref)!] : allowed,
          );
          searches.set(key, search);
        }
        const total = search.rows.length;
        const totalLabel = `${total}${search.capped ? "+" : ""}`;
        const page = search.rows.slice(offset, offset + limit);
        const more = page.length > 0 && (offset + page.length < total || search.capped);
        const header =
          total === 0
            ? "no matches"
            : page.length === 0
              ? `offset ${offset} is past the end (${totalLabel} matches); start at offset 0`
              : more
                ? `matches ${offset + 1}–${offset + page.length} of ${totalLabel}; more available — call again with offset ${offset + page.length}`
                : `matches ${offset + 1}–${offset + page.length} of ${totalLabel}; no more results`;
        return {
          output: [header, ...page.map(
            (hit) =>
              `${hit.title} [${hit.ref}] — ${truncate(hit.snippet ?? "", 300)}`,
          )].join("\n"),
          label: "Searched sessions",
          detail: total === 0
            ? `“${truncate(query, 80)}” · 0 hits`
            : page.length === 0
              ? `“${truncate(query, 80)}” · offset past the ${totalLabel} matches`
              : `“${truncate(query, 80)}” · ${page.length} of ${totalLabel} ${total === 1 ? "hit" : "hits"}${more ? " · more available" : ""}`,
          metrics: { query, hits: page.length, total, ...(more ? { more: 1 } : {}) },
          sources: page.map(sourceFromSearchHit),
        };
      }

      const ref = stringArg(args.sessionRef);
      const session = byRef.get(ref);
      if (!session) return outside(ref);
      const claimed = claim(ref);
      if (claimed) return { output: claimed, label: "Read session" };

      if (name === "read_session_turns") {
        const transcript = await safeLoad(ref);
        if (!transcript) {
          return { output: `could not read ${ref} right now`, label: "Read session" };
        }
        const rawFrom = Math.trunc(numberArg(args.from, 1));
        const rawTo = Math.trunc(numberArg(args.to, rawFrom));
        const low = Math.min(rawFrom, rawTo);
        const high = Math.max(rawFrom, rawTo);
        let deep: "covered" | "start" | "budget" | "error" = "covered";
        if (low < transcript.firstTurn) {
          deep = await this.backFillUntil(
            ref,
            transcript,
            budget,
            () => transcript.firstTurn <= low,
          );
        }
        const last = lastTurnOf(transcript);
        const from = clamp(low, transcript.firstTurn, last);
        const to = clamp(high, from, last);
        const selected = transcript.messages
          .map((message, index) => ({
            turn: transcript.firstTurn + index,
            message,
          }))
          .filter((row) => row.turn >= from && row.turn <= to);
        const output = clipHeadTail(
          selected
            .map(
              (row) =>
                `TURN ${row.turn} · ${row.message.role.toUpperCase()}\n${renderMessageParts(row.message).join("\n")}`,
            )
            .join("\n\n"),
          MAX_TOOL_RESULT_CHARS,
        );
        return {
          output: `SESSION ${session.title} [${session.ref}] · ${transcriptWindow(transcript, deep)}\n\n${output || "no turns in that range"}`,
          label: from === to ? `Read turn ${from}` : `Read turns ${from}–${to}`,
          detail: `${session.title} · ${selected.length} ${selected.length === 1 ? "turn" : "turns"} · ${transcriptWindow(transcript, deep)}`,
          metrics: { turns: selected.length },
          reads: selected.map((row) => ({ ref, turn: row.turn })),
          sources: selected.slice(0, 8).map((row) => ({
            ref: session.ref,
            title: session.title,
            messageID: row.message.id,
            createdAt: row.message.createdAt,
            role: row.message.role,
            snippet: clipText(renderMessageParts(row.message).join("\n"), 180),
          })),
        };
      }

      if (name === "list_tool_calls") {
        const transcript = await safeLoad(ref);
        if (!transcript) {
          return { output: `could not read ${ref} right now`, label: "Listed tool calls" };
        }
        const raw = stringArg(args.status).toLowerCase();
        const wanted =
          raw === "failed" || raw === "failure"
            ? "error"
            : raw === "ok" || raw === "success" || raw === "done"
              ? "completed"
              : raw || undefined;
        const lines: string[] = [];
        let failed = 0;
        transcript.messages.forEach((message, index) => {
          let call = 0;
          for (const part of message.parts) {
            if (part.type !== "tool") continue;
            const callIndex = call;
            call += 1;
            if (part.status === "error" || part.status === "failed") failed += 1;
            if (wanted && part.status !== wanted) continue;
            lines.push(
              `turn ${transcript.firstTurn + index} · #${callIndex} · ${part.name} · ${part.status} · ${clipText(redact(describeInput(part.input)), 100)}`,
            );
          }
        });
        const kept = lines.slice(-40);
        const header =
          kept.length === 0
            ? `no tool calls${wanted ? ` with status ${wanted}` : ""} in ${session.title} · ${transcriptWindow(transcript)} (${failed} failed overall)`
            : `showing ${kept.length} of ${lines.length}${wanted ? ` status=${wanted}` : ""} calls in ${session.title} · ${transcriptWindow(transcript)}; ${failed} failed overall`;
        return {
          output: [header, ...kept].join("\n"),
          label: "Listed tool calls",
          detail: `${session.title} · ${kept.length} ${kept.length === 1 ? "call" : "calls"} · ${transcriptWindow(transcript)}`,
          metrics: { calls: kept.length },
        };
      }

      if (name === "read_tool_output") {
        const transcript = await safeLoad(ref);
        if (!transcript) {
          return { output: `could not read ${ref} right now`, label: "Read tool output" };
        }
        const rawTurn = Math.trunc(numberArg(args.turn, 1));
        let deep: "covered" | "start" | "budget" | "error" = "covered";
        if (rawTurn < transcript.firstTurn && !transcript.complete) {
          deep = await this.backFillUntil(
            ref,
            transcript,
            budget,
            () => transcript.firstTurn <= rawTurn,
          );
        }
        if (rawTurn < transcript.firstTurn) {
          const why = transcript.complete
            ? "before the session start"
            : "older than the loaded window";
          return {
            output: `turn ${rawTurn} is ${why} (${transcriptWindow(transcript, deep)})`,
            label: "Read tool output",
            detail: `${session.title} · turn ${rawTurn} · ${transcriptWindow(transcript, deep)}`,
          };
        }
        const message = transcript.messages[rawTurn - transcript.firstTurn];
        const toolParts =
          message?.parts.filter((part) => part.type === "tool") ?? [];
        const index = clamp(
          numberArg(args.index, 0),
          0,
          Math.max(0, toolParts.length - 1),
        );
        const part = toolParts[index];
        if (!part) {
          return {
            output: "no such turn or tool call",
            label: "Read tool output",
            detail: `${session.title} · turn ${rawTurn}`,
          };
        }
        const output = clipHeadTail(
          redact(toolOutputText(part.output)),
          MAX_TOOL_RESULT_CHARS,
        );
        return {
          output: output || "(no output recorded)",
          label: `Read output · ${part.name}`,
          detail: `${session.title} · turn ${rawTurn} · #${index} · ${transcriptWindow(transcript, deep)}`,
          metrics: { turns: 1, chars: output.length },
          reads: [{ ref, turn: rawTurn }],
        };
      }

      return { output: `unknown tool ${name}`, label: "Tool" };
    };

    return {
      definitions,
      run,
      byName: (name) => definitions.some((entry) => entry.function.name === name),
    };
  }

  /**
   * Read-only retrieval over one session's transcript.
   *
   * Turn numbers are the contract: every tool shares one numbering, so a
   * search hit can be read and a tool call opened by (turn, index). The
   * initial window is numbered 1..N from its oldest message; when the session
   * is longer than that, older turns are 0, -1, -2, ... and are pulled from
   * the provider on demand under the run's deep budget. Prepending lowers
   * `firstTurn`, never the numbers already cited.
   *
   * Nothing here writes, and every result is redacted, capped, and reported as
   * untrusted data.
   */
  private sessionTools(
    transcript: Transcript,
    sessionRef: string,
  ): AssistantTools {
    const budget = deepBudget();

    const rows = () =>
      transcript.messages.map((message, index) => ({
        turn: transcript.firstTurn + index,
        role: message.role,
        message,
        text: renderMessageParts(message).join("\n"),
      }));

    const window = (
      deep: "covered" | "start" | "budget" | "error" | "none" = "none",
    ) => transcriptWindow(transcript, deep);

    const definitions: ChatToolDefinition[] = [
      {
        type: "function",
        function: {
          name: "search_transcript",
          description:
            "Search this session's transcript (prose, reasoning, tool input, and tool output) for a literal string. Returns matching turn numbers with a snippet. Older turns are pulled in within the run's budget when the loaded window cannot fill the page; the header says how far back it searched.",
          parameters: {
            type: "object",
            properties: {
              query: { type: "string" },
              limit: { type: "integer", minimum: 1, maximum: 20 },
              offset: { type: "integer", minimum: 0 },
            },
            required: ["query"],
          },
        },
      },
      {
        type: "function",
        function: {
          name: "read_turns",
          description:
            "Read numbered turns in full: prose, reasoning, tool calls, and tool output. Turns older than the loaded window are numbered 0, -1, -2, ... and are read on demand within the run's budget.",
          parameters: {
            type: "object",
            properties: {
              from: { type: "integer", minimum: -100_000 },
              to: { type: "integer", minimum: -100_000 },
            },
            required: ["from", "to"],
          },
        },
      },
      {
        type: "function",
        function: {
          name: "list_tool_calls",
          description:
            "Index the session's tool calls: turn, call index, name, status, and a short input. Use it to find the call whose output you need. It covers the currently loaded turns.",
          parameters: {
            type: "object",
            properties: { status: { type: "string" } },
          },
        },
      },
      {
        type: "function",
        function: {
          name: "read_tool_output",
          description:
            "Read one tool call's recorded output. Use the turn and the call index from list_tool_calls. A turn older than the loaded window is paged back on demand.",
          parameters: {
            type: "object",
            properties: {
              turn: { type: "integer", minimum: -100_000 },
              index: { type: "integer", minimum: 0 },
            },
            required: ["turn", "index"],
          },
        },
      },
    ];

    const run = async (
      name: string,
      argumentsJson: string,
    ): Promise<ToolRun> => {
      const args = parseToolArguments(argumentsJson);
      switch (name) {
        case "search_transcript": {
          const query = typeof args.query === "string" ? args.query.trim() : "";
          if (!query) {
            return { output: "query is required", label: "Searched transcript" };
          }
          const limit = clamp(numberArg(args.limit, 8), 1, 20);
          const offset = Math.max(0, numberArg(args.offset, 0));
          const scan = () => {
            const literal = query.toLowerCase();
            const found: Array<{
              turn: number;
              line: string;
              message: Message;
              snippet: string;
            }> = [];
            for (const row of rows()) {
              const at = row.text.toLowerCase().indexOf(literal);
              if (at < 0) continue;
              const snippet = row.text
                .slice(Math.max(0, at - 160), at + query.length + 240)
                .replace(/\s+/g, " ");
              found.push({
                turn: row.turn,
                message: row.message,
                snippet: `…${snippet}…`,
                line: `turn ${row.turn} · ${row.role}: …${snippet}…`,
              });
            }
            return found;
          };
          let found = scan();
          let deep: "covered" | "start" | "budget" | "error" = "covered";
          // A page the window cannot fill is exactly when an older match
          // matters; page back, then re-scan the extended window.
          if (found.length < offset + limit && !transcript.complete) {
            deep = await this.backFillUntil(
              sessionRef,
              transcript,
              budget,
              () => false,
            );
            found = scan();
          }
          const page = found.slice(offset, offset + limit);
          const depth =
            transcript.firstTurn < 1
              ? `; read back ${1 - transcript.firstTurn} older turns`
              : "";
          const searched = transcript.complete
            ? `the whole session (${transcript.messages.length} turns)`
            : `the newest ${transcript.messages.length} turns (turns ${transcript.firstTurn}..${lastTurnOf(transcript)}${depth}); older turns not searched${deepNote(deep)}`;
          const header = found.length
            ? `${found.length} ${found.length === 1 ? "match" : "matches"}; showing ${page.length} from ${offset} — searched ${searched}`
            : `no matches in ${searched}`;
          return {
            output: [header, ...page.map((entry) => entry.line)].join("\n"),
            label: "Searched transcript",
            detail: `“${truncate(query, 80)}” · ${page.length} ${page.length === 1 ? "hit" : "hits"} · searched ${searched}`,
            metrics: {
              query,
              hits: page.length,
              total: found.length,
              ...(transcript.complete ? {} : { older: 1 }),
            },
            sources: page.map((entry) => ({
              ref: sessionRef,
              title:
                this.options.sessions.peek(sessionRef)?.title ?? sessionRef,
              messageID: entry.message.id,
              createdAt: entry.message.createdAt,
              role: entry.message.role,
              snippet: entry.snippet,
            })),
          };
        }
        case "read_turns": {
          const rawFrom = Math.trunc(numberArg(args.from, 1));
          const rawTo = Math.trunc(numberArg(args.to, rawFrom));
          const low = Math.min(rawFrom, rawTo);
          const high = Math.max(rawFrom, rawTo);
          let deep: "covered" | "start" | "budget" | "error" = "covered";
          if (low < transcript.firstTurn) {
            deep = await this.backFillUntil(
              sessionRef,
              transcript,
              budget,
              () => transcript.firstTurn <= low,
            );
          }
          const last = lastTurnOf(transcript);
          const from = clamp(low, transcript.firstTurn, last);
          const to = clamp(high, from, last);
          const selected = rows().filter(
            (row) => row.turn >= from && row.turn <= to,
          );
          const output = clipHeadTail(
            selected
              .map(
                (row) =>
                  `TURN ${row.turn} · ${row.role.toUpperCase()}\n${row.text}`,
              )
              .join("\n\n"),
            MAX_TOOL_RESULT_CHARS,
          );
          return {
            output: `${transcriptWindow(transcript, deep)}\n\n${output || "no turns in that range"}`,
            label: from === to ? `Read turn ${from}` : `Read turns ${from}–${to}`,
            detail: `${selected.length} ${selected.length === 1 ? "turn" : "turns"} · ${window(deep)}`,
            metrics: { turns: selected.length },
            reads: selected.map((row) => ({ ref: sessionRef, turn: row.turn })),
            sources: selected.slice(0, 8).map((row) => ({
              ref: sessionRef,
              title:
                this.options.sessions.peek(sessionRef)?.title ?? sessionRef,
              messageID: row.message.id,
              createdAt: row.message.createdAt,
              role: row.message.role,
              snippet: clipText(row.text, 180),
            })),
          };
        }
        case "list_tool_calls": {
          // Models say "failed", "failure", or "ok"; the provider says "error"
          // and "completed". Normalize instead of returning a false zero.
          const raw =
            typeof args.status === "string"
              ? args.status.trim().toLowerCase()
              : "";
          const wanted =
            raw === "failed" || raw === "failure"
              ? "error"
              : raw === "ok" || raw === "success" || raw === "done"
                ? "completed"
                : raw || undefined;
          const lines: string[] = [];
          let failed = 0;
          for (const row of rows()) {
            let call = 0;
            for (const part of row.message.parts) {
              if (part.type !== "tool") continue;
              const index = call;
              call += 1;
              if (part.status === "error" || part.status === "failed") failed += 1;
              if (wanted && part.status !== wanted) continue;
              lines.push(
                `turn ${row.turn} · #${index} · ${part.name} · ${part.status} · ${clipText(redact(describeInput(part.input)), 100)}`,
              );
            }
          }
          // Newest 40 by default, but never silently: the header says what the
          // page is, so an older call is a known gap, not a false absence.
          const kept = lines.slice(-40);
          const header =
            kept.length === 0
              ? `no tool calls${wanted ? ` with status ${wanted}` : ""} in ${window()} (${failed} failed overall)`
              : `showing ${kept.length} of ${lines.length}${wanted ? ` status=${wanted}` : ""} calls in ${window()}; ${failed} failed overall`;
          return {
            output: [header, ...kept].join("\n"),
            label: "Listed tool calls",
            detail: `${kept.length} ${kept.length === 1 ? "call" : "calls"} · ${window()}`,
            metrics: { calls: kept.length },
          };
        }
        case "read_tool_output": {
          const rawTurn = Math.trunc(numberArg(args.turn, 1));
          let deep: "covered" | "start" | "budget" | "error" = "covered";
          if (rawTurn < transcript.firstTurn && !transcript.complete) {
            deep = await this.backFillUntil(
              sessionRef,
              transcript,
              budget,
              () => transcript.firstTurn <= rawTurn,
            );
          }
          if (rawTurn < transcript.firstTurn) {
            const why = transcript.complete
              ? "before the session start"
              : "older than the loaded window";
            return {
              output: `turn ${rawTurn} is ${why} (${window(deep)})`,
              label: "Read tool output",
              detail: `turn ${rawTurn} · ${window(deep)}`,
            };
          }
          const message = transcript.messages[rawTurn - transcript.firstTurn];
          const toolParts =
            message?.parts.filter((part) => part.type === "tool") ?? [];
          const index = clamp(
            numberArg(args.index, 0),
            0,
            Math.max(0, toolParts.length - 1),
          );
          const part = toolParts[index];
          if (!part) {
            return {
              output: "no such turn or tool call",
              label: "Read tool output",
              reads: [{ ref: sessionRef, turn: rawTurn }],
            };
          }
          const output = clipHeadTail(
            redact(toolOutputText(part.output)),
            MAX_TOOL_RESULT_CHARS,
          );
          return {
            output: output || "(no output recorded)",
            label: `Read output · ${part.name}`,
            detail: `turn ${rawTurn} · #${index} · ${window(deep)}`,
            metrics: { turns: 1, chars: output.length },
            reads: [{ ref: sessionRef, turn: rawTurn }],
          };
        }
        default:
          return { output: `unknown tool ${name}`, label: "Tool" };
      }
    };

    return {
      definitions,
      run,
      byName: (name) => definitions.some((entry) => entry.function.name === name),
    };
  }

  private async buildContext(
    scope: AssistantScope,
    question: string,
    steps: StepSink,
    model: string,
    owner: boolean,
  ): Promise<{
    text: string;
    context: AssistantContext;
    targets: Map<string, string>;
    /** Present when the scope has one transcript the model can query. */
    tools?: AssistantTools;
    sources?: AssistantSource[];
    transcriptTurns?: number;
  }> {
    if (scope.kind === "project") {
      return this.buildProjectContext(scope.project, question, steps);
    }
    if (scope.kind === "global") {
      return this.buildGlobalContext(question, steps, owner);
    }

    const sessionRef = scope.sessionRef;
    const { sessions, attention, questions } = this.options;
    const readStarted = this.now();
    const [session, waiting, questionPrompt, transcript] = await Promise.all([
      sessions.get(sessionRef),
      attention.list({ sessionRef }).catch(() => ({ data: [] })),
      questions.get(sessionRef).catch(() => null),
      // The tools number turns over the whole loaded transcript, so it is
      // paged here, not lazily. The opening still only gets the digest.
      this.loadTranscript(sessionRef),
    ]);
    const messages = transcript.messages;
    steps.done(
      "context",
      "Read session",
      `${messages.length} turns · ${waiting.data.length} attention`,
      this.now() - readStarted,
      { turns: messages.length, attention: waiting.data.length },
    );

    const historyStarted = this.now();
    const history = await this.loadHistory(
      sessionRef,
      messages.at(-1)?.id,
    ).catch(() => undefined);
    steps.done(
      "history",
      "Provider compaction",
      history?.summary ? stamp(history.summary.at) : "none",
      this.now() - historyStarted,
      { compaction: history?.summary ? "available" : "none" },
    );

    const searchStarted = this.now();
    const globalSearch =
      asksForGlobalSearch(question) ||
      sessionRefsIn(question).some((ref) => !matchesRef(session, ref));
    const search = globalSearch
      ? await this.searchAcrossSessions(question).catch(() => ({
          rows: [] as SearchResult[],
          capped: false,
        }))
      : await this.searchLineage(question, session.ref).catch(() => ({
          rows: [] as SearchResult[],
          capped: false,
        }));
    const hits = search.rows.slice(0, CONTEXT_SEARCH_HITS);
    const query = meaningfulQuery(question);
    if (query) {
      steps.done(
        "search",
        "Searched sessions",
        `“${query}” · ${search.rows.length}${search.capped ? "+" : ""} ${search.rows.length === 1 ? "hit" : "hits"}`,
        this.now() - searchStarted,
        { query, hits: search.rows.length },
      );
    }

    const rendered = renderContext({
      session,
      attention: waiting.data,
      question: questionPrompt,
      messages,
      hits,
      searchTotal: search.rows.length,
      searchCapped: search.capped,
      searchLabel: globalSearch ? "other sessions" : "this session and lineage",
      history: history?.summary,
      historyDigest: history?.digest,
      now: this.now(),
      canWrite: this.writesEnabled(),
      assistantModel: model,
      transcript: false,
      transcriptComplete: transcript.complete,
    });
    return {
      ...rendered,
      targets: new Map([[session.ref, session.title]]),
      tools: this.sessionTools(transcript, session.ref),
      sources: hits.map(sourceFromSearchHit),
      transcriptTurns: messages.length,
    };
  }

  private async buildProjectContext(
    project: string,
    question: string,
    steps: StepSink,
  ): Promise<{
    text: string;
    context: AssistantContext;
    targets: Map<string, string>;
    tools?: AssistantTools;
    sources?: AssistantSource[];
  }> {
    const readStarted = this.now();
    const [page, waiting] = await Promise.all([
      this.options.sessions.list({ project, limit: 200 }),
      this.options.attention.list({}).catch(() => ({ data: [] })),
    ]);
    steps.done(
      "context",
      "Read project",
      `${page.data.length} sessions · ${waiting.data.length} attention`,
      this.now() - readStarted,
      { sessions: page.data.length, attention: waiting.data.length },
    );
    const refs = new Set(page.data.map((session) => session.ref));
    const attention = waiting.data.filter((item) => refs.has(item.sessionRef));
    const targets = new Map(
      page.data.map((session) => [session.ref, session.title]),
    );
    const searchStarted = this.now();
    const search = await this.searchSessions(
      question,
      (row) => page.data.some((session) => session.ref === row.ref),
      page.data,
    );
    const hits = search.rows.slice(0, CONTEXT_SEARCH_HITS);
    const query = meaningfulQuery(question);
    if (query) {
      steps.done(
        "search",
        "Searched sessions",
        `“${query}” · ${search.rows.length}${search.capped ? "+" : ""} ${search.rows.length === 1 ? "hit" : "hits"}`,
        this.now() - searchStarted,
        { query, hits: search.rows.length },
      );
    }
    for (const hit of hits) targets.set(hit.ref, hit.title);
    const resolved = await this.resolveRequestedSessions(question, page.data);
    const targetStarted = this.now();
    const transcripts = await this.loadTranscripts(resolved);
    if (resolved.length > 0) {
      steps.done(
        "context",
        "Read target",
        resolved.map((session) => session.title).join(", "),
        this.now() - targetStarted,
        { sessions: resolved.length },
      );
    }
    for (const session of resolved) targets.set(session.ref, session.title);
    const requested = sessionRefsIn(question);
    const outside = requested.filter(
      (ref) => !page.data.some((session) => matchesRef(session, ref)),
    );
    const rendered = renderProjectContext({
      project,
      sessions: page.data,
      attention,
      hits,
      searchTotal: search.rows.length,
      searchCapped: search.capped,
      resolved,
      transcripts,
      outside,
      now: this.now(),
    });
    return {
      text: rendered.text,
      context: {
        scope: "project",
        sessions: rendered.shown,
        omitted: Math.max(0, page.data.length - rendered.shown),
        chars: rendered.text.length,
        attention: attention.length,
        search: hits.length,
        asOf:
          page.data.reduce((max, session) => Math.max(max, session.updatedAt), 0) ||
          this.now(),
      },
      targets,
      tools: this.crossSessionTools(page.data),
      sources: hits.map(sourceFromSearchHit),
    };
  }

  private async buildGlobalContext(
    question: string,
    steps: StepSink,
    owner: boolean,
  ): Promise<{
    text: string;
    context: AssistantContext;
    targets: Map<string, string>;
    tools?: AssistantTools;
    sources?: AssistantSource[];
  }> {
    const readStarted = this.now();
    const [page, waiting] = await Promise.all([
      this.options.sessions.list({ limit: 200 }),
      this.options.attention.list({}).catch(() => ({ data: [] })),
    ]);
    steps.done(
      "context",
      "Read inbox",
      `${waiting.data.length} items · ${page.data.length} sessions`,
      this.now() - readStarted,
      { attention: waiting.data.length, sessions: page.data.length },
    );
    const now = this.now();
    const running = page.data.filter((session) => session.status === "running");
    const errors = page.data.filter(
      (session) =>
        session.status === "error" &&
        now - session.updatedAt <= 24 * 60 * 60 * 1_000,
    );
    const projects = new Map<string, number>();
    const providers = new Map<
      string,
      { sessions: number; directories: Set<string> }
    >();
    for (const session of page.data) {
      if (session.project) {
        projects.set(session.project, (projects.get(session.project) ?? 0) + 1);
      }
      const entry = providers.get(session.providerID) ?? {
        sessions: 0,
        directories: new Set<string>(),
      };
      entry.sessions += 1;
      if (session.directory) entry.directories.add(session.directory);
      providers.set(session.providerID, entry);
    }
    const configuredProviders =
      this.options.sessions.providerList?.() ??
      [...providers.keys()].map((id) => ({
        id,
        create: this.options.sessions.providerInfo?.(id)?.create === true,
      }));
    const providerRows = configuredProviders.map((provider) => {
      const entry = providers.get(provider.id);
      return {
        id: provider.id,
        sessions: entry?.sessions ?? 0,
        directories: [...(entry?.directories ?? [])].slice(0, 4),
        create: provider.create,
      };
    });
    const index = page.data.slice(0, 12);
    const targets = new Map(
      index.map((session) => [session.ref, session.title]),
    );
    const searchStarted = this.now();
    const search = await this.searchSessions(question, () => true, page.data);
    const hits = search.rows.slice(0, CONTEXT_SEARCH_HITS);
    const query = meaningfulQuery(question);
    if (query) {
      steps.done(
        "search",
        "Searched sessions",
        `“${query}” · ${search.rows.length}${search.capped ? "+" : ""} ${search.rows.length === 1 ? "hit" : "hits"}`,
        this.now() - searchStarted,
      );
    }
    for (const hit of hits) targets.set(hit.ref, hit.title);
    const resolved = await this.resolveRequestedSessions(question, page.data);
    const targetStarted = this.now();
    const transcripts = await this.loadTranscripts(resolved);
    if (resolved.length > 0) {
      steps.done(
        "context",
        "Read target",
        resolved.map((session) => session.title).join(", "),
        this.now() - targetStarted,
      );
    }
    for (const session of resolved) targets.set(session.ref, session.title);
    const rendered = renderGlobalContext({
      attention: waiting.data,
      running,
      errors,
      projects,
      providers: providerRows,
      total: page.data.length,
      index,
      hits,
      searchTotal: search.rows.length,
      searchCapped: search.capped,
      resolved,
      transcripts,
      now,
    });
    return {
      text: rendered.text,
      context: {
        scope: "global",
        running: running.length,
        omitted: 0,
        chars: rendered.text.length,
        attention: waiting.data.length,
        search: hits.length,
        asOf:
          page.data.reduce((max, session) => Math.max(max, session.updatedAt), 0) ||
          this.now(),
      },
      targets,
      tools: owner && this.options.mcpTokens
        ? this.withTokenTools(this.crossSessionTools(page.data))
        : this.crossSessionTools(page.data),
      sources: hits.map(sourceFromSearchHit),
    };
  }

  /**
   * Global-only token administration tools. The owner can create a short-lived
   * read-only credential and reveal it again before it expires. The model sees
   * the secret only in the turn where it creates or reveals it; history is
   * redacted before the next prompt.
   */
  private withTokenTools(base: AssistantTools): AssistantTools {
    const tokens = this.options.mcpTokens;
    if (!tokens) return base;
    const definitions: ChatToolDefinition[] = [
      ...base.definitions,
      {
        type: "function",
        function: {
          name: "create_mcp_token",
          description:
            "Create a short-lived, read-only MCP token for an external agent. Use only when the owner explicitly asks. Provide the narrowest provider, tools, sessionRef, and TTL that satisfy the request.",
          parameters: {
            type: "object",
            properties: {
              ttlSeconds: {
                type: "integer",
                minimum: 60,
                maximum: 3600,
                description: "Lifetime in seconds; default 900 (15 minutes).",
              },
              providers: {
                type: "array",
                items: { type: "string" },
                description: "Provider IDs the token may access.",
              },
              tools: {
                type: "array",
                items: { type: "string" },
                description:
                  "MCP tool allowlist; defaults to the read-only session tools.",
              },
              sessionRef: {
                type: "string",
                description:
                  "Optional target session; a bound token may only read or act on that session.",
              },
              maxSessions: {
                type: "integer",
                minimum: 1,
                maximum: 5,
                description: "MCP sessions this token may open; default 1.",
              },
            },
          },
        },
      },
      {
        type: "function",
        function: {
          name: "list_mcp_tokens",
          description:
            "List active short-lived MCP tokens with their id, scope, and expiry. Never returns the secret.",
          parameters: { type: "object", properties: {} },
        },
      },
      {
        type: "function",
        function: {
          name: "reveal_mcp_token",
          description:
            "Reveal an active short-lived MCP token by id. Use only when the owner explicitly asks to see it again.",
          parameters: {
            type: "object",
            properties: { id: { type: "string" } },
            required: ["id"],
          },
        },
      },
    ];
    return {
      definitions,
      byName: (name) => definitions.some((entry) => entry.function.name === name),
      run: async (name, argumentsJson) => {
        if (name === "create_mcp_token") {
          let args: unknown;
          try {
            args = JSON.parse(argumentsJson || "{}");
          } catch {
            return { output: "Invalid token arguments.", label: "Create MCP token" };
          }
          const parsed = zCreateMcpTokenTool.safeParse(args);
          if (!parsed.success) {
            return {
              output: `Invalid token scope: ${parsed.error.issues
                .map((issue) => issue.message)
                .join("; ")}`,
              label: "Create MCP token",
            };
          }
          let providers = parsed.data.providers;
          if (
            parsed.data.sessionRef &&
            (!providers || providers.length === 0)
          ) {
            try {
              const session = await this.options.sessions.get(
                parsed.data.sessionRef,
              );
              providers = [session.providerID];
            } catch {
              // The token service will still issue the token; the caller can
              // correct the provider list.
            }
          }
          try {
            const issued = tokens.issue({
              ttlSeconds: parsed.data.ttlSeconds,
              providers,
              tools:
                parsed.data.tools && parsed.data.tools.length > 0
                  ? parsed.data.tools
                  : ASSISTANT_TOKEN_TOOLS,
              sessionRef: parsed.data.sessionRef,
              maxSessions: parsed.data.maxSessions,
              allowWrite: false,
              createdBy: "assistant",
            });
            return {
              output: renderIssuedToken(issued),
              label: "Created MCP token",
              detail: `${issued.id} · expires ${new Date(issued.expiresAt).toISOString()}`,
              metrics: {
                expiresAt: issued.expiresAt,
                providers: issued.providers?.length ?? 0,
                tools: issued.tools?.length ?? 0,
              },
            };
          } catch (error) {
            return {
              output: error instanceof Error ? error.message : String(error),
              label: "Create MCP token",
            };
          }
        }
        if (name === "list_mcp_tokens") {
          const data = tokens.list();
          return {
            output: JSON.stringify({ data }, null, 2),
            label: "Listed MCP tokens",
            detail: `${data.length} active`,
            metrics: { tokens: data.length },
          };
        }
        if (name === "reveal_mcp_token") {
          let args: unknown;
          try {
            args = JSON.parse(argumentsJson || "{}");
          } catch {
            return { output: "A token id is required.", label: "Reveal MCP token" };
          }
          const parsed = zRevealMcpTokenTool.safeParse(args);
          if (!parsed.success) {
            return { output: "A token id is required.", label: "Reveal MCP token" };
          }
          const issued = tokens.reveal(parsed.data.id);
          if (!issued) {
            return {
              output:
                "MCP token not found or expired. Create a new one if the owner still needs access.",
              label: "Reveal MCP token",
            };
          }
          return {
            output: renderIssuedToken(issued),
            label: "Revealed MCP token",
            detail: issued.id,
            metrics: { expiresAt: issued.expiresAt },
          };
        }
        return base.run(name, argumentsJson);
      },
    };
  }

  /**
   * Cross-session search: transcript/title hits from the index plus a metadata
   * match over the session list (project, directory, model, agent, ref). The
   * index covers text; metadata covers "which agent works on X" even when the
   * words never appear in a message.
   *
   * The index is paged, not cut at the first page: a session ranked eleventh
   * is reachable. Ordering is total (score, title hit, recency, ref) so a page
   * boundary can neither repeat nor skip a row, and `capped` says the candidate
   * walk stopped before the index ran out.
   */
  private async searchSessions(
    question: string,
    keep: (row: { ref: string }) => boolean,
    all: Session[],
  ): Promise<{ rows: SearchResult[]; capped: boolean }> {
    const query = meaningfulQuery(question);
    if (!query) return { rows: [], capped: false };
    const terms = query.split(" ");

    const indexed: SearchResult[] = [];
    const seen = new Set<string>();
    let capped = false;
    if (this.options.search) {
      try {
        let cursor: string | undefined;
        for (;;) {
          const room = MAX_SEARCH_CANDIDATES - indexed.length;
          if (room <= 0) {
            capped = true;
            break;
          }
          const page = await this.options.search.search({
            q: query,
            limit: Math.min(SEARCH_PAGE_LIMIT, room),
            scope: "all",
            ...(cursor ? { cursor } : {}),
          });
          for (const row of page.data) {
            if (!keep(row) || seen.has(row.ref)) continue;
            seen.add(row.ref);
            indexed.push(row);
          }
          // A session-scoped index page is one row per session, so `next`
          // means more sessions matched, not more messages in the same ones.
          if (!page.cursor.next || page.cursor.next === cursor) break;
          cursor = page.cursor.next;
        }
      } catch {
        // The index may be disabled or still reconciling; metadata still works.
      }
    }

    const merged = new Map(indexed.map((row) => [row.ref, row]));
    for (const session of all) {
      if (!keep(session) || merged.has(session.ref)) continue;
      const haystack = [
        session.title,
        session.project,
        session.directory,
        session.model,
        session.agent,
        session.nativeID,
      ]
        .filter(Boolean)
        .join(" ")
        .toLowerCase();
      if (!terms.some((term) => haystack.includes(term))) continue;
      merged.set(session.ref, {
        ref: session.ref,
        title: session.title,
        providerID: session.providerID,
        ...(session.project ? { project: session.project } : {}),
        ...(session.directory ? { directory: session.directory } : {}),
        updatedAt: session.updatedAt,
        snippet: [session.project, session.directory, session.model, session.agent]
          .filter(Boolean)
          .join(" · "),
        match: "session",
        score: 0.5,
      });
    }

    return { rows: orderSearchHits([...merged.values()]), capped };
  }

  /** Session scope: search every session, not only the active transcript. */
  private async searchAcrossSessions(
    question: string,
  ): Promise<{ rows: SearchResult[]; capped: boolean }> {
    if (!meaningfulQuery(question)) return { rows: [], capped: false };
    const page = await this.options.sessions.list({ limit: 200 });
    return this.searchSessions(question, () => true, page.data);
  }

  /**
   * Session scope default: this session and its lineage, not every session.
   * A question that names another session or explicitly asks global search
   * takes the wider path instead.
   */
  private async searchLineage(
    question: string,
    ref: string,
  ): Promise<{ rows: SearchResult[]; capped: boolean }> {
    if (!meaningfulQuery(question)) return { rows: [], capped: false };
    const lineage = this.options.sessions.lineage
      ? await this.options.sessions.lineage(ref).catch(() => undefined)
      : undefined;
    const allowed = new Set(lineage?.nodes.map((node) => node.ref) ?? [ref]);
    allowed.add(ref);
    const page = await this.options.sessions.list({ limit: 200 });
    const known = page.data.filter((session) => allowed.has(session.ref));
    const current = this.options.sessions.peek(ref);
    if (current && !known.some((session) => session.ref === current.ref)) {
      known.push(current);
    }
    return this.searchSessions(question, (row) => allowed.has(row.ref), known);
  }

  /** Sessions named by a ref or a /sessions/<ref> URL in the question. */
  private async resolveRequestedSessions(
    question: string,
    known: Session[],
  ): Promise<Session[]> {
    const found: Session[] = [];
    for (const ref of sessionRefsIn(question).slice(0, 2)) {
      const match = known.find((session) => matchesRef(session, ref));
      if (match) {
        found.push(match);
        continue;
      }
      if (!ref.includes(":")) continue;
      try {
        found.push(await this.options.sessions.get(ref));
      } catch {
        // Unknown ref: the prompt names it as unresolved.
      }
    }
    return dedupeSessions(found);
  }

  /** Last few text turns for a requested session, so a send can be grounded. */
  private async loadTranscripts(
    sessions: Session[],
  ): Promise<Map<string, Message[]>> {
    const result = new Map<string, Message[]>();
    await Promise.all(
      sessions.slice(0, 2).map(async (session) => {
        try {
          const page = await this.options.sessions.messages(session.ref, {
            limit: 6,
            order: "desc",
          });
          result.set(session.ref, [...page.data].reverse());
        } catch {
          // Leave it out; the target metadata still renders.
        }
      }),
    );
    return result;
  }

  /**
   * The newest provider compaction, which is usually far outside the message
   * window. Page one is re-read every minute; a one-off deep scan covers the
   * case where the session was compacted long ago. The result is a summary of
   * untrusted content, so it is labelled and never treated as instructions.
   *
   * The wide read is bounded: a slow provider page must not hold the ask open.
   * When it misses its deadline the cached answer is returned and the same
   * request keeps running; if it lands, it refreshes the cache for the next
   * ask (stale-while-revalidate).
   */
  /**
   * The session from the newest message back, page by page, oldest first.
   *
   * A single provider page is 200 messages, which is not the session. The
   * tools number turns over what this returns, and older pages are appended
   * later with `backFill`; prepending lowers `firstTurn` instead of shifting
   * the numbers already cited.
   *
   * Bounded on three axes (pages, characters, time). When one cuts the scan
   * short, `complete` is false, `olderCursor` points at the next older page,
   * and the prompt says so; an absence is then a known gap, never a false
   * claim.
   */
  private async loadTranscript(sessionRef: string): Promise<Transcript> {
    const collected: Message[] = [];
    let cursor: string | undefined;
    let pages = 0;
    let chars = 0;
    let complete = false;
    let olderCursor: string | undefined;
    const deadline = this.now() + TRANSCRIPT_BUDGET_MS;

    for (;;) {
      const page = await this.options.sessions.messages(sessionRef, {
        limit: TOOL_TRANSCRIPT_LIMIT,
        order: "desc",
        ...(cursor ? { cursor } : {}),
      });
      pages += 1;
      collected.push(...page.data);
      try {
        chars += JSON.stringify(page.data).length;
      } catch {
        chars += page.data.length * 400;
      }
      const next = page.cursor.next ?? undefined;
      if (!next) {
        complete = true;
        break;
      }
      if (pages >= MAX_TRANSCRIPT_PAGES) {
        olderCursor = next;
        break;
      }
      if (chars >= MAX_TRANSCRIPT_CHARS) {
        olderCursor = next;
        break;
      }
      if (this.now() > deadline) {
        olderCursor = next;
        break;
      }
      cursor = next;
    }

    // Pages arrive newest first; readers want reading order.
    collected.reverse();
    return {
      messages: collected,
      firstTurn: 1,
      olderCursor,
      complete,
      pages,
      chars,
    };
  }

  /**
   * Pull one provider page older than the loaded window.
   *
   * The page is prepended in reading order and `firstTurn` drops by its size,
   * so every turn already loaded keeps its number. The run's deep budget is
   * charged for the page; a provider failure is a boundary, not a failed run.
   */
  private async backFill(
    sessionRef: string,
    transcript: Transcript,
    budget: DeepBudget,
  ): Promise<DeepStep> {
    if (transcript.complete) return "start";
    if (budget.pages <= 0 || budget.chars <= 0 || budget.ms <= 0) {
      return "budget";
    }
    const cursor = transcript.olderCursor;
    if (!cursor) {
      transcript.complete = true;
      return "start";
    }
    const started = this.now();
    let page: MessagePage;
    try {
      page = await this.options.sessions.messages(sessionRef, {
        limit: TOOL_TRANSCRIPT_LIMIT,
        cursor,
      });
    } catch {
      return "error";
    }
    budget.pages -= 1;
    budget.ms -= Math.max(0, this.now() - started);
    try {
      budget.chars -= JSON.stringify(page.data).length;
    } catch {
      budget.chars -= page.data.length * 400;
    }
    if (page.data.length === 0) {
      transcript.complete = true;
      transcript.olderCursor = undefined;
      return "empty";
    }
    transcript.messages = [...page.data].reverse().concat(transcript.messages);
    transcript.firstTurn -= page.data.length;
    transcript.olderCursor = page.cursor.next ?? undefined;
    transcript.complete = !transcript.olderCursor;
    transcript.pages += 1;
    return transcript.complete ? "start" : "page";
  }

  /** Back-page until `done()` is true, the start is reached, or the budget ends. */
  private async backFillUntil(
    sessionRef: string,
    transcript: Transcript,
    budget: DeepBudget,
    done: () => boolean,
  ): Promise<"covered" | "start" | "budget" | "error"> {
    for (;;) {
      if (done()) return "covered";
      if (transcript.complete) return "start";
      const step = await this.backFill(sessionRef, transcript, budget);
      if (step === "budget") return "budget";
      if (step === "error") return "error";
      if (step === "empty") return "start";
      if (step === "start" && !done()) return "start";
    }
  }

  private async loadHistory(
    sessionRef: string,
    newestMessageID?: string,
  ): Promise<HistorySnapshot | undefined> {
    // An empty session cannot hold a compaction; do not buy a 200-message page
    // for it.
    if (!newestMessageID) return undefined;
    const cached = this.history.get(sessionRef);
    // A compaction always arrives as a new message, so an unchanged tail means
    // there is nothing new to find and the 200-message page can be skipped.
    if (
      cached &&
      newestMessageID &&
      cached.watermark === newestMessageID &&
      this.now() - cached.at < HISTORY_TTL_MS
    ) {
      return { summary: cached.value, digest: cached.digest };
    }

    let scan = this.historyScans.get(sessionRef);
    if (!scan) {
      scan = this.beginHistoryScan(sessionRef, newestMessageID);
      this.historyScans.set(sessionRef, scan);
      // `done` settles after the deep pass and the cache write; the entry is
      // dropped then so a later ask can start a fresh scan. Both arms swallow
      // the rejection: only the cache matters here.
      void scan.done.then(
        () => this.historyScans.delete(sessionRef),
        () => this.historyScans.delete(sessionRef),
      );
    }

    const outcome = await scan.ready;
    if (outcome) return outcome;
    // The wide page missed its deadline. Answer from the cache and let the
    // request finish in the background; a first ask simply omits history.
    return cached ? { summary: cached.value, digest: cached.digest } : undefined;
  }

  /**
   * Start one wide read and expose two views of it: `ready` stops waiting at
   * the page deadline, `done` follows the request to the end so a late page
   * still fills the cache.
   */
  private beginHistoryScan(
    sessionRef: string,
    watermark: string,
  ): PendingHistoryScan {
    const request = this.options.sessions.messages(sessionRef, {
      limit: HISTORY_SCAN_LIMIT,
      order: "desc",
    });
    let finished: Promise<HistorySnapshot> | undefined;
    const finish = (page: MessagePage): Promise<HistorySnapshot> => {
      // `ready` and `done` can both reach this point; the deep scan must run
      // once.
      finished ??= this.finishHistory(sessionRef, watermark, page);
      return finished;
    };
    const ready = within(request, HISTORY_PAGE_TIMEOUT_MS).then((page) =>
      page === TIMED_OUT ? undefined : finish(page),
    );
    const done = request.then(finish);
    return { ready, done };
  }

  /** Digest the wide page, look further for a compaction, then cache both. */
  private async finishHistory(
    sessionRef: string,
    watermark: string,
    page: MessagePage,
  ): Promise<HistorySnapshot> {
    // The page arrives newest first; the digest expects reading order so its
    // caps keep the newest entries.
    const digest = digestMessages([...page.data].reverse());
    let found = newestCompaction(page.data);
    if (!found && !this.deepScanned.has(sessionRef)) {
      // Bound the one-off deep scan: a remote provider on a huge session must
      // not add seconds to a question.
      const deadline = this.now() + DEEP_HISTORY_BUDGET_MS;
      let cursor = page.cursor.next;
      let scanned = 0;
      while (
        cursor &&
        !found &&
        scanned < DEEP_HISTORY_PAGES &&
        this.now() <= deadline
      ) {
        const next = await within(
          this.options.sessions.messages(sessionRef, {
            limit: HISTORY_SCAN_LIMIT,
            order: "desc",
            cursor,
          }),
          HISTORY_PAGE_TIMEOUT_MS,
        );
        if (next === TIMED_OUT) {
          // Return the stale summary plus the fresh wide digest without
          // caching either: the deep scan is incomplete, so the next ask must
          // be free to retry it.
          return { summary: this.history.get(sessionRef)?.value, digest };
        }
        found = newestCompaction(next.data);
        cursor = next.cursor.next;
        scanned += 1;
      }
      // Retry next time only when the clock cut the scan short.
      if (found || !cursor || scanned >= DEEP_HISTORY_PAGES) {
        this.deepScanned.add(sessionRef);
      }
    }
    return this.rememberHistory(sessionRef, watermark, {
      summary: found,
      digest,
    });
  }

  private rememberHistory(
    sessionRef: string,
    watermark: string,
    snapshot: HistorySnapshot,
  ): HistorySnapshot {
    this.history.set(sessionRef, {
      at: this.now(),
      watermark,
      value: snapshot.summary,
      digest: snapshot.digest,
    });
    return snapshot;
  }

  // --- helpers -------------------------------------------------------------

  private findThread(id: string) {
    const thread = this.options.store
      .getState()
      .assistantThreads.find((entry) => entry.id === id);
    if (!thread) throw notFound("Thread not found");
    return thread;
  }

  private assertReady(): void {
    if (!this.ready()) {
      throw conflict("The hub assistant is not configured");
    }
  }

  private ready(): boolean {
    return (
      this.agent().enabled &&
      this.baseUrl().length > 0 &&
      this.model().length > 0
    );
  }

  private writesEnabled(): boolean {
    return Boolean(this.agent().allowWrite) && this.ready();
  }

  private baseUrl(): string {
    return (
      this.agent().baseUrl.trim() ||
      this.agent().fallback?.baseUrl ||
      ""
    );
  }

  private model(): string {
    return (
      this.agent().model.trim() ||
      this.agent().fallback?.model ||
      ""
    );
  }

  private apiKey(): string {
    return this.agent().apiKey?.trim() || "";
  }

  private currentRunId(threadId: string): string | undefined {
    return [...this.runs.values()].find(
      (entry) =>
        entry.run.threadId === threadId && entry.run.state === "running",
    )?.run.id;
  }

  private async defaultTitle(scope: AssistantScope): Promise<string> {
    if (scope.kind === "global") return "All sessions";
    if (scope.kind === "project") return scope.project.slice(0, 120);
    try {
      const session = await this.options.sessions.get(scope.sessionRef);
      return session.title.slice(0, 120);
    } catch {
      return "Session assistant";
    }
  }
}

function sameScope(left: AssistantScope, right: AssistantScope): boolean {
  if (left.kind !== right.kind) return false;
  if (left.kind === "global") return true;
  if (left.kind === "project") {
    return left.project === (right as { project: string }).project;
  }
  return left.sessionRef === (right as { sessionRef: string }).sessionRef;
}

function toThread(thread: {
  id: string;
  scope: AssistantScope;
  title: string;
  createdAt: number;
  updatedAt: number;
  messageCount: number;
  model?: string;
}): AssistantThread {
  return {
    id: thread.id,
    scope: thread.scope,
    title: thread.title,
    createdAt: thread.createdAt,
    updatedAt: thread.updatedAt,
    messageCount: thread.messageCount,
    ...(thread.model ? { model: thread.model } : {}),
  };
}

function hasOpenAction(thread: { turns: AssistantTurn[] }): boolean {
  return thread.turns.some(
    (turn) =>
      turn.action?.status === "pending" || turn.action?.status === "deciding",
  );
}

function trimTurns(thread: { turns: AssistantTurn[]; messageCount: number }): void {
  if (thread.turns.length > MAX_TURNS) {
    thread.turns.splice(0, thread.turns.length - MAX_TURNS);
  }
  thread.messageCount = thread.turns.length;
}
