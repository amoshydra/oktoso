import {
  MAX_ATTACHMENT_BYTES,
  type Attachment,
} from "@amoshydra/oktoso-contracts";

export type AttachmentPreviewKind = "image" | "pdf" | "text" | "file";
export type AttachmentUploadStatus = "queued" | "uploading" | "done" | "failed";

export interface StagedAttachment {
  localId: string;
  file: File;
  previewKind: AttachmentPreviewKind;
  previewUrl?: string;
  textPreview?: string;
  status: AttachmentUploadStatus;
  /** Fraction from 0 to 1 while the hub is receiving this file. */
  progress: number;
  uploaded?: Attachment;
  error?: string;
}

const MIME_BY_EXTENSION: Record<string, string> = {
  png: "image/png",
  jpg: "image/jpeg",
  jpeg: "image/jpeg",
  gif: "image/gif",
  webp: "image/webp",
  avif: "image/avif",
  pdf: "application/pdf",
  json: "application/json",
  txt: "text/plain",
  md: "text/markdown",
  markdown: "text/markdown",
  csv: "text/csv",
};

const ALLOWED_ATTACHMENT_TYPES = new Set(Object.values(MIME_BY_EXTENSION));

export const ATTACHMENT_ACCEPT = Array.from(ALLOWED_ATTACHMENT_TYPES).join(",");

/**
 * Resolve the MIME type the hub will accept.
 *
 * Android file pickers often report an empty type or
 * `application/octet-stream` for Markdown and CSV, so fall back to the known
 * extension before asking the hub.
 */
export function attachmentMimeType(
  file: Pick<File, "name" | "type">,
): string {
  const reported = normalizeMime(file.type);
  if (ALLOWED_ATTACHMENT_TYPES.has(reported)) return reported;
  const dot = file.name.lastIndexOf(".");
  const extension =
    dot > 0 && dot < file.name.length - 1
      ? file.name.slice(dot + 1).toLowerCase()
      : "";
  return MIME_BY_EXTENSION[extension] ?? reported;
}

export function normalizeAttachmentFile(file: File): File {
  const name = file.name || "Attachment";
  const mimeType = attachmentMimeType({ name, type: file.type });
  if (mimeType === file.type && name === file.name) return file;
  return new File([file], name, {
    type: mimeType,
    lastModified: file.lastModified,
  });
}

export function attachmentPreviewKind(
  file: Pick<File, "name" | "type">,
): AttachmentPreviewKind {
  const mimeType = attachmentMimeType(file);
  if (mimeType.startsWith("image/")) return "image";
  if (mimeType === "application/pdf") return "pdf";
  if (
    mimeType === "application/json" ||
    mimeType === "text/plain" ||
    mimeType === "text/markdown" ||
    mimeType === "text/csv"
  ) {
    return "text";
  }
  return "file";
}

export function isAllowedAttachment(
  file: Pick<File, "name" | "type">,
): boolean {
  return ALLOWED_ATTACHMENT_TYPES.has(attachmentMimeType(file));
}

export function attachmentValidationError(file: File): string | undefined {
  if (file.size === 0) return `${file.name || "Attachment"} is empty.`;
  if (file.size > MAX_ATTACHMENT_BYTES) {
    const limitMb = Math.round(MAX_ATTACHMENT_BYTES / (1024 * 1024));
    return `${file.name || "Attachment"} is larger than ${limitMb} MB.`;
  }
  if (!isAllowedAttachment(file)) {
    return `${file.name || "Attachment"} is not a supported file type.`;
  }
  return undefined;
}

export function createStagedAttachment(
  file: File,
  localId: string,
): StagedAttachment {
  const normalized = normalizeAttachmentFile(file);
  const previewKind = attachmentPreviewKind(normalized);
  const previewUrl =
    previewKind === "image" &&
    typeof URL !== "undefined" &&
    typeof URL.createObjectURL === "function"
      ? URL.createObjectURL(normalized)
      : undefined;
  return {
    localId,
    file: normalized,
    previewKind,
    ...(previewUrl ? { previewUrl } : {}),
    status: "queued",
    progress: 0,
  };
}

/** Read one bounded, compact line for a staged text-like file. */
export async function readAttachmentTextPreview(
  file: File,
  maxBytes = 4096,
): Promise<string | undefined> {
  if (attachmentPreviewKind(file) !== "text" || file.size === 0) {
    return undefined;
  }
  try {
    const text = await file
      .slice(0, Math.min(file.size, maxBytes))
      .text();
    const compact = text.replace(/\s+/g, " ").trim();
    if (!compact) return undefined;
    return compact.length > 120 ? `${compact.slice(0, 119)}…` : compact;
  } catch {
    return undefined;
  }
}

function normalizeMime(value: string): string {
  return value.split(";")[0]?.trim().toLowerCase() ?? "";
}
