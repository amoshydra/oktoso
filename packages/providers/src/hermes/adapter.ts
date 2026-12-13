import type {
  Attention,
  AttentionAction,
  CreateSessionInput,
  Message,
  MessagePage,
  MessagePart,
  MessagesQuery,
  ModelOption,
  ProviderCapabilities,
  ProviderHealth,
  ProviderOptions,
  SendResult,
  Session,
  SessionListQuery,
  SessionPage,
  SessionSelectionInput,
  SessionStatus,
} from "@amoshydra/oktoso-contracts";
import type {
  ProviderAdapter,
  ProviderEvent,
  ProviderRunStore,
  ProviderSendInput,
} from "../types";
import { ProviderError } from "../errors";
import {
  decodeOffsetCursor as decodeCursor,
  encodeOffsetCursor as encodeCursor,
} from "../http/cursor";
import { readSse } from "../http/sse";

export interface HermesAdapterOptions {
  id: string;
  baseUrl: string;
  token: string;
  /** Durable run index; Hermes has no endpoint that lists runs. */
  runs?: ProviderRunStore;
}

/**
 * The API-server session. Hermes has no status or project field; status is
 * derived from `end_reason` and the runs this adapter started. Timestamps are
 * epoch seconds as floats.
 */
interface HermesSessionRaw {
  id: string;
  title?: string;
  source?: string;
  model?: string;
  started_at?: number | string;
  ended_at?: number | string | null;
  end_reason?: string | null;
  last_active?: number | string;
  preview?: string | null;
  pinned?: boolean;
  archived?: boolean;
  hidden?: boolean;
  parent_session_id?: string | null;
  message_count?: number;
  input_tokens?: number;
  output_tokens?: number;
  estimated_cost_usd?: number | null;
  actual_cost_usd?: number | null;
}

interface HermesSessionList {
  object?: string;
  data?: HermesSessionRaw[];
  has_more?: boolean;
}

/** One provider in the dashboard's model catalog. */
interface HermesModelProviderRaw {
  slug?: string;
  name?: string;
  authenticated?: boolean;
  models?: unknown;
}

/** `GET /api/model/options`: authenticated providers plus the current pair. */
interface HermesModelOptionsRaw {
  providers?: HermesModelProviderRaw[];
  model?: string;
  provider?: string;
}

interface HermesModelCatalog {
  at: number;
  options: ProviderOptions;
  /** Authenticated provider slug -> its model ids. */
  providers: Map<string, Set<string>>;
  /** Raw model id -> the providers that offer it. */
  modelProviders: Map<string, Set<string>>;
  currentProvider?: string;
}

interface HermesMessageRaw {
  id: number | string;
  session_id?: string;
  role?: string;
  content?: unknown;
  timestamp?: number | string;
  finish_reason?: string | null;
  reasoning?: string | null;
  reasoning_content?: string | null;
  tool_call_id?: string | null;
  tool_calls?: HermesToolCallRaw[] | null;
  tool_name?: string | null;
  display_kind?: string | null;
}

interface HermesToolCallRaw {
  id?: string;
  name?: string;
  status?: string;
  input?: unknown;
  output?: unknown;
  arguments?: unknown;
}

interface HermesMessageList {
  object?: string;
  session_id?: string;
  data?: HermesMessageRaw[];
  pagination?: { limit?: number; offset?: number; order?: string; returned?: number };
}

interface HermesRunRaw {
  object?: string;
  run_id?: string;
  id?: string;
  status?: string;
  session_id?: string;
  created_at?: number | string;
  updated_at?: number | string;
  approval?: Record<string, unknown> | null;
  pending_controls?: HermesControlRaw[] | null;
  output?: unknown;
}

interface HermesControlRaw {
  kind?: string;
  prompt_id?: string;
  request_id?: string;
  execution_generation?: number;
  question?: string;
  choices?: unknown;
  multi_select?: boolean;
  timeout_s?: number;
}

type HermesRunList = { run_id?: string; id?: string; status?: string; object?: string };

interface HermesLiveMessage {
  parts: MessagePart[];
  createdAt: number;
}

interface HermesPendingApproval {
  attentionID: string;
  runID: string;
  requestID?: string;
  /** Canonical approvals require the prompt's execution generation. */
  generation?: number;
  sessionRef: string;
  choices: string[];
  payload: Record<string, unknown>;
}

interface HermesClarification {
  attentionID: string;
  runID: string;
  promptID: string;
  generation?: number;
  sessionRef: string;
  question: string;
  choices: string[];
  multiSelect: boolean;
  createdAt: number;
}

const hermesCapabilities: ProviderCapabilities = {
  list: true,
  read: true,
  send: true,
  steer: true,
  queue: false,
  create: true,
  stream: true,
  interrupt: true,
  compact: false,
  // Approvals and clarify prompts are blocking attention. Clarify is exposed
  // through the run's pending controls for admission-backed runs.
  permissions: true,
  forms: true,
  attachments: false,
  attach: false,
  files: false,
  branches: false,
  fork: false,
  retry: false,
  undo: false,
  redo: false,
  branchEdit: false,
  move: false,
  restoreFiles: false,
  shells: false,
  search: false,
  options: true,
  directory: false,
  markRead: false,
  rename: false,
  delete: true,
};

export class HermesAdapter implements ProviderAdapter {
  readonly id: string;
  readonly type = "hermes";
  readonly capabilities = hermesCapabilities;
  private readonly baseUrl: string;
  private readonly token: string;
  private eventSink?: (event: ProviderEvent) => void;
  /** Latest run per session, from `POST /v1/runs`. */
  private readonly activeRuns = new Map<string, string>();
  /** Event stream controller per run, so interrupt can stop reading. */
  private readonly runStreams = new Map<string, AbortController>();
  /** Approvals seen on a stream and not yet answered, keyed by attention id. */
  private readonly pending = new Map<string, HermesPendingApproval>();
  private readonly live = new Map<string, HermesLiveMessage>();
  /** Live message keys (`sessionRef:messageID`) per run, for terminal cleanup. */
  private readonly runMessages = new Map<string, Set<string>>();
  /** Runs this adapter started, for prompt/control reconciliation. */
  private readonly knownRuns = new Map<string, string>();
  private readonly clarifications = new Map<string, HermesClarification>();
  /** Stored transcript id -> the live id clients already hold, per session. */
  private readonly storedToLive = new Map<string, string>();
  /** The live assistant id per run, whether declared or synthesized. */
  private readonly runLiveIDs = new Map<string, string>();
  /** Text streamed through `message.delta`, for the completion projection. */
  private readonly runAssistantText = new Map<string, string>();
  private readonly runs?: ProviderRunStore;
  /** Runs loaded from the store; verified against the provider once. */
  private readonly restoredRuns = new Set<string>();
  /** Dashboard model catalog, refreshed on demand. */
  private catalog?: HermesModelCatalog;
  /** In-process per-session selections, so a refresh keeps the chosen provider. */
  private readonly selectedModels = new Map<
    string,
    { provider: string; model: string }
  >();

