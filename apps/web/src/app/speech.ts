import { useSyncExternalStore } from "react";
import type {
  HubClient,
  SpeechAudio,
} from "@amoshydra/oktoso-client";
import type { SpeechPreview } from "@amoshydra/oktoso-contracts";
import { startLoadingCue, stopLoadingCue } from "./sound-cues";
import { isLoadingCueEnabled } from "./playback-settings";

export type SpeechPhase =
  | "preparing"
  | "synthesizing"
  | "buffering"
  | "starting"
  | "playing"
  | "paused"
  | "finished"
  | "error";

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
let player: HTMLAudioElement | undefined;
let objectUrl: string | undefined;
let request: AbortController | undefined;
let chunkCancel: (() => void) | undefined;
let generation = 0;
let configFingerprint = "default";
let expandedPreference = false;
let loadingCueTimer: ReturnType<typeof setTimeout> | undefined;
let activeStart: SpeechStartInput | undefined;
let activeClient: HubClient | undefined;
const cache = new Map<string, CachedSpeech>();
const listeners = new Set<() => void>();

function emit(next: SpeechPlayback | undefined): void {
  if (
    !next ||
    next.phase === "playing" ||
    next.phase === "paused" ||
    next.phase === "finished" ||
    next.phase === "error"
  ) {
    endLoadingCue();
  }
  playback = next;
  for (const listener of listeners) listener();
}

