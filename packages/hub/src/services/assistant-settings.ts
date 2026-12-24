import {
  DEFAULT_SPEECH_FORMATTER_TIMEOUT_MS,
  replyConfigForSurface,
  type AssistantAgentConfig,
  type AssistantAgentTest,
  type AssistantAgentTestInput,
  type AssistantConfig,
  type AssistantInput,
  type AssistantReplyConfig,
  type AssistantSpeechConfig,
  type AssistantView,
} from "@amoshydra/oktoso-contracts";
import type { StateStore } from "@amoshydra/oktoso-storage";
import type { SecretBox } from "../lib/secret-box";
import { speechEngineCapabilities } from "../domain/speech-capabilities";

const KEY_TARGETS = ["agent", "transcription", "speech"] as const;

export class AssistantSettingsService {
  constructor(
    private readonly store: StateStore,
    private readonly secrets: SecretBox,
  ) {}

  /** Provider keys are sealed at rest; the view only says whether one exists. */
  view(): AssistantView {
    return toView(this.config());
  }

  /** In-process config with keys opened; a wrong token leaves the key empty. */
  config(): AssistantConfig {
    const settings = this.store.getState().settings;
    return {
      agent: this.open(settings.agent),
      reply: this.open(settings.reply),
      ...(settings.g2Reply
        ? { g2Reply: this.open(settings.g2Reply) }
        : {}),
      transcription: this.open(settings.transcription),
      speech: this.openSpeech(settings.speech),
    };
  }

  /** Open the speech engine key and the optional dedicated formatter key. */
  private openSpeech(config: AssistantSpeechConfig): AssistantSpeechConfig {
    const opened = this.open(config);
    if (!config.formatter) return opened;
    const { formatter: _sealed, ...rest } = opened;
    return {
      ...rest,
      formatter: this.open(config.formatter),
    };
  }

  /**
   * Seal any plaintext key left by an older build. Runs once at startup; a
   * key that cannot be opened later is simply treated as absent.
   */
  async migrate(): Promise<void> {
    const settings = this.store.getState().settings;
    const stale = (config: { apiKey?: string }) => {
      const key = config.apiKey;
      return key !== undefined && key.length > 0 && !this.secrets.isSealed(key);
    };
    const hasStale =
      KEY_TARGETS.some((target) => stale(settings[target])) ||
      [settings.reply, ...(settings.g2Reply ? [settings.g2Reply] : [])].some(
        stale,
      ) ||
      (settings.speech.formatter
        ? stale(settings.speech.formatter)
        : false);
    if (!hasStale) return;
    await this.store.update((state) => {
      for (const target of KEY_TARGETS) {
        const key = state.settings[target].apiKey;
        if (key !== undefined && key.length > 0 && !this.secrets.isSealed(key)) {
          state.settings[target].apiKey = this.secrets.seal(key);
        }
      }
      for (const config of [
        state.settings.reply,
        ...(state.settings.g2Reply ? [state.settings.g2Reply] : []),
        ...(state.settings.speech.formatter
          ? [state.settings.speech.formatter]
          : []),
      ]) {
        const key = config.apiKey;
        if (key !== undefined && key.length > 0 && !this.secrets.isSealed(key)) {
          config.apiKey = this.secrets.seal(key);
        }
      }
    });
  }

  private open<T extends { apiKey?: string }>(config: T): T {
    if (!config.apiKey) return config;
    const plain = this.secrets.open(config.apiKey);
    const { apiKey: _sealed, ...rest } = config;
    return (plain === undefined ? rest : { ...rest, apiKey: plain }) as T;
  }

  private seal<T extends { apiKey?: string | null }>(config: T): T {
    const key = config.apiKey;
    if (!key || this.secrets.isSealed(key)) return config;
    return { ...config, apiKey: this.secrets.seal(key) };
  }

  async update(input: AssistantInput): Promise<AssistantView> {
    await this.store.update((state) => {
      const current = state.settings;
      if (input.agent) {
        state.settings.agent = mergeConfig(
          current.agent,
          this.seal(input.agent),
        );
      }
      if (input.reply) {
        state.settings.reply = mergeConfig(
          current.reply,
          this.seal(input.reply),
        );
      }
      if (input.g2Reply === null) {
        delete state.settings.g2Reply;
      } else if (input.g2Reply) {
        state.settings.g2Reply = mergeConfig(
          current.g2Reply ?? current.reply,
          this.seal(input.g2Reply),
        );
      }
      if (input.transcription) {
        state.settings.transcription = mergeConfig(
          current.transcription,
          this.seal(input.transcription),
        );
      }
      if (input.speech) {
        const { formatter, languageVoices, ...speechInput } = input.speech;
        state.settings.speech = mergeConfig(
          current.speech,
          this.seal(speechInput),
        );
        if (languageVoices) {
          state.settings.speech.languageVoices = {
            ...current.speech.languageVoices,
            ...languageVoices,
          };
        }
        if (formatter === null) {
          delete state.settings.speech.formatter;
        } else if (formatter !== undefined) {
          const base = current.speech.formatter ?? {
            baseUrl: "",
            model: "",
            disableThinking: true,
            timeoutMs: DEFAULT_SPEECH_FORMATTER_TIMEOUT_MS,
          };
          state.settings.speech.formatter = mergeConfig(
            base,
            this.seal(formatter),
          );
        }
      }
    });
    return this.view();
  }

