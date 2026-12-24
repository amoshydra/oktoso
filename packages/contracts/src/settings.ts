import { z } from "zod";

export const DEFAULT_REPLY_BASE_URL = "http://127.0.0.1:8080/v1";
export const DEFAULT_REPLY_MODEL = "gemma-3-4b-it";
export const DEFAULT_REPLY_TIMEOUT_MS = 8_000;
export const DEFAULT_TRANSCRIPTION_TIMEOUT_MS = 20_000;
export const DEFAULT_SPEECH_MODEL = "kokoro";
export const DEFAULT_SPEECH_VOICE = "af_heart";
export const DEFAULT_SPEECH_TIMEOUT_MS = 90_000;
export const DEFAULT_SPEECH_FORMATTER_TIMEOUT_MS = 60_000;
export const MAX_SPEECH_TEXT = 20_000;

export const zAssistantReplyConfig = z.object({
  enabled: z.boolean(),
  baseUrl: z.string(),
  model: z.string(),
  apiKey: z.string().optional(),
  disableThinking: z.boolean().default(true),
  timeoutMs: z.number().int().min(1_000).max(60_000),
});

export const zAssistantTranscriptionConfig = z.object({
  enabled: z.boolean(),
  baseUrl: z.string(),
  model: z.string(),
  /** Optional language hint passed to /audio/transcriptions. */
  language: z.string().max(16).default(""),
  apiKey: z.string().optional(),
  timeoutMs: z.number().int().min(1_000).max(120_000),
});

export const zSpeechFormat = z.enum([
  "mp3",
  "wav",
  "opus",
  "flac",
  "aac",
  "pcm",
]);

/**
 * Dedicated endpoint/model for spoken-version formatting. Spoken rewrite
 * always uses this dedicated config; when unconfigured, cleaned text is read.
 */
export const zAssistantSpeechFormatterConfig = z.object({
  baseUrl: z.string(),
  model: z.string(),
  apiKey: z.string().optional(),
  disableThinking: z.boolean().default(true),
  timeoutMs: z.number().int().min(1_000).max(60_000),
});

export const zSpeechLanguageVoices = z.object({
  zh: z.string().default(""),
  ja: z.string().default(""),
});

export const zSpeechProvider = z.enum(["kokoro-stream", "kokoro-chunked"]);

export const zAssistantSpeechConfig = z.object({
  enabled: z.boolean(),
  baseUrl: z.string(),
  model: z.string(),
  voice: z.string(),
  /** Kokoro transport: native HTTP audio stream or client-side chunks. */
  provider: zSpeechProvider.default("kokoro-stream"),
  format: zSpeechFormat,
  speed: z.number().min(0.25).max(4),
  timeoutMs: z.number().int().min(1_000).max(180_000),
  /** Use the spoken formatter to condense long or code-heavy replies. */
  summarize: z.boolean().default(true),
  /** Also summarize short prose, not just long or code-heavy replies. */
  alwaysSummarize: z.boolean().default(false),
  /** Optional style guidance for engines that support voice instructions. */
  instruct: z.string().max(2_000).default(""),
  /** Per-language Kokoro voice overrides; blank auto-matches the main voice. */
  languageVoices: zSpeechLanguageVoices.default({ zh: "", ja: "" }),
  /** Dedicated spoken-formatter config; unconfigured means read cleaned text. */
  formatter: zAssistantSpeechFormatterConfig.optional(),
  apiKey: z.string().optional(),
});

export const zAssistantAgentConfig = z.object({
  enabled: z.boolean().default(true),
  baseUrl: z.string().default(""),
  model: z.string().default(""),
  apiKey: z.string().optional(),
  timeoutMs: z.number().int().min(5_000).max(600_000).default(90_000),
  maxContextMessages: z.number().int().min(4).max(200).default(40),
  allowWrite: z.boolean().default(false),
});

