import type {
  Message,
  MessageDeltaData,
  MessageDeltaOp,
  MessagePart,
} from "@amoshydra/oktoso-contracts";

export type MessageDeltaResult =
  | { kind: "unchanged" }
  | { kind: "delta"; delta: MessageDeltaData }
  | { kind: "full" };

/**
 * Compare two snapshots of the same streaming message and describe the change
 * as appended strings or small part patches. Anything that cannot be expressed
 * safely asks the caller for a full snapshot.
 */
export function planMessageDelta(
  previous: Message,
  next: Message,
): MessageDeltaResult {
  if (
    previous.id !== next.id ||
    previous.sessionRef !== next.sessionRef ||
    previous.role !== next.role ||
    previous.createdAt !== next.createdAt
  ) {
    return { kind: "full" };
  }
  if (next.parts.length < previous.parts.length) return { kind: "full" };

  const ops: MessageDeltaOp[] = [];
  for (let index = 0; index < next.parts.length; index += 1) {
    const before = previous.parts[index];
    const after = next.parts[index]!;
    if (!before) {
      ops.push({ op: "part", index, part: after });
      continue;
    }
    if (before.type !== after.type) {
      ops.push({ op: "part", index, part: after });
      continue;
    }
    if (
      (before.type === "text" && after.type === "text") ||
      (before.type === "reasoning" && after.type === "reasoning")
    ) {
      if (before.text === after.text) continue;
      if (after.text.startsWith(before.text)) {
        const value = after.text.slice(before.text.length);
        if (value) {
          ops.push({
            op: "append",
            index,
            field: "text",
            offset: before.text.length,
            value,
          });
        }
      } else {
        ops.push({ op: "part", index, part: after });
      }
      continue;
    }
    if (before.type === "shell" && after.type === "shell") {
      const patch = changedFields(before, after, ["output"]);
      const previousOutput = before.output ?? "";
      const nextOutput = after.output ?? "";
      if (nextOutput !== previousOutput) {
        if (nextOutput.startsWith(previousOutput)) {
          const value = nextOutput.slice(previousOutput.length);
          if (value) {
            ops.push({
              op: "append",
              index,
              field: "output",
              offset: previousOutput.length,
              value,
            });
          }
        } else {
          patch.output = after.output;
        }
      }
      if (Object.keys(patch).length > 0) {
        ops.push({ op: "patch", index, patch });
      }
      continue;
    }
    if (before.type === "tool" && after.type === "tool") {
      const patch = changedFields(before, after, ["output"]);
      if (!sameValue(before.output, after.output)) {
        if (
          typeof before.output === "string" &&
          typeof after.output === "string" &&
          after.output.startsWith(before.output)
        ) {
          const value = after.output.slice(before.output.length);
          if (value) {
            ops.push({
              op: "append",
              index,
              field: "output",
              offset: before.output.length,
              value,
            });
          }
        } else {
          patch.output = after.output;
        }
      }
      if (Object.keys(patch).length > 0) {
        ops.push({ op: "patch", index, patch });
      }
      continue;
    }
    if (!sameValue(before, after)) {
      ops.push({ op: "part", index, part: after });
    }
  }

  const delta: MessageDeltaData = { messageID: next.id, ops };
  let changed = ops.length > 0;
  if (next.streaming !== previous.streaming) {
    delta.streaming = next.streaming === true;
    changed = true;
  }
  if (next.completedAt !== previous.completedAt) {
    if (next.completedAt === undefined) return { kind: "full" };
    delta.completedAt = next.completedAt;
    changed = true;
  }
  if (!sameValue(previous.usage, next.usage)) {
    if (next.usage === undefined) return { kind: "full" };
    delta.usage = next.usage;
    changed = true;
  }
  if (!sameValue(previous.metadata, next.metadata)) {
    if (next.metadata === undefined) return { kind: "full" };
    delta.metadata = next.metadata;
    changed = true;
  }
  return changed ? { kind: "delta", delta } : { kind: "unchanged" };
}

function changedFields(
  before: MessagePart,
  after: MessagePart,
  skip: string[],
): Record<string, unknown> {
  const patch: Record<string, unknown> = {};
  const recordBefore = before as unknown as Record<string, unknown>;
  const recordAfter = after as unknown as Record<string, unknown>;
  const keys = new Set([
    ...Object.keys(recordBefore),
    ...Object.keys(recordAfter),
  ]);
  for (const key of keys) {
    if (skip.includes(key)) continue;
    if (!sameValue(recordBefore[key], recordAfter[key])) {
      patch[key] = recordAfter[key];
    }
  }
  return patch;
}

function sameValue(left: unknown, right: unknown): boolean {
  if (left === right) return true;
  if (left === undefined || right === undefined) return false;
  try {
    return JSON.stringify(left) === JSON.stringify(right);
  } catch {
    return false;
  }
}
