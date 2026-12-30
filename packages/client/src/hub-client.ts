import type {
  AssistantInput,
  AssistantReplyInput,
  AssistantActionDecision,
  AssistantAgentTest,
  AssistantAgentTestInput,
  AssistantEvent,
  AssistantMessageInput,
  AssistantRun,
  AssistantRunAccepted,
  AssistantStatus,
  AssistantThread,
  AssistantThreadDetail,
  AssistantThreadInput,
  AssistantModels,
  AssistantThreadPage,
  AssistantTurn,
  AssistantView,
  Attachment,
  AttentionActionInput,
  AttentionPage,
  AttentionType,
  AuthCheck,
  AutomationApproval,
  AutomationApprovalAction,
  AutomationRun,
  AutomationSettingsInput,
  AutomationView,
  BranchPoint,
  ForkInput,
  ProviderHealth,
  Diagnostics,
  ErrorResponse,
  CreateSessionInput,
  Draft,
  FileResolution,
  Handoff,
  HandoffCreate,
  HandoffPolicy,
  HandoffPolicyView,
  HandoffReply,
  HandoffStatus,
  GlassTranscriptPage,
  GlassTranscriptQuery,
  Health,
  InboxPage,
  MessagePage,
  MessagesQuery,
  NotificationDelivery,
  NotificationSettings,
  NotificationSettingsInput,
  NotificationTestResult,
  PairingCode,
  PairingSession,
  PushSubscription,
  PushSubscriptionInput,
  SessionRefresh,
  Provider,
  ProviderInput,
  ProviderOptions,
  ProviderUpdateInput,
  QuestionPrompt,
  QuestionSummaryPage,
  ReplyMode,
  ReplyAudit,
  ReplyFeedbackEntry,
  ReplyFeedbackInput,
  ReplyFeedbackPage,
  ReplyOptions,
  RetryPreview,
  SendDelivery,
  SendInput,
  SendResult,
  Session,
  SessionHistory,
  SessionListQuery,
  SessionPage,
  SessionSelectionInput,
  ShellListQuery,
  ShellOutput,
  ShellOutputQuery,
  ShellPage,
  ShellStopQuery,
  SessionThread,
  Snapshot,
  SpeechAudioInput,
  SpeechInput,
  SpeechPreview,
  SpeechStreamEvent,
  SpeechVoice,
  TranscriptionResult,
  TranscriptCacheInput,
  TranscriptCacheView,
  SearchPage,
  SearchQuery,
  SessionLineage,
  LocalDataView,
  LocalDataStore,
  LocalRetentionInput,
} from "@amoshydra/oktoso-contracts";
import { HubError } from "./errors";
import { SseParser } from "./sse-parser";
import {
  runEventStream,
  type ConnectionStatus,
} from "./event-stream";

export interface HubClientOptions {
  baseUrl?: string;
  token?: string;
  credentials?: RequestCredentials;
  fetchImpl?: typeof fetch;
  /** Retries for idempotent GET reads after a network/timeout/5xx failure. */
  retries?: number;
}

export interface UploadAttachmentOptions {
  signal?: AbortSignal;
  /** Bytes sent and total multipart bytes, reported by browser XHR. */
  onProgress?: (loaded: number, total: number) => void;
}

/** Synthesized audio plus the text-preparation notes the UI can show. */
export interface SpeechAudio {
  blob: Blob;
  mimeType: string;
  summaryUsed: boolean;
  summaryFailed: boolean;
  codeSkipped: boolean;
  truncated: boolean;
  characters: number;
}

/** Progressive audio bytes with the same preparation notes as `speak`. */
export interface SpeechStreamAudio {
  stream: ReadableStream<Uint8Array>;
  mimeType: string;
  summaryUsed: boolean;
  summaryFailed: boolean;
  codeSkipped: boolean;
  truncated: boolean;
  characters: number;
}

function parseSpeechStreamEvent(data: string): SpeechStreamEvent | undefined {
  if (!data) return undefined;
  let value: unknown;
  try {
    value = JSON.parse(data);
  } catch {
    return undefined;
  }
  if (!value || typeof value !== "object") return undefined;
  const event = value as {
    type?: unknown;
    index?: unknown;
    text?: unknown;
    streaming?: unknown;
    preview?: unknown;
    code?: unknown;
    message?: unknown;
    retryable?: unknown;
  };
  if (
    event.type === "segment" &&
    typeof event.index === "number" &&
    Number.isInteger(event.index) &&
    event.index >= 0 &&
    typeof event.text === "string" &&
    event.text.length > 0
  ) {
    return {
      type: "segment",
      index: event.index,
      text: event.text,
      ...(typeof event.streaming === "boolean"
        ? { streaming: event.streaming }
        : {}),
    };
  }
  if (
    event.type === "done" &&
    event.preview &&
    typeof event.preview === "object"
  ) {
    return { type: "done", preview: event.preview as SpeechPreview };
  }
  if (
    event.type === "error" &&
    typeof event.code === "string" &&
    typeof event.message === "string"
  ) {
    return {
      type: "error",
      code: event.code,
      message: event.message,
      ...(typeof event.retryable === "boolean"
        ? { retryable: event.retryable }
        : {}),
    };
  }
  return undefined;
}

export class HubClient {
  private readonly baseUrl: string;
  private readonly fetchImpl: typeof fetch;
  private readonly usesDefaultFetch: boolean;
  private readonly credentials: RequestCredentials;
  private readonly retries: number;
  private token: string | undefined;

  constructor(options: HubClientOptions) {
    this.baseUrl = (options.baseUrl ?? "").replace(/\/$/, "");
    this.token = options.token?.trim() || undefined;
    this.credentials = options.credentials ?? "same-origin";
    this.usesDefaultFetch = options.fetchImpl === undefined;
    this.fetchImpl = options.fetchImpl ?? fetch.bind(globalThis);
    this.retries = Math.max(0, options.retries ?? 0);
  }

  setToken(token: string | undefined): void {
    this.token = token?.trim() || undefined;
  }

  async health(): Promise<Health> {
    return this.request<Health>("/api/v1/health", { auth: false });
  }

  async authCheck(): Promise<AuthCheck> {
    return this.request<AuthCheck>("/api/v1/auth/check");
  }

  /** One compressed boot read: auth, health, providers, attention, settings. */
  async snapshot(): Promise<Snapshot> {
    try {
      return await this.request<Snapshot>("/api/v1/snapshot", {
        timeoutMs: 20_000,
      });
    } catch (error) {
      // A browser can pick up new static assets before the hub process is
      // restarted. An older hub treats the unknown route as admin-only, so
      // fall back to the individual boot reads instead of locking the screen.
      if (
        !(error instanceof HubError) ||
        (error.status !== 403 && error.status !== 404 && error.status !== 405)
      ) {
        throw error;
      }
      const [
        authCheck,
        health,
        providers,
        diagnostics,
        attention,
        approvals,
        assistantSettings,
        assistantStatus,
      ] = await Promise.all([
        this.authCheck(),
        this.health(),
        this.providers().catch(() => undefined),
        this.diagnostics().catch(() => undefined),
        this.attention().catch(() => undefined),
        this.automationApprovals().catch(() => undefined),
        this.assistantSettings().catch(() => undefined),
        this.assistantStatus().catch(() => undefined),
      ]);
      return {
        version: health.version,
        ...(authCheck.auth ? { auth: authCheck.auth } : {}),
        health,
        ...(providers ? { providers } : {}),
        ...(diagnostics ? { diagnostics } : {}),
        ...(attention ? { attention } : {}),
        ...(approvals ? { approvals: { data: approvals } } : {}),
        ...(assistantSettings ? { assistantSettings } : {}),
        ...(assistantStatus ? { assistantStatus } : {}),
      };
    }
  }