export const zAssistantConfig = z.object({
  agent: zAssistantAgentConfig.default({
    enabled: true,
    baseUrl: "",
    model: "",
    timeoutMs: 90_000,
    maxContextMessages: 40,
    allowWrite: false,
  }),
  /** Reply suggestions for the web/laptop surface. */
  reply: zAssistantReplyConfig,
  /** Optional separate reply-suggestion config for Even G2; inherits reply when unset. */
  g2Reply: zAssistantReplyConfig.optional(),
  transcription: zAssistantTranscriptionConfig,
  speech: zAssistantSpeechConfig.default({
    enabled: false,
    baseUrl: "",
    model: DEFAULT_SPEECH_MODEL,
    voice: DEFAULT_SPEECH_VOICE,
    provider: "kokoro-stream",
    format: "mp3",
    speed: 1,
    timeoutMs: DEFAULT_SPEECH_TIMEOUT_MS,
    summarize: true,
    alwaysSummarize: false,
    instruct: "",
    languageVoices: { zh: "", ja: "" },
  }),
});

const zSpeechCapabilities = z.object({
  /** Engine accepts a per-request voice style instruction. */
  voiceInstruct: z.boolean(),
  /** Engine voice list carries male/female metadata. */
  voiceGender: z.boolean(),
  /** Engine supports per-language voice overrides for mixed scripts. */
  languageVoices: z.boolean(),
  /** Engine can emit progressive audio for the configured format. */
  streaming: z.boolean(),
});

const zAssistantReplyView = z.object({
  enabled: z.boolean(),
  baseUrl: z.string(),
  model: z.string(),
  timeoutMs: z.number().int(),
  hasApiKey: z.boolean(),
  disableThinking: z.boolean(),
});

export const zAssistantView = z.object({
  agent: z
    .object({
      enabled: z.boolean(),
      baseUrl: z.string(),
      model: z.string(),
      timeoutMs: z.number().int(),
      maxContextMessages: z.number().int(),
      allowWrite: z.boolean(),
      hasApiKey: z.boolean(),
    })
    .optional(),
  reply: zAssistantReplyView,
  g2Reply: zAssistantReplyView.optional(),
  transcription: z.object({
    enabled: z.boolean(),
    baseUrl: z.string(),
    model: z.string(),
    language: z.string(),
    timeoutMs: z.number().int(),
    hasApiKey: z.boolean(),
  }),
  speech: z.object({
    enabled: z.boolean(),
    baseUrl: z.string(),
    model: z.string(),
    voice: z.string(),
    provider: zSpeechProvider,
    format: zSpeechFormat,
    speed: z.number(),
    timeoutMs: z.number().int(),
    summarize: z.boolean(),
    alwaysSummarize: z.boolean(),
    instruct: z.string(),
    languageVoices: zSpeechLanguageVoices,
    capabilities: zSpeechCapabilities,
    hasApiKey: z.boolean(),
    formatter: z.object({
      /** Dedicated formatter endpoint and model are configured. */
      enabled: z.boolean(),
      baseUrl: z.string(),
      model: z.string(),
      timeoutMs: z.number().int(),
      hasApiKey: z.boolean(),
      disableThinking: z.boolean(),
    }),
  }),
});

export const zAssistantReplyInput = z.object({
  enabled: z.boolean().optional(),
  baseUrl: z.string().optional(),
  model: z.string().optional(),
  apiKey: z.string().nullable().optional(),
  disableThinking: z.boolean().optional(),
  timeoutMs: z.number().int().min(1_000).max(60_000).optional(),
});

export const zAssistantTranscriptionInput = z.object({
  enabled: z.boolean().optional(),
  baseUrl: z.string().optional(),
  model: z.string().optional(),
  language: z.string().max(16).optional(),
  apiKey: z.string().nullable().optional(),
  timeoutMs: z.number().int().min(1_000).max(120_000).optional(),
});

export const zAssistantAgentInput = z.object({
  enabled: z.boolean().optional(),
  baseUrl: z.string().optional(),
  model: z.string().optional(),
  apiKey: z.string().nullable().optional(),
  timeoutMs: z.number().int().min(5_000).max(600_000).optional(),
  maxContextMessages: z.number().int().min(4).max(200).optional(),
  allowWrite: z.boolean().optional(),
});

