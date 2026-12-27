import { createHash, randomUUID } from "node:crypto";
import {
  buildSpeechSummaryPrompt,
  createSpeechStreamSegmenter,
  findRunawayRepetition,
  prepareSpeech,
  SPEECH_FORMATTER_SYSTEM_PROMPT,
  stripMarkdownForSpeech,
  trimRunawayRepetition,
  type SpeechSummarizer,
  type SpeechSummaryRequest,
  type SpeechTextDocument,
} from "@amoshydra/oktoso-speech";
import type {
  AssistantSpeechConfig,
  AssistantSpeechFormatterConfig,
  SpeechFormat,
  SpeechPreview,
  SpeechStreamEvent,
  SpeechVoice,
} from "@amoshydra/oktoso-contracts";
import { AppError } from "../domain/errors";
import {
  isKokoroSpeechConfig,
  speechEngineCapabilities,
} from "../domain/speech-capabilities";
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
  /** Report rejected inline voice tags so the client can split by script. */
  splitVoiceTags?: boolean;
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

export interface SpeechStreamSynthesisResult {
  stream: ReadableStream<Uint8Array>;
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
    const capabilities = speechEngineCapabilities(config);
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
      const rawGender =
        entry && typeof entry === "object"
          ? (entry as { gender?: unknown }).gender
          : undefined;
      const gender: SpeechVoice["gender"] =
        capabilities.voiceGender &&
        (rawGender === "female" || rawGender === "male")
          ? rawGender
          : undefined;
      voices.push({
        id,
        ...(name ? { name } : {}),
        ...(gender ? { gender } : {}),
      });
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
    const streaming = speechEngineCapabilities(config).streaming;
    const formatter = this.formatterConfig();
    const contentKey = preparedContentKey(
      input.text,
      input.summarize,
      config,
      formatter,
    );
    if (input.refresh) {
      this.preparedByContent.delete(contentKey);
    } else {
      const cached = this.cachedPrepared(contentKey);
      if (cached) {
        return {
          id: cached.id,
          ...previewNotes(cached.document, streaming),
        };
      }
    }

