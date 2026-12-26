import type { SpeechPreview } from "@amoshydra/oktoso-contracts";
import type {
  HubClient,
  SpeechAudio,
  SpeechStreamAudio,
} from "@amoshydra/oktoso-client";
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
  createObjectUrl?: (source: Blob | MediaSource) => string;
  revokeObjectUrl?: (url: string) => void;
}

interface LiveStream {
  segments: string[];
  audio: Map<number, Promise<Blob>>;
  ready: Set<number>;
  streaming: boolean;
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

const HAS_CJK_CHARACTER =
  /[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}]/u;
const HAS_LATIN_CHARACTER = /\p{Script=Latin}/u;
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

function voiceTagsUnsupported(error: unknown): boolean {
  return Boolean(
    error &&
      typeof error === "object" &&
      (error as { code?: unknown }).code ===
        "speech_voice_tags_unsupported",
  );
}

/**
 * Split each prepared segment at CJK/Latin boundaries. Neutral characters
 * stay with the preceding run; leading neutral text joins the first run. This
 * mirrors the hub's fallback when the TTS engine rejects inline voice tags.
 */
function splitSpeechScriptSegments(segments: string[]): string[] {
  const output: string[] = [];
  for (const segment of segments) {
    const runs: Array<{
      kind: "cjk" | "latin" | undefined;
      text: string;
    }> = [];
    let leading = "";
    let current:
      | { kind: "cjk" | "latin" | undefined; text: string }
      | undefined;
    for (const character of segment) {
      const kind: "cjk" | "latin" | undefined =
        HAS_CJK_CHARACTER.test(character)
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
    if (runs.length > 1) {
      for (const run of runs) output.push(run.text);
    } else {
      output.push(segment);
    }
  }
  return output;
}

type NativeWindowResult =
  | { kind: "blob"; text: string; blob: Blob }
  | { kind: "done" }
  | { kind: "error"; text: string; error: unknown };

interface NativeWindowPrefetch {
  promise: Promise<NativeWindowResult>;
  ready: () => boolean;
}

async function readSpeechStreamBlob(
  stream: ReadableStream<Uint8Array>,
  mimeType: string,
): Promise<Blob> {
  const reader = stream.getReader();
  const chunks: Uint8Array[] = [];
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    if (value && value.byteLength > 0) chunks.push(value);
  }
  return new Blob(chunks as BlobPart[], { type: mimeType });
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
  private readonly createObjectUrl: (source: Blob | MediaSource) => string;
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
      ((source) => URL.createObjectURL(source));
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
      streaming: false,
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
            if (event.streaming === true) live.streaming = true;
            if (!live.streaming) {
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
            }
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
            this.applyPreview(event.preview, live.partCount, live.streaming);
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

  private applyPreview(
    preview: SpeechPreview,
    partCount: number,
    singleStream = false,
  ): void {
    this.emit({
      text: preview.text,
      note: noteFor(preview),
      summaryFailed: preview.summaryFailed,
      partCount: singleStream
        ? 1
        : Math.max(partCount, preview.segments.length),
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
    if (live.streaming) {
      await this.playRollingWindows(live, token, producer);
      return;
    }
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

  /**
   * Native streaming engines use rolling windows: start a progressive native
   * stream on the first formatter segment, then prefetch later segments while
   * the current window plays. This avoids waiting for the whole formatter
   * rewrite before first audio, while keeping native streams per larger window.
   */
  private async playRollingWindows(
    live: LiveStream,
    token: number,
    producer: Promise<void>,
  ): Promise<void> {
    const client = this.client;
    if (!client || typeof client.speakStream !== "function") {
      this.fail(new Error("Streaming is unavailable."));
      return;
    }
    const createPrefetch = (index: number): NativeWindowPrefetch => {
      let resolved = false;
      const promise = (async (): Promise<NativeWindowResult> => {
        await waitFor(
          live,
          () =>
            live.segments[index] !== undefined ||
            live.ended ||
            Boolean(live.error) ||
            live.stopped === true,
        );
        if (token !== this.generation) return { kind: "done" };
        const text = live.segments[index];
        if (text === undefined) {
          if (live.error) {
            return { kind: "error", text: "", error: live.error };
          }
          return { kind: "done" };
        }
        try {
          const audio = await client.speakStream(
            { text, summarize: false },
            { signal: this.abort?.signal },
          );
          const blob = await readSpeechStreamBlob(audio.stream, audio.mimeType);
          return { kind: "blob", text, blob };
        } catch (error) {
          return { kind: "error", text, error };
        }
      })();
      const tracked = promise.then(
        (result) => {
          resolved = true;
          return result;
        },
        (error) => {
          resolved = true;
          throw error;
        },
      );
      return { promise: tracked, ready: () => resolved };
    };

    await waitFor(
      live,
      () =>
        live.segments[0] !== undefined ||
        live.ended ||
        Boolean(live.error) ||
        live.stopped === true,
    );
    if (token !== this.generation) return;
    if (live.segments[0] === undefined) {
      await producer.catch(() => undefined);
      if (token !== this.generation) return;
      if (live.error) this.fail(live.error);
      else this.emit({ phase: "finished" });
      return;
    }

    const firstText = live.segments[0]!;
    let nextPrefetch: NativeWindowPrefetch | undefined;
    const firstOutcome = await this.playStream(
      () =>
        client.speakStream!(
          { text: firstText, summarize: false },
          { signal: this.abort?.signal },
        ),
      token,
      0,
      1,
      () => {
        nextPrefetch = createPrefetch(1);
      },
    );
    if (token !== this.generation) return;
    const blobs: Blob[] = [];
    if (!firstOutcome.finished) {
      if (firstOutcome.error && voiceTagsUnsupported(firstOutcome.error)) {
        const fallback = await this.playFallbackWindow(firstText, token);
        if (!fallback.finished) return;
        blobs.push(...fallback.blobs);
        nextPrefetch = createPrefetch(1);
      } else {
        if (firstOutcome.error) this.fail(firstOutcome.error);
        return;
      }
    } else if (firstOutcome.blob) {
      blobs.push(firstOutcome.blob);
    }

    let index = 1;
    let prefetch = nextPrefetch;
    for (;;) {
      if (token !== this.generation) return;
      prefetch ??= createPrefetch(index);
      if (!prefetch.ready()) this.beginBuffering();
      const result = await prefetch.promise;
      if (token !== this.generation) return;
      if (result.kind === "done") break;
      if (result.kind === "error") {
        if (voiceTagsUnsupported(result.error) && result.text) {
          const fallback = await this.playFallbackWindow(result.text, token);
          if (!fallback.finished) return;
          blobs.push(...fallback.blobs);
          index += 1;
          prefetch = undefined;
          continue;
        }
        this.endLoadingCue();
        this.fail(result.error);
        return;
      }
      this.endLoadingCue();
      const next = createPrefetch(index + 1);
      const finished = await this.playChunk(result.blob, token, 0, 1);
      if (!finished) {
        void next.promise.catch(() => undefined);
        return;
      }
      blobs.push(result.blob);
      index += 1;
      prefetch = next;
    }

    await producer.catch(() => undefined);
    this.endLoadingCue();
    if (token !== this.generation) return;
    if (live.error) {
      this.fail(live.error);
      return;
    }
    if (live.done && blobs.length > 0) {
      this.storeCache(
        blobs,
        live.done.text,
        noteFor(live.done),
        live.done.summaryFailed,
      );
    }
    this.emit({ phase: "finished" });
  }

  private async playFallbackWindow(
    text: string,
    token: number,
  ): Promise<{ finished: boolean; blobs: Blob[] }> {
    const client = this.client;
    if (!client) return { finished: false, blobs: [] };
    const segments = splitSpeechScriptSegments([text]).filter(
      (segment) => segment.trim().length > 0,
    );
    if (segments.length === 0) return { finished: true, blobs: [] };
    const blobs: Blob[] = [];
    for (const segment of segments) {
      if (token !== this.generation) return { finished: false, blobs };
      let blob: Blob;
      try {
        blob = await client
          .speak(
            { text: segment, summarize: false },
            { signal: this.abort?.signal },
          )
          .then((result) => result.blob);
      } catch (error) {
        if (token !== this.generation) return { finished: false, blobs };
        this.fail(error);
        return { finished: false, blobs };
      }
      if (token !== this.generation) return { finished: false, blobs };
      const finished = await this.playChunk(blob, token, 0, 1);
      if (!finished) return { finished: false, blobs };
      blobs.push(blob);
    }
    return { finished: true, blobs };
  }

  private async playPrepared(prepared: SpeechPreview, token: number): Promise<void> {
    const segments =
      prepared.segments.length > 0 ? prepared.segments : [prepared.text];
    const singleStream = prepared.streaming === true;
    const note = noteFor(prepared);
    this.emit({
      text: prepared.text,
      ...(note ? { note } : {}),
      summaryFailed: prepared.summaryFailed,
      phase: "synthesizing",
      partIndex: 0,
      partCount: singleStream ? 1 : segments.length,
    });
    const client = this.client;
    if (!client) return;
    if (singleStream && typeof client.speakStream === "function") {
      const outcome = await this.playStream(
        () =>
          client.speakStream(
            { preparedId: prepared.id },
            { signal: this.abort?.signal },
          ),
        token,
        0,
        1,
      );
      if (!outcome.finished) {
        if (outcome.error && voiceTagsUnsupported(outcome.error)) {
          await this.playFallbackSegments(
            splitSpeechScriptSegments(segments),
            token,
            note,
            prepared.text,
            prepared.summaryFailed,
          );
          return;
        }
        if (outcome.error) this.fail(outcome.error);
        return;
      }
      this.endLoadingCue();
      if (token !== this.generation) return;
      if (outcome.blob) {
        this.storeCache(
          [outcome.blob],
          prepared.text,
          note,
          prepared.summaryFailed,
        );
      }
      this.emit({ phase: "finished" });
      return;
    }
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
    await this.playChunkSequence(
      (index) =>
        client
          .speak(
            { preparedId, chunk: index },
            { signal: this.abort?.signal },
          )
          .then((result) => result.blob),
      chunkCount,
      firstBlob,
      token,
      note,
      spokenText,
      summaryFailed,
    );
  }

  private async playFallbackSegments(
    segments: string[],
    token: number,
    note: string | undefined,
    spokenText: string,
    summaryFailed: boolean,
  ): Promise<void> {
    const client = this.client;
    if (!client) return;
    const clean = segments.filter((segment) => segment.trim().length > 0);
    if (clean.length === 0) {
      this.fail(new Error("No speakable text in view."));
      return;
    }
    let first: Blob;
    try {
      first = await client.speak(
        { text: clean[0]!, summarize: false },
        { signal: this.abort?.signal },
      ).then((result) => result.blob);
    } catch (error) {
      if (token !== this.generation) return;
      this.fail(error);
      return;
    }
    if (token !== this.generation) return;
    await this.playChunkSequence(
      (index) =>
        client
          .speak(
            { text: clean[index]!, summarize: false },
            { signal: this.abort?.signal },
          )
          .then((result) => result.blob),
      clean.length,
      first,
      token,
      note,
      spokenText,
      summaryFailed,
    );
  }

  private async playChunkSequence(
    fetchChunk: (index: number) => Promise<Blob>,
    chunkCount: number,
    firstBlob: Blob,
    token: number,
    note: string | undefined,
    spokenText: string,
    summaryFailed: boolean,
  ): Promise<void> {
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
          ? fetchChunk(index + 1).then((blob) => {
              nextReady = true;
              return blob;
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

  private supportsMse(mimeType: string): boolean {
    if (
      typeof MediaSource === "undefined" ||
      typeof MediaSource.isTypeSupported !== "function"
    ) {
      return false;
    }
    try {
      return MediaSource.isTypeSupported(mimeType);
    } catch {
      return false;
    }
  }

  /**
   * Play one progressively streamed audio response. When the browser supports
   * MSE for the content type, bytes are appended as they arrive and playback
   * starts before the stream completes. Otherwise the bytes are buffered and
   * played once through the normal audio-element path.
   */
  private async playStream(
    open: () => Promise<SpeechStreamAudio>,
    token: number,
    partIndex: number,
    partCount: number,
    onStreamComplete?: () => void,
  ): Promise<{ finished: boolean; blob: Blob | null; error?: unknown }> {
    let result: SpeechStreamAudio;
    try {
      result = await open();
    } catch (error) {
      if (token !== this.generation) return { finished: false, blob: null };
      return { finished: false, blob: null, error };
    }
    if (token !== this.generation) {
      void result.stream.cancel().catch(() => undefined);
      return { finished: false, blob: null };
    }
    const reader = result.stream.getReader();
    const chunks: Uint8Array[] = [];

    if (!this.supportsMse(result.mimeType)) {
      try {
        for (;;) {
          const { done, value } = await reader.read();
          if (token !== this.generation) {
            void reader.cancel().catch(() => undefined);
            return { finished: false, blob: null };
          }
          if (done) break;
          if (value && value.byteLength > 0) chunks.push(value);
        }
      } catch (error) {
        if (token !== this.generation) return { finished: false, blob: null };
        this.fail(error);
        return { finished: false, blob: null };
      }
      if (token === this.generation) onStreamComplete?.();
      const blob = new Blob(chunks as BlobPart[], { type: result.mimeType });
      const finished = await this.playChunk(blob, token, partIndex, partCount);
      return { finished, blob: finished ? blob : null };
    }

    let settle!: (value: boolean) => void;
    const playback = new Promise<boolean>((resolve) => {
      settle = resolve;
    });
    let settled = false;
    let cancel: () => void = () => undefined;
    const finish = (value: boolean) => {
      if (settled) return;
      settled = true;
      if (!value) void reader.cancel().catch(() => undefined);
      if (this.cancelChunk === cancel) this.cancelChunk = undefined;
      settle(value);
    };
    cancel = () => finish(false);
    this.cancelChunk = cancel;

    this.endLoadingCue();
    this.releaseAudio();
    const mediaSource = new MediaSource();
    const url = this.createObjectUrl(mediaSource);
    this.objectUrl = url;
    const audio = this.createAudio(url);
    this.audio = audio;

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

    void (async () => {
      try {
        await new Promise<void>((resolve) => {
          if (mediaSource.readyState === "open") {
            resolve();
            return;
          }
          const onOpen = () => {
            mediaSource.removeEventListener("sourceopen", onOpen);
            resolve();
          };
          mediaSource.addEventListener("sourceopen", onOpen, { once: true });
        });
        if (token !== this.generation || settled) {
          void reader.cancel().catch(() => undefined);
          finish(false);
          return;
        }
        const sourceBuffer = mediaSource.addSourceBuffer(result.mimeType);
        void audio
          .play()
          .then(() => {
            if (token !== this.generation) {
              finish(false);
              return;
            }
            this.emit({ phase: "playing", partIndex, partCount });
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
        const append = (chunk: Uint8Array) =>
          new Promise<void>((resolve, reject) => {
            if (token !== this.generation || settled) {
              resolve();
              return;
            }
            const cleanup = () => {
              sourceBuffer.removeEventListener("updateend", onEnd);
              sourceBuffer.removeEventListener("error", onError);
            };
            const onEnd = () => {
              cleanup();
              resolve();
            };
            const onError = () => {
              cleanup();
              reject(new Error("Audio buffer append failed."));
            };
            sourceBuffer.addEventListener("updateend", onEnd);
            sourceBuffer.addEventListener("error", onError);
            try {
              sourceBuffer.appendBuffer(chunk as BufferSource);
            } catch (error) {
              cleanup();
              reject(error);
            }
          });
        for (;;) {
          if (token !== this.generation || settled) {
            void reader.cancel().catch(() => undefined);
            break;
          }
          const { done, value } = await reader.read();
          if (token !== this.generation || settled) {
            void reader.cancel().catch(() => undefined);
            break;
          }
          if (done) break;
          if (value && value.byteLength > 0) {
            chunks.push(value);
            await append(value);
          }
        }
        if (token === this.generation && !settled) {
          onStreamComplete?.();
        }
        if (
          !settled &&
          token === this.generation &&
          mediaSource.readyState === "open" &&
          !sourceBuffer.updating
        ) {
          try {
            mediaSource.endOfStream();
          } catch {
            // Stream already closed.
          }
        }
      } catch (error) {
        if (token !== this.generation || settled) return;
        this.releaseAudio();
        this.fail(error instanceof Error ? error : "The audio stream failed.");
        finish(false);
      }
    })();

    const completed = await playback;
    const blob = new Blob(chunks as BlobPart[], { type: result.mimeType });
    return { finished: completed, blob: completed ? blob : null };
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
