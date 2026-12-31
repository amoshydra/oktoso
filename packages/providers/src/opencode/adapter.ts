import type {
  Attention,
  AttentionField,
  CreateSessionInput,
  ForkInput,
  Message,
  MessagePage,
  MessagePart,
  MessageUsage,
  MessagesQuery,
  HistoryFileChange,
  HistoryPrompt,
  ProviderCapabilities,
  ProviderHealth,
  ProviderOptions,
  RetryPreview,
  SendDelivery,
  SendResult,
  Session,
  SessionHistory,
  SessionListQuery,
  SessionMoveInput,
  SessionPage,
  SessionStatus,
  SessionWorkspace,
  Shell,
  ShellOutput,
} from "@amoshydra/oktoso-contracts";
import { shellLinksFromText } from "@amoshydra/oktoso-contracts";
import type {
  ProviderAdapter,
  ProviderFileRequest,
  ProviderFileSearchRequest,
  ProviderInboxItem,
  ProviderResource,
  ProviderResourceOpen,
  ProviderResourceOptions,
  ProviderSendInput,
  ProviderShellOutputQuery,
  ProviderShellQuery,
  ProviderShellStopQuery,
  ProviderSyntheticInput,
} from "../types";
import { ProviderError } from "../errors";
import { normalizeSessionPath } from "../files";
import { openProviderResource, readProviderResource } from "../http/resource";
import { readSse } from "../http/sse";

export interface OpenCodeAdapterOptions {
  id: string;
  baseUrl: string;
  username?: string;
  password: string;
}

export interface OpenCodeSessionRaw {
  id: string;
  projectID?: string;
  parentID?: string;
  agent?: string;
  model?: { id: string; providerID: string; variant?: string };
  cost?: number;
  tokens?: {
    input?: number;
    output?: number;
    reasoning?: number;
  };
  outcome?: "succeeded" | "failed" | "interrupted";
  fork?: { sessionID?: string; boundary?: unknown };
  /** A staged (or committed) conversation boundary from the revert API. */
  revert?: {
    messageID?: string;
    files?: unknown[];
  } | null;
  time: {
    created: number;
    updated: number;
    busy?: number;
    idle?: number;
    viewed?: number;
  };
  title: string;
  location?: { directory?: string };
}

interface OpenCodeSessionResponse {
  data: OpenCodeSessionRaw;
}

interface OpenCodeSessionsResponse {
  data: OpenCodeSessionRaw[];
  cursor: { previous?: string | null; next?: string | null };
}

interface OpenCodeMessageRaw {
  id: string;
  type: string;
  time?: { created?: number; completed?: number };
  text?: string;
  description?: string;
  files?: Array<Record<string, unknown>>;
  content?: Array<Record<string, unknown>>;
  agent?: string;
  model?: { id: string; providerID: string; variant?: string };
  error?: unknown;
  reason?: string;
  status?: string;
  summary?: string;
  cost?: number;
  tokens?: Record<string, unknown>;
  command?: string;
  exit?: number;
  shellID?: string;
  output?: Record<string, unknown>;
  metadata?: Record<string, unknown>;
}

interface OpenCodeMessagesResponse {
  data: OpenCodeMessageRaw[];
  cursor: { previous?: string | null; next?: string | null };
}

interface OpenCodeEventInfo {
  id?: string;
  sessionID?: string;
  role?: string;
  type?: string;
  text?: string;
  time?: { created?: number; completed?: number };
  content?: Array<Record<string, unknown>>;
  error?: unknown;
}

interface OpenCodeLiveMessage {
  id: string;
  sessionRef: string;
  role: Message["role"];
  createdAt: number;
  completedAt?: number;
  parts: Map<string, MessagePart>;
  error?: unknown;
}

interface OpenCodePermissionRequest {
  id: string;
  sessionID: string;
  action: string;
  resources: string[];
  message?: string;
  metadata?: Record<string, unknown>;
}

interface OpenCodeFormField {
  key: string;
  type: string;
  title?: string;
  description?: string;
  required?: boolean;
  hidden?: boolean;
  options?: Array<{ value: string; label: string; description?: string }>;
  custom?: boolean;
  placeholder?: string;
  default?: unknown;
}

interface OpenCodeFormInfo {
  id: string;
  sessionID: string;
  title: string;
  description?: string;
  message?: string;
  question?: string;
  fields: OpenCodeFormField[];
}

interface OpenCodeInboxRaw {
  id: string;
  type: string;
  time?: { created?: number };
  payload?: {
    text?: string;
    description?: string;
    metadata?: Record<string, unknown>;
  };
  delivery?: SendDelivery;
}

interface OpenCodeAgent {
  id: string;
  name: string;
  mode?: string;
  hidden?: boolean;
}

interface OpenCodeModel {
  id: string;
  modelID: string;
  providerID: string;
  name: string;
  enabled?: boolean;
  type?: string;
  /** The provider's own limits; only `context` is used by the hub. */
  limit?: { context?: number; output?: number };
  variants?: Array<{ id: string }>;
}

interface OpenCodeProject {
  id: string;
  canonical?: string;
  sandboxes?: string[];
}

interface OpenCodeWorktree {
  directory?: string;
}

interface OpenCodeShellRaw {
  id: string;
  status?: string;
  command: string;
  cwd?: string;
  shell?: string;
  file?: string;
  pid?: number;
  exit?: number;
  signal?: string;
  metadata?: Record<string, unknown>;
  time?: { started?: number; completed?: number };
}

interface OpenCodeShellOutputRaw {
  output: string;
  cursor: number;
  size: number;
  truncated: boolean;
}

interface OpenCodeShellResponse {
  data: OpenCodeShellRaw;
  location?: { directory?: string };
}

interface OpenCodeShellsResponse {
  data: OpenCodeShellRaw[];
  location?: { directory?: string };
}

interface OpenCodeShellOutputResponse {
  data: OpenCodeShellOutputRaw;
  location?: { directory?: string };
}

const SHELL_OUTPUT_PREVIEW_BYTES = 8 * 1024;
const SHELL_LOCATION_CONCURRENCY = 6;
const FILE_SEARCH_TTL_MS = 15_000;
const MAX_FILE_SEARCH_CACHE = 50;

const openCodeCapabilities: ProviderCapabilities = {
  list: true,
  read: true,
  send: true,
  steer: true,
  queue: true,
  create: true,
  stream: true,
  interrupt: true,
  compact: true,
  permissions: true,
  forms: true,
  attachments: true,
  attach: true,
  files: true,
  branches: false,
  fork: true,
  retry: true,
  undo: true,
  redo: true,
  branchEdit: false,
  move: true,
  restoreFiles: true,
  shells: true,
  search: false,
  options: true,
  directory: true,
  markRead: true,
  rename: true,
  delete: true,
  workspace: true,
};

export class OpenCodeAdapter implements ProviderAdapter {
  readonly id: string;
  readonly type = "opencode";
  readonly capabilities = openCodeCapabilities;
  private readonly baseUrl: string;
  private readonly authorization: string;
  private readonly liveMessages = new Map<string, OpenCodeLiveMessage>();
  private readonly createdMessages = new Set<string>();
  private readonly projectRootsCache = new Map<
    string,
    { at: number; roots: string[] }
  >();
  private readonly fileSearchCache = new Map<
    string,
    { at: number; paths: string[] }
  >();
  private readonly fileSearchInFlight = new Map<string, Promise<string[]>>();

  constructor(options: OpenCodeAdapterOptions) {
    this.id = options.id;
    this.baseUrl = options.baseUrl.replace(/\/$/, "");
    this.authorization = `Basic ${Buffer.from(
      `${options.username ?? "opencode"}:${options.password}`,
    ).toString("base64")}`;
  }