  constructor(options: HermesAdapterOptions) {
    this.id = options.id;
    this.baseUrl = options.baseUrl.replace(/\/+$/, "");
    this.token = options.token;
    this.runs = options.runs;
    const cutoff = Date.now() - 24 * 60 * 60 * 1_000;
    for (const record of this.runs?.list(this.id) ?? []) {
      if (record.updatedAt !== undefined && record.updatedAt < cutoff) continue;
      this.knownRuns.set(record.runID, record.sessionRef);
      const separator = record.sessionRef.indexOf(":");
      const nativeID =
        separator >= 0
          ? record.sessionRef.slice(separator + 1)
          : record.sessionRef;
      this.activeRuns.set(nativeID, record.runID);
      this.restoredRuns.add(record.runID);
    }
  }

  async subscribe(
    onEvent: Parameters<NonNullable<ProviderAdapter["subscribe"]>>[0],
    signal: AbortSignal,
  ): Promise<() => void> {
    this.eventSink = onEvent;
    const clear = () => {
      if (this.eventSink === onEvent) this.eventSink = undefined;
      this.live.clear();
      // A superseded adapter must stop consuming run streams; the registry
      // subscribes the new instance, which resumes from the stream itself.
      for (const controller of this.runStreams.values()) controller.abort();
      this.runStreams.clear();
    };
    signal.addEventListener("abort", clear, { once: true });
    this.resumeRuns();
    return () => {
      clear();
      signal.removeEventListener("abort", clear);
    };
  }

  async health(signal: AbortSignal): Promise<ProviderHealth> {
    try {
      const payload = await this.request<{
        version?: unknown;
        object?: unknown;
        auth?: unknown;
      }>("/v1/capabilities", {}, signal);
      return {
        status: "online",
        ...(typeof payload?.version === "string" ? { version: payload.version } : {}),
      };
    } catch (error) {
      if (error instanceof ProviderError && error.code === "provider_auth_error") {
        return { status: "auth-error", message: error.message };
      }
      return {
        status: "offline",
        message: error instanceof Error ? error.message : String(error),
      };
    }
  }

  async getOptions(signal: AbortSignal): Promise<ProviderOptions> {
    return (await this.ensureModelCatalog(signal)).options;
  }

  async listSessions(
    query: SessionListQuery,
    signal: AbortSignal,
  ): Promise<SessionPage> {
    await this.verifyRestored(signal);
    const search = query.q?.trim();
    const rows = await this.sessionRows(search, signal);
    // The hub merges provider search results without re-checking the needle,
    // so filter locally too in case the server ignored `title`.
    const needle = search?.toLowerCase();
    const filtered = needle
      ? rows.filter((row) => sessionMatches(row, needle))
      : rows;
    const offset = decodeCursor(query.cursor);
    const limit = Math.min(Math.max(query.limit ?? 200, 1), 200);
    const page = filtered.slice(offset, offset + limit);
    return {
      data: page.map((row) => this.toSession(row)),
      cursor: {
        next: offset + limit < filtered.length ? encodeCursor(offset + limit) : null,
        previous: offset > 0 ? encodeCursor(Math.max(0, offset - limit)) : null,
      },
    };
  }

  async getSession(ref: string, signal: AbortSignal): Promise<Session> {
    await this.verifyRestored(signal);
    const nativeID = this.nativeID(ref);
    const [payload] = await Promise.all([
      this.request<HermesSessionRaw | { session?: HermesSessionRaw }>(
        `/api/sessions/${encodeURIComponent(nativeID)}`,
        {},
        signal,
      ),
      this.ensureModelCatalog(signal).catch(() => undefined),
    ]);
    const row = unwrapSession(payload);
    if (!row?.id) {
      throw new ProviderError("not_found", "Hermes session not found", {
        retryable: false,
      });
    }
    return this.toSession(row);
  }

  async deleteSession(ref: string, signal: AbortSignal): Promise<void> {
    const nativeID = this.nativeID(ref);
    await this.request<void>(
      `/api/sessions/${encodeURIComponent(nativeID)}`,
      {},
      signal,
      "DELETE",
    );
    this.selectedModels.delete(nativeID);
  }

  async getMessages(
    ref: string,
    query: MessagesQuery,
    signal: AbortSignal,
  ): Promise<MessagePage> {
    const nativeID = this.nativeID(ref);
    const offset = decodeCursor(query.cursor);
    const limit = Math.min(Math.max(query.limit ?? 100, 1), 200);
    const payload = await this.request<HermesMessageList>(
      `/api/sessions/${encodeURIComponent(nativeID)}/messages`,
      {
        limit: String(limit),
        offset: String(offset),
        order: query.order === "desc" ? "latest" : "oldest",
      },
      signal,
    );
    const rows = (payload?.data ?? []).filter(
      (row) => row?.role !== "session_meta",
    );
    // Hermes returns the `latest` window in chronological order; the hub
    // contract wants a `desc` page newest-first, so reverse it here.
    const ordered = query.order === "desc" ? [...rows].reverse() : rows;
    const returned = payload?.pagination?.returned ?? rows.length;
    return {
      data: ordered.map((row) => this.toMessage(ref, row)),
      cursor: {
        next: returned >= limit ? encodeCursor(offset + returned) : null,
        previous: offset > 0 ? encodeCursor(Math.max(0, offset - limit)) : null,
      },
    };
  }

  async createSession(
    input: CreateSessionInput,
    signal: AbortSignal,
  ): Promise<Session> {
    const requestedModel = input.model?.trim();
    const selection = requestedModel
      ? await this.resolveModelSelection(requestedModel, signal)
      : undefined;
    if (requestedModel && !selection) {
      throw new ProviderError(
        "invalid_request",
        "Unknown Hermes model selection",
      );
    }
    const payload = await this.request<
      HermesSessionRaw | { session?: HermesSessionRaw }
    >("/api/sessions", {}, signal, "POST", { title: input.title });
    const row = unwrapSession(payload);
    if (!row?.id) {
      throw new ProviderError(
        "internal",
        "Hermes did not return a session id",
      );
    }
    const session = { ...this.toSession(row), unread: false };
    if (!selection) return session;

    try {
      await this.lockSessionModel(row.id, selection, signal);
    } catch (error) {
      const failure = error instanceof Error ? error.message : String(error);
      throw new ProviderError(
        "internal",
        `Session ${session.ref} was created, but the model lock failed: ${failure}`,
        {
          retryable: false,
          details: { ref: session.ref },
          cause: error,
        },
      );
    }
    return { ...session, model: `${selection.provider}/${selection.model}` };
  }

  async setSessionOptions(
    ref: string,
    input: SessionSelectionInput,
    signal: AbortSignal,
  ): Promise<void> {
    if (input.agent) {
      throw new ProviderError(
        "unsupported",
        "Hermes does not support changing the session agent",
      );
    }
    const model = input.model?.trim();
    if (!model) return;
    const nativeID = this.nativeID(ref);
    const selection = await this.resolveModelSelection(model, signal, nativeID);
    if (!selection) {
      throw new ProviderError(
        "invalid_request",
        "Unknown Hermes model selection",
      );
    }
    await this.lockSessionModel(nativeID, selection, signal);
  }

  private async lockSessionModel(
    nativeID: string,
    selection: { provider: string; model: string },
    signal: AbortSignal,
  ): Promise<void> {
    await this.request(
      `/api/sessions/${encodeURIComponent(nativeID)}/model`,
      {},
      signal,
      "POST",
      { provider: selection.provider, model: selection.model },
    );
    this.selectedModels.set(nativeID, selection);
  }

