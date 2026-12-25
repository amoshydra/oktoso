import type { Hono } from "hono";
import {
  zHandoffCreate,
  zHandoffDecision,
  zHandoffPolicy,
  zHandoffReply,
  zHandoffScanInput,
  zHandoffStatus,
  zHandoffUpdate,
} from "@amoshydra/oktoso-contracts";
import { badRequest, notFound } from "../../domain/errors";
import type { HandoffService } from "../../services/handoff-service";
import type { AppEnv } from "../types";

export function registerHandoffRoutes(
  app: Hono<AppEnv>,
  handoffs: HandoffService,
): void {
  app.get("/api/v1/handoffs", (c) => {
    const sourceRef = c.req.query("sourceRef")?.trim();
    const targetRef = c.req.query("targetRef")?.trim();
    const threadId = c.req.query("threadId")?.trim();
    const parsedStatus = zHandoffStatus.optional().safeParse(
      c.req.query("status") || undefined,
    );
    if (!parsedStatus.success) {
      throw badRequest("Invalid handoff status");
    }
    return c.json({
      data: handoffs.list({
        ...(sourceRef ? { sourceRef } : {}),
        ...(targetRef ? { targetRef } : {}),
        ...(threadId ? { threadId } : {}),
        ...(parsedStatus.data ? { status: parsedStatus.data } : {}),
      }),
    });
  });

  app.get("/api/v1/settings/handoffs", (c) =>
    c.json({ data: handoffs.policyView() }),
  );

  app.put("/api/v1/settings/handoffs", async (c) => {
    const body = await c.req.json().catch(() => undefined);
    const parsed = zHandoffPolicy.safeParse(body);
    if (!parsed.success) {
      throw badRequest("Invalid handoff policy", {
        issues: parsed.error.issues,
      });
    }
    return c.json({ data: await handoffs.updatePolicy(parsed.data) });
  });

  app.post("/api/v1/handoffs", async (c) => {
    const body = await c.req.json().catch(() => undefined);
    const parsed = zHandoffCreate.safeParse(body);
    if (!parsed.success) {
      throw badRequest("Invalid handoff input", {
        issues: parsed.error.issues,
      });
    }
    return c.json({ data: await handoffs.propose(parsed.data) }, 201);
  });

  app.post("/api/v1/handoffs/scan", async (c) => {
    const body = await c.req.json().catch(() => undefined);
    const parsed = zHandoffScanInput.safeParse(body ?? {});
    if (!parsed.success) {
      throw badRequest("Invalid handoff scan input", {
        issues: parsed.error.issues,
      });
    }
    return c.json({ data: await handoffs.scan(parsed.data.sourceRef) });
  });

  app.patch("/api/v1/handoffs/:id", async (c) => {
    const body = await c.req.json().catch(() => undefined);
    const parsed = zHandoffUpdate.safeParse(body);
    if (!parsed.success) {
      throw badRequest("Invalid handoff update", {
        issues: parsed.error.issues,
      });
    }
    const id = c.req.param("id");
    let handoff =
      parsed.data.message !== undefined
        ? await handoffs.update(id, parsed.data.message)
        : handoffs.get(id);
    if (!handoff) throw notFound("Handoff not found");
    if (parsed.data.autoApproveReplies !== undefined) {
      handoff = await handoffs.setThreadAuto(
        id,
        parsed.data.autoApproveReplies,
      );
    }
    return c.json({ data: handoff });
  });

  app.post("/api/v1/handoffs/:id/reply", async (c) => {
    const body = await c.req.json().catch(() => undefined);
    const parsed = zHandoffReply.safeParse(body);
    if (!parsed.success) {
      throw badRequest("Invalid handoff reply", {
        issues: parsed.error.issues,
      });
    }
    return c.json(
      { data: await handoffs.reply(c.req.param("id"), parsed.data) },
      201,
    );
  });

  app.post("/api/v1/handoffs/:id/approve", async (c) => {
    const body = await c.req.json().catch(() => undefined);
    const parsed = zHandoffDecision.safeParse(body ?? {});
    if (!parsed.success) {
      throw badRequest("Invalid handoff decision", {
        issues: parsed.error.issues,
      });
    }
    const handoff = await handoffs.approve(
      c.req.param("id"),
      parsed.data.message,
    );
    if (!handoff) throw notFound("Handoff not found");
    return c.json({ data: handoff });
  });

  app.post("/api/v1/handoffs/:id/receipt", async (c) => {
    return c.json({
      data: await handoffs.queueReceipt(c.req.param("id")),
    });
  });

  app.post("/api/v1/handoffs/:id/cancel", async (c) => {
    return c.json({
      data: await handoffs.cancel(c.req.param("id")),
    });
  });
}
