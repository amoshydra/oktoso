import { describe, expect, it, vi } from "vitest";
import type { SpeechPreview } from "@amoshydra/oktoso-contracts";
import type { HubClient, SpeechAudio } from "@amoshydra/oktoso-client";
import { ReadAloudController } from "./read-aloud";

class FakeAudio {
  onended: (() => void) | null = null;
  onerror: (() => void) | null = null;
  currentTime = 0;
  duration = 0;
  paused = true;

  play(): Promise<void> {
    this.paused = false;
    return Promise.resolve();
  }

  pause(): void {
    this.paused = true;
  }

  removeAttribute(): void {}

  load(): void {}

  end(): void {
    this.onended?.();
  }
}

function preview(overrides: Partial<SpeechPreview> = {}): SpeechPreview {
  return {
    id: "prepared-1",
    text: "First sentence. Second sentence.",
    segments: ["First sentence.", "Second sentence."],
    characters: 34,
    originalCharacters: 40,
    summaryRequested: true,
    summaryUsed: true,
    summaryFailed: false,
    codeSkipped: false,
    truncated: false,
    ...overrides,
  };
}

describe("ReadAloudController", () => {
  it("streams segments and finishes", async () => {
    const spoken: string[] = [];
    const client = {
      async *speechPrepareStream() {
        yield { type: "segment", index: 0, text: "First sentence." };
        yield { type: "segment", index: 1, text: "Second sentence." };
        yield { type: "done", preview: preview() };
      },
      async speak(input: { text?: string }) {
        spoken.push(input.text ?? "");
        return {
          blob: new Blob([input.text ?? ""]),
          mimeType: "audio/wav",
          summaryUsed: true,
          summaryFailed: false,
          codeSkipped: false,
          truncated: false,
          characters: 10,
        } satisfies SpeechAudio;
      },
      speechPrepare: async () => preview(),
    } as unknown as HubClient;
    const audios: FakeAudio[] = [];
    const controller = new ReadAloudController({
      createAudio: () => {
        const audio = new FakeAudio();
        audios.push(audio);
        return audio as unknown as HTMLAudioElement;
      },
      createObjectUrl: () => "blob:test",
      revokeObjectUrl: () => undefined,
    });

    const started = controller.start(client, {
      text: "Raw reply",
      metadata: { sessionTitle: "Example" },
    });
    await vi.waitFor(() => expect(audios).toHaveLength(1));
    audios[0]!.end();
    await vi.waitFor(() => expect(audios).toHaveLength(2));
    audios[1]!.end();
    await started;

    expect(spoken).toEqual(["First sentence.", "Second sentence."]);
    expect(controller.getState()).toMatchObject({
      phase: "finished",
      partIndex: 1,
      partCount: 2,
      metadata: { sessionTitle: "Example" },
    });
  });

  it("streams rolling native windows as formatter segments arrive", async () => {
    let releaseSecond!: () => void;
    const gate = new Promise<void>((resolve) => {
      releaseSecond = resolve;
    });
    const streamed: Array<{ text?: string; preparedId?: string }> = [];
    const client = {
      async *speechPrepareStream() {
        yield { type: "segment", index: 0, text: "One.", streaming: true };
        await gate;
        yield { type: "segment", index: 1, text: "Two.", streaming: true };
        yield {
          type: "done",
          preview: preview({
            streaming: true,
            segments: ["One.", "Two."],
            text: "One. Two.",
          }),
        };
      },
      async speak() {
        throw new Error("rolling streaming must not use blob speak");
      },
      async speakStream(input: {
        text?: string;
        preparedId?: string;
        chunk?: number;
      }) {
        streamed.push(input);
        if (input.text === "One.") releaseSecond();
        const payload = new TextEncoder().encode(input.text ?? "");
        return {
          stream: new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(payload);
              controller.close();
            },
          }),
          mimeType: "audio/wav",
          summaryUsed: false,
          summaryFailed: false,
          codeSkipped: false,
          truncated: false,
          characters: 8,
        };
      },
      speechPrepare: async () =>
        preview({
          streaming: true,
          segments: ["One.", "Two."],
          text: "One. Two.",
        }),
    } as unknown as HubClient;
    const audios: FakeAudio[] = [];
    const controller = new ReadAloudController({
      createAudio: () => {
        const audio = new FakeAudio();
        audios.push(audio);
        return audio as unknown as HTMLAudioElement;
      },
      createObjectUrl: () => "blob:stream",
      revokeObjectUrl: () => undefined,
    });

    const started = controller.start(client, { text: "Raw reply" });
    await vi.waitFor(() => expect(audios).toHaveLength(1));
    audios[0]!.end();
    await vi.waitFor(() => expect(audios).toHaveLength(2));
    audios[1]!.end();
    await started;

    expect(streamed).toEqual([
      { text: "One.", summarize: false },
      { text: "Two.", summarize: false },
    ]);
    expect(controller.getState()).toMatchObject({
      phase: "finished",
      partCount: 1,
    });
  });

  it("caches completed streamed audio for replay", async () => {
    let streamed = 0;
    const cache = new Map<string, { blobs: Blob[]; spokenText: string }>();
    const client = {
      async *speechPrepareStream() {
        yield {
          type: "done",
          preview: preview({
            streaming: true,
            segments: ["One."],
            text: "One.",
          }),
        };
      },
      speechPrepare: async () =>
        preview({ streaming: true, segments: ["One."], text: "One." }),
      async speak() {
        throw new Error("streaming playback must not use blob speak");
      },
      async speakStream() {
        streamed += 1;
        const payload = new TextEncoder().encode("streamed-audio");
        return {
          stream: new ReadableStream<Uint8Array>({
            start(controller) {
              controller.enqueue(payload);
              controller.close();
            },
          }),
          mimeType: "audio/wav",
          summaryUsed: false,
          summaryFailed: false,
          codeSkipped: false,
          truncated: false,
          characters: 4,
        };
      },
    } as unknown as HubClient;
    const audios: FakeAudio[] = [];
    const controller = new ReadAloudController({
      cache: {
        get: (key) => cache.get(key),
        set: (key, value) => cache.set(key, value),
        delete: (key) => cache.delete(key),
      },
      createAudio: () => {
        const audio = new FakeAudio();
        audios.push(audio);
        return audio as unknown as HTMLAudioElement;
      },
      createObjectUrl: () => "blob:stream-cache",
      revokeObjectUrl: () => undefined,
    });

    const first = controller.start(client, {
      text: "Raw reply",
      cacheKey: "message-stream",
    });
    await vi.waitFor(() => expect(audios).toHaveLength(1));
    audios[0]!.end();
    await first;
    expect(cache.has("message-stream")).toBe(true);

    const replay = controller.start(client, {
      text: "Raw reply",
      cacheKey: "message-stream",
    });
    await vi.waitFor(() => expect(audios).toHaveLength(2));
    audios[1]!.end();
    await replay;
    expect(streamed).toBe(1);
    expect(controller.getState().phase).toBe("finished");
  });

  it("appends MP3 stream chunks to MediaSource and plays progressively", async () => {
    const instances: Array<{
      endOfStreamCalls: number;
      appended: number[];
      readyState: string;
    }> = [];
    class FakeSourceBuffer extends EventTarget {
      updating = false;
      appendBuffer(chunk: Uint8Array): void {
        record.appended.push(chunk.byteLength);
        this.updating = true;
        setTimeout(() => {
          this.updating = false;
          this.dispatchEvent(new Event("updateend"));
        }, 0);
      }
    }
    let record = { appended: [] as number[], endOfStreamCalls: 0, readyState: "closed" };
    class FakeMediaSource extends EventTarget {
      readyState = "closed";
      static isTypeSupported(): boolean {
        return true;
      }
      constructor() {
        super();
        instances.push(record);
        setTimeout(() => {
          this.readyState = "open";
          record.readyState = "open";
          this.dispatchEvent(new Event("sourceopen"));
        }, 0);
      }
      addSourceBuffer(): FakeSourceBuffer {
        return new FakeSourceBuffer();
      }
      endOfStream(): void {
        this.readyState = "ended";
        record.endOfStreamCalls += 1;
        record.readyState = "ended";
      }
    }
    record = { appended: [], endOfStreamCalls: 0, readyState: "closed" };
    vi.stubGlobal("MediaSource", FakeMediaSource);
    try {
      const payloads = [new Uint8Array([1, 2, 3]), new Uint8Array([4, 5])];
      const client = {
        async *speechPrepareStream() {
          yield {
            type: "done",
            preview: preview({
              streaming: true,
              segments: ["One."],
              text: "One.",
            }),
          };
        },
        speechPrepare: async () =>
          preview({ streaming: true, segments: ["One."], text: "One." }),
        async speak() {
          throw new Error("streaming playback must not use blob speak");
        },
        async speakStream() {
          return {
            stream: new ReadableStream<Uint8Array>({
              start(controller) {
                for (const payload of payloads) controller.enqueue(payload);
                controller.close();
              },
            }),
            mimeType: "audio/mpeg",
            summaryUsed: false,
            summaryFailed: false,
            codeSkipped: false,
            truncated: false,
            characters: 4,
          };
        },
      } as unknown as HubClient;
      const audios: FakeAudio[] = [];
      const controller = new ReadAloudController({
        createAudio: () => {
          const audio = new FakeAudio();
          audios.push(audio);
          return audio as unknown as HTMLAudioElement;
        },
        createObjectUrl: () => "blob:mse",
        revokeObjectUrl: () => undefined,
      });

      const started = controller.start(client, { text: "Raw reply" });
      await vi.waitFor(() => expect(audios).toHaveLength(1));
      await vi.waitFor(() => expect(record.appended).toEqual([3, 2]));
      await vi.waitFor(() => expect(record.endOfStreamCalls).toBe(1));
      audios[0]!.end();
      await started;
      expect(controller.getState().phase).toBe("finished");
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("falls back to script-split chunks when streaming voice tags fail", async () => {
    const spoken: string[] = [];
    const client = {
      async *speechPrepareStream() {
        yield { type: "segment", index: 0, text: "Hello 你好", streaming: true };
        yield {
          type: "done",
          preview: preview({
            streaming: true,
            segments: ["Hello 你好"],
            text: "Hello 你好",
          }),
        };
      },
      async speak(input: { text?: string }) {
        spoken.push(input.text ?? "");
        return {
          blob: new Blob([input.text ?? ""]),
          mimeType: "audio/wav",
          summaryUsed: false,
          summaryFailed: false,
          codeSkipped: false,
          truncated: false,
          characters: 6,
        } satisfies SpeechAudio;
      },
      async speakStream() {
        const error = new Error("voice tags rejected") as Error & {
          code: string;
        };
        error.code = "speech_voice_tags_unsupported";
        throw error;
      },
      speechPrepare: async () =>
        preview({
          streaming: true,
          segments: ["Hello 你好"],
          text: "Hello 你好",
        }),
    } as unknown as HubClient;
    const audios: FakeAudio[] = [];
    const controller = new ReadAloudController({
      createAudio: () => {
        const audio = new FakeAudio();
        audios.push(audio);
        return audio as unknown as HTMLAudioElement;
      },
      createObjectUrl: () => "blob:fallback",
      revokeObjectUrl: () => undefined,
    });

    const started = controller.start(client, { text: "Raw reply" });
    await vi.waitFor(() => expect(audios).toHaveLength(1));
    audios[0]!.end();
    await vi.waitFor(() => expect(audios).toHaveLength(2));
    audios[1]!.end();
    await started;

    expect(spoken).toEqual(["Hello ", "你好"]);
    expect(controller.getState()).toMatchObject({
      phase: "finished",
      partCount: 1,
      text: "Hello 你好",
    });
  });

  it("falls back to script-split chunks from a prepared streaming preview", async () => {
    const spoken: string[] = [];
    const prepared = preview({
      streaming: true,
      segments: ["The total is 100 元."],
      text: "The total is 100 元.",
    });
    const client = {
      async *speechPrepareStream() {
        yield { type: "done", preview: prepared };
      },
      async speak(input: { text?: string }) {
        spoken.push(input.text ?? "");
        return {
          blob: new Blob([input.text ?? ""]),
          mimeType: "audio/wav",
          summaryUsed: false,
          summaryFailed: false,
          codeSkipped: false,
          truncated: false,
          characters: 6,
        } satisfies SpeechAudio;
      },
      async speakStream() {
        const error = new Error("voice tags rejected") as Error & {
          code: string;
        };
        error.code = "speech_voice_tags_unsupported";
        throw error;
      },
      speechPrepare: async () => prepared,
    } as unknown as HubClient;
    const audios: FakeAudio[] = [];
    const controller = new ReadAloudController({
      createAudio: () => {
        const audio = new FakeAudio();
        audios.push(audio);
        return audio as unknown as HTMLAudioElement;
      },
      createObjectUrl: () => "blob:fallback-prepared",
      revokeObjectUrl: () => undefined,
    });

    const started = controller.start(client, { text: "Raw reply" });
    await vi.waitFor(() => expect(audios).toHaveLength(1));
    audios[0]!.end();
    await vi.waitFor(() => expect(audios).toHaveLength(2));
    audios[1]!.end();
    await started;

    expect(spoken).toEqual(["The total is ", "100 元."]);
    expect(controller.getState()).toMatchObject({
      phase: "finished",
      partCount: 2,
    });
  });

  it("uses the host cache on replay", async () => {
    const cache = new Map<string, { blobs: Blob[]; spokenText: string }>();
    const client = {
      async *speechPrepareStream() {
        yield {
          type: "done",
          preview: preview({ segments: ["One."], text: "One." }),
        };
      },
      async speak() {
        return {
          blob: new Blob(["one"]),
          mimeType: "audio/wav",
          summaryUsed: false,
          summaryFailed: false,
          codeSkipped: false,
          truncated: false,
          characters: 4,
        } satisfies SpeechAudio;
      },
      speechPrepare: async () =>
        preview({ segments: ["One."], text: "One." }),
    } as unknown as HubClient;
    const audios: FakeAudio[] = [];
    const controller = new ReadAloudController({
      cache: {
        get: (key) => cache.get(key),
        set: (key, value) => cache.set(key, value),
        delete: (key) => cache.delete(key),
      },
      createAudio: () => {
        const audio = new FakeAudio();
        audios.push(audio);
        return audio as unknown as HTMLAudioElement;
      },
      createObjectUrl: () => "blob:test",
      revokeObjectUrl: () => undefined,
    });

    const first = controller.start(client, {
      text: "Raw reply",
      cacheKey: "message-1",
    });
    await vi.waitFor(() => expect(audios).toHaveLength(1));
    audios[0]!.end();
    await first;
    expect(cache.has("message-1")).toBe(true);

    const second = controller.start(client, {
      text: "Raw reply",
      cacheKey: "message-1",
    });
    await vi.waitFor(() => expect(audios).toHaveLength(2));
    audios[1]!.end();
    await second;
    expect(controller.getState().phase).toBe("finished");
  });
});