  async pair(profile?: "phone" | "g2"): Promise<PairingCode> {
    return this.request<PairingCode>("/api/v1/auth/pair", {
      method: "POST",
      ...(profile ? { body: { profile } } : {}),
    });
  }

  async connect(
    code: string,
    profile?: "phone" | "g2",
  ): Promise<PairingSession> {
    return this.request<PairingSession>("/api/v1/auth/connect", {
      method: "POST",
      body: { code, ...(profile ? { profile } : {}) },
    });
  }

  async refresh(): Promise<SessionRefresh> {
    return this.request<SessionRefresh>("/api/v1/auth/refresh", {
      method: "POST",
    });
  }

  async signOut(): Promise<void> {
    await this.request<void>("/api/v1/auth/signout", {
      method: "POST",
      auth: false,
      keepalive: true,
    });
  }

  async providers(): Promise<Provider[]> {
    const response = await this.request<{ data: Provider[] }>("/api/v1/providers");
    return response.data;
  }

  async addProvider(input: ProviderInput): Promise<Provider> {
    const response = await this.request<{ data: Provider }>("/api/v1/providers", {
      method: "POST",
      body: input,
    });
    return response.data;
  }

  async updateProvider(
    id: string,
    input: ProviderUpdateInput,
  ): Promise<Provider> {
    const response = await this.request<{ data: Provider }>(
      `/api/v1/providers/${encodeURIComponent(id)}`,
      { method: "PUT", body: input },
    );
    return response.data;
  }

  async diagnostics(): Promise<Diagnostics> {
    return this.request<Diagnostics>("/api/v1/diagnostics");
  }

  async checkProvider(id: string): Promise<ProviderHealth> {
    return this.request<ProviderHealth>(
      `/api/v1/providers/${encodeURIComponent(id)}/check`,
      { method: "POST" },
    );
  }

  async shells(query: ShellListQuery = {}): Promise<ShellPage> {
    const params = new URLSearchParams();
    if (query.provider) params.set("provider", query.provider);
    if (query.sessionRef) params.set("sessionRef", query.sessionRef);
    if (query.status) params.set("status", query.status);
    const suffix = params.size > 0 ? `?${params.toString()}` : "";
    return this.request<ShellPage>(`/api/v1/shells${suffix}`);
  }

  async stopShell(
    ref: string,
    query: ShellStopQuery = {},
  ): Promise<void> {
    const params = new URLSearchParams();
    if (query.sessionRef) params.set("sessionRef", query.sessionRef);
    const suffix = params.size > 0 ? `?${params.toString()}` : "";
    await this.request<void>(
      `/api/v1/shells/${encodeURIComponent(ref)}${suffix}`,
      { method: "DELETE" },
    );
  }

  async shellOutput(
    ref: string,
    query: ShellOutputQuery = {},
  ): Promise<ShellOutput> {
    const params = new URLSearchParams();
    if (query.cursor !== undefined) params.set("cursor", String(query.cursor));
    if (query.limit !== undefined) params.set("limit", String(query.limit));
    if (query.sessionRef) params.set("sessionRef", query.sessionRef);
    const suffix = params.size > 0 ? `?${params.toString()}` : "";
    return this.request<ShellOutput>(
      `/api/v1/shells/${encodeURIComponent(ref)}/output${suffix}`,
    );
  }

  async sessions(query: SessionListQuery = {}): Promise<SessionPage> {
    const params = new URLSearchParams();
    if (query.provider) params.set("provider", query.provider);
    if (query.scope) params.set("scope", query.scope);
    if (query.status) params.set("status", query.status);
    if (query.q) params.set("q", query.q);
    if (query.includeArchived) params.set("includeArchived", "true");
    if (query.cursor) params.set("cursor", query.cursor);
    if (query.limit) params.set("limit", String(query.limit));
    const suffix = params.size > 0 ? `?${params.toString()}` : "";
    return this.request<SessionPage>(`/api/v1/sessions${suffix}`);
  }

  async session(ref: string): Promise<Session> {
    return this.request<Session>(`/api/v1/sessions/${encodeURIComponent(ref)}`);
  }

  async renameSession(ref: string, title: string): Promise<Session> {
    return this.request<Session>(
      `/api/v1/sessions/${encodeURIComponent(ref)}`,
      { method: "PATCH", body: { title } },
    );
  }

  /** Delete a session and its child sessions at the provider. */
  async deleteSession(ref: string): Promise<void> {
    return this.request<void>(
      `/api/v1/sessions/${encodeURIComponent(ref)}`,
      { method: "DELETE" },
    );
  }

  /** Hide from session lists (hub-owned) or restore. The provider is untouched. */
  async setSessionArchived(ref: string, archived: boolean): Promise<Session> {
    return this.request<Session>(
      `/api/v1/sessions/${encodeURIComponent(ref)}`,
      { method: "PATCH", body: { archived } },
    );
  }

  /**
   * Move a session to another provider project directory.
   *
   * The transcript stays; the provider uses the new directory for future turns
   * and file previews.
   */
  async moveSession(ref: string, directory: string): Promise<Session> {
    return this.request<Session>(
      `/api/v1/sessions/${encodeURIComponent(ref)}/move`,
      { method: "POST", body: { directory } },
    );
  }

  /** Archive a session whose checkout is already missing. */
  async archiveSession(ref: string): Promise<Session> {
    return this.request<Session>(
      `/api/v1/sessions/${encodeURIComponent(ref)}/archive`,
      { method: "POST" },
    );
  }

  /** Remove the hub-owned archive record and return to the missing state. */
  async unarchiveSession(ref: string): Promise<Session> {
    return this.request<Session>(
      `/api/v1/sessions/${encodeURIComponent(ref)}/archive`,
      { method: "DELETE" },
    );
  }

  async attachment(providerID: string, url: string): Promise<Blob> {
    const params = new URLSearchParams({ provider: providerID, url });
    return this.blob(`/api/v1/attachments?${params.toString()}`);
  }

  /** Fetch a content-addressed transcript image from the hub's media store. */
  async media(url: string): Promise<Blob> {
    const path = url.startsWith("/api/v1/media/")
      ? url
      : `/api/v1/media/${encodeURIComponent(url)}`;
    return this.blob(path);
  }

  /**
   * Read a file from a session's working directory.
   *
   * The hub jails the path and asks the provider, so the browser never needs
   * the provider address or credentials.
   */
  async sessionFile(ref: string, path: string): Promise<Blob> {
    const params = new URLSearchParams({ path });
    return this.blob(
      `/api/v1/sessions/${encodeURIComponent(ref)}/files?${params.toString()}`,
    );
  }

  /** Provider roots the session may preview: project/worktrees plus config. */
  async fileRoots(ref: string): Promise<string[]> {
    const response = await this.request<{ data: string[] }>(
      `/api/v1/sessions/${encodeURIComponent(ref)}/files/roots`,
    );
    return response.data;
  }

  /**
   * Resolve a short file mention to a previewable path.
   *
   * The hub checks recorded artifacts and the provider's file search before
   * asking the browser to guess a nested path.
   */
  async resolveSessionFile(
    ref: string,
    path: string,
    options: { limit?: number; filter?: string } = {},
  ): Promise<FileResolution> {
    const params = new URLSearchParams({ path });
    if (options.limit !== undefined) params.set("limit", String(options.limit));
    if (options.filter) params.set("filter", options.filter);
    const response = await this.request<{ data: FileResolution }>(
      `/api/v1/sessions/${encodeURIComponent(ref)}/files/resolve?${params.toString()}`,
    );
    return response.data;
  }