  async sendMessage(
    ref: string,
    input: ProviderSendInput,
    signal: AbortSignal,
  ): Promise<SendResult> {
    const nativeID = this.nativeID(ref);

    if (input.delivery === "steer") {
      const runID = this.activeRuns.get(nativeID);
      if (!runID) {
        throw new ProviderError(
          "conflict",
          "Hermes has no active run to steer",
          { retryable: false },
        );
      }
      await this.request(
        `/v1/runs/${encodeURIComponent(runID)}/steer`,
        {},
        signal,
        "POST",
        { message: input.text },
      );
      return { accepted: true, delivery: "steer" };
    }
    if (input.delivery === "queue") {
      throw new ProviderError(
        "unsupported",
        "Hermes does not queue messages",
      );
    }

    // The selection is a `provider/model` string from the hub. Hermes accepts
    // a model per run; the session lock alone does not reach `/v1/runs`.
    const selection = input.model
      ? await this.resolveModelSelection(
          input.model,
          signal,
          nativeID,
        ).catch(() => undefined)
      : undefined;

    // A run returns its id immediately, so interrupt and steer can address it.
    // The event stream is read in the background; send itself resolves once the
    // provider accepted the run, like OpenCode's prompt.
    const created = await this.request<HermesRunList>(
      "/v1/runs",
      {},
      signal,
      "POST",
      {
        input: input.text,
        session_id: nativeID,
        ...(selection
          ? { model: selection.model, provider: selection.provider }
          : {}),
      },
    );
    const runID = created?.run_id ?? created?.id;
    if (!runID) {
      throw new ProviderError("internal", "Hermes did not return a run id");
    }
    this.activeRuns.set(nativeID, runID);
    this.knownRuns.set(runID, ref);
    this.persistRuns();
    const controller = new AbortController();
    this.runStreams.set(runID, controller);
    void this.followRun(ref, nativeID, runID, controller);
    return { accepted: true };
  }

  async interrupt(ref: string, signal: AbortSignal): Promise<void> {
    const nativeID = this.nativeID(ref);
    const runID = this.activeRuns.get(nativeID);
    if (!runID) {
      throw new ProviderError(
        "not_found",
        "Hermes has no active run for this session",
        { retryable: false },
      );
    }
    await this.request(
      `/v1/runs/${encodeURIComponent(runID)}/stop`,
      {},
      signal,
      "POST",
      {},
    );
    this.runStreams.get(runID)?.abort();
    this.runStreams.delete(runID);
    this.dropRun(runID);
  }

  async listAttention(
    _directories: string[],
    signal: AbortSignal,
  ): Promise<Attention[]> {
    await this.verifyRestored(signal);
    const runIDs = new Set<string>(this.knownRuns.keys());
    for (const item of this.pending.values()) runIDs.add(item.runID);
    for (const item of this.clarifications.values()) runIDs.add(item.runID);

    const details = new Map<string, HermesRunRaw | null | undefined>();
    await Promise.all(
      [...runIDs].map(async (runID) => {
        details.set(runID, await this.runDetail(runID, signal));
      }),
    );

    for (const [runID, detail] of details) {
      // `undefined` is a transient read failure: keep the cards we already have.
      if (detail === undefined) continue;
      const sessionRef =
        this.knownRuns.get(runID) ??
        [...this.pending.values()].find((item) => item.runID === runID)
          ?.sessionRef ??
        [...this.clarifications.values()].find((item) => item.runID === runID)
          ?.sessionRef;
      if (detail === null) {
        this.forgetRun(runID);
        continue;
      }
      if (isTerminalRunStatus(detail.status)) {
        this.dropRun(runID);
        continue;
      }

      const session = sessionRef ?? `${this.id}:${detail.session_id ?? ""}`;
      const controls = Array.isArray(detail.pending_controls)
        ? detail.pending_controls
        : undefined;

      // Approvals and clarify prompts share one envelope in `pending_controls`
      // for admission-backed runs. A clarify alone leaves the run "running",
      // so never infer questions from status.
      if (controls) {
        const approvalIDs = new Set<string>();
        for (const control of controls) {
          if (control.kind !== "approval" || !sessionRef) continue;
          const item = approvalFromControl(runID, sessionRef, control);
          if (!item) continue;
          approvalIDs.add(item.attentionID);
          if (!this.pending.has(item.attentionID)) {
            this.pending.set(item.attentionID, item);
          }
        }
        // Keep a stream card while the projection lags behind the event.
        if (approvalIDs.size > 0 || detail.status !== "waiting_for_approval") {
          for (const [id, item] of this.pending) {
            if (item.runID === runID && !approvalIDs.has(id)) {
              this.pending.delete(id);
            }
          }
        }
      } else if (detail.status === "waiting_for_approval" && detail.approval) {
        // Runs without an admission row expose no `pending_controls`; fall back
        // to the in-memory approval object when present.
        const requestID = stringField(detail.approval, "request_id");
        const attentionID = `approval:${runID}:${requestID ?? "pending"}`;
        if (![...this.pending.values()].some((item) => item.runID === runID)) {
          this.pending.set(attentionID, {
            attentionID,
            runID,
            ...(requestID ? { requestID } : {}),
            sessionRef: session,
            choices: choicesFrom(detail.approval.choices, ["once", "deny"]),
            payload: {
              ...detail.approval,
              run_id: runID,
              ...(requestID ? { request_id: requestID } : {}),
            },
          });
        }
      } else if (!controls) {
        for (const [id, item] of this.pending) {
          if (item.runID === runID) this.pending.delete(id);
        }
      }

      const seen = new Set<string>();
      for (const control of controls ?? []) {
        if (!sessionRef) continue;
        const item = this.toClarification(runID, sessionRef, control);
        if (!item) continue;
        seen.add(item.attentionID);
        this.clarifications.set(item.attentionID, item);
      }
      for (const [id, item] of this.clarifications) {
        if (item.runID === runID && !seen.has(id)) this.clarifications.delete(id);
      }
    }

    return [
      ...[...this.pending.values()].map((item) => this.attentionFor(item)),
      ...[...this.clarifications.values()].map((item) =>
        this.clarificationAttention(item),
      ),
    ];
  }

  async actOnAttention(
    id: string,
    action: string,
    payload: unknown,
    signal: AbortSignal,
  ): Promise<void> {
    const clarification =
      this.clarifications.get(id) ?? parseClarifyID(id);
    if (clarification) {
      const answer = answerFrom(payload);
      const generation =
        "generation" in clarification ? clarification.generation : undefined;
      if (generation === undefined) {
        throw new ProviderError(
          "invalid_request",
          "Hermes clarify prompt is missing its execution generation",
        );
      }
      await this.request(
        `/v1/runs/${encodeURIComponent(clarification.runID)}/clarify`,
        {},
        signal,
        "POST",
        {
          // The clarify endpoint enforces exactly these three keys.
          request_id: clarification.promptID,
          execution_generation: generation,
          answer,
        },
      );
      this.clarifications.delete(id);
      return;
    }

    const item = this.pending.get(id);
    const runID = item?.runID ?? parseAttentionID(id)?.runID;
    if (!runID) {
      throw new ProviderError(
        "invalid_request",
        "Hermes attention id is missing a run",
      );
    }
    const choice = chooseAction(action, item?.choices);
    if (!choice) {
      throw new ProviderError(
        "unsupported",
        `Hermes does not offer the attention action ${action}`,
      );
    }
    const requestID = item?.requestID ?? parseAttentionID(id)?.requestID;
    const generation = item?.generation;
    await this.request(
      `/v1/runs/${encodeURIComponent(runID)}/approval`,
      {},
      signal,
      "POST",
      // Canonical owners require exactly request_id, execution_generation and
      // choice; legacy owners take the choice with an optional request id.
      generation !== undefined && requestID
        ? {
            request_id: requestID,
            execution_generation: generation,
            choice,
          }
        : {
            choice,
            ...(requestID ? { request_id: requestID } : {}),
          },
    );
    if (item) this.pending.delete(item.attentionID);
  }