  async health(signal: AbortSignal): Promise<ProviderHealth> {
    try {
      const info = await this.request<{ version?: string }>("/api/info", {}, signal);
      return {
        status: "online",
        ...(info.version ? { version: info.version } : {}),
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
    const response = await this.request<OpenCodeSessionsResponse>(
      "/api/session",
      {
        limit: query.limit ?? 100,
        order: "desc",
        cursor: query.cursor,
        search: query.q,
      },
      signal,
    );
    return {
      data: response.data.map((item) => this.toSession(item)),
      cursor: {
        next: response.cursor.next ?? null,
        previous: response.cursor.previous ?? null,
      },
    };
  }

  async getSession(ref: string, signal: AbortSignal): Promise<Session> {
    const nativeID = this.nativeID(ref);
    const response = await this.request<OpenCodeSessionResponse>(
      `/api/session/${encodeURIComponent(nativeID)}`,
      {},
      signal,
    );
    return this.toSession(response.data);
  }

  async getMessages(
    ref: string,
    query: MessagesQuery,
    signal: AbortSignal,
  ): Promise<MessagePage> {
    const nativeID = this.nativeID(ref);
    const response = await this.request<OpenCodeMessagesResponse>(
      `/api/session/${encodeURIComponent(nativeID)}/message`,
      {
        limit: query.limit ?? 50,
        ...(query.cursor
          ? { cursor: query.cursor }
          : { order: query.order ?? "asc" }),
      },
      signal,
    );
    return {
      data: response.data
        .flatMap((item) => this.toMessages(ref, item))
        .map((message) => this.overlayLiveMessage(ref, message)),
      cursor: {
        next: response.cursor.next ?? null,
        previous: response.cursor.previous ?? null,
      },
    };
  }

  /**
   * OpenCode keeps a streamed reasoning part's stored text empty until the
   * assistant message completes. A mid-stream refresh would otherwise replace
   * the live reasoning with 0 characters and desync the next delta offsets.
   */
  private overlayLiveMessage(sessionRef: string, message: Message): Message {
    const live = this.liveMessages.get(`${sessionRef}:${message.id}`);
    if (
      !live ||
      live.completedAt !== undefined ||
      message.streaming !== true
    ) {
      return message;
    }
    const liveParts = [...live.parts.values()];
    const liveReasoning = liveParts.filter(
      (part): part is Extract<MessagePart, { type: "reasoning" }> =>
        part.type === "reasoning",
    );
    const liveText = liveParts.filter(
      (part): part is Extract<MessagePart, { type: "text" }> =>
        part.type === "text",
    );
    let reasoningIndex = 0;
    let textIndex = 0;
    let changed = false;
    const parts = message.parts.map((part) => {
      if (part.type === "reasoning") {
        const livePart = liveReasoning[reasoningIndex];
        reasoningIndex += 1;
        if (livePart && livePart.text.length > part.text.length) {
          changed = true;
          return { ...part, text: livePart.text };
        }
      } else if (part.type === "text") {
        const livePart = liveText[textIndex];
        textIndex += 1;
        if (livePart && livePart.text.length > part.text.length) {
          changed = true;
          return { ...part, text: livePart.text };
        }
      }
      return part;
    });
    return changed ? { ...message, parts } : message;
  }

  async sendMessage(
    ref: string,
    input: ProviderSendInput,
    signal: AbortSignal,
  ): Promise<SendResult> {
    const nativeID = this.nativeID(ref);
    const files = (input.files ?? []).map((file) => ({
      uri: `data:${file.mimeType};base64,${Buffer.from(file.data).toString("base64")}`,
      name: file.name,
    }));
    const delivery = input.delivery ?? "steer";
    const response = await this.request<{
      data?: { id?: string; delivery?: SendDelivery };
    }>(
      `/api/session/${encodeURIComponent(nativeID)}/prompt`,
      {},
      signal,
      "POST",
      {
        text: input.text,
        delivery,
        ...(files.length > 0 ? { files } : {}),
      },
    );
    return {
      accepted: true,
      ...(response.data?.id ? { messageID: response.data.id } : {}),
      delivery: response.data?.delivery ?? delivery,
    };
  }

  async queueSynthetic(
    ref: string,
    input: ProviderSyntheticInput,
    signal: AbortSignal,
  ): Promise<{ id?: string }> {
    const nativeID = this.nativeID(ref);
    const response = await this.request<{ data?: { id?: string } }>(
      `/api/session/${encodeURIComponent(nativeID)}/synthetic`,
      {},
      signal,
      "POST",
      {
        text: input.text,
        ...(input.description ? { description: input.description } : {}),
        ...(input.metadata ? { metadata: input.metadata } : {}),
        ...(input.id ? { id: input.id } : {}),
        // A receipt must never start a turn. The provider delivers it on the
        // session's next run.
        resume: false,
      },
    );
    return { ...(response.data?.id ? { id: response.data.id } : {}) };
  }

  async forkSession(
    ref: string,
    input: ForkInput,
    signal: AbortSignal,
  ): Promise<Session> {
    const nativeID = this.nativeID(ref);
    const response = await this.request<OpenCodeSessionResponse>(
      `/api/session/${encodeURIComponent(nativeID)}/fork`,
      {},
      signal,
      "POST",
      input.before ? { before: input.before } : {},
    );
    return this.toSession(response.data);
  }

  async createSession(
    input: CreateSessionInput,
    signal: AbortSignal,
  ): Promise<Session> {
    const model = parseModel(input.model);
    const response = await this.request<OpenCodeSessionResponse>(
      "/api/session",
      {},
      signal,
      "POST",
      {
        title: input.title,
        ...(input.agent ? { agent: input.agent } : {}),
        ...(model ? { model } : {}),
        ...(input.directory ? { location: { directory: input.directory } } : {}),
      },
    );
    return this.toSession(response.data);
  }

  async compactSession(ref: string, signal: AbortSignal): Promise<void> {
    const nativeID = this.nativeID(ref);
    await this.request<void>(
      `/api/session/${encodeURIComponent(nativeID)}/compact`,
      {},
      signal,
      "POST",
      {},
    );
  }

  async interrupt(ref: string, signal: AbortSignal): Promise<void> {
    const nativeID = this.nativeID(ref);
    await this.request(
      `/api/session/${encodeURIComponent(nativeID)}/interrupt`,
      {},
      signal,
      "POST",
    );
  }

  async getOptions(signal: AbortSignal): Promise<ProviderOptions> {
    const [agents, models] = await Promise.all([
      this.request<{ data: OpenCodeAgent[] }>("/api/agent", {}, signal),
      this.request<{ data: OpenCodeModel[] }>("/api/model", {}, signal),
    ]);
    return {
      agents: agents.data
        .filter(
          (agent) =>
            !agent.hidden &&
            (agent.mode === undefined || agent.mode === "primary" || agent.mode === "all"),
        )
        .map((agent) => ({ id: agent.id, label: agent.name })),
      models: models.data
        .filter(
          (model) =>
            model.enabled !== false &&
            (model.type === undefined || model.type === "chat"),
        )
        .map((model) => ({
          id: `${model.providerID}/${model.modelID}`,
          label: model.name,
          provider: model.providerID,
          ...(typeof model.limit?.context === "number" && model.limit.context > 0
            ? { limit: model.limit.context }
            : {}),
          ...(model.variants && model.variants.length > 0
            ? {
                variants: model.variants.map((variant) => ({
                  id: variant.id,
                  label: variantLabel(variant.id),
                })),
              }
            : {}),
        })),
      directories: [],
    };
  }

  async listInbox(
    ref: string,
    signal: AbortSignal,
  ): Promise<ProviderInboxItem[]> {
    const nativeID = this.nativeID(ref);
    const response = await this.request<{ data: OpenCodeInboxRaw[] }>(
      `/api/session/${encodeURIComponent(nativeID)}/inbox`,
      {},
      signal,
    );
    return response.data.map((item) => ({
      id: item.id,
      type: item.type,
      delivery: item.delivery ?? "steer",
      text: item.payload?.text ?? "",
      ...(item.payload?.description
        ? { description: item.payload.description }
        : {}),
      ...(item.payload?.metadata
        ? { metadata: item.payload.metadata }
        : {}),
      createdAt: item.time?.created ?? 0,
    }));
  }

  async updateInbox(
    ref: string,
    inboxID: string,
    delivery: SendDelivery,
    signal: AbortSignal,
  ): Promise<void> {
    const nativeID = this.nativeID(ref);
    await this.request(
      `/api/session/${encodeURIComponent(nativeID)}/inbox/${encodeURIComponent(inboxID)}`,
      {},
      signal,
      "PATCH",
      { delivery },
    );
  }

  async deleteInbox(
    ref: string,
    inboxID: string,
    signal: AbortSignal,
  ): Promise<void> {
    const nativeID = this.nativeID(ref);
    await this.request(
      `/api/session/${encodeURIComponent(nativeID)}/inbox/${encodeURIComponent(inboxID)}`,
      {},
      signal,
      "DELETE",
    );
  }

  /**
   * Resolve the failed turn's user message and the text a retry would replay.
   *
   * Returns a provider error instead of throwing for user-facing refusals so
   * the read-only preview can report them as a blocked reason before the
   * owner confirms.
   */
  private async retryPlan(
    ref: string,
    messageId: string,
    signal: AbortSignal,
  ): Promise<
    | { error: ProviderError }
    | { error?: undefined; user: Message; text: string }
  > {
    const page = await this.getMessages(ref, { limit: 100, order: "desc" }, signal);
    let index = page.data.findIndex((message) => message.id === messageId);
    let messages = page.data;
    let cursor = page.cursor.next;
    for (let hop = 0; index < 0 && cursor && hop < 4; hop += 1) {
      const next = await this.getMessages(
        ref,
        { limit: 100, cursor },
        signal,
      );
      messages = [...messages, ...next.data];
      index = messages.findIndex((message) => message.id === messageId);
      cursor = next.cursor.next;
    }
    if (index < 0) {
      throw new ProviderError("invalid_request", "The failed message was not found");
    }
    if (messages[index]?.role !== "assistant") {
      return {
        error: new ProviderError(
          "invalid_request",
          "Retry needs the failed assistant message",
        ),
      };
    }
    const user = messages.slice(index + 1).find((message) => message.role === "user");
    if (!user) {
      return {
        error: new ProviderError(
          "invalid_request",
          "Retry needs the user message that started the turn",
        ),
      };
    }
    if (messages.slice(0, index).some((message) => message.role === "user")) {
      return {
        error: new ProviderError(
          "invalid_request",
          "Only the latest turn can be retried",
        ),
      };
    }
    const text = user.parts
      .filter((part): part is Extract<MessagePart, { type: "text" }> => part.type === "text")
      .map((part) => part.text)
      .join("\n")
      .trim();
    if (!text) {
      return {
        error: new ProviderError("invalid_request", "The user message has no text to retry"),
      };
    }
    if (user.parts.some((part) => part.type === "file")) {
      return {
        error: new ProviderError(
          "invalid_request",
          "Retry with attachments is not supported. Use Edit & fork.",
        ),
      };
    }
    return { user, text };
  }

  /**
   * Read-only retry effect and preconditions.
   *
   * OpenCode rewrites the turn: it stages a revert at the user message,
   * commits it, and resends the text. The preview names that consequence and
   * reads the turn diff before the owner confirms, so changed files block the
   * action instead of failing after the click.
   */
  async retryPreview(
    ref: string,
    messageId: string,
    signal: AbortSignal,
  ): Promise<RetryPreview> {
    const plan = await this.retryPlan(ref, messageId, signal);
    if (plan.error) {
      return {
        preservesHistory: false,
        blocked: { message: plan.error.message },
      };
    }
    let files: HistoryFileChange[] = [];
    try {
      files = await this.turnDiff(ref, plan.user.id, signal);
    } catch (error) {
      if (signal.aborted) throw error;
    }
    if (files.length > 0) {
      return {
        preservesHistory: false,
        blocked: {
          message: `Retry would restore ${files.length} changed file${files.length === 1 ? "" : "s"}. Use Continue or Edit & fork.`,
          files,
        },
      };
    }
    return { preservesHistory: false };
  }

  /**
   * Retry the latest turn on the session's current model.
   *
   * OpenCode has no retry endpoint, but it can stage a revert at the user
   * message, commit it, and accept the same prompt again. The model is read at
   * prompt time, so switching the session model first is enough to retry on a
   * different model. A turn that changed files is refused: reverting would
   * restore them, and the user should choose Continue instead.
   */
  async retryMessage(
    ref: string,
    messageId: string,
    signal: AbortSignal,
  ): Promise<SendResult> {
    const nativeID = this.nativeID(ref);
    const plan = await this.retryPlan(ref, messageId, signal);
    if (plan.error) throw plan.error;
    const { user, text } = plan;

    const staged = await this.request<{
      data?: { files?: unknown[] };
    }>(
      `/api/session/${encodeURIComponent(nativeID)}/revert/stage`,
      {},
      signal,
      "POST",
      { messageID: user.id },
    );
    const changed = Array.isArray(staged.data?.files) ? staged.data.files : [];
    if (changed.length > 0) {
      await this.request(
        `/api/session/${encodeURIComponent(nativeID)}/revert`,
        {},
        signal,
        "DELETE",
      ).catch(() => undefined);
      throw new ProviderError(
        "invalid_request",
        `Retry would restore ${changed.length} changed file${changed.length === 1 ? "" : "s"}. Use Continue or Edit & fork.`,
      );
    }
    await this.request(
      `/api/session/${encodeURIComponent(nativeID)}/revert/commit`,
      {},
      signal,
      "POST",
    );

    const response = await this.request<{ data?: { id?: string } }>(
      `/api/session/${encodeURIComponent(nativeID)}/prompt`,
      {},
      signal,
      "POST",
      { text, delivery: "steer" },
    );
    return {
      accepted: true,
      ...(response.data?.id ? { messageID: response.data.id } : {}),
    };
  }

  /**
   * Undo and redo for the latest turn.
   *
   * OpenCode stages a revert at the user message. Passing `files: false` keeps
   * the worktree untouched. The turn's changed files come from the read-only
   * session diff, so the banner can list them without applying anything. A
   * later opt-in restore re-stages the same boundary with `files: true`.
   * Sending a new prompt commits the staged revert; redo cancels the stage.
   */
  /**
   * The provider stores one revert boundary, not a stack. The message list is
   * the stack: undo moves the boundary to an earlier user turn, redo to the
   * next one, and clearing the revert is redo past the last turn.
   */
  private async userTurns(
    ref: string,
    signal: AbortSignal,
  ): Promise<Message[]> {
    const collected: Message[] = [];
    let cursor: string | undefined;
    for (let hop = 0; hop < 10; hop += 1) {
      const page = await this.getMessages(
        ref,
        {
          limit: 100,
          order: "desc",
          ...(cursor ? { cursor } : {}),
        },
        signal,
      );
      collected.push(...page.data);
      if (!page.cursor.next) break;
      cursor = page.cursor.next;
    }
    return collected
      .filter((message) => message.role === "user")
      .reverse();
  }

  async history(ref: string, signal: AbortSignal): Promise<SessionHistory> {
    const nativeID = this.nativeID(ref);
    const response = await this.request<OpenCodeSessionResponse>(
      `/api/session/${encodeURIComponent(nativeID)}`,
      {},
      signal,
    );
    const revert = response.data.revert;
    if (revert?.messageID) {
      const users = await this.userTurns(ref, signal);
      const index = users.findIndex((user) => user.id === revert.messageID);
      const restored = toHistoryFiles(revert.files);
      const files =
        restored.length > 0
          ? restored
          : await this.turnDiff(ref, revert.messageID, signal).catch(
              () => [] as HistoryFileChange[],
            );
      return {
        mode: "revert",
        // An earlier user turn is still available below the boundary.
        canUndo: index > 0,
        canRedo: true,
        staged: {
          messageId: revert.messageID,
          files,
          filesRestored: restored.length > 0,
        },
        ...(index >= 0 ? { prompt: historyPrompt(users[index]!) } : {}),
      };
    }
    const users = await this.userTurns(ref, signal);
    return {
      mode: "revert",
      canUndo: users.length > 0,
      canRedo: false,
    };
  }

  async undoLastTurn(
    ref: string,
    signal: AbortSignal,
  ): Promise<SessionHistory> {
    const nativeID = this.nativeID(ref);
    const current = await this.request<OpenCodeSessionResponse>(
      `/api/session/${encodeURIComponent(nativeID)}`,
      {},
      signal,
    );
    const users = await this.userTurns(ref, signal);
    if (users.length === 0) {
      throw new ProviderError(
        "invalid_request",
        "There is no turn to undo in this session",
      );
    }

    const boundary = current.data.revert?.messageID;
    let index = users.length - 1;
    if (boundary) {
      const at = users.findIndex((user) => user.id === boundary);
      // The boundary is the current turn; step one turn earlier.
      if (at < 0) return this.history(ref, signal);
      index = at - 1;
      if (index < 0) return this.history(ref, signal);
    }
    const user = users[index]!;

    const staged = await this.request<{
      data?: { messageID?: string; files?: unknown[] };
    }>(
      `/api/session/${encodeURIComponent(nativeID)}/revert/stage`,
      {},
      signal,
      "POST",
      { messageID: user.id, files: false },
    );
    const files = await this.turnDiff(ref, user.id, signal).catch(
      () => toHistoryFiles(staged.data?.files),
    );
    return {
      mode: "revert",
      canUndo: index > 0,
      canRedo: true,
      staged: {
        messageId: staged.data?.messageID ?? user.id,
        files,
        filesRestored: false,
      },
      prompt: historyPrompt(user),
    };
  }

  async redoLastTurn(
    ref: string,
    signal: AbortSignal,
  ): Promise<SessionHistory> {
    const nativeID = this.nativeID(ref);
    const current = await this.request<OpenCodeSessionResponse>(
      `/api/session/${encodeURIComponent(nativeID)}`,
      {},
      signal,
    );
    const boundary = current.data.revert?.messageID;
    if (!boundary) return this.history(ref, signal);

    const users = await this.userTurns(ref, signal);
    const at = users.findIndex((user) => user.id === boundary);
    const next = at >= 0 ? users[at + 1] : undefined;
    // Redo past the last user turn restores it and clears the stage.
    if (!next) {
      await this.request(
        `/api/session/${encodeURIComponent(nativeID)}/revert`,
        {},
        signal,
        "DELETE",
      );
      return this.history(ref, signal);
    }

    const staged = await this.request<{
      data?: { messageID?: string; files?: unknown[] };
    }>(
      `/api/session/${encodeURIComponent(nativeID)}/revert/stage`,
      {},
      signal,
      "POST",
      { messageID: next.id, files: false },
    );
    const files = await this.turnDiff(ref, next.id, signal).catch(
      () => toHistoryFiles(staged.data?.files),
    );
    return {
      mode: "revert",
      canUndo: true,
      canRedo: true,
      staged: {
        messageId: staged.data?.messageID ?? next.id,
        files,
        filesRestored: false,
      },
      prompt: historyPrompt(next),
    };
  }

  /** Apply the undone turn's file changes. Redo restores them too. */
  async restoreHistoryFiles(
    ref: string,
    signal: AbortSignal,
  ): Promise<SessionHistory> {
    const nativeID = this.nativeID(ref);
    const current = await this.request<OpenCodeSessionResponse>(
      `/api/session/${encodeURIComponent(nativeID)}`,
      {},
      signal,
    );
    const messageID = current.data.revert?.messageID;
    if (!messageID) {
      throw new ProviderError(
        "conflict",
        "Undo a turn before restoring its files",
      );
    }
    await this.request(
      `/api/session/${encodeURIComponent(nativeID)}/revert/stage`,
      {},
      signal,
      "POST",
      { messageID, files: true },
    );
    return this.history(ref, signal);
  }

  /** The turn's file changes, read-only. Available before applying them. */
  private async turnDiff(
    ref: string,
    messageId: string,
    signal: AbortSignal,
  ): Promise<HistoryFileChange[]> {
    const nativeID = this.nativeID(ref);
    const response = await this.request<{ data?: unknown[] }>(
      `/api/session/${encodeURIComponent(nativeID)}/diff`,
      { from: messageId },
      signal,
    );
    return toHistoryFiles(response.data);
  }

  /** The newest user message, paging past long activity tails. */
  private async findMessage(
    ref: string,
    messageId: string,
    signal: AbortSignal,
  ): Promise<Message | undefined> {
    let cursor: string | undefined;
    for (let hop = 0; hop < 10; hop += 1) {
      const page = await this.getMessages(
        ref,
        {
          limit: 100,
          order: "desc",
          ...(cursor ? { cursor } : {}),
        },
        signal,
      );
      const found = page.data.find((message) => message.id === messageId);
      if (found) return found;
      if (!page.cursor.next) return undefined;
      cursor = page.cursor.next;
    }
    return undefined;
  }

  async setSessionOptions(
    ref: string,
    input: { model?: string; agent?: string },
    signal: AbortSignal,
  ): Promise<void> {
    const nativeID = this.nativeID(ref);
    if (input.agent) {
      await this.request(
        `/api/session/${encodeURIComponent(nativeID)}/agent`,
        {},
        signal,
        "POST",
        { agent: input.agent },
      );
    }
    if (input.model) {
      const model = parseModel(input.model);
      if (!model) {
        throw new ProviderError("invalid_request", "Invalid model selection");
      }
      await this.request(
        `/api/session/${encodeURIComponent(nativeID)}/model`,
        {},
        signal,
        "POST",
        { model },
      );
    }
  }

  async listAttention(
    directories: string[],
    signal: AbortSignal,
  ): Promise<Attention[]> {
    const locations = [...new Set(directories.filter(Boolean))];
    const scope: Array<string | undefined> = locations.length > 0 ? locations : [undefined];
    const results = await Promise.allSettled(
      scope.map(async (directory) => {
        const query = directory ? { "location[directory]": directory } : {};
        const [permissions, forms] = await Promise.all([
          this.request<{ data: OpenCodePermissionRequest[] }>(
            "/api/permission/request",
            query,
            signal,
          ),
          this.request<{ data: OpenCodeFormInfo[] }>("/api/form", query, signal),
        ]);
        return [
          ...permissions.data.map((request) => this.permissionAttention(request)),
          ...forms.data.map((form) => this.formAttention(form)),
        ];
      }),
    );
    const byID = new Map<string, Attention>();
    let failures = 0;
    let firstFailure: unknown;
    for (const result of results) {
      if (result.status === "rejected") {
        failures += 1;
        firstFailure ??= result.reason;
        continue;
      }
      for (const item of result.value) byID.set(item.id, item);
    }
    if (results.length > 0 && failures === results.length) {
      throw firstFailure instanceof Error
        ? firstFailure
        : new Error(String(firstFailure));
    }
    return [...byID.values()];
  }

  async actOnAttention(
    id: string,
    action: string,
    payload: unknown,
    signal: AbortSignal,
  ): Promise<void> {
    const [providerID, kind, sessionID, nativeID] = id.split(":");
    if (providerID !== this.id || !sessionID || !nativeID) {
      throw new ProviderError("invalid_request", `Invalid OpenCode attention ID: ${id}`);
    }

    if (kind === "permission") {
      const decision =
        action === "approve_once"
          ? "once"
          : action === "approve_always"
            ? "always"
            : action === "deny"
              ? "reject"
              : undefined;
      if (!decision) {
        throw new ProviderError("unsupported", `Unsupported permission action: ${action}`);
      }
      await this.request(
        `/api/session/${encodeURIComponent(sessionID)}/permission/${encodeURIComponent(nativeID)}/reply`,
        {},
        signal,
        "POST",
        { decision },
      );
      return;
    }

    if (kind === "form") {
      if (action === "answer") {
        const fields =
          payload && typeof payload === "object" && "fields" in payload
            ? (payload as { fields?: unknown }).fields
            : undefined;
        if (!fields || typeof fields !== "object") {
          throw new ProviderError("invalid_request", "Form answer fields are required");
        }
        const answer = Object.fromEntries(
          Object.entries(fields as Record<string, unknown>).filter(
            ([, value]) =>
              value !== undefined &&
              value !== "" &&
              !(Array.isArray(value) && value.length === 0),
          ),
        );
        await this.request(
          `/api/session/${encodeURIComponent(sessionID)}/form/${encodeURIComponent(nativeID)}/reply`,
          {},
          signal,
          "POST",
          { answer },
        );
        return;
      }
      if (action === "dismiss") {
        await this.request(
          `/api/session/${encodeURIComponent(sessionID)}/form/${encodeURIComponent(nativeID)}`,
          {},
          signal,
          "DELETE",
        );
        return;
      }
      throw new ProviderError("unsupported", `Unsupported form action: ${action}`);
    }

    throw new ProviderError("unsupported", `Unsupported attention kind: ${kind}`);
  }

  async listShells(
    query: ProviderShellQuery,
    signal: AbortSignal,
  ): Promise<Shell[]> {
    const directories = [...new Set(query.directories.filter(Boolean))];
    const scope: Array<string | undefined> = [undefined, ...directories];
    const byID = new Map<string, Shell>();
    let failures = 0;
    let firstFailure: unknown;

    for (let index = 0; index < scope.length; index += SHELL_LOCATION_CONCURRENCY) {
      const batch = scope.slice(index, index + SHELL_LOCATION_CONCURRENCY);
      const results = await Promise.allSettled(
        batch.map((directory) => this.listShellsAt(directory, signal)),
      );
      for (const result of results) {
        if (result.status === "rejected") {
          failures += 1;
          firstFailure ??= result.reason;
          continue;
        }
        for (const shell of result.value) byID.set(shell.id, shell);
      }
    }

    // One stale location must not hide shells from the others. Only a total
    // failure is reported as an unavailable provider.
    if (failures === scope.length && firstFailure) {
      throw firstFailure instanceof Error
        ? firstFailure
        : new Error(String(firstFailure));
    }
    return [...byID.values()];
  }

  async removeShell(
    id: string,
    query: ProviderShellStopQuery,
    signal: AbortSignal,
  ): Promise<void> {
    await this.request(
      `/api/shell/${encodeURIComponent(id)}`,
      query.directory ? { "location[directory]": query.directory } : {},
      signal,
      "DELETE",
    );
  }

  async shellOutput(
    id: string,
    query: ProviderShellOutputQuery,
    signal: AbortSignal,
  ): Promise<ShellOutput> {
    const response = await this.request<OpenCodeShellOutputResponse>(
      `/api/shell/${encodeURIComponent(id)}/output`,
      {
        ...(query.directory
          ? { "location[directory]": query.directory }
          : {}),
        cursor: query.cursor,
        limit: query.limit,
      },
      signal,
    );
    const links = shellLinksFromText(response.data.output);
    return {
      output: response.data.output,
      cursor: response.data.cursor,
      size: response.data.size,
      truncated: response.data.truncated,
      ...links,
    };
  }

  private async listShellsAt(
    directory: string | undefined,
    signal: AbortSignal,
  ): Promise<Shell[]> {
    const response = await this.request<OpenCodeShellsResponse>(
      "/api/shell",
      directory ? { "location[directory]": directory } : {},
      signal,
    );
    const location = directory ?? response.location?.directory;
    return Promise.all(
      response.data.map((raw) => this.toListedShell(raw, location, signal)),
    );
  }

  private async toListedShell(
    raw: OpenCodeShellRaw,
    directory: string | undefined,
    signal: AbortSignal,
  ): Promise<Shell> {
    let output: OpenCodeShellOutputRaw | undefined;
    let previewCursor = 0;
    try {
      const first = await this.shellOutput(
        raw.id,
        { directory, cursor: 0, limit: SHELL_OUTPUT_PREVIEW_BYTES },
        signal,
      );
      output = first;
      if (first.size > SHELL_OUTPUT_PREVIEW_BYTES) {
        const cursor = Math.max(0, first.size - SHELL_OUTPUT_PREVIEW_BYTES);
        const tail = await this.shellOutput(
          raw.id,
          { directory, cursor, limit: SHELL_OUTPUT_PREVIEW_BYTES },
          signal,
        );
        output = tail;
        previewCursor = cursor;
      }
    } catch {
      // The shell may exit between list and read. Keep its metadata.
    }
    return this.toShell(raw, directory, output && { ...output, cursor: previewCursor });
  }

  private toShell(
    raw: OpenCodeShellRaw,
    directory: string | undefined,
    output?: {
      output: string;
      cursor: number;
      size: number;
      truncated: boolean;
    },
  ): Shell {
    const metadata = asRecord(raw.metadata);
    const sessionID =
      typeof metadata?.sessionID === "string" ? metadata.sessionID : undefined;
    const status =
      raw.status === "running" ||
      raw.status === "exited" ||
      raw.status === "timeout" ||
      raw.status === "killed"
        ? raw.status
        : "unknown";
    const links = shellLinksFromText(
      [raw.command, output?.output].filter(Boolean).join("\n"),
    );
    return {
      id: `${this.id}:${raw.id}`,
      nativeID: raw.id,
      providerID: this.id,
      ...(sessionID ? { sessionRef: `${this.id}:${sessionID}` } : {}),
      command: raw.command,
      ...(directory ? { directory } : {}),
      ...(raw.cwd ? { cwd: raw.cwd } : {}),
      ...(raw.shell ? { shell: raw.shell } : {}),
      status,
      ...(typeof raw.pid === "number" ? { pid: raw.pid } : {}),
      ...(typeof raw.exit === "number" ? { exit: raw.exit } : {}),
      ...(raw.signal ? { signal: raw.signal } : {}),
      ...(raw.time?.started !== undefined ? { startedAt: raw.time.started } : {}),
      ...(raw.time?.completed !== undefined
        ? { completedAt: raw.time.completed }
        : {}),
      ...(metadata?.background === true ? { background: true } : {}),
      ...(output
        ? {
            output: output.output,
            outputCursor: output.cursor,
            outputSize: output.size,
            outputTruncated: output.truncated || output.cursor > 0,
          }
        : {}),
      ...links,
    };
  }

  async readResource(
    url: string,
    signal: AbortSignal,
    options: ProviderResourceOptions = {},
  ): Promise<ProviderResource> {
    return readProviderResource({
      url,
      baseUrl: this.baseUrl,
      headers: { Authorization: this.authorization },
      signal,
      providerLabel: "OpenCode",
      ...options,
    });
  }

  async openResource(
    url: string,
    signal: AbortSignal,
    options: ProviderResourceOptions = {},
  ): Promise<ProviderResourceOpen> {
    return openProviderResource({
      url,
      baseUrl: this.baseUrl,
      headers: { Authorization: this.authorization },
      signal,
      providerLabel: "OpenCode",
      ...options,
    });
  }

  /**
   * Read a file inside a session's working directory.
   *
   * OpenCode serves project files from `/api/fs/read/<path>` and scopes the read
   * with `location[directory]`, so the hub asks the provider instead of reading
   * the host disk itself.
   */
  /**
   * Roots this session may preview: the project canonical directory, its
   * sandboxes, and every saved worktree. A session directory that sits outside
   * all of them is not added, so a client-created session cannot widen previews
   * merely by choosing a directory.
   */
  async fileRoots(ref: string, signal: AbortSignal): Promise<string[]> {
    const nativeID = this.nativeID(ref);
    const response = await this.request<OpenCodeSessionResponse>(
      `/api/session/${encodeURIComponent(nativeID)}`,
      {},
      signal,
    );
    return this.fileRootsForSession(response.data, signal);
  }

  private async fileRootsForSession(
    raw: OpenCodeSessionRaw,
    signal: AbortSignal,
  ): Promise<string[]> {
    const directory = asDirectoryRoot(raw.location?.directory);
    if (!directory) return [];
    const projectID = raw.projectID;
    if (!projectID) return [directory];

    let roots = await this.projectRoots(projectID, signal);
    if (roots.length === 0) return [directory];
    if (!roots.some((root) => isWithinRoot(directory, root))) {
      await this.request(
        "/api/worktree/refresh",
        {},
        signal,
        "POST",
        {},
      ).catch(() => undefined);
      this.projectRootsCache.delete(projectID);
      roots = await this.projectRoots(projectID, signal);
    }
    return roots;
  }

  /**
   * Whether the session's checkout still resolves, plus the move destinations.
   *
   * OpenCode V2 answers `GET /api/location?location[directory]=…` with the
   * project location or a tagged `LocationNotFoundError`. The tag matters: an
   * older provider without the route also returns 404, and that must stay
   * unknown rather than marking every session missing.
   */
  async workspaceStatus(
    ref: string,
    signal: AbortSignal,
  ): Promise<SessionWorkspace | undefined> {
    const nativeID = this.nativeID(ref);
    const response = await this.request<OpenCodeSessionResponse>(
      `/api/session/${encodeURIComponent(nativeID)}`,
      {},
      signal,
    );
    const raw = response.data;
    const session = this.toSession(raw);
    const directory = asDirectoryRoot(session.directory);
    if (!directory) return undefined;

    const state = await this.locationState(directory, signal);
    if (state === "unknown") return undefined;
    if (state === "attached") return { state: "attached" };

    const directories: string[] = [];
    if (session.parentRef) {
      try {
        const parent = await this.getSession(session.parentRef, signal);
        if (parent.directory) directories.push(parent.directory);
      } catch {
        // A missing parent must not hide the project roots.
      }
    }
    const roots = raw.projectID
      ? await this.projectBaseRoots(raw.projectID, signal).catch(() => [])
      : [];
    directories.push(...roots);
    const unique = [...new Set(directories.filter(Boolean))].filter(
      (candidate) => candidate !== directory,
    );
    return {
      state: "missing",
      ...(unique.length > 0 ? { directories: unique } : {}),
    };
  }

  private async locationState(
    directory: string,
    signal: AbortSignal,
  ): Promise<"attached" | "missing" | "unknown"> {
    const url = new URL("/api/location", this.baseUrl);
    url.searchParams.set("location[directory]", directory);
    let response: Response;
    try {
      response = await fetch(url, {
        headers: {
          Authorization: this.authorization,
          Accept: "application/json",
        },
        signal,
      });
    } catch {
      return "unknown";
    }
    if (response.ok) return "attached";
    if (response.status === 404) {
      const body = (await response.json().catch(() => undefined)) as
        | { _tag?: unknown }
        | undefined;
      return body?._tag === "LocationNotFoundError" ? "missing" : "unknown";
    }
    return "unknown";
  }

  /**
   * Stable project locations: the canonical checkout and its sandboxes.
   *
   * The worktree registry can retain removed checkouts, so it is not a move
   * destination list. A user can still type another path in the dialog.
   */
  private async projectBaseRoots(
    projectID: string,
    signal: AbortSignal,
  ): Promise<string[]> {
    const projects = await this.request<
      OpenCodeProject[] | { data?: OpenCodeProject[] }
    >("/api/project", {}, signal);
    const list = Array.isArray(projects) ? projects : projects.data ?? [];
    const project = list.find((item) => item.id === projectID);
    const roots: string[] = [];
    const canonical = asDirectoryRoot(project?.canonical);
    if (canonical) roots.push(canonical);
    for (const sandbox of project?.sandboxes ?? []) {
      const root = asDirectoryRoot(sandbox);
      if (root) roots.push(root);
    }
    return roots;
  }

  private async projectRoots(
    projectID: string,
    signal: AbortSignal,
  ): Promise<string[]> {
    const cached = this.projectRootsCache.get(projectID);
    if (cached && Date.now() - cached.at < 60_000) return cached.roots;

    const projects = await this.request<
      OpenCodeProject[] | { data?: OpenCodeProject[] }
    >("/api/project", {}, signal);
    const list = Array.isArray(projects) ? projects : projects.data ?? [];
    const project = list.find((item) => item.id === projectID);
    const worktrees = await this.request<
      OpenCodeWorktree[] | { data?: OpenCodeWorktree[] }
    >("/api/worktree", { projectID }, signal);
    const treeList = Array.isArray(worktrees) ? worktrees : worktrees.data ?? [];

    const roots = new Set<string>();
    const canonical = asDirectoryRoot(project?.canonical);
    if (canonical) roots.add(canonical);
    for (const sandbox of project?.sandboxes ?? []) {
      const root = asDirectoryRoot(sandbox);
      if (root) roots.add(root);
    }
    for (const tree of treeList) {
      const root = asDirectoryRoot(tree.directory);
      if (root) roots.add(root);
    }
    const value = [...roots];
    if (this.projectRootsCache.size >= 50) this.projectRootsCache.clear();
    this.projectRootsCache.set(projectID, { at: Date.now(), roots: value });
    return value;
  }

  async readFile(
    input: ProviderFileRequest,
    signal: AbortSignal,
  ): Promise<ProviderResource> {
    const { url, path, directory } = await this.fileURL(input, signal);
    const options = {
      ...(input.maxBytes === undefined ? {} : { maxBytes: input.maxBytes }),
    };
    let resource: ProviderResource;
    try {
      resource = await this.readResource(url, signal, options);
    } catch (error) {
      const fallback = this.symlinkFallbackURL(error, directory, path);
      if (!fallback) throw this.fileError(error, path);
      try {
        resource = await this.readResource(fallback, signal, options);
      } catch (fallbackError) {
        throw this.fileError(fallbackError, path);
      }
    }
    return {
      ...resource,
      filename: resource.filename ?? path.split("/").at(-1),
    };
  }

  /**
   * Stream a session file, forwarding a seek to the provider.
   *
   * The browser seeks a video with `Range`; answering it upstream keeps the
   * hub from downloading a 100 MB clip again for every seek.
   */
  async openFile(
    input: ProviderFileRequest,
    signal: AbortSignal,
  ): Promise<ProviderResourceOpen> {
    const { url, path, directory } = await this.fileURL(input, signal);
    const options = {
      ...(input.maxBytes === undefined ? {} : { maxBytes: input.maxBytes }),
      ...(input.range === undefined ? {} : { range: input.range }),
    };
    let opened: ProviderResourceOpen;
    try {
      opened = await this.openResource(url, signal, options);
    } catch (error) {
      const fallback = this.symlinkFallbackURL(error, directory, path);
      if (!fallback) throw this.fileError(error, path);
      try {
        opened = await this.openResource(fallback, signal, options);
      } catch (fallbackError) {
        throw this.fileError(fallbackError, path);
      }
    }
    if (!("stream" in opened)) return opened;
    return { ...opened, filename: opened.filename ?? path.split("/").at(-1) };
  }

  /**
   * OpenCode refuses a symlink whose target resolves outside the scoped
   * `location[directory]`, reporting it as not found. A path already accepted
   * by the hub may still point through a symlink, so retry the same absolute
   * path relative to the provider host root and let OpenCode resolve it.
   */
  private symlinkFallbackURL(
    error: unknown,
    directory: string,
    path: string,
  ): string | undefined {
    if (
      directory === "/" ||
      !(error instanceof ProviderError) ||
      error.code !== "not_found"
    ) {
      return undefined;
    }
    const root = directory.replace(/\/+$/, "");
    const absolute = `${root}/${path}`;
    const encoded = absolute
      .split("/")
      .filter(Boolean)
      .map((segment) => encodeURIComponent(segment))
      .join("/");
    const url = new URL(`/api/fs/read/${encoded}`, this.baseUrl);
    url.searchParams.set("location[directory]", "/");
    return url.toString();
  }

  /**
   * Find files under a session's working directory by filename or path.
   *
   * OpenCode scopes `/api/fs/find` with the same location directory as file
   * reads and returns paths relative to it.
   */
  async findFiles(
    input: ProviderFileSearchRequest,
    signal: AbortSignal,
  ): Promise<string[]> {
    const directory = (
      input.directory ?? (await this.getSession(input.ref, signal)).directory
    )?.trim();
    const query = input.query.trim();
    if (!directory || !query) return [];
    const limit = input.limit ?? 50;
    const key = `${directory}\0${query.toLowerCase()}\0${limit}`;
    const cached = this.fileSearchCache.get(key);
    if (cached && Date.now() - cached.at < FILE_SEARCH_TTL_MS) {
      return [...cached.paths];
    }
    const active = this.fileSearchInFlight.get(key);
    if (active) return active;

    let run!: Promise<string[]>;
    run = (async () => {
      const response = await this.request<{
        data?: Array<{ path?: unknown }>;
      }>(
        "/api/fs/find",
        {
          "location[directory]": directory,
          query,
          type: "file",
          limit: String(limit),
        },
        signal,
      );
      const root = directory.replace(/\\/g, "/").replace(/\/+$/, "");
      const paths = new Set<string>();
      for (const entry of response.data ?? []) {
        const raw =
          typeof entry?.path === "string"
            ? entry.path.trim().replace(/\\/g, "/")
            : "";
        if (!raw) continue;
        let relative = raw;
        if (relative.startsWith("/")) {
          if (!root) relative = relative.slice(1);
          else if (relative === root) continue;
          else if (relative.startsWith(`${root}/`)) {
            relative = relative.slice(root.length + 1);
          } else continue;
        }
        try {
          paths.add(normalizeSessionPath(relative));
        } catch {
          // Ignore entries outside the session scope.
        }
      }
      const value = [...paths];
      if (this.fileSearchCache.size >= MAX_FILE_SEARCH_CACHE) {
        this.fileSearchCache.clear();
      }
      this.fileSearchCache.set(key, { at: Date.now(), paths: value });
      return value;
    })().finally(() => {
      if (this.fileSearchInFlight.get(key) === run) {
        this.fileSearchInFlight.delete(key);
      }
    });
    this.fileSearchInFlight.set(key, run);
    return run.then((paths) => [...paths]);
  }

  private async fileURL(
    input: ProviderFileRequest,
    signal: AbortSignal,
  ): Promise<{ url: string; path: string; directory: string }> {
    const path = normalizeSessionPath(input.path);
    const directory =
      input.directory ?? (await this.getSession(input.ref, signal)).directory;
    if (!directory) {
      throw new ProviderError(
        "invalid_request",
        "This session has no working directory",
      );
    }

    const encoded = path
      .split("/")
      .map((segment) => encodeURIComponent(segment))
      .join("/");
    const url = new URL(`/api/fs/read/${encoded}`, this.baseUrl);
    url.searchParams.set("location[directory]", directory);
    return { url: url.toString(), path, directory };
  }

  /**
   * A missing project file is not a missing attachment; name the path and the
   * scope so the UI can say something useful.
   */
  private fileError(error: unknown, path: string): unknown {
    if (error instanceof ProviderError && error.code === "not_found") {
      return new ProviderError(
        "not_found",
        `File not found in this session's working directory: ${path}`,
        { status: 404, retryable: false },
      );
    }
    return error;
  }

  async renameSession(
    ref: string,
    title: string,
    signal: AbortSignal,
  ): Promise<Session> {
    const nativeID = this.nativeID(ref);
    await this.request<void>(
      `/api/session/${encodeURIComponent(nativeID)}`,
      {},
      signal,
      "PATCH",
      { title },
    );
    return this.getSession(ref, signal);
  }

  async deleteSession(ref: string, signal: AbortSignal): Promise<void> {
    const nativeID = this.nativeID(ref);
    await this.request<void>(
      `/api/session/${encodeURIComponent(nativeID)}`,
      {},
      signal,
      "DELETE",
    );
  }

  async moveSession(
    ref: string,
    input: SessionMoveInput,
    signal: AbortSignal,
  ): Promise<Session> {
    const nativeID = this.nativeID(ref);
    await this.request<void>(
      `/api/session/${encodeURIComponent(nativeID)}/move`,
      {},
      signal,
      "POST",
      { directory: input.directory },
    );
    return this.getSession(ref, signal);
  }

  async markRead(ref: string, signal: AbortSignal): Promise<void> {
    const nativeID = this.nativeID(ref);
    const raw = await this.request<OpenCodeSessionResponse>(
      `/api/session/${encodeURIComponent(nativeID)}`,
      {},
      signal,
    );
    const idle = raw.data.time.idle ?? raw.data.time.updated;
    await this.request(
      `/api/session/${encodeURIComponent(nativeID)}/view`,
      {},
      signal,
      "POST",
      { idle },
    );
  }

  async subscribe(
    onEvent: Parameters<NonNullable<ProviderAdapter["subscribe"]>>[0],
    signal: AbortSignal,
  ): Promise<() => void> {
    const controller = new AbortController();
    const abort = () => controller.abort();
    signal.addEventListener("abort", abort, { once: true });
    void this.consumeEvents(onEvent, controller.signal).catch(() => undefined);
    return () => {
      controller.abort();
      signal.removeEventListener("abort", abort);
      this.liveMessages.clear();
      this.createdMessages.clear();
    };
  }

  private async consumeEvents(
    onEvent: Parameters<NonNullable<ProviderAdapter["subscribe"]>>[0],
    signal: AbortSignal,
  ): Promise<void> {
    while (!signal.aborted) {
      try {
        const response = await fetch(`${this.baseUrl}/api/event`, {
          headers: {
            Authorization: this.authorization,
            Accept: "text/event-stream",
          },
          signal,
        });
        if (!response.ok || !response.body) {
          throw new Error(`OpenCode event stream returned HTTP ${response.status}`);
        }

        await readSse(
          response.body,
          (message) => {
            let parsed: {
              type?: unknown;
              data?: unknown;
              properties?: unknown;
              location?: unknown;
              created?: unknown;
            };
            try {
              parsed = JSON.parse(message.data) as typeof parsed;
            } catch {
              return;
            }
            if (typeof parsed.type !== "string") return;

            const payload =
              asRecord(parsed.properties) ?? asRecord(parsed.data);
            if (!payload) return;
            const at = Date.now();
            const eventCreated =
              typeof parsed.created === "number" ? parsed.created : undefined;

            if (isShellEvent(parsed.type)) {
              this.emitShellEvent(onEvent, parsed.type, payload, parsed.location, at);
              return;
            }

            const sessionID = findSessionID(payload);
            if (!sessionID) return;

            const sessionRef = `${this.id}:${sessionID}`;

            if (
              parsed.type === "message.updated" ||
              parsed.type === "message.created"
            ) {
              const info =
                asRecord(payload.info) ??
                asRecord(payload.message) ??
                payload;
              const messageID =
                stringValue(info.id) ?? stringValue(payload.messageID);
              if (!messageID) return;

              const live = this.upsertLiveMessage(
                sessionRef,
                messageID,
                info,
                payload,
              );
              const background =
                live.role === "user" && typeof info.text === "string"
                  ? splitBackgroundShells(info.text)
                  : undefined;
              const backgroundOnly =
                background !== undefined &&
                background.results.length > 0 &&
                !background.prompt &&
                live.parts.size === 0;
              if (!backgroundOnly) this.emitLiveMessage(onEvent, live, at);
              if (background) {
                background.results.forEach((result, index) => {
                  this.emitMessage(
                    onEvent,
                    backgroundShellMessage(
                      sessionRef,
                      messageID,
                      live.createdAt,
                      result,
                      index,
                    ),
                    at,
                  );
                });
              }
              return;
            }

            if (parsed.type === "message.part.updated") {
              const part = asRecord(payload.part) ?? payload;
              const messageID =
                stringValue(part.messageID) ??
                stringValue(payload.messageID);
              if (!messageID) return;

              const live = this.upsertLiveMessage(
                sessionRef,
                messageID,
                asRecord(payload.info),
                payload,
              );
              this.upsertLivePart(live, part);
              this.emitLiveMessage(onEvent, live, at);
              return;
            }

            if (parsed.type === "message.part.delta") {
              const messageID = stringValue(payload.messageID);
              const partID = stringValue(payload.partID);
              const field = stringValue(payload.field);
              const delta = stringValue(payload.delta);
              const live = messageID
                ? this.liveMessages.get(`${sessionRef}:${messageID}`)
                : undefined;
              const existing = partID ? live?.parts.get(partID) : undefined;
              const next =
                existing && field && delta
                  ? applyLivePartDelta(existing, field, delta)
                  : undefined;
              if (live && partID && next) {
                live.parts.set(partID, next);
                this.emitLiveMessage(onEvent, live, at);
                return;
              }
              // A delta can only append to a part the adapter has already seen.
              // Missing state falls back to a refresh; the final full snapshot
              // remains the source of truth.
              onEvent({
                type: "session.updated",
                sessionRef,
                data: { eventType: parsed.type },
                at,
              });
              return;
            }

            if (
              this.handleSessionStreamEvent(
                onEvent,
                sessionRef,
                parsed.type,
                payload,
                eventCreated,
                at,
              )
            ) {
              return;
            }

            onEvent({
              type: "session.updated",
              sessionRef,
              data: { eventType: parsed.type },
              at,
            });
          },
          signal,
        );
      } catch {
        if (signal.aborted) return;
      }

      await delay(2_000, signal);
    }
  }

  private emitShellEvent(
    onEvent: Parameters<NonNullable<ProviderAdapter["subscribe"]>>[0],
    type: string,
    payload: Record<string, unknown>,
    location: unknown,
    at: number,
  ): void {
    const raw =
      asRecord(payload.shell) ??
      asRecord(payload.info) ??
      asRecord(payload.shellInfo);
    const shellID = stringValue(raw?.id) ?? stringValue(payload.id);
    if (!shellID) return;

    const directory =
      stringValue(asRecord(location)?.directory) ??
      stringValue(asRecord(payload.location)?.directory) ??
      stringValue(raw?.cwd);
    const sessionID =
      findSessionID(payload) ?? findSessionID(raw?.metadata);
    const sessionRef = sessionID ? `${this.id}:${sessionID}` : undefined;
    const shellRef = `${this.id}:${shellID}`;
    const output = eventShellOutput(payload.output);

    if (type === "session.shell.started" || type === "shell.created") {
      if (!raw) return;
      const shell = this.toShellFromRecord(raw, directory, output);
      if (!shell) return;
      onEvent({
        type: "shell.created",
        shellRef,
        ...(sessionRef ? { sessionRef } : {}),
        data: { shell, eventType: type },
        at,
      });
      return;
    }

    if (type === "session.shell.ended") {
      if (!raw) return;
      const shell = this.toShellFromRecord(raw, directory, output);
      if (!shell) return;
      onEvent({
        type: "shell.updated",
        shellRef,
        ...(sessionRef ? { sessionRef } : {}),
        data: { shell, eventType: type },
        at,
      });
      return;
    }

    if (type === "shell.exited") {
      onEvent({
        type: "shell.updated",
        shellRef,
        ...(sessionRef ? { sessionRef } : {}),
        data: {
          shellID,
          eventType: type,
          ...(stringValue(payload.status)
            ? { status: stringValue(payload.status) }
            : {}),
          ...(typeof payload.exit === "number" ? { exit: payload.exit } : {}),
        },
        at,
      });
      return;
    }

    onEvent({
      type: "shell.deleted",
      shellRef,
      ...(sessionRef ? { sessionRef } : {}),
      data: { shellID, eventType: type },
      at,
    });
  }

  private toShellFromRecord(
    raw: Record<string, unknown>,
    directory: string | undefined,
    output?: {
      output: string;
      cursor: number;
      size: number;
      truncated: boolean;
    },
  ): Shell | undefined {
    const command = stringValue(raw.command);
    const id = stringValue(raw.id);
    if (!command || !id) return undefined;
    const time = asRecord(raw.time);
    return this.toShell(
      {
        id,
        command,
        ...(stringValue(raw.status) ? { status: stringValue(raw.status) } : {}),
        ...(stringValue(raw.cwd) ? { cwd: stringValue(raw.cwd) } : {}),
        ...(stringValue(raw.shell) ? { shell: stringValue(raw.shell) } : {}),
        ...(stringValue(raw.file) ? { file: stringValue(raw.file) } : {}),
        ...(typeof raw.pid === "number" ? { pid: raw.pid } : {}),
        ...(typeof raw.exit === "number" ? { exit: raw.exit } : {}),
        ...(stringValue(raw.signal) ? { signal: stringValue(raw.signal) } : {}),
        ...(asRecord(raw.metadata) ? { metadata: asRecord(raw.metadata) } : {}),
        time: {
          ...(typeof time?.started === "number"
            ? { started: time.started }
            : {}),
          ...(typeof time?.completed === "number"
            ? { completed: time.completed }
            : {}),
        },
      },
      directory,
      output,
    );
  }

  private upsertLiveMessage(
    sessionRef: string,
    messageID: string,
    info: Record<string, unknown> | undefined,
    payload: Record<string, unknown>,
  ): OpenCodeLiveMessage {
    const key = `${sessionRef}:${messageID}`;
    let live = this.liveMessages.get(key);
    if (!live) {
      live = {
        id: messageID,
        sessionRef,
        role: "assistant",
        createdAt: 0,
        parts: new Map(),
      };
      this.liveMessages.set(key, live);
      if (this.liveMessages.size > 1_000) {
        const oldest = this.liveMessages.keys().next().value;
        if (oldest) this.liveMessages.delete(oldest);
      }
    }

    if (info) {
      live.role = roleFromInfo(info) ?? live.role;
      const created = numberValue(info.time, "created") ?? numberValue(info, "createdAt");
      if (created !== undefined) live.createdAt = created;
      const completed =
        numberValue(info.time, "completed") ?? numberValue(info, "completedAt");
      if (completed !== undefined) live.completedAt = completed;
      if (info.error !== undefined) live.error = info.error;
      if (typeof info.text === "string" && info.text) {
        // A background result rides in the user text; keep the prompt only.
        const split =
          live.role === "user" ? splitBackgroundShells(info.text) : undefined;
        if (!split || split.results.length === 0) {
          live.parts.set("text", { type: "text", text: info.text });
        } else if (split.prompt) {
          live.parts.set("text", { type: "text", text: split.prompt });
        } else {
          live.parts.delete("text");
        }
      }
      if (info.type === "shell") {
        // A shell run is a top-level message record, not a content part: map
        // it here so a background shell reaches the transcript while it runs.
        live.role = "system";
        const part = toShellPart(info as unknown as OpenCodeMessageRaw);
        if (part) {
          // The record is a full snapshot; a part update may have stored a
          // copy under the shell's own id first.
          for (const [key, existing] of live.parts) {
            if (existing.type === "shell") live.parts.delete(key);
          }
          live.parts.set("shell", part);
        }
      } else if (info.type === "compaction") {
        // A compaction is a top-level message record, not a content part: map
        // it here so a running compaction reaches the transcript before its summary.
        live.role = "system";
        const part = toCompactionPart(info as unknown as OpenCodeMessageRaw);
        if (part) live.parts.set("compaction", part);
      } else {
        const content = Array.isArray(info.content)
          ? info.content
          : Array.isArray(payload.parts)
            ? payload.parts
            : undefined;
        if (content) {
          content.forEach((part, index) => {
            if (asRecord(part)) this.upsertLivePart(live!, part as Record<string, unknown>, index);
          });
        }
      }
    }

    if (!live.createdAt) live.createdAt = Date.now();
    return live;
  }

  private upsertLivePart(
    live: OpenCodeLiveMessage,
    raw: Record<string, unknown>,
    index?: number,
  ): void {
    const part = toMessagePart(raw);
    if (part.type === "unknown") return;
    if (part.type === "shell") live.role = "system";
    const id =
      stringValue(raw.id) ??
      `${part.type}:${index ?? live.parts.size}`;
    live.parts.set(id, part);
  }

  /**
   * OpenCode v2 streams assistant output as session-scoped events carrying
   * `assistantMessageID` and a part `ordinal` instead of full part snapshots.
   * Rebuild the same live message the older message/part events produce.
   */
  private handleSessionStreamEvent(
    onEvent: Parameters<NonNullable<ProviderAdapter["subscribe"]>>[0],
    sessionRef: string,
    type: string,
    payload: Record<string, unknown>,
    eventCreated: number | undefined,
    at: number,
  ): boolean {
    if (!type.startsWith("session.")) return false;
    if (
      type === "session.execution.succeeded" ||
      type === "session.execution.failed" ||
      type === "session.execution.interrupted"
    ) {
      this.finishLiveMessages(onEvent, sessionRef, eventCreated ?? at, at);
      return false;
    }
    // These only describe the live step the message stream already covers;
    // publishing session.updated would trigger an unnecessary snapshot read.
    if (type === "session.step.first-token" || type === "session.step.streamed") {
      return true;
    }
    const messageID = stringValue(payload.assistantMessageID);
    if (!messageID) return false;
    const ordinal = numberValue(payload, "ordinal") ?? 0;

    const ensureLive = (createdAt?: number): OpenCodeLiveMessage => {
      const key = `${sessionRef}:${messageID}`;
      let live = this.liveMessages.get(key);
      if (!live) {
        live = {
          id: messageID,
          sessionRef,
          role: "assistant",
          createdAt: createdAt ?? eventCreated ?? at,
          parts: new Map(),
        };
        this.liveMessages.set(key, live);
        if (this.liveMessages.size > 1_000) {
          const oldest = this.liveMessages.keys().next().value;
          if (oldest) this.liveMessages.delete(oldest);
        }
      } else if (createdAt !== undefined && !live.createdAt) {
        live.createdAt = createdAt;
      }
      return live;
    };

    const partKey = (kind: "reasoning" | "text") => `${kind}:${ordinal}`;
    const kindFor = (value: string): "reasoning" | "text" | undefined =>
      value.startsWith("session.reasoning.")
        ? "reasoning"
        : value.startsWith("session.text.")
          ? "text"
          : undefined;

    if (type === "session.step.started") {
      ensureLive(numberValue(payload, "started"));
      return true;
    }
    if (type === "session.step.ended") {
      const key = `${sessionRef}:${messageID}`;
      const live = this.liveMessages.get(key);
      if (live) {
        if (live.completedAt === undefined) {
          live.completedAt = eventCreated ?? at;
          this.emitLiveMessage(onEvent, live, at);
        }
        this.liveMessages.delete(key);
      }
      return true;
    }

    const kind = kindFor(type);
    if (!kind) return false;

    if (type.endsWith(".started")) {
      const live = ensureLive();
      const key = partKey(kind);
      if (!live.parts.has(key)) live.parts.set(key, { type: kind, text: "" });
      this.emitLiveMessage(onEvent, live, at);
      return true;
    }

    if (type.endsWith(".delta")) {
      const delta = stringValue(payload.delta);
      if (!delta) return true;
      const live = ensureLive();
      const key = partKey(kind);
      const existing = live.parts.get(key);
      if (
        existing &&
        (existing.type === "text" || existing.type === "reasoning")
      ) {
        live.parts.set(key, { ...existing, text: existing.text + delta });
      } else {
        live.parts.set(key, { type: kind, text: delta });
      }
      this.emitLiveMessage(onEvent, live, at);
      return true;
    }

    if (type.endsWith(".ended")) {
      const text = stringValue(payload.text);
      const live = ensureLive();
      const key = partKey(kind);
      const existing = live.parts.get(key);
      if (typeof text === "string") {
        live.parts.set(key, { type: kind, text });
      } else if (!existing) {
        live.parts.set(key, { type: kind, text: "" });
      }
      this.emitLiveMessage(onEvent, live, at);
      return true;
    }

    return false;
  }

  private finishLiveMessages(
    onEvent: Parameters<NonNullable<ProviderAdapter["subscribe"]>>[0],
    sessionRef: string,
    completedAt: number,
    at: number,
  ): void {
    for (const [key, live] of [...this.liveMessages]) {
      if (live.sessionRef !== sessionRef) continue;
      if (live.completedAt === undefined) {
        live.completedAt = completedAt;
        this.emitLiveMessage(onEvent, live, at);
      }
      this.liveMessages.delete(key);
    }
  }

  private emitLiveMessage(
    onEvent: Parameters<NonNullable<ProviderAdapter["subscribe"]>>[0],
    live: OpenCodeLiveMessage,
    at: number,
  ): void {
    this.emitMessage(onEvent, toLiveMessage(live), at);
  }

  private emitMessage(
    onEvent: Parameters<NonNullable<ProviderAdapter["subscribe"]>>[0],
    message: Message,
    at: number,
  ): void {
    const key = `${message.sessionRef}:${message.id}`;
    const type = this.createdMessages.has(key)
      ? "message.updated"
      : "message.created";
    this.createdMessages.add(key);
    if (this.createdMessages.size > 2_000) {
      const oldest = this.createdMessages.values().next().value;
      if (oldest) this.createdMessages.delete(oldest);
    }

    onEvent({
      type,
      sessionRef: message.sessionRef,
      data: { message },
      at,
    });
  }

  private permissionAttention(request: OpenCodePermissionRequest): Attention {
    const summary =
      request.message ??
      `${request.action}: ${request.resources.join(", ")}`;
    return {
      id: `${this.id}:permission:${request.sessionID}:${request.id}`,
      sessionRef: `${this.id}:${request.sessionID}`,
      type: "permission",
      priority: "blocking",
      title: `Permission: ${request.action}`,
      summary,
      createdAt: Date.now(),
      actions: [
        { id: "approve_once", label: "Allow once", style: "primary" },
        { id: "approve_always", label: "Always allow" },
        { id: "deny", label: "Deny", style: "danger" },
      ],
      payload: request,
    };
  }

  private formAttention(form: OpenCodeFormInfo): Attention {
    const fields: AttentionField[] = [];
    let supported = true;
    for (const field of form.fields) {
      if (field.hidden) continue;
      const base = {
        id: field.key,
        label: field.title ?? field.key,
        // OpenCode forms expect every visible field to be answered; a provider
        // can opt out with an explicit false.
        required: field.required ?? true,
        ...(field.description ? { description: field.description } : {}),
      };
      if (field.type === "string") {
        if (field.options && field.options.length > 0) {
          fields.push({
            ...base,
            type: "select",
            defaultValue: field.default,
            options: field.options.map((option) => ({
              value: option.value,
              label: option.label,
              ...(option.description ? { description: option.description } : {}),
            })),
            ...(field.custom ? { custom: true } : {}),
          });
        } else {
          fields.push({
            ...base,
            type: "text",
            defaultValue: field.default,
            placeholder: field.placeholder,
          });
        }
      } else if (field.type === "number" || field.type === "integer") {
        fields.push({
          ...base,
          type: "number",
          defaultValue: field.default,
          placeholder: field.placeholder,
        });
      } else if (field.type === "boolean") {
        fields.push({
          ...base,
          type: "boolean",
          defaultValue: field.default,
        });
      } else if (field.type === "multiselect") {
        fields.push({
          ...base,
          type: "multiselect",
          defaultValue: field.default,
          options: field.options?.map((option) => ({
            value: option.value,
            label: option.label,
            ...(option.description ? { description: option.description } : {}),
          })),
          ...(field.custom ? { custom: true } : {}),
        });
      } else {
        supported = false;
      }
    }

    const detail = [form.description, form.message, form.question].find(
      (value) => typeof value === "string" && value.trim().length > 0,
    );
    return {
      id: `${this.id}:form:${form.sessionID}:${form.id}`,
      sessionRef: `${this.id}:${form.sessionID}`,
      type: "question",
      priority: "blocking",
      title: form.title,
      summary:
        detail?.trim() ??
        (supported
          ? `${fields.length} field${fields.length === 1 ? "" : "s"} ${
              fields.length === 1 ? "needs" : "need"
            } an answer`
          : "This form needs the provider UI"),
      createdAt: Date.now(),
      actions: [
        ...(supported
          ? [{ id: "answer", label: "Submit answer", style: "primary" as const }]
          : []),
        { id: "dismiss", label: "Cancel request", style: "danger" as const },
      ],
      ...(fields.length > 0 ? { fields } : {}),
      payload: form,
    };
  }

  private nativeID(ref: string): string {
    const separator = ref.indexOf(":");
    if (separator === -1 || ref.slice(0, separator) !== this.id) {
      throw new ProviderError("invalid_request", `Invalid OpenCode session reference: ${ref}`);
    }
    return ref.slice(separator + 1);
  }

  private toSession(raw: OpenCodeSessionRaw): Session {
    const directory = raw.location?.directory;
    return {
      ref: `${this.id}:${raw.id}`,
      providerID: this.id,
      nativeID: raw.id,
      title: raw.title?.trim() || "Untitled session",
      ...(directory ? { directory, project: projectName(directory) } : {}),
      ...(raw.parentID ? { parentRef: `${this.id}:${raw.parentID}` } : {}),
      // Subagents never earn a user-facing unread mark; unread belongs to the
      // parent task. Keep the provider flag out of the shared session shape.
      unread: raw.parentID ? false : sessionUnread(raw),
      ...(raw.fork?.sessionID
        ? { forkRef: `${this.id}:${raw.fork.sessionID}` }
        : {}),
      ...(raw.agent ? { agent: raw.agent } : {}),
      ...(raw.model ? { model: modelRef(raw.model) } : {}),
      status: openCodeSessionStatus(raw),
      updatedAt: raw.time.updated,
      createdAt: raw.time.created,
      ...(typeof raw.cost === "number" ? { cost: raw.cost } : {}),
      ...(raw.tokens
        ? {
            tokens: {
              input: raw.tokens.input,
              output: raw.tokens.output,
              total:
                (raw.tokens.input ?? 0) +
                (raw.tokens.output ?? 0) +
                (raw.tokens.reasoning ?? 0),
            },
          }
        : {}),
    };
  }

  private toMessages(sessionRef: string, raw: OpenCodeMessageRaw): Message[] {
    const createdAt = raw.time?.created ?? 0;

    if (raw.type === "user") {
      const fileParts = (raw.files ?? [])
        .map(toFilePart)
        .filter((part): part is MessagePart => Boolean(part));
      const { prompt, results } = splitBackgroundShells(raw.text ?? "");
      const parts: MessagePart[] = [
        ...(prompt ? [{ type: "text" as const, text: prompt }] : []),
        ...fileParts,
      ];
      return [
        ...(parts.length > 0
          ? [
              {
                id: raw.id,
                sessionRef,
                role: "user" as const,
                parts,
                createdAt,
              },
            ]
          : []),
        ...results.map((result, index) =>
          backgroundShellMessage(sessionRef, raw.id, createdAt, result, index),
        ),
      ];
    }

    if (raw.type === "shell") {
      const part = toShellPart(raw);
      if (!part) return [];
      return [
        {
          id: raw.id,
          sessionRef,
          role: "system",
          parts: [part],
          createdAt,
        },
      ];
    }

    if (raw.type === "compaction") {
      const part = toCompactionPart(raw);
      if (!part) return [];
      return [
        {
          id: raw.id,
          sessionRef,
          role: "system",
          parts: [part],
          createdAt,
        },
      ];
    }

    if (raw.type === "synthetic") {
      const text = raw.text ?? "";
      const description = raw.description?.trim();
      const metadata = asRecord(raw.metadata);
      if (!text && !description) return [];
      return [
        {
          id: raw.id,
          sessionRef,
          role: "system",
          parts: [
            {
              type: "synthetic",
              text,
              ...(description ? { description } : {}),
              ...(metadata ? { metadata } : {}),
            },
          ],
          createdAt,
        },
      ];
    }

    if (raw.type !== "assistant") return [];

    const parts: MessagePart[] = (raw.content ?? []).map((part) =>
      toMessagePart(part),
    );

    return [
      {
        id: raw.id,
        sessionRef,
        role: "assistant",
        parts,
        createdAt,
        ...(raw.time?.completed ? { completedAt: raw.time.completed } : {}),
        ...(raw.time?.created && !raw.time?.completed ? { streaming: true } : {}),
        ...(toUsage(raw) ? { usage: toUsage(raw) } : {}),
        ...(raw.error ? { metadata: { error: raw.error } } : {}),
      },
    ];
  }

  private async request<T>(
    path: string,
    query: Record<string, string | number | undefined>,
    signal: AbortSignal,
    method = "GET",
    body?: unknown,
  ): Promise<T> {
    const url = new URL(`${this.baseUrl}${path}`);
    for (const [key, value] of Object.entries(query)) {
      if (value !== undefined) url.searchParams.set(key, String(value));
    }

    let response: Response;
    try {
      response = await fetch(url, {
        method,
        headers: {
          Authorization: this.authorization,
          Accept: "application/json",
          ...(body === undefined ? {} : { "Content-Type": "application/json" }),
        },
        signal,
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      });
    } catch (error) {
      if (signal.aborted) throw error;
      throw new ProviderError(
        "provider_offline",
        `Unable to reach OpenCode at ${this.baseUrl}`,
        { cause: error },
      );
    }

    if (response.status === 204) return undefined as T;
    if (!response.ok) {
      const message = await response.text().catch(() => "");
      if (response.status === 401 || response.status === 403) {
        throw new ProviderError("provider_auth_error", "OpenCode rejected the credentials", {
          status: response.status,
          retryable: false,
        });
      }
      if (response.status === 404) {
        throw new ProviderError("not_found", "OpenCode resource not found", {
          status: 404,
          retryable: false,
        });
      }
      if (response.status === 409) {
        throw new ProviderError("conflict", "OpenCode rejected the request because it conflicts with the current session state", {
          status: 409,
          retryable: false,
        });
      }
      if (response.status === 429) {
        throw new ProviderError("rate_limited", "OpenCode rate limit reached", {
          status: 429,
        });
      }
      throw new ProviderError(
        response.status >= 500 ? "internal" : "invalid_request",
        message || `OpenCode returned HTTP ${response.status}`,
        { status: response.status },
      );
    }

    try {
      return (await response.json()) as T;
    } catch (error) {
      throw new ProviderError("internal", "OpenCode returned invalid JSON", {
        cause: error,
      });
    }
  }
}

function projectName(directory: string): string {
  const clean = directory.replace(/\/+$/, "");
  return clean.slice(clean.lastIndexOf("/") + 1) || clean;
}

function modelRef(model: { id: string; providerID: string; variant?: string }): string {
  const value = model.id.startsWith(`${model.providerID}/`)
    ? model.id
    : `${model.providerID}/${model.id}`;
  return model.variant ? `${value}#${model.variant}` : value;
}

function variantLabel(value: string): string {
  return value
    .replace(/[-_]+/g, " ")
    .replace(/\b\w/g, (character) => character.toUpperCase());
}

function parseModel(
  model: string | undefined,
): { providerID: string; id: string; variant?: string } | undefined {
  if (!model) return undefined;
  const [value, variant] = model.split("#", 2);
  const slash = value?.indexOf("/") ?? -1;
  if (!value || slash <= 0 || slash === value.length - 1) return undefined;
  return {
    providerID: value.slice(0, slash),
    id: value.slice(slash + 1),
    ...(variant ? { variant } : {}),
  };
}

/**
 * OpenCode keeps the previous execution's `idle` timestamp while a new run is
 * active and marks the new run with `busy`. Presence of `idle` alone therefore
 * does not mean the session is idle.
 */
export const STALE_RUNNING_MS = 30 * 60_000;

export function openCodeSessionStatus(
  raw: OpenCodeSessionRaw,
  now = Date.now(),
): SessionStatus {
  const { busy, idle } = raw.time;
  if (busy !== undefined && (idle === undefined || busy > idle)) {
    // A busy run that has not updated for half an hour is stuck. OpenCode can
    // leave `busy` set after a failed form/question tool; without this, the
    // session never leaves running and the composer only offers Steer. This
    // applies whether or not a previous run left an `idle` timestamp.
    if (now - raw.time.updated > STALE_RUNNING_MS) {
      return raw.outcome === "failed" ? "error" : "idle";
    }
    return "running";
  }
  // No busy marker means no active run. A session may update its title,
  // metadata, folder, or fork pointer without ever setting busy; treating
  // `updated > created` as running made renamed and forked sessions stick.
  if (raw.outcome === "failed") return "error";
  return "idle";
}

function sessionUnread(raw: OpenCodeSessionRaw): boolean {
  if (raw.time.viewed === undefined) return true;
  return raw.time.idle !== undefined && raw.time.viewed < raw.time.idle;
}

const SHELL_EVENT_TYPES = new Set([
  "session.shell.started",
  "session.shell.ended",
  "shell.created",
  "shell.exited",
  "shell.deleted",
]);

function isShellEvent(type: string): boolean {
  return SHELL_EVENT_TYPES.has(type);
}

function eventShellOutput(value: unknown): {
  output: string;
  cursor: number;
  size: number;
  truncated: boolean;
} | undefined {
  const record = asRecord(value);
  if (!record || typeof record.output !== "string") return undefined;
  return {
    output: record.output,
    cursor: 0,
    size:
      typeof record.size === "number"
        ? record.size
        : record.output.length,
    truncated: record.truncated === true,
  };
}

function findSessionID(value: unknown, depth = 0): string | undefined {
  if (depth > 5 || !value || typeof value !== "object") return undefined;
  if (
    "sessionID" in value &&
    typeof (value as { sessionID?: unknown }).sessionID === "string"
  ) {
    const id = (value as { sessionID: string }).sessionID;
    if (id.startsWith("ses")) return id;
  }
  for (const child of Object.values(value as Record<string, unknown>)) {
    const found = findSessionID(child, depth + 1);
    if (found) return found;
  }
  return undefined;
}

async function delay(ms: number, signal: AbortSignal): Promise<void> {
  await new Promise<void>((resolve) => {
    if (signal.aborted) {
      resolve();
      return;
    }
    const timer = setTimeout(resolve, ms);
    signal.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        resolve();
      },
      { once: true },
    );
  });
}

