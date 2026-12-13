import type { Message } from "@amoshydra/oktoso-contracts";
import { compactNumber } from "./metrics";

export interface ContextReading {
  /** Prompt tokens of the newest turn: fresh input plus the cached prompt. */
  used: number;
  /** The model's declared window, when the provider publishes one. */
  limit?: number;
}

/**
 * How full the window is, from the newest assistant turn that reported usage.
 *
 * The cached prompt counts: it is billed at a lower rate, but it still occupies
 * the window and still costs latency on every turn. A provider that omits usage
 * returns `undefined` rather than a guess, so the panel shows nothing instead of
 * a number that looks authoritative and is not.
 */
export function contextUsage(
  messages: readonly Message[],
  limits: ReadonlyMap<string, number>,
  fallbackModel?: string,
): ContextReading | undefined {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (!message || message.role !== "assistant" || !message.usage) continue;
    const used =
      message.usage.input +
      (message.usage.cacheRead ?? 0) +
      (message.usage.cacheWrite ?? 0);
    if (used <= 0) continue;
    const model = message.usage.model ?? fallbackModel;
    const limit = model ? limits.get(model) : undefined;
    return limit && limit > 0 ? { used, limit } : { used };
  }
  return undefined;
}

/** Model id to context window, for the models the provider published. */
export function contextLimits(
  models: ReadonlyArray<{ id: string; limit?: number }>,
): Map<string, number> {
  const limits = new Map<string, number>();
  for (const model of models) {
    if (model.limit && model.limit > 0) limits.set(model.id, model.limit);
  }
  return limits;
}

/**
 * `578k of 1M · 58%` with a window, `578k` without one. The exact token count
 * lives in the transcript's own usage, so this stays short enough for a row.
 */
export function formatContextReading(reading: ContextReading): string {
  if (!reading.limit) return compactNumber(reading.used);
  const percent = Math.min(
    100,
    Math.round((reading.used / reading.limit) * 100),
  );
  return `${compactNumber(reading.used)} of ${compactNumber(reading.limit)} · ${percent}%`;
}
