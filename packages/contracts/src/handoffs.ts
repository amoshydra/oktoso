import { z } from "zod";

export const zHandoffPolicy = z.object({
  enabled: z.boolean().default(false),
  paused: z.boolean().default(false),
  scope: z.enum(["same-project", "all"]).default("same-project"),
  preset: z.enum(["conservative", "balanced", "custom"]).default("conservative"),
  maxThreadReplies: z.number().int().min(1).max(6).default(2),
  maxPairHour: z.number().int().min(1).max(30).default(6),
  maxPairDay: z.number().int().min(1).max(100).default(20),
  maxTargetHour: z.number().int().min(1).max(30).default(6),
  maxTargetDay: z.number().int().min(1).max(100).default(20),
  maxDistinctTargetsHour: z.number().int().min(1).max(10).default(3),
  maxSourceDay: z.number().int().min(1).max(200).default(40),
  maxChars: z.number().int().min(200).max(8_000).default(2_000),
  maxThreadTokens: z.number().int().min(1_000).max(1_000_000).default(50_000),
  cooldownSeconds: z.number().int().min(0).max(300).default(30),
  threadTtlHours: z.number().int().min(1).max(168).default(24),
  delivery: z.enum(["synthetic", "turn"]).default("synthetic"),
});

export const DEFAULT_HANDOFF_POLICY = zHandoffPolicy.parse({});

export const zHandoffStatus = z.enum([
  "pending",
  "sending",
  "sent",
  "failed",
  "cancelled",
]);

export const zHandoff = z.object({
  id: z.string().min(1),
  sourceRef: z.string().min(1),
  sourceTitle: z.string().min(1),
  targetRef: z.string().min(1),
  targetTitle: z.string().min(1),
  targetProviderID: z.string().min(1),
  targetProject: z.string().optional(),
  message: z.string().min(1).max(8_000),
  reason: z.string().max(500).optional(),
  status: zHandoffStatus,
  createdAt: z.number().int().nonnegative(),
  updatedAt: z.number().int().nonnegative(),
  sentAt: z.number().int().nonnegative().optional(),
  /** Set when the hub queued a provider-visible receipt for the next turn. */
  receiptQueuedAt: z.number().int().nonnegative().optional(),
  /** Root handoff id; older records omit it and are treated as their own root. */
  threadId: z.string().min(1).optional(),
  /** The handoff this row replies to; absent on the root. */
  replyTo: z.string().min(1).optional(),
  /** The source project at proposal time, for scope checks. */
  sourceProject: z.string().optional(),
  /** The source owner opted this thread into automatic replies. */
  autoApproveReplies: z.boolean().optional(),
  /**
   * Whether the target should answer. Absent means yes; a status or
   * acknowledgement sets false so the thread can end.
   */
  expectsReply: z.boolean().optional(),
  /** Computed for a sent turn: whether its latest reply is pending/sent. */
  replyState: z.enum(["pending", "sent", "failed"]).optional(),
  /** Computed for a sent root: the latest reply's automatic-approval blocker. */
  replyAutoApprovalReason: z.string().max(500).optional(),
  /** Computed for a sent root: the latest reply was sent automatically. */
  replyAutoApprovedAt: z.number().int().nonnegative().optional(),
  /** Set only when the hub sent this row without owner approval. */
  autoApprovedAt: z.number().int().nonnegative().optional(),
  /** Why an automatic attempt waited for the owner. */
  autoApprovalReason: z.string().max(500).optional(),
  /** Compact evidence reference: queue entry ID, log line, commit, or run. */
  evidence: z.string().max(500).optional(),
  /** Why the proposal was cancelled; absent for older records. */
  cancelReason: z.enum(["manual", "session-advanced"]).optional(),
  error: z.string().optional(),
  createdBy: z.string().optional(),
  /** The caller session ref when the proposal came from an agent. */
  createdByRef: z.string().optional(),
  sentMessageID: z.string().optional(),
});

export const zHandoffPage = z.object({ data: z.array(zHandoff) });

export const zHandoffCreate = z.object({
  sourceRef: z.string().min(1),
  targetRef: z.string().min(1),
  message: z.string().min(1).max(8_000),
  reason: z.string().max(500).optional(),
  evidence: z.string().trim().max(500).optional(),
  /** Internal provenance hint from the MCP bridge; defaults to owner. */
  createdBy: z.enum(["agent", "owner"]).optional(),
  createdByRef: z.string().min(1).optional(),
  /** The owner opts this thread into automatic replies. */
  autoApproveReplies: z.boolean().optional(),
  /** Set false for a status update that needs no answer. */
  expectsReply: z.boolean().optional(),
});

export const zHandoffUpdate = z
  .object({
    message: z.string().min(1).max(8_000).optional(),
    autoApproveReplies: z.boolean().optional(),
  })
  .refine(
    (value) =>
      value.message !== undefined || value.autoApproveReplies !== undefined,
    { message: "At least one field is required" },
  );

export const zHandoffDecision = z.object({
  message: z.string().min(1).max(8_000).optional(),
});

/** Manual capture sync for a read-only or eventless source session. */
export const zHandoffScanInput = z.object({
  sourceRef: z.string().min(1).optional(),
});

export const zHandoffReply = z.object({
  /** Optional caller source; the service defaults to the original target. */
  sourceRef: z.string().min(1).optional(),
  message: z.string().min(1).max(8_000),
  reason: z.string().max(500).optional(),
  evidence: z.string().trim().max(500).optional(),
  createdBy: z.enum(["agent", "owner"]).optional(),
  createdByRef: z.string().min(1).optional(),
  /** Set false when the answer closes the exchange. */
  expectsReply: z.boolean().optional(),
});

/** One automatic send, kept for sliding-window budget evaluation. */
export const zHandoffAutoSend = z.object({
  handoffID: z.string().min(1),
  threadID: z.string().min(1),
  sourceRef: z.string().min(1),
  targetRef: z.string().min(1),
  at: z.number().int().nonnegative(),
  tokens: z.number().int().nonnegative(),
});

export const zHandoffPolicyView = z.object({
  policy: zHandoffPolicy,
  usage: z.object({
    hour: z.number().int().nonnegative(),
    day: z.number().int().nonnegative(),
    recent: z.array(zHandoff).max(10),
  }),
});

export type HandoffPolicy = z.infer<typeof zHandoffPolicy>;
export type HandoffAutoSend = z.infer<typeof zHandoffAutoSend>;
export type HandoffPolicyView = z.infer<typeof zHandoffPolicyView>;
export type HandoffStatus = z.infer<typeof zHandoffStatus>;
export type Handoff = z.infer<typeof zHandoff>;
export type HandoffPage = z.infer<typeof zHandoffPage>;
export type HandoffCreate = z.infer<typeof zHandoffCreate>;
export type HandoffUpdate = z.infer<typeof zHandoffUpdate>;
export type HandoffDecision = z.infer<typeof zHandoffDecision>;
export type HandoffReply = z.infer<typeof zHandoffReply>;