  /**
   * Read `GET /v1/runs/{id}/events`, resuming from the last event id if the
   * connection drops before the run ends.
   */
  private async followRun(
    ref: string,
    nativeID: string,
    runID: string,
    controller: AbortController,
  ): Promise<void> {
    let lastEventID: string | undefined;
    let lastSeq: number | undefined;
    const seen = new Set<string>();
    let finished = false;
    let attempt = 0;
    try {
      while (!controller.signal.aborted) {
        let received = false;
        try {
          const response = await fetch(
            this.url(
              `/v1/runs/${encodeURIComponent(runID)}/events`,
              lastSeq !== undefined ? { last_seq: String(lastSeq) } : {},
            ),
            {
              headers: {
                ...this.authHeaders(),
                Accept: "text/event-stream",
                ...(lastEventID ? { "Last-Event-ID": lastEventID } : {}),
              },
              signal: controller.signal,
            },
          );
          if (
            response.status === 401 ||
            response.status === 403 ||
            response.status === 404 ||
            !response.ok ||
            !response.body
          ) {
            break;
          }
          await readSse(
            response.body,
            (message) => {
              if (finished || message.data === "[DONE]") return;
              let payload: Record<string, unknown>;
              try {
                payload = JSON.parse(message.data) as Record<string, unknown>;
              } catch {
                return;
              }
              const seq =
                typeof payload.seq === "number" ? payload.seq : undefined;
              // Frames may carry the sequence only in `data.seq`; dedupe on
              // either the SSE id or the payload sequence.
              const key = message.id ?? (seq !== undefined ? `seq:${seq}` : undefined);
              if (key) {
                if (seen.has(key)) return;
                seen.add(key);
                if (message.id) lastEventID = message.id;
              }
              if (seq !== undefined) lastSeq = seq;
              const kind =
                message.event ??
                (typeof payload.event === "string" ? payload.event : "");
              if (kind === "done") {
                finished = true;
                return;
              }
              received = true;
              this.handleEvent(ref, nativeID, runID, kind, payload);
              if (
                kind === "run.completed" ||
                kind === "run.failed" ||
                kind === "run.cancelled"
              ) {
                finished = true;
              }
            },
            controller.signal,
          );
        } catch {
          if (controller.signal.aborted) break;
        }
        if (finished || controller.signal.aborted) break;
        // A stream that closes without a terminal event is resumed from the
        // last event id. Stop when a reconnect yields nothing new.
        attempt += 1;
        if (!received || attempt > 5) break;
        await abortableDelay(
          controller.signal,
          Math.min(2_000, 250 * 2 ** (attempt - 1)),
        );
      }
    } finally {
      if (this.runStreams.get(runID) === controller) {
        this.runStreams.delete(runID);
      }
      // A closed stream is not a finished run: keep the run addressable until
      // the provider reports a terminal status or 404.
    }
  }

  private handleEvent(
    sessionRef: string,
    nativeID: string,
    runID: string,
    kind: string,
    payload: Record<string, unknown>,
  ): void {
    switch (kind) {
      case "run.started":
        return;
      case "message.started": {
        const raw = payload.message as { id?: unknown } | undefined;
        const messageID =
          (typeof raw?.id === "string" && raw.id) ||
          stringField(payload, "message_id");
        if (!messageID) return;
        this.runLiveIDs.set(runID, messageID);
        this.trackMessage(runID, sessionRef, messageID);
        this.ensureLive(sessionRef, messageID);
        this.emitLive(sessionRef, messageID, "message.created");
        return;
      }
      case "message.delta": {
        // Some API-server builds stream the assistant text as one run-scoped
        // delta stream with no message id. Synthesize a stable live id and let
        // the completion projection map it onto the stored row.
        const delta = typeof payload.delta === "string" ? payload.delta : "";
        if (!delta) return;
        const messageID =
          this.runLiveIDs.get(runID) ?? `${runID}:assistant`;
        this.runLiveIDs.set(runID, messageID);
        this.runAssistantText.set(
          runID,
          `${this.runAssistantText.get(runID) ?? ""}${delta}`,
        );
        this.trackMessage(runID, sessionRef, messageID);
        this.appendText(sessionRef, messageID, delta);
        return;
      }
      case "assistant.delta": {
        const messageID = stringField(payload, "message_id");
        const delta = typeof payload.delta === "string" ? payload.delta : "";
        if (!messageID || !delta) return;
        this.runLiveIDs.set(runID, messageID);
        this.runAssistantText.set(
          runID,
          `${this.runAssistantText.get(runID) ?? ""}${delta}`,
        );
        this.trackMessage(runID, sessionRef, messageID);
        this.appendText(sessionRef, messageID, delta);
        return;
      }
      case "assistant.commentary": {
        const messageID = stringField(payload, "message_id");
        const text = typeof payload.text === "string" ? payload.text : "";
        if (!messageID || !text || payload.already_streamed === true) return;
        this.trackMessage(runID, sessionRef, messageID);
        this.appendText(sessionRef, messageID, text);
        return;
      }
      case "tool.started":
      case "tool.completed":
      case "tool.failed": {
        const messageID = stringField(payload, "message_id");
        if (!messageID) return;
        this.trackMessage(runID, sessionRef, messageID);
        this.upsertTool(sessionRef, messageID, kind, payload);
        return;
      }
      case "tool.progress":
        return;
      case "assistant.completed": {
        const messageID = stringField(payload, "message_id");
        if (!messageID) return;
        const content =
          typeof payload.content === "string" ? payload.content : undefined;
        this.completeLive(sessionRef, messageID, content);
        // The live parts and ids are a projection. Once the provider has the
        // row, emit that projection so a refetch does not look like a second
        // message.
        void this.finishFromProvider(sessionRef, messageID, content);
        this.runLiveIDs.delete(runID);
        this.runAssistantText.delete(runID);
        return;
      }
      case "approval.request": {
        this.handleApproval(sessionRef, payload);
        return;
      }
      case "replay.truncated": {
        // The provider's replay ring lost events; ask the hub to refresh the
        // transcript instead of pretending the stream was complete.
        this.eventSink?.({
          type: "session.updated",
          sessionRef,
          data: { eventType: "run.replay.truncated" },
          at: Date.now(),
        });
        return;
      }
      case "run.failed":
      case "run.cancelled":
      case "run.completed": {
        // A delta-only build never sends assistant.completed. Project the
        // streamed text onto the stored row before the run is forgotten.
        const liveID = this.runLiveIDs.get(runID);
        const text = this.runAssistantText.get(runID);
        if (liveID && text) {
          void this.finishFromProvider(sessionRef, liveID, text);
        }
        this.runLiveIDs.delete(runID);
        this.runAssistantText.delete(runID);
        this.dropRun(runID);
        return;
      }
      default:
        return;
    }
  }