function releaseAudio(): void {
  const audio = player;
  player = undefined;
  if (audio) {
    audio.onended = null;
    audio.onerror = null;
    audio.pause();
    audio.removeAttribute("src");
    audio.load();
  }
  if (objectUrl) {
    URL.revokeObjectURL(objectUrl);
    objectUrl = undefined;
  }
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

function canPlayLoadingCue(): boolean {
  return Boolean(
    playback &&
      (playback.phase === "preparing" ||
        playback.phase === "synthesizing" ||
        playback.phase === "buffering" ||
        playback.phase === "starting"),
  );
}

function scheduleLoadingCue(): void {
  if (!isLoadingCueEnabled()) return;
  clearTimeout(loadingCueTimer);
  loadingCueTimer = setTimeout(() => {
    if (canPlayLoadingCue()) startLoadingCue();
  }, 350);
}

function endLoadingCue(): void {
  clearTimeout(loadingCueTimer);
  loadingCueTimer = undefined;
  stopLoadingCue();
}

function beginBuffering(note?: string): void {
  if (!playback || playback.phase === "buffering") return;
  emit({
    ...playback,
    ...(note ? { note } : {}),
    phase: "buffering",
  });
  scheduleLoadingCue();
}

/** One player for the whole app, independent of the visible session. */
export function stopSpeech(): void {
  generation += 1;
  endLoadingCue();
  request?.abort();
  request = undefined;
  chunkCancel?.();
  chunkCancel = undefined;
  releaseAudio();
  clearMediaSession();
  if (playback) emit(undefined);
}

export async function playSpeech(
  client: HubClient,
  input: SpeechStartInput,
  options: { refresh?: boolean } = {},
): Promise<void> {
  stopSpeech();
  activeStart = input;
  activeClient = client;
  const token = generation;
  const key = cacheKey(input.messageId, input.text);
  const refresh = options.refresh === true;
  if (refresh) cache.delete(key);
  const cached = refresh ? undefined : cache.get(key);
  emit({
    generation: token,
    messageId: input.messageId,
    sessionRef: input.sessionRef,
    sessionTitle: input.sessionTitle,
    sourceText: input.text,
    text: cached?.spokenText ?? "",
    ...(cached?.note ? { note: cached.note } : {}),
    ...(cached?.summaryFailed ? { summaryFailed: true } : {}),
    phase: cached ? "starting" : "preparing",
    expanded: expandedPreference,
    partIndex: 0,
    partCount: cached?.blobs.length ?? 1,
  });

  if (cached) {
    cached.lastUsedAt = Date.now();
    await playBlobSequence(cached.blobs, token, cached.note);
    return;
  }

  scheduleLoadingCue();
  const controller = new AbortController();
  request = controller;
  const live: LiveStream = {
    segments: [],
    audio: new Map(),
    ready: new Set(),
    ended: false,
    partCount: 1,
    wake: undefined,
  };
  const notify = () => {
    const wake = live.wake;
    live.wake = undefined;
    wake?.();
  };
  let audioChain: Promise<Blob | undefined> = Promise.resolve(undefined);

  const producer = (async () => {
    try {
      for await (const event of client.speechPrepareStream(
        { text: input.text, ...(refresh ? { refresh: true } : {}) },
        { signal: controller.signal },
      )) {
        if (token !== generation) return;
        if (event.type === "segment") {
          live.segments[event.index] = event.text;
          live.partCount = Math.max(live.partCount, event.index + 1);
          const audio = audioChain.then(async () => {
            const result = await client.speak(
              { text: event.text, summarize: false },
              { signal: controller.signal },
            );
            return result.blob;
          });
          live.audio.set(event.index, audio);
          audioChain = audio.catch(() => undefined);
          void audio.then(
            () => {
              live.ready.add(event.index);
              notify();
            },
            notify,
          );
          const current = playback!;
          emit({
            ...current,
            text: live.segments.filter(Boolean).join(" "),
            ...(current.phase === "preparing" ||
            current.phase === "synthesizing"
              ? { phase: "synthesizing" as const }
              : {}),
            partCount: live.partCount,
          });
        } else if (event.type === "done") {
          live.done = event.preview;
          live.ended = true;
          const note = speechNote(event.preview);
          emit({
            ...playback!,
            text: event.preview.text,
            ...(note ? { note } : {}),
            summaryFailed: event.preview.summaryFailed,
            partCount: Math.max(
              live.partCount,
              event.preview.segments.length,
            ),
          });
        } else {
          live.error = new Error(event.message);
          live.ended = true;
        }
        notify();
      }
      if (!live.ended) {
        live.error = new Error("The formatter stream ended early.");
        live.ended = true;
        notify();
      }
    } catch (error) {
      if (token !== generation || controller.signal.aborted) {
        live.stopped = true;
        live.ended = true;
        notify();
        return;
      }
      live.error =
        error instanceof Error
          ? error
          : new Error("Unable to prepare this reply.");
      live.ended = true;
      notify();
    }
  })();

  await waitFor(
    live,
    () => live.segments.length > 0 || live.ended,
  );
  if (token !== generation) return;

  if (live.segments.length === 0) {
    if (live.done) {
      await playPrepared(client, live.done, token, key, controller);
      return;
    }
    try {
      const prepared = await client.speechPrepare(
        { text: input.text, ...(refresh ? { refresh: true } : {}) },
        { signal: controller.signal },
      );
      if (token !== generation) return;
      await playPrepared(client, prepared, token, key, controller);
    } catch (error) {
      if (token !== generation) return;
      request = undefined;
      emit({
        ...playback!,
        phase: "error",
        error:
          error instanceof Error
            ? error.message
            : "Unable to prepare this reply.",
      });
    }
    return;
  }

  const blobs: Blob[] = [];
  let index = 0;
  for (;;) {
    if (token !== generation) return;
    if (
      index > 0 &&
      !live.ready.has(index) &&
      !(live.ended && index >= live.segments.length) &&
      !live.error
    ) {
      beginBuffering(live.done ? speechNote(live.done) : undefined);
    }
    await waitFor(
      live,
      () =>
        live.audio.has(index) ||
        (live.ended && index >= live.segments.length) ||
        Boolean(live.error) ||
        live.stopped === true,
    );
    if (token !== generation) return;
    const audio = live.audio.get(index);
    if (!audio) {
      endLoadingCue();
      if (live.error) {
        request = undefined;
        emit({
          ...playback!,
          phase: "error",
          error: live.error.message,
        });
        return;
      }
      break;
    }
    let blob: Blob;
    try {
      blob = await audio;
      endLoadingCue();
    } catch (error) {
      endLoadingCue();
      if (token !== generation) return;
      request = undefined;
      emit({
        ...playback!,
        phase: "error",
        error:
          error instanceof Error
            ? error.message
            : "Unable to prepare the next audio segment.",
      });
      return;
    }
    if (token !== generation) return;
    const note = live.done ? speechNote(live.done) : undefined;
    const partCount = Math.max(
      live.partCount,
      live.done?.segments.length ?? 0,
      index + 1,
    );
    const finished = await playChunk(
      blob,
      token,
      index,
      partCount,
      note,
    );
    if (!finished) return;
    blobs.push(blob);
    index += 1;
    if (live.done && blobs.length === live.segments.length) {
      cacheStore({
        key,
        spokenText: live.done.text,
        ...(note ? { note } : {}),
        summaryFailed: live.done.summaryFailed,
        blobs: [...blobs],
        createdAt: Date.now(),
        lastUsedAt: Date.now(),
      });
    }
    if (live.ended && index >= live.segments.length) break;
  }

  endLoadingCue();
  await producer.catch(() => undefined);
  request = undefined;
  if (live.error) {
    emit({ ...playback!, phase: "error", error: live.error.message });
    return;
  }
  emit({ ...playback!, phase: "finished" });
  syncMediaSession("paused");
}

interface LiveStream {
  segments: string[];
  audio: Map<number, Promise<Blob>>;
  ready: Set<number>;
  done?: SpeechPreview;
  error?: Error;
  ended: boolean;
  stopped?: boolean;
  partCount: number;
  wake?: () => void;
}

function waitFor(live: LiveStream, predicate: () => boolean): Promise<void> {
  if (predicate()) return Promise.resolve();
  return new Promise((resolve) => {
    const check = () => {
      if (predicate()) {
        live.wake = undefined;
        resolve();
      } else {
        live.wake = check;
      }
    };
    live.wake = check;
  });
}

async function playPrepared(
  client: HubClient,
  prepared: SpeechPreview,
  token: number,
  key: string,
  controller: AbortController,
): Promise<void> {
  const segments =
    prepared.segments.length > 0 ? prepared.segments : [prepared.text];
  const note = speechNote(prepared);
  emit({
    ...playback!,
    text: prepared.text,
    ...(note ? { note } : {}),
    summaryFailed: prepared.summaryFailed,
    phase: "synthesizing",
    partIndex: 0,
    partCount: segments.length,
  });

  let first: SpeechAudio;
  try {
    first = await client.speak(
      { preparedId: prepared.id, chunk: 0 },
      { signal: controller.signal },
    );
  } catch (error) {
    if (token !== generation) return;
    request = undefined;
    emit({
      ...playback!,
      phase: "error",
      error:
        error instanceof Error ? error.message : "Unable to prepare audio.",
    });
    return;
  }
  if (token !== generation) return;
  await playStreamedChunks(
    client,
    prepared.id,
    segments.length,
    first.blob,
    token,
    key,
    note,
    prepared.text,
    prepared.summaryFailed,
  );
}

/** Request a fresh formatter pass instead of the cached fallback text. */
export function retrySpeechFormatting(): void {
  if (!activeClient || !activeStart) return;
  void playSpeech(activeClient, activeStart, { refresh: true });
}

async function playStreamedChunks(
  client: HubClient,
  preparedId: string,
  chunkCount: number,
  firstBlob: Blob,
  token: number,
  key: string,
  note: string | undefined,
  spokenText: string,
  summaryFailed: boolean,
): Promise<void> {
  const blobs: Blob[] = [firstBlob];
  const maybeCache = () => {
    if (blobs.length !== chunkCount) return;
    cacheStore({
      key,
      spokenText,
      ...(note ? { note } : {}),
      summaryFailed,
      blobs: [...blobs],
      createdAt: Date.now(),
      lastUsedAt: Date.now(),
    });
  };
  maybeCache();

  for (let index = 0; index < chunkCount; index += 1) {
    if (token !== generation) return;
    let nextReady = false;
    const nextPromise =
      index + 1 < chunkCount
        ? client
            .speak(
              { preparedId, chunk: index + 1 },
              { signal: request?.signal },
            )
            .then((result) => {
              nextReady = true;
              return result.blob;
            })
        : undefined;
    const finished = await playChunk(
      blobs[index]!,
      token,
      index,
      chunkCount,
      note,
    );
    if (!finished) {
      void nextPromise?.catch(() => undefined);
      return;
    }
    if (!nextPromise) break;
    if (!nextReady) beginBuffering(note);
    try {
      const nextBlob = await nextPromise;
      endLoadingCue();
      if (token !== generation) return;
      blobs[index + 1] = nextBlob;
      maybeCache();
    } catch (error) {
      endLoadingCue();
      if (token !== generation) return;
      request = undefined;
      emit({
        ...playback!,
        phase: "error",
        error:
          error instanceof Error
            ? error.message
            : "Unable to prepare the next audio chunk.",
      });
      return;
    }
  }
  request = undefined;
  emit({ ...playback!, phase: "finished" });
  syncMediaSession("paused");
}

async function playBlobSequence(
  blobs: Blob[],
  token: number,
  note: string | undefined,
): Promise<void> {
  for (let index = 0; index < blobs.length; index += 1) {
    if (token !== generation) return;
    const finished = await playChunk(
      blobs[index]!,
      token,
      index,
      blobs.length,
      note,
    );
    if (!finished) return;
  }
  emit({ ...playback!, phase: "finished" });
  syncMediaSession("paused");
}

function playChunk(
  blob: Blob,
  token: number,
  partIndex: number,
  partCount: number,
  note: string | undefined,
): Promise<boolean> {
  endLoadingCue();
  return new Promise((resolve) => {
    if (token !== generation) {
      resolve(false);
      return;
    }
    releaseAudio();
    const url = URL.createObjectURL(blob);
    objectUrl = url;
    const audio = new Audio(url);
    player = audio;
    let settled = false;
    const finish = (value: boolean) => {
      if (settled) return;
      settled = true;
      if (chunkCancel === cancel) chunkCancel = undefined;
      resolve(value);
    };
    const cancel = () => finish(false);
    chunkCancel = cancel;
    audio.onended = () => {
      if (token !== generation) {
        finish(false);
        return;
      }
      releaseAudio();
      finish(true);
    };
    audio.onerror = () => {
      if (token !== generation) {
        finish(false);
        return;
      }
      releaseAudio();
      clearMediaSession();
      emit({
        ...playback!,
        phase: "error",
        error: "The audio could not be played.",
      });
      finish(false);
    };

    void audio
      .play()
      .then(() => {
        if (token !== generation) {
          finish(false);
          return;
        }
        emit({
          ...playback!,
          phase: "playing",
          partIndex,
          partCount,
          ...(note ? { note } : {}),
        });
        installMediaSession(playback!);
      })
      .catch(() => {
        if (token !== generation) {
          finish(false);
          return;
        }
        releaseAudio();
        clearMediaSession();
        emit({
          ...playback!,
          phase: "error",
          error: "The browser blocked playback. Press Listen again.",
        });
        finish(false);
      });
  });
}

export function pauseSpeech(): void {
  if (!player || playback?.phase !== "playing") return;
  player.pause();
  emit({ ...playback, phase: "paused" });
  syncMediaSession("paused");
}

export function resumeSpeech(): void {
  if (!player || !playback) return;
  if (playback.phase === "finished") {
    if (activeClient && activeStart) {
      void playSpeech(activeClient, activeStart);
    }
    return;
  }
  if (playback.phase !== "paused") return;
  const token = generation;
  void player
    .play()
    .then(() => {
      if (token !== generation || !playback) return;
      emit({ ...playback, phase: "playing" });
      syncMediaSession("playing");
    })
    .catch(() => {
      if (token !== generation || !playback) return;
      emit({ ...playback, phase: "error", error: "Playback could not resume." });
    });
}

export function toggleSpeechExpanded(): void {
  if (!playback) return;
  expandedPreference = !playback.expanded;
  emit({ ...playback, expanded: expandedPreference });
}

export function getSpeechAudio(): HTMLAudioElement | undefined {
  return player;
}

export function getSpeechPlayback(): SpeechPlayback | undefined {
  return playback;
}

function speechNote(prepared: SpeechPreview): string | undefined {
  const notes = [
    prepared.summaryUsed ? "Reformatted for speech" : undefined,
    prepared.summaryFailed ? "Read without reformatting" : undefined,
    prepared.codeSkipped ? "Block code skipped" : undefined,
    prepared.truncated ? "Trimmed to 8,000 characters" : undefined,
  ].filter((note): note is string => Boolean(note));
  return notes.length > 0 ? notes.join(" · ") : undefined;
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
