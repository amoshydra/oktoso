import type { SpeechPreview } from "@amoshydra/oktoso-contracts";
import type { HubClient, SpeechAudio } from "@amoshydra/oktoso-client";
import {
  isLoadingCueEnabled,
  startLoadingCue,
  stopLoadingCue,
} from "./loading-cue";

export type ReadAloudPhase =
  | "idle"
  | "preparing"
  | "synthesizing"
  | "buffering"
  | "starting"
  | "playing"
  | "paused"
  | "finished"
  | "error";

export interface ReadAloudStart {
  text: string;
  /** Host-owned context, returned unchanged in the state. */
  metadata?: Record<string, unknown>;
  /** Optional host cache key. */
  cacheKey?: string;
  /** Bypass the host cache and ask the formatter again. */
  refresh?: boolean;
}

export interface ReadAloudCached {
  spokenText: string;
  note?: string;
  summaryFailed?: boolean;
  blobs: Blob[];
}

export interface ReadAloudCache {
  get(key: string): ReadAloudCached | undefined;
  set(key: string, value: ReadAloudCached): void;
  delete(key: string): void;
}

export interface ReadAloudState {
  generation: number;
  phase: ReadAloudPhase;
  sourceText: string;
  text: string;
  note?: string;
  summaryFailed: boolean;
  partIndex: number;
  partCount: number;
  error?: string;
  metadata?: Record<string, unknown>;
}

export interface ReadAloudOptions {
  cache?: ReadAloudCache;
  createAudio?: (url: string) => HTMLAudioElement;
  createObjectUrl?: (blob: Blob) => string;
  revokeObjectUrl?: (url: string) => void;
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

const EMPTY_STATE: ReadAloudState = {
  generation: 0,
  phase: "idle",
  sourceText: "",
  text: "",
  summaryFailed: false,
  partIndex: 0,
  partCount: 1,
};

function noteFor(preview: SpeechPreview): string | undefined {
  const notes = [
    preview.summaryUsed ? "Reformatted for speech" : undefined,
    preview.summaryFailed ? "Read without reformatting" : undefined,
    preview.codeSkipped ? "Block code skipped" : undefined,
    preview.truncated ? "Trimmed to 8,000 characters" : undefined,
  ].filter((note): note is string => Boolean(note));
  return notes.length > 0 ? notes.join(" · ") : undefined;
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

function wake(live: LiveStream): void {
  const resume = live.wake;
  live.wake = undefined;
  resume?.();
}

/**
 * Headless read-aloud controller shared by the web player and G2.
 *
 * It owns formatter streaming, per-segment TTS requests, prefetch, buffering,
 * the loading cue, cache hooks, stop/abort, pause/resume, and retry. Clients
 * provide only an audio factory, optional host cache, and state subscription.
 */
export class ReadAloudController {
  private readonly listeners = new Set<() => void>();
  private readonly cache?: ReadAloudCache;
  private readonly createAudio: (url: string) => HTMLAudioElement;
  private readonly createObjectUrl: (blob: Blob) => string;
  private readonly revokeObjectUrl: (url: string) => void;
  private state: ReadAloudState = { ...EMPTY_STATE };
  private client?: HubClient;
  private input?: ReadAloudStart;
  private abort?: AbortController;
  private audio?: HTMLAudioElement;
  private objectUrl?: string;
  private cancelChunk?: () => void;
  private generation = 0;
  private cueTimer?: ReturnType<typeof setTimeout>;

  constructor(options: ReadAloudOptions = {}) {
    this.cache = options.cache;
    this.createAudio =
      options.createAudio ?? ((url) => new Audio(url));
    this.createObjectUrl =
      options.createObjectUrl ??
      ((blob) => URL.createObjectURL(blob));
    this.revokeObjectUrl =
      options.revokeObjectUrl ??
      ((url) => URL.revokeObjectURL(url));
  }

  getState(): ReadAloudState {
    return this.state;
  }

  getAudio(): HTMLAudioElement | undefined {
    return this.audio;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  async start(client: HubClient, input: ReadAloudStart): Promise<void> {
    this.stop();
    this.client = client;
    this.input = { ...input };
    const token = this.generation;
    const key = input.cacheKey;
    const cached =
      input.refresh || !key ? undefined : this.cache?.get(key);
    if (input.refresh && key) this.cache?.delete(key);

    this.emit({
      phase: cached ? "starting" : "preparing",
      sourceText: input.text,
      text: cached?.spokenText ?? "",
      note: cached?.note,
      summaryFailed: cached?.summaryFailed ?? false,
      partIndex: 0,
      partCount: cached?.blobs.length ?? 1,
      metadata: input.metadata,
      error: undefined,
    });
    if (cached) {
      await this.playBlobs(cached.blobs, token);
      return;
    }

    this.scheduleLoadingCue();
    const controller = new AbortController();
    this.abort = controller;
    const live: LiveStream = {
      segments: [],
      audio: new Map(),
      ready: new Set(),
      ended: false,
      partCount: 1,
    };
    let audioChain: Promise<Blob | undefined> = Promise.resolve(undefined);

    const producer = (async () => {
      try {
        for await (const event of client.speechPrepareStream(
          { text: input.text, ...(input.refresh ? { refresh: true } : {}) },
          { signal: controller.signal },
        )) {
          if (token !== this.generation) return;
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
                wake(live);
              },
              () => wake(live),
            );
            this.emit({
              text: live.segments.filter(Boolean).join(" "),
              ...(this.state.phase === "preparing" ||
              this.state.phase === "synthesizing"
                ? { phase: "synthesizing" as const }
                : {}),
              partCount: live.partCount,
            });
          } else if (event.type === "done") {
            live.done = event.preview;
            live.ended = true;
            this.applyPreview(event.preview, live.partCount);
          } else {
            live.error = new Error(event.message);
            live.ended = true;
          }
          wake(live);
        }
        if (!live.ended) {
          live.error = new Error("The formatter stream ended early.");
          live.ended = true;
          wake(live);
        }
      } catch (error) {
        if (token !== this.generation || controller.signal.aborted) {
          live.stopped = true;
          live.ended = true;
          wake(live);
          return;
        }
        live.error =
          error instanceof Error
            ? error
            : new Error("Unable to prepare this reply.");
        live.ended = true;
        wake(live);
      }
    })();

    await waitFor(live, () => live.segments.length > 0 || live.ended);
    if (token !== this.generation) return;

    if (live.segments.length === 0) {
      if (live.error) {
        this.fail(live.error);
        return;
      }
      try {
        const prepared = live.done ?? (await client.speechPrepare(
          { text: input.text, ...(input.refresh ? { refresh: true } : {}) },
          { signal: controller.signal },
        ));
        if (token !== this.generation) return;
        await this.playPrepared(prepared, token);
      } catch (error) {
        if (token !== this.generation) return;
        this.fail(error);
      }
      return;
    }

    await this.playStreamed(live, token, producer);
  }