  private trackMessage(
    runID: string,
    sessionRef: string,
    messageID: string,
  ): void {
    let keys = this.runMessages.get(runID);
    if (!keys) {
      keys = new Set();
      this.runMessages.set(runID, keys);
    }
    keys.add(`${sessionRef}:${messageID}`);
  }

  /** Drop live messages and pending approvals for a run that ended. */
  private clearRun(runID: string): void {
    const keys = this.runMessages.get(runID);
    if (keys) {
      for (const key of keys) this.live.delete(key);
      this.runMessages.delete(runID);
    }
    for (const [id, item] of this.pending) {
      if (item.runID === runID) this.pending.delete(id);
    }
    for (const [id, item] of this.clarifications) {
      if (item.runID === runID) this.clarifications.delete(id);
    }
    this.runLiveIDs.delete(runID);
    this.runAssistantText.delete(runID);
  }

  private forgetRun(runID: string): void {
    this.dropRun(runID);
  }

  /**
   * A durable run is only trusted until the provider confirms it. Verify once
   * on the first read so a run that ended while the hub was down cannot leave
   * the session reporting running and make the next send a Steer.
   */
  private async verifyRestored(signal: AbortSignal): Promise<void> {
    if (this.restoredRuns.size === 0) return;
    const runIDs = [...this.restoredRuns];
    this.restoredRuns.clear();
    await Promise.all(
      runIDs.map(async (runID) => {
        const detail = await this.runDetail(runID, signal);
        if (detail === undefined) {
          this.restoredRuns.add(runID);
          return;
        }
        if (
          detail === null ||
          isTerminalRunStatus(detail.status)
        ) {
          this.dropRun(runID, { persist: false });
        }
      }),
    );
    this.persistRuns();
  }

  /** Resume the event stream for every run that survived a restart. */
  private resumeRuns(): void {
    for (const [runID, sessionRef] of this.knownRuns) {
      if (this.runStreams.has(runID)) continue;
      const separator = sessionRef.indexOf(":");
      const nativeID =
        separator >= 0 ? sessionRef.slice(separator + 1) : sessionRef;
      const controller = new AbortController();
      this.runStreams.set(runID, controller);
      void this.followRun(sessionRef, nativeID, runID, controller);
    }
  }

  private dropRun(
    runID: string,
    options: { persist?: boolean } = {},
  ): void {
    this.knownRuns.delete(runID);
    for (const [nativeID, active] of this.activeRuns) {
      if (active === runID) this.activeRuns.delete(nativeID);
    }
    this.clearRun(runID);
    if (options.persist !== false) this.persistRuns();
  }

  /** Write the run index; IDs only, capped so a crash loop cannot grow it. */
  private persistRuns(): void {
    if (!this.runs) return;
    const active = new Set(this.activeRuns.values());
    const records = [...this.knownRuns]
      .slice(-50)
      .map(([runID, sessionRef]) => ({
        runID,
        sessionRef,
        ...(active.has(runID)
          ? { status: "running" as const }
          : { status: "idle" as const }),
        updatedAt: Date.now(),
      }));
    void this.runs.replace(this.id, records).catch(() => undefined);
  }

  private toClarification(
    runID: string,
    sessionRef: string,
    control: HermesControlRaw,
  ): HermesClarification | undefined {
    if (control.kind !== "clarify") return undefined;
    const promptID =
      typeof control.prompt_id === "string"
        ? control.prompt_id
        : typeof control.request_id === "string"
          ? control.request_id
          : undefined;
    if (!promptID) return undefined;
    return {
      attentionID: `clarify:${runID}:${promptID}`,
      runID,
      promptID,
      ...(typeof control.execution_generation === "number"
        ? { generation: control.execution_generation }
        : {}),
      sessionRef,
      question:
        typeof control.question === "string" && control.question.trim()
          ? control.question
          : "Hermes has a question",
      choices: choicesFrom(control.choices),
      multiSelect: control.multi_select === true,
      createdAt: Date.now(),
    };
  }

  private clarificationAttention(item: HermesClarification): Attention {
    const options = item.choices.map((value) => ({ value, label: value }));
    const type = item.multiSelect ? "multiselect" : "select";
    return {
      id: item.attentionID,
      sessionRef: item.sessionRef,
      type: "question",
      priority: "blocking",
      title: "Hermes question",
      summary: item.question,
      createdAt: item.createdAt,
      actions: [{ id: "answer", label: "Answer", style: "primary" }],
      fields: [
        {
          id: "answer",
          label: "Answer",
          type: options.length > 0 ? type : "text",
          required: true,
          ...(options.length > 0 ? { options, custom: true } : {}),
        },
      ],
      payload: {
        runID: item.runID,
        promptID: item.promptID,
        ...(item.generation !== undefined
          ? { executionGeneration: item.generation }
          : {}),
      },
    };
  }

  private handleApproval(
    sessionRef: string,
    payload: Record<string, unknown>,
  ): void {
    const runID = stringField(payload, "run_id");
    if (!runID) return;
    const requestID = stringField(payload, "request_id");
    const attentionID = `approval:${runID}:${requestID ?? "pending"}`;
    const choices = Array.isArray(payload.choices)
      ? payload.choices.filter(
          (choice): choice is string => typeof choice === "string",
        )
      : ["once", "deny"];
    const generation =
      typeof payload.execution_generation === "number"
        ? payload.execution_generation
        : undefined;
    const item: HermesPendingApproval = {
      attentionID,
      runID,
      ...(requestID ? { requestID } : {}),
      ...(generation !== undefined ? { generation } : {}),
      sessionRef,
      choices: choices.length > 0 ? choices : ["once", "deny"],
      payload,
    };
    this.pending.set(attentionID, item);
    const attention = this.attentionFor(item);
    this.eventSink?.({
      type: "attention.created",
      sessionRef,
      attentionID,
      data: { attention },
      at: Date.now(),
    });
  }

  private attentionFor(item: HermesPendingApproval): Attention {
    const description =
      stringField(item.payload, "description") ??
      stringField(item.payload, "command") ??
      "";
    return {
      id: item.attentionID,
      sessionRef: item.sessionRef,
      type: "approval",
      priority: "blocking",
      title:
        stringField(item.payload, "title") ??
        `Approve ${stringField(item.payload, "tool_name") ?? "Hermes tool"}`,
      summary: description,
      createdAt: toMillis(item.payload.timestamp),
      actions: item.choices.map(approvalAction),
      payload: {
        runID: item.runID,
        ...(item.requestID ? { requestID: item.requestID } : {}),
        choices: item.choices,
      },
    };
  }

  private ensureLive(sessionRef: string, messageID: string): HermesLiveMessage {
    const key = `${sessionRef}:${messageID}`;
    const existing = this.live.get(key);
    if (existing) return existing;
    const created: HermesLiveMessage = { parts: [], createdAt: Date.now() };
    this.live.set(key, created);
    return created;
  }

  private appendText(
    sessionRef: string,
    messageID: string,
    delta: string,
  ): void {
    const key = `${sessionRef}:${messageID}`;
    const existing = this.live.get(key);
    const first = !existing;
    const state = this.ensureLive(sessionRef, messageID);
    const last = state.parts.at(-1);
    if (last?.type === "text") {
      last.text += delta;
    } else {
      state.parts.push({ type: "text", text: delta });
    }
    this.emitLive(
      sessionRef,
      messageID,
      first ? "message.created" : "message.updated",
    );
  }

