import type { Hono } from "hono";
import { z } from "zod";
import {
  zBranchSwitchInput,
  zCreateSessionInput,
  zEditMessageInput,
  zForkInput,
  zGlassTranscriptQuery,
  zInboxDeliveryInput,
  zMessagesQuery,
  zReplyMode,
  zRetryInput,
  zRetryPreviewQuery,
  zSendInput,
  zSessionListQuery,
  zSessionMoveInput,
  zSessionSelectionInput,
  zSessionUpdateInput,
  type AttentionSummary,
  type Message,
  type ReplyAuditQuestion,
  type Session,
} from "@amoshydra/oktoso-contracts";
import type { AttentionService } from "../../services/attention-service";
import type { SessionService } from "../../services/session-service";
import type { QuestionService } from "../../services/question-service";
import {
  replyAuditQuestion,
  type ReplyService,
} from "../../services/reply-service";
import type { SessionActions } from "../../services/session-actions";
import { loadGlassTranscriptPage } from "../../services/glass-transcript";
import {
  exportFilename,
  exportJson,
  exportMarkdown,
} from "../../services/session-export";
import type { AppEnv } from "../types";
import { badRequest, notFound } from "../../domain/errors";

function withAttention(
  session: Session,
  summaries: Map<string, AttentionSummary>,
): Session {
  const attention = summaries.get(session.ref);
  return attention ? { ...session, attention } : session;
}

