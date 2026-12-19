import { describe, expect, it } from "vitest";
import type { Message, MessagePart } from "@amoshydra/oktoso-contracts";
import {
  createSessionArtifactsTracker,
  deriveSessionArtifacts,
  isImagePath,
} from "./session-artifacts";

const DIRECTORY = "/home/me/project";

function tool(
  id: string,
  name: string,
  input: Record<string, unknown>,
  extra: Partial<Extract<MessagePart, { type: "tool" }>> = {},
): Extract<MessagePart, { type: "tool" }> {
  return {
    type: "tool",
    id,
    name,
    status: "completed",
    input,
    ...extra,
  };
}

function message(id: string, parts: MessagePart[], at = 1_700_000_000_000): Message {
  return {
    id,
    sessionRef: "provider.test:ses_demo",
    role: "assistant",
    createdAt: at,
    parts,
  };
}

describe("deriveSessionArtifacts", () => {
  it("collects read, write, and edit files with metrics and snapshots", () => {
    const artifacts = deriveSessionArtifacts(
      [
        message("m1", [
          tool(
            "read_1",
            "read",
            { path: "docs/brief.md" },
            { output: [{ type: "text", text: "line one\nline two\nline three" }], startedAt: 100 },
          ),
          tool(
            "write_1",
            "write",
            { filePath: "scripts/render.py", content: "print('hi')\n" },
            { startedAt: 200 },
          ),
          tool(
            "edit_1",
            "edit",
            {
              filePath: "scripts/layout.py",
              oldString: "def crop():\n    return 1",
              newString: "def crop():\n    return 2",
            },
            { startedAt: 300 },
          ),
        ]),
      ],
      DIRECTORY,
    );

    expect(artifacts.total).toBe(3);
    const [layout, render, brief] = artifacts.files;
    expect(layout).toMatchObject({
      name: "layout.py",
      displayPath: "scripts/layout.py",
      folder: "scripts",
      op: "edit",
      metric: "+1 −1",
      oldText: "def crop():\n    return 1",
      newText: "def crop():\n    return 2",
      language: "python",
      ref: { messageId: "m1", partId: "edit_1" },
    });
    expect(render).toMatchObject({
      op: "write",
      content: "print('hi')\n",
      metric: "12 B",
    });
    expect(brief).toMatchObject({
      op: "read",
      content: "line one\nline two\nline three",
      metric: "3 lines",
    });
  });

  it("collects image reads as image artifacts instead of file rows", () => {
    const dataUrl = "data:image/png;base64,AAAA";
    const artifacts = deriveSessionArtifacts(
      [
        message("m2", [
          tool(
            "img_1",
            "read",
            { path: "assets/renders/poster.png" },
            {
              output: [
                { type: "text", text: "Image read successfully" },
                { type: "file", uri: dataUrl, mime: "image/png", name: "poster.png" },
              ],
              completedAt: 500,
            },
          ),
        ]),
      ],
      DIRECTORY,
    );

    expect(artifacts.files).toHaveLength(0);
    expect(artifacts.images).toEqual([
      {
        kind: "image",
        id: "/home/me/project/assets/renders/poster.png",
        name: "poster.png",
        path: "/home/me/project/assets/renders/poster.png",
        displayPath: "assets/renders/poster.png",
        folder: "assets/renders",
        url: dataUrl,
        mimeType: "image/png",
        op: "read",
        at: 500,
        count: 1,
        ref: { messageId: "m2", partId: "img_1" },
      },
    ]);
  });

  it("keeps a changed file in the changed group and uses its latest change", () => {
    const artifacts = deriveSessionArtifacts(
      [
        message("m1", [
          tool("read_1", "read", { path: "auth.ts" }, { output: "old", startedAt: 100 }),
          tool("edit_1", "edit", { path: "auth.ts", oldString: "a", newString: "b" }, { startedAt: 200 }),
        ]),
        message("m2", [
          tool("read_2", "read", { path: "auth.ts" }, { output: "new", startedAt: 300 }),
        ]),
      ],
      DIRECTORY,
    );

    expect(artifacts.files).toHaveLength(1);
    expect(artifacts.files[0]).toMatchObject({
      op: "edit",
      count: 3,
      oldText: "a",
      newText: "b",
      ref: { messageId: "m1", partId: "edit_1" },
    });
  });

  it("deduplicates repeated image reads and keeps the newest bytes and reference", () => {
    const artifacts = deriveSessionArtifacts(
      [
        message("m1", [
          tool(
            "img_1",
            "read",
            { path: "chart.png" },
            {
              output: [{ type: "file", uri: "data:image/png;base64,OLD" }],
              startedAt: 100,
            },
          ),
        ]),
        message("m2", [
          tool(
            "img_2",
            "read",
            { path: "chart.png" },
            {
              output: [{ type: "file", uri: "data:image/png;base64,NEW" }],
              startedAt: 200,
            },
          ),
        ]),
      ],
      DIRECTORY,
    );

    expect(artifacts.images).toHaveLength(1);
    expect(artifacts.images[0]).toMatchObject({
      url: "data:image/png;base64,NEW",
      count: 2,
      at: 200,
      ref: { messageId: "m2", partId: "img_2" },
    });
  });

  it("keeps absolute paths outside the session directory and resolves relative ones", () => {
    const artifacts = deriveSessionArtifacts(
      [
        message("m1", [
          tool("t1", "read", { path: "/tmp/opencode/out.png" }, {
            output: [{ type: "file", uri: "data:image/jpeg;base64,AAAA" }],
            startedAt: 100,
          }),
          tool("t2", "read", { path: "./notes/../README.md" }, { output: "hello", startedAt: 200 }),
        ]),
      ],
      DIRECTORY,
    );

    expect(artifacts.images[0]).toMatchObject({
      name: "out.png",
      displayPath: "/tmp/opencode/out.png",
      folder: "/tmp/opencode",
      mimeType: "image/jpeg",
    });
    expect(artifacts.files[0]).toMatchObject({
      id: "/home/me/project/README.md",
      displayPath: "README.md",
      folder: "",
      name: "README.md",
    });
  });

  it("drops image-extension reads that returned no image bytes", () => {
    const artifacts = deriveSessionArtifacts(
      [
        message("m1", [
          tool("t1", "read", { path: "chart.png" }, { output: { type: "error", message: "binary" } }),
          tool("t2", "read", { path: "notes.md" }, { output: "hello" }),
        ]),
      ],
      DIRECTORY,
    );

    expect(artifacts.images).toHaveLength(0);
    expect(artifacts.files.map((item) => item.name)).toEqual(["notes.md"]);
  });

  it("is stable across repeated derivations of the same messages", () => {
    const messages = [
      message("m1", [
        tool("t1", "read", { path: "a.txt" }, { output: "one\ntwo" }),
        tool("t2", "read", { path: "a.txt" }, { output: "one\ntwo\nthree" }),
      ]),
    ];
    const first = deriveSessionArtifacts(messages, DIRECTORY);
    const second = deriveSessionArtifacts(messages, DIRECTORY);
    expect(second).toEqual(first);
    expect(first.files[0]?.content).toBe("one\ntwo\nthree");
  });
});

