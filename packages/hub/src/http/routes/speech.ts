import type { Context, Hono } from "hono";
import { streamSSE } from "hono/streaming";
import type { SpeechSynthesisResult, SpeechStreamSynthesisResult } from "../../services/speech-service";
import {
  zSpeechAudioInput,
  zSpeechInput,
} from "@amoshydra/oktoso-contracts";
import type { SpeechService } from "../../services/speech-service";
import type { AppEnv } from "../types";
import { AppError, badRequest } from "../../domain/errors";

function applySpeechHeaders(
  c: Context<AppEnv>,
  result: SpeechSynthesisResult | SpeechStreamSynthesisResult,
): void {
  c.header("Content-Type", result.mimeType);
  c.header("Cache-Control", "no-store");
  c.header("X-Oktoso-Speech-Model", result.model);
  c.header("X-Oktoso-Speech-Voice", result.voice);
  c.header("X-Oktoso-Speech-Characters", String(result.document.text.length));
  c.header("X-Oktoso-Speech-Chunks", String(result.chunkCount));
  if (result.chunkIndex !== undefined) {
    c.header(
      "X-Oktoso-Speech-Chunk",
      `${result.chunkIndex}/${result.chunkCount}`,
    );
  }
  c.header(
    "X-Oktoso-Speech-Summary",
    result.document.notes.summaryUsed
      ? "used"
      : result.document.notes.summaryFailed
        ? "failed"
        : "off",
  );
  c.header(
    "X-Oktoso-Speech-Code-Skipped",
    result.document.notes.codeBlocks > 0 || result.document.notes.tables > 0
      ? "true"
      : "false",
  );
  c.header(
    "X-Oktoso-Speech-Truncated",
    result.document.notes.truncated ? "true" : "false",
  );
}

export function registerSpeechRoutes(
  app: Hono<AppEnv>,
  speech: SpeechService,
): void {
  app.post("/api/v1/speech", async (c) => {
    const body = await c.req.json().catch(() => undefined);
    const parsed = zSpeechAudioInput.safeParse(body);
    if (!parsed.success) {
      throw badRequest("Invalid speech request", {
        issues: parsed.error.issues,
      });
    }

    const result = await speech.synthesize({
      ...parsed.data,
      signal: c.req.raw.signal,
    });
    applySpeechHeaders(c, result);
    return c.body(result.audio);
  });

  app.post("/api/v1/speech/stream", async (c) => {
    const body = await c.req.json().catch(() => undefined);
    const parsed = zSpeechAudioInput.safeParse(body);
    if (!parsed.success) {
      throw badRequest("Invalid speech request", {
        issues: parsed.error.issues,
      });
    }

    const result = await speech.stream({
      ...parsed.data,
      ...(c.req.header("x-oktoso-speech-voice-tags") === "split"
        ? { splitVoiceTags: true }
        : {}),
      signal: c.req.raw.signal,
    });
    applySpeechHeaders(c, result);
    c.header("X-Accel-Buffering", "no");
    return c.body(result.stream);
  });

  app.get("/api/v1/speech/voices", async (c) =>
    c.json({ data: await speech.voices() }),
  );

  app.post("/api/v1/speech/prepare/stream", async (c) => {
    const body = await c.req.json().catch(() => undefined);
    const parsed = zSpeechInput.safeParse(body);
    if (!parsed.success) {
      throw badRequest("Invalid speech request", {
        issues: parsed.error.issues,
      });
    }

    c.header("Cache-Control", "no-cache");
    c.header("X-Accel-Buffering", "no");

    return streamSSE(c, async (stream) => {
      try {
        for await (const event of speech.prepareStream({
          ...parsed.data,
          signal: c.req.raw.signal,
        })) {
          if (stream.aborted || stream.closed) return;
          await stream.writeSSE({
            event: event.type,
            data: JSON.stringify(event),
          });
          if (event.type === "done") return;
        }
      } catch (error) {
        if (stream.aborted || stream.closed) return;
        const failure =
          error instanceof AppError
            ? error
            : new AppError(
                "speech_stream_failed",
                "Unable to prepare speech",
                502,
              );
        await stream
          .writeSSE({
            event: "error",
            data: JSON.stringify({
              type: "error",
              code: failure.code,
              message: failure.message,
              ...(failure.retryable ? { retryable: true } : {}),
            }),
          })
          .catch(() => undefined);
      }
    });
  });

  const prepare = async (c: Context<AppEnv>) => {
    const body = await c.req.json().catch(() => undefined);
    const parsed = zSpeechInput.safeParse(body);
    if (!parsed.success) {
      throw badRequest("Invalid speech request", {
        issues: parsed.error.issues,
      });
    }
    const preview = await speech.prepare(parsed.data);
    return c.json({ data: preview });
  };
  app.post("/api/v1/speech/prepare", prepare);
  // Kept for clients built before the combine step; it returns the same id.
  app.post("/api/v1/speech/preview", prepare);
}
