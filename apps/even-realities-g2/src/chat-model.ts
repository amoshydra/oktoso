import type { Message, MessagePart } from "@amoshydra/oktoso-contracts";
import { clampLine, plainTextForGlass, wrapText } from "@amoshydra/oktoso-wearable-core";
import {
  chatImagesForMessage,
  clampMiddle,
  displayImageName,
  messageImageRefs,
  type ChatImage,
  type ExtractedImage,
} from "./image-model";

export interface ChatBuild {
  lines: string[];
  lineMessages: number[];
  /** Messages that produce at least one chat row, indexed by message number. */
  displayedMessages: Message[];
  messageStarts: Record<string, number>;
  messageCount: number;
  latestMessageStart: number;
  /** Image id per line (undefined for text and blank lines). */
  lineImages: Array<string | undefined>;
  images: Record<string, ChatImage>;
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

function imageFileParts(images: ExtractedImage[]): MessagePart[] {
  return images.map((image) => ({
    type: "file",
    name: image.name,
    ...(image.mimeType ? { mimeType: image.mimeType } : {}),
    url: image.url,
  }));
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

/**
 * Keep only what the glass can render or summarize: user/assistant messages
 * as-is, compact tool markers for activity, image parts from tool/system rows,
 * and compact synthetic notices. Large Hermes tool output never stays in G2
 * memory.
 */
export function compactChatMessage(message: Message): Message | undefined {
  if (message.role === "user" || message.role === "assistant") return message;
  const synthetic = message.parts.filter(
    (part): part is Extract<MessagePart, { type: "synthetic" }> =>
      part.type === "synthetic",
  );
  const images = imageFileParts(messageImageRefs(message));
  if (synthetic.length > 0) {
    return {
      ...message,
      parts: [...synthetic.map(compactSyntheticPart), ...images],
    };
  }
  if (message.role === "tool") {
    return { ...message, parts: images };
  }
  if (images.length === 0) return undefined;
  return { ...message, parts: images };
}

export function compactChatMessages(messages: readonly Message[]): Message[] {
  return messages.flatMap((message) => {
    const compacted = compactChatMessage(message);
    return compacted ? [compacted] : [];
  });
}

export interface ChatViewport {
  offset: number;
  newBelow: boolean;
}

export function buildChat(messages: Message[]): ChatBuild {
  if (messages.length === 0) {
    return {
      lines: ["No messages yet."],
      lineMessages: [0],
      displayedMessages: [],
      messageStarts: {},
      messageCount: 0,
      latestMessageStart: 0,
      lineImages: [undefined],
      images: {},
    };
  }

  const lines: string[] = [];
  const lineMessages: number[] = [];
  const lineImages: Array<string | undefined> = [];
  const displayedMessages: Message[] = [];
  const images: Record<string, ChatImage> = {};
  const messageStarts: Record<string, number> = {};
  let messageCount = 0;
  let latestMessageStart = 0;

  for (const message of messages) {
    const readable = message.role === "user" || message.role === "assistant";
    const text = readableChatText(message);
    const synthetic = readable ? [] : syntheticChatLines(message);
    const messageImages = chatImagesForMessage(message);
    if (!text && synthetic.length === 0 && messageImages.length === 0) continue;
    const messageIndex = messageCount;
    messageCount += 1;
    displayedMessages.push(message);
    const messageStart = lines.length;
    messageStarts[message.id] = messageStart;
    latestMessageStart = messageStart;
    const push = (line: string, imageID?: string) => {
      lines.push(line);
      lineMessages.push(messageIndex);
      lineImages.push(imageID);
    };
    const messageLabel = `M${messageIndex + 1}`;
    if (readable) {
      push(`${message.role.toUpperCase()} · ${messageLabel}`);
      for (const line of wrapText(text, 52, Number.MAX_SAFE_INTEGER)) push(line);
    } else {
      for (const line of synthetic) push(line);
    }
    for (const image of messageImages) {
      images[image.id] = image;
      const generic = /^image(?:\s+\d+)?$/i.test(image.name.trim());
      if (generic) {
        push(`IMAGE · ${messageLabel}`, image.id);
      } else {
        const prefix = `IMAGE · ${messageLabel} · `;
        const name = clampMiddle(
          displayImageName(image.name),
          52 - prefix.length,
        );
        push(`${prefix}${name}`, image.id);
      }
    }
    push("");
  }

  if (lines.length === 0) {
    return {
      lines: ["No readable text."],
      lineMessages: [0],
      displayedMessages: [],
      messageStarts: {},
      messageCount: 0,
      latestMessageStart: 0,
      lineImages: [undefined],
      images: {},
    };
  }

  return {
    lines,
    lineMessages,
    displayedMessages,
    messageStarts,
    messageCount,
    latestMessageStart,
    lineImages,
    images,
  };
}

export function mergeChatMessages(
  current: Message[],
  incoming: Message[],
): Message[] {
  const byID = new Map(current.map((message) => [message.id, message]));
  for (const message of incoming) byID.set(message.id, message);
  return [...byID.values()].sort(
    (left, right) =>
      left.createdAt - right.createdAt || left.id.localeCompare(right.id),
  );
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

export function initialViewport(
  build: ChatBuild,
  visibleLines: number,
): ChatViewport {
  const maxOffset = Math.max(0, build.lines.length - visibleLines);
  return {
    offset: Math.min(build.latestMessageStart, maxOffset),
    newBelow: false,
  };
}

export function nextViewport(options: {
  previousOffset: number;
  previousLineCount: number;
  newBelow: boolean;
  build: ChatBuild;
  visibleLines: number;
  newMessageID?: string;
}): ChatViewport {
  const previousMax = Math.max(0, options.previousLineCount - options.visibleLines);
  const nextMax = Math.max(0, options.build.lines.length - options.visibleLines);
  const wasAtBottom = options.previousOffset >= previousMax;

  if (options.newMessageID !== undefined) {
    const start = options.build.messageStarts[options.newMessageID];
    if (start === undefined) {
      return {
        offset: Math.min(options.previousOffset, nextMax),
        newBelow: options.newBelow,
      };
    }
    if (wasAtBottom) {
      return { offset: Math.min(start, nextMax), newBelow: false };
    }
    return {
      offset: Math.min(options.previousOffset, nextMax),
      newBelow: true,
    };
  }

  return {
    offset: Math.min(options.previousOffset, nextMax),
    newBelow: options.newBelow,
  };
}