export function registerSessionRoutes(
  app: Hono<AppEnv>,
  sessions: SessionService,
  replies: ReplyService,
  actions: SessionActions,
  questions: QuestionService,
  attention: AttentionService,
): void {
  app.get("/api/v1/sessions", async (c) => {
    const parsed = zSessionListQuery.safeParse(c.req.query());
    if (!parsed.success) {
      throw badRequest("Invalid session query", {
        issues: parsed.error.issues,
      });
    }
    const page = await sessions.list(parsed.data);
    const summaries = attention.blockingSummaries();
    return c.json({
      ...page,
      data: page.data.map((session) => withAttention(session, summaries)),
    });
  });

  app.post("/api/v1/sessions", async (c) => {
    const body = await c.req.json().catch(() => undefined);
    const parsed = zCreateSessionInput.safeParse(body);
    if (!parsed.success) {
      throw badRequest("Invalid create-session input", {
        issues: parsed.error.issues,
      });
    }
    const session = await sessions.create(parsed.data);
    return c.json(session, 201);
  });

  app.get("/api/v1/sessions/:ref/export", async (c) => {
    const ref = c.req.param("ref");
    const format = c.req.query("format") === "json" ? "json" : "md";
    const session = await sessions.get(ref);

    const collected: Message[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < 20; page += 1) {
      const result = await sessions.messages(ref, {
        limit: 200,
        ...(cursor ? { cursor } : {}),
      });
      collected.push(...result.data);
      cursor = result.cursor.next ?? undefined;
      if (!cursor) break;
    }
    // Pages arrive newest-first; the export reads oldest-first.
    const messages = [...collected].reverse();
    const input = { session, messages, exportedAt: Date.now() };
    const body = format === "json" ? exportJson(input) : exportMarkdown(input);

    c.header(
      "Content-Disposition",
      `attachment; filename="${exportFilename(session, format)}"`,
    );
    return c.body(body, 200, {
      "Content-Type":
        format === "json"
          ? "application/json; charset=utf-8"
          : "text/markdown; charset=utf-8",
    });
  });

  app.get("/api/v1/sessions/:ref", async (c) => {
    const session = await sessions.get(c.req.param("ref"));
    const summary = attention.blockingSummaries().get(session.ref);
    return c.json(summary ? { ...session, attention: summary } : session);
  });

  app.patch("/api/v1/sessions/:ref", async (c) => {
    const body = await c.req.json().catch(() => undefined);
    const parsed = zSessionUpdateInput.safeParse(body);
    if (!parsed.success) {
      throw badRequest("Invalid session update input", {
        issues: parsed.error.issues,
      });
    }
    let updated =
      parsed.data.title !== undefined
        ? await sessions.rename(c.req.param("ref"), parsed.data.title)
        : undefined;
    if (parsed.data.archived !== undefined) {
      updated = await sessions.setArchived(
        c.req.param("ref"),
        parsed.data.archived,
      );
    }
    return c.json(updated ?? (await sessions.get(c.req.param("ref"))));
  });

  app.post("/api/v1/sessions/:ref/move", async (c) => {
    const body = await c.req.json().catch(() => undefined);
    const parsed = zSessionMoveInput.safeParse(body);
    if (!parsed.success) {
      throw badRequest("Invalid session move input", {
        issues: parsed.error.issues,
      });
    }
    return c.json(await sessions.move(c.req.param("ref"), parsed.data));
  });

  app.post("/api/v1/sessions/:ref/archive", async (c) => {
    return c.json(await sessions.archive(c.req.param("ref")));
  });

  app.delete("/api/v1/sessions/:ref/archive", async (c) => {
    return c.json(await sessions.unarchive(c.req.param("ref")));
  });

  app.delete("/api/v1/sessions/:ref", async (c) => {
    await sessions.delete(c.req.param("ref"));
    return c.body(null, 204);
  });

  app.get("/api/v1/sessions/:ref/reply-options", async (c) => {
    const ref = c.req.param("ref");
    const mode = zReplyMode.safeParse(c.req.query("mode") ?? "reply");
    if (!mode.success) throw badRequest("Invalid reply-option mode");
    const questionId = z
      .string()
      .min(1)
      .optional()
      .safeParse(c.req.query("questionId"));
    if (!questionId.success) {
      throw badRequest("Invalid reply-option question id");
    }
    const surface = c.req.query("surface") === "g2" ? "g2" : "web";
    let questionOverride: ReplyAuditQuestion | undefined;
    if (questionId.data !== undefined) {
      const prompt = await questions.get(ref);
      const pending = prompt?.questions.find(
        (question) => question.id === questionId.data,
      );
      if (!pending) {
        throw badRequest("Unknown question id for the pending prompt");
      }
      questionOverride = replyAuditQuestion(pending);
    }
    return c.json(
      await replies.list(ref, mode.data, surface, questionOverride),
    );
  });

  app.get("/api/v1/sessions/:ref/lineage", async (c) =>
    c.json({ data: await sessions.lineage(c.req.param("ref")) }),
  );

  app.get("/api/v1/sessions/:ref/branches", async (c) => {
    const ref = c.req.param("ref");
    return c.json({ data: await sessions.listBranches(ref) });
  });

  app.post("/api/v1/sessions/:ref/branches", async (c) => {
    const body = await c.req.json().catch(() => undefined);
    const parsed = zBranchSwitchInput.safeParse(body);
    if (!parsed.success) {
      throw badRequest("Invalid branch switch input", {
        issues: parsed.error.issues,
      });
    }
    const ref = c.req.param("ref");
    await sessions.switchBranch(ref, parsed.data.siblingId);
    return c.json({ accepted: true });
  });

  app.get("/api/v1/sessions/:ref/retry/preview", async (c) => {
    const parsed = zRetryPreviewQuery.safeParse(c.req.query());
    if (!parsed.success) {
      throw badRequest("Invalid retry preview query", {
        issues: parsed.error.issues,
      });
    }
    const preview = await sessions.retryPreview(
      c.req.param("ref"),
      parsed.data.messageId,
    );
    return c.json(preview);
  });

  app.post("/api/v1/sessions/:ref/retry", async (c) => {
    const body = await c.req.json().catch(() => undefined);
    const parsed = zRetryInput.safeParse(body);
    if (!parsed.success) {
      throw badRequest("Invalid retry input", { issues: parsed.error.issues });
    }
    const result = await sessions.retryMessage(
      c.req.param("ref"),
      parsed.data.messageId,
    );
    return c.json(result, 202);
  });

  app.post("/api/v1/sessions/:ref/edit", async (c) => {
    const body = await c.req.json().catch(() => undefined);
    const parsed = zEditMessageInput.safeParse(body);
    if (!parsed.success) {
      throw badRequest("Invalid edit input", { issues: parsed.error.issues });
    }
    const result = await sessions.editMessage(
      c.req.param("ref"),
      parsed.data,
    );
    return c.json(result, 202);
  });

  app.get("/api/v1/sessions/:ref/history", async (c) => {
    return c.json(await sessions.history(c.req.param("ref")));
  });

  app.post("/api/v1/sessions/:ref/history/undo", async (c) => {
    return c.json(await sessions.undoLastTurn(c.req.param("ref")));
  });

  app.post("/api/v1/sessions/:ref/history/redo", async (c) => {
    return c.json(await sessions.redoLastTurn(c.req.param("ref")));
  });

  app.post("/api/v1/sessions/:ref/history/restore-files", async (c) => {
    return c.json(await sessions.restoreHistoryFiles(c.req.param("ref")));
  });

  app.get("/api/v1/sessions/:ref/inbox", async (c) => {
    return c.json({ data: await sessions.listInbox(c.req.param("ref")) });
  });

  app.patch("/api/v1/sessions/:ref/inbox/:itemId", async (c) => {
    const body = await c.req.json().catch(() => undefined);
    const parsed = zInboxDeliveryInput.safeParse(body);
    if (!parsed.success) {
      throw badRequest("Invalid inbox delivery", { issues: parsed.error.issues });
    }
    await sessions.updateInbox(
      c.req.param("ref"),
      c.req.param("itemId"),
      parsed.data.delivery,
    );
    return c.body(null, 204);
  });

  app.delete("/api/v1/sessions/:ref/inbox/:itemId", async (c) => {
    await sessions.deleteInbox(c.req.param("ref"), c.req.param("itemId"));
    return c.body(null, 204);
  });

  app.post("/api/v1/sessions/:ref/fork", async (c) => {
    const body = await c.req.json().catch(() => undefined);
    const parsed = zForkInput.safeParse(body ?? {});
    if (!parsed.success) {
      throw badRequest("Invalid fork input", { issues: parsed.error.issues });
    }
    const session = await sessions.fork(c.req.param("ref"), parsed.data);
    return c.json({ data: session });
  });

  app.get("/api/v1/sessions/:ref/glass-transcript", async (c) => {
    const parsed = zGlassTranscriptQuery.safeParse(c.req.query());
    if (!parsed.success) {
      throw badRequest("Invalid glass transcript query", {
        issues: parsed.error.issues,
      });
    }
    const ref = c.req.param("ref");
    return c.json(
      await loadGlassTranscriptPage(
        (query, signal) =>
          sessions.messages(ref, query, {
            signal,
            recordTranscript: false,
          }),
        {
          ...(parsed.data.cursor ? { cursor: parsed.data.cursor } : {}),
          signal: c.req.raw.signal,
        },
      ),
    );
  });

  app.get("/api/v1/sessions/:ref/messages", async (c) => {
    const parsed = zMessagesQuery.safeParse(c.req.query());
    if (!parsed.success) {
      throw badRequest("Invalid message query", {
        issues: parsed.error.issues,
      });
    }
    if (parsed.data.after && parsed.data.cursor) {
      throw badRequest("after and cursor cannot be combined");
    }
    return c.json(await sessions.messages(c.req.param("ref"), parsed.data));
  });

  app.get("/api/v1/sessions/:ref/thread", async (c) => {
    const parsed = zMessagesQuery.safeParse(c.req.query());
    if (!parsed.success) {
      throw badRequest("Invalid message query", {
        issues: parsed.error.issues,
      });
    }
    if (parsed.data.after && parsed.data.cursor) {
      throw badRequest("after and cursor cannot be combined");
    }
    const ref = c.req.param("ref");
    const [session, messages] = await Promise.all([
      sessions.get(ref),
      sessions.messages(ref, parsed.data),
    ]);
    return c.json({ session, messages });
  });

  app.post("/api/v1/sessions/:ref/messages", async (c) => {
    const body = await c.req.json().catch(() => undefined);
    const parsed = zSendInput.safeParse(body);
    if (!parsed.success) {
      throw badRequest("Invalid message input", {
        issues: parsed.error.issues,
      });
    }
    const ref = c.req.param("ref");
    const idempotencyKey = c.req.header("Idempotency-Key")?.trim();
    const result = await actions.send(ref, parsed.data, idempotencyKey);
    return c.json(result, 202);
  });

  app.post("/api/v1/sessions/:ref/selection", async (c) => {
    const ref = c.req.param("ref");
    if (!ref) throw notFound("Session not found");
    const body = await c.req.json().catch(() => undefined);
    const parsed = zSessionSelectionInput.safeParse(body);
    if (!parsed.success) {
      throw badRequest("Invalid session selection", {
        issues: parsed.error.issues,
      });
    }
    if (!parsed.data.model && !parsed.data.agent) {
      throw badRequest("A model or agent is required");
    }
    return c.json(await sessions.setSessionOptions(ref, parsed.data));
  });

  app.post("/api/v1/sessions/:ref/compact", async (c) => {
    await sessions.compact(c.req.param("ref"));
    return c.body(null, 204);
  });

  app.post("/api/v1/sessions/:ref/interrupt", async (c) => {
    await sessions.interrupt(c.req.param("ref"));
    return c.body(null, 204);
  });

  app.post("/api/v1/sessions/:ref/read", async (c) => {
    const ref = c.req.param("ref");
    if (!ref) throw notFound("Session not found");
    await sessions.markRead(ref);
    attention.invalidate();
    return c.body(null, 204);
  });

  app.get("/api/v1/providers/:providerID/options", async (c) => {
    return c.json(await sessions.options(c.req.param("providerID")));
  });
}