  stop(): void {
    this.generation += 1;
    this.abort?.abort();
    this.abort = undefined;
    this.cancelChunk?.();
    this.cancelChunk = undefined;
    this.endLoadingCue();
    this.releaseAudio();
    this.emit({ phase: "idle", partIndex: 0, partCount: 1, error: undefined });
  }

  pause(): void {
    if (this.state.phase !== "playing" || !this.audio) return;
    this.audio.pause();
    this.emit({ phase: "paused" });
  }

  resume(): void {
    if (!this.client || !this.input) return;
    if (this.state.phase === "finished") {
      void this.start(this.client, this.input);
      return;
    }
    if (this.state.phase !== "paused" || !this.audio) return;
    const token = this.generation;
    void this.audio
      .play()
      .then(() => {
        if (token !== this.generation) return;
        this.emit({ phase: "playing" });
      })
      .catch((error) => {
        if (token !== this.generation) return;
        this.fail(error instanceof Error ? error : "Playback could not resume.");
      });
  }

  retryFormatting(): void {
    if (!this.client || !this.input) return;
    void this.start(this.client, { ...this.input, refresh: true });
  }

  private emit(patch: Partial<ReadAloudState>): void {
    const phase = patch.phase ?? this.state.phase;
    if (
      phase === "playing" ||
      phase === "paused" ||
      phase === "finished" ||
      phase === "error" ||
      phase === "idle"
    ) {
      this.endLoadingCue();
    }
    this.state = {
      ...this.state,
      ...patch,
      generation: this.generation,
    };
    for (const listener of this.listeners) listener();
  }