    const document = await this.prepareDocument(
      input.text,
      input.summarize,
      config,
    );
    return this.storePrepared(document, contentKey, streaming);
  }

  /**
   * Stream the spoken rewrite as the formatter writes it.
   *
   * The first complete sentence is yielded as soon as it is ready, so the
   * client can start TTS while the rest of the rewrite is still generating.
   * Streaming engines open a native stream on the first segment; non-streaming
   * engines synthesize each segment as a chunk. When no spoken version is
   * used, this yields done only and the client uses the prepared id.
   */
  async *prepareStream(input: {
    text: string;
    summarize?: boolean;
    refresh?: boolean;
    signal?: AbortSignal;
  }): AsyncGenerator<SpeechStreamEvent> {
    const config = this.configured();
    const streaming = speechEngineCapabilities(config).streaming;
    const formatter = this.formatterConfig();
    const useSummary = input.summarize ?? config.summarize;
    const contentKey = preparedContentKey(
      input.text,
      input.summarize,
      config,
      formatter,
    );
    if (!input.refresh) {
      const cached = this.cachedPrepared(contentKey);
      if (cached) {
        const preview = {
          id: cached.id,
          ...previewNotes(cached.document, streaming),
        };
        if (cached.document.notes.summaryUsed) {
          for (const [index, segment] of cached.document.segments.entries()) {
            yield {
              type: "segment",
              index,
              text: segment,
              ...(streaming ? { streaming: true } : {}),
            };
          }
        }
        yield { type: "done", preview };
        return;
      }
    } else {
      this.preparedByContent.delete(contentKey);
    }

    if (!useSummary || !formatter) {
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
    const summaryRequest: SpeechSummaryRequest = {
      rawText: input.text,
      strippedText: stripped.text,
      codeBlocks: stripped.codeBlocks,
      inlineCode: stripped.inlineCode,
      tables: stripped.tables,
      images: stripped.images,
      urls: stripped.urls,
      maxChars: Math.min(SPEECH_MAX_CHARS, SUMMARY_PROMPT_CHAR_LIMIT),
    };
    let emitted = 0;
    let partial = false;
    const emitSegment = function* (
      segment: string,
    ): Generator<SpeechStreamEvent> {
      for (const part of splitKokoroSegments([segment], config)) {
        yield {
          type: "segment",
          index: emitted,
          text: part,
          ...(streaming ? { streaming: true } : {}),
        };
        emitted += 1;
      }
    };
    try {
      for await (const text of this.formatReply(summaryRequest, {
        stream: true,
        signal: input.signal,
      })) {
        for (const segment of segmenter.push(text)) {
          yield* emitSegment(segment);
        }
        if (segmenter.truncated) break;
      }
      for (const segment of segmenter.flush()) {
        yield* emitSegment(segment);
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
      yield {
        type: "done",
        preview: this.storePrepared(document, contentKey, streaming),
      };
      return;
    }

    const text = segmenter.text;
    const document: SpeechTextDocument = {
      text,
      segments: splitKokoroSegments([...segmenter.segments], config),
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
    yield {
      type: "done",
      preview: this.storePrepared(document, contentKey, streaming),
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
    const plans = speechRequestPlans(speechText, config);
    const instruct = voiceInstructFor(config);
    let plan = plans[0]!;
    const requestBody = (candidate: SpeechRequestPlan) =>
      JSON.stringify({
        model: config.model,
        input: candidate.text,
        voice: candidate.voice,
        response_format: config.format,
        speed: config.speed,
        stream: false,
        ...(instruct ? { instruct } : {}),
        ...(candidate.langCode ? { lang_code: candidate.langCode } : {}),
        ...(candidate.allowVoiceTags ? { allow_voice_tags: true } : {}),
      });
    const send = (candidate: SpeechRequestPlan) =>
      this.fetchImpl(`${trimSlash(config.baseUrl)}/audio/speech`, {
        method: "POST",
        headers: {
          Accept: SPEECH_MIME[config.format],
          "Content-Type": "application/json",
          ...(config.apiKey
            ? { Authorization: `Bearer ${config.apiKey}` }
            : {}),
        },
        body: requestBody(candidate),
        signal,
      });
    let response: Response;
    try {
      let planIndex = 0;
      for (;;) {
        plan = plans[planIndex]!;
        response = await send(plan);
        if (response.ok) break;
        const canRetry =
          (response.status === 400 || response.status === 422) &&
          planIndex + 1 < plans.length;
        if (!canRetry) break;
        const rejected = response.status;
        await response.body?.cancel().catch(() => undefined);
        planIndex += 1;
        this.logger.debug("Speech engine rejected language request; retrying", {
          model: config.model,
          voice: plan.voice,
          langCode: plan.langCode,
          voiceTags: plan.allowVoiceTags,
          status: rejected,
        });
      }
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
      voice: plan.voice,
      format: config.format,
      characters: speechText.length,
      chunk: chunkIndex,
      chunks: chunkCount,
      ...(plan.langCode ? { langCode: plan.langCode } : {}),
      ...(plan.allowVoiceTags ? { voiceTags: true } : {}),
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

  /**
   * Open a streaming synthesis response. Used by `/api/v1/speech/stream` for
   * engines that emit audio progressively (Qwen token-level MP3 streaming).
   */
  async stream(
    input: SpeechSynthesisInput,
  ): Promise<SpeechStreamSynthesisResult> {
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
    const streamChunkCount = chunkIndex !== undefined ? chunkCount : 1;
    const speechText =
      chunkIndex !== undefined
        ? document.segments[chunkIndex]!
        : document.text;
    const audioKey = input.preparedId
      ? `${input.preparedId}:${chunkIndex ?? "whole"}:${speechAudioKey(config)}`
      : `text:${createHash("sha256").update(speechText).digest("hex").slice(0, 24)}:${speechAudioKey(config)}`;
    const cachedAudio = this.audioCache.get(audioKey);
    if (cachedAudio && cachedAudio.expiresAt > Date.now()) {
      this.logger.info("Served cached speech stream", {
        model: config.model,
        voice: config.voice,
        characters: speechText.length,
        chunk: chunkIndex,
        chunks: streamChunkCount,
        bytes: cachedAudio.bytes,
      });
      return {
        stream: streamFromBytes(cachedAudio.audio),
        mimeType: cachedAudio.mimeType,
        model: config.model,
        voice: config.voice,
        format: config.format,
        document,
        ...(chunkIndex !== undefined ? { chunkIndex } : {}),
        chunkCount: streamChunkCount,
      };
    }
    if (cachedAudio) this.audioCache.delete(audioKey);
    const startedAt = Date.now();
    const timeout = AbortSignal.timeout(config.timeoutMs);
    const signal = input.signal
      ? AbortSignal.any([input.signal, timeout])
      : timeout;
    const plans = speechRequestPlans(speechText, config);
    const instruct = voiceInstructFor(config);
    let plan = plans[0]!;
    const requestBody = (candidate: SpeechRequestPlan) =>
      JSON.stringify({
        model: config.model,
        input: candidate.text,
        voice: candidate.voice,
        response_format: config.format,
        speed: config.speed,
        stream: true,
        ...(instruct ? { instruct } : {}),
        ...(candidate.langCode ? { lang_code: candidate.langCode } : {}),
        ...(candidate.allowVoiceTags ? { allow_voice_tags: true } : {}),
      });
    const send = (candidate: SpeechRequestPlan) =>
      this.fetchImpl(`${trimSlash(config.baseUrl)}/audio/speech`, {
        method: "POST",
        headers: {
          Accept: SPEECH_MIME[config.format],
          "Content-Type": "application/json",
          ...(config.apiKey
            ? { Authorization: `Bearer ${config.apiKey}` }
            : {}),
        },
        body: requestBody(candidate),
        signal,
      });
    let response: Response;
    try {
      let planIndex = 0;
      for (;;) {
        plan = plans[planIndex]!;
        response = await send(plan);
        if (response.ok) break;
        if (
          input.splitVoiceTags &&
          plan.allowVoiceTags &&
          (response.status === 400 || response.status === 422)
        ) {
          await response.body?.cancel().catch(() => undefined);
          this.logger.warn("Speech engine rejected inline voice tags", {
            model: config.model,
            status: response.status,
          });
          throw new AppError(
            "speech_voice_tags_unsupported",
            "The speech engine rejected inline voice tags",
            422,
            { details: { reason: "voice_tags", status: response.status } },
          );
        }
        const canRetry =
          (response.status === 400 || response.status === 422) &&
          planIndex + 1 < plans.length;
        if (!canRetry) break;
        const rejected = response.status;
        await response.body?.cancel().catch(() => undefined);
        planIndex += 1;
        this.logger.debug("Speech engine rejected language request; retrying", {
          model: config.model,
          voice: plan.voice,
          langCode: plan.langCode,
          voiceTags: plan.allowVoiceTags,
          status: rejected,
        });
      }
    } catch (error) {
      if (error instanceof AppError) throw error;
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
    if (!response.body) {
      this.logger.warn("Speech endpoint returned no audio stream", {
        model: config.model,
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
    this.logger.info("Opened speech stream", {
      model: config.model,
      voice: plan.voice,
      format: config.format,
      characters: speechText.length,
      chunk: chunkIndex,
      chunks: streamChunkCount,
      ...(plan.langCode ? { langCode: plan.langCode } : {}),
      ...(plan.allowVoiceTags ? { voiceTags: true } : {}),
      summaryUsed: document.notes.summaryUsed,
      truncated: document.notes.truncated,
      durationMs: Date.now() - startedAt,
    });

    return {
      stream: this.cacheAudioStream(audioKey, mimeType, response.body),
      mimeType,
      model: config.model,
      voice: config.voice,
      format: config.format,
      document,
      ...(chunkIndex !== undefined ? { chunkIndex } : {}),
      chunkCount: streamChunkCount,
    };
  }

  private cacheAudioStream(
    audioKey: string,
    mimeType: string,
    body: ReadableStream<Uint8Array>,
  ): ReadableStream<Uint8Array> {
    const reader = body.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    let closed = false;
    return new ReadableStream<Uint8Array>({
      pull: async (controller) => {
        try {
          for (;;) {
            const { done, value } = await reader.read();
            if (closed) return;
            if (done) {
              if (total > 0) {
                const bytes = new Uint8Array(total);
                let offset = 0;
                for (const chunk of chunks) {
                  bytes.set(chunk, offset);
                  offset += chunk.byteLength;
                }
                this.audioCache.set(audioKey, {
                  audio: bytes.buffer as ArrayBuffer,
                  mimeType,
                  expiresAt: Date.now() + PREPARED_TTL_MS,
                  bytes: total,
                });
                this.pruneAudio();
              }
              closed = true;
              controller.close();
              return;
            }
            if (value && value.byteLength > 0) {
              chunks.push(value);
              total += value.byteLength;
              controller.enqueue(value);
              return;
            }
          }
        } catch (error) {
          if (!closed) controller.error(error);
          closed = true;
        }
      },
      cancel: (reason) => {
        closed = true;
        chunks.length = 0;
        return reader.cancel(reason);
      },
    });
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
    return {
      ...document,
      segments: splitKokoroSegments(document.segments, config),
    };
  }

  private cachedPrepared(
    contentKey: string,
  ): { id: string; document: SpeechTextDocument } | undefined {
    const id = this.preparedByContent.get(contentKey);
    if (!id) return undefined;
    const entry = this.prepared.get(id);
    if (!entry || entry.expiresAt <= Date.now()) {
      this.preparedByContent.delete(contentKey);
      return undefined;
    }
    this.prunePrepared();
    return { id, document: entry.document };
  }

  private storePrepared(
    document: SpeechTextDocument,
    contentKey: string,
    streaming = false,
  ): SpeechPreview {
    this.prunePrepared();
    const id = randomUUID();
    this.prepared.set(id, {
      document,
      expiresAt: Date.now() + PREPARED_TTL_MS,
    });
    this.preparedByContent.set(contentKey, id);
    this.prunePrepared();
    return { id, ...previewNotes(document, streaming) };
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
   * Resolve the dedicated spoken-formatter config. Returns undefined when it
   * is not configured, so callers fall back to the stripped draft.
   */
  private formatterConfig(): AssistantSpeechFormatterConfig | undefined {
    const formatter = this.settings.config().speech.formatter;
    if (!formatter) return undefined;
    if (!formatter.baseUrl.trim() || !formatter.model.trim()) return undefined;
    return formatter;
  }

  /**
   * Best-effort spoken summary through the configured formatter model. A
   * missing or broken formatter endpoint returns undefined and `prepareSpeech`
   * reads the stripped draft instead.
   */
  private async summarize(
    request: SpeechSummaryRequest,
  ): Promise<string | undefined> {
    try {
      let text = "";
      for await (const delta of this.formatReply(request, { stream: false })) {
        text += delta;
      }
      return text.trim() || undefined;
    } catch {
      return undefined;
    }
  }

  /**
   * One formatter transport for both collection and streaming.
   *
   * `stream` chooses the request/response shape: a JSON completion for batch
   * callers, or SSE deltas for the streaming player. Both modes share the
   * prompt, model parameters, timeout, and content extraction.
   */
  private async *formatReply(
    request: SpeechSummaryRequest,
    options: { stream: boolean; signal?: AbortSignal },
  ): AsyncGenerator<string> {
    const config = this.formatterConfig();
    if (!config || !config.baseUrl.trim() || !config.model.trim()) {
      return;
    }
    const controller = new AbortController();
    const timeout = AbortSignal.timeout(
      Math.min(
        Math.max(config.timeoutMs, SUMMARY_MIN_TIMEOUT_MS),
        SUMMARY_TIMEOUT_MS,
      ),
    );
    const signal = options.signal
      ? AbortSignal.any([options.signal, controller.signal, timeout])
      : AbortSignal.any([controller.signal, timeout]);
    const response = await this.fetchImpl(
      `${trimSlash(config.baseUrl)}/chat/completions`,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: options.stream ? "text/event-stream" : "application/json",
          ...(config.apiKey
            ? { Authorization: `Bearer ${config.apiKey}` }
            : {}),
        },
        body: JSON.stringify({
          model: config.model,
          messages: [
            {
              role: "system",
              content: SPEECH_FORMATTER_SYSTEM_PROMPT,
            },
            {
              role: "user",
              content: buildSpeechSummaryPrompt(request),
            },
          ],
          temperature: 0.1,
          max_tokens: SUMMARY_MAX_TOKENS,
          stream: options.stream,
          ...(config.disableThinking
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
      let output = "";
      let emitted = 0;
      try {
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
            const text = contentText(
              (parsed as {
                choices?: Array<{ delta?: { content?: unknown } }>;
              }).choices?.[0]?.delta?.content,
            );
            if (!text) continue;
            output += text;
            const repetition = findRunawayRepetition(output);
            if (repetition) {
              const safeEnd = Math.max(
                emitted,
                Math.min(repetition.safeEnd, output.length),
              );
              const safe = output.slice(emitted, safeEnd);
              if (safe) yield safe;
              emitted = safeEnd;
              controller.abort();
              await reader.cancel().catch(() => undefined);
              return;
            }
            yield text;
            emitted = output.length;
          }
        }
        const tail = trimRunawayRepetition(output).slice(emitted);
        if (tail) yield tail;
      } finally {
        await reader.cancel().catch(() => undefined);
      }
      return;
    }

    const payload = (await response.json().catch(() => undefined)) as {
      choices?: Array<{ message?: { content?: unknown } }>;
    };
    const text = contentText(payload?.choices?.[0]?.message?.content);
    if (text) yield text;
  }
}

type SpeechLanguage = "en" | "zh" | "ja";
type ScriptKind = "cjk" | "latin";

interface SpeechRequestPlan {
  voice: string;
  text: string;
  langCode?: string;
  allowVoiceTags?: boolean;
}

const HAS_KANA = /[\p{Script=Hiragana}\p{Script=Katakana}]/u;
const HAS_HAN = /\p{Script=Han}/u;
const HAS_LATIN = /\p{Script=Latin}/u;
const HAS_CJK_CHARACTER = /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;
const HAS_LATIN_CHARACTER = /\p{Script=Latin}/u;
const VOICE_GENDER = /^[a-z]([fm])_/i;
const KOKORO_DEFAULT_VOICES: Record<SpeechLanguage, { f: string; m: string }> = {
  en: { f: "af_heart", m: "am_michael" },
  zh: { f: "zf_xiaoxiao", m: "zm_yunxi" },
  ja: { f: "jf_alpha", m: "jm_kumo" },
};

/**
 * Streaming audio is implemented for the Qwen sidecar's token-level MP3
 * stream today; other engines keep the complete-blob path.
 */
function voiceInstructFor(config: AssistantSpeechConfig): string {
  if (!speechEngineCapabilities(config).voiceInstruct) return "";
  return config.instruct.trim();
}

function voiceGender(voice: string): "f" | "m" {
  return VOICE_GENDER.exec(voice.trim())?.[1]?.toLowerCase() === "m"
    ? "m"
    : "f";
}

/**
 * Pick a native Kokoro voice for a language: an explicit language override
 * wins, otherwise keep the configured voice when its prefix already belongs to
 * that language, then fall back to a default matching the voice's gender.
 */
function targetKokoroVoice(
  language: SpeechLanguage,
  voice: string,
  overrides?: AssistantSpeechConfig["languageVoices"],
): string {
  const override =
    language === "zh"
      ? overrides?.zh?.trim()
      : language === "ja"
        ? overrides?.ja?.trim()
        : undefined;
  if (override) return override;
  const first = voice.trim().toLowerCase().charAt(0);
  if (language === "zh" && first === "z") return voice;
  if (language === "ja" && first === "j") return voice;
  if (language === "en" && (first === "a" || first === "b")) return voice;
  return KOKORO_DEFAULT_VOICES[language][voiceGender(voice)];
}

function dominantLanguage(
  text: string,
  cjkLanguage: "zh" | "ja",
): SpeechLanguage {
  const cjk = (text.match(/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/gu) ?? []).length;
  const latinWords = (text.match(/\p{Script=Latin}+/gu) ?? []).length;
  return cjk >= latinWords ? cjkLanguage : "en";
}

function neutralizeVoiceControlTags(text: string): string {
  return text.replace(/\[(?=(?:voice|rate|baserate|pause):)/gi, "");
}

export interface SpeechScriptRun {
  kind: ScriptKind | undefined;
  text: string;
}

const HAS_NUMBER = /\p{N}/u;
const HAS_WHITESPACE = /\s/u;

function takeTrailingNumericPhrase(
  text: string,
): { keep: string; move: string } | undefined {
  let start = text.length;
  while (start > 0) {
    const character = text[start - 1]!;
    if (
      HAS_CJK_CHARACTER.test(character) ||
      HAS_LATIN_CHARACTER.test(character)
    ) {
      break;
    }
    start -= 1;
  }
  const suffix = text.slice(start);
  if (!HAS_NUMBER.test(suffix)) return undefined;
  let firstDigit = -1;
  for (let index = 0; index < suffix.length; index += 1) {
    if (HAS_NUMBER.test(suffix[index]!)) {
      firstDigit = index;
      break;
    }
  }
  if (firstDigit <= 0) return undefined;
  let lastSpace = -1;
  for (let index = 0; index < firstDigit; index += 1) {
    if (HAS_WHITESPACE.test(suffix[index]!)) lastSpace = index;
  }
  if (lastSpace < 0) return undefined;
  const splitAt = start + lastSpace + 1;
  return { keep: text.slice(0, splitAt), move: text.slice(splitAt) };
}

/**
 * Split text into CJK and Latin script runs. Neutral characters (spaces,
 * digits, punctuation) stay with the preceding run; leading neutral text
 * belongs to the first script run so it is spoken by that language's voice.
 * A numeric phrase separated by whitespace before a CJK run moves to that
 * run, so `The total is 100 元` speaks `100 元` with the Chinese voice.
 */
export function speechScriptRuns(text: string): SpeechScriptRun[] {
  const runs: SpeechScriptRun[] = [];
  let leading = "";
  let current: SpeechScriptRun | undefined;
  for (const character of text) {
    const kind: ScriptKind | undefined = HAS_CJK_CHARACTER.test(character)
      ? "cjk"
      : HAS_LATIN_CHARACTER.test(character)
        ? "latin"
        : undefined;
    if (!kind) {
      if (current) current.text += character;
      else leading += character;
      continue;
    }
    if (!current) {
      current = { kind, text: leading + character };
      leading = "";
    } else if (current.kind === kind) {
      current.text += character;
    } else {
      let nextText = character;
      if (current.kind === "latin" && kind === "cjk") {
        const moved = takeTrailingNumericPhrase(current.text);
        if (moved) {
          current.text = moved.keep;
          nextText = moved.move + character;
        }
      }
      runs.push(current);
      current = { kind, text: nextText };
    }
  }
  if (current) runs.push(current);
  else if (leading) runs.push({ kind: undefined, text: leading });
  return runs;
}

/**
 * Split Kokoro chunked-fallback segments at script boundaries so each chunk
 * has one native voice and never needs inline voice tags. Streaming Kokoro
 * keeps whole sentences and uses tags, retrying through these chunks if the
 * engine rejects tags.
 */
function splitKokoroSegments(
  segments: string[],
  config: Pick<
    AssistantSpeechConfig,
    "model" | "voice" | "provider" | "languageVoices"
  >,
): string[] {
  if (!isKokoroSpeechConfig(config) || config.provider !== "kokoro-chunked") {
    return segments;
  }
  return segments.flatMap((segment) => {
    const runs = speechScriptRuns(segment);
    if (runs.length <= 1) return [segment];
    const cjkLanguage: "zh" | "ja" = HAS_KANA.test(segment) ? "ja" : "zh";
    const cjkVoice = targetKokoroVoice(
      cjkLanguage,
      config.voice,
      config.languageVoices,
    );
    const englishVoice = targetKokoroVoice(
      "en",
      config.voice,
      config.languageVoices,
    );
    if (cjkVoice === englishVoice) return [segment];
    return runs.map((run) => run.text);
  });
}

/**
 * Wrap script runs in Kokoro voice tags so one request can mix native voices
 * without splitting the sentence into separate audio parts.
 */
function buildVoiceTaggedText(
  text: string,
  targetForKind: (kind: ScriptKind) => string,
  startingVoice: string,
): string {
  let active = startingVoice;
  let output = "";
  for (const run of speechScriptRuns(text)) {
    if (run.kind) {
      const target = targetForKind(run.kind);
      if (target !== active) {
        output += `[voice:${target}]`;
        active = target;
      }
    }
    output += run.text;
  }
  return output;
}

/**
 * Build the synthesis request sequence.
 *
 * Kokoro derives the phonemizer from the voice prefix. An English voice on
 * Chinese text runs the English G2P and espeak pronounces every Han character
 * as "Chinese letter", while a Chinese voice on English text drops the Latin
 * words. Kokoro therefore gets a native voice per language; mixed scripts use
 * voice tags inside one request so the audio stays continuous. Non-Kokoro
 * engines keep the configured voice and use `lang_code`, retrying without
 * language fields when the engine rejects them.
 */
function speechRequestPlans(
  text: string,
  config: AssistantSpeechConfig,
): SpeechRequestPlan[] {
  const plans: SpeechRequestPlan[] = [];
  const add = (plan: SpeechRequestPlan): void => {
    if (
      plans.some(
        (existing) =>
          existing.voice === plan.voice &&
          existing.text === plan.text &&
          existing.langCode === plan.langCode &&
          Boolean(existing.allowVoiceTags) === Boolean(plan.allowVoiceTags),
      )
    ) {
      return;
    }
    plans.push(plan);
  };
  const configured = config.voice;
  const hasKana = HAS_KANA.test(text);
  const hasHan = HAS_HAN.test(text);
  const hasLatin = HAS_LATIN.test(text);
  const cjkLanguage: "zh" | "ja" | undefined = hasKana
    ? "ja"
    : hasHan
      ? "zh"
      : undefined;

  if (!isKokoroSpeechConfig(config)) {
    if (cjkLanguage) {
      add({
        voice: configured,
        text,
        langCode: cjkLanguage === "zh" ? "z" : "j",
      });
      add({ voice: configured, text });
    } else {
      add({ voice: configured, text });
    }
    return plans;
  }

  if (!cjkLanguage) {
    const first = configured.trim().toLowerCase().charAt(0);
    if (first === "z" || first === "j") {
      add({
        voice: targetKokoroVoice("en", configured, config.languageVoices),
        text,
      });
      add({ voice: configured, text, langCode: "a" });
      add({ voice: configured, text });
    } else {
      add({ voice: configured, text });
    }
    return plans;
  }

  const cjkVoice = targetKokoroVoice(
    cjkLanguage,
    configured,
    config.languageVoices,
  );
  if (hasLatin) {
    const englishVoice = targetKokoroVoice(
      "en",
      configured,
      config.languageVoices,
    );
    if (englishVoice !== cjkVoice) {
      const source = neutralizeVoiceControlTags(text);
      const tagged = buildVoiceTaggedText(
        source,
        (kind) => (kind === "cjk" ? cjkVoice : englishVoice),
        configured,
      );
      if (tagged !== source) {
        add({ voice: configured, text: tagged, allowVoiceTags: true });
      }
    }
    const dominant = dominantLanguage(text, cjkLanguage);
    const dominantVoice = targetKokoroVoice(
      dominant,
      configured,
      config.languageVoices,
    );
    add({ voice: dominantVoice, text });
    if (dominantVoice !== configured) add({ voice: configured, text });
    return plans;
  }

  add({ voice: cjkVoice, text });
  if (cjkVoice !== configured) {
    add({
      voice: configured,
      text,
      langCode: cjkLanguage === "zh" ? "z" : "j",
    });
    add({ voice: configured, text });
  }
  return plans;
}

function speechAudioKey(config: AssistantSpeechConfig): string {
  return createHash("sha256")
    .update(
      [
        config.baseUrl,
        config.model,
        config.voice,
        config.provider,
        config.format,
        String(config.speed),
        config.instruct.trim(),
        config.languageVoices.zh.trim(),
        config.languageVoices.ja.trim(),
      ].join("|"),
    )
    .digest("hex")
    .slice(0, 16);
}

function preparedContentKey(
  text: string,
  summarizeRequest: boolean | undefined,
  speech: AssistantSpeechConfig,
  formatter: AssistantSpeechFormatterConfig | undefined,
): string {
  const useSummary = summarizeRequest ?? speech.summarize;
  const fingerprint = [
    useSummary ? "summary" : "plain",
    useSummary && speech.alwaysSummarize ? "always" : "useful",
    formatter ? "formatter-on" : "formatter-off",
    formatter?.baseUrl ?? "",
    formatter?.model ?? "",
    formatter
      ? formatter.disableThinking
        ? "no-thinking"
        : "thinking"
      : "",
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

function streamFromBytes(audio: ArrayBuffer): ReadableStream<Uint8Array> {
  const bytes = new Uint8Array(audio);
  return new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(bytes);
      controller.close();
    },
  });
}

function previewNotes(
  document: SpeechTextDocument,
  streaming = false,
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
    ...(streaming ? { streaming: true } : {}),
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