/**
 * Per-turn usage, kept rather than folded into the session total. A context
 * reading is `input + cacheRead + cacheWrite` on the newest turn: the cached
 * prompt is still in the window even though it is billed at a lower rate.
 */
function toUsage(raw: OpenCodeMessageRaw): MessageUsage | undefined {
  const tokens = asRecord(raw.tokens);
  if (!tokens) return undefined;
  const count = (value: unknown): number | undefined =>
    typeof value === "number" && Number.isFinite(value) && value >= 0
      ? value
      : undefined;
  const input = count(tokens.input);
  if (input === undefined) return undefined;
  const cache = asRecord(tokens.cache);
  const output = count(tokens.output);
  const reasoning = count(tokens.reasoning);
  const cacheRead = count(cache?.read);
  const cacheWrite = count(cache?.write);
  const model = raw.model
    ? `${raw.model.providerID}/${raw.model.id}`
    : undefined;
  return {
    input,
    ...(output !== undefined ? { output } : {}),
    ...(reasoning !== undefined ? { reasoning } : {}),
    ...(cacheRead !== undefined ? { cacheRead } : {}),
    ...(cacheWrite !== undefined ? { cacheWrite } : {}),
    ...(model ? { model } : {}),
  };
}

function toCompactionPart(raw: OpenCodeMessageRaw): MessagePart | undefined {
  const status = typeof raw.status === "string" ? raw.status : "completed";
  const running =
    status === "running" || status === "pending" || status === "streaming";
  const failed = status === "failed";
  const summary = typeof raw.summary === "string" ? raw.summary : "";
  // The summary is the compaction output; a running or failed record has none.
  if (!summary && !running && !failed) return undefined;
  const error = asRecord(raw.error);
  const errorMessage =
    typeof error?.message === "string" && error.message
      ? error.message
      : undefined;
  const errorType = typeof error?.type === "string" ? error.type : undefined;
  const tokens = asRecord(raw.tokens);
  const tokenCount = (value: unknown) =>
    typeof value === "number" && Number.isFinite(value) ? value : 0;
  return {
    type: "compaction",
    reason: typeof raw.reason === "string" ? raw.reason : "auto",
    status,
    summary,
    ...(failed
      ? {
          error: errorMessage ?? "Compaction failed",
          retryable: errorType !== "compaction.unavailable",
        }
      : {}),
    ...(raw.model?.id && raw.model?.providerID
      ? { model: `${raw.model.providerID}/${raw.model.id}` }
      : {}),
    ...(typeof raw.cost === "number" ? { cost: raw.cost } : {}),
    ...(tokens
      ? {
          tokens: {
            input: tokenCount(tokens.input),
            output: tokenCount(tokens.output),
            reasoning: tokenCount(tokens.reasoning),
          },
        }
      : {}),
  };
}

