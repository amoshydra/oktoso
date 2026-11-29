import {
  buildSpeechSummaryPrompt,
  prepareSpeech,
  type SpeechSummarizer,
  type SpeechSummaryRequest,
  type SpeechTextDocument,
} from "@amoshydra/oktoso-speech";
import type {
  AssistantSpeechConfig,
  SpeechFormat,
  SpeechPreview,
} from "@amoshydra/oktoso-contracts";
import { AppError } from "../domain/errors";
import type { Logger } from "../lib/logger";
import type { AssistantSettingsService } from "./assistant-settings";

const MAX_ERROR_DETAIL = 2_000;
const SUMMARY_MAX_TOKENS = 320;
const SUMMARY_TIMEOUT_MS = 15_000;

const SPEECH_MIME: Record<SpeechFormat, string> = {
  mp3: "audio/mpeg",
  wav: "audio/wav",
  opus: "audio/opus",
  flac: "audio/flac",
  aac: "audio/aac",
  pcm: "audio/pcm",
};

export interface SpeechSynthesisInput {
  text: string;
  /** Override the saved summary preference for this request. */
  summarize?: boolean;
  signal?: AbortSignal;
}

export interface SpeechSynthesisResult {
  audio: ArrayBuffer;
  mimeType: string;
  model: string;
  voice: string;
  format: SpeechFormat;
  document: SpeechTextDocument;
}

/**
 * Text-to-speech adapter for an OpenAI-compatible `/audio/speech` endpoint.
 *
 * The hub stays a proxy: it strips Markdown, optionally asks the configured
 * reply model for a spoken summary, forwards one synthesis request, and
 * returns the bytes. Nothing is persisted.
 */
export class SpeechService {
  constructor(
    private readonly settings: AssistantSettingsService,
    private readonly logger: Logger,
    private readonly fetchImpl: typeof fetch = fetch.bind(globalThis),
  ) {}

  /** Prepare text without synthesizing audio, for the spoken-text preview. */
  async preview(input: SpeechSynthesisInput): Promise<SpeechPreview> {
    const { document } = await this.prepare(input);
    return {
      text: document.text,
      characters: document.text.length,
      originalCharacters: document.notes.originalChars,
      summaryRequested: document.notes.summaryRequested,
      summaryUsed: document.notes.summaryUsed,
      summaryFailed: document.notes.summaryFailed,
      codeSkipped:
        document.notes.codeBlocks > 0 || document.notes.tables > 0,
      truncated: document.notes.truncated,
    };
  }

  async synthesize(
    input: SpeechSynthesisInput,
  ): Promise<SpeechSynthesisResult> {
    const { config, document } = await this.prepare(input);

    const startedAt = Date.now();
    const timeout = AbortSignal.timeout(config.timeoutMs);
    const signal = input.signal
      ? AbortSignal.any([input.signal, timeout])
      : timeout;
    let response: Response;
    try {
      response = await this.fetchImpl(
        `${trimSlash(config.baseUrl)}/audio/speech`,
        {
          method: "POST",
          headers: {
            Accept: SPEECH_MIME[config.format],
            "Content-Type": "application/json",
            ...(config.apiKey
              ? { Authorization: `Bearer ${config.apiKey}` }
              : {}),
          },
          body: JSON.stringify({
            model: config.model,
            input: document.text,
            voice: config.voice,
            response_format: config.format,
            speed: config.speed,
            stream: false,
          }),
          signal,
        },
      );
    } catch (error) {
      const timedOut = isTimeoutError(error);
      this.logger.warn("Speech endpoint request failed", {
        model: config.model,
        characters: document.text.length,
        timeout: timedOut,
        error: error instanceof Error ? error.message : String(error),
      });
      throw new AppError(
        timedOut ? "speech_timeout" : "speech_failed",
        timedOut
          ? "Read-aloud timed out"
          : "Unable to reach the speech endpoint",
        timedOut ? 504 : 502,
        {
          retryable: true,
          details: { reason: timedOut ? "timeout" : "network" },
        },
      );
    }

    if (!response.ok) {
      const detail = await safeErrorDetail(response);
      this.logger.warn("Speech endpoint returned an error", {
        model: config.model,
        status: response.status,
        durationMs: Date.now() - startedAt,
        detail,
      });
      throw new AppError(
        "speech_failed",
        `Speech endpoint returned HTTP ${response.status}`,
        502,
        {
          retryable: response.status >= 500 || response.status === 429,
          details: { reason: "upstream", status: response.status },
        },
      );
    }

    const audio = await response.arrayBuffer();
    if (audio.byteLength === 0) {
      this.logger.warn("Speech endpoint returned no audio", {
        model: config.model,
        status: response.status,
        durationMs: Date.now() - startedAt,
      });
      throw new AppError(
        "speech_failed",
        "The speech endpoint returned no audio",
        502,
        { retryable: true, details: { reason: "empty" } },
      );
    }

    const mimeType = audioMimeType(response, config.format);
    this.logger.info("Synthesized speech", {
      model: config.model,
      voice: config.voice,
      format: config.format,
      characters: document.text.length,
      chunks: document.segments.length,
      summaryUsed: document.notes.summaryUsed,
      truncated: document.notes.truncated,
      bytes: audio.byteLength,
      durationMs: Date.now() - startedAt,
    });

    return {
      audio,
      mimeType,
      model: config.model,
      voice: config.voice,
      format: config.format,
      document,
    };
  }