  /**
   * Short-lived URL for an HTML preview frame.
   *
   * The frame loads its own relative assets, so it needs a URL rooted in the
   * session directory. A ticket scopes that capability to one directory for
   * ten minutes without putting the hub token in the URL.
   */
  async previewTicket(
    ref: string,
    path: string,
  ): Promise<{ url: string; expiresAt: number }> {
    const params = new URLSearchParams({ path });
    return this.request<{ url: string; expiresAt: number }>(
      `/api/v1/sessions/${encodeURIComponent(ref)}/preview?${params.toString()}`,
    );
  }

  private async blob(suffix: string): Promise<Blob> {
    const headers: Record<string, string> = { Accept: "*/*" };
    if (this.token) headers.Authorization = `Bearer ${this.token}`;

    let response: Response;
    try {
      response = await this.fetchImpl(`${this.baseUrl}${suffix}`, {
        headers,
        credentials: this.credentials,
      });
    } catch (error) {
      throw new HubError("network_error", "Unable to reach the hub", {
        retryable: true,
        cause: error,
      });
    }

    if (!response.ok) {
      let payload: ErrorResponse | undefined;
      try {
        payload = (await response.json()) as ErrorResponse;
      } catch {
        payload = undefined;
      }
      throw new HubError(
        payload?.error.code ?? "http_error",
        payload?.error.message ?? `Hub returned HTTP ${response.status}`,
        {
          status: response.status,
          retryable: payload?.error.retryable ?? response.status >= 500,
          requestId: payload?.error.requestId,
          details: payload?.error.details,
        },
      );
    }

    return response.blob();
  }

  async messages(ref: string, query: MessagesQuery = {}): Promise<MessagePage> {
    const params = new URLSearchParams();
    if (query.cursor) params.set("cursor", query.cursor);
    if (query.after) params.set("after", query.after);
    if (query.includeLast) params.set("includeLast", "true");
    if (query.limit) params.set("limit", String(query.limit));
    if (query.order) params.set("order", query.order);
    const suffix = params.size > 0 ? `?${params.toString()}` : "";
    return this.request<MessagePage>(
      `/api/v1/sessions/${encodeURIComponent(ref)}/messages${suffix}`,
      { timeoutMs: 90_000 },
    );
  }

  /** Compact Even G2 transcript projection, paged over raw provider history. */
  async glassTranscript(
    ref: string,
    query: GlassTranscriptQuery = {},
  ): Promise<GlassTranscriptPage> {
    const params = new URLSearchParams();
    if (query.cursor) params.set("cursor", query.cursor);
    const suffix = params.size > 0 ? `?${params.toString()}` : "";
    return this.request<GlassTranscriptPage>(
      `/api/v1/sessions/${encodeURIComponent(ref)}/glass-transcript${suffix}`,
      { timeoutMs: 90_000 },
    );
  }

  /** Session header and one message page in a single round trip. */
  async thread(
    ref: string,
    query: MessagesQuery = {},
  ): Promise<SessionThread> {
    const params = new URLSearchParams();
    if (query.cursor) params.set("cursor", query.cursor);
    if (query.after) params.set("after", query.after);
    if (query.includeLast) params.set("includeLast", "true");
    if (query.limit) params.set("limit", String(query.limit));
    if (query.order) params.set("order", query.order);
    const suffix = params.size > 0 ? `?${params.toString()}` : "";
    return this.request<SessionThread>(
      `/api/v1/sessions/${encodeURIComponent(ref)}/thread${suffix}`,
      { timeoutMs: 90_000 },
    );
  }

  async question(ref: string): Promise<QuestionPrompt | null> {
    const response = await this.request<{ data: QuestionPrompt | null }>(
      `/api/v1/sessions/${encodeURIComponent(ref)}/question`,
    );
    return response.data;
  }

  async questionSummaries(refs: string[]): Promise<QuestionSummaryPage> {
    const params = new URLSearchParams();
    for (const ref of refs) params.append("ref", ref);
    return this.request<QuestionSummaryPage>(
      `/api/v1/questions?${params.toString()}`,
    );
  }

  async markRead(ref: string): Promise<void> {
    await this.request<void>(`/api/v1/sessions/${encodeURIComponent(ref)}/read`, {
      method: "POST",
    });
  }

  async draft(ref: string): Promise<Draft | null> {
    const response = await this.request<{ data: Draft | null }>(
      `/api/v1/sessions/${encodeURIComponent(ref)}/draft`,
    );
    return response.data;
  }

  async saveDraft(ref: string, text: string): Promise<Draft> {
    const response = await this.request<{ data: Draft }>(
      `/api/v1/sessions/${encodeURIComponent(ref)}/draft`,
      { method: "PUT", body: { text } },
    );
    return response.data;
  }

  async deleteDraft(ref: string): Promise<void> {
    await this.request<void>(
      `/api/v1/sessions/${encodeURIComponent(ref)}/draft`,
      { method: "DELETE" },
    );
  }

  async sendMessage(
    ref: string,
    input: SendInput,
    options: { idempotencyKey?: string; signal?: AbortSignal } = {},
  ): Promise<SendResult> {
    return this.request<SendResult>(
      `/api/v1/sessions/${encodeURIComponent(ref)}/messages`,
      {
        method: "POST",
        body: input,
        signal: options.signal,
        ...(options.idempotencyKey
          ? { headers: { "Idempotency-Key": options.idempotencyKey } }
          : {}),
      },
    );
  }

  async setSessionSelection(
    ref: string,
    input: SessionSelectionInput,
  ): Promise<Session> {
    return this.request<Session>(
      `/api/v1/sessions/${encodeURIComponent(ref)}/selection`,
      { method: "POST", body: input },
    );
  }

  async createSession(input: CreateSessionInput): Promise<Session> {
    return this.request<Session>("/api/v1/sessions", {
      method: "POST",
      body: input,
    });
  }

  async compactSession(ref: string): Promise<void> {
    await this.request<void>(
      `/api/v1/sessions/${encodeURIComponent(ref)}/compact`,
      { method: "POST" },
    );
  }

  async interrupt(ref: string): Promise<void> {
    await this.request<void>(
      `/api/v1/sessions/${encodeURIComponent(ref)}/interrupt`,
      { method: "POST" },
    );
  }

  async options(providerID: string): Promise<ProviderOptions> {
    return this.request<ProviderOptions>(
      `/api/v1/providers/${encodeURIComponent(providerID)}/options`,
    );
  }

  async notificationSettings(): Promise<NotificationSettings> {
    const response = await this.request<{ data: NotificationSettings }>(
      "/api/v1/notifications",
    );
    return response.data;
  }

  async saveNotificationSettings(
    input: NotificationSettingsInput,
  ): Promise<NotificationSettings> {
    const response = await this.request<{ data: NotificationSettings }>(
      "/api/v1/notifications",
      { method: "PUT", body: input },
    );
    return response.data;
  }

  async notificationSubscriptions(): Promise<PushSubscription[]> {
    const response = await this.request<{ data: PushSubscription[] }>(
      "/api/v1/notifications/subscriptions",
    );
    return response.data;
  }

  async addPushSubscription(
    input: PushSubscriptionInput,
  ): Promise<PushSubscription> {
    const response = await this.request<{ data: PushSubscription }>(
      "/api/v1/notifications/subscriptions",
      { method: "POST", body: input },
    );
    return response.data;
  }

  async removePushSubscription(id: string): Promise<void> {
    await this.request<void>(
      `/api/v1/notifications/subscriptions/${encodeURIComponent(id)}`,
      { method: "DELETE" },
    );
  }

