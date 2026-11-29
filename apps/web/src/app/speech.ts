import { useSyncExternalStore } from "react";
import type { HubClient } from "@amoshydra/oktoso-client";
import {
  ReadAloudController,
  type ReadAloudCache,
  type ReadAloudPhase,
  type ReadAloudState,
} from "@amoshydra/oktoso-read-aloud";

export type SpeechPhase = ReadAloudPhase;

export interface SpeechPlayback {
  /** Increments for every new playback, so stale callbacks can bail out. */
  generation: number;
  messageId: string;
  sessionRef: string;
  sessionTitle: string;
  /** The raw assistant text, kept for Retry. */
  sourceText: string;
  /** The prepared text sent to the engine. Empty until preparation finishes. */
  text: string;
  note?: string;
  /** The formatter failed and the fallback text was read. */
  summaryFailed?: boolean;
  phase: SpeechPhase;
  error?: string;
  expanded: boolean;
  /** Zero-based synthesized segment currently loaded or played. */
  partIndex: number;
  partCount: number;
}

export interface SpeechStartInput {
  messageId: string;
  sessionRef: string;
  sessionTitle: string;
  text: string;
}

interface CachedSpeech {
  key: string;
  spokenText: string;
  note?: string;
  summaryFailed?: boolean;
  blobs: Blob[];
  createdAt: number;
  lastUsedAt: number;
}

const CACHE_MAX_ENTRIES = 12;
const CACHE_MAX_BYTES = 64 * 1024 * 1024;

let playback: SpeechPlayback | undefined;
let generation = 0;
let configFingerprint = "default";
let expandedPreference = false;
const cache = new Map<string, CachedSpeech>();
const listeners = new Set<() => void>();

function notify(): void {
  for (const listener of listeners) listener();
}

function hashText(value: string): string {
  let hash = 2_166_136_261;
  for (let index = 0; index < value.length; index += 1) {
    hash ^= value.charCodeAt(index);
    hash = Math.imul(hash, 16_777_619);
  }
  return (hash >>> 0).toString(36);
}

function cacheKey(messageId: string, text: string): string {
  return `${configFingerprint}:${messageId}:${hashText(text)}:${text.length}`;
}

function cacheStore(entry: CachedSpeech): void {
  cache.delete(entry.key);
  cache.set(entry.key, entry);
  const sizeOf = (item: CachedSpeech) =>
    item.blobs.reduce((total, blob) => total + blob.size, 0);
  let bytes = 0;
  for (const item of cache.values()) bytes += sizeOf(item);
  while (
    cache.size > CACHE_MAX_ENTRIES ||
    (bytes > CACHE_MAX_BYTES && cache.size > 1)
  ) {
    let oldest: CachedSpeech | undefined;
    for (const item of cache.values()) {
      if (!oldest || item.lastUsedAt < oldest.lastUsedAt) oldest = item;
    }
    if (!oldest) break;
    bytes -= sizeOf(oldest);
    cache.delete(oldest.key);
  }
}

const hostCache: ReadAloudCache = {
  get(key) {
    const entry = cache.get(key);
    if (!entry) return undefined;
    entry.lastUsedAt = Date.now();
    return {
      spokenText: entry.spokenText,
      ...(entry.note ? { note: entry.note } : {}),
      ...(entry.summaryFailed ? { summaryFailed: true } : {}),
      blobs: entry.blobs,
    };
  },
  set(key, value) {
    cacheStore({
      key,
      spokenText: value.spokenText,
      ...(value.note ? { note: value.note } : {}),
      ...(value.summaryFailed ? { summaryFailed: true } : {}),
      blobs: value.blobs,
      createdAt: Date.now(),
      lastUsedAt: Date.now(),
    });
  },
  delete(key) {
    cache.delete(key);
  },
};

const controller = new ReadAloudController({ cache: hostCache });

