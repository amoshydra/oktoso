import { spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { appendFile } from "node:fs/promises";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { serve } from "@hono/node-server";
import { JsonStateStore } from "@amoshydra/oktoso-storage";
import type { ProviderRunStore } from "@amoshydra/oktoso-providers";
import { parseArgs, usage, type CliOptions } from "./cli/args";
import {
  formatHubStatus,
  isPortOpen,
  probeHub,
} from "./cli/hub-status";
import {
  DEFAULT_LOG_MAX_BYTES,
  RotatingFileSink,
  resolveLogDir,
} from "./cli/log-file";
import {
  buildPairingPanel,
  formatExpiry,
  isLoopbackUrl,
  pairingUrl,
  primaryPairingUrl,
} from "./cli/pairing-panel";
import { createTheme } from "./cli/terminal";
import { runMcpCommand } from "./cli/mcp-command";
import { runAutomationCommand } from "./cli/automation-command";
import { runBackupCommand } from "./cli/backup-command";
import { runTemplateCommand } from "./cli/template-command";
import { TerminalUi } from "./cli/tui";
import type { PairingLinkInfo, UiSnapshot } from "./cli/types";
import {
  hubBaseUrls,
  pairingCommandLine,
  pairingRequestUrl,
  webUrl,
} from "./cli/urls";
import { createLogger, type LogLevel, type LogRecord } from "./lib/logger";
import { registerSecrets } from "./lib/redact";
import { ensureConfig } from "./config/bootstrap";
import { loadConfig, loadHubTarget, loadPairingConfig } from "./config/load";
import { defaultConfigPath, resolveConfigPath } from "./config/paths";
import type {
  HubConfig,
  HubPairingConfig,
  HubTarget,
} from "./config/schema";
import { AuthService } from "./auth/service";
import { EventBus } from "./services/event-bus";
import { ProviderRegistry } from "./services/provider-registry";
import { ProviderAdminService } from "./services/provider-admin";
import { SessionService } from "./services/session-service";
import { ProviderEventService } from "./services/provider-events";
import { AttentionService } from "./services/attention-service";
import { DraftService } from "./services/draft-service";
import { AttachmentStore } from "./services/attachment-store";
import { AssistantSettingsService } from "./services/assistant-settings";
import { createSecretBox } from "./lib/secret-box";
import { McpTokenService } from "./mcp/tokens";
import { ReplyService } from "./services/reply-service";
import { ReplyFeedbackStore } from "./services/reply-feedback-store";
import { TranscriptionService } from "./services/transcription-service";
import { SpeechService } from "./services/speech-service";
import { QuestionService } from "./services/question-service";
import { NotificationService } from "./services/notification-service";
import { TranscriptCacheService } from "./services/transcript-cache";
import { SearchIndexService } from "./services/search-index";
import { SearchService } from "./services/search-service";
import { SearchBackfillService } from "./services/search-backfill";
import { LocalDataService } from "./services/local-data";
import { AutomationService } from "./services/automation-service";
import { IdempotencyService } from "./services/idempotency";
import { SessionActions } from "./services/session-actions";
import { HandoffService } from "./services/handoff-service";
import { AssistantService } from "./services/assistant-service";
import { WebPushTransport } from "./services/web-push-transport";
import { loadOrCreateVapidKeys } from "./services/vapid";
import { createApp } from "./app";
import { watchPairingCommands } from "./lib/pairing-prompt";
import { VERSION } from "./version";

function openExternal(url: string): boolean {
  const command =
    process.platform === "darwin"
      ? "open"
      : process.platform === "win32"
        ? "cmd"
        : "xdg-open";
  const args =
    process.platform === "win32" ? ["/c", "start", "", url] : [url];

  try {
    const child = spawn(command, args, {
      detached: true,
      stdio: "ignore",
    });
    child.on("error", () => undefined);
    child.unref();
    return true;
  } catch {
    return false;
  }
}

function printPairingPanel(
  config: Pick<HubConfig, "host" | "port">,
  pairing: PairingLinkInfo,
  options: {
    urls?: string[];
    firstRun?: boolean;
    interactive?: boolean;
    canPrompt?: boolean;
    color?: boolean;
  } = {},
): void {
  const urls = options.urls ?? hubBaseUrls(config);
  const color =
    options.color ?? Boolean(process.stdout.isTTY && !process.env.NO_COLOR);

  if (!process.stdout.isTTY) {
    const base = primaryPairingUrl(urls);
    const link = base
      ? pairingUrl(base, pairing.code)
      : "(no server URLs)";
    console.log(
      `Pairing link (expires ${formatExpiry(pairing.expiresAt)}): ${link}`,
    );
    console.log("Run the pairing command again for another link.");
    return;
  }

  const columns =
    process.stdout.columns && process.stdout.columns > 0
      ? process.stdout.columns
      : 80;
  const width = Math.min(columns, 64);
  const panel = buildPairingPanel({
    pairing,
    urls,
    theme: createTheme(color),
    width,
    hint: options.canPrompt
      ? "Press p in the hub terminal for another link."
      : "Run this command again for another link.",
  });

  console.log("");
  if (options.firstRun) {
    console.log("  First run: pair this browser or device.");
    console.log("");
  } else if (options.interactive) {
    console.log("  New pairing link.");
    console.log("");
  }
  for (const line of panel) console.log(`  ${line}`);
  console.log("");

  if (urls.length === 0) {
    console.log("  (no server URLs)");
    console.log("");
  } else if (urls.every((url) => isLoopbackUrl(url))) {
    console.log(
      "  The hub is bound to a loopback address. Bind 0.0.0.0 or pass --url to pair another device.",
    );
    console.log("");
  }
}

async function waitForListen(
  server: ReturnType<typeof serve>,
): Promise<void> {
  if (server.listening) return;
  await new Promise<void>((resolve, reject) => {
    server.once("listening", resolve);
    server.once("error", reject);
  });
}

async function fetchPairing(
  config: HubPairingConfig,
): Promise<PairingLinkInfo> {
  const endpoint = pairingRequestUrl(config);
  let response: Response;
  try {
    response = await fetch(`${endpoint}/api/v1/auth/pair`, {
      method: "POST",
      headers: { Authorization: `Bearer ${config.token}` },
      signal: AbortSignal.timeout(5_000),
    });
  } catch {
    throw new Error(
      `Hub is not reachable at ${endpoint}. Start the hub, then run this command again.`,
    );
  }

  if (!response.ok) {
    if (response.status === 401) {
      throw new Error(
        "Hub rejected the owner token. Run this command with the same config as the running hub.",
      );
    }
    throw new Error(`Hub returned HTTP ${response.status}`);
  }

  return (await response.json()) as PairingLinkInfo;
}

async function requestPairing(
  config: HubPairingConfig,
  override?: string,
  color = Boolean(process.stdout.isTTY && !process.env.NO_COLOR),
  options: {
    interactive?: boolean;
    version?: string;
    configPath?: string;
  } = {},
): Promise<void> {
  if (override) {
    const parsed = new URL(override);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      throw new Error("--url must be an http or https URL");
    }
  }

  const urls = override
    ? [override.replace(/\/+$/, "")]
    : hubBaseUrls(config);
  const pairing = await fetchPairing(config);

  if (options.interactive) {
    let finish: (() => void) | undefined;
    const closed = new Promise<void>((resolve) => {
      finish = resolve;
    });
    const snapshot: UiSnapshot = {
      version: options.version ?? VERSION,
      host: config.host,
      port: config.port,
      urls,
      startedAt: Date.now(),
      storage: "remote",
      providers: [],
      sessions: 0,
      attention: 0,
      subscribers: 0,
      eventSeq: 0,
      requests: 0,
      errors: 0,
      hasWebRoot: false,
      webUrl: urls[0],
      pairCommand: pairingCommandLine({
        ...(options.configPath ? { configPath: options.configPath } : {}),
        ...(override ? { url: override } : {}),
      }),
    };
    const ui = new TerminalUi({
      version: snapshot.version,
      color,
      pairingOnly: true,
      onQuit: () => finish?.(),
      onPair: () => fetchPairing(config),
      onRefresh: () => undefined,
      onOpen: (url) => {
        if (!openExternal(url)) {
          ui.notify("Could not open a browser. Open the link manually.");
        }
      },
      snapshot: () => snapshot,
    });
    ui.showPairing(pairing);
    if (ui.start()) {
      await closed;
      return;
    }
  }

  printPairingPanel(
    config,
    pairing,
    override ? { urls, color } : { color },
  );
}