  async testNotification(): Promise<NotificationTestResult> {
    const response = await this.request<{ data: NotificationTestResult }>(
      "/api/v1/notifications/test",
      { method: "POST" },
    );
    return response.data;
  }

  async notificationDeliveries(limit = 50): Promise<NotificationDelivery[]> {
    const response = await this.request<{ data: NotificationDelivery[] }>(
      `/api/v1/notifications/deliveries?limit=${limit}`,
    );
    return response.data;
  }

  async automation(): Promise<AutomationView> {
    const response = await this.request<{ data: AutomationView }>(
      "/api/v1/automation",
    );
    return response.data;
  }

  async saveAutomation(input: AutomationSettingsInput): Promise<AutomationView> {
    const response = await this.request<{ data: AutomationView }>(
      "/api/v1/automation",
      { method: "PUT", body: input },
    );
    return response.data;
  }

  async automationRuns(limit = 50): Promise<AutomationRun[]> {
    const response = await this.request<{ data: AutomationRun[] }>(
      `/api/v1/automation/runs?limit=${limit}`,
    );
    return response.data;
  }

  async automationApprovals(): Promise<AutomationApproval[]> {
    const response = await this.request<{ data: AutomationApproval[] }>(
      "/api/v1/automation/approvals",
    );
    return response.data;
  }

  async actOnApproval(
    id: string,
    action: AutomationApprovalAction,
  ): Promise<void> {
    await this.request<void>(
      `/api/v1/automation/approvals/${encodeURIComponent(id)}/${action}`,
      { method: "POST" },
    );
  }

  async revokeAutomationShape(id: string): Promise<void> {
    await this.request<void>(
      `/api/v1/automation/shapes/${encodeURIComponent(id)}`,
      { method: "DELETE" },
    );
  }

  async pauseWatcher(id: string, paused: boolean): Promise<AutomationView> {
    const response = await this.request<{ data: AutomationView }>(
      `/api/v1/automation/watchers/${encodeURIComponent(id)}/pause`,
      { method: "POST", body: { paused } },
    );
    return response.data;
  }

  async assistantSettings(): Promise<AssistantView> {    const response = await this.request<{ data: AssistantView }>(
      "/api/v1/settings/assistant",
    );
    return response.data;
  }

  async saveAssistantSettings(input: AssistantInput): Promise<AssistantView> {
    const response = await this.request<{ data: AssistantView }>(
      "/api/v1/settings/assistant",
      { method: "PUT", body: input },
    );
    return response.data;
  }

  /** Even G2 webview only: update or clear its own reply-suggestion config. */
  async saveG2ReplySettings(
    input: AssistantReplyInput | null,
  ): Promise<AssistantView> {
    const response = await this.request<{ data: AssistantView }>(
      "/api/v1/settings/assistant/reply-g2",
      { method: "PUT", body: { g2Reply: input } },
    );
    return response.data;
  }