  /** First boot only: show the config-file endpoint in the settings panel. */
  async seedAgent(config: AssistantAgentConfig): Promise<void> {
    const current = this.store.getState().settings.agent;
    if (current.baseUrl.trim() || current.model.trim()) return;
    await this.store.update((state) => {
      state.settings.agent = {
        ...state.settings.agent,
        enabled: config.enabled,
        baseUrl: config.baseUrl,
        model: config.model,
        timeoutMs: config.timeoutMs,
        maxContextMessages: config.maxContextMessages,
        allowWrite: config.allowWrite,
      };
    });
  }

  async testAgent(input: AssistantAgentTestInput): Promise<AssistantAgentTest> {
    const started = Date.now();
    const key = input.apiKey?.trim() || this.config().agent.apiKey;
    try {
      const response = await fetch(`${trimSlash(input.baseUrl)}/chat/completions`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
          ...(key ? { Authorization: `Bearer ${key}` } : {}),
        },
        body: JSON.stringify({
          model: input.model,
          messages: [{ role: "user", content: "Reply with OK." }],
          temperature: 0,
          max_tokens: 1,
          stream: false,
        }),
        signal: AbortSignal.timeout(15_000),
      });
      return {
        ok: response.ok,
        status: response.status,
        latencyMs: Date.now() - started,
        model: input.model,
        ...(response.ok ? {} : { error: `Endpoint returned HTTP ${response.status}` }),
      };
    } catch (error) {
      return {
        ok: false,
        latencyMs: Date.now() - started,
        model: input.model,
        error: error instanceof Error ? error.message : String(error),
      };
    }
  }

  async listModels(
    target:
      | "agent"
      | "reply"
      | "reply-g2"
      | "transcription"
      | "speech-formatter"
      | "speech",
  ): Promise<{ data: string[]; baseUrl: string }> {
    const all = this.config();
    const config =
      target === "reply-g2"
        ? replyConfigForSurface(all, "g2")
        : target === "reply"
          ? all.reply
          : target === "speech-formatter"
            ? all.speech.formatter
            : target === "speech"
              ? all.speech
              : target === "agent"
              ? all.agent
              : all.transcription;
    if (!config?.baseUrl) {
      throw new Error(`${target} endpoint is not configured`);
    }
    const response = await fetch(`${trimSlash(config.baseUrl)}/models`, {
      headers: {
        Accept: "application/json",
        ...(config.apiKey ? { Authorization: `Bearer ${config.apiKey}` } : {}),
      },
      signal: AbortSignal.timeout(8_000),
    });
    if (!response.ok) {
      throw new Error(`Endpoint returned HTTP ${response.status}`);
    }
    const payload = (await response.json()) as {
      data?: Array<{ id?: unknown }>;
    };
    const data = Array.isArray(payload.data)
      ? payload.data
          .map((model) => (typeof model.id === "string" ? model.id : undefined))
          .filter((id): id is string => Boolean(id))
      : [];
    return { data, baseUrl: config.baseUrl };
  }
}

function replyView(config: AssistantReplyConfig) {
  return {
    enabled: config.enabled,
    baseUrl: config.baseUrl,
    model: config.model,
    timeoutMs: config.timeoutMs,
    hasApiKey: Boolean(config.apiKey),
    disableThinking: config.disableThinking,
  };
}

function toView(config: AssistantConfig): AssistantView {
  const formatter = config.speech.formatter ?? {
    baseUrl: "",
    model: "",
    disableThinking: true,
    timeoutMs: DEFAULT_SPEECH_FORMATTER_TIMEOUT_MS,
  };
  return {
    agent: {
      enabled: config.agent.enabled,
      baseUrl: config.agent.baseUrl,
      model: config.agent.model,
      timeoutMs: config.agent.timeoutMs,
      maxContextMessages: config.agent.maxContextMessages,
      allowWrite: config.agent.allowWrite,
      hasApiKey: Boolean(config.agent.apiKey),
    },
    reply: replyView(config.reply),
    ...(config.g2Reply ? { g2Reply: replyView(config.g2Reply) } : {}),
    transcription: {
      enabled: config.transcription.enabled,
      baseUrl: config.transcription.baseUrl,
      model: config.transcription.model,
      language: config.transcription.language,
      timeoutMs: config.transcription.timeoutMs,
      hasApiKey: Boolean(config.transcription.apiKey),
    },
    speech: {
      enabled: config.speech.enabled,
      baseUrl: config.speech.baseUrl,
      model: config.speech.model,
      voice: config.speech.voice,
      provider: config.speech.provider,
      format: config.speech.format,
      speed: config.speech.speed,
      timeoutMs: config.speech.timeoutMs,
      summarize: config.speech.summarize,
      alwaysSummarize: config.speech.alwaysSummarize,
      instruct: config.speech.instruct,
      languageVoices: config.speech.languageVoices,
      capabilities: speechEngineCapabilities(config.speech),
      hasApiKey: Boolean(config.speech.apiKey),
      formatter: {
        enabled: Boolean(
          config.speech.formatter &&
            formatter.baseUrl.trim() &&
            formatter.model.trim(),
        ),
        baseUrl: formatter.baseUrl,
        model: formatter.model,
        timeoutMs: formatter.timeoutMs,
        hasApiKey: Boolean(formatter.apiKey),
        disableThinking: formatter.disableThinking,
      },
    },
  };
}

function mergeConfig<T extends object>(
  current: T,
  input: Omit<Partial<T>, "apiKey"> & { apiKey?: string | null },
): T {
  const { apiKey, ...rest } = input;
  const next: Record<string, unknown> = { ...current, ...rest };
  if (apiKey === null) {
    delete next.apiKey;
  } else if (apiKey !== undefined) {
    next.apiKey = apiKey;
  }
  return next as T;
}

function trimSlash(value: string): string {
  return value.replace(/\/+$/, "");
}
