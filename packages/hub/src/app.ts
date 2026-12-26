import { existsSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { join, resolve } from "node:path";
import { Hono } from "hono";
import { cors } from "hono/cors";
import { serveStatic } from "@hono/node-server/serve-static";
import type { ContentfulStatusCode } from "hono/utils/http-status";
import type { HubConfig } from "./config/schema";
import type { EventBus } from "./services/event-bus";
import type { ProviderRegistry } from "./services/provider-registry";
import type { ProviderAdminService } from "./services/provider-admin";
import type { SessionService } from "./services/session-service";
import type { AttentionService } from "./services/attention-service";
import type { DraftService } from "./services/draft-service";
import type { AssistantSettingsService } from "./services/assistant-settings";
import type { AttachmentStore } from "./services/attachment-store";
import type { ReplyService } from "./services/reply-service";
import type { ReplyFeedbackStore } from "./services/reply-feedback-store";
import type { TranscriptionService } from "./services/transcription-service";
import type { SpeechService } from "./services/speech-service";
import type { QuestionService } from "./services/question-service";
import type { NotificationService } from "./services/notification-service";
import type { LocalDataService } from "./services/local-data";
import type { SearchService } from "./services/search-service";
import type { TranscriptCacheService } from "./services/transcript-cache";
import type { AutomationService } from "./services/automation-service";
import type { AssistantService } from "./services/assistant-service";
import type { HandoffService } from "./services/handoff-service";
import { IdempotencyService } from "./services/idempotency";
import type { StateStore } from "@amoshydra/oktoso-storage";
import { ProviderError } from "@amoshydra/oktoso-providers";
import type { Logger } from "./lib/logger";
import { VERSION } from "./version";
import type { AppEnv } from "./http/types";
import { AppError } from "./domain/errors";
import { AuthService } from "./auth/service";
import { bearerAuth } from "./http/middleware/auth";
import { apiScopeGuard } from "./http/middleware/scopes";
import { requestContext } from "./http/middleware/request";
import { requestLimits, securityHeaders } from "./http/middleware/security";
import { responseCompression } from "./http/middleware/compression";
import { registerHealthRoutes } from "./http/routes/health";
import { registerAuthRoutes } from "./http/routes/auth";
import { registerPairRoutes } from "./http/routes/pair";
import { registerProviderRoutes } from "./http/routes/providers";
import { registerAttachmentRoutes } from "./http/routes/attachments";
import { registerFileRoutes } from "./http/routes/files";
import { registerSessionRoutes } from "./http/routes/sessions";
import { registerReplyAuditRoutes } from "./http/routes/reply-audit";
import { registerQuestionRoutes } from "./http/routes/questions";
import { registerDraftRoutes } from "./http/routes/drafts";
import { registerSettingsRoutes } from "./http/routes/settings";
import { registerTranscriptCacheRoutes } from "./http/routes/transcript-cache";
import { registerSearchRoutes } from "./http/routes/search";
import { registerLocalDataRoutes } from "./http/routes/local-data";
import { registerMetricsRoutes } from "./http/routes/metrics";
import { registerTranscriptionRoutes } from "./http/routes/transcribe";
import { registerSpeechRoutes } from "./http/routes/speech";
import { registerAttentionRoutes } from "./http/routes/attention";
import { registerShellRoutes } from "./http/routes/shells";
import { registerEventRoutes } from "./http/routes/events";
import { registerDiagnosticsRoute } from "./http/routes/diagnostics";
import { registerNotificationRoutes } from "./http/routes/notifications";
import { registerAutomationRoutes } from "./http/routes/automation";
import { registerAssistantRoutes } from "./http/routes/assistant";
import { registerHandoffRoutes } from "./http/routes/handoffs";
import { registerSnapshotRoute } from "./http/routes/snapshot";
import { registerLlmsRoutes } from "./http/routes/llms";
import { registerMcpTokenRoutes } from "./http/routes/mcp-tokens";
import { registerMcpRoutes } from "./mcp/http";
import { createServiceMcpApi } from "./mcp/api";
import type { McpTokenService } from "./mcp/tokens";
import { SessionActions } from "./services/session-actions";
import { ShellService } from "./services/shell-service";

export interface AppDependencies {
  config: HubConfig;
  store: StateStore;
  eventBus: EventBus;
  registry: ProviderRegistry;
  providerAdmin?: ProviderAdminService;
  sessions: SessionService;
  attention: AttentionService;
  shells?: ShellService;
  drafts: DraftService;
  attachments: AttachmentStore;
  settings: AssistantSettingsService;
  /** Opt-in local transcript cache; absent in tests that do not need it. */
  transcripts?: TranscriptCacheService;
  /** Cross-session search over the transcript cache. */
  search?: SearchService;
  /** Drafts, read markers, feedback, and cache retention. */
  localData?: LocalDataService;
  replies: ReplyService;
  replyFeedback: ReplyFeedbackStore;
  transcription: TranscriptionService;
  speech: SpeechService;
  questions: QuestionService;
  notifications?: NotificationService;
  actions?: SessionActions;
  automation?: AutomationService;
  assistant?: AssistantService;
  /** Cross-session handoff proposals and approvals. */
  handoffs?: HandoffService;
  /** Short-lived MCP credentials; absent when MCP is disabled. */
  mcpTokens?: McpTokenService;
  logger: Logger;
  startedAt?: number;
  webRoot?: string;
  appsRoot?: string;
  auth?: AuthService;
}

export function createApp(deps: AppDependencies): Hono<AppEnv> {
  const startedAt = deps.startedAt ?? Date.now();
  const auth = deps.auth ?? new AuthService(deps.config.token);
  const app = new Hono<AppEnv>();

  app.use("*", requestContext(deps.logger));
  app.use("*", securityHeaders());
  app.use("*", responseCompression());
  app.use("/api/v1/*", requestLimits());

  if (deps.config.cors.length > 0) {
    const wildcard = deps.config.cors.includes("*");
    if (wildcard) {
      deps.logger.warn("CORS allows every origin; use this only for local testing");
    }
    app.use(
      "*",
      cors({
        origin: wildcard ? "*" : deps.config.cors,
        credentials: !wildcard,
        allowMethods: ["GET", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"],
        allowHeaders: [
          "Authorization",
          "Content-Type",
          "X-Oktoso-Speech-Voice-Tags",
          "Idempotency-Key",
          "Mcp-Session-Id",
          "Mcp-Protocol-Version",
        ],
        exposeHeaders: [
          "X-Request-Id",
          "Mcp-Session-Id",
          "X-Oktoso-Speech-Model",
          "X-Oktoso-Speech-Voice",
          "X-Oktoso-Speech-Characters",
          "X-Oktoso-Speech-Chunks",
          "X-Oktoso-Speech-Chunk",
          "X-Oktoso-Speech-Summary",
          "X-Oktoso-Speech-Code-Skipped",
          "X-Oktoso-Speech-Truncated",
        ],
        maxAge: 600,
      }),
    );
  }

  app.use("/api/v1/*", bearerAuth(auth));
  app.use("/api/v1/*", apiScopeGuard());
  // Metrics name providers and counts, so they need the owner credential too.
  app.use("/metrics", bearerAuth(auth));

  registerMetricsRoutes(app, {
    version: VERSION,
    startedAt,
    registry: deps.registry,
    sessions: deps.sessions,
    eventBus: deps.eventBus,
    store: deps.store,
  });
  registerHealthRoutes(app, {
    startedAt,
    eventSeq: () => deps.eventBus.lastSeq,
  });
  registerLlmsRoutes(app);
  registerAuthRoutes(app, { auth, version: VERSION });
  registerPairRoutes(app, { auth });
  registerSnapshotRoute(app, {
    startedAt,
    eventBus: deps.eventBus,
    registry: deps.registry,
    store: deps.store,
    attention: deps.attention,
    settings: deps.settings,
    ...(deps.automation ? { automation: deps.automation } : {}),
    ...(deps.assistant ? { assistant: deps.assistant } : {}),
    ...(deps.handoffs ? { handoffs: deps.handoffs } : {}),
  });
  registerProviderRoutes(app, deps.registry, deps.providerAdmin);
  registerAttachmentRoutes(app, deps.registry, deps.attachments);
  registerFileRoutes(app, deps.sessions);
  const idempotency = new IdempotencyService(deps.store);
  const actions =
    deps.actions ??
    new SessionActions(
      deps.sessions,
      deps.questions,
      idempotency,
      deps.attention,
    );
  registerSessionRoutes(
    app,
    deps.sessions,
    deps.replies,
    actions,
    deps.questions,
    deps.attention,
  );
  registerReplyAuditRoutes(app, deps.replies, deps.replyFeedback);
  registerQuestionRoutes(app, deps.questions, deps.attention);
  registerDraftRoutes(app, deps.drafts);
  registerSettingsRoutes(app, deps.settings);
  if (deps.transcripts) {
    registerTranscriptCacheRoutes(app, deps.transcripts);
  }
  if (deps.search) {
    registerSearchRoutes(app, deps.search);
  }
  if (deps.localData) {
    registerLocalDataRoutes(app, deps.localData);
  }
  registerTranscriptionRoutes(app, deps.transcription);
  registerSpeechRoutes(app, deps.speech);
  registerAttentionRoutes(app, deps.attention);
  const shells =
    deps.shells ?? new ShellService(deps.registry, deps.sessions, deps.logger);
  registerShellRoutes(app, shells);
  if (deps.notifications) {
    registerNotificationRoutes(app, deps.notifications);
  }
  if (deps.automation) {
    registerAutomationRoutes(app, deps.automation);
  }
  if (deps.assistant) {
    registerAssistantRoutes(app, deps.assistant);
  }
  if (deps.handoffs) {
    registerHandoffRoutes(app, deps.handoffs);
  }
  if (deps.mcpTokens) {
    registerMcpTokenRoutes(app, deps.mcpTokens);
  }
  registerEventRoutes(app, deps.eventBus);
  registerMcpRoutes(app, {
    config: deps.config,
    api: createServiceMcpApi({
      registry: deps.registry,
      sessions: deps.sessions,
      questions: deps.questions,
      attention: deps.attention,
      actions,
      automation: deps.automation,
      handoffs: deps.handoffs,
    }),
    ...(deps.mcpTokens ? { tokens: deps.mcpTokens } : {}),
    logger: deps.logger,
    version: VERSION,
    events: deps.eventBus,
  });
  registerDiagnosticsRoute(app, {
    startedAt,
    eventBus: deps.eventBus,
    registry: deps.registry,
    store: deps.store,
  });

  if (deps.appsRoot) {
    const appsRoot = resolve(deps.appsRoot);
    app.get("/apps/:app", (c) =>
      c.redirect(`/apps/${encodeURIComponent(c.req.param("app"))}/`, 308),
    );
    app.use(
      "/apps/*",
      serveStatic({
        root: appsRoot,
        rewriteRequestPath: (path) => path.replace(/^\/apps/, ""),
      }),
    );
    app.get("/apps/:app/*", async (c, next) => {
      const appID = c.req.param("app");
      if (!/^[a-z0-9][a-z0-9-]*$/.test(appID)) return next();
      const leaf = c.req.path.slice(c.req.path.lastIndexOf("/") + 1);
      if (leaf.includes(".")) return next();
      const indexPath = join(appsRoot, appID, "index.html");
      if (!existsSync(indexPath)) return next();
      return c.html(await readFile(indexPath, "utf8"));
    });
    app.all("/apps/*", (c) => c.notFound());
  }

  if (deps.webRoot) {
    const root = resolve(deps.webRoot);
    const indexPath = join(root, "index.html");
    if (existsSync(indexPath)) {
      app.use("*", serveStatic({ root }));
      app.get("*", async (c, next) => {
        if (
          c.req.path.startsWith("/api/") ||
          c.req.path.startsWith("/apps/")
        ) {
          return next();
        }
        const html = await readFile(indexPath, "utf8");
        return c.html(html);
      });
    }
  }

  app.notFound((c) => {
    const requestId = c.get("requestId");
    return c.json(
      {
        error: {
          code: "not_found",
          message: "Not found",
          retryable: false,
          ...(requestId ? { requestId } : {}),
        },
      },
      404,
    );
  });

  app.onError((error, c) => {
    const requestId = c.get("requestId");
    const logger = c.get("logger") ?? deps.logger;
    const appError = appErrorFor(error);

    logger.error("request failed", {
      code: appError.code,
      status: appError.status,
      error: error.message,
    });
    if (requestId) c.header("X-Request-Id", requestId);

    return c.json(
      {
        error: {
          code: appError.code,
          message: appError.message,
          retryable: appError.retryable,
          ...(requestId ? { requestId } : {}),
          ...(appError.details ? { details: appError.details } : {}),
        },
      },
      appError.status as ContentfulStatusCode,
    );
  });

  return app;
}

function isTimeoutError(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.name === "TimeoutError" || error.name === "AbortError")
  );
}

export function appErrorFor(error: unknown): AppError {
  if (error instanceof AppError) return error;
  if (error instanceof ProviderError) return providerAppError(error);
  if (isTimeoutError(error)) {
    return new AppError("timeout", "The hub request timed out", 504, {
      retryable: true,
    });
  }
  return new AppError("internal", "Internal server error", 500);
}

function providerAppError(error: ProviderError): AppError {
  const status =
    error.code === "not_found"
      ? 404
      : error.code === "conflict"
        ? 409
        : error.code === "rate_limited"
          ? 429
          : error.code === "invalid_request"
            ? 400
            : error.code === "unsupported"
              ? 501
              : 502;
  return new AppError(error.code, error.message, status, {
    retryable: error.retryable,
    details: error.details,
  });
}
