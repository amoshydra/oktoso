import { z } from "zod";

export const zFileMatchSource = z.enum(["artifact", "search"]);

export const zFileMatchOperation = z.enum(["read", "write", "edit"]);

/** One candidate returned by short file mention resolution. */
export const zFileMatch = z.object({
  /** Path accepted by the session file and preview routes. */
  path: z.string().min(1),
  source: zFileMatchSource,
  operation: zFileMatchOperation.optional(),
});

export const zFileResolution = z.discriminatedUnion("status", [
  z.object({
    status: z.literal("resolved"),
    path: z.string().min(1),
    source: zFileMatchSource,
  }),
  z.object({
    status: z.literal("ambiguous"),
    candidates: z.array(zFileMatch),
    truncated: z.boolean().optional(),
  }),
  z.object({
    status: z.literal("not_found"),
  }),
]);

export type FileMatchSource = z.infer<typeof zFileMatchSource>;
export type FileMatchOperation = z.infer<typeof zFileMatchOperation>;
export type FileMatch = z.infer<typeof zFileMatch>;
export type FileResolution = z.infer<typeof zFileResolution>;
