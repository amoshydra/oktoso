import type {
  Attention,
  AttentionAction,
  CreateSessionInput,
  Message,
  MessagePage,
  MessagePart,
  MessagesQuery,
  ProviderCapabilities,
  ProviderHealth,
  SendResult,
  Session,
  SessionListQuery,
  SessionPage,
  SessionStatus,
} from "@amoshydra/oktoso-contracts";
import type {
  ProviderAdapter,
  ProviderEvent,
  ProviderSendInput,
} from "../types";
import { ProviderError } from "../errors";
import { readSse } from "../http/sse";

export interface HermesAdapterOptions {
  id: string;
  baseUrl: string;
  token: string;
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
  output?: unknown;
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
  sessionRef: string;
  choices: string[];
  payload: Record<string, unknown>;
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
  // Approvals are blocking attention. Clarify questions are not on the
  // session-stream surface, so `forms` stays false.
  permissions: true,
  forms: false,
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
  options: false,
  markRead: false,
  rename: false,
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

  constructor(options: HermesAdapterOptions) {
    this.id = options.id;
    this.baseUrl = options.baseUrl.replace(/\/+$/, "");
    this.token = options.token;
  }

  async subscribe(
    onEvent: Parameters<NonNullable<ProviderAdapter["subscribe"]>>[0],
    signal: AbortSignal,
  ): Promise<() => void> {
    this.eventSink = onEvent;
    const clear = () => {
      if (this.eventSink === onEvent) this.eventSink = undefined;
      this.live.clear();
    };
    signal.addEventListener("abort", clear, { once: true });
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

  async listSessions(
    query: SessionListQuery,
    signal: AbortSignal,
  ): Promise<SessionPage> {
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
    const nativeID = this.nativeID(ref);
    const payload = await this.request<
      HermesSessionRaw | { session?: HermesSessionRaw }
    >(`/api/sessions/${encodeURIComponent(nativeID)}`, {}, signal);
    const row = unwrapSession(payload);
    if (!row?.id) {
      throw new ProviderError("not_found", "Hermes session not found", {
        retryable: false,
      });
    }
    return this.toSession(row);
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
    const returned = payload?.pagination?.returned ?? rows.length;
    return {
      data: rows.map((row) => this.toMessage(ref, row)),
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
    return { ...this.toSession(row), unread: false };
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

    // A run returns its id immediately, so interrupt and steer can address it.
    // The event stream is read in the background; send itself resolves once the
    // provider accepted the run, like OpenCode's prompt.
    const created = await this.request<HermesRunList>(
      "/v1/runs",
      {},
      signal,
      "POST",
      { message: input.text, session_id: nativeID },
    );
    const runID = created?.run_id ?? created?.id;
    if (!runID) {
      throw new ProviderError("internal", "Hermes did not return a run id");
    }
    this.activeRuns.set(nativeID, runID);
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
    this.activeRuns.delete(nativeID);
  }

  async listAttention(
    _directories: string[],
    signal: AbortSignal,
  ): Promise<Attention[]> {
    const pending = [...this.pending.values()];
    if (pending.length === 0) return [];
    const checks = await Promise.all(
      pending.map(async (item) => {
        const status = await this.runStatus(item.runID, signal);
        if (status === undefined) {
          this.pending.delete(item.attentionID);
          return undefined;
        }
        if (status !== "waiting_for_approval") {
          this.pending.delete(item.attentionID);
          return undefined;
        }
        return this.attentionFor(item);
      }),
    );
    return checks.filter((item): item is Attention => Boolean(item));
  }

  async actOnAttention(
    id: string,
    action: string,
    _payload: unknown,
    signal: AbortSignal,
  ): Promise<void> {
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
    await this.request(
      `/v1/runs/${encodeURIComponent(runID)}/approval`,
      {},
      signal,
      "POST",
      {
        choice,
        ...(requestID ? { request_id: requestID } : {}),
      },
    );
    if (item) this.pending.delete(item.attentionID);
  }

  /** Read `GET /v1/runs/{id}/events` until the run ends or is interrupted. */
  private async followRun(
    ref: string,
    nativeID: string,
    runID: string,
    controller: AbortController,
  ): Promise<void> {
    try {
      const response = await fetch(
        this.url(`/v1/runs/${encodeURIComponent(runID)}/events`),
        {
          headers: {
            ...this.authHeaders(),
            Accept: "text/event-stream",
          },
          signal: controller.signal,
        },
      );
      if (!response.ok || !response.body) return;
      let finished = false;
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
          const kind =
            message.event ??
            (typeof payload.event === "string" ? payload.event : "");
          if (kind === "done") {
            finished = true;
            return;
          }
          this.handleEvent(ref, nativeID, kind, payload);
        },
        controller.signal,
      );
    } catch {
      // The stream ends on abort, a stopped run, or a transport failure. The
      // transcript refresh reconciles whatever was missed.
    } finally {
      if (this.runStreams.get(runID) === controller) {
        this.runStreams.delete(runID);
      }
      if (this.activeRuns.get(nativeID) === runID) {
        this.activeRuns.delete(nativeID);
      }
    }
  }

