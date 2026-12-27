import type { Message } from "@amoshydra/oktoso-contracts";
import {
  activityForMessages,
  clampLine,
  compactGlassMessage,
  readableChatText,
  syntheticChatLines,
  wrapText,
} from "@amoshydra/oktoso-wearable-core";
import {
  chatImagesForMessage,
  clampMiddle,
  displayImageName,
  type ChatImage,
} from "./image-model";

export { activityForMessages, readableChatText, syntheticChatLines };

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

export function compactChatMessage(message: Message): Message | undefined {
  return compactGlassMessage(message);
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
