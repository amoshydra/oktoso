import { z } from "zod";
import { zMessageRole } from "./messages";
import { zQuestionRisk } from "./questions";

/**
 * Hub agent threads (M1).
 *
 * A thread is owned by the hub, not by a provider. It is pinned to one scope;
 * M1 only supports the session scope, so the union has a single member that
 * later milestones extend rather than rename.
 */
export const zAssistantScope = z.discriminatedUnion("kind", [
  z.object({
    kind: z.literal("session"),
    sessionRef: z.string().min(1),
  }),
  z.object({
    kind: z.literal("project"),
    project: z.string().min(1),
  }),
  z.object({
    kind: z.literal("global"),
  }),
]);

export const zAssistantThread = z.object({
  id: z.string().min(1),
  scope: zAssistantScope,
  title: z.string(),
  createdAt: z.number().int().nonnegative(),
  updatedAt: z.number().int().nonnegative(),
  messageCount: z.number().int().nonnegative(),
  /** Per-thread model override; absent means the hub default. */
  model: z.string().optional(),
});

export const zAssistantRole = z.enum(["user", "assistant"]);

export const zAssistantActionKind = z.enum([
  "send",
  "answer",
  "interrupt",
  "handoff",
  "create",
]);

export const zAssistantActionStatus = z.enum([
  "pending",
  /** Reserved by one decision; a second decision is refused. */
  "deciding",
  "done",
  "cancelled",
  "failed",
  /** A pending action nobody decided before its deadline. */
  "expired",
]);

export const zAssistantAnswer = z.object({
  questionId: z.string().min(1),
  choiceId: z.string().min(1),
  /** Short label for the card. */
  label: z.string(),
  /** The full option text, which is what the provider receives. Older turns
   * predate this field and fall back to the label. */
  text: z.string().optional(),
  messageId: z.string().min(1),
  revision: z.string().min(1),
});

/**
 * A write the model proposed and a human has not decided yet. It lives on the
 * assistant turn so it survives reloads and can only exist with an in-thread
 * confirmation.
 */
/** The provider question as it stood when the action was proposed. */
export const zAssistantQuestion = z.object({
  id: z.string().min(1),
  text: z.string(),
  risk: zQuestionRisk,
  choices: z.array(z.object({ id: z.string(), label: z.string() })),
});

export const zAssistantAction = z.object({
  id: z.string().min(1),
  kind: zAssistantActionKind,
  status: zAssistantActionStatus,
  /** One sentence describing exactly what would happen. */
  summary: z.string(),
  /** Empty when a proposal failed before a target was resolved. */
  sessionRef: z.string(),
  /** `send`: the proposed message; `create`: the optional first prompt. */
  text: z.string().optional(),
  /** `send` outside session scope: the session the message is addressed to. */
  sessionTitle: z.string().optional(),
  /** `handoff`: the source session title, where the sent card is recorded. */
  sourceTitle: z.string().optional(),
  /** `handoff`: the destination session. */
  targetRef: z.string().optional(),
  targetTitle: z.string().optional(),
  targetProject: z.string().optional(),
  targetProviderID: z.string().optional(),
  /** `handoff`: optional reason shown on the sent card. */
  reason: z.string().optional(),
  /** `handoff`: compact evidence reference shown on the card. */
  evidence: z.string().optional(),
  /** `create`: the provider for the new session. */
  providerID: z.string().optional(),
  /** `create`: the absolute directory for the new session. */
  directory: z.string().optional(),
  /** `create`: the proposed session title. */
  title: z.string().optional(),
  /** `create`: the optional provider agent. */
  agent: z.string().optional(),
  /** `create`: the optional model ref. */
  model: z.string().optional(),
  /** `handoff`: the created handoff, for audit and the source link. */
  handoffID: z.string().optional(),
  /** `handoff`: set when the source session accepted a synthetic receipt. */
  receiptQueuedAt: z.number().int().nonnegative().optional(),
  /** `answer`: the resolved choices, pinned to the question revision. */
  answers: z.array(zAssistantAnswer).optional(),
  /** `answer`: the live questions, so the card shows the payload, not a summary. */
  questions: z.array(zAssistantQuestion).max(3).optional(),
  error: z.string().optional(),
  createdAt: z.number().int().nonnegative(),
  decidedAt: z.number().int().nonnegative().optional(),
});

