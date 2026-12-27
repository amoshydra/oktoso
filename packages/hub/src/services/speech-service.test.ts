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
      speech: {
        formatter: {
          baseUrl: "https://summary.example/v1",
          model: "small-model",
        },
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

  it("uses a dedicated speech formatter without enabling reply assistance", async () => {
    const settings = await enabledSettings();
    await settings.update({
      reply: {
        enabled: false,
        baseUrl: "https://reply.example/v1",
        model: "reply-model",
      },
      speech: {
        alwaysSummarize: true,
      },
    });
    await settings.update({
      speech: {
        formatter: {
          baseUrl: "https://formatter.example/v1",
          model: "formatter-model",
          apiKey: "formatter-key",
          disableThinking: true,
          timeoutMs: 60_000,
        },
      },
    });
    let formatterCalls: string[] = [];
    let speechInput = "";
    const fetchImpl = (async (
      input: RequestInfo | URL,
      init?: RequestInit,
    ) => {
      const url = String(input);
      if (url.endsWith("/chat/completions")) {
        formatterCalls.push(url);
        const headers = new Headers(init?.headers);
        expect(headers.get("authorization")).toBe("Bearer formatter-key");
        return new Response(
          JSON.stringify({
            choices: [{ message: { content: "Formatted spoken answer." } }],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        );
      }
      if (url.endsWith("/audio/speech")) {
        speechInput = (JSON.parse(String(init?.body)) as { input: string }).input;
        return new Response(new Uint8Array([1]), {
          status: 200,
          headers: { "content-type": "audio/mpeg" },
        });
      }
      throw new Error(`Unexpected URL ${url}`);
    }) as typeof fetch;
    const result = await new SpeechService(
      settings,
      logger,
      fetchImpl,
    ).synthesize({ text: "Short reply." });

    expect(formatterCalls).toEqual([
      "https://formatter.example/v1/chat/completions",
    ]);
    expect(result.document.notes.summaryUsed).toBe(true);
    expect(speechInput).toBe("Formatted spoken answer.");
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
      speech: {
        alwaysSummarize: true,
        formatter: {
          baseUrl: "https://summary.example/v1",
          model: "small-model",
        },
      },
    });
    let summaryCalls = 0;
    let speechInput = "";
    let summaryBody: {
      max_tokens?: number;
      messages?: Array<{ role?: string; content?: string }>;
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
    const systemMessage = summaryBody.messages?.find(
      (message) => message.role === "system",
    )?.content;
    const userMessage = summaryBody.messages?.find(
      (message) => message.role === "user",
    )?.content;
    expect(systemMessage).toContain("English stays English");
    expect(systemMessage).toContain("Never translate");
    expect(userMessage).toContain("Preserve every factual detail");
    expect(userMessage).toContain("must not exceed 7500 characters");
    expect(userMessage).toContain("ceiling, not a target");
    expect(userMessage).toContain("Language reminder:");
    expect(userMessage).not.toContain("two to four short sentences");
  });

  it("tells the formatter 7,500 characters but still hard-caps at 8,000", async () => {
    const settings = await enabledSettings();
    await settings.update({
      speech: {
        alwaysSummarize: true,
        formatter: {
          baseUrl: "https://summary.example/v1",
          model: "small-model",
        },
      },
    });
    let prompt = "";
    const longSummary = "Preserve this sentence. ".repeat(400);
    const fetchImpl = (async (
      input: RequestInfo | URL,
      init?: RequestInit,
    ) => {
      if (String(input).endsWith("/chat/completions")) {
        prompt =
          (
            JSON.parse(String(init?.body)) as {
              messages: Array<{ role?: string; content?: string }>;
            }
          ).messages.find((message) => message.role === "user")?.content ?? "";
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
      speech: {
        alwaysSummarize: true,
        formatter: {
          baseUrl: "https://summary.example/v1",
          model: "small-model",
        },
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
      speech: {
        alwaysSummarize: true,
        formatter: {
          baseUrl: "https://summary.example/v1",
          model: "small-model",
        },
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

  it("stops a formatter stream that loops on repeated words", async () => {
    const settings = await enabledSettings();
    await settings.update({
      speech: {
        summarize: true,
        alwaysSummarize: true,
        formatter: {
          baseUrl: "https://summary.example/v1",
          model: "small-model",
        },
      },
    });
    let aborted = false;
    const frame = (text: string) =>
      `data: ${JSON.stringify({
        choices: [{ delta: { content: text } }],
      })}\n\n`;
    const fetchImpl = (async (
      _input: RequestInfo | URL,
      init?: RequestInit,
    ) => {
      init?.signal?.addEventListener("abort", () => {
        aborted = true;
      });
      const body =
        frame("The deployment status is green and the next line is") +
        frame(" " + "curly brace ".repeat(200)) +
        "data: [DONE]\n\n";
      return new Response(
        new ReadableStream<Uint8Array>({
          start(controller) {
            controller.enqueue(new TextEncoder().encode(body));
            controller.close();
          },
        }),
        { status: 200, headers: { "content-type": "text/event-stream" } },
      );
    }) as typeof fetch;
    const events = [];
    for await (const event of new SpeechService(
      settings,
      logger,
      fetchImpl,
    ).prepareStream({
      text: "A long reply.",
      summarize: true,
    })) {
      events.push(event);
    }
    const preview = events.at(-1);
    expect(preview?.type).toBe("done");
    if (preview?.type !== "done") return;
    const text = preview.preview.text;
    expect(text.length).toBeLessThan(200);
    expect((text.match(/curly brace/gi) ?? []).length).toBe(2);
    expect(aborted).toBe(true);
  });

  it("falls back when the formatter stream fails before the first segment", async () => {
    const settings = await enabledSettings();
    await settings.update({
      speech: {
        alwaysSummarize: true,
        formatter: {
          baseUrl: "https://summary.example/v1",
          model: "small-model",
        },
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
      speech: {
        alwaysSummarize: true,
        formatter: {
          baseUrl: "https://summary.example/v1",
          model: "small-model",
        },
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

  it("previews streaming support for the Qwen MP3 engine", async () => {
    const settings = await enabledSettings();
    await settings.update({
      speech: {
        summarize: false,
        model: "qwen3-tts",
        voice: "Serena",
        format: "mp3",
      },
    });
    const preview = await new SpeechService(
      settings,
      logger,
      (async () => {
        throw new Error("no engine call");
      }) as typeof fetch,
    ).prepare({ text: "你好，世界。", summarize: false });
    expect(preview.streaming).toBe(true);
    expect(preview.segments).toEqual(["你好，世界。"]);

    await settings.update({ speech: { model: "kokoro", voice: "af_heart" } });
    const kokoro = await new SpeechService(
      settings,
      logger,
      (async () => {
        throw new Error("no engine call");
      }) as typeof fetch,
    ).prepare({ text: "你好，世界。", summarize: false });
    expect(kokoro.streaming).toBe(true);

    await settings.update({
      speech: { provider: "kokoro-chunked" },
    });
    const chunked = await new SpeechService(
      settings,
      logger,
      (async () => {
        throw new Error("no engine call");
      }) as typeof fetch,
    ).prepare({ text: "你好，世界。", summarize: false });
    expect(chunked.streaming).toBeUndefined();
  });

  it("opens a streamed synthesis request with stream enabled and caches the stream", async () => {
    const settings = await enabledSettings();
    await settings.update({
      speech: {
        summarize: false,
        model: "qwen3-tts",
        voice: "Serena",
        format: "mp3",
        instruct: "Speak like a calm airport announcer.",
      },
    });
    let calls = 0;
    let captured: Record<string, unknown> = {};
    const fetchImpl = (async (
      _input: RequestInfo | URL,
      init?: RequestInit,
    ) => {
      calls += 1;
      captured = JSON.parse(String(init?.body)) as Record<string, unknown>;
      const encoded = new TextEncoder().encode("chunk");
      const stream = new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(encoded);
          controller.close();
        },
      });
      return new Response(stream, {
        status: 200,
        headers: { "content-type": "audio/mpeg" },
      });
    }) as typeof fetch;
    const service = new SpeechService(settings, logger, fetchImpl);
    const prepared = await service.prepare({
      text: "你好，世界。",
      summarize: false,
    });
    const result = await service.stream({
      preparedId: prepared.id,
      chunk: 0,
    });

    expect(captured).toMatchObject({
      model: "qwen3-tts",
      voice: "Serena",
      input: "你好，世界。",
      stream: true,
      instruct: "Speak like a calm airport announcer.",
    });
    expect(result.mimeType).toBe("audio/mpeg");
    expect(result.chunkIndex).toBe(0);
    expect(result.chunkCount).toBe(1);
    const reader = result.stream.getReader();
    let first = await reader.read();
    while (!first.done) first = await reader.read();
    expect(new TextDecoder().decode(first.value ?? new Uint8Array())).toBe("");
    const readAll = async () => {
      const response = await service.stream({
        preparedId: prepared.id,
        chunk: 0,
      });
      const out = response.stream.getReader();
      const parts: Uint8Array[] = [];
      for (;;) {
        const { done, value } = await out.read();
        if (done) break;
        if (value) parts.push(value);
      }
      return new Blob(parts as BlobPart[]);
    };
    const firstBytes = await readAll();
    const secondBytes = await readAll();
    expect(calls).toBe(1);
    expect(await firstBytes.text()).toBe("chunk");
    expect(await secondBytes.text()).toBe("chunk");
  });

  it("streams a prepared reply as one request when no chunk is selected", async () => {
    const settings = await enabledSettings();
    await settings.update({
      speech: {
        summarize: false,
        model: "qwen3-tts",
        voice: "Serena",
        format: "mp3",
      },
    });
    let capturedInput = "";
    const fetchImpl = (async (
      _input: RequestInfo | URL,
      init?: RequestInit,
    ) => {
      capturedInput = (JSON.parse(String(init?.body)) as { input: string })
        .input;
      return new Response(new Uint8Array([1, 2]), {
        status: 200,
        headers: { "content-type": "audio/mpeg" },
      });
    }) as typeof fetch;
    const service = new SpeechService(settings, logger, fetchImpl);
    const prepared = await service.prepare({
      text: "First sentence. ".repeat(100),
      summarize: false,
    });
    expect(prepared.segments.length).toBeGreaterThan(1);

    const result = await service.stream({ preparedId: prepared.id });

    expect(capturedInput).toBe(prepared.text);
    expect(result.chunkIndex).toBeUndefined();
    expect(result.chunkCount).toBe(1);
    const reader = result.stream.getReader();
    for (;;) {
      const { done } = await reader.read();
      if (done) break;
    }
  });

  it("reuses prepared text without a second summary call", async () => {
    const settings = await enabledSettings();
    await settings.update({
      speech: {
        alwaysSummarize: true,
        formatter: {
          baseUrl: "https://summary.example/v1",
          model: "small-model",
        },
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
            { id: "af_heart", name: "Heart", gender: "female" },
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

    await settings.update({
      speech: { model: "qwen3-tts", voice: "Serena" },
    });
    const qwenVoices = await new SpeechService(
      settings,
      logger,
      (async () =>
        new Response(
          JSON.stringify({
            voices: [
              { id: "Vivian", name: "Vivian", gender: "female" },
              { id: "Aiden", name: "Aiden", gender: "male" },
            ],
          }),
          { status: 200, headers: { "content-type": "application/json" } },
        )) as typeof fetch,
    ).voices();
    expect(qwenVoices).toEqual([
      { id: "Vivian", name: "Vivian", gender: "female" },
      { id: "Aiden", name: "Aiden", gender: "male" },
    ]);
  });

  it("sends the voice instruction only to engines that support it", async () => {
    const settings = await enabledSettings();
    await settings.update({
      speech: {
        model: "qwen3-tts",
        voice: "Serena",
        format: "mp3",
        instruct: "Speak like a calm airport announcer.",
      },
    });
    const bodies: Array<{ instruct?: string }> = [];
    const fetchImpl = (async (
      _input: RequestInfo | URL,
      init?: RequestInit,
    ) => {
      bodies.push(
        JSON.parse(String(init?.body)) as { instruct?: string },
      );
      return new Response(new Uint8Array([1, 2]), {
        status: 200,
        headers: { "content-type": "audio/mpeg" },
      });
    }) as typeof fetch;
    const service = new SpeechService(settings, logger, fetchImpl);

    await service.synthesize({ text: "Hello.", summarize: false });
    expect(bodies[0]?.instruct).toBe(
      "Speak like a calm airport announcer.",
    );

    await settings.update({
      speech: { model: "kokoro", voice: "af_heart" },
    });
    await service.synthesize({ text: "Hello.", summarize: false });
    expect(bodies[1]?.instruct).toBeUndefined();
  });

  it("reuses the prepared id for identical text and settings", async () => {
    const settings = await enabledSettings();
    await settings.update({
      speech: {
        alwaysSummarize: true,
        formatter: {
          baseUrl: "https://summary.example/v1",
          model: "small-model",
        },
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
      speech: {
        alwaysSummarize: true,
        formatter: {
          baseUrl: "https://summary.example/v1",
          model: "small-model",
        },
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

  it("auto-selects native Kokoro voices for CJK and Latin text", async () => {
    const settings = await enabledSettings();
    await settings.update({ speech: { summarize: false } });
    const bodies: Array<Record<string, unknown>> = [];
    const fetchImpl = (async (
      _input: RequestInfo | URL,
      init?: RequestInit,
    ) => {
      bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return new Response(new Uint8Array([1, 2]), {
        status: 200,
        headers: { "content-type": "audio/mpeg" },
      });
    }) as typeof fetch;
    const service = new SpeechService(settings, logger, fetchImpl);

    await service.synthesize({ text: "你好，世界。", summarize: false });
    await service.synthesize({ text: "こんにちは、世界。", summarize: false });
    await service.synthesize({ text: "Hello world.", summarize: false });

    expect(bodies[0]).toMatchObject({ voice: "zf_xiaoxiao" });
    expect(bodies[1]).toMatchObject({ voice: "jf_alpha" });
    expect(bodies[2]).toMatchObject({ voice: "af_heart" });
    for (const body of bodies) {
      expect(body).not.toHaveProperty("lang_code");
      expect(body).not.toHaveProperty("allow_voice_tags");
    }

    await settings.update({ speech: { voice: "zf_xiaoxiao" } });
    await service.synthesize({ text: "Hello world.", summarize: false });
    expect(bodies[3]).toMatchObject({ voice: "af_heart" });

    await settings.update({ speech: { voice: "am_michael" } });
    await service.synthesize({ text: "你好，世界。", summarize: false });
    expect(bodies[4]).toMatchObject({ voice: "zm_yunxi" });
  });

  it("keeps a mixed-language sentence whole with voice tags", async () => {
    const settings = await enabledSettings();
    await settings.update({ speech: { summarize: false } });
    const bodies: Array<Record<string, unknown>> = [];
    const fetchImpl = (async (
      _input: RequestInfo | URL,
      init?: RequestInit,
    ) => {
      bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return new Response(new Uint8Array([1, 2]), {
        status: 200,
        headers: { "content-type": "audio/mpeg" },
      });
    }) as typeof fetch;
    const service = new SpeechService(settings, logger, fetchImpl);
    const prepared = await service.prepare({
      text: "请运行 npm install 命令。",
      summarize: false,
    });

    expect(prepared.segments).toEqual(["请运行 npm install 命令。"]);
    await service.synthesize({ preparedId: prepared.id, chunk: 0 });

    expect(bodies).toHaveLength(1);
    expect(bodies[0]).toMatchObject({
      voice: "af_heart",
      allow_voice_tags: true,
      input:
        "[voice:zf_xiaoxiao]请运行 [voice:af_heart]npm install [voice:zf_xiaoxiao]命令。",
    });
    expect(bodies[0]).not.toHaveProperty("lang_code");
  });

  it("uses explicit Kokoro language voice overrides for mixed script", async () => {
    const settings = await enabledSettings();
    await settings.update({
      speech: {
        summarize: false,
        languageVoices: { zh: "zf_xiaoyi", ja: "jf_nezumi" },
      },
    });
    const bodies: Array<Record<string, unknown>> = [];
    const fetchImpl = (async (
      _input: RequestInfo | URL,
      init?: RequestInit,
    ) => {
      bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return new Response(new Uint8Array([1, 2]), {
        status: 200,
        headers: { "content-type": "audio/mpeg" },
      });
    }) as typeof fetch;
    const service = new SpeechService(settings, logger, fetchImpl);

    await service.synthesize({
      text: "请运行 npm install 命令。",
      summarize: false,
    });
    await service.synthesize({
      text: "こんにちは good morning 世界。",
      summarize: false,
    });

    expect(bodies[0]).toMatchObject({
      voice: "af_heart",
      allow_voice_tags: true,
      input:
        "[voice:zf_xiaoyi]请运行 [voice:af_heart]npm install [voice:zf_xiaoyi]命令。",
    });
    expect(bodies[1]).toMatchObject({
      voice: "af_heart",
      allow_voice_tags: true,
      input:
        "[voice:jf_nezumi]こんにちは [voice:af_heart]good morning [voice:jf_nezumi]世界。",
    });
  });

  it("keeps leading numbers and punctuation with the first script voice", async () => {
    const settings = await enabledSettings();
    await settings.update({ speech: { summarize: false } });
    const bodies: Array<Record<string, unknown>> = [];
    const fetchImpl = (async (
      _input: RequestInfo | URL,
      init?: RequestInit,
    ) => {
      bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return new Response(new Uint8Array([1, 2]), {
        status: 200,
        headers: { "content-type": "audio/mpeg" },
      });
    }) as typeof fetch;
    const service = new SpeechService(settings, logger, fetchImpl);

    await service.synthesize({
      text: "2026年发布 Qwen3-TTS",
      summarize: false,
    });

    expect(bodies).toHaveLength(1);
    expect(bodies[0]).toMatchObject({
      voice: "af_heart",
      allow_voice_tags: true,
      input:
        "[voice:zf_xiaoxiao]2026年发布 [voice:af_heart]Qwen3-TTS",
    });
  });

  it("moves a numeric phrase before CJK text to the CJK voice", async () => {
    const settings = await enabledSettings();
    await settings.update({ speech: { summarize: false } });
    const bodies: Array<Record<string, unknown>> = [];
    const fetchImpl = (async (
      _input: RequestInfo | URL,
      init?: RequestInit,
    ) => {
      bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return new Response(new Uint8Array([1, 2]), {
        status: 200,
        headers: { "content-type": "audio/mpeg" },
      });
    }) as typeof fetch;
    const service = new SpeechService(settings, logger, fetchImpl);

    await service.synthesize({
      text: "The total is 100 元.",
      summarize: false,
    });
    await service.synthesize({ text: "v2发布", summarize: false });

    expect(bodies[0]).toMatchObject({
      allow_voice_tags: true,
      input:
        "The total is [voice:zf_xiaoxiao]100 元.",
    });
    expect(bodies[1]).toMatchObject({
      allow_voice_tags: true,
      input: "v2[voice:zf_xiaoxiao]发布",
    });
  });

  it("splits mixed Kokoro chunked segments at script boundaries", async () => {
    const settings = await enabledSettings();
    await settings.update({
      speech: { summarize: false, provider: "kokoro-chunked" },
    });
    const bodies: Array<Record<string, unknown>> = [];
    const fetchImpl = (async (
      _input: RequestInfo | URL,
      init?: RequestInit,
    ) => {
      bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      return new Response(new Uint8Array([1, 2]), {
        status: 200,
        headers: { "content-type": "audio/mpeg" },
      });
    }) as typeof fetch;
    const service = new SpeechService(settings, logger, fetchImpl);
    const prepared = await service.prepare({
      text: "请运行 npm install 命令。",
      summarize: false,
    });

    expect(prepared.segments).toEqual([
      "请运行 ",
      "npm install ",
      "命令。",
    ]);
    for (let chunk = 0; chunk < prepared.segments.length; chunk += 1) {
      await service.synthesize({ preparedId: prepared.id, chunk });
    }

    expect(bodies).toHaveLength(3);
    expect(bodies[0]).toMatchObject({
      voice: "zf_xiaoxiao",
      input: "请运行 ",
    });
    expect(bodies[1]).toMatchObject({
      voice: "af_heart",
      input: "npm install ",
    });
    expect(bodies[2]).toMatchObject({
      voice: "zf_xiaoxiao",
      input: "命令。",
    });
    for (const body of bodies) {
      expect(body).not.toHaveProperty("allow_voice_tags");
    }
  });

  it("signals rejected voice tags on split-enabled streams", async () => {
    const settings = await enabledSettings();
    await settings.update({ speech: { summarize: false } });
    let calls = 0;
    const fetchImpl = (async () => {
      calls += 1;
      return new Response("voice tags disabled", { status: 422 });
    }) as typeof fetch;

    await expect(
      new SpeechService(settings, logger, fetchImpl).stream({
        text: "请运行 npm install 命令。",
        summarize: false,
        splitVoiceTags: true,
      }),
    ).rejects.toMatchObject({
      code: "speech_voice_tags_unsupported",
      status: 422,
    });
    expect(calls).toBe(1);
  });

  it("falls back to one native voice when the engine rejects voice tags", async () => {
    const settings = await enabledSettings();
    await settings.update({ speech: { summarize: false } });
    const bodies: Array<Record<string, unknown>> = [];
    let calls = 0;
    const fetchImpl = (async (
      _input: RequestInfo | URL,
      init?: RequestInit,
    ) => {
      calls += 1;
      bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      if (calls === 1) {
        return new Response("Voice tags are disabled", {
          status: 400,
          headers: { "content-type": "text/plain" },
        });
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
    ).synthesize({ text: "请运行 npm install 命令。", summarize: false });

    expect(result.audio.byteLength).toBe(2);
    expect(bodies).toHaveLength(2);
    expect(bodies[0]).toMatchObject({ allow_voice_tags: true });
    expect(bodies[1]).toMatchObject({
      voice: "zf_xiaoxiao",
      input: "请运行 npm install 命令。",
    });
    expect(bodies[1]).not.toHaveProperty("allow_voice_tags");
  });

  it("retries with the configured voice when a native voice is rejected", async () => {
    const settings = await enabledSettings();
    await settings.update({ speech: { summarize: false } });
    const bodies: Array<Record<string, unknown>> = [];
    let calls = 0;
    const fetchImpl = (async (
      _input: RequestInfo | URL,
      init?: RequestInit,
    ) => {
      calls += 1;
      bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      if (calls === 1) {
        return new Response("Unknown voice", {
          status: 400,
          headers: { "content-type": "text/plain" },
        });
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
    ).synthesize({ text: "你好。", summarize: false });

    expect(result.audio.byteLength).toBe(2);
    expect(bodies).toHaveLength(2);
    expect(bodies[0]).toMatchObject({ voice: "zf_xiaoxiao" });
    expect(bodies[1]).toMatchObject({
      voice: "af_heart",
      lang_code: "z",
    });
  });

  it("retries without lang_code for non-Kokoro engines", async () => {
    const settings = await enabledSettings();
    await settings.update({
      speech: { summarize: false, model: "tts-1", voice: "alloy" },
    });
    const bodies: Array<Record<string, unknown>> = [];
    let calls = 0;
    const fetchImpl = (async (
      _input: RequestInfo | URL,
      init?: RequestInit,
    ) => {
      calls += 1;
      bodies.push(JSON.parse(String(init?.body)) as Record<string, unknown>);
      if (calls === 1) {
        return new Response("Unknown field: lang_code", {
          status: 400,
          headers: { "content-type": "text/plain" },
        });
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
    ).synthesize({ text: "你好。", summarize: false });

    expect(result.audio.byteLength).toBe(2);
    expect(bodies).toHaveLength(2);
    expect(bodies[0]).toMatchObject({ voice: "alloy", lang_code: "z" });
    expect(bodies[1]).not.toHaveProperty("lang_code");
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
