import type {
  AssistantSpeechConfig,
  SpeechCapabilities,
  SpeechProvider,
} from "@amoshydra/oktoso-contracts";

/**
 * Engine capabilities the hub can infer from the configured speech model and
 * format. Qwen3-TTS carries the extended surface (voice instructions, voice
 * gender metadata, progressive MP3); Kokoro and other engines stay on the
 * basic OpenAI-compatible path.
 */
export function isKokoroSpeechConfig(
  config: Pick<AssistantSpeechConfig, "model" | "voice">,
): boolean {
  const model = config.model.toLowerCase();
  if (model.includes("qwen")) return false;
  return model.includes("kokoro") || /^[a-z][fm]_/i.test(config.voice.trim());
}

export function speechEngineCapabilities(
  config: Pick<AssistantSpeechConfig, "model" | "voice" | "format"> & {
    provider?: SpeechProvider;
  },
): SpeechCapabilities {
  const qwen = config.model.toLowerCase().includes("qwen");
  const kokoro = isKokoroSpeechConfig(config);
  const nativeKokoro =
    kokoro && (config.provider ?? "kokoro-stream") === "kokoro-stream";
  return {
    voiceInstruct: qwen,
    voiceGender: qwen,
    languageVoices: kokoro,
    streaming: config.format === "mp3" && (qwen || nativeKokoro),
  };
}
