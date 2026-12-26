import { describe, expect, it } from "vitest";
import type { Message } from "@amoshydra/oktoso-contracts";
import {
  previousUserMessage,
  retryPartialOutput,
  retryPromptSummary,
} from "./RetryReview";

function message(
  id: string,
  role: Message["role"],
  parts: Message["parts"],
): Message {
  return {
    id,
    sessionRef: "desktop-opencode:ses_auth",
    role,
    parts,
    createdAt: 1,
  };
}

describe("retry review helpers", () => {
  it("reads the prompt text and attachment names from the user message", () => {
    const prompt = message("msg_user", "user", [
      { type: "text", text: "Check the auth race." },
      { type: "text", text: "Keep the diff small." },
      { type: "file", name: "notes.txt" },
      { type: "file", name: "race.mp4" },
    ]);
    expect(retryPromptSummary(prompt)).toEqual({
      text: "Check the auth race.\nKeep the diff small.",
      attachments: ["notes.txt", "race.mp4"],
    });
    expect(retryPromptSummary(undefined)).toEqual({
      text: "",
      attachments: [],
    });
  });

  it("finds the nearest user message before an assistant reply", () => {
    const messages = [
      message("msg_user_1", "user", [{ type: "text", text: "First" }]),
      message("msg_answer_1", "assistant", [{ type: "text", text: "Answer" }]),
      message("msg_user_2", "user", [{ type: "text", text: "Second" }]),
      message("msg_answer_2", "assistant", [{ type: "text", text: "Answer" }]),
    ];
    expect(previousUserMessage(messages, "msg_answer_2")?.id).toBe("msg_user_2");
    expect(previousUserMessage(messages, "msg_answer_1")?.id).toBe("msg_user_1");
    expect(previousUserMessage(messages, "missing")).toBeUndefined();
  });

  it("treats partial output as work already produced", () => {
    expect(
      retryPartialOutput(
        message("msg_error", "assistant", [{ type: "text", text: "   " }]),
      ),
    ).toBe(false);
    expect(
      retryPartialOutput(
        message("msg_error", "assistant", [
          { type: "reasoning", text: "Checked the race." },
        ]),
      ),
    ).toBe(true);
    expect(
      retryPartialOutput(
        message("msg_error", "assistant", [
          {
            type: "tool",
            id: "tool_1",
            name: "shell",
            status: "completed",
          },
        ]),
      ),
    ).toBe(true);
    expect(retryPartialOutput(message("msg_user", "user", []))).toBe(false);
  });
});