  private upsertTool(
    sessionRef: string,
    messageID: string,
    kind: "tool.started" | "tool.completed" | "tool.failed",
    payload: Record<string, unknown>,
  ): void {
    const name = stringField(payload, "tool_name") ?? "tool";
    const callID =
      stringField(payload, "tool_call_id") ??
      stringField(payload, "call_id");
    const status =
      kind === "tool.started" ? "running" : kind === "tool.failed" ? "failed" : "completed";
    const preview =
      typeof payload.preview === "string" ? payload.preview : undefined;
    const state = this.ensureLive(sessionRef, messageID);
    const running = state.parts.find(
      (part): part is Extract<MessagePart, { type: "tool" }> =>
        part.type === "tool" &&
        (callID ? part.id === callID : part.name === name) &&
        part.status === "running",
    );
    if (running) {
      running.status = status;
      if (preview !== undefined) running.output = preview;
    } else {
      state.parts.push({
        type: "tool",
        id: callID ?? `${messageID}:${name}:${state.parts.length}`,
        name,
        status,
        ...(payload.args !== undefined ? { input: payload.args } : {}),
        ...(preview !== undefined ? { output: preview } : {}),
      });
    }
    this.emitLive(sessionRef, messageID, "message.updated");
  }

  private completeLive(
    sessionRef: string,
    messageID: string,
    content: string | undefined,
  ): void {
    const key = `${sessionRef}:${messageID}`;
    const state = this.live.get(key) ?? this.ensureLive(sessionRef, messageID);
    if (content !== undefined) {
      // Replace the streamed text but keep tools and any other part kinds.
      const rest = state.parts.filter((part) => part.type !== "text");
      state.parts = [
        ...(content ? [{ type: "text" as const, text: content }] : []),
        ...rest,
      ];
    }
    this.emitLive(sessionRef, messageID, "message.updated", Date.now());
    this.live.delete(key);
  }

  /**
   * The live message is a projection; the stored row is the truth once the run
   * completes. Emit the stored projection under the live id and remember the
   * mapping so later transcript reads keep that identity.
   */
  private async finishFromProvider(
    sessionRef: string,
    liveID: string,
    content: string | undefined,
  ): Promise<void> {
    try {
      const page = await this.getMessages(
        sessionRef,
        { limit: 5, order: "desc" },
        AbortSignal.timeout(10_000),
      );
      const expected = content?.trim();
      const target = page.data.find(
        (message) =>
          message.role === "assistant" &&
          (expected === undefined || messageText(message) === expected),
      );
      if (!target) return;
      this.storedToLive.set(`${sessionRef}:${target.id}`, liveID);
      while (this.storedToLive.size > 500) {
        const oldest = this.storedToLive.keys().next().value;
        if (oldest === undefined) break;
        this.storedToLive.delete(oldest);
      }
      const completed: Message = {
        ...target,
        id: liveID,
        sessionRef,
        completedAt: target.completedAt ?? Date.now(),
      };
      delete (completed as { streaming?: boolean }).streaming;
      this.eventSink?.({
        type: "message.updated",
        sessionRef,
        data: { message: completed },
        at: Date.now(),
      });
    } catch {
      // Completion still shows the live projection; the next read reconciles.
    }
  }

  private emitLive(
    sessionRef: string,
    messageID: string,
    type: "message.created" | "message.updated",
    completedAt?: number,
  ): void {
    const state = this.live.get(`${sessionRef}:${messageID}`);
    if (!state) return;
    const message = buildMessage({
      id: messageID,
      sessionRef,
      role: "assistant",
      parts: state.parts.map((part) => ({ ...part })),
      createdAt: state.createdAt,
      ...(completedAt !== undefined
        ? { completedAt }
        : { streaming: true }),
    });
    this.eventSink?.({
      type,
      sessionRef,
      data: { message },
      at: Date.now(),
    });
  }

  private async runDetail(
    runID: string,
    signal: AbortSignal,
  ): Promise<HermesRunRaw | null | undefined> {
    try {
      const payload = await this.request<HermesRunRaw>(
        `/v1/runs/${encodeURIComponent(runID)}`,
        {},
        signal,
      );
      return payload ?? null;
    } catch (error) {
      if (error instanceof ProviderError && error.code === "not_found") {
        return null;
      }
      // A transient read failure must not hide an approval or question card.
      return undefined;
    }
  }

  private async ensureModelCatalog(
    signal: AbortSignal,
  ): Promise<HermesModelCatalog> {
    const ttlMs = 60_000;
    if (this.catalog && Date.now() - this.catalog.at < ttlMs) {
      return this.catalog;
    }
    const payload = await this.request<HermesModelOptionsRaw>(
      "/api/model/options",
      {},
      signal,
    );
    const models: ModelOption[] = [];
    const providers = new Map<string, Set<string>>();
    const modelProviders = new Map<string, Set<string>>();
    const seen = new Set<string>();
    for (const provider of payload.providers ?? []) {
      const slug = typeof provider.slug === "string" ? provider.slug.trim() : "";
      if (!slug || provider.authenticated !== true) continue;
      if (!Array.isArray(provider.models)) continue;
      const providerModels = providers.get(slug) ?? new Set<string>();
      providers.set(slug, providerModels);
      for (const value of provider.models) {
        if (typeof value !== "string") continue;
        const model = value.trim();
        if (!model) continue;
        providerModels.add(model);
        const id = `${slug}/${model}`;
        if (seen.has(id)) continue;
        seen.add(id);
        models.push({ id, label: model, provider: slug });
        const owners = modelProviders.get(model) ?? new Set<string>();
        owners.add(slug);
        modelProviders.set(model, owners);
      }
    }

    const currentProvider =
      typeof payload.provider === "string" ? payload.provider.trim() : "";
    const currentModel =
      typeof payload.model === "string" ? payload.model.trim() : "";
    const currentID =
      currentProvider && currentModel
        ? `${currentProvider}/${currentModel}`
        : undefined;
    const options: ProviderOptions = {
      agents: [],
      models,
      directories: [],
      ...(currentID && models.some((model) => model.id === currentID)
        ? { defaults: { model: currentID } }
        : {}),
    };
    this.catalog = {
      at: Date.now(),
      options,
      providers,
      modelProviders,
      ...(currentProvider ? { currentProvider } : {}),
    };
    return this.catalog;
  }

  /**
   * Resolve a hub `provider/model` selection to the pair Hermes expects.
   *
   * A raw model id can itself contain a slash, so a prefix is only treated as
   * a provider when that provider actually lists the rest as a model.
   */
  private async resolveModelSelection(
    value: string,
    signal: AbortSignal,
    nativeID?: string,
  ): Promise<{ provider: string; model: string } | undefined> {
    const [model] = value.trim().split("#", 1);
    if (!model) return undefined;
    const selected = nativeID ? this.selectedModels.get(nativeID) : undefined;
    if (
      selected &&
      (model === selected.model ||
        model === `${selected.provider}/${selected.model}`)
    ) {
      return selected;
    }
    const catalog = await this.ensureModelCatalog(signal).catch(
      () => undefined,
    );
    if (!catalog) return undefined;
    const slash = model.indexOf("/");
    if (slash > 0) {
      const provider = model.slice(0, slash);
      const rest = model.slice(slash + 1);
      if (catalog.providers.get(provider)?.has(rest)) {
        return { provider, model: rest };
      }
    }
    const owners = catalog.modelProviders.get(model);
    if (!owners || owners.size === 0) return undefined;
    return {
      provider:
        catalog.currentProvider && owners.has(catalog.currentProvider)
          ? catalog.currentProvider
          : [...owners][0]!,
      model,
    };
  }

