import { MAX_ATTACHMENT_BYTES } from "@amoshydra/oktoso-contracts";
import { describe, expect, it } from "vitest";
import {
  attachmentMimeType,
  attachmentPreviewKind,
  attachmentValidationError,
  isAllowedAttachment,
  normalizeAttachmentFile,
  readAttachmentTextPreview,
} from "./attachment-draft";

describe("attachment draft helpers", () => {
  it("keeps allowed reported types and infers an Android octet-stream type", () => {
    expect(
      attachmentMimeType({ name: "shot.png", type: "image/png" }),
    ).toBe("image/png");
    expect(
      attachmentMimeType({ name: "shot.png", type: "application/octet-stream" }),
    ).toBe("image/png");
    expect(
      attachmentMimeType({ name: "notes.md", type: "" }),
    ).toBe("text/markdown");
    expect(
      attachmentMimeType({ name: "table.csv", type: "text/comma-separated-values" }),
    ).toBe("text/csv");
    expect(
      attachmentMimeType({ name: "archive.zip", type: "application/zip" }),
    ).toBe("application/zip");
  });

  it("normalizes a file for multipart upload without losing its name", () => {
    const file = new File(["# Notes"], "notes.md", {
      type: "application/octet-stream",
      lastModified: 42,
    });
    const normalized = normalizeAttachmentFile(file);
    expect(normalized.name).toBe("notes.md");
    expect(normalized.type).toBe("text/markdown");
    expect(normalized.lastModified).toBe(42);
  });

  it("classifies previews and rejects unsupported or oversized files", () => {
    expect(attachmentPreviewKind({ name: "shot.png", type: "image/png" }))
      .toBe("image");
    expect(attachmentPreviewKind({ name: "spec.pdf", type: "application/pdf" }))
      .toBe("pdf");
    expect(attachmentPreviewKind({ name: "data.json", type: "application/json" }))
      .toBe("text");
    expect(isAllowedAttachment({ name: "archive.zip", type: "application/zip" }))
      .toBe(false);
    expect(
      attachmentValidationError(
        new File(["zip"], "archive.zip", { type: "application/zip" }),
      ),
    ).toContain("not a supported file type");
    expect(
      attachmentValidationError(
        new File([new Uint8Array(MAX_ATTACHMENT_BYTES + 1)], "huge.png", {
          type: "image/png",
        }),
      ),
    ).toContain("larger than 20 MB");
    expect(
      attachmentValidationError(
        new File(["ok"], "notes.txt", { type: "text/plain" }),
      ),
    ).toBeUndefined();
  });

  it("extracts a bounded single-line content preview", async () => {
    const text = await readAttachmentTextPreview(
      new File(["Line one\n\n  line two\twith   spaces"], "notes.txt", {
        type: "text/plain",
      }),
    );
    expect(text).toBe("Line one line two with spaces");
    expect(
      await readAttachmentTextPreview(
        new File(["%PDF-1.7"], "spec.pdf", { type: "application/pdf" }),
      ),
    ).toBeUndefined();
    expect(
      await readAttachmentTextPreview(
        new File([new Uint8Array(200).fill(65)], "long.txt", {
          type: "text/plain",
        }),
      ),
    ).toMatch(/^A+…$/);
  });
});