function toShellPart(raw: OpenCodeMessageRaw): MessagePart | undefined {
  const command = typeof raw.command === "string" ? raw.command : undefined;
  if (!command) return undefined;
  const output = asRecord(raw.output);
  const text = output && typeof output.output === "string" ? output.output : undefined;
  const metadata = asRecord(raw.metadata);
  return {
    type: "shell",
    id: String(raw.shellID ?? raw.id ?? ""),
    command,
    status: typeof raw.status === "string" ? raw.status : "unknown",
    background: metadata?.background === true,
    ...(typeof raw.exit === "number" ? { exit: raw.exit } : {}),
    ...(text ? { output: text } : {}),
    ...(output?.truncated === true ? { truncated: true } : {}),
    ...(raw.time?.created !== undefined ? { startedAt: raw.time.created } : {}),
    ...(raw.time?.completed !== undefined ? { completedAt: raw.time.completed } : {}),
  };
}

interface BackgroundShellResult {
  id?: string;
  state: string;
  command: string;
  output?: string;
}

const BACKGROUND_RESULT_TAG = "<background-result";
const BACKGROUND_RESULT_CLOSE = "</background-result>";

/**
 * Split a user turn into its prompt and any background shell results.
 *
 * OpenCode delivers a finished background shell by injecting a
 * `<background-result kind="shell" …>` header into the user text. The command
 * attribute is interpolated raw, so it may contain unescaped quotes; the
 * header ends at its closing `">`, and the body runs to the closing tag or the
 * end of the message. A text without the header is returned untouched.
 */
