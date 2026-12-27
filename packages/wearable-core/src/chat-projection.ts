import type { Message, MessagePart } from "@amoshydra/oktoso-contracts";
import { clampLine, plainTextForGlass } from "./text";

export interface ExtractedImage {
  url: string;
  name: string;
  mimeType?: string;
}

const IMAGE_EXTENSION = /\.(?:png|jpe?g|gif|webp|avif)(?:[?#]|$)/i;
const MARKDOWN_IMAGE = /!\[([^\]]*)\]\(([^)\s]+)(?:\s+["'][^"']*["'])?\)/g;
// Keep a tool output from flooding one message while still exposing a full
// multi-image batch on the glass.
const MAX_IMAGES_PER_MESSAGE = 24;

function isImageReference(url: string, mimeType?: string): boolean {
  if (url.startsWith("data:image/")) return true;
  if (url.startsWith("/api/v1/media/")) return true;
  if (mimeType?.startsWith("image/")) return true;
  return IMAGE_EXTENSION.test(url);
}

function collectFromOutput(
  output: unknown,
  found: ExtractedImage[],
  depth = 0,
): void {
  if (depth > 6 || found.length >= MAX_IMAGES_PER_MESSAGE) return;
  const add = (url: string | undefined, name?: string, mimeType?: string) => {
    if (!url || found.length >= MAX_IMAGES_PER_MESSAGE) return;
    if (found.some((image) => image.url === url)) return;
    if (!isImageReference(url, mimeType)) return;
    found.push({
      url,
      name: name?.trim() || `Image ${found.length + 1}`,
      ...(mimeType ? { mimeType } : {}),
    });
  };
  if (typeof output === "string") {
    // A single token string can be an image reference; prose with spaces is not.
    if (!/\s/.test(output)) add(output);
    return;
  }
  if (Array.isArray(output)) {
    for (const item of output) collectFromOutput(item, found, depth + 1);
    return;
  }
  if (!output || typeof output !== "object") return;
  const record = output as Record<string, unknown>;
  const mimeType =
    typeof record.mimeType === "string"
      ? record.mimeType
      : typeof record.mime === "string"
        ? record.mime
        : typeof record.media_type === "string"
          ? record.media_type
          : undefined;
  const name =
    typeof record.name === "string"
      ? record.name
      : typeof record.filename === "string"
        ? record.filename
        : typeof record.title === "string"
          ? record.title
          : undefined;
  const url =
    typeof record.url === "string"
      ? record.url
      : typeof record.uri === "string"
        ? record.uri
        : undefined;
  if (url) add(url, name, mimeType);
  const source = record.source;
  if (source && typeof source === "object") {
    const nested = source as Record<string, unknown>;
    if (
      nested.type === "base64" &&
      typeof nested.data === "string" &&
      typeof nested.media_type === "string" &&
      nested.media_type.startsWith("image/")
    ) {
      add(`data:${nested.media_type};base64,${nested.data}`, name, nested.media_type);
    } else if (nested.type === "url" && typeof nested.url === "string") {
      add(nested.url, name, mimeType);
    }
  }
  const imageUrl = record.image_url;
  if (imageUrl && typeof imageUrl === "object") {
    const nested = imageUrl as Record<string, unknown>;
    if (typeof nested.url === "string") add(nested.url, name, mimeType);
  }
  for (const key of ["content", "output", "parts"]) {
    if (record[key] !== undefined) collectFromOutput(record[key], found, depth + 1);
  }
}

function collectMarkdownImages(text: string): ExtractedImage[] {
  const found: ExtractedImage[] = [];
  MARKDOWN_IMAGE.lastIndex = 0;
  let match: RegExpExecArray | null;
  while ((match = MARKDOWN_IMAGE.exec(text)) !== null) {
    if (found.length >= MAX_IMAGES_PER_MESSAGE) break;
    const name = match[1]?.trim() || `Image ${found.length + 1}`;
    const url = match[2]?.trim();
    if (!url || !isImageReference(url)) continue;
    if (found.some((image) => image.url === url)) continue;
    found.push({ url, name });
  }
  return found;
}

export function messageImageRefs(message: Message): ExtractedImage[] {
  const found: ExtractedImage[] = [];
  const add = (image: ExtractedImage): void => {
    if (found.length >= MAX_IMAGES_PER_MESSAGE) return;
    if (found.some((existing) => existing.url === image.url)) return;
    found.push(image);
  };
  for (const part of message.parts) {
    if (part.type === "file") {
      if (!part.url) continue;
      if (!isImageReference(part.url, part.mimeType)) continue;
      add({
        url: part.url,
        name: part.name?.trim() || `Image ${found.length + 1}`,
        ...(part.mimeType ? { mimeType: part.mimeType } : {}),
      });
    } else if (part.type === "text") {
      for (const image of collectMarkdownImages(part.text)) add(image);
    } else if (part.type === "tool") {
      const images: ExtractedImage[] = [];
      collectFromOutput(part.output, images);
      for (const image of images) add(image);
    }
  }
  return found;
}

/** Readable conversation text; tool output stays off-glass. */
export function readableChatText(message: Message): string {
  if (message.role !== "user" && message.role !== "assistant") return "";
  return plainTextForGlass(
    message.parts
      .filter((part) => part.type === "text")
      .map((part) => part.text)
      .join("\n"),
  ).trim();
}

function syntheticPrefix(metadata: Record<string, unknown>): string {
  if (metadata.handoffID !== undefined) return "RELAY";
  if (metadata.source === "shell") return "SHELL";
  if (metadata.source === "subagent") return "SUBAGENT";
  if (metadata.notice === "fork") return "FORK";
  if (metadata.notice !== undefined || metadata.instruction !== undefined) {
    return "SESSION";
  }
  return "NOTICE";
}