describe("createSessionArtifactsTracker", () => {
  it("keeps the previous object identity across text-only stream updates", () => {
    const tracker = createSessionArtifactsTracker();
    const messages = [
      message("m1", [
        tool("read_1", "read", { path: "auth.ts" }, { output: "one\ntwo", startedAt: 100 }),
      ]),
    ];
    const first = tracker.update(messages, DIRECTORY);
    expect(tracker.update(messages, DIRECTORY)).toBe(first);

    const streaming = [
      ...messages,
      message("m2", [{ type: "text", text: "Partial answer" }], 200),
    ];
    expect(tracker.update(streaming, DIRECTORY)).toBe(first);
    const streamedAgain = [
      ...messages,
      message("m2", [{ type: "text", text: "Partial answer, continued" }], 200),
    ];
    expect(tracker.update(streamedAgain, DIRECTORY)).toBe(first);
  });

  it("returns new artifacts when a tool event arrives or its bytes change", () => {
    const tracker = createSessionArtifactsTracker();
    const base = [
      message("m1", [
        tool(
          "img_1",
          "read",
          { path: "chart.png" },
          { output: [{ type: "file", uri: "data:image/png;base64,OLD" }], startedAt: 100 },
        ),
      ]),
    ];
    const first = tracker.update(base, DIRECTORY);
    const changedImage = [
      message("m1", [
        tool(
          "img_1",
          "read",
          { path: "chart.png" },
          { output: [{ type: "file", uri: "data:image/png;base64,NEW" }], startedAt: 100 },
        ),
      ]),
    ];
    const updatedImage = tracker.update(changedImage, DIRECTORY);
    expect(updatedImage).not.toBe(first);
    expect(updatedImage.images[0]?.url).toBe("data:image/png;base64,NEW");

    const withTool = [
      ...changedImage,
      message("m2", [
        tool("write_1", "write", { path: "notes/a.md", content: "hello" }, { startedAt: 200 }),
      ]),
    ];
    const updated = tracker.update(withTool, DIRECTORY);
    expect(updated).not.toBe(updatedImage);
    expect(updated.files.map((item) => item.name)).toEqual(["a.md"]);
  });

  it("invalidates when the session directory changes", () => {
    const tracker = createSessionArtifactsTracker();
    const messages = [
      message("m1", [tool("read_1", "read", { path: "docs/a.md" }, { output: "hi", startedAt: 100 })]),
    ];
    const first = tracker.update(messages, "/home/me/one");
    expect(first.files[0]?.displayPath).toBe("docs/a.md");
    const second = tracker.update(messages, "/home/me/two");
    expect(second).not.toBe(first);
    expect(second.files[0]?.path).toBe("/home/me/two/docs/a.md");
    expect(second.files[0]?.displayPath).toBe("docs/a.md");
    expect(tracker.update(messages, "/home/me/two")).toBe(second);
  });
});

