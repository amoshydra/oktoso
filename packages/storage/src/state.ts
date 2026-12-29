import { z } from "zod";
import {
  DEFAULT_ASSISTANT_CONFIG,
  zAssistantConfig,
  zAutomationApproval,
  zAutomationRun,
  zAutomationShape,
  zSendAnswer,
  zNotificationDelivery,
  zNotificationRouting,
  zTranscriptCacheSettings,
  zLocalRetention,
  zAssistantThread,
  zAssistantTurn,
  zHandoff,
  zHandoffAutoSend,
  zHandoffPolicy,
  zProviderRun,
  zSessionWorkspace,
  DEFAULT_HANDOFF_POLICY,
} from "@amoshydra/oktoso-contracts";

export const zReadMarker = z.object({
  readAt: z.number().int().nonnegative(),
  updatedAt: z.number().int().nonnegative(),
});

export const zAttentionState = z.object({
  acknowledgedAt: z.number().int().nonnegative().optional(),
  /** The session revision the acknowledgement applies to. */
  updatedAt: z.number().int().nonnegative().optional(),
  /** The session the acknowledgement belongs to, for pruning without id parsing. */
  sessionRef: z.string().optional(),
  snoozedUntil: z.number().int().nonnegative().optional(),
});

export const zDraftState = z.object({
  text: z.string(),
  updatedAt: z.number().int().nonnegative(),
});

/** A hub-owned archive for a session whose provider checkout is gone. */
export const zWorkspaceArchive = zSessionWorkspace.extend({
  state: z.literal("archived"),
  archivedAt: z.number().int().nonnegative(),
});

export const zIdempotencyState = z.object({
  response: z.unknown(),
  /** SHA-256 of the request payload; guards against a reused key. */
  requestHash: z.string().optional(),
  expiresAt: z.number().int().nonnegative(),
});

export const zNotificationSubscriptionState = z.object({
  id: z.string(),
  deviceID: z.string(),
  label: z.string().optional(),
  /** Push capability URL. Never returned by the API. */
  endpoint: z.string(),
  p256dh: z.string(),
  auth: z.string(),
  createdAt: z.number().int().nonnegative(),
  lastSeenAt: z.number().int().nonnegative(),
  expirationTime: z.number().int().nonnegative().nullable().optional(),
});

export const zNotificationOverrideState = z.object({
  enabled: z.boolean().optional(),
  routing: zNotificationRouting.optional(),
});

export const zAssistantThreadState = zAssistantThread.extend({
  turns: z.array(zAssistantTurn).max(200),
});

/**
 * Approvals keep the executable plan in hub state only. The public contract
 * exposes a typed `actionable`/`proposed` summary instead of this blob.
 */
export const zAutomationApprovalState = zAutomationApproval
  .omit({ actionable: true, proposed: true, allowShape: true })
  .extend({
    plan: z
      .object({
        text: z.string().min(1),
        label: z.string().optional(),
        answers: z.array(zSendAnswer).min(1),
        /** Provider form values; a message send does not resolve a form. */
        fields: z.record(z.string(), z.string()).optional(),
      })
      .optional(),
    /** The shape to remember if a human chooses "always allow". */
    shape: zAutomationShape.optional(),
  });

export const zSessionArchive = z.object({
  archivedAt: z.number().int().nonnegative(),
});

/** Bounded proposal-capture fingerprints so rescans do not mint duplicates. */
export const zHandoffScan = z.object({
  ref: z.string().min(1),
  fingerprint: z.string().min(1),
  at: z.number().int().nonnegative(),
});

export const zDrafts = z.record(z.string(), zDraftState);

export type DraftsState = z.infer<typeof zDrafts>;