function syntheticLine(
  part: Extract<MessagePart, { type: "synthetic" }>,
): string {
  const metadata = part.metadata ?? {};
  const prefix = syntheticPrefix(metadata);
  const description = plainTextForGlass(part.description ?? "").trim();
  const firstLine = plainTextForGlass(part.text)
    .split("\n")
    .map((line) => line.trim())
    .find(Boolean);
  const detail = description || firstLine || "Notice";
  return clampLine(`${prefix} · ${detail}`, 52);
}

/** One compact glass line per synthetic notice, never its long body. */
export function syntheticChatLines(message: Message): string[] {
  return message.parts
    .filter(
      (part): part is Extract<MessagePart, { type: "synthetic" }> =>
        part.type === "synthetic",
    )
    .map(syntheticLine);
}

/** Whether the G2 chat renders a row for this message. */
export function hasReadableContent(message: Message): boolean {
  const readable = message.role === "user" || message.role === "assistant";
  if (readable) {
    return readableChatText(message).length > 0 || messageImageRefs(message).length > 0;
  }
  return syntheticChatLines(message).length > 0 || messageImageRefs(message).length > 0;
}

function compactSyntheticPart(
  part: Extract<MessagePart, { type: "synthetic" }>,
): MessagePart {
  const metadata = part.metadata ?? {};
  const kept: Record<string, unknown> = {};
  for (const key of [
    "handoffID",
    "source",
    "notice",
    "instruction",
    "queued",
    "autoApproved",
    "exit",
    "state",
  ]) {
    const value = metadata[key];
    if (value === undefined) continue;
    if (key === "instruction") {
      kept[key] = true;
    } else if (key === "notice" && typeof value !== "string") {
      kept[key] = true;
    } else if (typeof value === "string") {
      kept[key] = value.slice(0, 160);
    } else if (typeof value === "number" || typeof value === "boolean") {
      kept[key] = value;
    }
  }
  const description = plainTextForGlass(part.description ?? "").trim().slice(0, 240);
  const firstLine = (plainTextForGlass(part.text).split("\n").find((line) => line.trim()) ?? "")
    .trim()
    .slice(0, 240);
  return {
    type: "synthetic",
    text: firstLine,
    ...(description ? { description } : {}),
    ...(Object.keys(kept).length > 0 ? { metadata: kept } : {}),
  };
}

function filePartForImage(image: ExtractedImage): MessagePart {
  return {
    type: "file",
    name: image.name,
    ...(image.mimeType ? { mimeType: image.mimeType } : {}),
    url: image.url,
  };
}

function projectParts(message: Message): MessagePart[] {
  const readable = message.role === "user" || message.role === "assistant";
  const parts: MessagePart[] = [];
  for (const part of message.parts) {
    if (part.type === "text") {
      if (readable) parts.push(part);
      else {
        for (const image of collectMarkdownImages(part.text)) {
          parts.push(filePartForImage(image));
        }
      }
    } else if (part.type === "file") {
      if (part.url && isImageReference(part.url, part.mimeType)) parts.push(part);
    } else if (part.type === "tool") {
      if (readable) {
        parts.push({
          type: "tool",
          id: part.id,
          name: part.name,
          status: part.status,
        });
      }
      const images: ExtractedImage[] = [];
      collectFromOutput(part.output, images);
      for (const image of images) parts.push(filePartForImage(image));
    } else if (part.type === "synthetic") {
      parts.push(compactSyntheticPart(part));
    } else if (part.type === "reasoning") {
      if (readable) parts.push({ type: "reasoning", text: "" });
    }
  }
  return parts;
}

/**
 * Project one message to the compact shape the Even G2 renders and stores.
 *
 * Text stays intact for display and speech, tool payloads and reasoning text
 * are dropped while tool markers keep activity state, images are kept as file
 * parts, and synthetic notices keep only their compact glass summary.
 */
export function compactGlassMessage(message: Message): Message | undefined {
  // Streaming messages still receive raw-index message.delta ops, so keep
  // their original part array until the final snapshot settles.
  if (message.streaming) return message;
  const parts = projectParts(message);
  if (
    message.role === "user" ||
    message.role === "assistant" ||
    message.role === "tool"
  ) {
    return { ...message, parts };
  }
  const hasSynthetic = message.parts.some((part) => part.type === "synthetic");
  if (hasSynthetic || messageImageRefs(message).length > 0) {
    return { ...message, parts };
  }
  return undefined;
}

export function activityForMessages(messages: Message[]): string {
  let lastIndex = -1;
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    if (messages[index]?.role === "assistant") {
      lastIndex = index;
      break;
    }
  }
  if (lastIndex < 0) return "";
  const last = messages[lastIndex]!;
  if (last.metadata?.error) return "Error";
  const tools = last.parts.filter((part) => part.type === "tool");
  if (tools.some((part) => part.type === "tool" && part.status === "error")) {
    return "Tool error";
  }
  let lastUserIndex = -1;
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    if (messages[index]?.role === "user") {
      lastUserIndex = index;
      break;
    }
  }
  const toolMessages = messages
    .slice(lastUserIndex + 1)
    .filter((message) => message.role === "tool").length;
  const count = tools.length + toolMessages;
  if (last.streaming) {
    return count > 0
      ? `Working · ${count} step${count === 1 ? "" : "s"}`
      : "Working";
  }
  if (count > 0) {
    return `${count} tool step${count === 1 ? "" : "s"}`;
  }
  return last.parts.some((part) => part.type === "reasoning") ? "Reasoning" : "";
}
