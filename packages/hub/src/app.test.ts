import { afterEach, describe, expect, it } from "vitest";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { appErrorFor, createApp } from "./app";
import { AuthService } from "./auth/service";
import { SESSION_TTL_SECONDS } from "./auth/session";
import { loadConfig } from "./config/load";
import { createLogger } from "./lib/logger";
import { EventBus } from "./services/event-bus";
import { ProviderRegistry } from "./services/provider-registry";
import { ProviderAdminService } from "./services/provider-admin";
import { SessionService } from "./services/session-service";
import { AttentionService } from "./services/attention-service";
import { DraftService } from "./services/draft-service";
import { AttachmentStore } from "./services/attachment-store";
import { AssistantSettingsService } from "./services/assistant-settings";
import { createSecretBox } from "./lib/secret-box";
import { ReplyService } from "./services/reply-service";
import { ReplyFeedbackStore } from "./services/reply-feedback-store";
import { TranscriptionService } from "./services/transcription-service";
import { SpeechService } from "./services/speech-service";
import { QuestionService } from "./services/question-service";
import { AutomationService } from "./services/automation-service";
import { HandoffService } from "./services/handoff-service";
import { IdempotencyService } from "./services/idempotency";
import { SessionActions } from "./services/session-actions";
import { NotificationService } from "./services/notification-service";
import { TranscriptCacheService } from "./services/transcript-cache";
import { SearchIndexService } from "./services/search-index";
import { SearchService } from "./services/search-service";
import { LocalDataService } from "./services/local-data";
import { VERSION } from "./version";
import {
  JsonStateStore,
  MemoryStateStore,
  type StateStore,
} from "@amoshydra/oktoso-storage";
import {
  createFakeProviderServer,
  resetFakeProviderState,
  type FakeProviderServer,
} from "@amoshydra/oktoso-testing";
import type { AutomationTemplate } from "@amoshydra/oktoso-contracts";

const token = "test-token-long-enough";
const logger = createLogger({ level: "silent" });
const servers: FakeProviderServer[] = [];
const roots: string[] = [];

async function tempRoot(): Promise<string> {
  const root = await mkdtemp(join(tmpdir(), "oktoso-app-"));
  roots.push(root);
  return root;
}

function formAudio(bytes: Uint8Array, type: string): FormData {
  const form = new FormData();
  form.set("audio", new File([new Uint8Array(bytes)], "clip", { type }));
  return form;
}

function formFile(name: string, body: string, type: string): FormData {
  const form = new FormData();
  form.set("file", new File([body], name, { type }));
  return form;
}

async function createTestApp(options: {
  store?: StateStore;
  cors?: string[];
  appsRoot?: string;
  auth?: AuthService;
  providerConfigPath?: string;
  transcriptionFetch?: typeof fetch;
  speechFetch?: typeof fetch;
  openwebui?: boolean;
  templates?: AutomationTemplate[];
  handoffs?: boolean;
} = {}) {
  const fake = await createFakeProviderServer({ kind: "opencode", port: 0 });
  servers.push(fake);
  const openwebui = options.openwebui
    ? await createFakeProviderServer({ kind: "openwebui", port: 0 })
    : undefined;
  if (openwebui) servers.push(openwebui);
  // The loader refuses a config that other accounts can read, and git cannot
  // store 0600, so copy the tracked fixture into an owner-only temp file.
  const configPath = join(await tempRoot(), "hub.config.json");
  await writeFile(
    configPath,
    await readFile(new URL("../test/fixtures/hub.config.json", import.meta.url), "utf8"),
    { mode: 0o600 },
  );
  const config = await loadConfig(configPath, {
    HUB_TOKEN: token,
    OPENCODE_PASSWORD: "secret",
  });
  config.providers[0]!.baseUrl = fake.url;
  if (openwebui) {
    config.providers.push({
      id: "fake-openwebui",
      type: "openwebui",
      name: "fake-openwebui",
      baseUrl: openwebui.url,
      auth: { kind: "bearer", token: "fake-token" },
      enabled: true,
      timeoutMs: 20_000,
    });
  }
  if (options.cors) config.cors = options.cors;
  const store = options.store ?? new MemoryStateStore();
  const eventBus = new EventBus(store, logger, { heartbeatMs: 10 });
  await eventBus.init();
  const registry = new ProviderRegistry(config.providers, logger);
  const attachments = new AttachmentStore({
    root: join(await tempRoot(), "attachments"),
  });
  await attachments.init();
  const transcripts = new TranscriptCacheService({
    root: join(await tempRoot(), "transcripts"),
    store,
    logger,
  });
  await transcripts.init();
  const sessions = new SessionService(registry, logger, {
    store,
    attachments,
    transcripts,
  });
  const searchIndex = new SearchIndexService({
    root: join(await tempRoot(), "search"),
    logger,
  });
  await searchIndex.init([]);
  const search = new SearchService({ index: searchIndex, sessions });
  const attention = new AttentionService(registry, sessions, store, eventBus, logger);
  const drafts = new DraftService(store);
  const settings = new AssistantSettingsService(store, createSecretBox("test-token"));
  const questions = new QuestionService(sessions, { attention });
  const replies = new ReplyService(settings, sessions, logger, {}, questions);
  const replyFeedback = new ReplyFeedbackStore({
    filePath: join(await tempRoot(), "reply-feedback.jsonl"),
  });
  await replyFeedback.init();
  const localData = new LocalDataService({
    store,
    feedback: replyFeedback,
    transcripts,
  });
  const transcription = new TranscriptionService(
    settings,
    logger,
    options.transcriptionFetch,
  );
  const speech = new SpeechService(settings, logger, options.speechFetch);
  const idempotency = new IdempotencyService(store);
  const actions = new SessionActions(sessions, questions, idempotency, attention);
  const handoffs = options.handoffs
    ? new HandoffService({ store, sessions, actions, events: eventBus })
    : undefined;
  const automation = new AutomationService({
    config: {
      enabled: true,
      dryRun: false,
      watchers: [
        {
          id: "w1",
          enabled: true,
          trigger: { kind: "attention", types: ["question"] },
          action: { kind: "escalate" },
          dryRun: false,
          limits: { maxActionsPerHour: 6, maxActionsPerDay: 24 },
        },
      ],
      templates: options.templates ?? [],
      quietHours: {
        enabled: false,
        start: "22:00",
        end: "07:00",
        timezone: "UTC",
      },
      pollIntervalMs: 30_000,
      maxActionsPerHour: 6,
      maxActionsPerDay: 24,
      approvalTtlMs: 24 * 60 * 60 * 1_000,
      audit: { maxRuns: 100 },
    },
    store,
    eventBus,
    logger,
    questions,
    actions,
    sessions,
    attention,
  });
  automation.start();
  const notifications = new NotificationService({
    config: config.notifications,
    store,
    eventBus,
    logger,
    transport: {
      supports: (channel) => channel === "webpush",
      async send() {},
    },
    applicationServerKey: "test-application-server-key",
  });
  const providerAdmin = options.providerConfigPath
    ? new ProviderAdminService(
        registry,
        sessions,
        attention,
        undefined,
        logger,
        options.providerConfigPath,
      )
    : undefined;
  const app = createApp({
    config,
    store,
    eventBus,
    registry,
    ...(providerAdmin ? { providerAdmin } : {}),
    sessions,
    attention,
    drafts,
    attachments,
    settings,
    transcripts,
    search,
    localData,
    replies,
    replyFeedback,
    transcription,
    speech,
    questions,
    notifications,
    actions,
    automation,
    ...(handoffs ? { handoffs } : {}),
    logger,
    startedAt: Date.now(),
    appsRoot: options.appsRoot,
    auth: options.auth,
  });
  return {
    app,
    eventBus,
    store,
    registry,
    sessions,
    attention,
    drafts,
    attachments,
    settings,
    replies,
    replyFeedback,
    transcription,
    speech,
    questions,
    notifications,
    automation,
    handoffs,
    searchIndex,
    localData,
    fake,
    openwebui,
  };
}

afterEach(async () => {
  resetFakeProviderState();
  await Promise.all(servers.splice(0).map((server) => server.close()));
  await Promise.all(
    roots.splice(0).map((root) => rm(root, { recursive: true, force: true })),
  );
});

describe("hub error mapping", () => {
  it("maps operation timeouts to a retryable 504", () => {
    expect(appErrorFor(new DOMException("timed out", "TimeoutError"))).toMatchObject({
      code: "timeout",
      status: 504,
      retryable: true,
    });
  });
});