function toPlayback(state: ReadAloudState): SpeechPlayback | undefined {
  if (state.phase === "idle") return undefined;
  const metadata = state.metadata as
    | {
        messageId?: string;
        sessionRef?: string;
        sessionTitle?: string;
      }
    | undefined;
  return {
    generation: state.generation,
    messageId: metadata?.messageId ?? "",
    sessionRef: metadata?.sessionRef ?? "",
    sessionTitle: metadata?.sessionTitle ?? "",
    sourceText: state.sourceText,
    text: state.text,
    ...(state.note ? { note: state.note } : {}),
    ...(state.summaryFailed ? { summaryFailed: true } : {}),
    phase: state.phase,
    ...(state.error ? { error: state.error } : {}),
    expanded: expandedPreference,
    partIndex: state.partIndex,
    partCount: state.partCount,
  };
}

controller.subscribe(() => {
  generation = controller.getState().generation;
  playback = toPlayback(controller.getState());
  if (!playback) {
    clearMediaSession();
  } else if (playback.phase === "playing") {
    installMediaSession(playback);
  } else if (
    playback.phase === "paused" ||
    playback.phase === "finished"
  ) {
    syncMediaSession("paused");
  } else if (playback.phase === "error") {
    clearMediaSession();
  }
  notify();
});

/** Audio is cached only for this tab. The fingerprint invalidates it when
 * the voice, format, speed, or summary mode changes. */
export function setSpeechConfigFingerprint(value: string): void {
  if (value === configFingerprint) return;
  configFingerprint = value;
  cache.clear();
}

export function clearSpeechCache(): void {
  cache.clear();
}

/** One player for the whole app, independent of the visible session. */
export function stopSpeech(): void {
  controller.stop();
}

export async function playSpeech(
  client: HubClient,
  input: SpeechStartInput,
  options: { refresh?: boolean } = {},
): Promise<void> {
  await controller.start(client, {
    text: input.text,
    metadata: {
      messageId: input.messageId,
      sessionRef: input.sessionRef,
      sessionTitle: input.sessionTitle,
    },
    cacheKey: cacheKey(input.messageId, input.text),
    ...(options.refresh ? { refresh: true } : {}),
  });
}

export function retrySpeechFormatting(): void {
  controller.retryFormatting();
}

export function pauseSpeech(): void {
  controller.pause();
}

export function resumeSpeech(): void {
  controller.resume();
}

export function toggleSpeechExpanded(): void {
  if (!playback) return;
  expandedPreference = !playback.expanded;
  playback = { ...playback, expanded: expandedPreference };
  notify();
}

export function getSpeechAudio(): HTMLAudioElement | undefined {
  return controller.getAudio();
}

export function getSpeechPlayback(): SpeechPlayback | undefined {
  return playback;
}

function installMediaSession(current: SpeechPlayback): void {
  if (!("mediaSession" in navigator)) return;
  try {
    if (typeof MediaMetadata !== "undefined") {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: current.sessionTitle || "Read aloud",
        artist: "Oktoso",
        album: "Read aloud",
      });
    }
    navigator.mediaSession.setActionHandler("play", () => resumeSpeech());
    navigator.mediaSession.setActionHandler("pause", () => pauseSpeech());
    navigator.mediaSession.setActionHandler("stop", () => stopSpeech());
    syncMediaSession("playing");
  } catch {
    // Media Session is best-effort across browsers.
  }
}

function syncMediaSession(state: "playing" | "paused" | "none"): void {
  if (!("mediaSession" in navigator)) return;
  try {
    navigator.mediaSession.playbackState = state;
  } catch {
    // Ignore browsers that reject the state.
  }
}

function clearMediaSession(): void {
  if (!("mediaSession" in navigator)) return;
  try {
    navigator.mediaSession.metadata = null;
    for (const action of ["play", "pause", "stop"] as const) {
      navigator.mediaSession.setActionHandler(action, null);
    }
    navigator.mediaSession.playbackState = "none";
  } catch {
    // Ignore browsers without handlers.
  }
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

function snapshot(): SpeechPlayback | undefined {
  return playback;
}

export function useSpeechPlayback(): SpeechPlayback | undefined {
  return useSyncExternalStore(subscribe, snapshot, snapshot);
}