function splitBackgroundShells(text: string): {
  prompt: string;
  results: BackgroundShellResult[];
} {
  if (!text.includes(BACKGROUND_RESULT_TAG)) return { prompt: text, results: [] };

  const results: BackgroundShellResult[] = [];
  let prompt = "";
  let cursor = 0;
  while (cursor < text.length) {
    const start = text.indexOf(BACKGROUND_RESULT_TAG, cursor);
    if (start < 0) {
      prompt += text.slice(cursor);
      break;
    }
    prompt += text.slice(cursor, start);

    const commandKey = text.indexOf('command="', start);
    const tagEnd =
      commandKey < 0
        ? -1
        : backgroundHeaderEnd(text, commandKey + 'command="'.length);
    if (commandKey < 0 || tagEnd < 0) {
      // A malformed header is left as plain text; do not swallow the message.
      prompt += text.slice(start);
      break;
    }

    const header = text.slice(start, commandKey);
    if (!/^<background-result\s/.test(header) || !/\bkind="shell"/.test(header)) {
      prompt += text.slice(start, tagEnd + 2);
      cursor = tagEnd + 2;
      continue;
    }

    const id = headerAttribute(header, "id");
    const state = headerAttribute(header, "state") ?? "unknown";
    const command = unescapeAttribute(
      text.slice(commandKey + 'command="'.length, tagEnd),
    );
    let bodyStart = tagEnd + 2;
    if (text[bodyStart] === "\r") bodyStart += 1;
    if (text[bodyStart] === "\n") bodyStart += 1;
    const close = text.indexOf(BACKGROUND_RESULT_CLOSE, bodyStart);
    const bodyEnd = close < 0 ? text.length : close;
    const output = text.slice(bodyStart, bodyEnd);
    results.push({
      ...(id ? { id } : {}),
      state,
      command,
      ...(output ? { output } : {}),
    });

    if (close < 0) break;
    cursor = close + BACKGROUND_RESULT_CLOSE.length;
  }

  return { prompt: prompt.replace(/\s+$/, ""), results };
}

