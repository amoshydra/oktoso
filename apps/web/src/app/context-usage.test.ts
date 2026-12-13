import { describe, expect, it } from "vitest";
import type { Message } from "@amoshydra/oktoso-contracts";
import {
  contextLimits,
  contextUsage,
  formatContextReading,
} from "./context-usage";

function assistant(usage?: Message["usage"]): Message {
  return {
    id: `msg_${Math.random().toString(16).slice(2)}`,
    sessionRef: "opencode:ses_test",
    role: "assistant",
    parts: [{ type: "text", text: "done" }],
    createdAt: 1_000,
    ...(usage ? { usage } : {}),
  };
}

const user: Message = {
  id: "msg_user",
  sessionRef: "opencode:ses_test",
  role: "user",
  parts: [{ type: "text", text: "go" }],
  createdAt: 900,
};

describe("contextUsage", () => {
  it("counts the cached prompt, because it still fills the window", () => {
    const reading = contextUsage(
      [user, assistant({ input: 1_910, cacheRead: 575_744 })],
      new Map(),
    );
    expect(reading).toEqual({ used: 577_654 });
  });

  it("adds the cache writes too", () => {
    const reading = contextUsage(
      [assistant({ input: 10, cacheRead: 20, cacheWrite: 30 })],
      new Map(),
    );
    expect(reading?.used).toBe(60);
  });

  it("reads the newest turn that reported usage, not the first", () => {
    const reading = contextUsage(
      [
        assistant({ input: 10 }),
        assistant({ input: 500 }),
        assistant({ input: 900 }),
      ],
      new Map(),
      "provider/model",
    );
    expect(reading?.used).toBe(900);
  });

  it("attaches the window of the model that produced the turn", () => {
    const limits = contextLimits([
      { id: "a/small", limit: 200_000 },
      { id: "a/big", limit: 1_000_000 },
    ]);
    const reading = contextUsage(
      [assistant({ input: 500, model: "a/big" })],
      limits,
    );
    expect(reading).toEqual({ used: 500, limit: 1_000_000 });
  });

  it("falls back to the session's model when the turn names none", () => {
    const limits = new Map([["a/small", 200_000]]);
    expect(contextUsage([assistant({ input: 5 })], limits, "a/small")).toEqual(
      { used: 5, limit: 200_000 },
    );
  });

  it("returns nothing rather than a guess when the provider omits usage", () => {
    expect(contextUsage([user, assistant()], new Map())).toBeUndefined();
  });

  it("ignores a turn that reports only zeros", () => {
    expect(contextUsage([assistant({ input: 0 })], new Map())).toBeUndefined();
  });

  it("drops a window that is not a positive number", () => {
    const reading = contextUsage(
      [assistant({ input: 5, model: "a/zero" })],
      contextLimits([{ id: "a/zero", limit: 0 }]),
    );
    expect(reading).toEqual({ used: 5 });
  });
});

describe("formatContextReading", () => {
  it("states used, window, and fill when both are known", () => {
    expect(formatContextReading({ used: 577_654, limit: 1_000_000 })).toBe(
      "578k of 1M · 58%",
    );
  });

  it("states the used figure alone when the window is unknown", () => {
    expect(formatContextReading({ used: 577_654 })).toBe("578k");
  });

  it("never claims more than full", () => {
    expect(formatContextReading({ used: 2_000_000, limit: 1_000_000 })).toBe(
      "2M of 1M · 100%",
    );
  });
});