export const zAssistantSpeechFormatterInput = z.object({
  baseUrl: z.string().optional(),
  model: z.string().optional(),
  apiKey: z.string().nullable().optional(),
  disableThinking: z.boolean().optional(),
  timeoutMs: z.number().int().min(1_000).max(60_000).optional(),
});

export const zAssistantSpeechInput = z.object({
  enabled: z.boolean().optional(),
  baseUrl: z.string().optional(),
  model: z.string().optional(),
  voice: z.string().optional(),
  provider: zSpeechProvider.optional(),
  format: zSpeechFormat.optional(),
  speed: z.number().min(0.25).max(4).optional(),
  timeoutMs: z.number().int().min(1_000).max(180_000).optional(),
  summarize: z.boolean().optional(),
  alwaysSummarize: z.boolean().optional(),
  instruct: z.string().max(2_000).optional(),
  languageVoices: z
    .object({
      zh: z.string().max(80).optional(),
      ja: z.string().max(80).optional(),
    })
    .optional(),
  /** Set to null to clear the dedicated formatter. */
  formatter: zAssistantSpeechFormatterInput.nullable().optional(),
  apiKey: z.string().nullable().optional(),
});

export const zAssistantInput = z.object({
  agent: zAssistantAgentInput.optional(),
  reply: zAssistantReplyInput.optional(),
  /** Set to null to clear the Even G2 override and inherit the web reply config. */
  g2Reply: zAssistantReplyInput.nullable().optional(),
  transcription: zAssistantTranscriptionInput.optional(),
  speech: zAssistantSpeechInput.optional(),
});

/** The only assistant setting the Even G2 webview can write. */
export const zAssistantG2ReplyInput = z.object({
  g2Reply: zAssistantReplyInput.nullable(),
});

/** Text sent to the hub for read-aloud. */
export const zSpeechInput = z.object({
  text: z.string().min(1).max(MAX_SPEECH_TEXT),
  /** Override the saved summary preference for this request. */
  summarize: z.boolean().optional(),
  /** Bypass the prepared-text cache and ask the formatter again. */
  refresh: z.boolean().optional(),
});

/** The exact text that read-aloud would send to the engine. */
export const zSpeechPreview = z.object({
  id: z.string().min(1),
  text: z.string(),
  /** Sentence-boundary chunks, in playback order. */
  segments: z.array(z.string()).max(200),
  characters: z.number().int().nonnegative(),
  originalCharacters: z.number().int().nonnegative(),
  summaryRequested: z.boolean(),
  summaryUsed: z.boolean(),
  summaryFailed: z.boolean(),
  codeSkipped: z.boolean(),
  truncated: z.boolean(),
  /** The engine can render audio incrementally for this configuration. */
  streaming: z.boolean().optional(),
});

/** Server-sent events for the streamed spoken rewrite. */
export const zSpeechStreamEvent = z.discriminatedUnion("type", [
  z.object({
    type: z.literal("segment"),
    index: z.number().int().nonnegative(),
    text: z.string().min(1),
    /** Stream this segment directly instead of waiting for a complete blob. */
    streaming: z.boolean().optional(),
  }),
  z.object({
    type: z.literal("done"),
    preview: zSpeechPreview,
  }),
  z.object({
    type: z.literal("error"),
    code: z.string().min(1),
    message: z.string().min(1),
    retryable: z.boolean().optional(),
  }),
]);

export const zSpeechVoiceGender = z.enum(["female", "male"]);

export const zSpeechVoice = z.object({
  id: z.string().min(1),
  name: z.string().optional(),
  /** Engine-provided voice metadata; omitted when the engine lacks it. */
  gender: zSpeechVoiceGender.optional(),
});

export const zSpeechVoices = z.object({
  data: z.array(zSpeechVoice),
});

