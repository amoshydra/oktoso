import type { Message, MessageDeltaData, MessagePart } from "@amoshydra/oktoso-contracts";
import { applyMessageDelta } from "@amoshydra/oktoso-client";
import { isOptimisticMessage, reconcileOptimistic } from "./optimistic";

/**
 * Merge the latest hub page into a loaded transcript.
 *
 * Hub pages are already in provider display order. Open WebUI can give a
 * prompt and its reply the same second-resolution timestamp, so re-sorting
 * ties by message id moves the reply before the prompt. Keep the page order
 * instead: loaded older messages stay before the page, and held messages that
 * are newer than the page stay after it.
 */
export function mergeLatestPage(
  current: readonly Message[],
  latest: readonly Message[],
): Message[] {
  if (latest.length === 0) return [...current];
  const reconciled = reconcileOptimistic(current, latest);
  if (reconciled.length === 0) return [...latest];

  const latestIds = new Set(latest.map((message) => message.id));
  const oldestLatest = Math.min(
    ...latest.map((message) => message.createdAt),
  );
  const older: Message[] = [];
  const newer: Message[] = [];

  for (const message of reconciled) {
    if (latestIds.has(message.id)) continue;
    if (message.createdAt <= oldestLatest) older.push(message);
    else newer.push(message);
  }

  return [...older, ...latest, ...newer];
}

/**
 * Rebase a cached transcript onto a fresh latest page.
 *
 * Cached rows older than the fresh window stay before it; overlapping rows
 * take the provider copy; cached rows inside the fresh range that disappeared
 * (edits, reverts, deleted turns) are dropped. Optimistic local sends survive
 * until the provider echoes them.
 */
export function mergeHydratedPage(
  current: readonly Message[],
  latest: readonly Message[],
): Message[] {
  const reconciled = reconcileOptimistic(current, latest);
  const optimistic = reconciled.filter(isOptimisticMessage);
  if (latest.length === 0) return optimistic;
  const latestIds = new Set(latest.map((message) => message.id));
  const oldestLatest = Math.min(...latest.map((message) => message.createdAt));
  const older = reconciled.filter(
    (message) =>
      !isOptimisticMessage(message) &&
      !latestIds.has(message.id) &&
      message.createdAt < oldestLatest,
  );
  return [...older, ...latest, ...optimistic];
}

/**
 * Apply SSE message upserts without reordering the transcript.
 *
 * Updates replace an existing message in place. A message that is not loaded
 * yet appends in event order. This is deliberately different from a page
 * merge: an SSE update for an older message must not move it to the end.
 */
export function mergeMessageUpdates(
  current: readonly Message[],
  updates: readonly Message[],
): Message[] {
  if (updates.length === 0) return [...current];
  const reconciled = reconcileOptimistic(current, updates);

  const byId = new Map(reconciled.map((message) => [message.id, message]));
  const order = reconciled.map((message) => message.id);

  for (const update of updates) {
    if (!byId.has(update.id)) order.push(update.id);
    byId.set(update.id, update);
  }

  return order.map((id) => byId.get(id)!);
}

/**
 * Apply live event upserts without letting a prose-only live completion
 * snapshot erase activity parts that arrived through a provider snapshot
 * refresh. The following session.updated refresh remains authoritative.
 */
export function mergeLiveMessageUpdates(
  current: readonly Message[],
  updates: readonly Message[],
): Message[] {
  if (updates.length === 0) return [...current];
  const existingById = new Map(current.map((message) => [message.id, message]));
  const isActivity = (part: MessagePart) =>
    part.type === "tool" || part.type === "shell" || part.type === "compaction";
  const safeUpdates = updates.map((update) => {
    const existing = existingById.get(update.id);
    if (!existing) return update;
    if (update.parts.length >= existing.parts.length) return update;
    if (!existing.parts.some(isActivity)) return update;
    if (update.parts.some(isActivity)) return update;
    const next: Message = {
      ...existing,
      ...update,
      parts: existing.parts,
    };
    if (update.streaming !== true) delete next.streaming;
    return next;
  });
  return mergeMessageUpdates(current, safeUpdates);
}

/** Apply streaming deltas in event order without reordering the transcript. */
export function applyMessageDeltas(
  current: readonly Message[],
  deltas: readonly MessageDeltaData[],
): Message[] {
  if (deltas.length === 0) return current as Message[];
  let indexById: Map<string, number> | undefined;
  let next: Message[] | undefined;
  for (const delta of deltas) {
    if (!indexById) {
      indexById = new Map(current.map((message, index) => [message.id, index]));
    }
    const index = indexById.get(delta.messageID);
    if (index === undefined) continue;
    const base = next ? next[index]! : current[index]!;
    const updated = applyMessageDelta(base, delta);
    if (updated === base) continue;
    if (!next) next = [...current];
    next[index] = updated;
  }
  return next ?? (current as Message[]);
}
