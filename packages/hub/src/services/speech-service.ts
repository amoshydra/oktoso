import { createHash, randomUUID } from "node:crypto";
import {
  buildSpeechSummaryPrompt,
  createSpeechStreamSegmenter,
  prepareSpeech,
  stripMarkdownForSpeech,
  type SpeechSummarizer,
  type SpeechSummaryRequest,
  type SpeechTextDocument,
} from "@amoshydra/oktoso-speech";
import type {
  AssistantReplyConfig,
  AssistantSpeechConfig,
  SpeechFormat,
  SpeechPreview,
  SpeechStreamEvent,
  SpeechVoice,
} from "@amoshydra/oktoso-contracts";
import { AppError } from "../domain/errors";
import type { Logger } from "../lib/logger";
import type { AssistantSettingsService } from "./assistant-settings";

const MAX_ERROR_DETAIL = 2_000;
const SUMMARY_MAX_TOKENS = 4_096;
const SUMMARY_PROMPT_CHAR_LIMIT = 7_500;
const SUMMARY_TIMEOUT_MS = 60_000;
const SUMMARY_MIN_TIMEOUT_MS = 30_000;
const PREPARED_TTL_MS = 10 * 60_000;
const MAX_PREPARED = 50;
const MAX_CACHED_AUDIO_BYTES = 64 * 1024 * 1024;
const FIRST_CHUNK_CHARS = 350;
const STREAM_FIRST_CHUNK_CHARS = 120;
const STREAM_CHUNK_CHARS = 400;
const SPEECH_MAX_CHARS = 8_000;

const SPEECH_MIME: Record<SpeechFormat, string> = {
  mp3: "audio/mpeg",
  wav: "audio/wav",
  opus: "audio/opus",
  flac: "audio/flac",
  aac: "audio/aac",
  pcm: "audio/pcm",
};

export interface SpeechSynthesisInput {
  /** Fresh text. Omit when `preparedId` is supplied. */
  text?: string;
  /** Text returned by `prepare`, avoiding a second summary call. */
  preparedId?: string;
  /** Zero-based prepared segment. Omit for the whole prepared text. */
  chunk?: number;
  /** Override the saved summary preference for this request. */
  summarize?: boolean;
  signal?: AbortSignal;
}

interface PreparedSpeech {
  document: SpeechTextDocument;
  expiresAt: number;
}

interface CachedAudio {
  audio: ArrayBuffer;
  mimeType: string;
  expiresAt: number;
  bytes: number;
}

export interface SpeechSynthesisResult {
  audio: ArrayBuffer;
  mimeType: string;
  model: string;
  voice: string;
  format: SpeechFormat;
  document: SpeechTextDocument;
  chunkIndex?: number;
  chunkCount: number;
}

/**
 * Text-to-speech adapter for an OpenAI-compatible `/audio/speech` endpoint.
 *
 * The hub stays a proxy: it strips Markdown, optionally asks the configured
 * reply model for a spoken summary, forwards one synthesis request, and
 * returns the bytes. Nothing is persisted.
 */
export class SpeechService {
  private readonly prepared = new Map<string, PreparedSpeech>();
  private readonly preparedByContent = new Map<string, string>();
  private readonly audioCache = new Map<string, CachedAudio>();

  constructor(
    private readonly settings: AssistantSettingsService,
    private readonly logger: Logger,
    private readonly fetchImpl: typeof fetch = fetch.bind(globalThis),
  ) {}

