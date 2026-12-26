import { describe, expect, it } from "vitest";
import type { Message } from "@amoshydra/oktoso-contracts";
import {
  activityForMessages,
  buildChat,
  compactChatMessages,
  initialViewport,
  mergeChatMessages,
  nextViewport,
} from "./chat-model";

describe("G2 chat model", () => {
  it("opens at the start of the latest readable message", () => {
    const build = buildChat([
      message("u1", "user", longText("first prompt")),
      message("a1", "assistant", longText("first answer")),
      message("u2", "user", longText("second prompt")),
      message("a2", "assistant", longText("second answer")),
    ]);
    const maxOffset = Math.max(0, build.lines.length - 6);

    expect(build.latestMessageStart).toBe(build.messageStarts["a2"]);
    expect(initialViewport(build, 6)).toEqual({
      offset: Math.min(build.latestMessageStart, maxOffset),
      newBelow: false,
    });
  });

  it("preserves the reader line while the same message streams", () => {
    const first = buildChat([
      message("u1", "user", longText("prompt")),
      message("a1", "assistant", longText("partial")),
    ]);
    const next = buildChat([
      message("u1", "user", longText("prompt")),
      message("a1", "assistant", longText("partial answer with much more text added")),
    ]);
    const previousOffset = initialViewport(first, 6).offset;

    expect(
      nextViewport({
        previousOffset,
        previousLineCount: first.lines.length,
        newBelow: false,
        build: next,
        visibleLines: 6,
      }),
    ).toEqual({
      offset: previousOffset,
      newBelow: false,
    });
  });

  it("jumps to a new message start only when already at the bottom", () => {
    const first = buildChat([
      message("u1", "user", longText("prompt")),
      message("a1", "assistant", longText("answer")),
    ]);
    const next = buildChat([
      message("u1", "user", longText("prompt")),
      message("a1", "assistant", longText("answer")),
      message("u2", "user", longText("new prompt")),
      message("a2", "assistant", longText("new answer")),
    ]);
    const previousOffset = Math.max(0, first.lines.length - 6);
    const nextMax = Math.max(0, next.lines.length - 6);

    expect(
      nextViewport({
        previousOffset,
        previousLineCount: first.lines.length,
        newBelow: false,
        build: next,
        visibleLines: 6,
        newMessageID: "a2",
      }),
    ).toEqual({
      offset: Math.min(next.messageStarts["a2"]!, nextMax),
      newBelow: false,
    });
  });

  it("preserves the line and marks New below when scrolled up", () => {
    const first = buildChat([
      message("u1", "user", longText("prompt")),
      message("a1", "assistant", longText("answer")),
    ]);
    const next = buildChat([
      message("u1", "user", longText("prompt")),
      message("a1", "assistant", longText("answer")),
      message("u2", "user", longText("new prompt")),
      message("a2", "assistant", longText("new answer")),
    ]);

    expect(
      nextViewport({
        previousOffset: 0,
        previousLineCount: first.lines.length,
        newBelow: false,
        build: next,
        visibleLines: 6,
        newMessageID: "a2",
      }),
    ).toEqual({ offset: 0, newBelow: true });
  });

  it("does not jump for a new tool-only message with no text", () => {
    const first = buildChat([message("u1", "user", "prompt")]);
    const next = buildChat([
      message("u1", "user", "prompt"),
      {
        ...message("tool1", "assistant", ""),
        parts: [{ type: "tool", id: "t1", name: "read", status: "running" }],
        streaming: true,
      },
    ]);

    expect(
      nextViewport({
        previousOffset: 0,
        previousLineCount: first.lines.length,
        newBelow: false,
        build: next,
        visibleLines: 6,
        newMessageID: "tool1",
      }),
    ).toEqual({ offset: 0, newBelow: false });
  });

  it("omits Hermes tool output and renders synthetic notices as one line", () => {
    const build = buildChat([
      message("u1", "user", "Run the checks"),
      {
        ...message("tool1", "tool", "huge tool output that should not appear"),
        parts: [
          {
            type: "text",
            text: "huge tool output that should not appear",
          },
        ],
      },
      {
        ...message("sys1", "system", ""),
        parts: [
          {
            type: "synthetic",
            description: "Handoff reply from other",
            text: "Synthetic notice body",
          },
        ],
      },
      message("a1", "assistant", "All checks passed."),
    ]);
    expect(build.lines).toEqual([
      "USER · M1",
      "Run the checks",
      "",
      "NOTICE · Handoff reply from other",
      "",
      "ASSISTANT · M3",
      "All checks passed.",
      "",
    ]);
    expect(build.messageStarts["tool1"]).toBeUndefined();
    expect(build.messageStarts["sys1"]).toBeDefined();
    expect(build.messageCount).toBe(3);
  });

  it("labels synthetic notices by source and keeps only the summary line", () => {
    const shell = buildChat([
      {
        ...message("sys1", "system", ""),
        parts: [
          {
            type: "synthetic",
            description: `pnpm build ${"x".repeat(200)}`,
            text: "huge output body",
            metadata: { source: "shell" },
          },
        ],
      },
    ]);
    expect(shell.lines).toHaveLength(2);
    expect(shell.lines[0]).toMatch(/^SHELL · pnpm build/);
    expect(shell.lines[0]?.length).toBeLessThanOrEqual(52);
    expect(shell.lines.join("\n")).not.toContain("huge output body");

    const relay = buildChat([
      {
        ...message("sys2", "system", ""),
        parts: [
          {
            type: "synthetic",
            text: "Fallback first line",
            metadata: { handoffID: "hnd_test", autoApproved: true },
          },
        ],
      },
    ]);
    expect(relay.lines).toEqual(["RELAY · Fallback first line", ""]);
  });

  it("compacts tool and synthetic rows for glass memory", () => {
    const compacted = compactChatMessages([
      message("u1", "user", "Prompt"),
      {
        ...message("tool1", "tool", ""),
        parts: [{ type: "text", text: "x".repeat(50_000) }],
      },
      {
        ...message("sys1", "system", ""),
        parts: [
          {
            type: "synthetic",
            description: "Handoff reply from other",
            text: "long line\nsecond line",
            metadata: { handoffID: "hnd_test", message: "x".repeat(2_000) },
          },
        ],
      },
      {
        ...message("sys2", "system", ""),
        parts: [{ type: "text", text: "plain system row" }],
      },
    ]);
    expect(compacted.map((item) => item.id)).toEqual(["u1", "tool1", "sys1"]);
    expect(compacted[1]?.parts).toEqual([]);
    expect(compacted[2]?.parts).toEqual([
      {
        type: "synthetic",
        text: "long line",
        description: "Handoff reply from other",
        metadata: { handoffID: "hnd_test" },
      },
    ]);
  });

  it("counts Hermes tool rows in the activity summary", () => {
    expect(
      activityForMessages([
        message("u1", "user", "Check"),
        {
          ...message("a1", "assistant", ""),
          parts: [{ type: "reasoning", text: "thinking" }],
          streaming: true,
        },
        {
          ...message("t1", "tool", ""),
          parts: [],
        },
        {
          ...message("a2", "assistant", ""),
          parts: [{ type: "reasoning", text: "more" }],
          streaming: true,
        },
        {
          ...message("t2", "tool", ""),
          parts: [],
        },
      ]),
    ).toBe("Working · 2 steps");
    expect(
      activityForMessages([
        message("u1", "user", "Check"),
        message("t1", "tool", ""),
        message("a2", "assistant", "Done."),
      ]),
    ).toBe("1 tool step");
  });

  it("keeps image lines from tool output without the tool text", () => {
    const build = buildChat([
      {
        ...message("tool1", "tool", ""),
        parts: [
          {
            type: "text",
            text: "tool output\n![shot](https://example.test/shot.png)",
          },
        ],
      },
    ]);
    expect(build.lines).toEqual(["IMAGE · M1 · shot", ""]);
    expect(build.messageCount).toBe(1);
  });

  it("adds image lines that map to renderable image refs", () => {
    const build = buildChat([
      {
        ...message("a1", "assistant", ""),
        parts: [
          {
            type: "file",
            name: "screenshot.png",
            mimeType: "image/png",
            url: "/api/v1/media/shot.png",
          },
        ],
      },
    ]);
    expect(build.lines).toEqual([
      "ASSISTANT · M1",
      "IMAGE · M1 · screenshot.png",
      "",
    ]);
    const imageID = build.lineImages[1];
    expect(imageID).toBe("a1:image:0");
    expect(imageID ? build.images[imageID]?.url : undefined).toBe(
      "/api/v1/media/shot.png",
    );
    expect(build.lineImages[0]).toBeUndefined();
  });

  it("summarizes agent activity", () => {
    expect(
      activityForMessages([
        {
          ...message("a1", "assistant", ""),
          parts: [
            { type: "tool", id: "t1", name: "read", status: "completed" },
            { type: "tool", id: "t2", name: "edit", status: "completed" },
          ],
          streaming: true,
        },
      ]),
    ).toBe("Working · 2 steps");

    expect(
      activityForMessages([
        {
          ...message("a1", "assistant", ""),
          parts: [{ type: "tool", id: "t1", name: "read", status: "error" }],
        },
      ]),
    ).toBe("Tool error");
  });

  it("merges by message id without reordering", () => {
    const merged = mergeChatMessages(
      [message("a", "user", "one", 1), message("b", "assistant", "two", 2)],
      [message("b", "assistant", "two updated", 2), message("c", "user", "three", 3)],
    );
    expect(merged.map((item) => item.id)).toEqual(["a", "b", "c"]);
    expect(merged[1]?.parts).toEqual([{ type: "text", text: "two updated" }]);
  });
});

function longText(prefix: string): string {
  return `${prefix} ${"word ".repeat(20)}`;
}

function message(
  id: string,
  role: Message["role"],
  text: string,
  createdAt = 1,
): Message {
  return {
    id,
    sessionRef: "test:ses_1",
    role,
    parts: text ? [{ type: "text", text }] : [],
    createdAt,
  };
}