  /** Downloads a transcript export; the hub names the file. */
  async exportSession(
    ref: string,
    format: "md" | "json",
  ): Promise<{ text: string; filename: string }> {
    const headers: Record<string, string> = { Accept: "*/*" };
    if (this.token) headers.Authorization = `Bearer ${this.token}`;
    const response = await this.fetchImpl(
      `${this.baseUrl}/api/v1/sessions/${encodeURIComponent(ref)}/export?format=${format}`,
      { headers, credentials: this.credentials },
    );
    if (!response.ok) {
      throw new HubError(
        "http_error",
        `Hub returned HTTP ${response.status}`,
        { status: response.status },
      );
    }
    const disposition = response.headers.get("Content-Disposition") ?? "";
    const match = disposition.match(/filename="([^"]+)"/);
    return {
      text: await response.text(),
      filename: match?.[1] ?? `session.${format}`,
    };
  }

  async localData(): Promise<LocalDataView> {
    const response = await this.request<{ data: LocalDataView }>(
      "/api/v1/settings/local-data",
    );
    return response.data;
  }

  async saveLocalRetention(input: LocalRetentionInput): Promise<LocalDataView> {
    const response = await this.request<{ data: LocalDataView }>(
      "/api/v1/settings/local-data",
      { method: "PUT", body: input },
    );
    return response.data;
  }

  async clearLocalStore(store: LocalDataStore): Promise<LocalDataView> {
    const response = await this.request<{ data: LocalDataView }>(
      `/api/v1/settings/local-data/${store}`,
      { method: "DELETE" },
    );
    return response.data;
  }

  async clearAllLocalData(): Promise<LocalDataView> {
    const response = await this.request<{ data: LocalDataView }>(
      "/api/v1/settings/local-data",
      { method: "DELETE" },
    );
    return response.data;
  }

  async lineage(ref: string): Promise<SessionLineage> {
    const response = await this.request<{ data: SessionLineage }>(
      `/api/v1/sessions/${encodeURIComponent(ref)}/lineage`,
    );
    return response.data;
  }

  async search(query: SearchQuery): Promise<SearchPage> {
    const params = new URLSearchParams({ q: query.q });
    if (query.scope) params.set("scope", query.scope);
    if (query.provider) params.set("provider", query.provider);
    if (query.status) params.set("status", query.status);
    if (query.cursor) params.set("cursor", query.cursor);
    if (query.limit !== undefined) params.set("limit", String(query.limit));
    if (query.deep) params.set("deep", "true");
    return this.request<SearchPage>(`/api/v1/search?${params.toString()}`);
  }

  /** Starts a configured template as a human action, not through the supervisor. */
  async startTemplate(id: string): Promise<Session> {
    return this.request<Session>(
      `/api/v1/automation/templates/${encodeURIComponent(id)}/start`,
      { method: "POST" },
    );
  }

  async transcriptCache(): Promise<TranscriptCacheView> {
    const response = await this.request<{ data: TranscriptCacheView }>(
      "/api/v1/settings/transcripts",
    );
    return response.data;
  }

  async saveTranscriptCache(
    input: TranscriptCacheInput,
  ): Promise<TranscriptCacheView> {
    const response = await this.request<{ data: TranscriptCacheView }>(
      "/api/v1/settings/transcripts",
      { method: "PUT", body: input },
    );
    return response.data;
  }

  async clearTranscriptCache(): Promise<TranscriptCacheView> {
    const response = await this.request<{ data: TranscriptCacheView }>(
      "/api/v1/settings/transcripts",
      { method: "DELETE" },
    );
    return response.data;
  }

  async assistantModels(
    target:
      | "agent"
      | "reply"
      | "reply-g2"
      | "transcription"
      | "speech-formatter"
      | "speech",
  ): Promise<{ data: string[]; baseUrl: string }> {
    const response = await this.request<{
      data: { data: string[]; baseUrl: string };
    }>(`/api/v1/settings/assistant/${target}/models`);
    return response.data;
  }

  async assistantStatus(): Promise<AssistantStatus> {
    const response = await this.request<{ data: AssistantStatus }>(
      "/api/v1/assistant/status",
    );
    return response.data;
  }

  async assistantThreads(sessionRef?: string): Promise<AssistantThreadPage> {
    const query = sessionRef
      ? `?sessionRef=${encodeURIComponent(sessionRef)}`
      : "";
    return this.request<AssistantThreadPage>(
      `/api/v1/assistant/threads${query}`,
    );
  }

  async assistantThread(id: string): Promise<AssistantThreadDetail> {
    const response = await this.request<{ data: AssistantThreadDetail }>(
      `/api/v1/assistant/threads/${encodeURIComponent(id)}`,
    );
    return response.data;
  }

  async createAssistantThread(
    input: AssistantThreadInput,
  ): Promise<AssistantThread> {
    const response = await this.request<{ data: AssistantThread }>(
      "/api/v1/assistant/threads",
      { method: "POST", body: input },
    );
    return response.data;
  }

  async deleteAssistantThread(id: string): Promise<void> {
    await this.request<void>(
      `/api/v1/assistant/threads/${encodeURIComponent(id)}`,
      { method: "DELETE" },
    );
  }

  async sendAssistantMessage(
    threadId: string,
    input: AssistantMessageInput,
  ): Promise<AssistantRunAccepted> {
    const response = await this.request<{ data: AssistantRunAccepted }>(
      `/api/v1/assistant/threads/${encodeURIComponent(threadId)}/messages`,
      { method: "POST", body: input },
    );
    return response.data;
  }

  async decideAssistantAction(
    threadId: string,
    turnId: string,
    input: AssistantActionDecision,
  ): Promise<AssistantTurn> {
    const response = await this.request<{ data: AssistantTurn }>(
      `/api/v1/assistant/threads/${encodeURIComponent(threadId)}/turns/${encodeURIComponent(turnId)}/action`,
      { method: "POST", body: input },
    );
    return response.data;
  }

  async assistantAgentModels(): Promise<AssistantModels> {
    const response = await this.request<{ data: AssistantModels }>(
      "/api/v1/assistant/models",
    );
    return response.data;
  }

  async setAssistantThreadModel(
    threadId: string,
    model: string | null,
  ): Promise<AssistantThread> {
    const response = await this.request<{ data: AssistantThread }>(
      `/api/v1/assistant/threads/${encodeURIComponent(threadId)}`,
      { method: "PATCH", body: { model } },
    );
    return response.data;
  }

  async stopAssistantRun(runId: string): Promise<AssistantRun> {
    const response = await this.request<{ data: AssistantRun }>(
      `/api/v1/assistant/runs/${encodeURIComponent(runId)}/stop`,
      { method: "POST" },
    );
    return response.data;
  }

  /**
   * Follow one answer. The stream always terminates: the hub sends exactly one
   * `done` or `error` event, and a dropped connection is the caller's problem
   * (reconnect with `since` to replay).
   */
  async streamAssistantRun(
    runId: string,
    options: {
      signal: AbortSignal;
      since?: number;
      onEvent: (event: AssistantEvent) => void;
    },
  ): Promise<void> {
    const query = options.since ? `?since=${options.since}` : "";
    const headers: Record<string, string> = { Accept: "text/event-stream" };
    if (this.token) headers.Authorization = `Bearer ${this.token}`;

    const response = await this.fetchImpl(
      `${this.baseUrl}/api/v1/assistant/runs/${encodeURIComponent(runId)}/events${query}`,
      { headers, credentials: this.credentials, signal: options.signal },
    );
    if (!response.ok || !response.body) {
      throw new HubError(
        "stream_failed",
        `Hub returned HTTP ${response.status}`,
        { status: response.status, retryable: response.status >= 500 },
      );
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    const parser = new SseParser();
    let terminal = false;
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      const chunk = decoder.decode(value, { stream: true });
      for (const event of parser.push(chunk)) {
        if (!event.data) continue;
        try {
          const parsed = JSON.parse(event.data) as AssistantEvent;
          if (
            parsed.type === "done" ||
            parsed.type === "error" ||
            parsed.type === "action"
          ) {
            terminal = true;
          }
          options.onEvent(parsed);
        } catch {
          // Ignore a malformed frame; the next one still applies.
        }
      }
    }
    for (const event of parser.end()) {
      if (!event.data) continue;
      try {
        const parsed = JSON.parse(event.data) as AssistantEvent;
        if (
          parsed.type === "done" ||
          parsed.type === "error" ||
          parsed.type === "action"
        ) {
          terminal = true;
        }
        options.onEvent(parsed);
      } catch {
        // Ignore.
      }
    }
    if (!terminal) {
      throw new HubError(
        "stream_ended",
        "The answer stream ended before the result",
        { retryable: true },
      );
    }
  }

  async testAssistantAgent(
    input: AssistantAgentTestInput,
  ): Promise<AssistantAgentTest> {
    const response = await this.request<{ data: AssistantAgentTest }>(
      "/api/v1/settings/assistant/agent/test",
      { method: "POST", body: input },
    );
    return response.data;
  }

  async transcribe(
    audio: Blob,
    options: {
      filename?: string;
      language?: string;
      prompt?: string;
      signal?: AbortSignal;
    } = {},
  ): Promise<TranscriptionResult> {    const form = new FormData();
    form.set(
      "audio",
      audio,
      options.filename ?? `audio.${audioExtension(audio.type)}`,
    );
    if (options.language) form.set("language", options.language);
    if (options.prompt) form.set("prompt", options.prompt);
    const payload = await this.requestForm<{ data: TranscriptionResult }>(
      "/api/v1/transcribe",
      form,
      options.signal,
    );
    return payload.data;
  }

  /**
   * Fetch synthesized audio as a blob. Using an authenticated fetch instead
   * of an `<audio src>` keeps the hub token out of URLs and media elements.
   */
  async speak(
    input: SpeechAudioInput,
    options: { signal?: AbortSignal } = {},
  ): Promise<SpeechAudio> {
    const headers: Record<string, string> = {
      Accept: "audio/*",
      "Content-Type": "application/json",
    };
    if (this.token) headers.Authorization = `Bearer ${this.token}`;

    let response: Response;
    try {
      response = await this.fetchImpl(`${this.baseUrl}/api/v1/speech`, {
        method: "POST",
        headers,
        credentials: this.credentials,
        body: JSON.stringify(input),
        signal: options.signal,
      });
    } catch (error) {
      if (options.signal?.aborted) throw error;
      throw new HubError("network_error", "Unable to reach the hub", {
        retryable: true,
        cause: error,
      });
    }

    if (!response.ok) {
      let payload: ErrorResponse | undefined;
      try {
        payload = (await response.json()) as ErrorResponse;
      } catch {
        payload = undefined;
      }
      throw new HubError(
        payload?.error.code ?? "http_error",
        payload?.error.message ?? `Hub returned HTTP ${response.status}`,
        {
          status: response.status,
          retryable: payload?.error.retryable ?? response.status >= 500,
          requestId: payload?.error.requestId,
          details: payload?.error.details,
        },
      );
    }

    let blob: Blob;
    try {
      blob = await response.blob();
    } catch (error) {
      throw new HubError("network_error", "The audio download failed", {
        retryable: true,
        cause: error,
      });
    }
    return {
      blob,
      mimeType:
        response.headers.get("content-type") ??
        (blob.type || "audio/mpeg"),
      summaryUsed:
        response.headers.get("x-oktoso-speech-summary") === "used",
      summaryFailed:
        response.headers.get("x-oktoso-speech-summary") === "failed",
      codeSkipped:
        response.headers.get("x-oktoso-speech-code-skipped") === "true",
      truncated:
        response.headers.get("x-oktoso-speech-truncated") === "true",
      characters: Number(
        response.headers.get("x-oktoso-speech-characters") ?? 0,
      ),
    };
  }

  /**
   * Open a progressive audio stream. Same error contract as `speak`; the
   * caller reads `stream` incrementally as the speech engine emits audio.
   */
  async speakStream(
    input: SpeechAudioInput,
    options: { signal?: AbortSignal } = {},
  ): Promise<SpeechStreamAudio> {
    const headers: Record<string, string> = {
      Accept: "audio/*",
      "Content-Type": "application/json",
      "X-Oktoso-Speech-Voice-Tags": "split",
    };
    if (this.token) headers.Authorization = `Bearer ${this.token}`;

    let response: Response;
    try {
      response = await this.fetchImpl(`${this.baseUrl}/api/v1/speech/stream`, {
        method: "POST",
        headers,
        credentials: this.credentials,
        body: JSON.stringify(input),
        signal: options.signal,
      });
    } catch (error) {
      if (options.signal?.aborted) throw error;
      throw new HubError("network_error", "Unable to reach the hub", {
        retryable: true,
        cause: error,
      });
    }

    if (!response.ok) {
      let payload: ErrorResponse | undefined;
      try {
        payload = (await response.json()) as ErrorResponse;
      } catch {
        payload = undefined;
      }
      throw new HubError(
        payload?.error.code ?? "http_error",
        payload?.error.message ?? `Hub returned HTTP ${response.status}`,
        {
          status: response.status,
          retryable: payload?.error.retryable ?? response.status >= 500,
          requestId: payload?.error.requestId,
          details: payload?.error.details,
        },
      );
    }
    if (!response.body) {
      throw new HubError("network_error", "The audio stream was empty", {
        retryable: true,
      });
    }
    return {
      stream: response.body,
      mimeType: response.headers.get("content-type") ?? "audio/mpeg",
      summaryUsed:
        response.headers.get("x-oktoso-speech-summary") === "used",
      summaryFailed:
        response.headers.get("x-oktoso-speech-summary") === "failed",
      codeSkipped:
        response.headers.get("x-oktoso-speech-code-skipped") === "true",
      truncated:
        response.headers.get("x-oktoso-speech-truncated") === "true",
      characters: Number(
        response.headers.get("x-oktoso-speech-characters") ?? 0,
      ),
    };
  }

  /** Voices exposed by the configured speech endpoint. */
  async speechVoices(options: { signal?: AbortSignal } = {}): Promise<SpeechVoice[]> {
    const response = await this.request<{ data: SpeechVoice[] }>(
      "/api/v1/speech/voices",
      { signal: options.signal },
    );
    return response.data;
  }

  /**
   * Prepare the exact text read-aloud will speak. The returned id lets the
   * audio request skip a second summary call.
   */
  async speechPrepare(
    input: SpeechInput,
    options: { signal?: AbortSignal } = {},
  ): Promise<SpeechPreview> {
    const response = await this.request<{ data: SpeechPreview }>(
      "/api/v1/speech/prepare",
      { method: "POST", body: input, signal: options.signal },
    );
    return response.data;
  }

  /**
   * Stream the spoken rewrite while the formatter writes it. The first
   * segment is yielded as soon as it is ready; the stream ends with one done
   * or error event.
   */
  async *speechPrepareStream(
    input: SpeechInput,
    options: { signal?: AbortSignal } = {},
  ): AsyncGenerator<SpeechStreamEvent> {
    const headers: Record<string, string> = {
      Accept: "text/event-stream",
      "Content-Type": "application/json",
    };
    if (this.token) headers.Authorization = `Bearer ${this.token}`;

    let response: Response;
    try {
      response = await this.fetchImpl(
        `${this.baseUrl}/api/v1/speech/prepare/stream`,
        {
          method: "POST",
          headers,
          credentials: this.credentials,
          body: JSON.stringify(input),
          signal: options.signal,
        },
      );
    } catch (error) {
      if (options.signal?.aborted) throw error;
      throw new HubError("network_error", "Unable to reach the hub", {
        retryable: true,
        cause: error,
      });
    }

    if (!response.ok) {
      let payload: ErrorResponse | undefined;
      try {
        payload = (await response.json()) as ErrorResponse;
      } catch {
        payload = undefined;
      }
      throw new HubError(
        payload?.error.code ?? "http_error",
        payload?.error.message ?? `Hub returned HTTP ${response.status}`,
        {
          status: response.status,
          retryable: payload?.error.retryable ?? response.status >= 500,
          requestId: payload?.error.requestId,
          details: payload?.error.details,
        },
      );
    }
    if (!response.body) {
      throw new HubError("stream_failed", "The hub returned no stream", {
        retryable: true,
      });
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    const parser = new SseParser();
    try {
      for (;;) {
        const { value, done } = await reader.read();
        if (done) break;
        for (const event of parser.push(decoder.decode(value, { stream: true }))) {
          const parsed = parseSpeechStreamEvent(event.data);
          if (!parsed) continue;
          yield parsed;
          if (parsed.type === "done" || parsed.type === "error") return;
        }
      }
      for (const event of parser.end()) {
        const parsed = parseSpeechStreamEvent(event.data);
        if (!parsed) continue;
        yield parsed;
        if (parsed.type === "done" || parsed.type === "error") return;
      }
    } finally {
      reader.releaseLock();
    }
  }

  async uploadAttachment(
    file: File,
    options: UploadAttachmentOptions = {},
  ): Promise<Attachment> {
    // XHR is the only browser API that reports upload progress and supports
    // aborting a slow multipart send; injected fetch implementations and Node
    // keep the plain fetch path.
    if (this.usesDefaultFetch && typeof XMLHttpRequest !== "undefined") {
      return this.uploadAttachmentWithXhr(file, options);
    }
    const form = new FormData();
    form.set("file", file, file.name);
    const payload = await this.requestForm<{ data: Attachment }>(
      "/api/v1/attachments",
      form,
      options.signal,
    );
    return payload.data;
  }

  private uploadAttachmentWithXhr(
    file: File,
    options: UploadAttachmentOptions,
  ): Promise<Attachment> {
    return new Promise((resolve, reject) => {
      if (options.signal?.aborted) {
        reject(
          new HubError("network_error", "Upload cancelled", {
            retryable: false,
            cause: options.signal.reason,
          }),
        );
        return;
      }
      const xhr = new XMLHttpRequest();
      xhr.open("POST", `${this.baseUrl}/api/v1/attachments`);
      xhr.timeout = 120_000;
      if (this.credentials === "include") xhr.withCredentials = true;
      xhr.setRequestHeader("Accept", "application/json");
      if (this.token) {
        xhr.setRequestHeader("Authorization", `Bearer ${this.token}`);
      }

      let settled = false;
      const finish = (callback: () => void): void => {
        if (settled) return;
        settled = true;
        options.signal?.removeEventListener("abort", onAbort);
        callback();
      };
      const onAbort = (): void => {
        xhr.abort();
        finish(() =>
          reject(
            new HubError("network_error", "Upload cancelled", {
              retryable: false,
              cause: options.signal?.reason,
            }),
          ),
        );
      };
      options.signal?.addEventListener("abort", onAbort, { once: true });

      xhr.upload.onprogress = (event) => {
        if (!event.lengthComputable || event.total <= 0) return;
        options.onProgress?.(event.loaded, event.total);
      };
      xhr.upload.onload = () => options.onProgress?.(file.size, file.size);
      xhr.onload = () => {
        finish(() => {
          let body: unknown;
          try {
            body = JSON.parse(xhr.responseText);
          } catch {
            body = undefined;
          }
          if (xhr.status >= 200 && xhr.status < 300) {
            const payload = body as { data?: Attachment } | undefined;
            if (!payload || typeof payload.data !== "object" || !payload.data) {
              reject(
                new HubError("http_error", "Hub returned an invalid attachment", {
                  status: xhr.status,
                }),
              );
              return;
            }
            resolve(payload.data);
            return;
          }
          const payload = body as ErrorResponse | undefined;
          reject(
            new HubError(
              payload?.error.code ?? "http_error",
              payload?.error.message ?? `Hub returned HTTP ${xhr.status}`,
              {
                status: xhr.status,
                retryable: payload?.error.retryable ?? xhr.status >= 500,
                requestId: payload?.error.requestId,
                details: payload?.error.details,
              },
            ),
          );
        });
      };
      xhr.onerror = () => {
        finish(() =>
          reject(
            new HubError("network_error", "Unable to reach the hub", {
              retryable: true,
            }),
          ),
        );
      };
      xhr.ontimeout = () => {
        finish(() =>
          reject(
            new HubError("timeout", "The request timed out", {
              retryable: true,
            }),
          ),
        );
      };
      xhr.onabort = () => {
        finish(() =>
          reject(
            new HubError("network_error", "Upload cancelled", {
              retryable: false,
            }),
          ),
        );
      };

      const form = new FormData();
      form.set("file", file, file.name);
      xhr.send(form);
    });
  }

  async deleteAttachment(id: string): Promise<void> {
    await this.request<void>(
      `/api/v1/attachments/${encodeURIComponent(id)}`,
      { method: "DELETE" },
    );
  }

  async branches(ref: string): Promise<BranchPoint[]> {
    const response = await this.request<{ data: BranchPoint[] }>(
      `/api/v1/sessions/${encodeURIComponent(ref)}/branches`,
    );
    return response.data;
  }

  async switchBranch(ref: string, siblingId: string): Promise<void> {
    await this.request<void>(
      `/api/v1/sessions/${encodeURIComponent(ref)}/branches`,
      { method: "POST", body: { siblingId } },
    );
  }

  async retryMessage(ref: string, messageId: string): Promise<SendResult> {
    return this.request<SendResult>(
      `/api/v1/sessions/${encodeURIComponent(ref)}/retry`,
      { method: "POST", body: { messageId } },
    );
  }

  async retryPreview(ref: string, messageId: string): Promise<RetryPreview> {
    return this.request<RetryPreview>(
      `/api/v1/sessions/${encodeURIComponent(ref)}/retry/preview?messageId=${encodeURIComponent(messageId)}`,
    );
  }

  /** Edit a user message as an in-chat sibling and regenerate the answer. */
  async editMessage(
    ref: string,
    messageId: string,
    text: string,
  ): Promise<SendResult> {
    return this.request<SendResult>(
      `/api/v1/sessions/${encodeURIComponent(ref)}/edit`,
      { method: "POST", body: { messageId, text } },
    );
  }

  async history(ref: string): Promise<SessionHistory> {
    return this.request<SessionHistory>(
      `/api/v1/sessions/${encodeURIComponent(ref)}/history`,
    );
  }

  async undoLastTurn(ref: string): Promise<SessionHistory> {
    return this.request<SessionHistory>(
      `/api/v1/sessions/${encodeURIComponent(ref)}/history/undo`,
      { method: "POST" },
    );
  }

  async redoLastTurn(ref: string): Promise<SessionHistory> {
    return this.request<SessionHistory>(
      `/api/v1/sessions/${encodeURIComponent(ref)}/history/redo`,
      { method: "POST" },
    );
  }

  async restoreHistoryFiles(ref: string): Promise<SessionHistory> {
    return this.request<SessionHistory>(
      `/api/v1/sessions/${encodeURIComponent(ref)}/history/restore-files`,
      { method: "POST" },
    );
  }

  async inbox(ref: string): Promise<InboxPage> {
    return this.request<InboxPage>(
      `/api/v1/sessions/${encodeURIComponent(ref)}/inbox`,
    );
  }

  async updateInboxDelivery(
    ref: string,
    itemId: string,
    delivery: SendDelivery,
  ): Promise<void> {
    await this.request<void>(
      `/api/v1/sessions/${encodeURIComponent(ref)}/inbox/${encodeURIComponent(itemId)}`,
      { method: "PATCH", body: { delivery } },
    );
  }

  async deleteInbox(ref: string, itemId: string): Promise<void> {
    await this.request<void>(
      `/api/v1/sessions/${encodeURIComponent(ref)}/inbox/${encodeURIComponent(itemId)}`,
      { method: "DELETE" },
    );
  }

  async forkSession(
    ref: string,
    input: ForkInput = {},
  ): Promise<Session> {
    const response = await this.request<{ data: Session }>(
      `/api/v1/sessions/${encodeURIComponent(ref)}/fork`,
      { method: "POST", body: input },
    );
    return response.data;
  }

  async replyOptions(
    ref: string,
    mode: ReplyMode = "reply",
    surface?: "g2",
    questionId?: string,
  ): Promise<ReplyOptions> {
    const query = `?mode=${mode}${surface ? `&surface=${surface}` : ""}${
      questionId ? `&questionId=${encodeURIComponent(questionId)}` : ""
    }`;
    return this.request<ReplyOptions>(
      `/api/v1/sessions/${encodeURIComponent(ref)}/reply-options${query}`,
    );
  }

  async replyAudit(
    ref: string,
    mode: ReplyMode = "reply",
    surface?: "g2",
  ): Promise<ReplyAudit> {
    const query = `?mode=${mode}${surface ? `&surface=${surface}` : ""}`;
    return this.request<ReplyAudit>(
      `/api/v1/sessions/${encodeURIComponent(ref)}/reply-audit${query}`,
    );
  }

  async replyFeedback(limit = 100): Promise<ReplyFeedbackPage> {
    return this.request<ReplyFeedbackPage>(
      `/api/v1/reply-feedback?limit=${limit}`,
    );
  }

  async saveReplyFeedback(
    input: ReplyFeedbackInput,
  ): Promise<ReplyFeedbackEntry> {
    return this.request<ReplyFeedbackEntry>("/api/v1/reply-feedback", {
      method: "POST",
      body: input,
    });
  }

  async handoffs(query: {
    sourceRef?: string;
    targetRef?: string;
    status?: HandoffStatus;
    threadId?: string;
  } = {}): Promise<Handoff[]> {
    const params = new URLSearchParams();
    if (query.sourceRef) params.set("sourceRef", query.sourceRef);
    if (query.targetRef) params.set("targetRef", query.targetRef);
    if (query.status) params.set("status", query.status);
    if (query.threadId) params.set("threadId", query.threadId);
    const suffix = params.toString() ? `?${params.toString()}` : "";
    const response = await this.request<{ data: Handoff[] }>(
      `/api/v1/handoffs${suffix}`,
    );
    return response.data;
  }

  async handoffPolicy(): Promise<HandoffPolicyView> {
    const response = await this.request<{ data: HandoffPolicyView }>(
      "/api/v1/settings/handoffs",
    );
    return response.data;
  }

  async saveHandoffPolicy(input: HandoffPolicy): Promise<HandoffPolicy> {
    const response = await this.request<{ data: HandoffPolicy }>(
      "/api/v1/settings/handoffs",
      { method: "PUT", body: input },
    );
    return response.data;
  }

  async setHandoffAuto(id: string, value: boolean): Promise<Handoff> {
    const response = await this.request<{ data: Handoff }>(
      `/api/v1/handoffs/${encodeURIComponent(id)}`,
      { method: "PATCH", body: { autoApproveReplies: value } },
    );
    return response.data;
  }

  async createHandoff(input: HandoffCreate): Promise<Handoff> {
    const response = await this.request<{ data: Handoff }>(
      "/api/v1/handoffs",
      { method: "POST", body: input },
    );
    return response.data;
  }

  async scanHandoffs(sourceRef?: string): Promise<Handoff[]> {
    const response = await this.request<{ data: Handoff[] }>(
      "/api/v1/handoffs/scan",
      {
        method: "POST",
        body: sourceRef ? { sourceRef } : {},
      },
    );
    return response.data;
  }

  async replyHandoff(id: string, input: HandoffReply): Promise<Handoff> {
    const response = await this.request<{ data: Handoff }>(
      `/api/v1/handoffs/${encodeURIComponent(id)}/reply`,
      { method: "POST", body: input },
    );
    return response.data;
  }

  async updateHandoff(id: string, message: string): Promise<Handoff> {
    const response = await this.request<{ data: Handoff }>(
      `/api/v1/handoffs/${encodeURIComponent(id)}`,
      { method: "PATCH", body: { message } },
    );
    return response.data;
  }

  async approveHandoff(id: string, message?: string): Promise<Handoff> {
    const response = await this.request<{ data: Handoff }>(
      `/api/v1/handoffs/${encodeURIComponent(id)}/approve`,
      { method: "POST", body: message ? { message } : {} },
    );
    return response.data;
  }

  async cancelHandoff(id: string): Promise<Handoff> {
    const response = await this.request<{ data: Handoff }>(
      `/api/v1/handoffs/${encodeURIComponent(id)}/cancel`,
      { method: "POST" },
    );
    return response.data;
  }

  async attention(query: { type?: AttentionType; sessionRef?: string } = {}): Promise<AttentionPage> {
    const params = new URLSearchParams();
    if (query.type) params.set("type", query.type);
    if (query.sessionRef) params.set("sessionRef", query.sessionRef);
    const suffix = params.size > 0 ? `?${params.toString()}` : "";
    return this.request<AttentionPage>(`/api/v1/attention${suffix}`);
  }

  async actOnAttention(
    id: string,
    action: string,
    input: AttentionActionInput = {},
  ): Promise<void> {
    await this.request<void>(
      `/api/v1/attention/${encodeURIComponent(id)}/actions/${encodeURIComponent(action)}`,
      { method: "POST", body: input },
    );
  }

  startEvents(options: {
    after?: number;
    signal: AbortSignal;
    /** A wearable can ask for a quieter keepalive (5–120 s). */
    heartbeatMs?: number;
    onEvent: Parameters<typeof runEventStream>[0]["onEvent"];
    onStatus?: (status: ConnectionStatus) => void;
  }): Promise<void> {
    return runEventStream({
      baseUrl: this.baseUrl,
      token: this.token,
      credentials: this.credentials,
      after: options.after,
      heartbeatMs: options.heartbeatMs,
      signal: options.signal,
      onEvent: options.onEvent,
      onStatus: options.onStatus,
      fetchImpl: this.fetchImpl,
    });
  }

  private async requestForm<T>(
    path: string,
    form: FormData,
    signal?: AbortSignal,
  ): Promise<T> {
    const headers: Record<string, string> = { Accept: "application/json" };
    if (this.token) headers.Authorization = `Bearer ${this.token}`;

    const requestSignal = signal ?? AbortSignal.timeout(120_000);
    let response: Response;
    try {
      response = await this.fetchImpl(`${this.baseUrl}${path}`, {
        method: "POST",
        headers,
        credentials: this.credentials,
        body: form,
        signal: requestSignal,
      });
    } catch (error) {
      throw new HubError("network_error", "Unable to reach the hub", {
        retryable: true,
        cause: error,
      });
    }

    if (!response.ok) {
      let payload: ErrorResponse | undefined;
      try {
        payload = (await response.json()) as ErrorResponse;
      } catch {
        payload = undefined;
      }
      throw new HubError(
        payload?.error.code ?? "http_error",
        payload?.error.message ?? `Hub returned HTTP ${response.status}`,
        {
          status: response.status,
          retryable: payload?.error.retryable ?? response.status >= 500,
          requestId: payload?.error.requestId,
          details: payload?.error.details,
        },
      );
    }

    if (response.status === 204) return undefined as T;
    return (await response.json()) as T;
  }

  private async request<T>(
    path: string,
    options: {
      auth?: boolean;
      method?: string;
      body?: unknown;
      keepalive?: boolean;
      headers?: Record<string, string>;
      signal?: AbortSignal;
      timeoutMs?: number;
      retries?: number;
    } = {},
  ): Promise<T> {
    const method = options.method ?? "GET";
    const idempotent = method === "GET" || method === "HEAD";
    const retries = idempotent
      ? Math.max(0, options.retries ?? this.retries)
      : 0;
    for (let attempt = 0; ; attempt += 1) {
      try {
        return await this.requestOnce<T>(path, method, options);
      } catch (error) {
        if (
          attempt >= retries ||
          options.signal?.aborted ||
          !isRetryableRequest(error)
        ) {
          throw error;
        }
        const delay = Math.min(2_000, 400 * 2 ** attempt) + Math.floor(Math.random() * 200);
        await new Promise((resolve) => setTimeout(resolve, delay));
      }
    }
  }

  private async requestOnce<T>(
    path: string,
    method: string,
    options: {
      auth?: boolean;
      body?: unknown;
      keepalive?: boolean;
      headers?: Record<string, string>;
      signal?: AbortSignal;
      timeoutMs?: number;
    },
  ): Promise<T> {
    const headers: Record<string, string> = {
      Accept: "application/json",
      ...(options.headers ?? {}),
    };
    if (options.auth !== false && this.token) {
      headers.Authorization = `Bearer ${this.token}`;
    }
    if (options.body !== undefined) headers["Content-Type"] = "application/json";
    // A caller-supplied signal owns cancellation; otherwise bound the request
    // so a half-open connection cannot hang a screen forever.
    const signal = options.signal ?? AbortSignal.timeout(options.timeoutMs ?? 30_000);

    let response: Response;
    try {
      response = await this.fetchImpl(`${this.baseUrl}${path}`, {
        headers,
        credentials: this.credentials,
        keepalive: options.keepalive,
        method,
        signal,
        ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
      });
    } catch (error) {
      throw transportError(error, signal);
    }

    if (!response.ok) {
      let payload: ErrorResponse | undefined;
      try {
        payload = (await response.json()) as ErrorResponse;
      } catch {
        payload = undefined;
      }
      throw new HubError(
        payload?.error.code ?? "http_error",
        payload?.error.message ?? `Hub returned HTTP ${response.status}`,
        {
          status: response.status,
          retryable: payload?.error.retryable ?? response.status >= 500,
          requestId: payload?.error.requestId,
          details: payload?.error.details,
        },
      );
    }

    if (response.status === 204) return undefined as T;
    try {
      return (await response.json()) as T;
    } catch (error) {
      throw transportError(error, signal);
    }
  }
}

