import { describe, expect, it } from "vitest";
import type { Message } from "@amoshydra/oktoso-contracts";
import { latestAssistantSpeech } from "./speech";

function message(
  id: string,
  role: Message["role"],
  parts: Message["parts"],
  streaming = false,
): Message {
  return {
    id,
    role,
    parts,
    createdAt: 1,
    streaming,
  } as Message;
}

describe("latestAssistantSpeech", () => {
  it("returns the newest completed assistant prose", () => {
    const result = latestAssistantSpeech([
      message("u1", "user", [{ type: "text", text: "Question" }]),
      message("a1", "assistant", [{ type: "text", text: "First answer" }]),
      message("tool", "assistant", [{ type: "tool", tool: "read" } as never]),
      message("a2", "assistant", [
        { type: "reasoning", text: "thinking" },
        { type: "text", text: "Latest answer" },
      ]),
    ]);
    expect(result).toEqual({ id: "a2", text: "Latest answer" });
  });

  it("skips streaming and empty messages", () => {
    expect(
      latestAssistantSpeech([
        message("a1", "assistant", [{ type: "text", text: "Done" }], true),
        message("a2", "assistant", [{ type: "text", text: "   " }]),
      ]),
    ).toBeUndefined();
  });
});
