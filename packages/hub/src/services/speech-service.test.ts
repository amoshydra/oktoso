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