/** Synthesize either fresh text or already-prepared text. */
export const zSpeechAudioInput = z.union([
  zSpeechInput,
  z.object({
    preparedId: z.string().min(1).max(128),
    /** Zero-based segment index. Omit for the whole prepared text. */
    chunk: z.number().int().min(0).max(199).optional(),
  }),
]);

export const zAssistantAgentTestInput = z.object({
  baseUrl: z.string().min(1),
  model: z.string().min(1),
  apiKey: z.string().optional(),
});

export const zAssistantAgentTest = z.object({
  ok: z.boolean(),
  status: z.number().int().optional(),
  latencyMs: z.number().int().nonnegative(),
  model: z.string().optional(),
  error: z.string().optional(),
});

/**
 * Local transcript cache.
 *
 * Off by default. When on, the hub keeps the message text it already read from
 * a provider on disk so search and export work without another provider round
 * trip. The provider stays authoritative: reads always go to the provider, and
 * a new `updatedAt` replaces the stored copy.
 */
export const zTranscriptCacheSettings = z.object({
  enabled: z.boolean().default(false),
  /** Days a cached transcript survives after its last write. */
  ttlDays: z.number().int().min(1).max(90).default(7),
  /**
   * Least-recently-used transcripts are evicted past this count. The search
   * index only covers cached sessions, so this is also the search horizon.
   */
  maxSessions: z.number().int().min(10).max(2_000).default(500),
});

export const zTranscriptCacheInput = z.object({
  enabled: z.boolean().optional(),
  ttlDays: z.number().int().min(1).max(90).optional(),
  maxSessions: z.number().int().min(10).max(2_000).optional(),
});

export const zTranscriptCacheStats = z.object({
  sessions: z.number().int().nonnegative(),
  bytes: z.number().int().nonnegative(),
  completeSessions: z.number().int().nonnegative(),
  oldestStoredAt: z.number().int().nullable(),
  newestStoredAt: z.number().int().nullable(),
});

export const zTranscriptCacheView = z.object({
  settings: zTranscriptCacheSettings,
  stats: zTranscriptCacheStats,
});

export const zTranscriptionResult = z.object({
  text: z.string(),
  model: z.string(),
});

export type TranscriptionResult = z.infer<typeof zTranscriptionResult>;

export const zReplyOptionSource = z.enum(["canned", "model", "agent"]);
export const zReplyOptionAction = z.enum([
  "send",
  "interrupt",
  "phone",
  "voice",
  "choices",
]);
export const zReplyState = z.enum(["reply", "wait", "done"]);
export const zReplyMomentKind = z.enum([
  "question",
  "approval",
  "delivery",
  "blocker",
  "failure",
  "challenge",
  "running",
  "none",
]);
export const zReplyRole = z.enum([
  "answer",
  "opposite",
  "next",
  "verify",
  "extend",
  "ask",
]);
export const zReplyConfidence = z.enum(["high", "medium", "low"]);

export const zReplyOption = z.object({
  id: z.string(),
  label: z.string().max(80),
  text: z.string(),
  source: zReplyOptionSource,
  action: zReplyOptionAction.default("send"),
  role: zReplyRole.optional(),
});

export const zReplyOptions = z.object({
  data: z.array(zReplyOption),
  generatedAt: z.number().int(),
  model: z.string().optional(),
  mode: z.enum(["reply", "choices", "answer"]),
  state: zReplyState.optional(),
  kind: zReplyMomentKind.optional(),
  pending: z.string().optional(),
  confidence: zReplyConfidence.optional(),
});

export const zReplyMode = z.enum(["reply", "choices", "answer"]);

/** Pick the reply-suggestion config for a client surface. */
export function replyConfigForSurface<T>(
  config: { reply: T; g2Reply?: T },
  surface: "web" | "g2",
): T {
  return surface === "g2" && config.g2Reply !== undefined
    ? config.g2Reply
    : config.reply;
}

