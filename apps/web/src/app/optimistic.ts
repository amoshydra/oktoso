import type {
  Attachment,
  Message,
  MessagePart,
  SendDelivery,
} from "@amoshydra/oktoso-contracts";
import { createID } from "./ids";

export type OptimisticAttachment = Attachment & { previewUrl?: string };

export type OptimisticSendStatus =
  | "sending"
  | "steering"
  | "sent"
  | "queued"
  | "failed";

export interface OptimisticSend {
  status: OptimisticSendStatus;
  text: string;
  attachmentIDs: string[];
  idempotencyKey: string;
  /** The requested delivery while a turn was running. */
  delivery?: SendDelivery;
  error?: string;
}

const OPTIMISTIC_PREFIX = "local:";

export function isOptimisticMessage(message: Message): boolean {
  return message.id.startsWith(OPTIMISTIC_PREFIX);
}

export function optimisticSend(message: Message): OptimisticSend | undefined {
  const value = message.metadata?.optimistic;
  if (!value || typeof value !== "object") return undefined;
  const record = value as Record<string, unknown>;
  if (
    (record.status !== "sending" &&
      record.status !== "steering" &&
      record.status !== "sent" &&
      record.status !== "queued" &&
      record.status !== "failed") ||
    typeof record.text !== "string" ||
    !Array.isArray(record.attachmentIDs) ||
    typeof record.idempotencyKey !== "string"
  ) {
    return undefined;
  }
  return {
    status: record.status,
    text: record.text,
    attachmentIDs: record.attachmentIDs.filter(
      (id): id is string => typeof id === "string",
    ),
    idempotencyKey: record.idempotencyKey,
    ...(record.delivery === "steer" || record.delivery === "queue"
      ? { delivery: record.delivery }
      : {}),
    ...(typeof record.error === "string" ? { error: record.error } : {}),
  };
}

export function createOptimisticMessage(input: {
  sessionRef: string;
  text: string;
  attachments: OptimisticAttachment[];
  idempotencyKey: string;
  delivery?: SendDelivery;
}): Message {
  const parts: MessagePart[] = [];
  if (input.text) parts.push({ type: "text", text: input.text });
  for (const attachment of input.attachments) {
    parts.push({
      type: "file",
      name: attachment.name,
      mimeType: attachment.mimeType,
      ...(attachment.previewUrl ? { url: attachment.previewUrl } : {}),
    });
  }
  const send: OptimisticSend = {
    status: "sending",
    text: input.text,
    attachmentIDs: input.attachments.map((attachment) => attachment.id),
    idempotencyKey: input.idempotencyKey,
    ...(input.delivery ? { delivery: input.delivery } : {}),
  };
  return {
    id: `${OPTIMISTIC_PREFIX}${createID()}`,
    sessionRef: input.sessionRef,
    role: "user",
    parts,
    createdAt: Date.now(),
    metadata: { optimistic: send },
  };
}

export function updateOptimisticStatus(
  message: Message,
  status: OptimisticSendStatus,
  error?: string,
): Message {
  const current = optimisticSend(message);
  if (!current) return message;
  return {
    ...message,
    metadata: {
      ...message.metadata,
      optimistic: {
        ...current,
        status,
        ...(error ? { error } : { error: undefined }),
      },
    },
  };
}

/**
 * A steered prompt is accepted into the provider inbox before OpenCode
 * actually runs it. Keep it visibly pending until the provider transcript
 * echoes the message and reconciles the optimistic row.
 */
export function acceptedOptimisticStatus(
  requested: SendDelivery | undefined,
  admitted: SendDelivery | undefined,
  pendingSteerCapable: boolean,
): OptimisticSendStatus {
  return pendingSteerCapable &&
    requested === "steer" &&
    admitted === "steer"
    ? "steering"
    : "sent";
}

/**
 * The longest gap between the local send and the provider echo. Kept for the
 * upper bound only; a real message older than the send never matches.
 */
const ECHO_WINDOW_MS = 5 * 60_000;
/** Browser and provider clocks disagree; tolerate a few seconds of drift. */
const CLOCK_SKEW_MS = 5_000;

/**
 * Remove optimistic user messages once the provider echoes the real message.
 * Match on role, text, and file names to avoid removing a different send.
 *
 * The echo must be at least as new as the optimistic row (minus a small clock
 * skew), so re-reading an older identical prompt cannot swallow a fresh send.
 * Each real message reconciles at most one optimistic row.
 */
export function reconcileOptimistic(
  current: readonly Message[],
  incoming: readonly Message[],
): Message[] {
  // Only a user echo can match an optimistic send. Most transcript updates are
  // assistant text, so check the incoming batch first: a streaming update then
  // skips the whole-transcript filter entirely.
  const realUsers = incoming.filter((message) => message.role === "user");
  if (realUsers.length === 0) return [...current];

  const optimistic = current.filter(isOptimisticMessage);
  if (optimistic.length === 0) return [...current];

  const matched = new Set<string>();
  for (const real of realUsers) {
    const candidate = optimistic.find(
      (message) =>
        !matched.has(message.id) &&
        real.createdAt >= message.createdAt - CLOCK_SKEW_MS &&
        real.createdAt - message.createdAt <= ECHO_WINDOW_MS &&
        sameContent(message, real),
    );
    if (candidate) matched.add(candidate.id);
  }
  if (matched.size === 0) return [...current];
  return current.filter((message) => !matched.has(message.id));
}

function sameContent(left: Message, right: Message): boolean {
  return (
    textOf(left) === textOf(right) &&
    JSON.stringify(fileNames(left)) === JSON.stringify(fileNames(right))
  );
}

function textOf(message: Message): string {
  return message.parts
    .flatMap((part) => (part.type === "text" ? [part.text] : []))
    .join("\n\n")
    .trim();
}

function fileNames(message: Message): string[] {
  return message.parts
    .flatMap((part) => (part.type === "file" ? [part.name] : []))
    .sort();
}