  /** Prefix a raw session model with its provider when the catalog knows one. */
  private qualifyModel(
    model: string | undefined,
    nativeID?: string,
  ): string | undefined {
    if (!model) return undefined;
    const selected = nativeID ? this.selectedModels.get(nativeID) : undefined;
    if (selected && selected.model === model) {
      return `${selected.provider}/${model}`;
    }
    const catalog = this.catalog;
    if (!catalog) return model;
    if (catalog.options.models.some((option) => option.id === model)) {
      return model;
    }
    const owners = catalog.modelProviders.get(model);
    if (!owners || owners.size === 0) return model;
    const provider =
      catalog.currentProvider && owners.has(catalog.currentProvider)
        ? catalog.currentProvider
        : [...owners][0]!;
    return `${provider}/${model}`;
  }

  private toSession(row: HermesSessionRaw): Session {
    const status = this.statusFor(row);
    const origin = row.source?.trim();
    const readOnly = Boolean(origin && origin !== "api_server");
    const cost = row.actual_cost_usd ?? row.estimated_cost_usd;
    const tokens =
      row.input_tokens !== undefined || row.output_tokens !== undefined
        ? {
            ...(row.input_tokens !== undefined ? { input: row.input_tokens } : {}),
            ...(row.output_tokens !== undefined
              ? { output: row.output_tokens }
              : {}),
          }
        : undefined;
    const model = this.qualifyModel(row.model, row.id);
    return {
      ref: `${this.id}:${row.id}`,
      providerID: this.id,
      nativeID: row.id,
      title: row.title?.trim() || "Hermes session",
      ...(origin ? { origin } : {}),
      ...(readOnly ? { readOnly: true } : {}),
      status,
      unread: false,
      updatedAt: toMillis(row.last_active ?? row.ended_at ?? row.started_at),
      createdAt: toMillis(row.started_at ?? row.last_active),
      ...(model ? { model } : {}),
      ...(row.parent_session_id && row.parent_session_id !== row.id
        ? { parentRef: `${this.id}:${row.parent_session_id}` }
        : {}),
      ...(cost !== null && cost !== undefined ? { cost } : {}),
      ...(tokens && Object.keys(tokens).length > 0 ? { tokens } : {}),
    };
  }

  private statusFor(row: HermesSessionRaw): SessionStatus {
    if (this.activeRuns.has(row.id)) return "running";
    const reason = row.end_reason?.toLowerCase();
    if (reason && /(error|fail)/.test(reason)) return "error";
    return "idle";
  }

  private toMessage(ref: string, row: HermesMessageRaw): Message {
    const createdAt = toMillis(row.timestamp);
    const role =
      row.role === "user" ||
      row.role === "assistant" ||
      row.role === "system" ||
      row.role === "tool"
        ? row.role
        : "assistant";
    const metadata: Record<string, unknown> = {};
    if (row.display_kind) metadata.displayKind = row.display_kind;
    const storedID = String(row.id);
    return buildMessage({
      id: this.storedToLive.get(`${ref}:${storedID}`) ?? storedID,
      sessionRef: ref,
      role,
      parts: [
        ...contentParts(row.content),
        ...reasoningParts(row),
        ...toolParts(row.tool_calls),
      ],
      createdAt,
      ...(row.finish_reason ? { completedAt: createdAt } : {}),
      metadata,
    });
  }

  private async sessionRows(
    search: string | undefined,
    signal: AbortSignal,
  ): Promise<HermesSessionRaw[]> {
    const rows: HermesSessionRaw[] = [];
    const pageSize = 200;
    for (let page = 0; page < 4; page += 1) {
      const payload = await this.request<HermesSessionList>(
        "/api/sessions",
        {
          limit: String(pageSize),
          offset: String(page * pageSize),
          ...(search ? { title: search } : {}),
        },
        signal,
      );
      const data = Array.isArray(payload?.data) ? payload.data : [];
      rows.push(...data);
      if (!payload?.has_more || data.length < pageSize) break;
    }
    return rows;
  }

  private nativeID(ref: string): string {
    const index = ref.indexOf(":");
    return index >= 0 ? ref.slice(index + 1) : ref;
  }

  private authHeaders(): Record<string, string> {
    return this.token ? { Authorization: `Bearer ${this.token}` } : {};
  }

  private url(path: string, query?: Record<string, string>): string {
    const target = new URL(`${this.baseUrl}${path}`);
    for (const [key, value] of Object.entries(query ?? {})) {
      target.searchParams.set(key, value);
    }
    return target.toString();
  }

  private async request<T>(
    path: string,
    query: Record<string, string>,
    signal: AbortSignal,
    method: "GET" | "POST" | "PATCH" | "DELETE" = "GET",
    body?: unknown,
  ): Promise<T> {
    const response = await fetch(this.url(path, query), {
      method,
      headers: {
        ...this.authHeaders(),
        Accept: "application/json",
        ...(body !== undefined ? { "Content-Type": "application/json" } : {}),
      },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      signal,
    });
    if (!response.ok) {
      const raw = await response.text().catch(() => "");
      throw this.httpError(response.status, raw);
    }
    if (response.status === 204) return undefined as T;
    const text = await response.text();
    if (!text) return undefined as T;
    try {
      return JSON.parse(text) as T;
    } catch (error) {
      throw new ProviderError("internal", "Hermes returned invalid JSON", {
        cause: error,
      });
    }
  }

  private httpError(status: number, raw: string): ProviderError {
    let message = raw;
    try {
      const parsed = JSON.parse(raw) as {
        detail?: unknown;
        error?: unknown;
        message?: unknown;
      };
      // Hermes returns structured errors: { error: { message, type, ... } }.
      // Stringifying the object produced "[object Object]" in the UI.
      message =
        errorMessage(parsed.message) ??
        errorMessage(parsed.detail) ??
        errorMessage(parsed.error) ??
        raw;
    } catch {
      // Keep the raw body when the provider did not return JSON.
    }
    if (status === 401 || status === 403) {
      return new ProviderError(
        "provider_auth_error",
        "Hermes rejected the API key",
        { status, retryable: false },
      );
    }
    if (status === 404) {
      return new ProviderError("not_found", "Hermes resource not found", {
        status,
        retryable: false,
      });
    }
    if (status === 409) {
      return new ProviderError(
        "conflict",
        "Hermes rejected the request because it conflicts with the run state",
        { status, retryable: false },
      );
    }
    if (status === 429) {
      return new ProviderError("rate_limited", "Hermes rate limit reached", {
        status,
      });
    }
    return new ProviderError(
      status >= 500 ? "internal" : "invalid_request",
      message || `Hermes returned HTTP ${status}`,
      { status },
    );
  }
}

function unwrapSession(
  payload: HermesSessionRaw | { session?: HermesSessionRaw } | undefined,
): HermesSessionRaw | undefined {
  if (!payload) return undefined;
  if ("session" in payload && payload.session) return payload.session;
  return payload as HermesSessionRaw;
}

