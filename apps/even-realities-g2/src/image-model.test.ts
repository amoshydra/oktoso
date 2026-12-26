import { describe, expect, it } from "vitest";
import type { Message } from "@amoshydra/oktoso-contracts";
import {
  chatImageList,
  chatImagesForMessage,
  chatOverlayImage,
  imageForViewport,
  messageImageRefs,
} from "./image-model";

function message(parts: Message["parts"]): Message {
  return {
    id: "a1",
    sessionRef: "test:ses_1",
    role: "assistant",
    parts,
    createdAt: 1,
  };
}

describe("G2 transcript images", () => {
  it("collects file, markdown, and tool-output images in order", () => {
    const refs = messageImageRefs(
      message([
        { type: "text", text: "Done ![chart](./chart.png)" },
        { type: "file", name: "shot.png", mimeType: "image/png", url: "/api/v1/media/abc.png" },
        {
          type: "tool",
          id: "t1",
          name: "read",
          status: "completed",
          output: {
            content: [
              { type: "text", text: "ok" },
              { type: "image", source: { type: "url", url: "/api/v1/media/def.png" } },
            ],
          },
        },
      ]),
    );
    expect(refs.map((image) => image.url)).toEqual([
      "./chart.png",
      "/api/v1/media/abc.png",
      "/api/v1/media/def.png",
    ]);
    expect(refs[1]?.name).toBe("shot.png");
  });

  it("ignores prose, documents, and duplicate image urls", () => {
    const refs = messageImageRefs(
      message([
        { type: "text", text: "Saved /tmp/shot.png for review" },
        { type: "file", name: "notes.txt", mimeType: "text/plain", url: "./notes.txt" },
        { type: "file", name: "one.png", mimeType: "image/png", url: "/api/v1/media/same.png" },
        { type: "file", name: "two.png", mimeType: "image/png", url: "/api/v1/media/same.png" },
      ]),
    );
    expect(refs).toEqual([{ url: "/api/v1/media/same.png", name: "one.png", mimeType: "image/png" }]);
  });

  it("assigns stable ids and finds the newest visible image", () => {
    const images = chatImagesForMessage(
      message([
        { type: "file", name: "one.png", url: "/api/v1/media/one.png" },
        { type: "file", name: "two.png", url: "/api/v1/media/two.png" },
      ]),
    );
    expect(images.map((image) => image.id)).toEqual([
      "a1:image:0",
      "a1:image:1",
    ]);
    const map = Object.fromEntries(images.map((image) => [image.id, image]));
    const lines = ["one", "two"];
    const lineImages: Array<string | undefined> = [
      undefined,
      "a1:image:0",
      undefined,
      "a1:image:1",
    ];
    expect(imageForViewport(lineImages, map, 0, 2)?.id).toBe("a1:image:0");
    expect(imageForViewport(lineImages, map, 2, 2)?.id).toBe("a1:image:1");
    expect(imageForViewport(lineImages, map, 2, 1)).toBeUndefined();
    expect(imageForViewport(lineImages, map, 4, 1)).toBeUndefined();
    expect(lines).toHaveLength(2);
  });

  it("lists transcript images newest first without duplicates", () => {
    const images = chatImagesForMessage(
      message([
        { type: "file", name: "one.png", url: "/api/v1/media/one.png" },
        { type: "file", name: "two.png", url: "/api/v1/media/two.png" },
      ]),
    );
    const map = Object.fromEntries(images.map((image) => [image.id, image]));
    expect(chatImageList([], map)).toEqual([]);
    expect(
      chatImageList(
        [undefined, "a1:image:0", undefined, "a1:image:1", "a1:image:0"],
        map,
      ).map((image) => image.id),
    ).toEqual(["a1:image:0", "a1:image:1"]);
  });

  it("hides the overlay at the live bottom when newer text follows the image", () => {
    const images = chatImagesForMessage(
      message([{ type: "file", name: "one.png", url: "/api/v1/media/one.png" }]),
    );
    const map = Object.fromEntries(images.map((image) => [image.id, image]));
    const lineImages: Array<string | undefined> = [
      undefined,
      "a1:image:0",
      undefined,
      undefined,
      undefined,
      undefined,
    ];
    expect(
      chatOverlayImage(
        ["ASSISTANT", "IMAGE · one.png", ""],
        lineImages.slice(0, 3),
        map,
        0,
        6,
      )?.id,
    ).toBe("a1:image:0");
    expect(
      chatOverlayImage(
        ["ASSISTANT", "IMAGE · one.png", "", "USER", "later text"],
        lineImages,
        map,
        0,
        6,
      ),
    ).toBeUndefined();
    // Scrolled up into history, the newest visible image line still previews.
    const longerImages: Array<string | undefined> = [
      undefined,
      "a1:image:0",
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
    ];
    expect(
      chatOverlayImage(
        [
          "ASSISTANT",
          "IMAGE · one.png",
          "",
          "USER",
          "later text",
          "",
          "ASSISTANT",
          "newest answer",
        ],
        longerImages,
        map,
        0,
        6,
      )?.id,
    ).toBe("a1:image:0");
  });
});
