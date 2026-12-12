import { z } from "zod";

/**
 * A provider run the hub must still be able to address after a restart.
 *
 * Only identity and revision live here. Message bodies stay in the provider.
 * Hermes has no run-list endpoint, so without this record a run blocked on an
 * approval disappears from attention when the hub restarts.
 */
export const zProviderRun = z.object({
  runID: z.string().min(1),
  sessionRef: z.string().min(1),
  status: z.enum(["running", "error", "idle"]).optional(),
  startedAt: z.number().int().nonnegative().optional(),
  updatedAt: z.number().int().nonnegative().optional(),
});

export type ProviderRunRecord = z.infer<typeof zProviderRun>;