function toMillis(value: unknown): number {
  if (typeof value === "number") {
    return Math.round(value < 1_000_000_000_000 ? value * 1_000 : value);
  }
  if (typeof value === "string") {
    const numeric = Number(value);
    if (Number.isFinite(numeric)) return toMillis(numeric);
    const parsed = Date.parse(value);
    if (Number.isFinite(parsed)) return parsed;
  }
  return Date.now();
}

function sessionMatches(row: HermesSessionRaw, needle: string): boolean {
  return [row.title, row.model, row.source, row.preview, row.id].some(
    (value) => typeof value === "string" && value.toLowerCase().includes(needle),
  );
}

function stringField(
  value: Record<string, unknown>,
  key: string,
): string | undefined {
  const field = value[key];
  return typeof field === "string" && field ? field : undefined;
}

function errorMessage(value: unknown): string | undefined {
  if (typeof value === "string" && value.trim()) return value;
  if (isRecord(value)) {
    for (const key of ["message", "detail", "error", "type"]) {
      const nested = errorMessage(value[key]);
      if (nested) return nested;
    }
  }
  return undefined;
}

function approvalFromControl(
  runID: string,
  sessionRef: string,
  control: HermesControlRaw,
): HermesPendingApproval | undefined {
  const requestID =
    typeof control.prompt_id === "string"
      ? control.prompt_id
      : typeof control.request_id === "string"
        ? control.request_id
        : undefined;
  if (!requestID) return undefined;
  const choices = choicesFrom(control.choices, ["once", "deny"]);
  const generation =
    typeof control.execution_generation === "number"
      ? control.execution_generation
      : undefined;
  return {
    attentionID: `approval:${runID}:${requestID}`,
    runID,
    requestID,
    ...(generation !== undefined ? { generation } : {}),
    sessionRef,
    choices,
    payload: {
      run_id: runID,
      request_id: requestID,
      choices,
      ...(generation !== undefined
        ? { execution_generation: generation }
        : {}),
      ...(typeof control.question === "string" && control.question.trim()
        ? { description: control.question }
        : {}),
    },
  };
}

function approvalAction(choice: string): AttentionAction {
  switch (choice) {
    case "once":
      return { id: "once", label: "Approve", style: "primary" };
    case "session":
      return { id: "session", label: "Allow for session" };
    case "always":
      return { id: "always", label: "Always allow" };
    case "deny":
      return { id: "deny", label: "Deny", style: "danger" };
    default:
      return { id: choice, label: choice };
  }
}

/** Canonicalise the action id to a Hermes choice. */
function chooseAction(
  action: string,
  choices: string[] | undefined,
): string | undefined {
  const canonical = action === "approve" ? "once" : action;
  if (choices && !choices.includes(canonical)) return undefined;
  return ["once", "session", "always", "deny"].includes(canonical)
    ? canonical
    : undefined;
}

function parseAttentionID(
  id: string,
): { runID: string; requestID?: string } | undefined {
  const match = /^approval:([^:]+)(?::(.+))?$/.exec(id);
  if (!match) return undefined;
  return {
    runID: match[1] ?? "",
    ...(match[2] && match[2] !== "pending" ? { requestID: match[2] } : {}),
  };
}

function parseClarifyID(
  id: string,
): { runID: string; promptID: string } | undefined {
  const match = /^clarify:([^:]+):(.+)$/.exec(id);
  if (!match?.[1] || !match[2]) return undefined;
  return { runID: match[1], promptID: match[2] };
}

function choicesFrom(value: unknown, fallback: string[] = []): string[] {
  return Array.isArray(value)
    ? value.filter((choice): choice is string => typeof choice === "string")
    : fallback;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function answerFrom(payload: unknown): unknown {
  if (!isRecord(payload)) return payload ?? "";
  const fields = isRecord(payload.fields) ? payload.fields : undefined;
  if (fields && "answer" in fields) return fields.answer;
  if ("answer" in payload) return payload.answer;
  return fields ?? payload;
}

function contentParts(content: unknown): MessagePart[] {
  if (typeof content === "string") {
    return content ? [{ type: "text", text: content }] : [];
  }
  if (!Array.isArray(content)) return [];
  const parts: MessagePart[] = [];
  for (const part of content) {
    if (typeof part === "string") {
      if (part) parts.push({ type: "text", text: part });
      continue;
    }
    if (!part || typeof part !== "object") continue;
    const row = part as Record<string, unknown>;
    if (typeof row.text === "string") {
      parts.push({ type: "text", text: row.text });
    } else if (typeof row.content === "string") {
      parts.push({ type: "text", text: row.content });
    }
  }
  return parts;
}

function reasoningParts(row: HermesMessageRaw): MessagePart[] {
  const text = row.reasoning_content ?? row.reasoning;
  return typeof text === "string" && text
    ? [{ type: "reasoning", text }]
    : [];
}

function toolParts(calls: HermesToolCallRaw[] | null | undefined): MessagePart[] {
  if (!Array.isArray(calls) || calls.length === 0) return [];
  return calls
    .filter((call) => typeof call?.name === "string")
    .map((call) => ({
      type: "tool" as const,
      id: call.id ?? call.name ?? "tool",
      name: call.name ?? "tool",
      status: call.status ?? "completed",
      ...(call.arguments !== undefined
        ? { input: call.arguments }
        : call.input !== undefined
          ? { input: call.input }
          : {}),
      ...(call.output !== undefined ? { output: call.output } : {}),
    }));
}

/** Resolve after `ms`, or immediately when the controller aborts. */
function abortableDelay(signal: AbortSignal, ms: number): Promise<void> {
  return new Promise((resolve) => {
    if (signal.aborted) {
      resolve();
      return;
    }
    const onAbort = () => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      signal.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    signal.addEventListener("abort", onAbort, { once: true });
  });
}

const TERMINAL_RUN_STATUSES = new Set([
  "completed",
  "complete",
  "succeeded",
  "success",
  "done",
  "failed",
  "error",
  "cancelled",
  "canceled",
  "stopped",
  "aborted",
]);

function isTerminalRunStatus(status: unknown): boolean {
  return (
    typeof status === "string" &&
    TERMINAL_RUN_STATUSES.has(status.toLowerCase())
  );
}

/**
 * One message envelope for the live stream and the stored transcript. Fields
 * that only one path has stay optional; the identity fields cannot drift.
 */
function buildMessage(input: {
  id: string;
  sessionRef: string;
  role: Message["role"];
  parts: MessagePart[];
  createdAt: number;
  completedAt?: number;
  streaming?: boolean;
  metadata?: Record<string, unknown>;
}): Message {
  return {
    id: input.id,
    sessionRef: input.sessionRef,
    role: input.role,
    parts: input.parts,
    createdAt: input.createdAt,
    ...(input.completedAt !== undefined
      ? { completedAt: input.completedAt }
      : {}),
    ...(input.streaming ? { streaming: true } : {}),
    ...(input.metadata && Object.keys(input.metadata).length > 0
      ? { metadata: input.metadata }
      : {}),
  };
}

function messageText(message: Message): string {
  return message.parts
    .filter(
      (part): part is Extract<MessagePart, { type: "text" }> =>
        part.type === "text",
    )
    .map((part) => part.text)
    .join("")
    .trim();
}

