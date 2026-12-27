import type { Message } from "@amoshydra/oktoso-contracts";
import { plainTextForGlass } from "@amoshydra/oktoso-wearable-core";
import { buildChat } from "./chat-model";

export interface ReadableChatMessage {
  message: Message;
  /** The text the glasses render, used to map line positions. */
  displayText: string;
  /** The raw prose sent to the hub. */
  speechText: string;
  index: number;
}

export interface SpeechItem {
  id: string;
  text: string;
  /** Index in the readable-message list, not the raw transcript. */
  index: number;
}

function textParts(message: Message): string {
  return message.parts
    .flatMap((part) => (part.type === "text" ? [part.text] : []))
    .join("\n\n")
    .trim();
}

export function readableChatMessages(messages: Message[]): ReadableChatMessage[] {
  const displayed = buildChat(messages).displayedMessages;
  const readable: ReadableChatMessage[] = [];
  for (let index = 0; index < displayed.length; index += 1) {
    const message = displayed[index]!;
    const displayText = plainTextForGlass(textParts(message)).trim();
    const speechText = textParts(message);
    if (!displayText || !speechText) continue;
    readable.push({
      message,
      displayText,
      speechText,
      // Speech positions use the same message numbers as the chat rows, so
      // synthetic notices and image-only rows never shift the lookup.
      index,
    });
  }
  return readable;
}

function speakable(entry: ReadableChatMessage | undefined): boolean {
  return Boolean(
    entry &&
      entry.message.role === "assistant" &&
      !entry.message.streaming &&
      entry.speechText,
  );
}

function toItem(entry: ReadableChatMessage): SpeechItem {
  return {
    id: entry.message.id,
    text: entry.speechText,
    index: entry.index,
  };
}

/**
 * Select the assistant reply at the bottom of the visible chat window, then
 * every newer assistant reply in order.
 *
 * `lineMessages` maps each rendered line to a readable-message index, which is
 * why the readable list is rebuilt here instead of indexing the raw transcript.
 */
export function speechQueueFromPosition(
  messages: Message[],
  lineMessages: number[],
  offset: number,
  visibleLines: number,
): SpeechItem[] {
  const readable = readableChatMessages(messages);
  if (readable.length === 0 || lineMessages.length === 0) return [];
  const start = Math.max(0, Math.min(offset, lineMessages.length - 1));
  const end = Math.min(lineMessages.length, start + visibleLines);
  const visible = new Set<number>();
  for (let line = start; line < end; line += 1) {
    const index = lineMessages[line];
    if (index !== undefined) visible.add(index);
  }

  const visibleAssistants = readable
    .filter((entry) => visible.has(entry.index) && speakable(entry))
    .map((entry) => entry.index)
    .sort((left, right) => left - right);
  const selected = visibleAssistants[visibleAssistants.length - 1];
  if (selected === undefined) return [];

  return readable
    .filter((entry) => entry.index >= selected && speakable(entry))
    .map(toItem);
}

/** Replies that became complete after the last one queued. */
export function newerSpeechAfter(
  messages: Message[],
  lastID: string | undefined,
): SpeechItem[] {
  if (!lastID) return [];
  const readable = readableChatMessages(messages);
  const last = readable.find((entry) => entry.message.id === lastID);
  if (!last) return [];
  return readable
    .filter((entry) => entry.index > last.index && speakable(entry))
    .map(toItem);
}
