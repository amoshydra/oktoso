import { describe, expect, it } from "vitest";
import type { Message, MessagePage, MessagesQuery } from "@amoshydra/oktoso-contracts";
import { loadGlassTranscriptPage } from "./glass-transcript";

const ref = "desktop-opencode:ses_test";

function message(
  id: string,
  role: Message["role"],
  parts: Message["parts"],
  createdAt = 1,
): Message {
  return { id, sessionRef: ref, role, parts, createdAt };
}

function activityMessage(index: number): Message {
  return message(
    `activity-${index}`,
    "assistant",
    [
      { type: "reasoning", text: "x".repeat(2_000) },
      {
        type: "tool",
        id: `tool-${index}`,
        name: "bash",
        status: "completed",
        input: { command: "ls" },
        output: "y".repeat(5_000),
      },
    ],
    100 - index,
  );
}

function page(
  data: Message[],
  next: string | null,
): MessagePage {
  return { data, cursor: { next, previous: null } };
}

describe("glass transcript projection", () => {
  it("scans past activity-only pages and projects readable rows", async () => {
    const queries: MessagesQuery[] = [];
    const pages: Record<string, MessagePage> = {
      start: page([activityMessage(1), activityMessage(2)], "older-1"),
      "older-1": page(
        [
          message(
            "assistant-readable",
            "assistant",
            [
              { type: "reasoning", text: "hidden reasoning" },
              { type: "text", text: "Readable assistant reply" },
              {
                type: "tool",
                id: "t1",
                name: "read",
                status: "completed",
                input: { path: "big" },
                output: { content: [{ type: "image", source: { type: "url", url: "/api/v1/media/shot.png" } }] },
              },
            ],
            90,
          ),
          message(
            "user-readable",
            "user",
            [{ type: "text", text: "Readable user prompt" }],
            80,
          ),
        ],
        "older-2",
      ),
    };
    const result = await loadGlassTranscriptPage(async (query) => {
      queries.push(query);
      return pages[query.cursor ?? "start"]!;
    }, { pageSize: 2, maxPages: 5 });

    expect(queries).toEqual([
      { limit: 2, order: "desc" },
      { limit: 2, order: "desc", cursor: "older-1" },
    ]);
    expect(result.cursor).toEqual({ next: "older-2", previous: null });
    expect(result.data.map((item) => item.id)).toEqual([
      "user-readable",
      "assistant-readable",
      "activity-1",
    ]);

    const [user, assistant, carrier] = result.data;
    expect(user?.parts).toEqual([{ type: "text", text: "Readable user prompt" }]);
    expect(assistant?.parts).toEqual([
      { type: "reasoning", text: "" },
      { type: "text", text: "Readable assistant reply" },
      { type: "tool", id: "t1", name: "read", status: "completed" },
      {
        type: "file",
        name: "Image 1",
        url: "/api/v1/media/shot.png",
      },
    ]);
    expect(carrier?.parts).toEqual([
      { type: "reasoning", text: "" },
      {
        type: "tool",
        id: "tool-1",
        name: "bash",
        status: "completed",
      },
    ]);
  });

  it("compacts synthetic notices and keeps tool carriers for activity", async () => {
    const result = await loadGlassTranscriptPage(async () =>
      page(
        [
          message(
            "notice",
            "system",
            [
              {
                type: "synthetic",
                description: "Handoff reply from other",
                text: "first line\nsecond line",
                metadata: { handoffID: "hnd_test", message: "long" },
              },
            ],
            5,
          ),
          message("tool-row", "tool", [{ type: "text", text: "z".repeat(1000) }], 4),
          message(
            "assistant-readable",
            "assistant",
            [{ type: "text", text: "Done." }],
            3,
          ),
        ],
        null,
      ),
    );

    expect(result.data.map((item) => item.id)).toEqual([
      "assistant-readable",
      "tool-row",
      "notice",
    ]);
    expect(result.data[1]?.parts).toEqual([]);
    expect(result.data[2]?.parts).toEqual([
      {
        type: "synthetic",
        text: "first line",
        description: "Handoff reply from other",
        metadata: { handoffID: "hnd_test" },
      },
    ]);
  });

  it("returns the newest assistant carrier when the scan budget has no readable row", async () => {
    let calls = 0;
    const result = await loadGlassTranscriptPage(async () => {
      calls += 1;
      return page([activityMessage(calls)], `cursor-${calls}`);
    }, { pageSize: 1, maxPages: 3 });

    expect(calls).toBe(3);
    expect(result.cursor).toEqual({ next: "cursor-3", previous: null });
    expect(result.data.map((item) => item.id)).toEqual(["activity-1"]);
    expect(result.data[0]?.parts).toEqual([
      { type: "reasoning", text: "" },
      {
        type: "tool",
        id: "tool-1",
        name: "bash",
        status: "completed",
      },
    ]);
  });

  it("keeps markdown images from system and tool rows as display rows", async () => {
    const result = await loadGlassTranscriptPage(async () =>
      page(
        [
          message(
            "system-image",
            "system",
            [{ type: "text", text: "![chart](https://example.test/chart.png)" }],
            3,
          ),
          message(
            "tool-image",
            "tool",
            [{ type: "text", text: "![shot](https://example.test/shot.png)" }],
            2,
          ),
        ],
        null,
      ),
    );
    expect(result.data.map((item) => [item.id, item.role, item.parts])).toEqual([
      [
        "tool-image",
        "tool",
        [
          { type: "file", name: "shot", url: "https://example.test/shot.png" },
        ],
      ],
      [
        "system-image",
        "system",
        [
          { type: "file", name: "chart", url: "https://example.test/chart.png" },
        ],
      ],
    ]);
  });

  it("keeps streaming assistant rows raw for delta alignment", async () => {
    const streaming = {
      ...message(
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
            output: "partial",
          },
          { type: "text", text: "Working" },
        ],
        9,
      ),
      streaming: true,
    };
    const result = await loadGlassTranscriptPage(async () =>
      page([streaming], null),
    );
    expect(result.data[0]).toBe(streaming);
  });

  it("drops tool-only rows when no readable row exists and keeps the assistant carrier", async () => {
    const withAssistant = await loadGlassTranscriptPage(async () =>
      page(
        [
          message("tool-new", "tool", [{ type: "text", text: "output" }], 4),
          activityMessage(3),
          message("tool-old", "tool", [{ type: "text", text: "older" }], 2),
        ],
        "older",
      ),
    );
    expect(withAssistant.data.map((item) => item.id)).toEqual([
      "activity-3",
    ]);
    expect(withAssistant.cursor.next).toBe("older");

    const toolOnly = await loadGlassTranscriptPage(async () =>
      page([message("tool-only", "tool", [{ type: "text", text: "output" }], 1)], null),
    );
    expect(toolOnly.data).toEqual([]);
  });

  it("resumes from an explicit cursor", async () => {
    const seen: Array<string | undefined> = [];
    const result = await loadGlassTranscriptPage(
      async (query) => {
        seen.push(query.cursor);
        return page(
          [
            message(
              "older-readable",
              "assistant",
              [{ type: "text", text: "Older answer" }],
              1,
            ),
          ],
          null,
        );
      },
      { cursor: "raw-older", pageSize: 10 },
    );
    expect(seen).toEqual(["raw-older"]);
    expect(result.data[0]?.id).toBe("older-readable");
  });

  it("passes the abort signal to page fetches and stops after the current page", async () => {
    const controller = new AbortController();
    const seen: Array<AbortSignal | undefined> = [];
    const result = await loadGlassTranscriptPage(
      async (_query, signal) => {
        seen.push(signal);
        controller.abort();
        return page([activityMessage(1)], "after-abort");
      },
      { signal: controller.signal, maxPages: 5 },
    );
    expect(seen).toEqual([controller.signal]);
    expect(result.data.map((item) => item.id)).toEqual(["activity-1"]);
    expect(result.cursor.next).toBe("after-abort");
  });

  it("stops cleanly on mid-scan failure and budget expiry", async () => {
    let calls = 0;
    const partial = await loadGlassTranscriptPage(async () => {
      calls += 1;
      if (calls === 1) return page([activityMessage(1)], "next-page");
      throw new Error("provider page failed");
    });
    expect(partial.data.map((item) => item.id)).toEqual(["activity-1"]);
    expect(partial.cursor.next).toBe("next-page");

    const budget = await loadGlassTranscriptPage(
      async () => page([activityMessage(1)], "more-pages"),
      { maxMs: 0, maxPages: 5 },
    );
    expect(budget.cursor.next).toBe("more-pages");

    await expect(
      loadGlassTranscriptPage(async () => {
        throw new Error("first page failed");
      }),
    ).rejects.toThrow("first page failed");
  });
});
