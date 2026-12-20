import { z } from "zod";
import { zMessage, zMessagePart, zMessageUsage } from "./messages";

export const zHubEventType = z.enum([
  "session.created",
  "session.updated",
  "session.deleted",
  "session.read",
  "shell.created",
  "shell.updated",
  "shell.deleted",
  "message.created",
  "message.updated",
  "message.delta",
  "attention.created",
  "attention.updated",
  "attention.resolved",
  "handoff.created",
  "handoff.updated",
  "handoff.capture_failed",
  "automation.run",
  "automation.approval",
  "provider.status",
  "error",
  "resync",
]);

export const zHubEvent = z.object({
  seq: z.number().int().nonnegative(),
  type: zHubEventType,
  sessionRef: z.string().optional(),
  attentionID: z.string().optional(),
  /** Provider-qualified shell ref (`providerID:nativeID`). */
  shellRef: z.string().optional(),
  data: z.unknown(),
  at: z.number().int(),
});

export type HubEventType = z.infer<typeof zHubEventType>;
export type HubEvent = z.infer<typeof zHubEvent>;

export const zMessageEventData = z.object({
  message: zMessage,
});

export type MessageEventData = z.infer<typeof zMessageEventData>;

export const zMessageDeltaOp = z.discriminatedUnion("op", [
  z.object({
    op: z.literal("append"),
    index: z.number().int().nonnegative(),
    field: z.enum(["text", "output"]),
    /** Length before this append, so replaying the same delta is idempotent. */
    offset: z.number().int().nonnegative(),
    value: z.string().min(1),
  }),
  z.object({
    op: z.literal("patch"),
    index: z.number().int().nonnegative(),
    patch: z.record(z.string(), z.unknown()),
  }),
  z.object({
    op: z.literal("part"),
    index: z.number().int().nonnegative(),
    part: zMessagePart,
  }),
]);

/**
 * Compact update for a streaming message. The final state still arrives as a
 * full `message.updated` snapshot, so a client can drop a delta it cannot apply.
 */
export const zMessageDeltaData = z.object({
  messageID: z.string().min(1),
  ops: z.array(zMessageDeltaOp),
  role: zMessage.shape.role.optional(),
  streaming: z.boolean().optional(),
  completedAt: z.number().int().optional(),
  usage: zMessageUsage.optional(),
  metadata: z.record(z.string(), z.unknown()).optional(),
});

export type MessageDeltaOp = z.infer<typeof zMessageDeltaOp>;
export type MessageDeltaData = z.infer<typeof zMessageDeltaData>;
