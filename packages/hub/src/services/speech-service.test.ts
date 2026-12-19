import { describe, expect, it } from "vitest";
import { MemoryStateStore } from "@amoshydra/oktoso-storage";
import { AssistantSettingsService } from "./assistant-settings";
import { createSecretBox } from "../lib/secret-box";
import type { Logger } from "../lib/logger";
import { SpeechService } from "./speech-service";

const logger = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
} as unknown as Logger;

async function enabledSettings(): Promise<AssistantSettingsService> {
  const settings = new AssistantSettingsService(
    new MemoryStateStore(),
    createSecretBox("test-token"),
  );
  await settings.update({
    speech: {
      enabled: true,
      baseUrl: "https://tts.example/v1",
      model: "kokoro",
      voice: "af_heart",
      format: "mp3",
      speed: 1,
      timeoutMs: 5_000,
      summarize: true,
      apiKey: "speech-key",
    },
  });
  return settings;
}

describe("SpeechService", () => {
  it("falls back to stripped text when the summary model fails", async () => {
    const settings = await enabledSettings();
    await settings.update({
      reply: {
        enabled: true,
        baseUrl: "https://summary.example/v1",
        model: "small-model",
      },
    });
    let speechInput = "";
    const fetchImpl = (async (
      input: RequestInfo | URL,
      init?: RequestInit,
    ) => {
      if (String(input).endsWith("/chat/completions")) {
        return new Response("nope", { status: 500 });
      }
      speechInput = (JSON.parse(String(init?.body)) as { input: string }).input;
      return new Response(new Uint8Array([1, 2]), {
        status: 200,
        headers: { "content-type": "audio/mpeg" },
      });
    }) as typeof fetch;

    const result = await new SpeechService(
      settings,
      logger,
      fetchImpl,
    ).synthesize({ text: "A long reply. ".repeat(200) });

    expect(result.document.notes.summaryFailed).toBe(true);
    expect(result.document.notes.summaryUsed).toBe(false);
    expect(speechInput).toContain("A long reply.");
  });

  it("does not use the Even G2 reply config for web speech formatting", async () => {
    const settings = await enabledSettings();
    await settings.update({
      speech: { alwaysSummarize: true },
      reply: { enabled: false },
      g2Reply: {
        enabled: true,
        baseUrl: "https://g2-summary.example/v1",
        model: "glass-model",
      },
    });
    let formatterCalls = 0;
    const fetchImpl = (async (input: RequestInfo | URL) => {
      if (String(input).endsWith("/chat/completions")) {
        formatterCalls += 1;
        throw new Error("The G2 reply config must not format web speech");
      }
      return new Response(new Uint8Array([1, 2]), {
        status: 200,
        headers: { "content-type": "audio/mpeg" },
      });
    }) as typeof fetch;

    const result = await new SpeechService(
      settings,
      logger,
      fetchImpl,
    ).synthesize({ text: "Short reply." });

    expect(formatterCalls).toBe(0);
    expect(result.document.notes.summaryUsed).toBe(false);
  });

  it("summarizes every reply when alwaysSummarize is on", async () => {
    const settings = await enabledSettings();
    await settings.update({
      speech: { alwaysSummarize: true },
      reply: {
        enabled: true,
        baseUrl: "https://summary.example/v1",
        model: "small-model",
      },
    });
    let summaryCalls = 0;
    let speechInput = "";
    let summaryBody: {
      max_tokens?: number;
      messages?: Array<{ content?: string }>;
    } = {};
    const fetchImpl = (async (
      input: RequestInfo | URL,
      init?: RequestInit,
    ) => {
      if (String(input).endsWith("/chat/completions")) {
        summaryCalls += 1;
        summaryBody = JSON.parse(String(init?.body)) as typeof summaryBody;
        return new Response(
          JSON.stringify({
            choices: [{ message: { content: "A short summary." } }],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      speechInput = (JSON.parse(String(init?.body)) as { input: string }).input;
      return new Response(new Uint8Array([1, 2]), {
        status: 200,
        headers: { "content-type": "audio/mpeg" },
      });
    }) as typeof fetch;

    const result = await new SpeechService(
      settings,
      logger,
      fetchImpl,
    ).synthesize({ text: "Short reply." });

    expect(summaryCalls).toBe(1);
    expect(result.document.notes.summaryUsed).toBe(true);
    expect(speechInput).toBe("A short summary.");
    expect(summaryBody.max_tokens).toBeGreaterThan(1_024);
    expect(summaryBody.messages?.[0]?.content).toContain(
      "Preserve every factual detail",
    );
    expect(summaryBody.messages?.[0]?.content).toContain(
      "must not exceed 7500 characters",
    );
    expect(summaryBody.messages?.[0]?.content).toContain(
      "ceiling, not a target",
    );
    expect(summaryBody.messages?.[0]?.content).not.toContain(
      "two to four short sentences",
    );
  });

  it("tells the formatter 7,500 characters but still hard-caps at 8,000", async () => {
    const settings = await enabledSettings();
    await settings.update({
      speech: { alwaysSummarize: true },
      reply: {
        enabled: true,
        baseUrl: "https://summary.example/v1",
        model: "small-model",
      },
    });
    let prompt = "";
    const longSummary = "Preserve this sentence. ".repeat(400);
    const fetchImpl = (async (
      input: RequestInfo | URL,
      init?: RequestInit,
    ) => {
      if (String(input).endsWith("/chat/completions")) {
        prompt = (
          JSON.parse(String(init?.body)) as {
            messages: Array<{ content?: string }>;
          }
        ).messages[0]?.content ?? "";
        return new Response(
          JSON.stringify({
            choices: [{ message: { content: longSummary } }],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      return new Response(new Uint8Array([1, 2]), {
        status: 200,
        headers: { "content-type": "audio/mpeg" },
      });
    }) as typeof fetch;

    const result = await new SpeechService(
      settings,
      logger,
      fetchImpl,
    ).synthesize({ text: "Short reply." });

    expect(prompt).toContain("must not exceed 7500 characters");
    expect(prompt).toContain("ceiling, not a target");
    expect(result.document.text.length).toBeLessThanOrEqual(8_000);
    expect(result.document.notes.truncated).toBe(true);
  });

  it("streams the first segment before the formatter finishes", async () => {
    const settings = await enabledSettings();
    await settings.update({
      speech: { alwaysSummarize: true },
      reply: {
        enabled: true,
        baseUrl: "https://summary.example/v1",
        model: "small-model",
      },
    });
    const encoder = new TextEncoder();
    let release: (() => void) | undefined;
    const rest = new Promise<void>((resolve) => {
      release = resolve;
    });
    let formatterFinished = false;
    const fetchImpl = (async (
      input: RequestInfo | URL,
      init?: RequestInit,
    ) => {
      if (!String(input).endsWith("/chat/completions")) {
        throw new Error("unexpected fetch");
      }
      const body = JSON.parse(String(init?.body)) as { stream?: boolean };
      expect(body.stream).toBe(true);
      const stream = new ReadableStream<Uint8Array>({
        async start(controller) {
          const frame = (text: string) =>
            controller.enqueue(
              encoder.encode(
                `data: ${JSON.stringify({ choices: [{ delta: { content: text } }] })}\n\n`,
              ),
            );
          frame(
            "The migration is approved and Maya owns the change, while Devon owns rollback and the incident bridge stays open. ",
          );
          await Promise.race([
            rest,
            new Promise<void>((resolve) => setTimeout(resolve, 200)),
          ]);
          frame("The canary limit is eighteen percent of traffic. ");
          controller.enqueue(encoder.encode("data: [DONE]\n\n"));
          formatterFinished = true;
          controller.close();
        },
      });
      return new Response(stream, {
        status: 200,
        headers: { "content-type": "text/event-stream" },
      });
    }) as typeof fetch;

    const service = new SpeechService(settings, logger, fetchImpl);
    const events = [];
    const iterator = service
      .prepareStream({ text: "A short raw reply.", summarize: true })
      [Symbol.asyncIterator]();
    const first = await iterator.next();
    expect(first.done).toBe(false);
    expect(first.value).toMatchObject({ type: "segment", index: 0 });
    expect(first.value).toHaveProperty("text");
    expect(formatterFinished).toBe(false);

    release?.();
    for (;;) {
      const next = await iterator.next();
      if (next.done) break;
      events.push(next.value);
    }
    expect(formatterFinished).toBe(true);
    const done = events.find((event) => event.type === "done");
    expect(done).toMatchObject({
      type: "done",
      preview: {
        summaryUsed: true,
        summaryFailed: false,
      },
    });
  });

  it("keeps streamed later segments small enough to prefetch", async () => {
    const settings = await enabledSettings();
    await settings.update({
      speech: { alwaysSummarize: true },
      reply: {
        enabled: true,
        baseUrl: "https://summary.example/v1",
        model: "small-model",
      },
    });
    const formatted = "The migration is approved and Maya owns the change. ".repeat(
      20,
    );
    const fetchImpl = (async (input: RequestInfo | URL) => {
      if (!String(input).endsWith("/chat/completions")) {
        throw new Error("unexpected fetch");
      }
      return new Response(
        `data: ${JSON.stringify({
          choices: [{ delta: { content: formatted } }],
        })}\n\ndata: [DONE]\n\n`,
        { status: 200, headers: { "content-type": "text/event-stream" } },
      );
    }) as typeof fetch;

    const segments: string[] = [];
    for await (const event of new SpeechService(
      settings,
      logger,
      fetchImpl,
    ).prepareStream({ text: "Short reply.", summarize: true })) {
      if (event.type === "segment") segments.push(event.text);
    }

    expect(segments.length).toBeGreaterThan(1);
    expect(segments[0]!.length).toBeLessThanOrEqual(120);
    expect(segments.slice(1).every((segment) => segment.length <= 400)).toBe(
      true,
    );
  });

  it("falls back when the formatter stream fails before the first segment", async () => {
    const settings = await enabledSettings();
    await settings.update({
      speech: { alwaysSummarize: true },
      reply: {
        enabled: true,
        baseUrl: "https://summary.example/v1",
        model: "small-model",
      },
    });
    const fetchImpl = (async (input: RequestInfo | URL) => {
      if (String(input).endsWith("/chat/completions")) {
        return new Response("nope", { status: 500 });
      }
      throw new Error("unexpected fetch");
    }) as typeof fetch;

    const service = new SpeechService(settings, logger, fetchImpl);
    const events = [];
    for await (const event of service.prepareStream({
      text: "A long reply. ".repeat(200),
      summarize: true,
    })) {
      events.push(event);
    }

    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      type: "done",
      preview: {
        summaryRequested: true,
        summaryFailed: true,
        summaryUsed: false,
      },
    });
    expect(
      events[0]?.type === "done" ? events[0].preview.text : "",
    ).toContain("A long reply.");
  });

  it("retries the formatter when refresh is set", async () => {
    const settings = await enabledSettings();
    await settings.update({
      speech: { alwaysSummarize: true },
      reply: {
        enabled: true,
        baseUrl: "https://summary.example/v1",
        model: "small-model",
      },
    });
    let formatterCalls = 0;
    const fetchImpl = (async (input: RequestInfo | URL) => {
      if (!String(input).endsWith("/chat/completions")) {
        throw new Error("unexpected fetch");
      }
      formatterCalls += 1;
      if (formatterCalls === 1) {
        return new Response("unavailable", { status: 500 });
      }
      const frame = (text: string) =>
        `data: ${JSON.stringify({
          choices: [{ delta: { content: text } }],
        })}\n\n`;
      return new Response(
        `${frame("The formatted retry is ready. ")}data: [DONE]\n\n`,
        { status: 200, headers: { "content-type": "text/event-stream" } },
      );
    }) as typeof fetch;

    const service = new SpeechService(settings, logger, fetchImpl);
    const fallback = [];
    for await (const event of service.prepareStream({
      text: "Short reply.",
      summarize: true,
    })) {
      fallback.push(event);
    }
    expect(fallback).toEqual([
      expect.objectContaining({
        type: "done",
        preview: expect.objectContaining({
          summaryFailed: true,
          summaryUsed: false,
        }),
      }),
    ]);

    const retried = [];
    for await (const event of service.prepareStream({
      text: "Short reply.",
      summarize: true,
      refresh: true,
    })) {
      retried.push(event);
    }
    expect(formatterCalls).toBe(2);
    expect(retried[0]).toMatchObject({
      type: "segment",
      text: "The formatted retry is ready.",
    });
    expect(retried.at(-1)).toMatchObject({
      type: "done",
      preview: {
        summaryUsed: true,
        summaryFailed: false,
      },
    });
  });

  it("reuses prepared text without a second summary call", async () => {
    const settings = await enabledSettings();
    await settings.update({
      speech: { alwaysSummarize: true },
      reply: {
        enabled: true,
        baseUrl: "https://summary.example/v1",
        model: "small-model",
      },
    });
    let summaryCalls = 0;
    let speechInput = "";
    const fetchImpl = (async (
      input: RequestInfo | URL,
      init?: RequestInit,
    ) => {
      if (String(input).endsWith("/chat/completions")) {
        summaryCalls += 1;
        return new Response(
          JSON.stringify({
            choices: [{ message: { content: "Prepared summary." } }],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      speechInput = (JSON.parse(String(init?.body)) as { input: string }).input;
      return new Response(new Uint8Array([1, 2]), {
        status: 200,
        headers: { "content-type": "audio/mpeg" },
      });
    }) as typeof fetch;
    const service = new SpeechService(settings, logger, fetchImpl);

    const prepared = await service.prepare({ text: "Short reply." });
    const result = await service.synthesize({ preparedId: prepared.id });

    expect(summaryCalls).toBe(1);
    expect(prepared.text).toBe("Prepared summary.");
    expect(speechInput).toBe("Prepared summary.");
    expect(result.document.text).toBe("Prepared summary.");
  });

  it("lists voices from the configured engine", async () => {
    const settings = await enabledSettings();
    const fetchImpl = (async (
      input: RequestInfo | URL,
      init?: RequestInit,
    ) => {
      expect(String(input)).toBe("https://tts.example/v1/audio/voices");
      expect((init?.headers as Record<string, string>).Authorization).toBe(
        "Bearer speech-key",
      );
      return new Response(
        JSON.stringify({
          voices: [
            { id: "af_heart", name: "Heart" },
            "am_michael",
            { id: "af_heart" },
          ],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }) as typeof fetch;

    const voices = await new SpeechService(
      settings,
      logger,
      fetchImpl,
    ).voices();
    expect(voices).toEqual([
      { id: "af_heart", name: "Heart" },
      { id: "am_michael" },
    ]);
  });

  it("reuses the prepared id for identical text and settings", async () => {
    const settings = await enabledSettings();
    await settings.update({
      speech: { alwaysSummarize: true },
      reply: {
        enabled: true,
        baseUrl: "https://summary.example/v1",
        model: "small-model",
      },
    });
    let summaryCalls = 0;
    const fetchImpl = (async (input: RequestInfo | URL) => {
      if (!String(input).endsWith("/chat/completions")) {
        throw new Error("unexpected audio request");
      }
      summaryCalls += 1;
      return new Response(
        JSON.stringify({
          choices: [{ message: { content: "A reusable spoken version." } }],
        }),
        { status: 200, headers: { "content-type": "application/json" } },
      );
    }) as typeof fetch;
    const service = new SpeechService(settings, logger, fetchImpl);

    const first = await service.prepare({ text: "Short reply." });
    const second = await service.prepare({ text: "Short reply." });

    expect(second.id).toBe(first.id);
    expect(second.text).toBe("A reusable spoken version.");
    expect(summaryCalls).toBe(1);
  });

  it("synthesizes prepared segments one at a time", async () => {
    const settings = await enabledSettings();
    await settings.update({ speech: { summarize: false } });
    const inputs: string[] = [];
    const fetchImpl = (async (
      _input: RequestInfo | URL,
      init?: RequestInit,
    ) => {
      inputs.push((JSON.parse(String(init?.body)) as { input: string }).input);
      return new Response(new Uint8Array([1, 2]), {
        status: 200,
        headers: { "content-type": "audio/mpeg" },
      });
    }) as typeof fetch;
    const service = new SpeechService(settings, logger, fetchImpl);
    const prepared = await service.prepare({
      text: "First sentence. ".repeat(100),
    });
    expect(prepared.segments.length).toBeGreaterThan(1);
    expect(prepared.segments[0]!.length).toBeLessThanOrEqual(350);

    const first = await service.synthesize({
      preparedId: prepared.id,
      chunk: 0,
    });
    const second = await service.synthesize({
      preparedId: prepared.id,
      chunk: 1,
    });
    const repeated = await service.synthesize({
      preparedId: prepared.id,
      chunk: 0,
    });

    expect(inputs).toEqual([
      prepared.segments[0],
      prepared.segments[1],
    ]);
    expect(first.chunkIndex).toBe(0);
    expect(first.chunkCount).toBe(prepared.segments.length);
    expect(second.chunkIndex).toBe(1);
    expect(repeated.chunkIndex).toBe(0);
    expect(repeated.audio).toEqual(first.audio);

    await settings.update({ speech: { voice: "am_michael" } });
    const changedVoice = await service.synthesize({
      preparedId: prepared.id,
      chunk: 0,
    });
    expect(changedVoice.chunkIndex).toBe(0);
    expect(inputs).toHaveLength(3);
    expect(inputs[2]).toBe(prepared.segments[0]);

    await expect(
      service.synthesize({ preparedId: prepared.id, chunk: 99 }),
    ).rejects.toMatchObject({ code: "speech_chunk_invalid", status: 400 });
  });

  it("reuses audio for repeated streamed text segments", async () => {
    const settings = await enabledSettings();
    await settings.update({ speech: { summarize: false } });
    let engineCalls = 0;
    const fetchImpl = (async () => {
      engineCalls += 1;
      return new Response(new Uint8Array([1, 2]), {
        status: 200,
        headers: { "content-type": "audio/mpeg" },
      });
    }) as typeof fetch;
    const service = new SpeechService(settings, logger, fetchImpl);
    const text = "The canary limit is eighteen percent of traffic.";

    const first = await service.synthesize({ text, summarize: false });
    const second = await service.synthesize({ text, summarize: false });

    expect(engineCalls).toBe(1);
    expect(second.audio).toEqual(first.audio);
  });

  it("does not summarize short prose in the default mode", async () => {
    const settings = await enabledSettings();
    let summaryCalls = 0;
    const fetchImpl = (async (input: RequestInfo | URL) => {
      if (String(input).endsWith("/chat/completions")) {
        summaryCalls += 1;
      }
      return new Response(new Uint8Array([1, 2]), {
        status: 200,
        headers: { "content-type": "audio/mpeg" },
      });
    }) as typeof fetch;

    const result = await new SpeechService(
      settings,
      logger,
      fetchImpl,
    ).synthesize({ text: "Short reply." });

    expect(summaryCalls).toBe(0);
    expect(result.document.notes.summaryRequested).toBe(false);
  });

  it("previews the summary that always mode would speak", async () => {
    const settings = await enabledSettings();
    await settings.update({
      speech: { alwaysSummarize: true },
      reply: {
        enabled: true,
        baseUrl: "https://summary.example/v1",
        model: "small-model",
      },
    });
    let engineCalls = 0;
    const fetchImpl = (async (input: RequestInfo | URL) => {
      if (String(input).endsWith("/chat/completions")) {
        return new Response(
          JSON.stringify({
            choices: [{ message: { content: "The short spoken summary." } }],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      engineCalls += 1;
      throw new Error("the engine should not be called");
    }) as typeof fetch;

    const preview = await new SpeechService(
      settings,
      logger,
      fetchImpl,
    ).prepare({ text: "Short reply." });

    expect(preview.id).toBeTruthy();
    expect(preview.text).toBe("The short spoken summary.");
    expect(preview.summaryRequested).toBe(true);
    expect(preview.summaryUsed).toBe(true);
    expect(preview.summaryFailed).toBe(false);
    expect(engineCalls).toBe(0);
  });

  it("previews the prepared text without calling the engine", async () => {
    const settings = await enabledSettings();
    await settings.update({ speech: { summarize: false } });
    const fetchImpl = (async () => {
      throw new Error("the engine should not be called");
    }) as typeof fetch;

    const preview = await new SpeechService(
      settings,
      logger,
      fetchImpl,
    ).prepare({
      text: "## Plan\n\n```sh\npnpm build\n```\n\nRun `pnpm test` and see https://example.com.",
    });

    expect(preview.id).toBeTruthy();
    expect(preview.text).toContain("Run pnpm test");
    expect(preview.text).toContain("https://example.com");
    expect(preview.text).not.toContain("pnpm build");
    expect(preview.summaryUsed).toBe(false);
    expect(preview.codeSkipped).toBe(true);
    expect(preview.originalCharacters).toBeGreaterThan(preview.characters);
  });

  it("rejects a message with no speakable text", async () => {
    const settings = await enabledSettings();
    const fetchImpl = (async () =>
      new Response(new Uint8Array([1]), {
        status: 200,
        headers: { "content-type": "audio/mpeg" },
      })) as typeof fetch;

    await expect(
      new SpeechService(settings, logger, fetchImpl).synthesize({
        text: "```sh\npnpm build\n```",
      }),
    ).rejects.toMatchObject({ code: "speech_empty", status: 422 });
  });

  it("maps upstream failures and timeouts", async () => {
    const settings = await enabledSettings();
    const failing = (async () =>
      new Response("upstream exploded", { status: 503 })) as typeof fetch;
    await expect(
      new SpeechService(settings, logger, failing).synthesize({
        text: "Read this.",
        summarize: false,
      }),
    ).rejects.toMatchObject({
      code: "speech_failed",
      status: 502,
      retryable: true,
    });

    const timeout = (async () => {
      throw new DOMException("timed out", "TimeoutError");
    }) as typeof fetch;
    await expect(
      new SpeechService(settings, logger, timeout).synthesize({
        text: "Read this.",
        summarize: false,
      }),
    ).rejects.toMatchObject({
      code: "speech_timeout",
      status: 504,
      retryable: true,
    });
  });

  it("rejects a disabled or unconfigured engine", async () => {
    const disabled = new AssistantSettingsService(
      new MemoryStateStore(),
      createSecretBox("test-token"),
    );
    const fetchImpl = (async () => new Response()) as typeof fetch;
    await expect(
      new SpeechService(disabled, logger, fetchImpl).synthesize({
        text: "Read this.",
      }),
    ).rejects.toMatchObject({ code: "speech_disabled", status: 409 });

    await disabled.update({ speech: { enabled: true, baseUrl: "" } });
    await expect(
      new SpeechService(disabled, logger, fetchImpl).synthesize({
        text: "Read this.",
      }),
    ).rejects.toMatchObject({ code: "speech_unavailable", status: 409 });
  });
});