/**
 * The header's closing `">` usually precedes the body's newline. Prefer the
 * first one followed by a line break or the end of the text so a command that
 * itself contains `">` is not cut short, then accept any `">` as a fallback.
 */
function backgroundHeaderEnd(text: string, from: number): number {
  let index = text.indexOf('">', from);
  while (index >= 0) {
    const next = text[index + 2];
    if (next === undefined || next === "\n" || next === "\r") return index;
    index = text.indexOf('">', index + 1);
  }
  return text.indexOf('">', from);
}

function headerAttribute(header: string, name: string): string | undefined {
  return new RegExp(`\\b${name}="([^"]*)"`).exec(header)?.[1];
}

function unescapeAttribute(value: string): string {
  return value.replace(/\\(["\\])/g, "$1");
}

/** A background result renders like a provider shell record: a system row. */
function backgroundShellMessage(
  sessionRef: string,
  userMessageID: string,
  createdAt: number,
  result: BackgroundShellResult,
  index: number,
): Message {
  return {
    id: `${userMessageID}:background:${index}`,
    sessionRef,
    role: "system",
    parts: [
      {
        type: "shell",
        id: result.id ?? "",
        command: result.command,
        status: result.state,
        background: true,
        ...(result.output ? { output: result.output } : {}),
      },
    ],
    createdAt,
  };
}

function toMessagePart(raw: Record<string, unknown>): MessagePart {
  const type = raw.type;
  if (type === "text") {
    return { type: "text", text: String(raw.text ?? "") };
  }
  if (type === "shell") {
    return (
      toShellPart(raw as unknown as OpenCodeMessageRaw) ?? { type: "unknown", raw }
    );
  }
  if (type === "reasoning") {
    return { type: "reasoning", text: String(raw.text ?? "") };
  }
  if (type === "tool") {
    const state = asRecord(raw.state) ?? {};
    const time = asRecord(raw.time) ?? {};
    const metadata = asRecord(state.metadata);
    const startedAt = numberValue(time, "created");
    const completedAt = numberValue(time, "completed");
    return {
      type: "tool",
      id: String(raw.id ?? raw.callID ?? ""),
      name: String(raw.name ?? raw.tool ?? "tool"),
      status: String(state.status ?? raw.status ?? "unknown"),
      input: state.input,
      output: state.content ?? state.output ?? state.error,
      ...(metadata ? { metadata } : {}),
      ...(startedAt !== undefined ? { startedAt } : {}),
      ...(completedAt !== undefined ? { completedAt } : {}),
    };
  }
  if (type === "file") {
    return toFilePart(raw) ?? { type: "unknown", raw };
  }
  return { type: "unknown", raw };
}

function toFilePart(raw: Record<string, unknown>): MessagePart | undefined {
  const source =
    raw.source && typeof raw.source === "object"
      ? (raw.source as Record<string, unknown>)
      : undefined;
  const name =
    stringValue(raw.name) ??
    stringValue(raw.filename) ??
    stringValue(raw.title) ??
    "File";
  const mimeType =
    stringValue(raw.mime) ??
    stringValue(raw.mimeType) ??
    "application/octet-stream";
  const data = stringValue(raw.data);
  const url =
    stringValue(raw.url) ??
    stringValue(raw.path) ??
    stringValue(raw.uri) ??
    (source?.type === "uri" ? stringValue(source.uri) : undefined);

  if (url) {
    return {
      type: "file",
      name,
      mimeType,
      url,
    };
  }
  if (data) {
    return {
      type: "file",
      name,
      mimeType,
      url: `data:${mimeType};base64,${data}`,
    };
  }
  return undefined;
}

function applyLivePartDelta(
  part: MessagePart,
  field: string,
  delta: string,
): MessagePart | undefined {
  if (field !== "text") return undefined;
  if (part.type === "text" || part.type === "reasoning") {
    return { ...part, text: part.text + delta };
  }
  return undefined;
}

function toLiveMessage(live: OpenCodeLiveMessage): Message {
  return {
    id: live.id,
    sessionRef: live.sessionRef,
    role: live.role,
    parts: [...live.parts.values()],
    createdAt: live.createdAt,
    ...(live.completedAt !== undefined ? { completedAt: live.completedAt } : {}),
    ...(live.role === "assistant" && live.completedAt === undefined
      ? { streaming: true }
      : {}),
    ...(live.error !== undefined ? { metadata: { error: live.error } } : {}),
  };
}

function asDirectoryRoot(value: string | undefined): string | undefined {
  const slashed = value?.trim().replace(/\\/g, "/");
  if (!slashed?.startsWith("/")) return undefined;
  return slashed.replace(/\/+$/, "") || "/";
}

function isWithinRoot(value: string, root: string): boolean {
  return value === root || value.startsWith(`${root}/`);
}

function roleFromInfo(info: Record<string, unknown>): Message["role"] | undefined {
  const role = info.role ?? info.type;
  if (role === "user" || role === "assistant" || role === "system" || role === "tool") {
    return role;
  }
  return undefined;
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return value && typeof value === "object"
    ? (value as Record<string, unknown>)
    : undefined;
}

function stringValue(value: unknown): string | undefined {
  return typeof value === "string" ? value : undefined;
}

function numberValue(
  record: unknown,
  key: string,
): number | undefined {
  const value = asRecord(record)?.[key];
  return typeof value === "number" ? value : undefined;
}

/** The text and file names of a user turn, for the restored draft. */
function historyPrompt(message: Message): HistoryPrompt {
  return {
    text: message.parts
      .filter(
        (part): part is Extract<MessagePart, { type: "text" }> =>
          part.type === "text",
      )
      .map((part) => part.text)
      .join("\n")
      .trim(),
    attachments: message.parts
      .filter(
        (part): part is Extract<MessagePart, { type: "file" }> =>
          part.type === "file",
      )
      .map((part) => part.name),
  };
}

/**
 * OpenCode's revert reports changed files as `FileDiff.Info`. The hub only
 * needs the name and status; v1 never applies them.
 */
function toHistoryFiles(files: unknown): HistoryFileChange[] {
  if (!Array.isArray(files)) return [];
  const changes: HistoryFileChange[] = [];
  for (const item of files) {
    const record = asRecord(item);
    const path =
      stringValue(record?.file) ??
      stringValue(record?.path) ??
      stringValue(record?.filename);
    const status = record?.status;
    if (
      !path ||
      (status !== "added" && status !== "deleted" && status !== "modified")
    ) {
      continue;
    }
    changes.push({
      path,
      status,
      ...(typeof record?.additions === "number"
        ? { additions: record.additions }
        : {}),
      ...(typeof record?.deletions === "number"
        ? { deletions: record.deletions }
        : {}),
    });
  }
  return changes;
}