  /** List the voices exposed by the configured OpenAI-compatible engine. */
  async voices(): Promise<SpeechVoice[]> {
    const config = this.settings.config().speech;
    if (!config.enabled) {
      throw new AppError(
        "speech_disabled",
        "Read-aloud is disabled in the hub settings",
        409,
        { details: { reason: "disabled" } },
      );
    }
    if (!config.baseUrl.trim()) {
      throw new AppError(
        "speech_unavailable",
        "Read-aloud is not configured",
        409,
        { details: { reason: "unconfigured" } },
      );
    }
    let response: Response;
    try {
      response = await this.fetchImpl(`${trimSlash(config.baseUrl)}/audio/voices`, {
        headers: {
          Accept: "application/json",
          ...(config.apiKey
            ? { Authorization: `Bearer ${config.apiKey}` }
            : {}),
        },
        signal: AbortSignal.timeout(8_000),
      });
    } catch (error) {
      const timedOut = isTimeoutError(error);
      throw new AppError(
        timedOut ? "speech_voices_timeout" : "speech_voices_failed",
        timedOut
          ? "The voice list timed out"
          : "Unable to reach the speech endpoint",
        timedOut ? 504 : 502,
        { retryable: true, details: { reason: timedOut ? "timeout" : "network" } },
      );
    }
    if (!response.ok) {
      throw new AppError(
        "speech_voices_failed",
        `The voice endpoint returned HTTP ${response.status}`,
        502,
        {
          retryable: response.status >= 500 || response.status === 429,
          details: { reason: "upstream", status: response.status },
        },
      );
    }
    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      payload = undefined;
    }
    const payloadList =
      payload && typeof payload === "object"
        ? (payload as { voices?: unknown; data?: unknown })
        : {};
    const raw = Array.isArray(payloadList.voices)
      ? payloadList.voices
      : Array.isArray(payloadList.data)
        ? payloadList.data
        : [];
    const seen = new Set<string>();
    const voices: SpeechVoice[] = [];
    for (const entry of raw) {
      const id =
        typeof entry === "string"
          ? entry
          : entry && typeof entry === "object" && typeof (entry as { id?: unknown }).id === "string"
            ? (entry as { id: string }).id
            : undefined;
      if (!id || seen.has(id)) continue;
      seen.add(id);
      const name =
        entry && typeof entry === "object" && typeof (entry as { name?: unknown }).name === "string"
          ? (entry as { name: string }).name
          : undefined;
      voices.push({ id, ...(name ? { name } : {}) });
    }
    return voices;
  }

  /**
   * Prepare text without synthesizing audio. The returned id can be sent to
   * `synthesize` so the summary model is not called twice.
   */
  async prepare(input: {
    text: string;
    summarize?: boolean;
    refresh?: boolean;
  }): Promise<SpeechPreview> {
    const config = this.configured();
    const reply = this.settings.config().reply;
    const contentKey = preparedContentKey(
      input.text,
      input.summarize,
      config,
      reply,
    );
    if (input.refresh) {
      this.preparedByContent.delete(contentKey);
    } else {
      const existingID = this.preparedByContent.get(contentKey);
      const existing = existingID
        ? this.prepared.get(existingID)
        : undefined;
      if (existing && existing.expiresAt > Date.now()) {
        this.prunePrepared();
        return {
          id: existingID!,
          ...previewNotes(existing.document),
        };
      }
      this.preparedByContent.delete(contentKey);
    }

    const document = await this.prepareDocument(
      input.text,
      input.summarize,
      config,
    );
    this.prunePrepared();
    const id = randomUUID();
    this.prepared.set(id, {
      document,
      expiresAt: Date.now() + PREPARED_TTL_MS,
    });
    this.preparedByContent.set(contentKey, id);
    this.prunePrepared();
    return { id, ...previewNotes(document) };
  }

  /**
   * Stream the spoken rewrite as the formatter writes it.
   *
   * The first complete sentence is yielded as soon as it is ready, so the
   * client can start TTS while the rest of the rewrite is still generating.
   * When no spoken version is used, this yields done only and the client uses
   * the prepared id for the existing chunked path.
   */
  async *prepareStream(input: {
    text: string;
    summarize?: boolean;
    refresh?: boolean;
    signal?: AbortSignal;
  }): AsyncGenerator<SpeechStreamEvent> {
    const config = this.configured();
    const reply = this.settings.config().reply;
    const useSummary = input.summarize ?? config.summarize;
    const contentKey = preparedContentKey(
      input.text,
      input.summarize,
      config,
      reply,
    );
    if (!input.refresh) {
      const existingID = this.preparedByContent.get(contentKey);
      const existing = existingID ? this.prepared.get(existingID) : undefined;
      if (existing && existing.expiresAt > Date.now()) {
        this.prunePrepared();
        const preview = {
          id: existingID!,
          ...previewNotes(existing.document),
        };
        if (existing.document.notes.summaryUsed) {
          for (const [index, segment] of existing.document.segments.entries()) {
            yield { type: "segment", index, text: segment };
          }
        }
        yield { type: "done", preview };
        return;
      }
    }
    this.preparedByContent.delete(contentKey);

    if (
      !useSummary ||
      !reply.enabled ||
      !reply.baseUrl.trim() ||
      !reply.model.trim()
    ) {
      const preview = await this.prepare({
        text: input.text,
        summarize: input.summarize,
      });
      yield { type: "done", preview };
      return;
    }

    const stripped = stripMarkdownForSpeech(input.text);
    const segmenter = createSpeechStreamSegmenter({
      firstChunkChars: STREAM_FIRST_CHUNK_CHARS,
      chunkChars: STREAM_CHUNK_CHARS,
      maxChars: SPEECH_MAX_CHARS,
    });
    const prompt = buildSpeechSummaryPrompt({
      rawText: input.text,
      strippedText: stripped.text,
      codeBlocks: stripped.codeBlocks,
      inlineCode: stripped.inlineCode,
      tables: stripped.tables,
      images: stripped.images,
      urls: stripped.urls,
      maxChars: Math.min(SPEECH_MAX_CHARS, SUMMARY_PROMPT_CHAR_LIMIT),
    });
    const timeout = AbortSignal.timeout(
      Math.min(
        Math.max(reply.timeoutMs, SUMMARY_MIN_TIMEOUT_MS),
        SUMMARY_TIMEOUT_MS,
      ),
    );
    const signal = input.signal
      ? AbortSignal.any([input.signal, timeout])
      : timeout;
    let emitted = 0;
    let partial = false;
    try {
      const response = await this.fetchImpl(
        `${trimSlash(reply.baseUrl)}/chat/completions`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Accept: "text/event-stream",
            ...(reply.apiKey
              ? { Authorization: `Bearer ${reply.apiKey}` }
              : {}),
          },
          body: JSON.stringify({
            model: reply.model,
            messages: [{ role: "user", content: prompt }],
            temperature: 0.1,
            max_tokens: SUMMARY_MAX_TOKENS,
            stream: true,
            ...(reply.disableThinking
              ? { chat_template_kwargs: { enable_thinking: false } }
              : {}),
          }),
          signal,
        },
      );
      if (!response.ok) {
        throw new Error(`formatter HTTP ${response.status}`);
      }
      const contentType = response.headers.get("content-type") ?? "";
      if (contentType.includes("text/event-stream")) {
        if (!response.body) throw new Error("formatter returned no body");
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        let stopped = false;
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          let boundary = buffer.indexOf("\n\n");
          while (boundary !== -1) {
            const chunk = buffer.slice(0, boundary);
            buffer = buffer.slice(boundary + 2);
            boundary = buffer.indexOf("\n\n");
            const data = chunk
              .split("\n")
              .filter((line) => line.startsWith("data:"))
              .map((line) => line.slice(5).trim())
              .join("");
            if (!data || data === "[DONE]") continue;
            let parsed: unknown;
            try {
              parsed = JSON.parse(data);
            } catch {
              continue;
            }
            const delta = (parsed as {
              choices?: Array<{ delta?: { content?: unknown } }>;
            }).choices?.[0]?.delta?.content;
            const text = contentText(delta);
            if (!text) continue;
            for (const segment of segmenter.push(text)) {
              yield { type: "segment", index: emitted, text: segment };
              emitted += 1;
            }
            if (segmenter.truncated) {
              stopped = true;
              break;
            }
          }
          if (stopped) {
            await reader.cancel().catch(() => undefined);
            break;
          }
        }
      } else {
        const payload = (await response.json().catch(() => undefined)) as {
          choices?: Array<{ message?: { content?: unknown } }>;
        };
        const text = contentText(payload?.choices?.[0]?.message?.content);
        if (text) {
          for (const segment of segmenter.push(text)) {
            yield { type: "segment", index: emitted, text: segment };
            emitted += 1;
          }
        }
      }
      for (const segment of segmenter.flush()) {
        yield { type: "segment", index: emitted, text: segment };
        emitted += 1;
      }
    } catch (error) {
      if (input.signal?.aborted) return;
      partial = emitted > 0;
      this.logger.warn("Speech formatter stream failed", {
        characters: input.text.length,
        partial,
        error: error instanceof Error ? error.message : String(error),
      });
    }

    if (emitted === 0) {
      const fallback = await this.prepare({
        text: input.text,
        summarize: false,
      });
      const stored = this.prepared.get(fallback.id);
      if (!stored) {
        this.preparedByContent.set(contentKey, fallback.id);
        yield {
          type: "done",
          preview: {
            ...fallback,
            summaryRequested: true,
            summaryFailed: true,
          },
        };
        return;
      }
      // Keep a separate copy so a later plain prepare of the same text does
      // not inherit the failed-summary notes.
      const document: SpeechTextDocument = {
        ...stored.document,
        notes: {
          ...stored.document.notes,
          summaryRequested: true,
          summaryFailed: true,
        },
      };
      const id = randomUUID();
      this.prepared.set(id, {
        document,
        expiresAt: Date.now() + PREPARED_TTL_MS,
      });
      this.preparedByContent.set(contentKey, id);
      yield {
        type: "done",
        preview: { id, ...previewNotes(document) },
      };
      return;
    }

    const text = segmenter.text;
    const document: SpeechTextDocument = {
      text,
      segments: [...segmenter.segments],
      notes: {
        originalChars: input.text.length,
        spokenChars: text.length,
        codeBlocks: stripped.codeBlocks,
        inlineCode: stripped.inlineCode,
        tables: stripped.tables,
        images: stripped.images,
        urls: stripped.urls,
        htmlTags: stripped.htmlTags,
        emoji: stripped.emoji,
        summaryRequested: true,
        summaryUsed: true,
        summaryFailed: false,
        truncated: segmenter.truncated,
        stageFailures: 0,
      },
    };
    const id = randomUUID();
    this.prepared.set(id, {
      document,
      expiresAt: Date.now() + PREPARED_TTL_MS,
    });
    this.preparedByContent.set(contentKey, id);
    this.prunePrepared();
    yield {
      type: "done",
      preview: { id, ...previewNotes(document) },
    };
    if (partial) {
      this.logger.warn("Speech formatter stopped early", {
        characters: text.length,
        segments: segmenter.segments.length,
      });
    }
  }

  async synthesize(
    input: SpeechSynthesisInput,
  ): Promise<SpeechSynthesisResult> {
    const config = this.configured();
    let document: SpeechTextDocument;
    let chunkIndex: number | undefined;

    if (input.preparedId) {
      const prepared = this.prepared.get(input.preparedId);
      if (!prepared || prepared.expiresAt <= Date.now()) {
        this.prepared.delete(input.preparedId);
        throw new AppError(
          "speech_prepared_expired",
          "The spoken text expired; press Listen again",
          409,
          { retryable: true, details: { reason: "expired" } },
        );
      }
      document = prepared.document;
      if (input.chunk !== undefined) {
        if (
          !Number.isInteger(input.chunk) ||
          input.chunk < 0 ||
          input.chunk >= document.segments.length
        ) {
          throw new AppError(
            "speech_chunk_invalid",
            "The requested speech chunk is out of range",
            400,
            {
              details: {
                chunk: input.chunk,
                chunks: document.segments.length,
              },
            },
          );
        }
        chunkIndex = input.chunk;
      }
    } else if (input.text) {
      if (input.chunk !== undefined) {
        throw new AppError(
          "speech_chunk_invalid",
          "Prepared text is required for chunked speech",
          400,
          { details: { reason: "unprepared_chunk" } },
        );
      }
      document = await this.prepareDocument(
        input.text,
        input.summarize,
        config,
      );
    } else {
      throw new AppError(
        "speech_empty",
        "The message has no speakable text",
        422,
        { details: { reason: "empty" } },
      );
    }

    const chunkCount = document.segments.length;
    const speechText =
      chunkIndex !== undefined
        ? document.segments[chunkIndex]!
        : document.text;
    const audioKey = input.preparedId
      ? `${input.preparedId}:${chunkIndex ?? "whole"}:${speechAudioKey(config)}`
      : `text:${createHash("sha256").update(speechText).digest("hex").slice(0, 24)}:${speechAudioKey(config)}`;
    const cachedAudio = audioKey
      ? this.audioCache.get(audioKey)
      : undefined;
    if (cachedAudio && cachedAudio.expiresAt > Date.now()) {
      return {
        audio: cachedAudio.audio,
        mimeType: cachedAudio.mimeType,
        model: config.model,
        voice: config.voice,
        format: config.format,
        document,
        ...(chunkIndex !== undefined ? { chunkIndex } : {}),
        chunkCount,
      };
    }
    if (cachedAudio) this.audioCache.delete(audioKey!);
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
            input: speechText,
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
        characters: speechText.length,
        chunk: chunkIndex,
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
    if (audioKey) {
      this.audioCache.set(audioKey, {
        audio,
        mimeType,
        expiresAt: Date.now() + PREPARED_TTL_MS,
        bytes: audio.byteLength,
      });
      this.pruneAudio();
    }
    this.logger.info("Synthesized speech", {
      model: config.model,
      voice: config.voice,
      format: config.format,
      characters: speechText.length,
      chunk: chunkIndex,
      chunks: chunkCount,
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
      ...(chunkIndex !== undefined ? { chunkIndex } : {}),
      chunkCount,
    };
  }

  private async prepareDocument(
    text: string,
    summarizeRequest: boolean | undefined,
    config: AssistantSpeechConfig,
  ): Promise<SpeechTextDocument> {
    const useSummary = summarizeRequest ?? config.summarize;
    const summarize: SpeechSummarizer | undefined = useSummary
      ? (request) =>
          this.summarize({
            ...request,
            // Tell the model a stricter ceiling than the hard cap, leaving
            // room for overshoot before the answer is truncated.
            maxChars: Math.min(request.maxChars, SUMMARY_PROMPT_CHAR_LIMIT),
          })
      : undefined;
    const document = await prepareSpeech(text, {
      firstChunkChars: FIRST_CHUNK_CHARS,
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
    return document;
  }

  private prunePrepared(now = Date.now()): void {
    for (const [id, entry] of this.prepared) {
      if (entry.expiresAt <= now) this.prepared.delete(id);
    }
    for (const [key, id] of this.preparedByContent) {
      if (!this.prepared.has(id)) this.preparedByContent.delete(key);
    }
    while (this.prepared.size > MAX_PREPARED) {
      const oldest = this.prepared.keys().next().value;
      if (!oldest) break;
      this.prepared.delete(oldest);
    }
  }

  private pruneAudio(now = Date.now()): void {
    let bytes = 0;
    for (const [key, entry] of this.audioCache) {
      if (entry.expiresAt <= now) {
        this.audioCache.delete(key);
        continue;
      }
      bytes += entry.bytes;
    }
    while (bytes > MAX_CACHED_AUDIO_BYTES && this.audioCache.size > 0) {
      const oldest = this.audioCache.keys().next().value;
      if (!oldest) break;
      const entry = this.audioCache.get(oldest);
      if (entry) bytes -= entry.bytes;
      this.audioCache.delete(oldest);
    }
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
            temperature: 0.1,
            max_tokens: SUMMARY_MAX_TOKENS,
            stream: false,
            ...(config.disableThinking
              ? { chat_template_kwargs: { enable_thinking: false } }
              : {}),
          }),
          signal: AbortSignal.timeout(
            Math.min(
              Math.max(config.timeoutMs, SUMMARY_MIN_TIMEOUT_MS),
              SUMMARY_TIMEOUT_MS,
            ),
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

function speechAudioKey(config: AssistantSpeechConfig): string {
  return createHash("sha256")
    .update(
      [
        config.baseUrl,
        config.model,
        config.voice,
        config.format,
        String(config.speed),
      ].join("|"),
    )
    .digest("hex")
    .slice(0, 16);
}

function preparedContentKey(
  text: string,
  summarizeRequest: boolean | undefined,
  speech: AssistantSpeechConfig,
  reply: AssistantReplyConfig,
): string {
  const useSummary = summarizeRequest ?? speech.summarize;
  const fingerprint = [
    useSummary ? "summary" : "plain",
    useSummary && speech.alwaysSummarize ? "always" : "useful",
    reply.enabled ? "reply-on" : "reply-off",
    reply.baseUrl,
    reply.model,
    reply.disableThinking ? "no-thinking" : "thinking",
  ].join("|");
  return createHash("sha256")
    .update(fingerprint)
    .update("\0")
    .update(text)
    .digest("hex");
}

function contentText(value: unknown): string {
  if (typeof value === "string") return value;
  if (Array.isArray(value)) {
    return value
      .map((part) =>
        part && typeof part === "object" && typeof (part as { text?: unknown }).text === "string"
          ? (part as { text: string }).text
          : "",
      )
      .join("");
  }
  return "";
}

function previewNotes(
  document: SpeechTextDocument,
): Omit<SpeechPreview, "id"> {
  return {
    text: document.text,
    segments: document.segments,
    characters: document.text.length,
    originalCharacters: document.notes.originalChars,
    summaryRequested: document.notes.summaryRequested,
    summaryUsed: document.notes.summaryUsed,
    summaryFailed: document.notes.summaryFailed,
    codeSkipped: document.notes.codeBlocks > 0 || document.notes.tables > 0,
    truncated: document.notes.truncated,
  };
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