  private applyPreview(preview: SpeechPreview, partCount: number): void {
    this.emit({
      text: preview.text,
      note: noteFor(preview),
      summaryFailed: preview.summaryFailed,
      partCount: Math.max(partCount, preview.segments.length),
    });
  }

  private fail(error: unknown): void {
    this.endLoadingCue();
    this.abort = undefined;
    this.emit({
      phase: "error",
      error:
        error instanceof Error
          ? error.message
          : typeof error === "string"
            ? error
            : "Read-aloud failed.",
    });
  }

  private canCue(): boolean {
    return (
      this.state.phase === "preparing" ||
      this.state.phase === "synthesizing" ||
      this.state.phase === "buffering" ||
      this.state.phase === "starting"
    );
  }

  private scheduleLoadingCue(): void {
    if (!isLoadingCueEnabled()) return;
    clearTimeout(this.cueTimer);
    this.cueTimer = setTimeout(() => {
      if (this.canCue()) startLoadingCue();
    }, 350);
  }

  private endLoadingCue(): void {
    clearTimeout(this.cueTimer);
    this.cueTimer = undefined;
    stopLoadingCue();
  }

  private beginBuffering(): void {
    if (this.state.phase === "buffering") return;
    this.emit({ phase: "buffering" });
    this.scheduleLoadingCue();
  }

  private async playStreamed(
    live: LiveStream,
    token: number,
    producer: Promise<void>,
  ): Promise<void> {
    const blobs: Blob[] = [];
    let index = 0;
    for (;;) {
      if (token !== this.generation) return;
      if (
        index > 0 &&
        !live.ready.has(index) &&
        !(live.ended && index >= live.segments.length) &&
        !live.error
      ) {
        this.beginBuffering();
      }
      await waitFor(
        live,
        () =>
          live.audio.has(index) ||
          (live.ended && index >= live.segments.length) ||
          Boolean(live.error) ||
          live.stopped === true,
      );
      if (token !== this.generation) return;
      const audio = live.audio.get(index);
      if (!audio) {
        this.endLoadingCue();
        if (live.error) {
          this.fail(live.error);
          return;
        }
        break;
      }
      let blob: Blob;
      try {
        blob = await audio;
        this.endLoadingCue();
      } catch (error) {
        this.endLoadingCue();
        if (token !== this.generation) return;
        this.fail(error);
        return;
      }
      if (token !== this.generation) return;
      const partCount = Math.max(
        live.partCount,
        live.done?.segments.length ?? 0,
        index + 1,
      );
      const finished = await this.playChunk(blob, token, index, partCount);
      if (!finished) return;
      blobs.push(blob);
      index += 1;
      if (live.done && blobs.length === live.segments.length) {
        this.storeCache(blobs, live.done.text, noteFor(live.done), live.done.summaryFailed);
      }
      if (live.ended && index >= live.segments.length) break;
    }

    await producer.catch(() => undefined);
    this.endLoadingCue();
    if (token !== this.generation) return;
    if (live.error) {
      this.fail(live.error);
      return;
    }
    this.emit({ phase: "finished" });
  }

  private async playPrepared(prepared: SpeechPreview, token: number): Promise<void> {
    const segments =
      prepared.segments.length > 0 ? prepared.segments : [prepared.text];
    const note = noteFor(prepared);
    this.emit({
      text: prepared.text,
      ...(note ? { note } : {}),
      summaryFailed: prepared.summaryFailed,
      phase: "synthesizing",
      partIndex: 0,
      partCount: segments.length,
    });
    const client = this.client;
    if (!client) return;
    let first: SpeechAudio;
    try {
      first = await client.speak(
        { preparedId: prepared.id, chunk: 0 },
        { signal: this.abort?.signal },
      );
    } catch (error) {
      if (token !== this.generation) return;
      this.fail(error);
      return;
    }
    if (token !== this.generation) return;
    await this.playBatchChunks(
      prepared.id,
      segments.length,
      first.blob,
      token,
      note,
      prepared.text,
      prepared.summaryFailed,
    );
  }

