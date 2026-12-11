import type { AssistantView, ReplyOption } from "@amoshydra/oktoso-contracts";
import { wrapText } from "@amoshydra/oktoso-wearable-core";

/** Even G2 microphone format: 16 kHz, signed 16-bit little-endian, mono. */
export const GLASSES_PCM = {
  sampleRate: 16_000,
  channels: 1,
  bitsPerSample: 16,
} as const;

export function transcriptionConfigured(
  view: AssistantView | undefined,
): boolean {
  const transcription = view?.transcription;
  return Boolean(
    transcription?.enabled &&
      transcription.baseUrl.trim() &&
      transcription.model.trim(),
  );
}

/** The hub has a usable read-aloud endpoint for phone playback. */
export function speechConfigured(view: AssistantView | undefined): boolean {
  const speech = view?.speech;
  return Boolean(
    speech?.enabled &&
      speech.baseUrl.trim() &&
      speech.model.trim() &&
      speech.voice.trim(),
  );
}

/**
 * G2 reply pages show three choices. Keep the expected answer first, then the
 * alternative and the likely question, then the plan steps, then the canned
 * utilities. A done fallback answer is canned but still belongs at the top.
 */
export function orderReplyOptions(options: ReplyOption[]): ReplyOption[] {
  const rank = (option: ReplyOption): number =>
    option.role === "answer"
      ? 0
      : option.role === "opposite"
        ? 1
        : option.role === "ask"
          ? 2
          : option.source === "model"
            ? 3
            : 4;
  return [...options].sort((left, right) => rank(left) - rank(right));
}

/**
 * Add a local voice action only when the hub has a usable transcription
 * endpoint. The hub does not generate this action because the web client has
 * its own dictation control.
 *
 * Voice is a reply *method*, not a suggestion, so it sits first: one tap from
 * the reply screen starts recording instead of paging through suggestions.
 */
export function withVoiceOption(
  options: ReplyOption[],
  enabled: boolean,
): ReplyOption[] {
  if (!enabled || options.some((option) => option.action === "voice")) {
    return options;
  }
  return [VOICE_REPLY_OPTION, ...options];
}

export const VOICE_REPLY_OPTION: ReplyOption = {
  id: "voice",
  label: "Voice reply",
  text: "",
  source: "canned",
  action: "voice",
};

export type VoicePhase = "listening" | "transcribing" | "failed" | "done";

export interface VoiceScreen {
  header: string;
  body: string;
  footer: string;
  items?: string[];
}

/**
 * One voice screen for every stage, so the glasses always show where the reply
 * is: listening, transcribing, the words to send, or what went wrong.
 */
export function voiceScreen(input: {
  phase: VoicePhase;
  detail?: string;
  caption?: string;
  heard?: string;
  /** A batch question saves the transcript as one answer instead of replying. */
  batch?: boolean;
}): VoiceScreen {
  const header = "VOICE";
  if (input.phase === "listening") {
    return {
      header,
      body: "Listening…\n\nTap the glasses to stop.\nBack cancels.",
      footer: "Tap to stop",
    };
  }
  if (input.phase === "transcribing") {
    return {
      header,
      body: "Transcribing…\n\nThis takes a few seconds.",
      footer: "Please wait",
    };
  }
  if (input.phase === "done") {
    return {
      header,
      body: wrapText(input.heard ?? "", 54, 2).join("\n"),
      footer: "Tap choose   Back ×2",
      // The phone composer already holds the transcript, so editing is done
      // there without a glass handoff row.
      items: input.batch ? ["Send", "Back"] : ["Send"],
    };
  }
  const detail = input.detail
    ? wrapText(input.detail, 54, 2).join("\n")
    : "";
  return {
    header,
    body: `${input.caption ?? ""}${detail ? `\n${detail}` : ""}`,
    footer: "Tap retry   Back ×2",
  };
}

/**
 * Normalise one audio frame from the Even hub.
 *
 * The SDK promises a `Uint8Array`, and newer hosts deliver exactly that. Older
 * or in-between hosts hand the same bytes over as a plain number list, an
 * `ArrayBuffer` (or a view over one), or a base64 string. Returning `undefined`
 * for anything else keeps a non-audio event out of the microphone buffer.
 */
export function pcmBytes(raw: unknown): Uint8Array | undefined {
  if (raw instanceof Uint8Array) return raw;
  if (raw instanceof ArrayBuffer) return new Uint8Array(raw);
  if (ArrayBuffer.isView(raw)) {
    return new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength);
  }
  if (Array.isArray(raw)) {
    if (raw.length === 0) return new Uint8Array(0);
    const bytes = new Uint8Array(raw.length);
    for (let index = 0; index < raw.length; index += 1) {
      const value = raw[index];
      if (typeof value !== "number" || !Number.isFinite(value)) {
        return undefined;
      }
      bytes[index] = value & 0xff;
    }
    return bytes;
  }
  if (typeof raw === "string" && raw.length > 0) {
    try {
      const binary = atob(raw);
      const bytes = new Uint8Array(binary.length);
      for (let index = 0; index < binary.length; index += 1) {
        bytes[index] = binary.charCodeAt(index);
      }
      return bytes;
    } catch {
      return undefined;
    }
  }
  return undefined;
}

export function pcmChunksToWav(chunks: Uint8Array[]): Uint8Array<ArrayBuffer> {
  const size = chunks.reduce((total, chunk) => total + chunk.byteLength, 0);
  const pcm = new Uint8Array(size);
  let offset = 0;
  for (const chunk of chunks) {
    pcm.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return pcmToWav(pcm);
}

export function pcmToWav(
  pcm: Uint8Array,
  format: {
    sampleRate: number;
    channels: number;
    bitsPerSample: number;
  } = GLASSES_PCM,
): Uint8Array<ArrayBuffer> {
  const headerSize = 44;
  const bytesPerSample = format.bitsPerSample / 8;
  const blockAlign = format.channels * bytesPerSample;
  const byteRate = format.sampleRate * blockAlign;
  const buffer = new ArrayBuffer(headerSize + pcm.byteLength);
  const view = new DataView(buffer);
  const bytes = new Uint8Array(buffer);

  writeAscii(view, 0, "RIFF");
  view.setUint32(4, 36 + pcm.byteLength, true);
  writeAscii(view, 8, "WAVE");
  writeAscii(view, 12, "fmt ");
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true);
  view.setUint16(22, format.channels, true);
  view.setUint32(24, format.sampleRate, true);
  view.setUint32(28, byteRate, true);
  view.setUint16(32, blockAlign, true);
  view.setUint16(34, format.bitsPerSample, true);
  writeAscii(view, 36, "data");
  view.setUint32(40, pcm.byteLength, true);
  bytes.set(pcm, headerSize);
  return bytes;
}

function writeAscii(view: DataView, offset: number, value: string): void {
  for (let index = 0; index < value.length; index += 1) {
    view.setUint8(offset + index, value.charCodeAt(index));
  }
}