export const zHubState = z.object({
  schemaVersion: z.literal(1),
  lastSeq: z.number().int().nonnegative(),
  readMarkers: z.record(z.string(), zReadMarker),
  workspaceArchives: z.record(z.string(), zWorkspaceArchive).default({}),
  /** Hub-owned session archive: hidden from lists, provider session intact. */
  sessionArchives: z.record(z.string(), zSessionArchive).default({}),
  attention: z.record(z.string(), zAttentionState),
  drafts: zDrafts,
  idempotency: z.record(z.string(), zIdempotencyState),
  settings: zAssistantConfig.default(DEFAULT_ASSISTANT_CONFIG),
  notificationSubscriptions: z
    .record(z.string(), zNotificationSubscriptionState)
    .default({}),
  notificationDeliveries: z.array(zNotificationDelivery).default([]),
  notificationOverrides: zNotificationOverrideState.default({}),
  automationRuns: z.array(zAutomationRun).default([]),
  automationApprovals: z.array(zAutomationApprovalState).default([]),
  automationAllowedShapes: z.array(zAutomationShape).default([]),
  automationLeases: z
    .record(z.string(), z.number().int().nonnegative())
    .default({}),
  automationPaused: z.boolean().default(false),
  automationDryRun: z.boolean().optional(),
  automationWatcherPause: z.record(z.string(), z.boolean()).default({}),
  transcriptCache: zTranscriptCacheSettings.default({
    enabled: false,
    ttlDays: 7,
    maxSessions: 500,
  }),
  localRetention: zLocalRetention.default({
    draftsDays: 0,
    markersDays: 30,
    feedbackDays: 30,
  }),
  /** Hub-owned assistant threads. Bounded: the oldest thread is dropped. */
  assistantThreads: z.array(zAssistantThreadState).max(50).default([]),
  /** Global policy for automatic handoff replies. Off by default. */
  handoffPolicy: zHandoffPolicy.default(DEFAULT_HANDOFF_POLICY),
  /** Sliding-window ledger for automatic replies; kept separate from rows. */
  handoffAutoSends: z.array(zHandoffAutoSend).max(5_000).default([]),
  /** Pending and recent cross-session handoffs. Bounded. */
  handoffs: z.array(zHandoff).max(100).default([]),
  /** Recently captured relay proposals, keyed by session and content hash. */
  handoffScans: z.array(zHandoffScan).max(2_000).default([]),
  /** Provider runs that must survive a restart, keyed by provider id. */
  providerRuns: z.record(z.string(), z.array(zProviderRun)).default({}),
});

export type HubState = z.infer<typeof zHubState>;
export type WorkspaceArchive = z.infer<typeof zWorkspaceArchive>;
export type ReadMarker = z.infer<typeof zReadMarker>;
export type NotificationSubscriptionState = z.infer<
  typeof zNotificationSubscriptionState
>;
export type AutomationApprovalState = z.infer<
  typeof zAutomationApprovalState
>;
export type AssistantThreadState = z.infer<typeof zAssistantThreadState>;

export function createInitialState(): HubState {
  return {
    schemaVersion: 1,
    lastSeq: 0,
    readMarkers: {},
    workspaceArchives: {},
    sessionArchives: {},
    attention: {},
    drafts: {},
    idempotency: {},
    settings: structuredClone(DEFAULT_ASSISTANT_CONFIG),
    notificationSubscriptions: {},
    notificationDeliveries: [],
    notificationOverrides: {},
    automationRuns: [],
    automationApprovals: [],
    automationAllowedShapes: [],
    automationLeases: {},
    automationPaused: false,
    automationWatcherPause: {},
    transcriptCache: { enabled: false, ttlDays: 7, maxSessions: 500 },
    localRetention: { draftsDays: 0, markersDays: 30, feedbackDays: 30 },
    assistantThreads: [],
    handoffPolicy: structuredClone(DEFAULT_HANDOFF_POLICY),
    handoffAutoSends: [],
    handoffs: [],
    handoffScans: [],
    providerRuns: {},
  };
}

export interface StateStoreStats {
  /** Successful full state document rewrites. */
  updates: number;
  /** UTF-8 bytes written by those full state rewrites. */
  writeBytes: number;
  /** Size of the most recent full state document write. */
  lastWriteBytes: number;
  /** Successful draft sidecar rewrites. */
  draftUpdates: number;
  draftWriteBytes: number;
}

export interface StateStore {
  readonly kind: "memory" | "json";
  getState(): HubState;
  update(mutator: (state: HubState) => void | Promise<void>): Promise<HubState>;
  /**
   * Update drafts in their own small namespace. Typing pauses must not
   * clone, validate, and rewrite the whole state document.
   */
  updateDrafts(
    mutator: (drafts: DraftsState) => void | Promise<void>,
  ): Promise<DraftsState>;
  stats(): StateStoreStats;
  close(): Promise<void>;
}
