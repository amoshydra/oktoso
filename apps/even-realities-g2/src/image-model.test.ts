import { describe, expect, it } from "vitest";
import type { Message } from "@amoshydra/oktoso-contracts";
import {
  chatImageList,
  chatImagesForMessage,
  chatOverlayImage,
  clampMiddle,
  displayImageName,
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

  it("keeps more than six images in one message accessible", () => {
    const refs = messageImageRefs(
      message(
        Array.from({ length: 8 }, (_, index) => ({
          type: "file" as const,
          name: `batch-${index + 1}.png`,
          mimeType: "image/png",
          url: `/api/v1/media/batch-${index + 1}.png`,
        })),
      ),
    );
    expect(refs).toHaveLength(8);
    expect(refs.map((image) => image.name)).toEqual(
      Array.from({ length: 8 }, (_, index) => `batch-${index + 1}.png`),
    );
  });

  it("derives short names and middle-truncates long filenames", () => {
    expect(displayImageName("/tmp/work/shots/map.jpg")).toBe("map.jpg");
    expect(displayImageName("data:image/png;base64,AAAA")).toBe("Image");
    expect(displayImageName("shot.png")).toBe("shot.png");
    expect(clampMiddle("Screenshot_20261226-121121.png", 20)).toBe(
      "Screenshot…21121.png",
    );
    expect(clampMiddle("short.png", 20)).toBe("short.png");
  });

  it("reveals every image while scrolling a short four-message transcript", () => {
    const images: Record<string, ReturnType<typeof chatImagesForMessage>[number]> = {};
    const lines: string[] = [];
    const lineImages: Array<string | undefined> = [];
    for (let index = 0; index < 4; index += 1) {
      const messageImages = chatImagesForMessage(
        {
          ...message([
            {
              type: "file",
              name: `shot-${index + 1}.png`,
              mimeType: "image/png",
              url: `/api/v1/media/shot-${index + 1}.png`,
            },
          ]),
          id: `m${index + 1}`,
          createdAt: index + 1,
        },
      );
      for (const image of messageImages) images[image.id] = image;
      lines.push(`ASSISTANT · M${index + 1}`);
      lineImages.push(undefined);
      lines.push(`IMAGE · M${index + 1} · shot-${index + 1}.png`);
      lineImages.push(messageImages[0]!.id);
      lines.push("");
      lineImages.push(undefined);
    }
    const seen = new Set<string>();
    for (let offset = 0; offset <= lines.length - 6; offset += 1) {
      const image = chatOverlayImage(lines, lineImages, images, offset, 6);
      if (image) seen.add(image.id);
    }
    expect([...seen].sort()).toEqual(
      Object.keys(images).sort(),
    );
  });

  it("cycles through multiple images in one assistant message while scrolling", () => {
    const images: Record<string, ReturnType<typeof chatImagesForMessage>[number]> = {};
    const lines: string[] = [];
    const lineImages: Array<string | undefined> = [];
    const ids = [0, 1, 2, 3].map((index) => {
      const image = chatImagesForMessage(
        message([
          {
            type: "file",
            name: `multi-${index + 1}.png`,
            mimeType: "image/png",
            url: `/api/v1/media/multi-${index + 1}.png`,
          },
        ]),
      )[0]!;
      images[image.id] = image;
      return image.id;
    });
    // M1: title one, title two, two images. M2: two images.
    lines.push("ASSISTANT · M1", "Title one", "Title two");
    lineImages.push(undefined, undefined, undefined);
    lines.push("IMAGE · M1 · multi-1.png", "IMAGE · M1 · multi-2.png", "");
    lineImages.push(ids[0], ids[1], undefined);
    lines.push("ASSISTANT · M2");
    lineImages.push(undefined);
    lines.push("IMAGE · M2 · multi-3.png", "IMAGE · M2 · multi-4.png", "");
    lineImages.push(ids[2], ids[3], undefined);

    const seen = new Set<string>();
    for (let offset = 0; offset <= lines.length - 6; offset += 1) {
      const image = chatOverlayImage(lines, lineImages, images, offset, 6);
      if (image) seen.add(image.id);
    }
    expect([...seen].sort()).toEqual(Object.keys(images).sort());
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