  private async playBatchChunks(
    preparedId: string,
    chunkCount: number,
    firstBlob: Blob,
    token: number,
    note: string | undefined,
    spokenText: string,
    summaryFailed: boolean,
  ): Promise<void> {
    const client = this.client;
    if (!client) return;
    const blobs: Blob[] = [firstBlob];
    const maybeCache = () => {
      if (blobs.length !== chunkCount) return;
      this.storeCache(blobs, spokenText, note, summaryFailed);
    };
    maybeCache();

    for (let index = 0; index < chunkCount; index += 1) {
      if (token !== this.generation) return;
      let nextReady = false;
      const nextPromise =
        index + 1 < chunkCount
          ? client
              .speak(
                { preparedId, chunk: index + 1 },
                { signal: this.abort?.signal },
              )
              .then((result) => {
                nextReady = true;
                return result.blob;
              })
          : undefined;
      const finished = await this.playChunk(
        blobs[index]!,
        token,
        index,
        chunkCount,
      );
      if (!finished) {
        void nextPromise?.catch(() => undefined);
        return;
      }
      if (!nextPromise) break;
      if (!nextReady) this.beginBuffering();
      try {
        const nextBlob = await nextPromise;
        this.endLoadingCue();
        if (token !== this.generation) return;
        blobs[index + 1] = nextBlob;
        maybeCache();
      } catch (error) {
        this.endLoadingCue();
        if (token !== this.generation) return;
        this.fail(error);
        return;
      }
    }
    this.endLoadingCue();
    if (token !== this.generation) return;
    this.emit({ phase: "finished" });
  }

  private async playBlobs(blobs: Blob[], token: number): Promise<void> {
    for (let index = 0; index < blobs.length; index += 1) {
      if (token !== this.generation) return;
      const finished = await this.playChunk(
        blobs[index]!,
        token,
        index,
        blobs.length,
      );
      if (!finished) return;
    }
    if (token !== this.generation) return;
    this.emit({ phase: "finished" });
  }

  private playChunk(
    blob: Blob,
    token: number,
    partIndex: number,
    partCount: number,
  ): Promise<boolean> {
    this.endLoadingCue();
    return new Promise((resolve) => {
      if (token !== this.generation) {
        resolve(false);
        return;
      }
      this.releaseAudio();
      const url = this.createObjectUrl(blob);
      this.objectUrl = url;
      const audio = this.createAudio(url);
      this.audio = audio;
      let settled = false;
      const finish = (value: boolean) => {
        if (settled) return;
        settled = true;
        if (this.cancelChunk === cancel) this.cancelChunk = undefined;
        resolve(value);
      };
      const cancel = () => finish(false);
      this.cancelChunk = cancel;
      audio.onended = () => {
        if (token !== this.generation) {
          finish(false);
          return;
        }
        this.releaseAudio();
        finish(true);
      };
      audio.onerror = () => {
        if (token !== this.generation) {
          finish(false);
          return;
        }
        this.releaseAudio();
        this.fail("The audio could not be played.");
        finish(false);
      };
      void audio
        .play()
        .then(() => {
          if (token !== this.generation) {
            finish(false);
            return;
          }
          this.emit({
            phase: "playing",
            partIndex,
            partCount,
          });
        })
        .catch(() => {
          if (token !== this.generation) {
            finish(false);
            return;
          }
          this.releaseAudio();
          this.fail("The browser blocked playback. Press Listen again.");
          finish(false);
        });
    });
  }

  private releaseAudio(): void {
    const audio = this.audio;
    this.audio = undefined;
    if (audio) {
      audio.onended = null;
      audio.onerror = null;
      audio.pause();
      audio.removeAttribute("src");
      audio.load();
    }
    if (this.objectUrl) {
      this.revokeObjectUrl(this.objectUrl);
      this.objectUrl = undefined;
    }
  }

  private storeCache(
    blobs: Blob[],
    spokenText: string,
    note: string | undefined,
    summaryFailed: boolean,
  ): void {
    const key = this.input?.cacheKey;
    if (!this.cache || !key || blobs.length === 0) return;
    this.cache.set(key, {
      spokenText,
      ...(note ? { note } : {}),
      summaryFailed,
      blobs: [...blobs],
    });
  }
}
