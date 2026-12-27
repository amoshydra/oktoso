import { describe, expect, it } from "vitest";
import type { Message } from "@amoshydra/oktoso-contracts";
import {
  activityForMessages,
  compactGlassMessage,
  hasReadableContent,
  messageImageRefs,
  readableChatText,
  syntheticChatLines,
} from "./index";

function message(
  id: string,
  role: Message["role"],
  parts: Message["parts"],
  streaming = false,
): Message {
  return {
    id,
    sessionRef: "test:ses_1",
    role,
    parts,
    createdAt: 1,
    ...(streaming ? { streaming: true } : {}),
  };
}

describe("wearable chat projection", () => {
  it("keeps Markdown images from tool and system rows as file parts", () => {
    const tool = message("tool", "tool", [
      { type: "text", text: "![shot](https://example.test/shot.png)" },
    ]);
    const system = message("system", "system", [
      { type: "text", text: "![chart](https://example.test/chart.png)" },
    ]);
    expect(hasReadableContent(tool)).toBe(true);
    expect(compactGlassMessage(tool)?.parts).toEqual([
      {
        type: "file",
        name: "shot",
        url: "https://example.test/shot.png",
      },
    ]);
    expect(compactGlassMessage(system)?.parts).toEqual([
      {
        type: "file",
        name: "chart",
        url: "https://example.test/chart.png",
      },
    ]);
  });

  it("preserves raw parts on streaming messages for delta alignment", () => {
    const streaming = message(
      "live",
      "assistant",
      [
        { type: "reasoning", text: "thinking" },
        {
          type: "tool",
          id: "t1",
          name: "bash",
          status: "running",
          input: { command: "ls" },
          output: "partial output",
        },
        { type: "text", text: "Working" },
      ],
      true,
    );
    expect(compactGlassMessage(streaming)).toBe(streaming);
    expect(compactGlassMessage({ ...streaming, streaming: false })?.parts).toEqual([
      { type: "reasoning", text: "" },
      { type: "tool", id: "t1", name: "bash", status: "running" },
      { type: "text", text: "Working" },
    ]);
  });

  it("extracts images from tool output and keeps readable text", () => {
    const assistant = message("assistant", "assistant", [
      { type: "text", text: "**Done** ![chart](./chart.png)" },
      {
        type: "tool",
        id: "t1",
        name: "read",
        status: "completed",
        output: {
          content: [
            { type: "image", source: { type: "url", url: "/api/v1/media/out.png" } },
          ],
        },
      },
      { type: "file", name: "notes.txt", mimeType: "text/plain", url: "./notes.txt" },
    ]);
    expect(readableChatText(assistant)).toBe("Done chart");
    expect(compactGlassMessage(assistant)?.parts).toEqual([
      { type: "text", text: "**Done** ![chart](./chart.png)" },
      {
        type: "tool",
        id: "t1",
        name: "read",
        status: "completed",
      },
      {
        type: "file",
        name: "Image 1",
        url: "/api/v1/media/out.png",
      },
    ]);
    expect(messageImageRefs(assistant).map((image) => image.url)).toEqual([
      "./chart.png",
      "/api/v1/media/out.png",
    ]);
  });

  it("compacts synthetic notices and computes shared activity", () => {
    const notice = message("notice", "system", [
      {
        type: "synthetic",
        description: "Handoff reply from other",
        text: "first line\nsecond line",
        metadata: { handoffID: "hnd_test", autoApproveReplies: true },
      },
    ]);
    expect(syntheticChatLines(notice)).toEqual([
      "RELAY · Handoff reply from other",
    ]);
    expect(compactGlassMessage(notice)?.parts).toEqual([
      {
        type: "synthetic",
        description: "Handoff reply from other",
        text: "first line",
        metadata: { handoffID: "hnd_test" },
      },
    ]);
    expect(
      activityForMessages([
        message("u1", "user", [{ type: "text", text: "Go" }]),
        message("a1", "assistant", [
          { type: "tool", id: "t1", name: "read", status: "completed" },
          { type: "tool", id: "t2", name: "edit", status: "completed" },
        ], true),
      ]),
    ).toBe("Working · 2 steps");
  });
});