/** What the run actually read, so the answer can say so. */
export const zAssistantContext = z.object({
  /** Transcript turns included after the budget dropped the oldest. */
  messages: z.number().int().nonnegative().optional(),
  /** Turns the budget left out. */
  omitted: z.number().int().nonnegative().optional(),
  /** Read-only transcript tool calls the answer made. */
  toolCalls: z.number().int().nonnegative().optional(),
  chars: z.number().int().nonnegative().optional(),
  /** Attention items in the context. */
  attention: z.number().int().nonnegative().optional(),
  /** The session's last activity when the answer was assembled. */
  asOf: z.number().int().nonnegative().optional(),
  /** Failed commands or tools found in the tail or the wider history page. */
  failures: z.number().int().nonnegative().optional(),
  /** Timestamp of the provider compaction the answer used, when it found one. */
  historyAt: z.number().int().nonnegative().optional(),
  /** Project/global scope: session summaries read instead of transcript turns. */
  sessions: z.number().int().nonnegative().optional(),
  /** Which scope assembled this context. */
  scope: z.enum(["session", "project", "global"]).optional(),
  /** Global scope: running sessions in the context. */
  running: z.number().int().nonnegative().optional(),
  /** Cross-session search hits in the context. */
  search: z.number().int().nonnegative().optional(),
});

/** Upper bound for a persisted turn's activity. Live events are not capped. */
export const MAX_ASSISTANT_ACTIVITY_STEPS = 40;

export const zAssistantStepKind = z.enum([
  "context",
  "search",
  "history",
  "model",
  "tool",
  "fetch",
  "subagent",
  "other",
]);

/**
 * Short, machine-readable facts for a step: the tile's label and the rows of
 * its detail panel. Kept separate from `detail` so a renderer never parses
 * prose.
 */
export const zAssistantStepMetrics = z.record(
  z.string(),
  z.union([z.string(), z.number()]),
);

export const zAssistantStep = z.object({
  id: z.string().min(1),
  kind: zAssistantStepKind,
  label: z.string(),
  /** One sentence of prose, when the facts need explaining. */
  detail: z.string().optional(),
  status: z.enum(["running", "ok", "error", "cancelled"]),
  at: z.number().int().nonnegative(),
  durationMs: z.number().int().nonnegative().optional(),
  /** Optional tile headline, when `label` is too long for a 49px tile. */
  title: z.string().optional(),
  metrics: zAssistantStepMetrics.optional(),
  /** Groups a step under another, e.g. tool calls inside one model turn. */
  parentId: z.string().optional(),
});

export const zAssistantSource = z.object({
  ref: z.string().min(1),
  title: z.string().min(1),
  messageID: z.string().min(1).optional(),
  createdAt: z.number().int().nonnegative().optional(),
  role: zMessageRole.optional(),
  snippet: z.string().optional(),
});

export const zAssistantTurn = z.object({
  id: z.string().min(1),
  threadId: z.string().min(1),
  role: zAssistantRole,
  text: z.string(),
  createdAt: z.number().int().nonnegative(),
  runId: z.string().optional(),
  model: z.string().optional(),
  /** Set when the run ended without an answer. */
  error: z.string().optional(),
  action: zAssistantAction.optional(),
  context: zAssistantContext.optional(),
  /** Messages the answer used, for clickable transcript references. */
  sources: z.array(zAssistantSource).max(8).optional(),
  /** Hub facts: what the run read, which model answered, and any tool it fired. */
  activity: z
    .array(zAssistantStep)
    .max(MAX_ASSISTANT_ACTIVITY_STEPS)
    .optional(),
  usage: z
    .object({
      promptTokens: z.number().int().nonnegative(),
      completionTokens: z.number().int().nonnegative(),
    })
    .optional(),
});

export const zAssistantThreadDetail = z.object({
  thread: zAssistantThread,
  turns: z.array(zAssistantTurn),
});

export const zAssistantRunState = z.enum([
  "running",
  "done",
  "error",
  "stopped",
  "awaiting-confirm",
]);

export const zAssistantRun = z.object({
  id: z.string().min(1),
  threadId: z.string().min(1),
  state: zAssistantRunState,
  startedAt: z.number().int().nonnegative(),
  finishedAt: z.number().int().nonnegative().optional(),
  model: z.string().optional(),
  error: z.string().optional(),
});

/**
 * The run event stream. `delta` carries text as it arrives; exactly one of
 * `done` or `error` terminates the stream.
 */