  private async prepare(
    input: SpeechSynthesisInput,
  ): Promise<{ config: AssistantSpeechConfig; document: SpeechTextDocument }> {
    const config = this.configured();
    const useSummary = input.summarize ?? config.summarize;
    const summarize: SpeechSummarizer | undefined = useSummary
      ? (request) => this.summarize(request)
      : undefined;
    const document = await prepareSpeech(input.text, {
      ...(summarize ? { summarize } : {}),
      ...(useSummary && config.alwaysSummarize
        ? { summaryThreshold: 0 }
        : {}),
    });
    if (!document.text) {
      throw new AppError(
        "speech_empty",
        "The message has no speakable text",
        422,
        { details: { reason: "empty" } },
      );
    }
    return { config, document };
  }

  private configured(): AssistantSpeechConfig {
    const config = this.settings.config().speech;
    if (!config.enabled) {
      throw new AppError(
        "speech_disabled",
        "Read-aloud is disabled in the hub settings",
        409,
        { details: { reason: "disabled" } },
      );
    }
    if (
      !config.baseUrl.trim() ||
      !config.model.trim() ||
      !config.voice.trim()
    ) {
      throw new AppError(
        "speech_unavailable",
        "Read-aloud is not configured",
        409,
        { details: { reason: "unconfigured" } },
      );
    }
    return config;
  }

  /**
   * Best-effort spoken summary through the reply model. A missing or broken
   * reply endpoint returns undefined and `prepareSpeech` reads the stripped
   * draft instead.
   */
  private async summarize(
    request: SpeechSummaryRequest,
  ): Promise<string | undefined> {
    const config = this.settings.config().reply;
    if (
      !config.enabled ||
      !config.baseUrl.trim() ||
      !config.model.trim()
    ) {
      return undefined;
    }
    try {
      const response = await this.fetchImpl(
        `${trimSlash(config.baseUrl)}/chat/completions`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
            ...(config.apiKey
              ? { Authorization: `Bearer ${config.apiKey}` }
              : {}),
          },
          body: JSON.stringify({
            model: config.model,
            messages: [
              {
                role: "user",
                content: buildSpeechSummaryPrompt(request),
              },
            ],
            temperature: 0.2,
            max_tokens: SUMMARY_MAX_TOKENS,
            stream: false,
            ...(config.disableThinking
              ? { chat_template_kwargs: { enable_thinking: false } }
              : {}),
          }),
          signal: AbortSignal.timeout(
            Math.min(config.timeoutMs, SUMMARY_TIMEOUT_MS),
          ),
        },
      );
      if (!response.ok) return undefined;
      const payload = (await response.json()) as {
        choices?: Array<{ message?: { content?: unknown } }>;
      };
      const content = payload.choices?.[0]?.message?.content;
      if (typeof content === "string") return content.trim() || undefined;
      if (Array.isArray(content)) {
        const text = content
          .map((part) =>
            part &&
            typeof part === "object" &&
            typeof (part as { text?: unknown }).text === "string"
              ? (part as { text: string }).text
              : "",
          )
          .join("")
          .trim();
        return text || undefined;
      }
      return undefined;
    } catch {
      return undefined;
    }
  }
}

function audioMimeType(response: Response, format: SpeechFormat): string {
  const contentType = response.headers.get("content-type")?.split(";")[0]?.trim();
  if (contentType?.startsWith("audio/")) return contentType;
  return SPEECH_MIME[format];
}

function trimSlash(value: string): string {
  return value.replace(/\/+$/, "");
}

function isTimeoutError(error: unknown): boolean {
  return (
    error instanceof Error &&
    (error.name === "TimeoutError" || error.name === "AbortError")
  );
}

async function safeErrorDetail(response: Response): Promise<string | undefined> {
  try {
    const text = (await response.text()).trim();
    return text ? text.slice(0, MAX_ERROR_DETAIL) : undefined;
  } catch {
    return undefined;
  }
}
