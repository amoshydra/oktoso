import type { Hono } from "hono";
import type { QuestionService } from "../../services/question-service";
import type { AppEnv } from "../types";
import { badRequest, notFound } from "../../domain/errors";

const MAX_SUMMARY_REFS = 10;

function summaryRefs(values: string[] | undefined): string[] {
  const refs = (values ?? [])
    .flatMap((value) => value.split(","))
    .map((value) => value.trim())
    .filter(Boolean);
  return [...new Set(refs)];
}

export function registerQuestionRoutes(
  app: Hono<AppEnv>,
  questions: QuestionService,
): void {
  app.get("/api/v1/questions", async (c) => {
    const refs = summaryRefs(c.req.queries("ref"));
    if (refs.length === 0) {
      throw badRequest("At least one session ref is required");
    }
    if (refs.length > MAX_SUMMARY_REFS) {
      throw badRequest(`At most ${MAX_SUMMARY_REFS} session refs are allowed`);
    }
    if (refs.some((ref) => ref.length > 256)) {
      throw badRequest("Session ref is too long");
    }
    return c.json(await questions.summaries(refs));
  });

  app.get("/api/v1/sessions/:ref/question", async (c) => {
    const ref = c.req.param("ref");
    if (!ref) throw notFound("Session not found");
    return c.json({ data: await questions.get(ref) });
  });
}