  private handleEvent(
    sessionRef: string,
    nativeID: string,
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
        this.ensureLive(sessionRef, messageID);
        this.emitLive(sessionRef, messageID, "message.created");
        return;
      }
      case "assistant.delta": {
        const messageID = stringField(payload, "message_id");
        const delta = typeof payload.delta === "string" ? payload.delta : "";
        if (!messageID || !delta) return;
        this.appendText(sessionRef, messageID, delta);
        return;
      }
      case "assistant.commentary": {
        const messageID = stringField(payload, "message_id");
        const text = typeof payload.text === "string" ? payload.text : "";
        if (!messageID || !text || payload.already_streamed === true) return;
        this.appendText(sessionRef, messageID, text);
        return;
      }
      case "tool.started":
      case "tool.completed":
      case "tool.failed": {
        const messageID = stringField(payload, "message_id");
        if (!messageID) return;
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
        return;
      }
      case "approval.request": {
        this.handleApproval(sessionRef, payload);
        return;
      }
      case "run.failed":
      case "run.cancelled":
      case "run.completed": {
        this.activeRuns.delete(nativeID);
        return;
      }
      default:
        return;
    }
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
    const item: HermesPendingApproval = {
      attentionID,
      runID,
      ...(requestID ? { requestID } : {}),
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
    const status =
      kind === "tool.started" ? "running" : kind === "tool.failed" ? "failed" : "completed";
    const preview =
      typeof payload.preview === "string" ? payload.preview : undefined;
    const state = this.ensureLive(sessionRef, messageID);
    const running = state.parts.find(
      (part): part is Extract<MessagePart, { type: "tool" }> =>
        part.type === "tool" && part.name === name && part.status === "running",
    );
    if (running) {
      running.status = status;
      if (preview !== undefined) running.output = preview;
    } else {
      state.parts.push({
        type: "tool",
        id: `${messageID}:${name}:${state.parts.length}`,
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
      const tools = state.parts.filter((part) => part.type === "tool");
      state.parts = [
        ...(content ? [{ type: "text" as const, text: content }] : []),
        ...tools,
      ];
    }
    this.emitLive(sessionRef, messageID, "message.updated", Date.now());
    this.live.delete(key);
  }

  private emitLive(
    sessionRef: string,
    messageID: string,
    type: "message.created" | "message.updated",
    completedAt?: number,
  ): void {
    const state = this.live.get(`${sessionRef}:${messageID}`);
    if (!state) return;
    const message: Message = {
      id: messageID,
      sessionRef,
      role: "assistant",
      parts: state.parts.map((part) => ({ ...part })),
      createdAt: state.createdAt,
      ...(completedAt !== undefined
        ? { completedAt }
        : { streaming: true }),
    };
    this.eventSink?.({
      type,
      sessionRef,
      data: { message },
      at: Date.now(),
    });
  }

  private async runStatus(
    runID: string,
    signal: AbortSignal,
  ): Promise<string | undefined> {
    try {
      const payload = await this.request<HermesRunRaw>(
        `/v1/runs/${encodeURIComponent(runID)}`,
        {},
        signal,
      );
      return typeof payload?.status === "string" ? payload.status : undefined;
    } catch (error) {
      if (error instanceof ProviderError && error.code === "not_found") {
        return undefined;
      }
      // A transient read failure must not hide an approval card.
      return "waiting_for_approval";
    }
  }

  private toSession(row: HermesSessionRaw): Session {
    const status = this.statusFor(row);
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
    return {
      ref: `${this.id}:${row.id}`,
      providerID: this.id,
      nativeID: row.id,
      title: row.title?.trim() || "Hermes session",
      status,
      unread: false,
      updatedAt: toMillis(row.last_active ?? row.ended_at ?? row.started_at),
      createdAt: toMillis(row.started_at ?? row.last_active),
      ...(row.model ? { model: row.model } : {}),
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
    return {
      id: String(row.id),
      sessionRef: ref,
      role,
      parts: [
        ...contentParts(row.content),
        ...reasoningParts(row),
        ...toolParts(row.tool_calls),
      ],
      createdAt,
      ...(row.finish_reason ? { completedAt: createdAt } : {}),
      ...(Object.keys(metadata).length > 0 ? { metadata } : {}),
    };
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
      const parsed = JSON.parse(raw) as { detail?: unknown; error?: unknown };
      message = String(parsed.detail ?? parsed.error ?? raw);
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

function encodeCursor(offset: number): string {
  return Buffer.from(JSON.stringify({ v: 1, offset }), "utf8").toString("base64url");
}

function decodeCursor(cursor: string | undefined): number {
  if (!cursor) return 0;
  try {
    const parsed = JSON.parse(
      Buffer.from(cursor, "base64url").toString("utf8"),
    ) as { v?: unknown; offset?: unknown };
    return parsed.v === 1 && typeof parsed.offset === "number"
      ? Math.max(0, parsed.offset)
      : 0;
  } catch {
    return 0;
  }
}