async function main(): Promise<void> {
  let options: CliOptions;
  try {
    options = parseArgs();
  } catch (error) {
    process.stderr.write(
      `${error instanceof Error ? error.message : String(error)}\n\n${usage(VERSION)}`,
    );
    process.exitCode = 1;
    return;
  }

  if (options.help) {
    process.stdout.write(usage(VERSION));
    return;
  }
  if (options.version) {
    process.stdout.write(`${VERSION}\n`);
    return;
  }

  // An explicit --config or HUB_CONFIG always wins. Otherwise prefer the
  // platform config and fall back to a legacy repo-local file, warning once.
  if (!options.explicitConfig) {
    const resolved = resolveConfigPath({ env: process.env });
    options.configPath = resolved.path;
    if (resolved.legacy) {
      process.stderr.write(
        `Using ./hub.config.json from the working directory. Move it to ${defaultConfigPath()} or set HUB_CONFIG to keep it elsewhere.\n`,
      );
    }
  }

  if (options.command === "mcp") {
    try {
      await runMcpCommand({
        configPath: options.configPath,
        url: options.url,
        allowWrite: options.allowWrite,
      });
    } catch (error) {
      process.stderr.write(
        `Unable to start the MCP server: ${
          error instanceof Error ? error.message : String(error)
        }\n`,
      );
      process.exitCode = 1;
    }
    return;
  }

  if (options.command === "automation") {
    try {
      await runAutomationCommand({
        configPath: options.configPath,
        action: options.automationAction,
        watcher: options.automationWatcher,
        url: options.url,
      });
    } catch (error) {
      process.stderr.write(
        `Automation command failed: ${
          error instanceof Error ? error.message : String(error)
        }\n`,
      );
      process.exitCode = 1;
    }
    return;
  }

  if (options.command === "template") {
    try {
      await runTemplateCommand({
        configPath: options.configPath,
        action: options.templateAction,
        ...(options.templateID ? { id: options.templateID } : {}),
        ...(options.url ? { url: options.url } : {}),
      });
    } catch (error) {
      process.stderr.write(
        `Template command failed: ${
          error instanceof Error ? error.message : String(error)
        }\n`,
      );
      process.exitCode = 1;
    }
    return;
  }

  if (options.command === "backup" || options.command === "restore") {
    try {
      await runBackupCommand({
        action: options.command,
        configPath: options.configPath,
        version: VERSION,
        ...(options.out ? { out: options.out } : {}),
        ...(options.from ? { from: options.from } : {}),
        ...(options.force ? { force: true } : {}),
      });
    } catch (error) {
      process.stderr.write(
        `${options.command === "backup" ? "Backup" : "Restore"} failed: ${
          error instanceof Error ? error.message : String(error)
        }\n`,
      );
      process.exitCode = 1;
    }
    return;
  }

  if (options.command === "status") {
    let config: HubTarget;
    try {
      config = await loadHubTarget(options.configPath);
    } catch (error) {
      process.stderr.write(
        `Unable to read hub config: ${error instanceof Error ? error.message : String(error)}\n` +
          "Run npx @amoshydra/oktoso once to create it.\n",
      );
      process.exitCode = 1;
      return;
    }
    if (options.host) config.host = options.host;
    if (options.port) config.port = options.port;

    const running = await probeHub(config);
    if (running) {
      process.stdout.write(
        `${formatHubStatus(running, config)}\n`,
      );
      return;
    }

    if (await isPortOpen(config)) {
      process.stderr.write(
        `Port ${config.port} is in use, but it is not an Oktoso.\n` +
          `Use --port <port> or stop the process using it.\n`,
      );
      process.exitCode = 1;
      return;
    }

    process.stderr.write(
      `Oktoso is not running at ${pairingRequestUrl(config)}.\n` +
        "Start it with: npx @amoshydra/oktoso\n",
    );
    process.exitCode = 1;
    return;
  }

  const pairMode = options.command === "pair";
  const tty = Boolean(process.stdin.isTTY && process.stdout.isTTY);
  const tuiEnabled =
    tty &&
    !pairMode &&
    !options.plain &&
    !options.logJson &&
    process.env.TERM !== "dumb" &&
    process.env.HUB_TUI !== "0";
  const color =
    tty && !options.noColor && process.env.TERM !== "dumb";

  if (!pairMode) {
    // Probe the target before touching state, logs, or provider credentials.
    // A second `oktoso` should be a status check even when the current shell
    // does not have the provider secrets from the running hub.
    try {
      const target = await loadHubTarget(options.configPath);
      if (options.host) target.host = options.host;
      if (options.port) target.port = options.port;

      const running = await probeHub(target);
      if (running) {
        process.stdout.write(
          `${formatHubStatus(running, target, { alreadyRunning: true })}\n`,
        );
        return;
      }
      if (await isPortOpen(target)) {
        process.stderr.write(
          `Port ${target.port} is already in use by another process.\n` +
            `Start Oktoso on another port with: npx @amoshydra/oktoso --port ${target.port < 65_535 ? target.port + 1 : 8_787}\n`,
        );
        process.exitCode = 1;
        return;
      }
    } catch {
      // A missing or incomplete config is handled by ensureConfig/loadConfig.
    }
  }

  let ui: TerminalUi | undefined;
  let logFile: RotatingFileSink | undefined;
  let requestShutdown: () => void = () => undefined;
  let auth: AuthService | undefined;
  let registry: ProviderRegistry | undefined;
  let sessions: SessionService | undefined;
  let attention: AttentionService | undefined;
  let providerEvents: ProviderEventService | undefined;
  let refreshAll: () => void = () => undefined;
  let snapshot: () => UiSnapshot = () => ({
    version: VERSION,
    host: "127.0.0.1",
    port: 0,
    urls: [],
    startedAt: Date.now(),
    storage: "unknown",
    providers: [],
    sessions: 0,
    attention: 0,
    subscribers: 0,
    eventSeq: 0,
    requests: 0,
    errors: 0,
    hasWebRoot: false,
    pairCommand: "npx @amoshydra/oktoso pair",
  });
  let requests = 0;
  let errors = 0;

  if (tuiEnabled) {
    ui = new TerminalUi({
      version: VERSION,
      color,
      onQuit: () => requestShutdown(),
      onPair: () => {
        if (!auth) throw new Error("Hub is not ready");
        return auth.issuePairing();
      },
      onRefresh: () => refreshAll(),
      onOpen: (url) => {
        if (!openExternal(url)) {
          ui?.notify("Could not open a browser. Open the link manually.");
        }
      },
      snapshot: () => snapshot(),
    });
  }

  const logPath =
    options.logFile ??
    join(options.logDir ?? resolveLogDir(), "hub.log");
  const wantsLogFile =
    !pairMode &&
    !options.noLogFile &&
    (tuiEnabled || Boolean(options.logFile));
  const earlyLogRecords: LogRecord[] = [];

  const createLogFile = (): void => {
    if (!wantsLogFile || logFile) return;

    const configuredMax = Number(process.env.HUB_LOG_MAX_BYTES);
    const maxBytes =
      Number.isFinite(configuredMax) && configuredMax > 0
        ? configuredMax
        : DEFAULT_LOG_MAX_BYTES;

    logFile = new RotatingFileSink({
      filePath: logPath,
      maxBytes,
      onError: (error) => {
        if (ui) {
          ui.addActivity({
            at: Date.now(),
            label: "logs",
            detail: `File logging failed: ${error.message}`,
            tone: "warning",
          });
        } else {
          process.stderr.write(`Log file error: ${error.message}\n`);
        }
      },
    });

    for (const record of earlyLogRecords.splice(0)) {
      logFile.write(record);
    }
  };

  const sink = pairMode
    ? undefined
    : (record: LogRecord) => {
        if (logFile) {
          logFile.write(record);
        } else if (earlyLogRecords.length < 200) {
          earlyLogRecords.push(record);
        }

        if (record.msg === "request") {
          requests += 1;
          const status = Number(record.status);
          if (Number.isFinite(status) && status >= 500) errors += 1;
        } else if (record.level === "error") {
          errors += 1;
        }

        if (tuiEnabled) {
          ui?.addLog(record);
          return;
        }

        const line = `${JSON.stringify(record)}\n`;
        if (options.logJson) process.stdout.write(line);
        else process.stderr.write(line);
      };

  const logLevel = pairMode
    ? "silent"
    : options.verbose
      ? "debug"
      : ((process.env.LOG_LEVEL ?? "info") as LogLevel);
  const logger = createLogger({ level: logLevel, sink });

  try {
    const bootstrapped = await ensureConfig(options.configPath, {
      explicit: options.explicitConfig,
      env: process.env,
      logger,
    });

    if (pairMode) {
      if (bootstrapped.generatedToken) {
        console.log(`Hub config created: ${options.configPath}`);
        console.log(`Hub owner token: ${bootstrapped.generatedToken}`);
        console.log("Add providers to the config, then restart the hub.");
      }
      const pairingConfig = await loadPairingConfig(options.configPath);
      if (options.host) pairingConfig.host = options.host;
      if (options.port) pairingConfig.port = options.port;
      await requestPairing(pairingConfig, options.url, color, {
        interactive:
          tty &&
          !options.plain &&
          !options.logJson &&
          process.env.TERM !== "dumb" &&
          process.env.HUB_TUI !== "0",
        version: VERSION,
        configPath: options.configPath,
      });
      await logFile?.close();
      return;
    }

    if (bootstrapped.generatedToken && !tuiEnabled && !options.logJson) {
      console.log(`Hub config created: ${options.configPath}`);
      console.log(`Hub owner token: ${bootstrapped.generatedToken}`);
      console.log("Add providers to the config, then restart the hub.");
    }

    const config = await loadConfig(options.configPath);
    // Register every secret once so the log redactor can mask it wherever it
    // appears, including inside provider error messages.
    registerSecrets([
      config.token,
      config.notifications.vapid.privateKey,
      ...config.mcp.tokens.map((entry) => entry.token),
      ...config.providers.flatMap((provider) =>
        provider.auth?.kind === "basic"
          ? [provider.auth.password]
          : provider.auth?.kind === "bearer"
            ? [provider.auth.token]
            : [],
      ),
    ]);
    logger.info("hub config loaded", { path: options.configPath });
    if (options.host) config.host = options.host;
    if (options.port) config.port = options.port;

    // A second `oktoso` invocation is a status check, not a crash. Probe
    // the configured port before opening state or the terminal UI.
    const running = await probeHub(config);
    if (running) {
      process.stdout.write(
        `${formatHubStatus(running, config, { alreadyRunning: true })}\n`,
      );
      await logFile?.close();
      return;
    }
    if (await isPortOpen(config)) {
      process.stderr.write(
        `Port ${config.port} is already in use by another process.\n` +
          `Start Oktoso on another port with: npx @amoshydra/oktoso --port ${config.port < 65_535 ? config.port + 1 : 8_787}\n`,
      );
      await logFile?.close();
      process.exitCode = 1;
      return;
    }

    createLogFile();

    auth = new AuthService(config.token);
    const stateFile = join(resolve(config.dataDir), "state.json");
    const store = await JsonStateStore.open({ filePath: stateFile });
    const eventBus = new EventBus(store, logger);
    await eventBus.init();
    const providerRuns: ProviderRunStore = {
      list: (providerID) => store.getState().providerRuns[providerID] ?? [],
      replace: async (providerID, records) => {
        await store.update((state) => {
          if (records.length > 0) state.providerRuns[providerID] = records;
          else delete state.providerRuns[providerID];
        });
      },
    };
    registry = new ProviderRegistry(config.providers, logger, (provider) => {
      void eventBus
        .publish("provider.status", { provider })
        .catch((error) => {
          logger.warn("provider status publish failed", {
            providerID: provider.id,
            error: error instanceof Error ? error.message : String(error),
          });
        });
      void providerEvents?.syncSubscriptions();
    }, providerRuns);
    const drafts = new DraftService(store);
    const attachments = new AttachmentStore({
      root: join(resolve(config.dataDir), "attachments"),
    });
    await attachments.init();
    const transcripts = new TranscriptCacheService({
      root: join(resolve(config.dataDir), "transcripts"),
      store,
      logger,
    });
    await transcripts.init();
    const searchIndex = new SearchIndexService({
      root: join(resolve(config.dataDir), "search"),
      logger,
      enabled: () => transcripts.enabled,
    });
    // Loads the snapshot only. Reconciling reads every transcript, so it runs
    // in the background and leaves boot fast; search reports ready=false until
    // it finishes.
    await searchIndex.init([]);
    transcripts.attachSearch(searchIndex);
    if (transcripts.enabled) {
      void transcripts
        .all()
        .then((cached) => {
          // The opt-out can land while the read runs.
          if (!transcripts.enabled) return searchIndex.clear();
          return searchIndex.reconcile(cached);
        })
        .catch((error: unknown) => {
          logger.warn("Search index reconcile failed", {
            error: error instanceof Error ? error.message : String(error),
          });
        });
    } else {
      await searchIndex.clear();
    }
    sessions = new SessionService(registry, logger, {
      store,
      attachments,
      transcripts,
      events: eventBus,
      previewRoots: config.files?.previewRoots ?? [],
    });
    const search = new SearchService({
      index: searchIndex,
      sessions,
      cache: transcripts,
      enabled: () => transcripts.enabled,
    });
    const searchBackfill = new SearchBackfillService({
      sessions,
      index: searchIndex,
      logger,
      enabled: () => transcripts.enabled,
      maxSessions: () => store.getState().transcriptCache.maxSessions,
    });
    searchBackfill.start();
    attention = new AttentionService(
      registry,
      sessions,
      store,
      eventBus,
      logger,
    );
    const secretBox = createSecretBox(config.token);
    const assistantSettings = new AssistantSettingsService(store, secretBox);
    await assistantSettings.migrate();
    const mcpTokens = config.mcp.enabled
      ? new McpTokenService({ secretBox })
      : undefined;
    // First boot with the new settings store: show the config-file endpoint in
    // Settings instead of an empty form. Later saves are runtime-owned.
    await assistantSettings.seedAgent({
      enabled: config.assistant.enabled,
      baseUrl: config.assistant.baseUrl,
      model: config.assistant.model,
      timeoutMs: config.assistant.timeoutMs,
      maxContextMessages: config.assistant.maxContextMessages,
      allowWrite: config.assistant.allowWrite,
    });
    const questions = new QuestionService(sessions, { attention });
    const replies = new ReplyService(
      assistantSettings,
      sessions,
      logger,
      {},
      questions,
    );
    const replyFeedback = new ReplyFeedbackStore({
      filePath: join(resolve(config.dataDir), "reply-feedback.jsonl"),
    });
    await replyFeedback.init();

    const localData = new LocalDataService({
      store,
      feedback: replyFeedback,
      transcripts,
    });
    await localData.prune();
    const transcription = new TranscriptionService(assistantSettings, logger);
    const speech = new SpeechService(assistantSettings, logger);
    const idempotency = new IdempotencyService(store);
    const actions = new SessionActions(
      sessions,
      questions,
      idempotency,
      attention,
    );
    const handoffs = new HandoffService({
      store,
      sessions,
      actions,
      events: eventBus,
    });
    setTimeout(() => {
      void handoffs.recoverInBandReplies().catch(() => undefined);
    }, 5_000);
    const assistantAudit = join(resolve(config.dataDir), "assistant-audit.jsonl");
    const assistant = new AssistantService({
      store,
      sessions,
      actions,
      attention,
      questions,
      search,
      handoffs,
      ...(mcpTokens ? { mcpTokens } : {}),
      logger,
      audit: (entry) =>
        appendFile(assistantAudit, `${JSON.stringify(entry)}\n`, {
          mode: 0o600,
        }),
      settings: () => {
        const agent = assistantSettings.config().agent;
        const reply = assistantSettings.config().reply;
        return {
          enabled: agent.enabled,
          baseUrl: agent.baseUrl || config.assistant.baseUrl || reply.baseUrl,
          model: agent.model || config.assistant.model || reply.model,
          timeoutMs: agent.timeoutMs,
          maxContextMessages: agent.maxContextMessages,
          allowWrite: agent.allowWrite,
          apiKey: agent.apiKey || reply.apiKey,
        };
      },
    });
    // Generate the VAPID pair once and keep it owner-only. It is cheap, and a
    // later runtime enable should not need a restart to start delivering.
    const vapidKeys =
      config.notifications.vapid.publicKey &&
      config.notifications.vapid.privateKey
        ? {
            publicKey: config.notifications.vapid.publicKey,
            privateKey: config.notifications.vapid.privateKey,
          }
        : await loadOrCreateVapidKeys(resolve(config.dataDir));
    // The key actually in use can come from disk, not only from the config.
    registerSecrets([vapidKeys.privateKey]);
    const notifications = new NotificationService({
      config: config.notifications,
      store,
      eventBus,
      logger,
      transport: new WebPushTransport({
        store,
        logger,
        vapid: { ...vapidKeys, subject: config.notifications.vapid.subject },
      }),
      applicationServerKey: vapidKeys.publicKey,
    });
    notifications.start();
    const automation = new AutomationService({
      config: config.automation,
      store,
      eventBus,
      logger,
      questions,
      actions,
      sessions,
      attention,
      notifications,
    });
    automation.start();
    await assistant.init();
    // Not awaited: provider reads must not delay boot.
    void assistant.backfillAsOf().catch((error: unknown) => {
      logger.warn("assistant as-of backfill failed", {
        error: error instanceof Error ? error.message : String(error),
      });
    });
    providerEvents = new ProviderEventService(
      registry,
      eventBus,
      sessions,
      logger,
      attention,
    );
    const providerAdmin = new ProviderAdminService(
      registry,
      sessions,
      attention,
      providerEvents,
      logger,
      options.configPath,
    );

    const bundledRoot = dirname(fileURLToPath(import.meta.url));
    const configuredWebRoot = config.webRoot
      ? resolve(config.webRoot)
      : existsSync(resolve(bundledRoot, "web"))
        ? resolve(bundledRoot, "web")
        : existsSync(resolve("dist/web"))
          ? resolve("dist/web")
          : undefined;
    const configuredAppsRoot = config.appsRoot
      ? resolve(config.appsRoot)
      : existsSync(resolve(bundledRoot, "apps"))
        ? resolve(bundledRoot, "apps")
        : existsSync(resolve("dist/apps"))
          ? resolve("dist/apps")
          : undefined;
    const hubWebUrl = webUrl(config);
    const startedAt = Date.now();

    const app = createApp({
      config,
      store,
      eventBus,
      registry,
      providerAdmin,
      sessions,
      attention,
      drafts,
      attachments,
      settings: assistantSettings,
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
      assistant,
      handoffs,
      ...(mcpTokens ? { mcpTokens } : {}),
      logger,
      startedAt,
      webRoot: configuredWebRoot,
      appsRoot: configuredAppsRoot,
      auth,
    });

    snapshot = () => ({
      version: VERSION,
      host: config.host,
      port: config.port,
      urls: hubBaseUrls(config),
      startedAt,
      storage: store.kind,
      providers: registry!.list().map((provider) => ({
        id: provider.id,
        status: provider.status,
      })),
      sessions: sessions!.sessionCount,
      attention: attention!.count,
      subscribers: eventBus.subscriberCount,
      eventSeq: eventBus.lastSeq,
      requests,
      errors,
      hasWebRoot: Boolean(configuredWebRoot),
      webUrl: hubWebUrl,
      pairCommand: pairingCommandLine({
        configPath: options.configPath,
        defaultConfigPath: defaultConfigPath(process.env, process.platform),
        ...(options.url ? { url: options.url } : {}),
      }),
    });

    refreshAll = () => {
      ui?.notify("Refreshing providers…");
      void registry!.checkAll().catch((error) => {
        logger.warn("provider refresh failed", {
          error: error instanceof Error ? error.message : String(error),
        });
      });
      void sessions!.refresh().catch((error) => {
        logger.warn("session refresh failed", {
          error: error instanceof Error ? error.message : String(error),
        });
      });
      void attention!.refresh().catch((error) => {
        logger.warn("attention refresh failed", {
          error: error instanceof Error ? error.message : String(error),
        });
      });
    };

    const unsubscribeUi = eventBus.subscribe((event) => {
      if (!ui) return;
      if (event.type === "attention.created" || event.type === "attention.resolved") {
        const data = event.data as
          | { title?: string; type?: string; sessionRef?: string }
          | undefined;
        ui.addActivity({
          at: event.at,
          label: "attention",
          detail:
            data?.title ??
            data?.type ??
            event.sessionRef ??
            (event.type === "attention.created" ? "new item" : "resolved"),
          tone: event.type === "attention.created" ? "warning" : "success",
        });
      }
      if (event.type === "error") {
        ui.addActivity({
          at: event.at,
          label: "error",
          tone: "danger",
        });
      }
    });

    let server: ReturnType<typeof serve> | undefined;
    let attentionRefreshTimer: ReturnType<typeof setInterval> | undefined;
    let healthCheckTimer: ReturnType<typeof setInterval> | undefined;
    let localDataPruneTimer: ReturnType<typeof setInterval> | undefined;
    let shuttingDown = false;

    const shutdown = async (signal: string): Promise<void> => {
      if (shuttingDown) return;
      shuttingDown = true;
      ui?.stop();
      logger.info("shutting down", { signal });
      if (attentionRefreshTimer) clearInterval(attentionRefreshTimer);
      if (healthCheckTimer) clearInterval(healthCheckTimer);
      if (localDataPruneTimer) clearInterval(localDataPruneTimer);
      searchBackfill.stop();
      notifications.stop();
      automation.stop();
      providerEvents?.stop();
      unsubscribeUi();
      server?.close();
      await eventBus.flush().catch((error) => {
        logger.warn("event sequence flush failed", {
          error: error instanceof Error ? error.message : String(error),
        });
      });
      await transcripts.whenIdle().catch((error) => {
        logger.warn("transcript cache flush failed", {
          error: error instanceof Error ? error.message : String(error),
        });
      });
      await searchIndex.whenIdle().catch((error) => {
        logger.warn("search index flush failed", {
          error: error instanceof Error ? error.message : String(error),
        });
      });
      await store.close();
      await logFile?.close();
      process.exit(0);
    };
    requestShutdown = () => void shutdown("quit");

    let stopPairingInput: (() => void) | undefined;
    const plainCanPrompt =
      !options.logJson &&
      process.env.HUB_PAIRING_PROMPT !== "0" &&
      Boolean(process.stdin.isTTY && process.stdout.isTTY);

    const printPlainStartup = (): void => {
      console.log("");
      console.log(`Oktoso ${VERSION} listening on ${hubWebUrl}`);
      if (bootstrapped.created) {
        printPairingPanel(config, auth!.issuePairing(), {
          firstRun: true,
          canPrompt: plainCanPrompt,
          color,
        });
      } else if (plainCanPrompt) {
        console.log("");
        console.log(
          "Pair a browser or device: type `p` and press Enter here, or run the hub's `pair` command.",
        );
        console.log("");
      } else {
        console.log(
          "Pair a browser or device with the hub's `pair` command.",
        );
      }

      if (plainCanPrompt) {
        stopPairingInput = watchPairingCommands(process.stdin, () => {
          printPairingPanel(config, auth!.issuePairing(), {
            interactive: true,
            canPrompt: true,
            color,
          });
        });
      }
    };

    const listeningServer = serve(
      {
        fetch: app.fetch,
        hostname: config.host,
        port: config.port,
      },
      (info) => {
        logger.info("hub listening", {
          version: VERSION,
          host: info.address,
          port: info.port,
          providers: config.providers.length,
          dataDir: resolve(config.dataDir),
          webRoot: configuredWebRoot ?? null,
        });

        if (tuiEnabled && ui) {
          if (bootstrapped.created) {
            ui.showSetup({
              configPath: options.configPath,
              ownerToken: bootstrapped.generatedToken,
            });
          }
          const started = ui.start();
          if (started) {
            ui.addActivity({
              at: Date.now(),
              label: "hub",
              detail: `listening on ${hubWebUrl}`,
              tone: "success",
            });
            if (wantsLogFile) {
              ui.addActivity({
                at: Date.now(),
                label: "logs",
                detail: logPath,
                tone: "muted",
              });
            }
            if (!bootstrapped.created) {
              ui.addActivity({
                at: Date.now(),
                label: "pairing",
                detail: "press p to pair a device",
                tone: "muted",
              });
            }
          } else {
            printPlainStartup();
          }
        } else if (!options.logJson) {
          printPlainStartup();
        }
      },
    );

    server = listeningServer;

    try {
      await waitForListen(listeningServer);
    } catch (error) {
      const code = (error as NodeJS.ErrnoException).code;
      if (code === "EADDRINUSE") {
        const existing = await probeHub(config);
        if (existing) {
          process.stdout.write(
            `${formatHubStatus(existing, config, { alreadyRunning: true })}\n`,
          );
          await store.close();
          await logFile?.close();
          return;
        }
        process.stderr.write(
          `Port ${config.port} is already in use by another process.\n` +
            `Start Oktoso on another port with: npx @amoshydra/oktoso --port ${config.port < 65_535 ? config.port + 1 : 8_787}\n`,
        );
      } else {
        process.stderr.write(
          `Unable to listen on ${config.host}:${config.port}: ${
            error instanceof Error ? error.message : String(error)
          }\n`,
        );
      }

      await store.close();
      await logFile?.close();
      process.exitCode = 1;
      return;
    }

    listeningServer.on("error", (error) => {
      logger.error("server error", {
        error: error instanceof Error ? error.message : String(error),
      });
    });

    void registry.checkAll().catch((error) => {
      logger.warn("initial provider checks failed", {
        error: error instanceof Error ? error.message : String(error),
      });
    });
    void sessions.refresh().catch((error) => {
      logger.warn("initial session sync failed", {
        error: error instanceof Error ? error.message : String(error),
      });
    });
    void attention.refresh().catch((error) => {
      logger.warn("initial attention sync failed", {
        error: error instanceof Error ? error.message : String(error),
      });
    });
    void providerEvents.start().catch((error) => {
      logger.warn("provider event startup failed", {
        error: error instanceof Error ? error.message : String(error),
      });
    });

    attentionRefreshTimer = setInterval(() => {
      attention!.invalidate();
      void attention!.refresh().catch((error) => {
        logger.warn("background attention sync failed", {
          error: error instanceof Error ? error.message : String(error),
        });
      });
    }, 15_000);

    localDataPruneTimer = setInterval(() => {
      void localData.prune().catch((error) => {
        logger.warn("background local data prune failed", {
          error: error instanceof Error ? error.message : String(error),
        });
      });
    }, 60 * 60 * 1_000);
    localDataPruneTimer.unref?.();

    if (config.healthCheckIntervalMs > 0) {
      healthCheckTimer = setInterval(() => {
        void registry!.checkDue().catch((error) => {
          logger.warn("background provider health check failed", {
            error: error instanceof Error ? error.message : String(error),
          });
        });
      }, config.healthCheckIntervalMs);
    }

    process.on("SIGINT", () => {
      stopPairingInput?.();
      void shutdown("SIGINT");
    });
    process.on("SIGTERM", () => {
      stopPairingInput?.();
      void shutdown("SIGTERM");
    });
  } catch (error) {
    ui?.stop();
    const message = error instanceof Error ? error.message : String(error);
    if (options.logJson) {
      process.stdout.write(
        `${JSON.stringify({ time: new Date().toISOString(), level: "fatal", msg: "hub failed to start", error: message })}\n`,
      );
    } else {
      process.stderr.write(
        `${pairMode ? "Unable to create a pairing link" : "Unable to start Oktoso"}: ${message}\n`,
      );
    }
    await logFile?.close();
    process.exit(1);
  }
}

void main();