export const DEFAULT_ASSISTANT_CONFIG = {
  agent: {
    enabled: true,
    baseUrl: "",
    model: "",
    timeoutMs: 90_000,
    maxContextMessages: 40,
    allowWrite: false,
  },
  reply: {
    enabled: true,
    baseUrl: DEFAULT_REPLY_BASE_URL,
    model: DEFAULT_REPLY_MODEL,
    disableThinking: true,
    timeoutMs: DEFAULT_REPLY_TIMEOUT_MS,
  },
  transcription: {
    enabled: false,
    baseUrl: "",
    model: "",
    language: "",
    timeoutMs: DEFAULT_TRANSCRIPTION_TIMEOUT_MS,
  },
  speech: {
    enabled: false,
    baseUrl: "",
    model: DEFAULT_SPEECH_MODEL,
    voice: DEFAULT_SPEECH_VOICE,
    provider: "kokoro-stream",
    format: "mp3",
    speed: 1,
    timeoutMs: DEFAULT_SPEECH_TIMEOUT_MS,
    summarize: true,
    alwaysSummarize: false,
    instruct: "",
    languageVoices: { zh: "", ja: "" },
  },
} satisfies z.infer<typeof zAssistantConfig>;

export type AssistantAgentConfig = z.infer<typeof zAssistantAgentConfig>;
export type AssistantAgentInput = z.infer<typeof zAssistantAgentInput>;
export type AssistantAgentTest = z.infer<typeof zAssistantAgentTest>;
export type AssistantAgentTestInput = z.infer<typeof zAssistantAgentTestInput>;
export type AssistantReplyConfig = z.infer<typeof zAssistantReplyConfig>;
export type AssistantReplyInput = z.infer<typeof zAssistantReplyInput>;
export type AssistantG2ReplyInput = z.infer<typeof zAssistantG2ReplyInput>;
export type AssistantTranscriptionConfig = z.infer<
  typeof zAssistantTranscriptionConfig
>;
export type AssistantSpeechConfig = z.infer<typeof zAssistantSpeechConfig>;
export type AssistantSpeechFormatterConfig = z.infer<
  typeof zAssistantSpeechFormatterConfig
>;
export type AssistantSpeechFormatterInput = z.infer<
  typeof zAssistantSpeechFormatterInput
>;
export type SpeechFormat = z.infer<typeof zSpeechFormat>;
export type SpeechProvider = z.infer<typeof zSpeechProvider>;
export type SpeechInput = z.infer<typeof zSpeechInput>;
export type SpeechAudioInput = z.infer<typeof zSpeechAudioInput>;
export type SpeechPreview = z.infer<typeof zSpeechPreview>;
export type SpeechLanguageVoices = z.infer<typeof zSpeechLanguageVoices>;
export type SpeechVoiceGender = z.infer<typeof zSpeechVoiceGender>;
export type SpeechVoice = z.infer<typeof zSpeechVoice>;
export type SpeechCapabilities = z.infer<typeof zSpeechCapabilities>;
export type SpeechStreamEvent = z.infer<typeof zSpeechStreamEvent>;
export type TranscriptCacheSettings = z.infer<typeof zTranscriptCacheSettings>;
export type TranscriptCacheInput = z.infer<typeof zTranscriptCacheInput>;
export type TranscriptCacheStats = z.infer<typeof zTranscriptCacheStats>;
export type TranscriptCacheView = z.infer<typeof zTranscriptCacheView>;
export type AssistantConfig = z.infer<typeof zAssistantConfig>;
export type AssistantView = z.infer<typeof zAssistantView>;
export type AssistantInput = z.infer<typeof zAssistantInput>;
export type ReplyOption = z.infer<typeof zReplyOption>;
export type ReplyOptions = z.infer<typeof zReplyOptions>;
export type ReplyMode = z.infer<typeof zReplyMode>;
export type ReplyState = z.infer<typeof zReplyState>;
export type ReplyMomentKind = z.infer<typeof zReplyMomentKind>;
export type ReplyRole = z.infer<typeof zReplyRole>;
export type ReplyConfidence = z.infer<typeof zReplyConfidence>;