describe("createSessionArtifactsTracker count", () => {
  it("matches the full derivation total across images, files, and skipped reads", () => {
    const png = "data:image/png;base64,AAAA";
    const messages = [
      message("m1", [
        tool("img_1", "read", { path: "assets/hero.png" }, {
          output: [
            { type: "file", uri: png },
            { type: "file", uri: "data:image/png;base64,BBBB" },
          ],
        }),
        tool("img_2", "read", { path: "assets/hero.png" }, {
          output: [{ type: "file", uri: "data:image/png;base64,CCCC" }],
        }),
        tool("empty_png", "read", { path: "assets/blank.png" }, {
          output: { type: "error", message: "binary" },
        }),
      ]),
      message("m2", [
        tool("read_1", "read", { path: "docs/brief.md" }, { output: "hello" }),
        tool("write_1", "write", { path: "docs/brief.md", content: "next" }),
        tool("outside", "write", { path: "/tmp/notes.txt", content: "x" }),
      ]),
    ];
    const tracker = createSessionArtifactsTracker();
    expect(tracker.count(messages, DIRECTORY)).toBe(
      deriveSessionArtifacts(messages, DIRECTORY).total,
    );
  });

  it("stays consistent across prepends, edits, removals, and directory changes", () => {
    const tracker = createSessionArtifactsTracker();
    const latest = [
      message("m3", [
        tool("new", "write", { path: "src/new.ts", content: "export {}" }),
      ], 300),
    ];
    expect(tracker.count(latest, DIRECTORY)).toBe(
      deriveSessionArtifacts(latest, DIRECTORY).total,
    );

    const older = [
      message("m1", [
        tool("old_img", "read", { path: "assets/old.png" }, {
          output: [{ type: "file", uri: "data:image/png;base64,AAAA" }],
        }),
      ], 100),
      message("m2", [
        tool("old_file", "read", { path: "src/new.ts" }, { output: "old" }),
      ], 200),
    ];
    const prepended = [...older, ...latest];
    expect(tracker.count(prepended, DIRECTORY)).toBe(
      deriveSessionArtifacts(prepended, DIRECTORY).total,
    );

    const edited = [
      older[0]!,
      older[1]!,
      message("m3", [
        tool("new", "write", { path: "src/new.ts", content: "updated" }),
        tool("extra", "write", { path: "src/extra.ts", content: "extra" }),
      ], 300),
    ];
    expect(tracker.count(edited, DIRECTORY)).toBe(
      deriveSessionArtifacts(edited, DIRECTORY).total,
    );

    const trimmed = edited.slice(1);
    expect(tracker.count(trimmed, DIRECTORY)).toBe(
      deriveSessionArtifacts(trimmed, DIRECTORY).total,
    );

    expect(tracker.count(trimmed, "/home/me/other")).toBe(
      deriveSessionArtifacts(trimmed, "/home/me/other").total,
    );
  });
});

describe("isImagePath", () => {
  it("matches raster image extensions only", () => {
    expect(isImagePath("photo.JPG")).toBe(true);
    expect(isImagePath("photo.webp")).toBe(true);
    expect(isImagePath("photo.svg")).toBe(false);
    expect(isImagePath("README.md")).toBe(false);
  });
});
