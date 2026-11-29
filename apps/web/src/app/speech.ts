import { useSyncExternalStore } from "react";
import type { HubClient, SpeechAudio } from "@amoshydra/oktoso-client";

export type SpeechPhase = "loading" | "playing" | "paused" | "error";

export interface SpeechPlayback {
  messageId: string;
  phase: SpeechPhase;
  /** Text-preparation notes such as a spoken summary or skipped code. */
  note?: string;
  error?: string;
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

/** One player for the whole app. Starting a reply stops the previous one. */
export function stopSpeech(): void {
  generation += 1;
  request?.abort();
  request = undefined;
  releaseAudio();
  if (playback) emit(undefined);
}

export async function playSpeech(
  client: HubClient,
  messageId: string,
  text: string,
): Promise<void> {
  stopSpeech();
  const token = generation;
  const controller = new AbortController();
  request = controller;
  emit({ messageId, phase: "loading" });

  let result: SpeechAudio;
  try {
    result = await client.speak({ text }, { signal: controller.signal });
  } catch (error) {
    if (token !== generation) return;
    request = undefined;
    emit({
      messageId,
      phase: "error",
      error:
        error instanceof Error
          ? error.message
          : "Unable to prepare this reply.",
    });
    return;
  }
  if (token !== generation) return;
  request = undefined;

  const url = URL.createObjectURL(result.blob);
  objectUrl = url;
  const audio = new Audio(url);
  player = audio;
  audio.onended = () => {
    if (token !== generation) return;
    releaseAudio();
    emit(undefined);
  };
  audio.onerror = () => {
    if (token !== generation) return;
    releaseAudio();
    emit({
      messageId,
      phase: "error",
      error: "The audio could not be played.",
    });
  };

  try {
    await audio.play();
  } catch {
    if (token !== generation) return;
    releaseAudio();
    emit({
      messageId,
      phase: "error",
      error: "The browser blocked playback. Press Listen again.",
    });
    return;
  }
  if (token !== generation) return;
  emit({ messageId, phase: "playing", note: speechNote(result) });
}

export function pauseSpeech(): void {
  if (!player || playback?.phase !== "playing") return;
  player.pause();
  emit({ ...playback, phase: "paused" });
}

export function resumeSpeech(): void {
  if (!player || playback?.phase !== "paused") return;
  const token = generation;
  void player
    .play()
    .then(() => {
      if (token !== generation || playback?.phase !== "paused") return;
      emit({ ...playback, phase: "playing" });
    })
    .catch(() => {
      if (token !== generation || !playback) return;
      emit({ ...playback, phase: "error", error: "Playback could not resume." });
    });
}

function speechNote(result: SpeechAudio): string | undefined {
  const notes = [
    result.summaryUsed ? "Spoken summary" : undefined,
    result.summaryFailed ? "Read without summary" : undefined,
    result.codeSkipped ? "Block code skipped" : undefined,
    result.truncated ? "Trimmed to 8,000 characters" : undefined,
  ].filter((note): note is string => Boolean(note));
  return notes.length > 0 ? notes.join(" · ") : undefined;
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