function transportError(error: unknown, signal: AbortSignal): HubError {
  const reason = signal.reason as { name?: string } | undefined;
  if (
    (error as { name?: string } | undefined)?.name === "TimeoutError" ||
    (error as { name?: string } | undefined)?.name === "AbortError" && reason?.name === "TimeoutError" ||
    reason?.name === "TimeoutError"
  ) {
    return new HubError("timeout", "The request timed out", {
      retryable: true,
      cause: error,
    });
  }
  return new HubError("network_error", "Unable to reach the hub", {
    retryable: true,
    cause: error,
  });
}

function isRetryableRequest(error: unknown): boolean {
  if (!(error instanceof HubError)) return false;
  // Retry quick transport/gateway failures. A timeout already cost the full
  // read window and retrying it would keep a slow-link screen stuck.
  if (error.code === "network_error") return true;
  return (
    error.status === 429 ||
    error.status === 502 ||
    error.status === 503 ||
    error.status === 504
  );
}

function audioExtension(type: string): string {
  const normalized = type.toLowerCase();
  if (normalized.includes("ogg")) return "ogg";
  if (normalized.includes("wav")) return "wav";
  if (normalized.includes("m4a") || normalized.includes("mp4")) return "m4a";
  if (normalized.includes("mpeg") || normalized.includes("mp3")) return "mp3";
  if (normalized.includes("flac")) return "flac";
  return "webm";
}

