import { z } from "zod";
import { zCursor, zProviderID } from "./common";
import { zAttentionSummary } from "./attention";

export const zSessionStatus = z.enum(["running", "idle", "error", "offline"]);

/**
 * Whether the session's working directory still resolves through the provider.
 * `directories` is present for a missing checkout and lists the destinations a
 * move may offer, recommended first.
 */
export const zSessionWorkspace = z.object({
  state: z.enum(["attached", "missing", "archived"]),
  directories: z.array(z.string()).optional(),
  /** Hub-owned timestamp for an archived session. */
  archivedAt: z.number().int().nonnegative().optional(),
  /** The directory the session had before it was archived. */
  lastDirectory: z.string().optional(),
});

export const zTokenUsage = z.object({
  input: z.number().int().nonnegative().optional(),
  output: z.number().int().nonnegative().optional(),
  total: z.number().int().nonnegative().optional(),
});

export const zSession = z.object({
  ref: z.string(),
  providerID: zProviderID,
  nativeID: z.string(),
  title: z.string(),
  /** Provider-native surface that owns the conversation (api_server, telegram, cron, ...). */
  origin: z.string().optional(),
  /** True when another surface owns the session, so the hub cannot write to it. */
  readOnly: z.boolean().optional(),
  project: z.string().optional(),
  directory: z.string().optional(),
  parentRef: z.string().optional(),
  /** The session this one was forked from, when the provider models forks separately. */
  forkRef: z.string().optional(),
  agent: z.string().optional(),
  model: z.string().optional(),
  status: zSessionStatus,
  /**
   * Hub-derived: direct subagents running that upgraded this row to running
   * while its own run was not active. Absent when the row runs itself.
   */
  runningSubagents: z.number().int().nonnegative().optional(),
  workspace: zSessionWorkspace.optional(),
  /** Hub-owned: hidden from session lists while the provider session stays. */
  archived: z.boolean().optional(),
  archivedAt: z.number().int().nonnegative().optional(),
  unread: z.boolean(),
  updatedAt: z.number().int(),
  createdAt: z.number().int(),
  cost: z.number().optional(),
  tokens: zTokenUsage.optional(),
  attention: zAttentionSummary.optional(),
  nativeUrl: z.string().optional(),
});

/**
 * One session in a lineage tree. `depth` counts from the root, the current
 * session is flagged, and `parentRef` and `forkRef` mirror the provider's
 * subagent and fork edges.
 */
export const zSessionLineageNode = z.object({
  ref: z.string(),
  title: z.string(),
  parentRef: z.string().optional(),
  forkRef: z.string().optional(),
  providerID: zProviderID,
  project: z.string().optional(),
  status: zSessionStatus,
  createdAt: z.number().int(),
  updatedAt: z.number().int(),
  depth: z.number().int().nonnegative(),
  current: z.boolean(),
});

export const zSessionLineage = z.object({
  root: z.string(),
  current: z.string(),
  nodes: z.array(zSessionLineageNode),
  /** True when a cap cut the tree; the provider may know more edges. */
  truncated: z.boolean(),
});

export const zSessionWarning = z.object({
  providerID: z.string(),
  message: z.string(),
});

export const zSessionPage = z.object({
  data: z.array(zSession),
  cursor: zCursor,
  /** Providers that could not answer a search; the page is partial. */
  warnings: z.array(zSessionWarning).optional(),
});

export const zSessionListQuery = z.object({
  provider: z.string().optional(),
  project: z.string().optional(),
  scope: z.enum(["all", "root"]).optional(),
  status: zSessionStatus.optional(),
  q: z.string().optional(),
  /** Include hub-archived sessions; they are hidden by default. */
  includeArchived: z
    .union([z.boolean(), z.enum(["true", "false", "1", "0"])])
    .transform((value) => value === true || value === "true" || value === "1")
    .optional(),
  cursor: z.string().optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
});

export const zCreateSessionInput = z.object({
  providerID: zProviderID,
  title: z.string().min(1),
  directory: z.string().optional(),
  agent: z.string().optional(),
  model: z.string().optional(),
  /**
   * Sent as the first user message once the session exists. The hub creates the
   * session first, so a send failure leaves a real session behind and reports
   * its ref in the error details.
   */
  text: z
    .string()
    .optional()
    .describe("First user message, sent after the session is created"),
});

export const zSessionSelectionInput = z.object({
  model: z.string().min(1).optional(),
  agent: z.string().min(1).optional(),
});

export const zSessionRenameInput = z.object({
  title: z.string().trim().min(1).max(200),
});

/** Patch a session. Title renames at the provider; archived is hub-owned. */
export const zSessionUpdateInput = z
  .object({
    title: z.string().trim().min(1).max(200).optional(),
    archived: z.boolean().optional(),
  })
  .refine((value) => value.title !== undefined || value.archived !== undefined, {
    message: "A title or archived flag is required",
  });

export const zSessionMoveInput = z.object({
  directory: z
    .string()
    .trim()
    .min(1)
    .max(4_096)
    .refine((value) => value.startsWith("/"), {
      message: "Directory must be absolute",
    }),
});

export type SessionStatus = z.infer<typeof zSessionStatus>;
export type SessionWorkspace = z.infer<typeof zSessionWorkspace>;
export type TokenUsage = z.infer<typeof zTokenUsage>;
export type Session = z.infer<typeof zSession>;
export type SessionPage = z.infer<typeof zSessionPage>;
export type SessionWarning = z.infer<typeof zSessionWarning>;
export type SessionLineageNode = z.infer<typeof zSessionLineageNode>;
export type SessionLineage = z.infer<typeof zSessionLineage>;
export type SessionListQuery = z.infer<typeof zSessionListQuery>;
export type CreateSessionInput = z.infer<typeof zCreateSessionInput>;
export type SessionSelectionInput = z.infer<typeof zSessionSelectionInput>;
export type SessionRenameInput = z.infer<typeof zSessionRenameInput>;
export type SessionUpdateInput = z.infer<typeof zSessionUpdateInput>;
export type SessionMoveInput = z.infer<typeof zSessionMoveInput>;
