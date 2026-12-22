import { describe, expect, it } from "vitest";
import type { Message, MessagePage } from "@amoshydra/oktoso-contracts";
import { compactMessagePage } from "./message-media";

function message(parts: Message["parts"]): Message {
  return {
    id: "m1",
    sessionRef: "test:ses_1",
    role: "assistant",
    parts,
    createdAt: 1,
  };
}

describe("compactMessagePage", () => {
  it("replaces large tool images with hub media URLs and keeps small ones inline", async () => {
    const calls: Array<{ bytes: number; mimeType: string }> = [];
    const store = {
      async stageMedia(data: Uint8Array, mimeType: string) {
        calls.push({ bytes: data.byteLength, mimeType });
        return `${"a".repeat(64)}.png`;
      },
    };
    const large = `data:image/png;base64,${Buffer.alloc(7_000, 1).toString("base64")}`;
    const small = "data:image/png;base64,AAAA";
    const page: MessagePage = {
      data: [
        message([
          { type: "reasoning", text: large },
          {
            type: "tool",
            id: "t1",
            name: "read",
            status: "completed",
            input: { path: "/tmp/shot.png" },
            output: [
              { type: "text", text: "Image read successfully" },
              { type: "file", uri: large, mime: "image/png", name: "shot.png" },
            ],
          },
          { type: "file", name: "small.png", url: small },
        ]),
      ],
      cursor: { next: null, previous: null },
    };

    const result = await compactMessagePage(page, store);
    expect(calls).toEqual([{ bytes: 7_000, mimeType: "image/png" }]);
    const parts = result.data[0]!.parts;
    expect(parts[0]).toEqual({ type: "reasoning", text: large });
    expect(parts[1]).toMatchObject({
      output: [
        { type: "text", text: "Image read successfully" },
        {
          type: "file",
          uri: `/api/v1/media/${"a".repeat(64)}.png`,
          mime: "image/png",
          name: "shot.png",
        },
      ],
    });
    expect(parts[2]).toEqual({
      type: "file",
      name: "small.png",
      url: small,
    });
  });

  it("leaves pages without large images untouched", async () => {
    let called = false;
    const page: MessagePage = {
      data: [message([{ type: "reasoning", text: "plain" }])],
      cursor: { next: null, previous: null },
    };
    const result = await compactMessagePage(page, {
      async stageMedia() {
        called = true;
        return undefined;
      },
    });
    expect(result).toBe(page);
    expect(called).toBe(false);
  });
});