describe("hub app", () => {
  it("supports wildcard CORS for local hardware clients", async () => {
    const { app } = await createTestApp({ cors: ["*"] });
    const response = await app.request("/api/v1/auth/check", {
      method: "OPTIONS",
      headers: {
        Origin: "http://localhost",
        "Access-Control-Request-Method": "GET",
        "Access-Control-Request-Headers": "authorization",
      },
    });
    expect(response.status).toBe(204);
    expect(response.headers.get("access-control-allow-origin")).toBe("*");
    const patch = await app.request("/api/v1/handoffs/h1", {
      method: "OPTIONS",
      headers: {
        Origin: "http://localhost",
        "Access-Control-Request-Method": "PATCH",
        "Access-Control-Request-Headers": "authorization,content-type",
      },
    });
    expect(patch.status).toBe(204);
    expect(patch.headers.get("access-control-allow-methods")).toContain("PATCH");
  });

  it("returns boot snapshot and session thread in one request each", async () => {
    const { app } = await createTestApp();
    const headers = { Authorization: `Bearer ${token}` };

    const snapshot = await app.request("/api/v1/snapshot", { headers });
    expect(snapshot.status).toBe(200);
    expect(await snapshot.json()).toMatchObject({
      auth: { kind: "owner", profile: "owner" },
      health: { ok: true, version: VERSION },
      diagnostics: { storage: { kind: "memory" } },
      assistantSettings: { reply: { baseUrl: expect.any(String) } },
    });

    const thread = await app.request(
      "/api/v1/sessions/desktop-opencode%3Ases_auth/thread?order=asc",
      { headers },
    );
    expect(thread.status).toBe(200);
    const body = (await thread.json()) as {
      session: { ref: string };
      messages: { data: Array<{ role: string }> };
    };
    expect(body.session.ref).toBe("desktop-opencode:ses_auth");
    expect(body.messages.data).toHaveLength(3);
    expect(body.messages.data[0]?.role).toBe("user");
  });

  it("serves device apps under /apps/<id>/ with per-app fallback", async () => {
    const root = await tempRoot();
    const appsRoot = join(root, "apps");
    await mkdir(join(appsRoot, "even-g2", "assets"), { recursive: true });
    await writeFile(
      join(appsRoot, "even-g2", "index.html"),
      "<!doctype html><title>G2 test app</title>",
    );
    await writeFile(
      join(appsRoot, "even-g2", "assets", "app.js"),
      "console.log('g2')",
    );
    const { app } = await createTestApp({ appsRoot });

    const index = await app.request("/apps/even-g2/");
    expect(index.status).toBe(200);
    expect(await index.text()).toContain("G2 test app");
    expect(index.headers.get("x-frame-options")).toBeNull();

    const redirect = await app.request("/apps/even-g2");
    expect(redirect.status).toBe(308);

    const asset = await app.request("/apps/even-g2/assets/app.js");
    expect(asset.status).toBe(200);
    expect(await asset.text()).toContain("console.log");

    const fallback = await app.request("/apps/even-g2/deep/route");
    expect(fallback.status).toBe(200);
    expect(await fallback.text()).toContain("G2 test app");

    expect((await app.request("/apps/missing/")).status).toBe(404);
    expect(
      (await app.request("/apps/even-g2/assets/missing.js")).status,
    ).toBe(404);
  });

  it("serves public health", async () => {
    const { app } = await createTestApp();
    const response = await app.request("/api/v1/health");
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ ok: true, version: VERSION });
  });

  it("serves the public relay protocol", async () => {
    const { app } = await createTestApp();
    for (const path of ["/llms.txt", "/llm.txt"]) {
      const response = await app.request(path);
      expect(response.status).toBe(200);
      const text = await response.text();
      expect(text).toContain("Oktoso peer relay protocol");
      expect(text).toContain("<oktoso-relay");
      expect(text).toContain("<oktoso-relay-reply");
      expect(text).toContain("No tool call is required");
      expect(text).not.toContain("http");
    }
  });

  it("requires a hub credential for API routes", async () => {
    const { app } = await createTestApp();
    expect((await app.request("/api/v1/auth/check")).status).toBe(401);
    const response = await app.request("/api/v1/auth/check", {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      ok: true,
      auth: { kind: "owner" },
    });
  });

  it("proxies provider attachments with safe headers", async () => {
    const { app, fake } = await createTestApp();
    const image = encodeURIComponent(`${fake.url}/api/files/shot.png`);
    const response = await app.request(
      `/api/v1/attachments?provider=desktop-opencode&url=${image}`,
      { headers: { Authorization: `Bearer ${token}` } },
    );
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/png");
    expect(response.headers.get("content-disposition")).toContain("inline");
    expect(response.headers.get("x-content-type-options")).toBe("nosniff");
    expect((await response.arrayBuffer()).byteLength).toBeGreaterThan(0);

    const text = encodeURIComponent(`${fake.url}/api/files/note.txt`);
    const download = await app.request(
      `/api/v1/attachments?provider=desktop-opencode&url=${text}`,
      { headers: { Authorization: `Bearer ${token}` } },
    );
    expect(download.status).toBe(200);
    expect(download.headers.get("content-type")).toBe("text/plain");
    expect(download.headers.get("content-disposition")).toContain("attachment");
  });

  it("rejects attachment URLs outside the provider origin", async () => {
    const { app } = await createTestApp();
    const url = encodeURIComponent("https://example.com/shot.png");
    const response = await app.request(
      `/api/v1/attachments?provider=desktop-opencode&url=${url}`,
      { headers: { Authorization: `Bearer ${token}` } },
    );
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      error: { code: "invalid_request" },
    });
  });

  it("requires hub auth for attachments", async () => {
    const { app, fake } = await createTestApp();
    const url = encodeURIComponent(`${fake.url}/api/files/shot.png`);
    const response = await app.request(
      `/api/v1/attachments?provider=desktop-opencode&url=${url}`,
    );
    expect(response.status).toBe(401);
  });

  it("reads a session file through the provider", async () => {
    const { app } = await createTestApp();
    const ref = encodeURIComponent("desktop-opencode:ses_auth");
    const response = await app.request(
      `/api/v1/sessions/${ref}/files?path=${encodeURIComponent("notes/plan.md")}`,
      { headers: { Authorization: `Bearer ${token}` } },
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("text/markdown");
    expect(response.headers.get("content-disposition")).toContain("inline");
    expect(await response.text()).toContain("book the train");
  });

  it("serves a session image with its own content type", async () => {
    const { app } = await createTestApp();
    const ref = encodeURIComponent("desktop-opencode:ses_auth");
    const response = await app.request(
      `/api/v1/sessions/${ref}/files?path=${encodeURIComponent("plots/chart.png")}`,
      { headers: { Authorization: `Bearer ${token}` } },
    );

    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("image/png");
    expect(response.headers.get("content-disposition")).toContain("inline");
    expect((await response.arrayBuffer()).byteLength).toBeGreaterThan(0);
  });

  it("serves a byte range of a session file so media can seek", async () => {
    const { app } = await createTestApp();
    const ref = encodeURIComponent("desktop-opencode:ses_auth");
    const path = `/api/v1/sessions/${ref}/files?path=${encodeURIComponent("plots/chart.png")}`;
    const full = await app.request(path, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const total = (await full.arrayBuffer()).byteLength;

    const ranged = await app.request(path, {
      headers: { Authorization: `Bearer ${token}`, Range: "bytes=0-3" },
    });
    expect(ranged.status).toBe(206);
    expect(ranged.headers.get("accept-ranges")).toBe("bytes");
    expect(ranged.headers.get("content-range")).toBe(`bytes 0-3/${total}`);
    expect(ranged.headers.get("content-length")).toBe("4");
    expect((await ranged.arrayBuffer()).byteLength).toBe(4);

    const suffix = await app.request(path, {
      headers: { Authorization: `Bearer ${token}`, Range: "bytes=-2" },
    });
    expect(suffix.status).toBe(206);
    expect(suffix.headers.get("content-range")).toBe(
      `bytes ${total - 2}-${total - 1}/${total}`,
    );
  });

  it("serves a preview ticket with byte ranges and no bearer token", async () => {
    const { app } = await createTestApp();
    const ref = encodeURIComponent("desktop-opencode:ses_auth");
    const ticket = await app.request(
      `/api/v1/sessions/${ref}/preview?path=${encodeURIComponent("plots/chart.png")}`,
      { headers: { Authorization: `Bearer ${token}` } },
    );
    expect(ticket.status).toBe(200);
    const { url } = (await ticket.json()) as { url: string };

    // A media element cannot send the token; the ticket is the capability.
    const ranged = await app.request(url, {
      headers: { Range: "bytes=0-1" },
    });
    expect(ranged.status).toBe(206);
    expect(ranged.headers.get("accept-ranges")).toBe("bytes");
    expect(ranged.headers.get("content-range")).toMatch(/^bytes 0-1\/\d+$/);
    expect((await ranged.arrayBuffer()).byteLength).toBe(2);
  });

  it("rejects an unsatisfiable byte range", async () => {
    const { app } = await createTestApp();
    const ref = encodeURIComponent("desktop-opencode:ses_auth");
    const path = `/api/v1/sessions/${ref}/files?path=${encodeURIComponent("plots/chart.png")}`;
    const full = await app.request(path, {
      headers: { Authorization: `Bearer ${token}` },
    });
    const total = (await full.arrayBuffer()).byteLength;

    const response = await app.request(path, {
      headers: {
        Authorization: `Bearer ${token}`,
        Range: `bytes=${total + 10}-`,
      },
    });
    expect(response.status).toBe(416);
    expect(response.headers.get("content-range")).toBe(`bytes */${total}`);
  });

  it("accepts an absolute path inside the session directory", async () => {
    const { app } = await createTestApp();
    const ref = encodeURIComponent("desktop-opencode:ses_auth");
    const response = await app.request(
      `/api/v1/sessions/${ref}/files?path=${encodeURIComponent("/home/me/oktoso/notes/plan.md")}`,
      { headers: { Authorization: `Bearer ${token}` } },
    );

    expect(response.status).toBe(200);
    expect(await response.text()).toContain("book the train");
  });

  it("rejects an absolute path outside the session directory", async () => {
    const { app } = await createTestApp();
    const ref = encodeURIComponent("desktop-opencode:ses_auth");
    const response = await app.request(
      `/api/v1/sessions/${ref}/files?path=${encodeURIComponent("/home/me/other/notes/plan.md")}`,
      { headers: { Authorization: `Bearer ${token}` } },
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      error: { code: "invalid_request" },
    });
  });

  it("jails session file reads to the session directory", async () => {
    const { app } = await createTestApp();
    const ref = encodeURIComponent("desktop-opencode:ses_auth");
    const response = await app.request(
      `/api/v1/sessions/${ref}/files?path=${encodeURIComponent("../../etc/passwd")}`,
      { headers: { Authorization: `Bearer ${token}` } },
    );

    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      error: { code: "invalid_request" },
    });
  });

  it("issues a ticket and serves an HTML preview frame", async () => {
    const { app } = await createTestApp();
    const ref = encodeURIComponent("desktop-opencode:ses_auth");
    const ticket = await app.request(
      `/api/v1/sessions/${ref}/preview?path=${encodeURIComponent("reports/report.html")}`,
      { headers: { Authorization: `Bearer ${token}` } },
    );
    expect(ticket.status).toBe(200);
    const body = (await ticket.json()) as { url: string };
    expect(body.url).toMatch(/^\/preview\/[0-9a-f-]+\/report\.html$/);

    const frame = await app.request(body.url);
    expect(frame.status).toBe(200);
    expect(frame.headers.get("content-type")).toBe("text/html; charset=utf-8");
    expect(frame.headers.get("content-disposition")).toContain("inline");
    expect(frame.headers.get("x-frame-options")).toBe("SAMEORIGIN");
    expect(frame.headers.get("content-security-policy")).toContain(
      "frame-ancestors 'self'",
    );
    expect(frame.headers.get("content-security-policy")).toContain(
      "script-src 'self' 'unsafe-inline'",
    );
    expect(frame.headers.get("content-security-policy")).toContain(
      "connect-src 'self'",
    );
    expect(frame.headers.get("access-control-allow-origin")).toBeNull();
    const html = await frame.text();
    expect(html).toContain("Fake report");
    const assetURL = body.url.replace(/[^/]+$/, "assets/app.js");
    expect(html).toContain(assetURL);

    const asset = await app.request(assetURL);
    expect(asset.status).toBe(200);
    expect(asset.headers.get("content-type")).toBe(
      "text/javascript; charset=utf-8",
    );
    expect(asset.headers.get("access-control-allow-origin")).toBe("*");
    expect(await asset.text()).toContain("Scripted report");

    const cssURL = body.url.replace(/[^/]+$/, "assets/app.css");
    expect(html).toContain(cssURL);
    const css = await app.request(cssURL);
    expect(css.status).toBe(200);
    expect(await css.text()).toContain(
      `url(${cssURL.replace(/[^/]+$/, "bg.png")})`,
    );
  });

  it("does not serve a preview ticket outside its directory", async () => {
    const { app } = await createTestApp();
    const ref = encodeURIComponent("desktop-opencode:ses_auth");
    const ticket = await app.request(
      `/api/v1/sessions/${ref}/preview?path=${encodeURIComponent("reports/report.html")}`,
      { headers: { Authorization: `Bearer ${token}` } },
    );
    const { url } = (await ticket.json()) as { url: string };
    const escaped = `${url.slice(0, url.lastIndexOf("/"))}/%2e%2e%2f%2e%2e%2fetc%2fpasswd`;
    const response = await app.request(escaped);
    expect(response.status).toBe(400);
  });

  it("rejects an expired or unknown preview ticket", async () => {
    const { app } = await createTestApp();
    const response = await app.request("/preview/nope/report.html");
    expect(response.status).toBe(404);
  });

  it("requires a path to issue a preview ticket", async () => {
    const { app } = await createTestApp();
    const ref = encodeURIComponent("desktop-opencode:ses_auth");
    const response = await app.request(`/api/v1/sessions/${ref}/preview`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(response.status).toBe(400);
  });

  it("requires a path for session file reads", async () => {
    const { app } = await createTestApp();
    const ref = encodeURIComponent("desktop-opencode:ses_auth");
    const response = await app.request(`/api/v1/sessions/${ref}/files`, {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(response.status).toBe(400);
  });

  it("resolves a bare filename through provider search", async () => {
    const { app } = await createTestApp();
    const ref = encodeURIComponent("desktop-opencode:ses_auth");
    const response = await app.request(
      `/api/v1/sessions/${ref}/files/resolve?path=${encodeURIComponent("plan.md")}`,
      { headers: { Authorization: `Bearer ${token}` } },
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      data: {
        status: "resolved",
        path: "notes/plan.md",
        source: "search",
      },
    });
  });

  it("prefers an exact root file over a nested same-name match", async () => {
    const { app } = await createTestApp();
    const ref = encodeURIComponent("desktop-opencode:ses_auth");
    const response = await app.request(
      `/api/v1/sessions/${ref}/files/resolve?path=${encodeURIComponent("auth.ts")}`,
      { headers: { Authorization: `Bearer ${token}` } },
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      data: {
        status: "resolved",
        path: "auth.ts",
        source: "search",
      },
    });
  });

  it("returns sorted candidates for an ambiguous filename", async () => {
    const { app } = await createTestApp();
    const ref = encodeURIComponent("desktop-opencode:ses_auth");
    const response = await app.request(
      `/api/v1/sessions/${ref}/files/resolve?path=${encodeURIComponent("status.ts")}`,
      { headers: { Authorization: `Bearer ${token}` } },
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      data: {
        status: "ambiguous",
        candidates: [
          { path: "src/status.ts", source: "search" },
          { path: "tests/status.ts", source: "search" },
        ],
      },
    });
  });

  it("filters an ambiguous resolution with the filter query", async () => {
    const { app } = await createTestApp();
    const ref = encodeURIComponent("desktop-opencode:ses_auth");
    const response = await app.request(
      `/api/v1/sessions/${ref}/files/resolve?path=status.ts&filter=tests`,
      { headers: { Authorization: `Bearer ${token}` } },
    );

    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      data: {
        status: "resolved",
        path: "tests/status.ts",
        source: "search",
      },
    });
  });

  it("rejects an invalid file resolution query", async () => {
    const { app } = await createTestApp();
    const ref = encodeURIComponent("desktop-opencode:ses_auth");
    const response = await app.request(
      `/api/v1/sessions/${ref}/files/resolve?limit=0`,
      { headers: { Authorization: `Bearer ${token}` } },
    );

    expect(response.status).toBe(400);
  });

  it("requires hub auth for session file resolution", async () => {
    const { app } = await createTestApp();
    const ref = encodeURIComponent("desktop-opencode:ses_auth");
    const response = await app.request(
      `/api/v1/sessions/${ref}/files/resolve?path=plan.md`,
    );
    expect(response.status).toBe(401);
  });

  it("reports session files as unsupported for providers without them", async () => {
    const { app } = await createTestApp({ openwebui: true });
    const ref = encodeURIComponent("fake-openwebui:chat_1");
    const response = await app.request(
      `/api/v1/sessions/${ref}/files?path=notes/plan.md`,
      { headers: { Authorization: `Bearer ${token}` } },
    );

    expect(response.status).toBe(501);
    expect(await response.json()).toMatchObject({
      error: { code: "not_implemented" },
    });
  });

  it("requires hub auth for session file reads", async () => {
    const { app } = await createTestApp();
    const ref = encodeURIComponent("desktop-opencode:ses_auth");
    const response = await app.request(
      `/api/v1/sessions/${ref}/files?path=notes/plan.md`,
    );
    expect(response.status).toBe(401);
  });

  it("issues and redeems a single-use pairing code for a JSON client", async () => {
    const auth = new AuthService(token);
    const { app } = await createTestApp({ auth });

    const pair = await app.request("/api/v1/auth/pair", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(pair.status).toBe(200);
    const { code, expiresIn, profile } = (await pair.json()) as {
      code: string;
      expiresIn: number;
      profile: string;
    };
    expect(code).toMatch(/^[A-Za-z0-9_-]{22}$/);
    expect(expiresIn).toBe(300);
    expect(profile).toBe("phone");

    const connect = await app.request("/api/v1/auth/connect", {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ code }),
    });
    expect(connect.status).toBe(200);
    const { token: session, expiresAt } = (await connect.json()) as {
      token: string;
      expiresAt: number;
    };
    expect(session).toMatch(/^v2\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
    expect(expiresAt).toBeGreaterThan(Date.now());

    const check = await app.request("/api/v1/auth/check", {
      headers: { Authorization: `Bearer ${session}` },
    });
    expect(check.status).toBe(200);
    expect(await check.json()).toMatchObject({
      auth: { kind: "session", profile: "phone" },
    });

    const replay = await app.request("/api/v1/auth/connect", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code }),
    });
    expect(replay.status).toBe(401);
  });

  it("does not consume a pairing code when the link is viewed", async () => {
    const auth = new AuthService(token);
    const { app } = await createTestApp({ auth });
    const pairing = auth.issuePairing();

    const page = await app.request(`/pair/${pairing.code}`);
    expect(page.status).toBe(200);
    const html = await page.text();
    expect(html).toContain("Pair this device");
    expect(html).toContain('font-family: "Inter Variable"');
    expect(html).toContain('font-family: "IBM Plex Mono"');
    expect(html).toContain("data:font/woff2;base64,");
    expect(page.headers.get("set-cookie")).toBeNull();

    const exchange = await app.request("/api/v1/auth/connect", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: pairing.code }),
    });
    expect(exchange.status).toBe(200);
  });

  it("sets an HttpOnly session cookie when the pairing form is submitted", async () => {
    const auth = new AuthService(token);
    const { app } = await createTestApp({ auth });

    const pair = await app.request("/api/v1/auth/pair", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
    });
    const { code } = (await pair.json()) as { code: string };

    const form = await app.request(`/pair/${code}`, {
      method: "POST",
      headers: { Origin: "http://localhost" },
    });
    expect(form.status).toBe(303);
    expect(form.headers.get("location")).toBe("/");

    const setCookie = form.headers.get("set-cookie") ?? "";
    expect(setCookie).toContain("oktoso_session=");
    expect(setCookie).toContain("HttpOnly");
    expect(setCookie).toContain("SameSite=Lax");
    expect(setCookie).toContain(`Max-Age=${SESSION_TTL_SECONDS}`);
    expect(setCookie).not.toContain("Secure");

    const cookie = setCookie.split(";")[0]!;
    const check = await app.request("/api/v1/auth/check", {
      headers: { Cookie: cookie },
    });
    expect(check.status).toBe(200);
    expect(await check.json()).toMatchObject({ auth: { kind: "session" } });
  });

  it("accepts a pairing confirmation from an embedded webview origin", async () => {
    const auth = new AuthService(token);
    const { app } = await createTestApp({ auth });

    const pair = await app.request("/api/v1/auth/pair", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
    });
    const { code } = (await pair.json()) as { code: string };

    const form = await app.request(`/pair/${code}`, {
      method: "POST",
      headers: {
        Origin: "https://even.app",
        "Sec-Fetch-Site": "cross-site",
      },
    });
    expect(form.status).toBe(303);
    expect(form.headers.get("set-cookie")).toContain("oktoso_session=");
  });

  it("shows an already-paired page without consuming a valid link", async () => {
    const auth = new AuthService(token);
    const { app } = await createTestApp({ auth });
    const cookie = `oktoso_session=${auth.mintSession().token}`;
    const pairing = auth.issuePairing();

    const page = await app.request(`/pair/${pairing.code}`, {
      headers: { Cookie: cookie },
    });
    expect(page.status).toBe(200);
    expect(await page.text()).toContain("Already paired");

    const exchange = await app.request("/api/v1/auth/connect", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: pairing.code }),
    });
    expect(exchange.status).toBe(200);
  });

  it("marks the session cookie Secure behind an HTTPS proxy", async () => {
    const auth = new AuthService(token);
    const { app } = await createTestApp({ auth });

    const pair = await app.request("/api/v1/auth/pair", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
    });
    const { code } = (await pair.json()) as { code: string };

    const form = await app.request(`/pair/${code}`, {
      method: "POST",
      headers: {
        Origin: "http://localhost",
        "X-Forwarded-Proto": "https",
      },
    });
    expect(form.status).toBe(303);
    expect(form.headers.get("set-cookie")).toContain("Secure");
  });

  it("rejects a non-JSON pairing exchange without consuming the code", async () => {
    const auth = new AuthService(token);
    const { app } = await createTestApp({ auth });
    const pairing = auth.issuePairing();

    const form = await app.request("/api/v1/auth/connect", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: `code=${pairing.code}`,
    });
    expect(form.status).toBe(400);

    const exchange = await app.request("/api/v1/auth/connect", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: pairing.code }),
    });
    expect(exchange.status).toBe(200);
  });

  it("does not let a paired session create another pairing code", async () => {
    const auth = new AuthService(token);
    const { app } = await createTestApp({ auth });

    const response = await app.request("/api/v1/auth/pair", {
      method: "POST",
      headers: { Authorization: `Bearer ${auth.mintSession().token}` },
    });
    expect(response.status).toBe(403);
  });

  it("rejects cross-origin cookie mutations", async () => {
    const auth = new AuthService(token);
    const { app } = await createTestApp({ auth });
    const cookie = `oktoso_session=${auth.mintSession().token}`;

    const crossOrigin = await app.request(
      "/api/v1/providers/desktop-opencode/check",
      {
        method: "POST",
        headers: {
          Cookie: cookie,
          Origin: "https://evil.example",
          Host: "localhost",
        },
      },
    );
    expect(crossOrigin.status).toBe(403);

    const sameOrigin = await app.request(
      "/api/v1/providers/desktop-opencode/check",
      {
        method: "POST",
        headers: {
          Cookie: cookie,
          Origin: "http://localhost",
          Host: "localhost",
        },
      },
    );
    expect(sameOrigin.status).toBe(200);
  });

  it("rejects expired pairing and session tokens", async () => {
    let now = Date.now();
    const auth = new AuthService(token, { now: () => now });
    const { app } = await createTestApp({ auth });

    const pairing = auth.issuePairing();
    now = pairing.expiresAt;
    const expiredPage = await app.request(`/pair/${pairing.code}`);
    expect(expiredPage.status).toBe(401);

    const expiredExchange = await app.request("/api/v1/auth/connect", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code: pairing.code }),
    });
    expect(expiredExchange.status).toBe(401);

    const session = auth.mintSession();
    now = session.expiresAt;
    const expiredSession = await app.request("/api/v1/auth/check", {
      headers: { Authorization: `Bearer ${session.token}` },
    });
    expect(expiredSession.status).toBe(401);
  });

  it("explains an expired pairing link to a browser", async () => {
    const { app } = await createTestApp();
    const response = await app.request("/pair/not-a-code");
    expect(response.status).toBe(401);
    const html = await response.text();
    expect(html).toContain("Pairing link expired");
    expect(html).toContain("<code>p</code>");
    expect(html).toContain("<code>pair</code>");
  });

  it("serves the pairing page as HTML even when Accept is */*", async () => {
    const auth = new AuthService(token);
    const { app } = await createTestApp({ auth });
    const pairing = auth.issuePairing();

    const page = await app.request(`/pair/${pairing.code}`, {
      headers: { Accept: "*/*", "Sec-Fetch-Mode": "navigate" },
    });
    expect(page.status).toBe(200);
    expect(page.headers.get("content-type")).toContain("text/html");
  });

  it("sends an already-paired browser to the app when a link is reused", async () => {
    const auth = new AuthService(token);
    const { app } = await createTestApp({ auth });
    const cookie = `oktoso_session=${auth.mintSession().token}`;

    const response = await app.request("/pair/not-a-code", {
      headers: { Cookie: cookie },
    });
    expect(response.status).toBe(302);
    expect(response.headers.get("location")).toBe("/");
  });

  it("limits G2 sessions to the G2 profile scopes", async () => {
    const auth = new AuthService(token);
    const { app } = await createTestApp({ auth });
    const g2 = auth.mintSession("g2").token;

    const sessions = await app.request("/api/v1/sessions", {
      headers: { Authorization: `Bearer ${g2}` },
    });
    expect(sessions.status).toBe(200);

    const providers = await app.request("/api/v1/providers", {
      headers: { Authorization: `Bearer ${g2}` },
    });
    expect(providers.status).toBe(200);

    const providerWrite = await app.request("/api/v1/providers", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${g2}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({}),
    });
    expect(providerWrite.status).toBe(403);

    const settings = await app.request("/api/v1/settings/assistant", {
      headers: { Authorization: `Bearer ${g2}` },
    });
    expect(settings.status).toBe(200);

    const settingsWrite = await app.request("/api/v1/settings/assistant", {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${g2}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({}),
    });
    expect(settingsWrite.status).toBe(403);

    const g2Reply = await app.request(
      "/api/v1/settings/assistant/reply-g2",
      {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${g2}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          g2Reply: {
            enabled: true,
            baseUrl: "https://g2.example/v1",
            model: "glass-model",
          },
        }),
      },
    );
    expect(g2Reply.status).toBe(200);
    const g2ReplyBody = (await g2Reply.json()) as {
      data: {
        reply: { enabled: boolean };
        g2Reply?: { enabled: boolean; model: string };
      };
    };
    expect(g2ReplyBody.data.g2Reply).toMatchObject({
      enabled: true,
      model: "glass-model",
    });
    expect(g2ReplyBody.data.reply.enabled).toBe(true);

    const clearG2Reply = await app.request(
      "/api/v1/settings/assistant/reply-g2",
      {
        method: "PUT",
        headers: {
          Authorization: `Bearer ${g2}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ g2Reply: null }),
      },
    );
    expect(clearG2Reply.status).toBe(200);
    const clearedBody = (await clearG2Reply.json()) as {
      data: { g2Reply?: unknown };
    };
    expect(clearedBody.data.g2Reply).toBeUndefined();

    const metrics = await app.request("/metrics", {
      headers: { Authorization: `Bearer ${g2}` },
    });
    expect(metrics.status).toBe(403);

    const pair = await app.request("/api/v1/auth/pair", {
      method: "POST",
      headers: { Authorization: `Bearer ${g2}` },
    });
    expect(pair.status).toBe(403);
  });

  it("includes pending relays in the G2 snapshot and lets the glass approve them", async () => {
    const auth = new AuthService(token);
    const { app } = await createTestApp({ auth, handoffs: true });
    const owner = { Authorization: `Bearer ${token}` };
    const g2 = { Authorization: `Bearer ${auth.mintSession("g2").token}` };

    const created = await app.request("/api/v1/handoffs", {
      method: "POST",
      headers: { ...owner, "Content-Type": "application/json" },
      body: JSON.stringify({
        sourceRef: "desktop-opencode:ses_auth",
        targetRef: "desktop-opencode:ses_index",
        message: "Check the lease and reply with the result.",
        reason: "The source agent needs an answer.",
      }),
    });
    expect(created.status).toBe(201);
    const handoff = (await created.json()) as {
      data: { id: string; status: string };
    };

    const snapshot = await app.request("/api/v1/snapshot", { headers: g2 });
    expect(snapshot.status).toBe(200);
    const body = (await snapshot.json()) as {
      handoffs?: { data: Array<{ id: string; targetTitle: string }> };
    };
    expect(body.handoffs?.data).toEqual([
      expect.objectContaining({
        id: handoff.data.id,
        targetTitle: "Refactor session index",
      }),
    ]);

    const listed = await app.request("/api/v1/handoffs?status=pending", {
      headers: g2,
    });
    expect(listed.status).toBe(200);

    const scanned = await app.request("/api/v1/handoffs/scan", {
      method: "POST",
      headers: { ...g2, "Content-Type": "application/json" },
      body: JSON.stringify({ sourceRef: "desktop-opencode:ses_auth" }),
    });
    expect(scanned.status).toBe(200);
    expect(await scanned.json()).toMatchObject({ data: expect.any(Array) });

    const approved = await app.request(
      `/api/v1/handoffs/${handoff.data.id}/approve`,
      {
        method: "POST",
        headers: { ...g2, "Content-Type": "application/json" },
        body: JSON.stringify({}),
      },
    );
    expect(approved.status).toBe(200);
    expect(await approved.json()).toMatchObject({
      data: { status: "sent" },
    });

    const after = await app.request("/api/v1/snapshot", { headers: g2 });
    const afterBody = (await after.json()) as {
      handoffs?: { data: unknown[] };
    };
    expect(afterBody.handoffs?.data).toEqual([]);
  });

  it("issues a G2 pairing code and scopes the session", async () => {
    const auth = new AuthService(token);
    const { app } = await createTestApp({ auth });

    const pair = await app.request("/api/v1/auth/pair", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ profile: "g2" }),
    });
    expect(pair.status).toBe(200);
    const { code, profile } = (await pair.json()) as {
      code: string;
      profile: string;
    };
    expect(profile).toBe("g2");

    const connect = await app.request("/api/v1/auth/connect", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code }),
    });
    expect(connect.status).toBe(200);
    const { token: session } = (await connect.json()) as { token: string };

    const check = await app.request("/api/v1/auth/check", {
      headers: { Authorization: `Bearer ${session}` },
    });
    expect(check.status).toBe(200);
    const body = (await check.json()) as {
      auth: { kind: string; profile?: string; scopes?: string[] };
    };
    expect(body.auth).toMatchObject({ kind: "session", profile: "g2" });
    expect(body.auth.scopes).not.toContain("providers.write");
    expect(body.auth.scopes).not.toContain("settings.write");

    const providerWrite = await app.request("/api/v1/providers", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${session}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({}),
    });
    expect(providerWrite.status).toBe(403);
  });

  it("lets a client downgrade a phone code to the G2 profile", async () => {
    const auth = new AuthService(token);
    const { app } = await createTestApp({ auth });
    const pair = await app.request("/api/v1/auth/pair", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
    });
    const { code } = (await pair.json()) as { code: string };
    const connect = await app.request("/api/v1/auth/connect", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ code, profile: "g2" }),
    });
    expect(connect.status).toBe(200);
    const { token: session, profile } = (await connect.json()) as {
      token: string;
      profile: string;
    };
    expect(profile).toBe("g2");
    const check = await app.request("/api/v1/auth/check", {
      headers: { Authorization: `Bearer ${session}` },
    });
    expect(await check.json()).toMatchObject({
      auth: { kind: "session", profile: "g2" },
    });
  });

  it("refreshes a session token on demand", async () => {
    let now = Date.now();
    const auth = new AuthService(token, { now: () => now });
    const { app } = await createTestApp({ auth });
    const session = auth.mintSession();
    now += 1_000;

    const response = await app.request("/api/v1/auth/refresh", {
      method: "POST",
      headers: { Authorization: `Bearer ${session.token}` },
    });
    expect(response.status).toBe(200);
    const refreshed = (await response.json()) as {
      token: string;
      expiresAt: number;
    };
    expect(refreshed.token).toMatch(/^v2\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/);
    expect(refreshed.expiresAt).toBeGreaterThan(session.expiresAt);

    const owner = await app.request("/api/v1/auth/refresh", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(owner.status).toBe(400);
  });

  it("refreshes a near-expiry session cookie automatically", async () => {
    let now = Date.now();
    const auth = new AuthService(token, { now: () => now });
    const { app } = await createTestApp({ auth });
    const session = auth.mintSession();
    now = session.expiresAt - 6 * 24 * 60 * 60 * 1000;

    const response = await app.request("/api/v1/auth/check", {
      headers: { Cookie: `oktoso_session=${session.token}` },
    });
    expect(response.status).toBe(200);

    const setCookie = response.headers.get("set-cookie") ?? "";
    expect(setCookie).toContain("oktoso_session=");
    const refreshedToken = setCookie.split(";")[0]!.split("=")[1]!;
    expect(refreshedToken).not.toBe(session.token);

    const body = (await response.json()) as {
      auth: { expiresAt: number };
    };
    expect(body.auth.expiresAt).toBeGreaterThan(session.expiresAt);
  });

  it("clears the session cookie on signout", async () => {
    const { app } = await createTestApp();
    const response = await app.request("/api/v1/auth/signout", {
      method: "POST",
      headers: { Cookie: "oktoso_session=stale" },
    });
    expect(response.status).toBe(204);
    expect(response.headers.get("set-cookie")).toContain("Max-Age=0");
  });

  it("adds a provider, persists it, and hot-loads the adapter", async () => {
    const root = await tempRoot();
    const configPath = join(root, "hub.config.json");
    await writeFile(
      configPath,
      JSON.stringify({ token, providers: [] }, null, 2),
      { mode: 0o600 },
    );
    const { app, registry, fake } = await createTestApp({
      providerConfigPath: configPath,
    });

    const response = await app.request("/api/v1/providers", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({
        id: "second-opencode",
        type: "opencode",
        name: "Second OpenCode",
        baseUrl: fake.url,
        auth: { kind: "basic", username: "opencode", password: "secret" },
        enabled: true,
      }),
    });
    expect(response.status).toBe(201);
    expect(await response.json()).toMatchObject({
      data: {
        id: "second-opencode",
        authKind: "basic",
        status: "online",
      },
    });
    expect(registry.list().some((provider) => provider.id === "second-opencode")).toBe(true);

    const saved = JSON.parse(await readFile(configPath, "utf8")) as {
      providers: Array<{ id: string }>;
    };
    expect(saved.providers.map((provider) => provider.id)).toEqual([
      "second-opencode",
    ]);
  });

  it("lists providers and diagnostics with auth", async () => {
    const { app, registry } = await createTestApp();
    await registry.check("desktop-opencode");
    const providers = await app.request("/api/v1/providers", {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(providers.status).toBe(200);
    expect(await providers.json()).toMatchObject({
      data: [{ id: "desktop-opencode", status: "online" }],
    });

    const sessionsResponse = await app.request("/api/v1/sessions", {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(sessionsResponse.status).toBe(200);
    const sessionsBody = (await sessionsResponse.json()) as { data: Array<{ ref: string }> };
    expect(sessionsBody.data).toHaveLength(3);
    expect(sessionsBody.data).toEqual(
      expect.arrayContaining([expect.objectContaining({ ref: "desktop-opencode:ses_auth" })]),
    );

    const sessionResponse = await app.request("/api/v1/sessions/desktop-opencode%3Ases_auth", {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(sessionResponse.status).toBe(200);
    expect(await sessionResponse.json()).toMatchObject({
      ref: "desktop-opencode:ses_auth",
      title: "Fix auth race in gateway",
    });

    const messagesResponse = await app.request(
      "/api/v1/sessions/desktop-opencode%3Ases_auth/messages?order=asc",
      { headers: { Authorization: `Bearer ${token}` } },
    );
    expect(messagesResponse.status).toBe(200);
    const messagesBody = (await messagesResponse.json()) as {
      data: Array<{ role: string }>;
    };
    expect(messagesBody.data).toHaveLength(3);
    expect(messagesBody.data[0]?.role).toBe("user");

    const diagnostics = await app.request("/api/v1/diagnostics", {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(diagnostics.status).toBe(200);
    expect(await diagnostics.json()).toMatchObject({
      events: { lastSeq: 0 },
      storage: { kind: "memory" },
    });
  });

  it("serves the projected glass transcript without altering raw messages", async () => {
    const auth = new AuthService(token);
    const { app } = await createTestApp({ auth });
    const headers = { Authorization: `Bearer ${token}` };
    const g2Headers = { Authorization: `Bearer ${auth.mintSession("g2").token}` };
    const base = "/api/v1/sessions/desktop-opencode%3Ases_auth";

    const raw = await app.request(`${base}/messages?order=asc`, { headers });
    const rawBody = (await raw.json()) as {
      data: Array<{ parts: Array<{ type: string; output?: unknown }> }>;
    };
    expect(
      rawBody.data.some((message) =>
        message.parts.some(
          (part) =>
            part.type === "tool" &&
            part.output !== undefined,
        ),
      ),
    ).toBe(true);

    const projected = await app.request(`${base}/glass-transcript`, {
      headers: g2Headers,
    });
    expect(projected.status).toBe(200);
    const body = (await projected.json()) as {
      data: Array<{
        id: string;
        role: string;
        parts: Array<{ type: string; text?: string; url?: string; output?: unknown }>;
      }>;
      cursor: { next: string | null; previous?: string | null };
    };
    expect(body.data.map((message) => message.role)).toEqual([
      "user",
      "assistant",
    ]);
    expect(body.data.every((message) => message.id !== "msg_auth_idle")).toBe(true);
    for (const message of body.data) {
      for (const part of message.parts) {
        if (part.type === "tool") expect(part.output).toBeUndefined();
        if (part.type === "reasoning") expect(part.text).toBe("");
      }
    }
    const answer = body.data.at(-1);
    expect(answer?.id).toBe("msg_auth_answer");
    expect(answer?.parts).toEqual([
      {
        type: "text",
        text: expect.stringContaining("Should I continue with the double-refresh case?"),
      },
      {
        type: "file",
        name: "auth-race.png",
        mimeType: "image/png",
        url: "/api/files/auth-race.png",
      },
    ]);
    expect(body.cursor).toEqual({ next: null, previous: null });

    const unauthenticated = await app.request(`${base}/glass-transcript`);
    expect(unauthenticated.status).toBe(401);
    const missing = await app.request(
      "/api/v1/sessions/desktop-opencode%3Ases_missing/glass-transcript",
      { headers },
    );
    expect(missing.status).toBe(404);
  });

  it("carries tool metadata, timings, and compaction summaries", async () => {
    const { app } = await createTestApp();
    const headers = { Authorization: `Bearer ${token}` };

    const tools = await app.request(
      "/api/v1/sessions/desktop-opencode%3Ases_auth/messages?order=asc",
      { headers },
    );
    const toolBody = (await tools.json()) as {
      data: Array<{
        parts: Array<{
          type: string;
          name?: string;
          metadata?: Record<string, unknown>;
          startedAt?: number;
          completedAt?: number;
        }>;
      }>;
    };
    const shell = toolBody.data
      .flatMap((message) => message.parts)
      .find((part) => part.type === "tool" && part.name === "shell");
    expect(shell?.metadata).toMatchObject({ exit: 1 });
    expect(shell?.startedAt).toBe(1_792_970_027_000);
    expect(shell?.completedAt).toBe(1_792_970_028_400);

    const compacted = await app.request(
      "/api/v1/sessions/desktop-opencode%3Ases_index/messages?order=asc",
      { headers },
    );
    const compactedBody = (await compacted.json()) as {
      data: Array<{ role: string; parts: Array<Record<string, unknown>> }>;
    };
    const compaction = compactedBody.data
      .flatMap((message) => message.parts)
      .find((part) => part.type === "compaction");
    expect(compaction).toMatchObject({
      reason: "auto",
      status: "completed",
      tokens: { input: 853_721, output: 1829, reasoning: 1497 },
    });
    expect(String(compaction?.summary)).toContain("Reconcile sessions");
  });

  it("maps background shell runs with their output", async () => {
    const { app } = await createTestApp();
    const response = await app.request(
      "/api/v1/sessions/desktop-opencode%3Ases_index/messages?order=asc",
      { headers: { Authorization: `Bearer ${token}` } },
    );
    const body = (await response.json()) as {
      data: Array<{ parts: Array<Record<string, unknown>> }>;
    };
    const shells = body.data
      .flatMap((message) => message.parts)
      .filter((part) => part.type === "shell");

    expect(shells).toHaveLength(2);
    expect(shells[0]).toMatchObject({
      command: "pnpm build",
      status: "exited",
      exit: 0,
      background: true,
      output: "built in 1.4s",
      startedAt: 1_792_968_060_000,
      completedAt: 1_792_968_061_400,
    });
    expect(shells[1]).toMatchObject({ command: "pnpm dev", status: "running" });
  });

  it("returns only provider-native pending questions", async () => {
    const { app } = await createTestApp();
    const headers = { Authorization: `Bearer ${token}` };

    const prose = await app.request(
      "/api/v1/sessions/desktop-opencode%3Ases_auth/question",
      { headers },
    );
    expect(prose.status).toBe(200);
    expect(await prose.json()).toEqual({ data: null });

    const form = await app.request(
      "/api/v1/sessions/desktop-opencode%3Ases_index/question",
      { headers },
    );
    expect(form.status).toBe(200);
    expect(await form.json()).toMatchObject({
      data: {
        sessionRef: "desktop-opencode:ses_index",
        attentionID: "desktop-opencode:form:ses_index:frm_1",
        questions: [
          {
            text: "Which model should the next turn use?",
            kind: "choice",
            choices: [
              { text: "Claude Sonnet" },
              { text: "DeepSeek V4.1 Flash" },
            ],
          },
          {
            text: "Remember this choice",
            kind: "boolean",
            choices: [{ text: "Yes" }, { text: "No" }],
          },
        ],
      },
    });
  });

  it("returns provider-native pending question summaries for discovery", async () => {
    const { app } = await createTestApp();
    const headers = { Authorization: `Bearer ${token}` };

    const response = await app.request(
      "/api/v1/questions?ref=desktop-opencode%3Ases_auth&ref=desktop-opencode%3Ases_index",
      { headers },
    );
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      data: Array<{
        sessionRef: string;
        questionCount: number;
        text: string;
        attentionID?: string;
      }>;
      failed: string[];
    };
    expect(body.failed).toEqual([]);
    expect(body.data).toHaveLength(1);
    expect(body.data[0]).toMatchObject({
      sessionRef: "desktop-opencode:ses_index",
      questionCount: 2,
      text: "Which model should the next turn use?",
      attentionID: "desktop-opencode:form:ses_index:frm_1",
    });

    const missing = await app.request("/api/v1/questions", { headers });
    expect(missing.status).toBe(400);
  });

  it("rejects stale answers and deduplicates retries", async () => {
    const { app } = await createTestApp();
    const headers = {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    };

    const questionResponse = await app.request(
      "/api/v1/sessions/desktop-opencode%3Ases_index/question",
      { headers },
    );
    const questionBody = (await questionResponse.json()) as {
      data: {
        messageId: string;
        revision: string;
        questions: Array<{ id: string }>;
      };
    };
    const prompt = questionBody.data;
    const answer = {
      questionId: prompt.questions[0]!.id,
      messageId: prompt.messageId,
      revision: prompt.revision,
      source: "choice" as const,
    };

    const stale = await app.request(
      "/api/v1/sessions/desktop-opencode%3Ases_index/messages",
      {
        method: "POST",
        headers,
        body: JSON.stringify({
          text: "Claude Sonnet",
          answer: { ...answer, revision: "stale-revision" },
        }),
      },
    );
    expect(stale.status).toBe(409);
    expect(await stale.json()).toMatchObject({
      error: {
        code: "conflict",
        details: { reason: "question_changed" },
      },
    });

    const beforeResponse = await app.request(
      "/api/v1/sessions/desktop-opencode%3Ases_index/messages?order=asc",
      { headers },
    );
    const before = (await beforeResponse.json()) as { data: unknown[] };

    const send = () =>
      app.request("/api/v1/sessions/desktop-opencode%3Ases_index/messages", {
        method: "POST",
        headers: { ...headers, "Idempotency-Key": "answer-1" },
        body: JSON.stringify({ text: "Claude Sonnet", answer }),
      });

    const first = await send();
    expect(first.status).toBe(202);
    const firstBody = await first.json();
    const second = await send();
    expect(second.status).toBe(202);
    expect(await second.json()).toEqual(firstBody);

    const afterResponse = await app.request(
      "/api/v1/sessions/desktop-opencode%3Ases_index/messages?order=asc",
      { headers },
    );
    const after = (await afterResponse.json()) as { data: unknown[] };
    expect(after.data).toEqual(before.data);

    const resolved = await app.request(
      "/api/v1/sessions/desktop-opencode%3Ases_index/messages",
      {
        method: "POST",
        headers: { ...headers, "Idempotency-Key": "answer-2" },
        body: JSON.stringify({ text: "Claude Sonnet", answer }),
      },
    );
    expect(resolved.status).toBe(409);
    expect(await resolved.json()).toMatchObject({
      error: {
        code: "conflict",
        details: { reason: "question_resolved" },
      },
    });
  });

  it("searches session metadata across the hub cache", async () => {
    const { app } = await createTestApp();
    const headers = { Authorization: `Bearer ${token}` };

    const byTitle = await app.request("/api/v1/sessions?q=auth", { headers });
    expect(byTitle.status).toBe(200);
    const titlePage = (await byTitle.json()) as {
      data: Array<{ ref: string; title: string }>;
    };
    expect(titlePage.data).toHaveLength(1);
    expect(titlePage.data[0]).toMatchObject({
      ref: "desktop-opencode:ses_auth",
      title: "Fix auth race in gateway",
    });

    const filtered = await app.request(
      "/api/v1/sessions?q=oktoso&status=error&provider=desktop-opencode",
      { headers },
    );
    expect(filtered.status).toBe(200);
    const filteredPage = (await filtered.json()) as {
      data: Array<{ ref: string; status: string }>;
    };
    expect(filteredPage.data).toHaveLength(1);
    expect(filteredPage.data[0]).toMatchObject({
      ref: "desktop-opencode:ses_rust",
      status: "error",
    });

    const wrongProvider = await app.request(
      "/api/v1/sessions?q=auth&provider=missing-provider",
      { headers },
    );
    expect(
      ((await wrongProvider.json()) as { data: unknown[] }).data,
    ).toHaveLength(0);

    // Message bodies stay out of the hub cache search.
    const messageOnly = await app.request(
      "/api/v1/sessions?q=double-refresh",
      { headers },
    );
    expect(
      ((await messageOnly.json()) as { data: unknown[] }).data,
    ).toHaveLength(0);
  });

  it("stores, updates, and clears per-session drafts", async () => {
    const { app, store } = await createTestApp();
    const ref = "desktop-opencode:ses_auth";
    const path = `/api/v1/sessions/${encodeURIComponent(ref)}/draft`;
    const headers = {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    };

    const empty = await app.request(path, { headers });
    expect(empty.status).toBe(200);
    expect(await empty.json()).toEqual({ data: null });

    const created = await app.request(path, {
      method: "PUT",
      headers,
      body: JSON.stringify({ text: "half-written reply" }),
    });
    expect(created.status).toBe(200);
    const createdBody = (await created.json()) as {
      data: { sessionRef: string; text: string; updatedAt: number };
    };
    expect(createdBody.data).toMatchObject({
      sessionRef: ref,
      text: "half-written reply",
    });
    expect(createdBody.data.updatedAt).toBeGreaterThan(0);
    expect(store.getState().drafts[ref]?.text).toBe("half-written reply");

    const loaded = await app.request(path, { headers });
    expect(await loaded.json()).toMatchObject({
      data: { sessionRef: ref, text: "half-written reply" },
    });

    const updated = await app.request(path, {
      method: "PUT",
      headers,
      body: JSON.stringify({ text: "revised reply" }),
    });
    expect(updated.status).toBe(200);
    expect(await updated.json()).toMatchObject({
      data: { sessionRef: ref, text: "revised reply" },
    });

    const invalid = await app.request(path, {
      method: "PUT",
      headers,
      body: JSON.stringify({ text: 42 }),
    });
    expect(invalid.status).toBe(400);

    const oversized = await app.request(path, {
      method: "PUT",
      headers,
      body: JSON.stringify({ text: "x".repeat(100_001) }),
    });
    expect(oversized.status).toBe(400);

    const removed = await app.request(path, { method: "DELETE", headers });
    expect(removed.status).toBe(204);
    expect(store.getState().drafts[ref]).toBeUndefined();

    const afterDelete = await app.request(path, { headers });
    expect(await afterDelete.json()).toEqual({ data: null });

    const removedAgain = await app.request(path, { method: "DELETE", headers });
    expect(removedAgain.status).toBe(204);
  });

  it("exposes reply audit and stores reply feedback", async () => {
    const { app } = await createTestApp();
    const headers = {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    };

    const audit = await app.request(
      "/api/v1/sessions/desktop-opencode%3Ases_auth/reply-audit?mode=reply",
      { headers },
    );
    expect(audit.status).toBe(200);
    const auditPayload = (await audit.json()) as {
      systemPrompt: string;
      mode: string;
      options: Array<{ id: string }>;
    };
    expect(auditPayload.mode).toBe("reply");
    expect(auditPayload.systemPrompt).toContain("MOMENT");
    expect(auditPayload.options.length).toBeGreaterThan(0);

    const saved = await app.request("/api/v1/reply-feedback", {
      method: "POST",
      headers,
      body: JSON.stringify({
        sessionRef: "desktop-opencode:ses_auth",
        mode: "reply",
        systemPrompt: "prompt",
        context: "context",
        options: [
          {
            id: "model-0",
            label: "Use the mirror",
            text: "Use the mirror",
            source: "model",
            action: "send",
          },
        ],
        ratings: [{ optionId: "model-0", verdict: "useful" }],
        overall: "useful",
        tags: ["grounded"],
        note: "Looks useful.",
      }),
    });
    expect(saved.status).toBe(201);
    const savedPayload = (await saved.json()) as {
      id: string;
      note: string;
    };
    expect(savedPayload.id).toMatch(/^rfb_/);

    const list = await app.request("/api/v1/reply-feedback", { headers });
    expect(list.status).toBe(200);
    const listPayload = (await list.json()) as {
      data: Array<{ note: string }>;
    };
    expect(listPayload.data).toHaveLength(1);
    expect(listPayload.data[0]?.note).toBe("Looks useful.");

    const exportResponse = await app.request(
      "/api/v1/reply-feedback/export",
      { headers },
    );
    expect(exportResponse.status).toBe(200);
    expect(await exportResponse.text()).toContain("Looks useful.");
  });

  it("exports a session as markdown or json", async () => {
    const { app } = await createTestApp();
    const headers = { Authorization: `Bearer ${token}` };

    const markdown = await app.request(
      "/api/v1/sessions/desktop-opencode%3Ases_auth/export?format=md",
      { headers },
    );
    expect(markdown.status).toBe(200);
    expect(markdown.headers.get("Content-Type")).toContain("text/markdown");
    expect(markdown.headers.get("Content-Disposition")).toContain(
      "desktop-opencode-fix-auth-race-in-gateway",
    );
    const body = await markdown.text();
    expect(body).toContain("# Fix auth race in gateway");
    expect(body).toContain("- Session: `desktop-opencode:ses_auth`");

    const json = await app.request(
      "/api/v1/sessions/desktop-opencode%3Ases_auth/export?format=json",
      { headers },
    );
    expect(json.status).toBe(200);
    expect(json.headers.get("Content-Type")).toContain("application/json");
    const payload = (await json.json()) as {
      exportedAt: string;
      session: { ref: string };
      messages: unknown[];
    };
    expect(payload.session.ref).toBe("desktop-opencode:ses_auth");
    expect(payload.messages.length).toBeGreaterThan(0);

    const missing = await app.request(
      "/api/v1/sessions/desktop-opencode%3Ases_missing/export",
      { headers },
    );
    expect(missing.status).toBeGreaterThanOrEqual(404);
  });

  it("archives and unarchives a session with a missing checkout", async () => {
    const { app } = await createTestApp();
    const headers = { Authorization: `Bearer ${token}` };
    const ref = "desktop-opencode%3Ases_workspace_missing";

    const before = await app.request(`/api/v1/sessions/${ref}`, { headers });
    expect(before.status).toBe(200);
    expect((await before.json()).workspace).toMatchObject({
      state: "missing",
      directories: ["/home/me/oktoso"],
    });

    const archived = await app.request(`/api/v1/sessions/${ref}/archive`, {
      method: "POST",
      headers,
    });
    expect(archived.status).toBe(200);
    expect((await archived.json()).workspace).toMatchObject({
      state: "archived",
      lastDirectory: "/home/me/worktrees/removed",
      directories: ["/home/me/oktoso"],
    });

    const search = await app.request(
      "/api/v1/sessions?q=Recover%20a%20removed",
      { headers },
    );
    const searchBody = (await search.json()) as {
      data: Array<{ ref: string; workspace?: { state: string } }>;
    };
    expect(
      searchBody.data.find((session) => session.ref.endsWith("ses_workspace_missing"))
        ?.workspace?.state,
    ).toBe("archived");

    const unarchived = await app.request(`/api/v1/sessions/${ref}/archive`, {
      method: "DELETE",
      headers,
    });
    expect(unarchived.status).toBe(200);
    expect((await unarchived.json()).workspace).toMatchObject({
      state: "missing",
    });
  });

  it("throttles repeated pairing attempts from one client", async () => {
    const { app } = await createTestApp();
    const headers = {
      "x-forwarded-for": "203.0.113.9",
      "Content-Type": "application/x-www-form-urlencoded",
    };

    const statuses: number[] = [];
    for (let attempt = 0; attempt < 22; attempt += 1) {
      const response = await app.request("/pair/not-a-code", {
        method: "POST",
        headers,
      });
      statuses.push(response.status);
    }

    expect(statuses.filter((status) => status === 401).length).toBeGreaterThan(0);
    expect(statuses.at(-1)).toBe(429);

    const other = await app.request("/pair/not-a-code", {
      method: "POST",
      headers: { ...headers, "x-forwarded-for": "198.51.100.7" },
    });
    expect(other.status).toBe(401);
  });

  it("lists templates and starts one with a bare session body", async () => {
    const { app } = await createTestApp({
      templates: [
        {
          id: "nightly",
          name: "Nightly review",
          providerID: "desktop-opencode",
          title: "Nightly review",
          text: "Review the repository.",
        },
      ],
    });
    const headers = { Authorization: `Bearer ${token}` };

    const view = (await (
      await app.request("/api/v1/automation", { headers })
    ).json()) as {
      data: { templates: Array<{ id: string; providerID: string }> };
    };
    expect(view.data.templates).toEqual([
      expect.objectContaining({
        id: "nightly",
        providerID: "desktop-opencode",
      }),
    ]);

    const started = await app.request(
      "/api/v1/automation/templates/nightly/start",
      { method: "POST", headers },
    );
    expect(started.status).toBe(201);
    const body = (await started.json()) as {
      ref: string;
      title: string;
      data?: unknown;
    };
    // The client reads `ref` off a bare session, like POST /api/v1/sessions.
    expect(body.ref).toMatch(/^desktop-opencode:/);
    expect(body.title).toBe("Nightly review");
    expect("data" in body).toBe(false);

    const messages = await app.request(
      `/api/v1/sessions/${encodeURIComponent(body.ref)}/messages`,
      { headers },
    );
    expect(JSON.stringify(await messages.json())).toContain(
      "Review the repository.",
    );

    const missing = await app.request(
      "/api/v1/automation/templates/nope/start",
      { method: "POST", headers },
    );
    expect(missing.status).toBe(404);
  });

  it("names the unknown provider when a template cannot start", async () => {
    const { app } = await createTestApp({
      templates: [
        { id: "ghost", providerID: "not-configured", title: "Ghost" },
      ],
    });
    const response = await app.request(
      "/api/v1/automation/templates/ghost/start",
      {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` },
      },
    );
    expect(response.status).toBe(404);
    expect(await response.json()).toMatchObject({
      error: {
        code: "not_found",
        message: expect.stringContaining("not-configured"),
      },
    });
  });

  it("exposes Prometheus metrics behind the owner credential", async () => {
    const { app } = await createTestApp();

    const unauthorized = await app.request("/metrics");
    expect(unauthorized.status).toBe(401);

    const response = await app.request("/metrics", {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toContain("text/plain");
    const body = await response.text();
    expect(body).toContain("oktoso_up 1");
    expect(body).toContain("oktoso_provider_up");
    expect(body).toContain("oktoso_sse_clients");
    expect(body).not.toContain("Fix auth race in gateway");
  });

  it("reports and clears local data", async () => {
    const { app, store } = await createTestApp();
    const headers = {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    };
    const now = Date.now();
    await store.update((state) => {
      state.drafts["desktop-opencode:ses_auth"] = { text: "hi", updatedAt: now };
      state.readMarkers["desktop-opencode:ses_auth"] = {
        readAt: now,
        updatedAt: now,
      };
    });

    const initial = await app.request("/api/v1/settings/local-data", { headers });
    expect(initial.status).toBe(200);
    expect(await initial.json()).toMatchObject({
      data: {
        drafts: 1,
        markers: 1,
        retention: { draftsDays: 0, markersDays: 30, feedbackDays: 30 },
      },
    });

    const saved = await app.request("/api/v1/settings/local-data", {
      method: "PUT",
      headers,
      body: JSON.stringify({ draftsDays: 7 }),
    });
    expect(await saved.json()).toMatchObject({
      data: { retention: { draftsDays: 7 } },
    });

    const cleared = await app.request("/api/v1/settings/local-data/drafts", {
      method: "DELETE",
      headers,
    });
    expect(await cleared.json()).toMatchObject({ data: { drafts: 0, markers: 1 } });

    const all = await app.request("/api/v1/settings/local-data", {
      method: "DELETE",
      headers,
    });
    expect(await all.json()).toMatchObject({ data: { drafts: 0, markers: 0 } });

    const unknown = await app.request("/api/v1/settings/local-data/nope", {
      method: "DELETE",
      headers,
    });
    expect(unknown.status).toBe(400);
  });

  it("searches indexed transcripts in one page", async () => {
    const { app, searchIndex } = await createTestApp();
    const headers = { Authorization: `Bearer ${token}` };

    await searchIndex.update({
        ref: "desktop-opencode:ses_auth",
        providerID: "desktop-opencode",
        title: "Fix auth race in gateway",
        project: "oktoso",
        updatedAt: 1_793_000_000_000,
        complete: true,
        truncated: false,
        storedAt: 1_793_000_000_000,
        messages: [
          {
            id: "m1",
            role: "assistant",
            createdAt: 1_793_000_000_000,
            text: "The refresh token rotates on every write.",
          },
        ],
    });

    const response = await app.request("/api/v1/search?q=refresh&limit=1", {
      headers,
    });
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      data: Array<Record<string, unknown>>;
      cursor: { next: string | null };
      ready: boolean;
    };
    expect(body.ready).toBe(true);
    expect(body.data).toHaveLength(1);
    expect(body.data[0]).toMatchObject({
      ref: "desktop-opencode:ses_auth",
      messageID: "m1",
      match: "message",
    });
    expect(String(body.data[0]?.snippet)).toContain("refresh");

    const missing = await app.request("/api/v1/search?q=", { headers });
    expect(missing.status).toBe(400);

    const legacyCursor = await app.request("/api/v1/search?q=refresh&cursor=nope", {
      headers,
    });
    expect(legacyCursor.status).toBe(200);
    expect(
      ((await legacyCursor.json()) as { cursor: { next: string | null } }).cursor
        .next,
    ).toBeNull();
  });

  it("exposes the opt-in transcript cache settings", async () => {
    const { app } = await createTestApp();
    const headers = {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    };

    const initial = await app.request("/api/v1/settings/transcripts", { headers });
    expect(initial.status).toBe(200);
    expect(await initial.json()).toMatchObject({
      data: {
        settings: { enabled: false, ttlDays: 7, maxSessions: 500 },
        stats: { sessions: 0, bytes: 0, completeSessions: 0 },
      },
    });

    const updated = await app.request("/api/v1/settings/transcripts", {
      method: "PUT",
      headers,
      body: JSON.stringify({ enabled: true, ttlDays: 3, maxSessions: 50 }),
    });
    expect(updated.status).toBe(200);
    expect(await updated.json()).toMatchObject({
      data: { settings: { enabled: true, ttlDays: 3, maxSessions: 50 } },
    });

    const invalid = await app.request("/api/v1/settings/transcripts", {
      method: "PUT",
      headers,
      body: JSON.stringify({ ttlDays: 0 }),
    });
    expect(invalid.status).toBe(400);

    const cleared = await app.request("/api/v1/settings/transcripts", {
      method: "DELETE",
      headers,
    });
    expect(cleared.status).toBe(200);
    expect(await cleared.json()).toMatchObject({
      data: { stats: { sessions: 0, bytes: 0 } },
    });
  });

  it("exposes assistant settings and canned reply options", async () => {
    const { app } = await createTestApp();
    const headers = {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    };

    const initial = await app.request("/api/v1/settings/assistant", { headers });
    expect(initial.status).toBe(200);
    expect(await initial.json()).toMatchObject({
      data: {
        reply: {
          enabled: true,
          baseUrl: "http://127.0.0.1:8080/v1",
          model: "gemma-3-4b-it",
          hasApiKey: false,
        },
        transcription: { enabled: false },
        speech: {
          enabled: false,
          model: "kokoro",
          voice: "af_heart",
          format: "mp3",
          speed: 1,
          summarize: true,
          alwaysSummarize: false,
          hasApiKey: false,
        },
      },
    });

    const updated = await app.request("/api/v1/settings/assistant", {
      method: "PUT",
      headers,
      body: JSON.stringify({
        reply: { enabled: false, model: "small-4b" },
        transcription: { enabled: true, baseUrl: "https://stt.example/v1" },
        speech: {
          enabled: true,
          baseUrl: "https://tts.example/v1",
          voice: "am_michael",
          speed: 1.1,
          alwaysSummarize: true,
        },
      }),
    });
    expect(updated.status).toBe(200);
    expect(await updated.json()).toMatchObject({
      data: {
        reply: { enabled: false, model: "small-4b" },
        transcription: { enabled: true, baseUrl: "https://stt.example/v1" },
        speech: {
          enabled: true,
          baseUrl: "https://tts.example/v1",
          model: "kokoro",
          voice: "am_michael",
          speed: 1.1,
          alwaysSummarize: true,
        },
      },
    });

    const split = await app.request("/api/v1/settings/assistant", {
      method: "PUT",
      headers,
      body: JSON.stringify({
        g2Reply: {
          enabled: true,
          baseUrl: "https://g2.example/v1",
          model: "glass-model",
        },
      }),
    });
    expect(split.status).toBe(200);
    expect(await split.json()).toMatchObject({
      data: {
        reply: { enabled: false, model: "small-4b" },
        g2Reply: {
          enabled: true,
          baseUrl: "https://g2.example/v1",
          model: "glass-model",
          hasApiKey: false,
        },
      },
    });

    const inherited = await app.request("/api/v1/settings/assistant", {
      method: "PUT",
      headers,
      body: JSON.stringify({ g2Reply: null }),
    });
    expect(inherited.status).toBe(200);
    const inheritedBody = (await inherited.json()) as {
      data: { g2Reply?: unknown };
    };
    expect(inheritedBody.data.g2Reply).toBeUndefined();

    const options = await app.request(
      "/api/v1/sessions/desktop-opencode%3Ases_auth/reply-options?mode=reply",
      { headers },
    );
    expect(options.status).toBe(200);
    const payload = (await options.json()) as {
      data: Array<{ id: string; action: string; source: string }>;
    };
    expect(payload.data).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "continue", action: "send", source: "canned" }),
        expect.objectContaining({ id: "alternatives", action: "send" }),
        expect.objectContaining({ id: "stop", action: "interrupt" }),
      ]),
    );
    expect(payload.data.some((item) => item.source === "model")).toBe(false);
  });

  it("scopes answer options to a named batch question", async () => {
    const { app } = await createTestApp();
    const headers = { Authorization: `Bearer ${token}` };

    const pending = await app.request(
      "/api/v1/sessions/desktop-opencode%3Ases_index/question",
      { headers },
    );
    const body = (await pending.json()) as {
      data: { questions: Array<{ id: string }> };
    };
    const questionId = body.data.questions[0]!.id;

    const scoped = await app.request(
      `/api/v1/sessions/desktop-opencode%3Ases_index/reply-options?mode=answer&questionId=${encodeURIComponent(questionId)}`,
      { headers },
    );
    expect(scoped.status).toBe(200);

    const unknown = await app.request(
      "/api/v1/sessions/desktop-opencode%3Ases_index/reply-options?mode=answer&questionId=missing",
      { headers },
    );
    expect(unknown.status).toBe(400);
    expect(await unknown.json()).toMatchObject({
      error: {
        code: "invalid_request",
        message: "Unknown question id for the pending prompt",
      },
    });

    const blank = await app.request(
      "/api/v1/sessions/desktop-opencode%3Ases_index/reply-options?mode=answer&questionId=",
      { headers },
    );
    expect(blank.status).toBe(400);
  });

  it("transcribes audio through the configured endpoint", async () => {
    let captured: { url: string; init: RequestInit | undefined } | undefined;
    const transcriptionFetch = (async (
      input: RequestInfo | URL,
      init?: RequestInit,
    ) => {
      captured = { url: String(input), init };
      return new Response(JSON.stringify({ text: "  hello from whisper  " }), {
        status: 200,
        headers: { "content-type": "application/json" },
      });
    }) as typeof fetch;
    const { app } = await createTestApp({ transcriptionFetch });
    const headers = {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    };

    const disabled = await app.request("/api/v1/transcribe", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: formAudio(new Uint8Array([1, 2, 3]), "audio/webm"),
    });
    expect(disabled.status).toBe(409);
    expect(await disabled.json()).toMatchObject({
      error: { code: "transcription_disabled" },
    });

    const saved = await app.request("/api/v1/settings/assistant", {
      method: "PUT",
      headers,
      body: JSON.stringify({
        transcription: {
          enabled: true,
          baseUrl: "https://stt.example/v1/",
          model: "whisper-1",
          language: "en",
          apiKey: "stt-secret",
        },
      }),
    });
    expect(saved.status).toBe(200);

    const missing = await app.request("/api/v1/transcribe", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: new FormData(),
    });
    expect(missing.status).toBe(400);

    const unsupported = await app.request("/api/v1/transcribe", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: formAudio(new Uint8Array([1, 2, 3]), "application/pdf"),
    });
    expect(unsupported.status).toBe(400);

    const response = await app.request("/api/v1/transcribe", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: formAudio(new Uint8Array([1, 2, 3]), "audio/webm"),
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({
      data: { text: "hello from whisper", model: "whisper-1" },
    });
    expect(captured?.url).toBe(
      "https://stt.example/v1/audio/transcriptions",
    );
    const upstreamHeaders = new Headers(captured?.init?.headers);
    expect(upstreamHeaders.get("authorization")).toBe("Bearer stt-secret");
    const upstreamForm = captured?.init?.body as FormData;
    expect(upstreamForm.get("model")).toBe("whisper-1");
    expect(upstreamForm.get("response_format")).toBe("json");
    expect(upstreamForm.get("language")).toBe("en");
    const file = upstreamForm.get("file") as File;
    expect(file.name).toBe("audio.webm");
    expect(file.type).toBe("audio/webm");
    expect(file.size).toBe(3);
  });

  it("does not apply the JSON body limit to transcription audio", async () => {
    const transcriptionFetch = (async () =>
      new Response(JSON.stringify({ text: "large clip" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      })) as typeof fetch;
    const { app } = await createTestApp({ transcriptionFetch });
    const headers = {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    };

    await app.request("/api/v1/settings/assistant", {
      method: "PUT",
      headers,
      body: JSON.stringify({
        transcription: {
          enabled: true,
          baseUrl: "https://stt.example/v1",
          model: "whisper-1",
        },
      }),
    });

    const response = await app.request("/api/v1/transcribe", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: formAudio(new Uint8Array(1_100_000), "audio/webm"),
    });
    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({
      data: { text: "large clip" },
    });
  });

  it("maps transcription endpoint failures and timeouts", async () => {
    const failing = (async () =>
      new Response("upstream exploded", { status: 503 })) as typeof fetch;
    const failingApp = await createTestApp({ transcriptionFetch: failing });
    const headers = {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    };
    await failingApp.app.request("/api/v1/settings/assistant", {
      method: "PUT",
      headers,
      body: JSON.stringify({
        transcription: {
          enabled: true,
          baseUrl: "https://stt.example/v1",
          model: "whisper-1",
        },
      }),
    });
    const failed = await failingApp.app.request("/api/v1/transcribe", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: formAudio(new Uint8Array([1]), "audio/webm"),
    });
    expect(failed.status).toBe(502);
    expect(await failed.json()).toMatchObject({
      error: { code: "transcription_failed", retryable: true },
    });

    const timeoutFetch = (async () => {
      throw new DOMException("timed out", "TimeoutError");
    }) as typeof fetch;
    const timeoutApp = await createTestApp({ transcriptionFetch: timeoutFetch });
    await timeoutApp.app.request("/api/v1/settings/assistant", {
      method: "PUT",
      headers,
      body: JSON.stringify({
        transcription: {
          enabled: true,
          baseUrl: "https://stt.example/v1",
          model: "whisper-1",
        },
      }),
    });
    const timedOut = await timeoutApp.app.request("/api/v1/transcribe", {
      method: "POST",
      headers: { Authorization: `Bearer ${token}` },
      body: formAudio(new Uint8Array([1]), "audio/webm"),
    });
    expect(timedOut.status).toBe(504);
    expect(await timedOut.json()).toMatchObject({
      error: { code: "transcription_timeout", retryable: true },
    });
  });

  it("stores a dedicated speech formatter without using Reply assistance", async () => {
    const { app } = await createTestApp();
    const headers = {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    };
    const initial = await app.request("/api/v1/settings/assistant", { headers });
    expect(await initial.json()).toMatchObject({
      data: {
        speech: {
          formatter: {
            enabled: false,
            baseUrl: "",
            model: "",
            hasApiKey: false,
            disableThinking: true,
            timeoutMs: 60_000,
          },
        },
      },
    });

    const saved = await app.request("/api/v1/settings/assistant", {
      method: "PUT",
      headers,
      body: JSON.stringify({
        reply: { enabled: false, model: "reply-model" },
        speech: {
          formatter: {
            baseUrl: "https://formatter.example/v1",
            model: "formatter-model",
            apiKey: "formatter-key",
            disableThinking: true,
            timeoutMs: 20_000,
          },
        },
      }),
    });
    expect(saved.status).toBe(200);
    const savedBody = (await saved.json()) as {
      data: { speech: { formatter: Record<string, unknown> } };
    };
    expect(savedBody.data.speech.formatter).toMatchObject({
      enabled: true,
      baseUrl: "https://formatter.example/v1",
      model: "formatter-model",
      hasApiKey: true,
      disableThinking: true,
      timeoutMs: 20_000,
    });
    expect(savedBody.data.speech.formatter).not.toHaveProperty("source");
    expect(JSON.stringify(savedBody)).not.toContain("formatter-key");

    const cleared = await app.request("/api/v1/settings/assistant", {
      method: "PUT",
      headers,
      body: JSON.stringify({ speech: { formatter: null } }),
    });
    expect(cleared.status).toBe(200);
    expect(await cleared.json()).toMatchObject({
      data: {
        speech: {
          formatter: {
            enabled: false,
            baseUrl: "",
            model: "",
            hasApiKey: false,
          },
        },
      },
    });
  });

  it("synthesizes speech through the configured endpoint", async () => {
    let captured: { url: string; init: RequestInit | undefined } | undefined;
    const speechFetch = (async (
      input: RequestInfo | URL,
      init?: RequestInit,
    ) => {
      captured = { url: String(input), init };
      return new Response(new Uint8Array([1, 2, 3]), {
        status: 200,
        headers: { "content-type": "audio/mpeg" },
      });
    }) as typeof fetch;
    const { app } = await createTestApp({ speechFetch });
    const headers = {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    };

    const disabled = await app.request("/api/v1/speech", {
      method: "POST",
      headers,
      body: JSON.stringify({ text: "hello" }),
    });
    expect(disabled.status).toBe(409);
    expect(await disabled.json()).toMatchObject({
      error: { code: "speech_disabled" },
    });

    const saved = await app.request("/api/v1/settings/assistant", {
      method: "PUT",
      headers,
      body: JSON.stringify({
        speech: {
          enabled: true,
          baseUrl: "https://tts.example/v1/",
          model: "kokoro",
          voice: "af_heart",
          apiKey: "tts-secret",
        },
      }),
    });
    expect(saved.status).toBe(200);

    const missing = await app.request("/api/v1/speech", {
      method: "POST",
      headers,
      body: JSON.stringify({ text: "" }),
    });
    expect(missing.status).toBe(400);

    const response = await app.request("/api/v1/speech", {
      method: "POST",
      headers,
      body: JSON.stringify({
        text: "## Intro\n\n```ts\nconst x = 1;\n```\n\nDone.",
      }),
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("audio/mpeg");
    expect(response.headers.get("cache-control")).toBe("no-store");
    expect(response.headers.get("x-oktoso-speech-code-skipped")).toBe("true");
    expect(
      new Uint8Array(await response.arrayBuffer()),
    ).toEqual(new Uint8Array([1, 2, 3]));

    expect(captured?.url).toBe("https://tts.example/v1/audio/speech");
    const upstreamHeaders = new Headers(captured?.init?.headers);
    expect(upstreamHeaders.get("authorization")).toBe("Bearer tts-secret");
    const payload = JSON.parse(String(captured?.init?.body)) as {
      input: string;
      model: string;
      voice: string;
      response_format: string;
      speed: number;
    };
    expect(payload.input).toContain("Intro");
    expect(payload.input).not.toContain("const x");
    expect(payload.model).toBe("kokoro");
    expect(payload.voice).toBe("af_heart");
    expect(payload.response_format).toBe("mp3");
    expect(payload.speed).toBe(1);
  });

  it("passes split voice-tag fallback requests to the speech stream", async () => {
    let calls = 0;
    const speechFetch = (async () => {
      calls += 1;
      return new Response("voice tags disabled", { status: 422 });
    }) as typeof fetch;
    const { app } = await createTestApp({ speechFetch });
    const headers = {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    };
    await app.request("/api/v1/settings/assistant", {
      method: "PUT",
      headers,
      body: JSON.stringify({
        speech: {
          enabled: true,
          baseUrl: "https://tts.example/v1",
          model: "kokoro",
          voice: "af_heart",
          summarize: false,
        },
      }),
    });
    const response = await app.request("/api/v1/speech/stream", {
      method: "POST",
      headers: { ...headers, "X-Oktoso-Speech-Voice-Tags": "split" },
      body: JSON.stringify({
        text: "请运行 npm install 命令。",
        summarize: false,
      }),
    });
    expect(response.status).toBe(422);
    expect(await response.json()).toMatchObject({
      error: { code: "speech_voice_tags_unsupported" },
    });
    expect(calls).toBe(1);
  });

  it("prepares spoken text and reuses it for synthesis", async () => {
    let engineCalls = 0;
    const speechFetch = (async () => {
      engineCalls += 1;
      return new Response(new Uint8Array([7, 8]), {
        status: 200,
        headers: { "content-type": "audio/mpeg" },
      });
    }) as typeof fetch;
    const { app } = await createTestApp({ speechFetch });
    const headers = {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    };

    await app.request("/api/v1/settings/assistant", {
      method: "PUT",
      headers,
      body: JSON.stringify({
        speech: {
          enabled: true,
          baseUrl: "https://tts.example/v1",
          model: "kokoro",
          voice: "af_heart",
          summarize: false,
        },
      }),
    });

    const response = await app.request("/api/v1/speech/prepare", {
      method: "POST",
      headers,
      body: JSON.stringify({
        text: "## Plan\n\n```sh\npnpm build\n```\n\nRun `pnpm test` and see https://example.com.",
      }),
    });
    expect(response.status).toBe(200);
    const body = (await response.json()) as {
      data: {
        id: string;
        text: string;
        characters: number;
        originalCharacters: number;
        summaryUsed: boolean;
        codeSkipped: boolean;
        truncated: boolean;
      };
    };
    expect(body.data).toMatchObject({
      summaryUsed: false,
      codeSkipped: true,
      truncated: false,
    });
    expect(body.data.id).toBeTruthy();
    expect(body.data.text).toContain("Run pnpm test");
    expect(body.data.text).toContain("https://example.com");
    expect(body.data.text).not.toContain("pnpm build");
    expect(body.data.originalCharacters).toBeGreaterThan(body.data.characters);
    expect(engineCalls).toBe(0);

    const audio = await app.request("/api/v1/speech", {
      method: "POST",
      headers,
      body: JSON.stringify({ preparedId: body.data.id }),
    });
    expect(audio.status).toBe(200);
    expect(new Uint8Array(await audio.arrayBuffer())).toEqual(
      new Uint8Array([7, 8]),
    );
    expect(engineCalls).toBe(1);
  });

  it("summarizes long speech through the reply model", async () => {
    let speechInput = "";
    let summaryPrompt = "";
    const speechFetch = (async (
      input: RequestInfo | URL,
      init?: RequestInit,
    ) => {
      const url = String(input);
      if (url.endsWith("/chat/completions")) {
        const body = JSON.parse(String(init?.body)) as {
          messages: Array<{ role?: string; content: string }>;
        };
        summaryPrompt =
          body.messages.find((message) => message.role === "user")?.content ??
          "";
        return new Response(
          JSON.stringify({
            choices: [{ message: { content: "The short spoken answer." } }],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (url.endsWith("/audio/speech")) {
        speechInput = (
          JSON.parse(String(init?.body)) as { input: string }
        ).input;
        return new Response(new Uint8Array([4, 5]), {
          status: 200,
          headers: { "content-type": "audio/mpeg" },
        });
      }
      throw new Error(`Unexpected URL ${url}`);
    }) as typeof fetch;
    const { app } = await createTestApp({ speechFetch });
    const headers = {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    };

    await app.request("/api/v1/settings/assistant", {
      method: "PUT",
      headers,
      body: JSON.stringify({
        speech: {
          enabled: true,
          baseUrl: "https://tts.example/v1",
          model: "kokoro",
          voice: "af_heart",
          summarize: true,
          formatter: {
            baseUrl: "https://summary.example/v1",
            model: "small-model",
          },
        },
      }),
    });

    const long = "A long reply that needs a summary. ".repeat(70);
    const response = await app.request("/api/v1/speech", {
      method: "POST",
      headers,
      body: JSON.stringify({ text: long }),
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("x-oktoso-speech-summary")).toBe("used");
    expect(summaryPrompt).toContain("Rewrite the assistant reply for listening.");
    expect(summaryPrompt).toContain("Preserve every factual detail");
    expect(summaryPrompt).toContain("A long reply that needs a summary.");
    expect(speechInput).toBe("The short spoken answer.");
  });

  it("allows the web client to request the microphone", async () => {
    const { app } = await createTestApp();
    const response = await app.request("/api/v1/health");
    expect(response.headers.get("permissions-policy")).toContain(
      "microphone=(self)",
    );
  });

  it("persists drafts across a JSON state reload", async () => {
    const root = await tempRoot();
    const filePath = join(root, "state.json");
    const firstStore = await JsonStateStore.open({ filePath });
    const first = await createTestApp({ store: firstStore });
    const ref = "desktop-opencode:ses_index";
    const path = `/api/v1/sessions/${encodeURIComponent(ref)}/draft`;
    const headers = {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    };

    const saved = await first.app.request(path, {
      method: "PUT",
      headers,
      body: JSON.stringify({ text: "survives a restart" }),
    });
    expect(saved.status).toBe(200);
    await firstStore.close();

    const reopened = await JsonStateStore.open({ filePath });
    const second = await createTestApp({ store: reopened });
    const loaded = await second.app.request(path, { headers });
    expect(loaded.status).toBe(200);
    expect(await loaded.json()).toMatchObject({
      data: { sessionRef: ref, text: "survives a restart" },
    });
    await reopened.close();
  });

  it("exposes options, creates sessions, sends prompts, and interrupts", async () => {
    const { app } = await createTestApp();
    const headers = {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    };

    const optionsResponse = await app.request(
      "/api/v1/providers/desktop-opencode/options",
      { headers },
    );
    expect(optionsResponse.status).toBe(200);
    expect(await optionsResponse.json()).toMatchObject({
      agents: [{ id: "build" }, { id: "plan" }],
      models: [
        {
          id: "commandcode/claude-sonnet",
          variants: [{ id: "max" }, { id: "high" }],
        },
      ],
    });

    const createResponse = await app.request("/api/v1/sessions", {
      method: "POST",
      headers,
      body: JSON.stringify({
        providerID: "desktop-opencode",
        title: "Adapter smoke test",
        directory: "/home/me/oktoso",
        agent: "build",
        model: "commandcode/claude-sonnet",
      }),
    });
    expect(createResponse.status).toBe(201);
    const created = (await createResponse.json()) as { ref: string; title: string };
    expect(created.title).toBe("Adapter smoke test");

    const sendResponse = await app.request(
      `/api/v1/sessions/${encodeURIComponent(created.ref)}/messages`,
      {
        method: "POST",
        headers,
        body: JSON.stringify({ text: "Reply with exactly OK." }),
      },
    );
    expect(sendResponse.status).toBe(202);
    expect(await sendResponse.json()).toMatchObject({ accepted: true });

    const messagesResponse = await app.request(
      `/api/v1/sessions/${encodeURIComponent(created.ref)}/messages?order=asc`,
      { headers },
    );
    const messages = (await messagesResponse.json()) as {
      data: Array<{ role: string; parts: unknown[] }>;
    };
    expect(messages.data.some((message) => message.role === "assistant")).toBe(true);

    const selectionResponse = await app.request(
      `/api/v1/sessions/${encodeURIComponent(created.ref)}/selection`,
      {
        method: "POST",
        headers,
        body: JSON.stringify({
          agent: "plan",
          model: "commandcode/claude-sonnet#high",
        }),
      },
    );
    expect(selectionResponse.status).toBe(200);
    expect(await selectionResponse.json()).toMatchObject({
      agent: "plan",
      model: "commandcode/claude-sonnet#high",
    });

    const emptySelection = await app.request(
      `/api/v1/sessions/${encodeURIComponent(created.ref)}/selection`,
      { method: "POST", headers, body: JSON.stringify({}) },
    );
    expect(emptySelection.status).toBe(400);

    const interruptResponse = await app.request(
      `/api/v1/sessions/${encodeURIComponent(created.ref)}/interrupt`,
      { method: "POST", headers },
    );
    expect(interruptResponse.status).toBe(204);

    const compactResponse = await app.request(
      `/api/v1/sessions/${encodeURIComponent(created.ref)}/compact`,
      { method: "POST", headers },
    );
    expect(compactResponse.status).toBe(204);
  });

  it("queues a prompt in the provider inbox and promotes or removes it", async () => {
    const { app } = await createTestApp();
    const headers = {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    };
    const path = `/api/v1/sessions/${encodeURIComponent("desktop-opencode:ses_auth")}`;

    const sendResponse = await app.request(`${path}/messages`, {
      method: "POST",
      headers,
      body: JSON.stringify({ text: "Queued follow-up", delivery: "queue" }),
    });
    expect(sendResponse.status).toBe(202);
    expect(await sendResponse.json()).toMatchObject({
      accepted: true,
      delivery: "queue",
    });

    const messagesResponse = await app.request(`${path}/messages?order=asc`, {
      headers,
    });
    const messages = (await messagesResponse.json()) as {
      data: Array<{ role: string; parts: Array<{ type: string; text?: string }> }>;
    };
    expect(
      messages.data.some((message) =>
        message.parts.some((part) => part.text === "Queued follow-up"),
      ),
    ).toBe(false);

    const inboxResponse = await app.request(`${path}/inbox`, { headers });
    expect(inboxResponse.status).toBe(200);
    const inbox = (await inboxResponse.json()) as {
      data: Array<{
        id: string;
        type: string;
        delivery: string;
        text: string;
      }>;
    };
    expect(inbox.data).toHaveLength(1);
    expect(inbox.data[0]).toMatchObject({
      type: "user",
      delivery: "queue",
      text: "Queued follow-up",
    });
    const itemID = inbox.data[0]!.id;

    const promoted = await app.request(`${path}/inbox/${itemID}`, {
      method: "PATCH",
      headers,
      body: JSON.stringify({ delivery: "steer" }),
    });
    expect(promoted.status).toBe(204);
    const afterPromote = (await (
      await app.request(`${path}/inbox`, { headers })
    ).json()) as { data: Array<{ delivery: string }> };
    expect(afterPromote.data[0]?.delivery).toBe("steer");

    const invalid = await app.request(`${path}/inbox/${itemID}`, {
      method: "PATCH",
      headers,
      body: JSON.stringify({ delivery: "later" }),
    });
    expect(invalid.status).toBe(400);

    const removed = await app.request(`${path}/inbox/${itemID}`, {
      method: "DELETE",
      headers,
    });
    expect(removed.status).toBe(204);
    const afterRemove = (await (
      await app.request(`${path}/inbox`, { headers })
    ).json()) as { data: unknown[] };
    expect(afterRemove.data).toEqual([]);
  });

  it("lists and resolves provider attention", async () => {
    const { app, eventBus, sessions } = await createTestApp();
    // Keep the unread fixture independent of earlier tests: the seeded
    // OpenCode sessions already have blocking permission/question attention.
    await sessions.create({
      providerID: "desktop-opencode",
      title: "Unread fixture session",
      directory: "/home/me/oktoso",
    });
    const headers = { Authorization: `Bearer ${token}` };

    const listResponse = await app.request("/api/v1/attention", { headers });
    expect(listResponse.status).toBe(200);
    const page = (await listResponse.json()) as {
      data: Array<{ id: string; type: string; sessionRef: string; fields?: unknown[] }>;
    };
    const permission = page.data.find((item) => item.type === "permission");
    const question = page.data.find((item) => item.type === "question");
    const unread = page.data.find((item) => item.type === "unread");
    expect(permission).toBeDefined();
    expect(question).toBeDefined();
    expect(unread).toBeDefined();
    expect(page.data.some((item) => item.type === "error")).toBe(true);
    const created = eventBus
      .replay(0)
      .events.filter((event) => event.type === "attention.created");
    expect(created.some((event) => event.attentionID === permission!.id)).toBe(true);
    expect(created.some((event) => event.attentionID === question!.id)).toBe(true);

    const sessionList = await app.request("/api/v1/sessions", { headers });
    expect(sessionList.status).toBe(200);
    const sessionPage = (await sessionList.json()) as {
      data: Array<{ ref: string; attention?: { type: string; priority: string } }>;
    };
    expect(
      sessionPage.data.find((session) => session.ref === question!.sessionRef)
        ?.attention,
    ).toEqual({ type: "question", priority: "blocking" });
    const oneSession = await app.request(
      `/api/v1/sessions/${encodeURIComponent(question!.sessionRef)}`,
      { headers },
    );
    expect(
      ((await oneSession.json()) as { attention?: { type: string } }).attention,
    ).toMatchObject({ type: "question" });

    const permissionResponse = await app.request(
      `/api/v1/attention/${encodeURIComponent(permission!.id)}/actions/approve_once`,
      { method: "POST", headers, body: JSON.stringify({}) },
    );
    expect(permissionResponse.status).toBe(204);
    expect(
      eventBus
        .replay(0)
        .events.some(
          (event) =>
            event.type === "attention.resolved" &&
            event.attentionID === permission!.id,
        ),
    ).toBe(true);

    const answerResponse = await app.request(
      `/api/v1/attention/${encodeURIComponent(question!.id)}/actions/answer`,
      {
        method: "POST",
        headers,
        body: JSON.stringify({ fields: { model: "claude-sonnet", remember: true } }),
      },
    );
    expect(answerResponse.status).toBe(204);
    expect(
      eventBus
        .replay(0)
        .events.some(
          (event) =>
            event.type === "attention.resolved" &&
            event.attentionID === question!.id,
        ),
    ).toBe(true);

    const unreadResponse = await app.request(
      `/api/v1/attention/${encodeURIComponent(unread!.id)}/actions/mark_read`,
      { method: "POST", headers, body: JSON.stringify({}) },
    );
    expect(unreadResponse.status).toBe(204);

    const after = await app.request("/api/v1/attention", { headers });
    const afterPage = (await after.json()) as { data: Array<{ id: string }> };
    expect(afterPage.data.some((item) => item.id === permission!.id)).toBe(false);
    expect(afterPage.data.some((item) => item.id === question!.id)).toBe(false);
    expect(afterPage.data.some((item) => item.id === unread!.id)).toBe(false);
  });

  it("routes a free-form message on a pending provider form through its form reply", async () => {
    const { app } = await createTestApp();
    const headers = {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    };
    const path = "/api/v1/sessions/desktop-opencode%3Ases_index";

    const before = (await (
      await app.request(`${path}/messages?order=asc`, { headers })
    ).json()) as { data: unknown[] };
    const attentionBefore = (await (
      await app.request(`${path}/question`, { headers })
    ).json()) as {
      data: { questions: Array<{ id: string }>; attentionID?: string } | null;
    };
    expect(attentionBefore.data).toMatchObject({
      attentionID: "desktop-opencode:form:ses_index:frm_1",
    });

    const response = await app.request(`${path}/messages`, {
      method: "POST",
      headers,
      body: JSON.stringify({ text: "Use the free-form answer." }),
    });
    expect(response.status).toBe(202);
    expect(await response.json()).toMatchObject({ accepted: true });

    // The provider form reply resolves the attention item and never appends a
    // queued chat prompt to the transcript.
    const questions = await app.request(
      "/api/v1/attention?type=question&sessionRef=desktop-opencode%3Ases_index",
      { headers },
    );
    expect(await questions.json()).toEqual({ data: [] });
    const after = (await (
      await app.request(`${path}/messages?order=asc`, { headers })
    ).json()) as { data: unknown[] };
    expect(after.data).toEqual(before.data);
  });

  it("drops cached sessions when the provider no longer reports them", async () => {
    const { sessions, fake } = await createTestApp();
    const created = await sessions.create({
      providerID: "desktop-opencode",
      title: "Ephemeral provider session",
      directory: "/home/me/oktoso",
    });
    expect(
      (await sessions.list({ limit: 200 })).data.some(
        (session) => session.ref === created.ref,
      ),
    ).toBe(true);

    const deleteResponse = await fetch(
      `${fake.url}/api/session/${encodeURIComponent(created.nativeID)}`,
      { method: "DELETE" },
    );
    expect(deleteResponse.status).toBe(204);
    await sessions.refresh();

    expect(
      (await sessions.list({ limit: 200 })).data.some(
        (session) => session.ref === created.ref,
      ),
    ).toBe(false);
  });

  it("opens an authenticated SSE stream and replay", async () => {
    const { app, eventBus } = await createTestApp();
    const response = await app.request("/api/v1/events?after=0&heartbeat=60000", {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("text/event-stream");
    const reader = response.body?.getReader();
    expect(reader).toBeDefined();
    const first = await reader!.read();
    expect(new TextDecoder().decode(first.value)).toContain("retry: 3000");
    await eventBus.publish("provider.status", { id: "desktop-opencode" });
    const next = await reader!.read();
    expect(new TextDecoder().decode(next.value)).toContain("provider.status");
    await reader!.cancel();
  });

  it("rejects a heartbeat outside the supported range", async () => {
    const { app } = await createTestApp();
    const response = await app.request("/api/v1/events?after=0&heartbeat=1000", {
      headers: { Authorization: `Bearer ${token}` },
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({
      error: { code: "invalid_request" },
    });
  });
  it("accepts a batch answer covering every pending question", async () => {
    const { app } = await createTestApp();
    const headers = {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    };

    const questionResponse = await app.request(
      "/api/v1/sessions/desktop-opencode%3Ases_index/question",
      { headers },
    );
    const questionBody = (await questionResponse.json()) as {
      data: {
        messageId: string;
        revision: string;
        questions: Array<{ id: string }>;
      };
    };
    const prompt = questionBody.data;
    const response = await app.request(
      "/api/v1/sessions/desktop-opencode%3Ases_index/messages",
      {
        method: "POST",
        headers,
        body: JSON.stringify({
          text: "1. Claude Sonnet\n2. Yes",
          answers: prompt.questions.map((question) => ({
            questionId: question.id,
            messageId: prompt.messageId,
            revision: prompt.revision,
            source: "text",
          })),
        }),
      },
    );
    expect(response.status).toBe(202);
    expect(await response.json()).toMatchObject({ accepted: true });
  });

});

describe("chat attachments and branches", () => {
  it("uploads an attachment, sends it, and removes the staged copy", async () => {
    const { app, attachments } = await createTestApp();
    const auth = { Authorization: `Bearer ${token}` };

    const uploaded = await app.request("/api/v1/attachments", {
      method: "POST",
      headers: auth,
      body: formFile("notes.txt", "the secret word is ORANGE", "text/plain"),
    });
    expect(uploaded.status).toBe(201);
    const attachment = (await uploaded.json()) as {
      data: { id: string; name: string; mimeType: string; size: number };
    };
    expect(attachment.data).toMatchObject({
      name: "notes.txt",
      mimeType: "text/plain",
      size: "the secret word is ORANGE".length,
    });

    const sent = await app.request(
      "/api/v1/sessions/desktop-opencode%3Ases_auth/messages",
      {
        method: "POST",
        headers: { ...auth, "Content-Type": "application/json" },
        body: JSON.stringify({
          text: "Read the attached notes.",
          attachments: [attachment.data.id],
        }),
      },
    );
    expect(sent.status).toBe(202);

    const page = await app.request(
      "/api/v1/sessions/desktop-opencode%3Ases_auth/messages?order=asc&limit=20",
      { headers: auth },
    );
    const payload = (await page.json()) as {
      data: Array<{ role: string; parts: Array<Record<string, unknown>> }>;
    };
    const user = payload.data
      .filter((message) => message.role === "user")
      .at(-1);
    expect(user?.parts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: "text", text: "Read the attached notes." }),
        expect.objectContaining({
          type: "file",
          name: "notes.txt",
          mimeType: "text/plain",
          url: expect.stringMatching(/^data:text\/plain;base64,/),
        }),
      ]),
    );

    await expect(attachments.read(attachment.data.id)).rejects.toMatchObject({
      status: 404,
    });
  });

  it("rejects unsupported attachment types and sends supported ones", async () => {
    const { app, sessions, attachments } = await createTestApp({ openwebui: true });
    await sessions.refresh();
    const auth = { Authorization: `Bearer ${token}` };

    const unsupported = await app.request("/api/v1/attachments", {
      method: "POST",
      headers: auth,
      body: formFile("tool.bin", "nope", "application/x-msdownload"),
    });
    expect(unsupported.status).toBe(400);

    const uploaded = await app.request("/api/v1/attachments", {
      method: "POST",
      headers: auth,
      body: formFile("notes.txt", "hello", "text/plain"),
    });
    const attachment = (await uploaded.json()) as { data: { id: string } };

    const sent = await app.request(
      "/api/v1/sessions/fake-openwebui%3Achat_fake_openwebui/messages",
      {
        method: "POST",
        headers: { ...auth, "Content-Type": "application/json" },
        body: JSON.stringify({
          text: "Try an attachment",
          attachments: [attachment.data.id],
        }),
      },
    );
    expect(sent.status).toBe(202);

    const page = await app.request(
      "/api/v1/sessions/fake-openwebui%3Achat_fake_openwebui/messages?order=asc&limit=100",
      { headers: auth },
    );
    const payload = (await page.json()) as {
      data: Array<{ role: string; parts: Array<Record<string, unknown>> }>;
    };
    const user = payload.data.filter((message) => message.role === "user").at(-1);
    expect(user?.parts).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: "text", text: "Try an attachment" }),
        expect.objectContaining({
          type: "file",
          name: "notes.txt",
          mimeType: "text/plain",
        }),
      ]),
    );

    await expect(attachments.read(attachment.data.id)).rejects.toMatchObject({
      status: 404,
    });
  });

  it("lists and switches Open WebUI in-chat branches", async () => {
    const { app, sessions } = await createTestApp({ openwebui: true });
    await sessions.refresh();
    const headers = { Authorization: `Bearer ${token}` };
    const ref = "fake-openwebui:chat_fake_branches";
    const path = `/api/v1/sessions/${encodeURIComponent(ref)}`;

    const initial = await app.request(`${path}/branches`, { headers });
    expect(initial.status).toBe(200);
    expect(await initial.json()).toMatchObject({
      data: [
        {
          messageId: "branch-assistant-2",
          role: "assistant",
          siblingIds: ["branch-assistant-1", "branch-assistant-2"],
          index: 1,
          count: 2,
        },
      ],
    });

    const switched = await app.request(`${path}/branches`, {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({ siblingId: "branch-assistant-1" }),
    });
    expect(switched.status).toBe(200);

    const messages = await app.request(`${path}/messages?order=asc`, { headers });
    const payload = (await messages.json()) as {
      data: Array<{ id: string }>;
    };
    const ids = payload.data.map((message) => message.id);
    expect(ids).toContain("branch-answer-1");
    expect(ids).not.toContain("branch-answer-2");

    const after = await app.request(`${path}/branches`, { headers });
    expect(await after.json()).toMatchObject({
      data: [
        {
          messageId: "branch-assistant-1",
          index: 0,
          count: 2,
        },
      ],
    });
  });

  it("retries an Open WebUI assistant as a new sibling", async () => {
    const { app, sessions } = await createTestApp({ openwebui: true });
    await sessions.refresh();
    const headers = { Authorization: `Bearer ${token}` };
    const path =
      "/api/v1/sessions/fake-openwebui%3Achat_fake_branches";

    const preview = await app.request(
      `${path}/retry/preview?messageId=branch-assistant-2`,
      { headers },
    );
    expect(preview.status).toBe(200);
    expect(await preview.json()).toEqual({
      preservesHistory: true,
      model: "fake-model",
    });

    const retried = await app.request(`${path}/retry`, {
      method: "POST",
      headers: { ...headers, "Content-Type": "application/json" },
      body: JSON.stringify({ messageId: "branch-assistant-2" }),
    });
    expect(retried.status).toBe(202);
    expect(await retried.json()).toMatchObject({ accepted: true });

    const branches = await app.request(`${path}/branches`, { headers });
    expect(await branches.json()).toMatchObject({
      data: [{ index: 2, count: 3 }],
    });
  });

  it("previews an OpenCode retry rewrite and blocks changed files", async () => {
    const { app, sessions } = await createTestApp();
    await sessions.refresh();
    const headers = { Authorization: `Bearer ${token}` };

    const allowed = await app.request(
      "/api/v1/sessions/desktop-opencode%3Ases_rust/retry/preview?messageId=msg_rust_error",
      { headers },
    );
    expect(allowed.status).toBe(200);
    expect(await allowed.json()).toEqual({
      preservesHistory: false,
      model: "commandcode/claude-sonnet",
    });

    const blocked = await app.request(
      "/api/v1/sessions/desktop-opencode%3Ases_auth/retry/preview?messageId=msg_auth_answer",
      { headers },
    );
    expect(blocked.status).toBe(200);
    expect(await blocked.json()).toMatchObject({
      preservesHistory: false,
      blocked: {
        message: /1 changed file/,
        files: [{ path: "src/auth.ts", status: "modified" }],
      },
    });

    const missing = await app.request(
      "/api/v1/sessions/desktop-opencode%3Ases_rust/retry/preview",
      { headers },
    );
    expect(missing.status).toBe(400);
  });

  it("forks an OpenCode session before a message", async () => {
    const { app } = await createTestApp();
    const headers = { Authorization: `Bearer ${token}` };

    const forked = await app.request(
      "/api/v1/sessions/desktop-opencode%3Ases_auth/fork",
      {
        method: "POST",
        headers: { ...headers, "Content-Type": "application/json" },
        body: JSON.stringify({ before: "msg_auth_answer" }),
      },
    );
    expect(forked.status).toBe(200);
    const payload = (await forked.json()) as {
      data: { ref: string; forkRef?: string; title: string };
    };
    expect(payload.data).toMatchObject({
      forkRef: "desktop-opencode:ses_auth",
      title: "Fix auth race in gateway (fork)",
    });

    const page = await app.request(
      `/api/v1/sessions/${encodeURIComponent(payload.data.ref)}/messages?order=asc`,
      { headers },
    );
    const messages = (await page.json()) as { data: Array<{ id: string }> };
    expect(messages.data.map((message) => message.id)).toEqual([
      "msg_auth_user",
      "msg_auth_reasoning",
    ]);

    const noBranches = await app.request(
      "/api/v1/sessions/desktop-opencode%3Ases_auth/branches",
      { headers },
    );
    expect(await noBranches.json()).toEqual({ data: [] });
  });

  it("rejects forking for a provider without fork support", async () => {
    const { app, sessions } = await createTestApp({ openwebui: true });
    await sessions.refresh();
    const response = await app.request(
      "/api/v1/sessions/fake-openwebui%3Achat_fake_openwebui/fork",
      {
        method: "POST",
        headers: {
          Authorization: `Bearer ${token}`,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({}),
      },
    );
    expect(response.status).toBe(501);
  });
});

describe("notification routes", () => {
  const auth = { Authorization: `Bearer ${token}` };
  const jsonHeaders = { ...auth, "Content-Type": "application/json" };

  it("requires auth", async () => {
    const { app } = await createTestApp();

    expect((await app.request("/api/v1/notifications")).status).toBe(401);
  });

  it("returns settings and the public application server key", async () => {
    const { app } = await createTestApp();

    const response = await app.request("/api/v1/notifications", {
      headers: auth,
    });
    const body = (await response.json()) as {
      data: {
        enabled: boolean;
        applicationServerKey?: string;
        channels: Array<{ kind: string; configured: boolean }>;
      };
    };

    expect(response.status).toBe(200);
    expect(body.data.enabled).toBe(false);
    expect(body.data.applicationServerKey).toBe("test-application-server-key");
    // The channel mirrors the global toggle: it is configured, but not on.
    expect(body.data.channels).toContainEqual({
      kind: "webpush",
      enabled: false,
      configured: true,
    });
  });

  it("registers and removes a subscription without leaking transport secrets", async () => {
    const { app } = await createTestApp();

    const created = await app.request("/api/v1/notifications/subscriptions", {
      method: "POST",
      headers: jsonHeaders,
      body: JSON.stringify({
        deviceID: "phone-1",
        label: "Pixel",
        endpoint: "https://push.example.com/one",
        keys: { p256dh: "public-key", auth: "auth-secret" },
      }),
    });
    const body = (await created.json()) as {
      data: Record<string, unknown>;
    };

    expect(created.status).toBe(201);
    expect(body.data).toMatchObject({ deviceID: "phone-1", label: "Pixel" });
    expect(body.data).not.toHaveProperty("endpoint");
    expect(body.data).not.toHaveProperty("keys");

    const removed = await app.request(
      `/api/v1/notifications/subscriptions/${String(body.data.id)}`,
      { method: "DELETE", headers: auth },
    );
    expect(removed.status).toBe(204);

    const missing = await app.request(
      `/api/v1/notifications/subscriptions/${String(body.data.id)}`,
      { method: "DELETE", headers: auth },
    );
    expect(missing.status).toBe(404);
  });

  it("updates routing and rejects overlapping rules", async () => {
    const { app } = await createTestApp();

    const updated = await app.request("/api/v1/notifications", {
      method: "PUT",
      headers: jsonHeaders,
      body: JSON.stringify({
        enabled: true,
        routing: {
          quietHours: {
            enabled: true,
            start: "22:00",
            end: "07:00",
            timezone: "UTC",
          },
        },
      }),
    });
    const body = (await updated.json()) as {
      data: { enabled: boolean; routing: { quietHours: { enabled: boolean } } };
    };

    expect(updated.status).toBe(200);
    expect(body.data.enabled).toBe(true);
    expect(body.data.routing.quietHours.enabled).toBe(true);

    const invalid = await app.request("/api/v1/notifications", {
      method: "PUT",
      headers: jsonHeaders,
      body: JSON.stringify({
        routing: { immediate: ["question"], digest: ["question"] },
      }),
    });
    expect(invalid.status).toBe(400);
  });

  it("sends a test notification and returns the delivery counts", async () => {
    const { app } = await createTestApp();

    const response = await app.request("/api/v1/notifications/test", {
      method: "POST",
      headers: auth,
    });

    expect(response.status).toBe(200);
    expect((await response.json()) as unknown).toEqual({
      data: { attempted: 1, delivered: 1, failed: 0 },
    });
  });

  it("lists the delivery log newest first", async () => {
    const { app } = await createTestApp();

    await app.request("/api/v1/notifications/test", {
      method: "POST",
      headers: auth,
    });

    const response = await app.request(
      "/api/v1/notifications/deliveries?limit=10",
      { headers: auth },
    );
    const body = (await response.json()) as { data: Array<{ status: string }> };

    expect(response.status).toBe(200);
    expect(body.data).toHaveLength(1);
    expect(body.data[0]).toMatchObject({ status: "sent" });
  });
});

describe("automation routes", () => {
  const auth = { Authorization: `Bearer ${token}` };
  const jsonHeaders = { ...auth, "Content-Type": "application/json" };

  it("returns the automation view and toggles pause", async () => {
    const { app } = await createTestApp();

    const view = await app.request("/api/v1/automation", { headers: auth });
    const body = (await view.json()) as {
      data: { enabled: boolean; paused: boolean; watchers: Array<{ id: string }> };
    };
    expect(view.status).toBe(200);
    expect(body.data.enabled).toBe(true);
    expect(body.data.paused).toBe(false);
    expect(body.data.watchers[0]?.id).toBe("w1");

    const paused = await app.request("/api/v1/automation", {
      method: "PUT",
      headers: jsonHeaders,
      body: JSON.stringify({ paused: true }),
    });
    expect(
      ((await paused.json()) as { data: { paused: boolean } }).data.paused,
    ).toBe(true);

    const resumed = await app.request("/api/v1/automation", {
      method: "PUT",
      headers: jsonHeaders,
      body: JSON.stringify({ paused: false }),
    });
    expect(
      ((await resumed.json()) as { data: { paused: boolean } }).data.paused,
    ).toBe(false);
  });

  it("revokes a remembered shape", async () => {
    const { app, store } = await createTestApp();
    await store.update((state) => {
      state.automationAllowedShapes.push({
        id: "shape_1",
        watcherID: "w1",
        kind: "boolean",
        choices: ["No", "Yes"],
        choice: "yes",
        label: "Yes",
        createdAt: 1,
        uses: 0,
      });
    });

    const removed = await app.request("/api/v1/automation/shapes/shape_1", {
      method: "DELETE",
      headers: auth,
    });
    expect(removed.status).toBe(204);

    const missing = await app.request("/api/v1/automation/shapes/shape_1", {
      method: "DELETE",
      headers: auth,
    });
    expect(missing.status).toBe(404);
  });

  it("escalates an attention item and lets a human deny it", async () => {
    const { app, eventBus, automation } = await createTestApp();
    const item = {
      id: "att_route_1",
      sessionRef: "desktop-opencode:ses_auth",
      type: "question",
      priority: "blocking",
      title: "Approve the change?",
      summary: "Proceed?",
      createdAt: Date.now(),
      actions: [],
    };
    await eventBus.publish("attention.created", item, {
      sessionRef: item.sessionRef,
      attentionID: item.id,
    });
    await automation.whenIdle();

    const approvals = await app.request("/api/v1/automation/approvals", {
      headers: auth,
    });
    const body = (await approvals.json()) as {
      data: Array<{ id: string; attentionID: string }>;
    };
    expect(body.data).toHaveLength(1);
    expect(body.data[0]?.attentionID).toBe("att_route_1");

    const deny = await app.request(
      `/api/v1/automation/approvals/${body.data[0]!.id}/deny`,
      { method: "POST", headers: auth },
    );
    expect(deny.status).toBe(204);

    const after = await app.request("/api/v1/automation/approvals", {
      headers: auth,
    });
    expect(((await after.json()) as { data: unknown[] }).data).toHaveLength(0);

    const runs = await app.request("/api/v1/automation/runs", {
      headers: auth,
    });
    const runBody = (await runs.json()) as {
      data: Array<{ decision: string; reason: string }>;
    };
    expect(runBody.data[0]).toMatchObject({
      decision: "skipped",
      reason: "denied",
    });
  });
});

describe("shell routes", () => {
  it("lists running shells with links and pages their output", async () => {
    const { app } = await createTestApp();
    const headers = { Authorization: `Bearer ${token}` };

    const response = await app.request("/api/v1/shells", { headers });
    expect(response.status).toBe(200);
    const page = (await response.json()) as {
      data: Array<{
        id: string;
        command: string;
        sessionRef?: string;
        sessionTitle?: string;
        urls?: string[];
        ports?: number[];
      }>;
    };
    const shell = page.data.find((entry) => entry.command === "pnpm dev");
    expect(shell).toMatchObject({
      id: "desktop-opencode:sh_fake_dev",
      sessionRef: "desktop-opencode:ses_index",
      sessionTitle: "Refactor session index",
      urls: ["http://localhost:5173/", "http://192.0.2.10:5173/"],
      ports: [5173],
    });

    const output = await app.request(
      `/api/v1/shells/${encodeURIComponent("desktop-opencode:sh_fake_dev")}/output?sessionRef=${encodeURIComponent("desktop-opencode:ses_index")}&limit=200`,
      { headers },
    );
    expect(output.status).toBe(200);
    const body = (await output.json()) as { output: string; size: number };
    expect(body.output).toContain("http://localhost:5173/");
    expect(body.size).toBeGreaterThan(0);
  });
});

describe("hub app session delete", () => {
  it("deletes a session and returns 404 afterwards", async () => {
    const { app } = await createTestApp();
    const headers = { Authorization: `Bearer ${token}` };
    const ref = encodeURIComponent("desktop-opencode:ses_auth");

    const deleted = await app.request(`/api/v1/sessions/${ref}`, {
      method: "DELETE",
      headers,
    });
    expect(deleted.status).toBe(204);

    const missing = await app.request(`/api/v1/sessions/${ref}`, { headers });
    expect(missing.status).toBe(404);
  });
});

describe("hub app session archive", () => {
  it("hides a session unless archived rows are requested", async () => {
    const { app } = await createTestApp();
    const headers = {
      Authorization: `Bearer ${token}`,
      "Content-Type": "application/json",
    };
    const ref = encodeURIComponent("desktop-opencode:ses_index");

    const archived = await app.request(`/api/v1/sessions/${ref}`, {
      method: "PATCH",
      headers,
      body: JSON.stringify({ archived: true }),
    });
    expect(archived.status).toBe(200);
    expect((await archived.json()) as { archived?: boolean }).toMatchObject({
      archived: true,
    });

    const hidden = await app.request("/api/v1/sessions?limit=200", { headers });
    expect(
      ((await hidden.json()) as { data: Array<{ ref: string }> }).data.some(
        (row) => row.ref === "desktop-opencode:ses_index",
      ),
    ).toBe(false);

    const included = await app.request(
      "/api/v1/sessions?limit=200&includeArchived=true",
      { headers },
    );
    expect(
      ((await included.json()) as { data: Array<{ ref: string }> }).data.some(
        (row) => row.ref === "desktop-opencode:ses_index",
      ),
    ).toBe(true);

    const restored = await app.request(`/api/v1/sessions/${ref}`, {
      method: "PATCH",
      headers,
      body: JSON.stringify({ archived: false }),
    });
    expect(restored.status).toBe(200);
    expect(
      ((await restored.json()) as { archived?: boolean }).archived,
    ).toBeUndefined();
  });
});