export const zAssistantEvent = z.discriminatedUnion("type", [
  z.object({ type: z.literal("delta"), text: z.string() }),
  z.object({ type: z.literal("step"), step: zAssistantStep }),
  z.object({ type: z.literal("done"), run: zAssistantRun, turn: zAssistantTurn }),
  z.object({
    type: z.literal("action"),
    run: zAssistantRun,
    turn: zAssistantTurn,
  }),
  z.object({
    type: z.literal("error"),
    run: zAssistantRun,
    message: z.string(),
  }),
]);

export const zAssistantStatus = z.object({
  enabled: z.boolean(),
  model: z.string(),
  /** Writes are opt-in and always require an in-thread confirmation. */
  readOnly: z.boolean(),
  canWrite: z.boolean(),
  maxContextMessages: z.number().int().nonnegative(),
});

export const zAssistantActionDecision = z.object({
  decision: z.enum(["confirm", "cancel"]),
  /** `send`/`handoff`: a human edit of the proposed text. */
  text: z.string().trim().min(1).max(4_000).optional(),
  /** `handoff` only: a human edit of the optional reason. */
  reason: z.string().trim().max(500).optional(),
  /** `handoff` only: a human edit of the compact evidence reference. */
  evidence: z.string().trim().max(500).optional(),
  /** `create` only: a human edit of the session title. */
  title: z.string().trim().min(1).max(200).optional(),
  /** `create` only: a human edit of the optional first prompt. */
  prompt: z.string().max(4_000).optional(),
});

export const zAssistantThreadUpdate = z.object({
  model: z.string().trim().min(1).max(200).nullable(),
});

export const zAssistantModels = z.object({
  data: z.array(z.string()),
  current: z.string(),
  baseUrl: z.string(),
});

export const zAssistantThreadInput = z.object({
  scope: zAssistantScope,
  title: z.string().trim().min(1).max(120).optional(),
});

export const zAssistantThreadPage = z.object({
  data: z.array(zAssistantThread),
});

export const zAssistantMessageInput = z.object({
  text: z.string().trim().min(1).max(4_000),
  /** Optional client key so a retried POST does not start two runs. */
  idempotencyKey: z.string().trim().min(1).max(120).optional(),
});

export const zAssistantRunAccepted = z.object({
  run: zAssistantRun,
  thread: zAssistantThread,
  turn: zAssistantTurn,
});

export type AssistantScope = z.infer<typeof zAssistantScope>;
export type AssistantThread = z.infer<typeof zAssistantThread>;
export type AssistantRole = z.infer<typeof zAssistantRole>;
export type AssistantTurn = z.infer<typeof zAssistantTurn>;
export type AssistantThreadDetail = z.infer<typeof zAssistantThreadDetail>;
export type AssistantRunState = z.infer<typeof zAssistantRunState>;
export type AssistantActionKind = z.infer<typeof zAssistantActionKind>;
export type AssistantSource = z.infer<typeof zAssistantSource>;
export type AssistantAnswer = z.infer<typeof zAssistantAnswer>;
export type AssistantStep = z.infer<typeof zAssistantStep>;
export type AssistantStepMetrics = z.infer<typeof zAssistantStepMetrics>;
export type AssistantStepStatus = AssistantStep["status"];
export type AssistantStepKind = z.infer<typeof zAssistantStepKind>;
export type AssistantModels = z.infer<typeof zAssistantModels>;
export type AssistantQuestion = z.infer<typeof zAssistantQuestion>;
export type AssistantContext = z.infer<typeof zAssistantContext>;
export type AssistantActionStatus = z.infer<typeof zAssistantActionStatus>;
export type AssistantAction = z.infer<typeof zAssistantAction>;
export type AssistantActionDecision = z.infer<
  typeof zAssistantActionDecision
>;
export type AssistantRun = z.infer<typeof zAssistantRun>;
export type AssistantEvent = z.infer<typeof zAssistantEvent>;
export type AssistantStatus = z.infer<typeof zAssistantStatus>;
export type AssistantThreadInput = z.infer<typeof zAssistantThreadInput>;
export type AssistantThreadPage = z.infer<typeof zAssistantThreadPage>;
export type AssistantMessageInput = z.infer<typeof zAssistantMessageInput>;
export type AssistantRunAccepted = z.infer<typeof zAssistantRunAccepted>;
