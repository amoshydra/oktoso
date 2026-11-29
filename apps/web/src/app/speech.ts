import { useSyncExternalStore } from "react";
import type {
  HubClient,
  SpeechAudio,
} from "@amoshydra/oktoso-client";
import type { SpeechPreview } from "@amoshydra/oktoso-contracts";

export type SpeechPhase =
  | "preparing"
  | "synthesizing"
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
  phase: SpeechPhase;
  error?: string;
  expanded: boolean;
}

export interface SpeechStartInput {
  messageId: string;
  sessionRef: string;
  sessionTitle: string;
  text: string;
}

let playback: SpeechPlayback | undefined;
let player: HTMLAudioElement | undefined;
let objectUrl: string | undefined;
let request: AbortController | undefined;
let generation = 0;
const listeners = new Set<() => void>();

function emit(next: SpeechPlayback | undefined): void {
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

/** One player for the whole app, independent of the visible session. */
export function stopSpeech(): void {
  generation += 1;
  request?.abort();
  request = undefined;
  releaseAudio();
  clearMediaSession();
  if (playback) emit(undefined);
}

export async function playSpeech(
  client: HubClient,
  input: SpeechStartInput,
): Promise<void> {
  stopSpeech();
  const token = generation;
  const controller = new AbortController();
  request = controller;
  emit({
    generation: token,
    messageId: input.messageId,
    sessionRef: input.sessionRef,
    sessionTitle: input.sessionTitle,
    sourceText: input.text,
    text: "",
    phase: "preparing",
    expanded: true,
  });

  let prepared: SpeechPreview;
  try {
    prepared = await client.speechPrepare(
      { text: input.text },
      { signal: controller.signal },
    );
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
    return;
  }
  if (token !== generation) return;
  emit({
    ...playback!,
    text: prepared.text,
    note: speechNote(prepared),
    phase: "synthesizing",
  });

  let audioResult: SpeechAudio;
  try {
    audioResult = await client.speak(
      { preparedId: prepared.id },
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
  request = undefined;

  const url = URL.createObjectURL(audioResult.blob);
  objectUrl = url;
  const audio = new Audio(url);
  player = audio;
  audio.onended = () => {
    if (token !== generation) return;
    emit({ ...playback!, phase: "finished" });
    syncMediaSession("paused");
  };
  audio.onerror = () => {
    if (token !== generation) return;
    releaseAudio();
    clearMediaSession();
    emit({
      ...playback!,
      phase: "error",
      error: "The audio could not be played.",
    });
  };

  try {
    await audio.play();
  } catch {
    if (token !== generation) return;
    releaseAudio();
    clearMediaSession();
    emit({
      ...playback!,
      phase: "error",
      error: "The browser blocked playback. Press Listen again.",
    });
    return;
  }
  if (token !== generation) return;
  emit({ ...playback!, phase: "playing" });
  installMediaSession(playback!);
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
    player.currentTime = 0;
  } else if (playback.phase !== "paused") {
    return;
  }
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
  emit({ ...playback, expanded: !playback.expanded });
}

export function getSpeechAudio(): HTMLAudioElement | undefined {
  return player;
}

export function getSpeechPlayback(): SpeechPlayback | undefined {
  return playback;
}

function speechNote(prepared: SpeechPreview): string | undefined {
  const notes = [
    prepared.summaryUsed ? "Spoken summary" : undefined,
    prepared.summaryFailed ? "Read without summary" : undefined,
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
