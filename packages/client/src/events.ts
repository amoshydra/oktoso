import type {
  HubEvent,
  Message,
  MessageDeltaData,
  MessageDeltaOp,
  MessagePart,
} from "@amoshydra/oktoso-contracts";

/** Returns the normalized message carried by a message event, if present. */
export function messageFromHubEvent(event: HubEvent): Message | undefined {
  if (
    event.type !== "message.created" &&
    event.type !== "message.updated" &&
    event.type !== "message.delta"
  ) {
    return undefined;
  }
  const data = event.data as { message?: Message } | undefined;
  return data?.message;
}

/** Returns the compact delta carried by a `message.delta` event, if present. */
export function messageDeltaFromHubEvent(
  event: HubEvent,
): MessageDeltaData | undefined {
  if (event.type !== "message.delta") return undefined;
  const data = event.data as Partial<MessageDeltaData> | undefined;
  if (!data || typeof data.messageID !== "string" || !Array.isArray(data.ops)) {
    return undefined;
  }
  return data as MessageDeltaData;
}

/**
 * Apply one compact streaming delta to a message.
 *
 * The hub follows every live stream with a full `message.updated` snapshot
 * when the turn finishes, so a skipped or unrecognised op self-heals at the
 * end of the turn.
 */
export function applyMessageDelta(
  message: Message,
  delta: MessageDeltaData,
): Message {
  if (message.id !== delta.messageID) return message;
  const parts = [...message.parts];
  for (const op of delta.ops) applyOp(parts, op);
  const next: Message = { ...message, parts };
  if (delta.role !== undefined) next.role = delta.role;
  if (delta.streaming !== undefined) {
    if (delta.streaming) next.streaming = true;
    else delete next.streaming;
  }
  if (delta.completedAt !== undefined) next.completedAt = delta.completedAt;
  if (delta.usage !== undefined) next.usage = delta.usage;
  if (delta.metadata !== undefined) next.metadata = delta.metadata;
  return next;
}

function applyOp(parts: MessagePart[], op: MessageDeltaOp): void {
  if (op.op === "part") {
    if (op.index === parts.length) parts.push(op.part);
    else if (op.index < parts.length) parts[op.index] = op.part;
    return;
  }
  if (op.op === "patch") {
    const current = parts[op.index];
    if (!current) return;
    parts[op.index] = {
      ...current,
      ...op.patch,
    } as MessagePart;
    return;
  }
  const current = parts[op.index];
  if (!current) return;
  if (
    op.field === "text" &&
    (current.type === "text" || current.type === "reasoning")
  ) {
    // Replay from an older cursor can carry an append we already applied, and
    // a refresh can land on a snapshot ahead of the hub's delta baseline.
    if (current.text.length < op.offset) return;
    if (current.text.length === op.offset) {
      parts[op.index] = { ...current, text: current.text + op.value };
      return;
    }
    if (current.text.length >= op.offset + op.value.length) return;
    const overlap = current.text.length - op.offset;
    if (current.text.slice(-overlap) !== op.value.slice(0, overlap)) return;
    parts[op.index] = {
      ...current,
      text: current.text + op.value.slice(overlap),
    };
    return;
  }
  if (op.field === "output" && current.type === "shell") {
    const currentOutput = current.output ?? "";
    if (currentOutput.length !== op.offset) return;
    parts[op.index] = {
      ...current,
      output: currentOutput + op.value,
    };
    return;
  }
  if (
    op.field === "output" &&
    current.type === "tool" &&
    typeof current.output === "string"
  ) {
    if (current.output.length !== op.offset) return;
    parts[op.index] = { ...current, output: current.output + op.value };
  }
}
