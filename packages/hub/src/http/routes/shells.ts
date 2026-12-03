import type { Hono } from "hono";
import {
  zShellListQuery,
  zShellOutputQuery,
  zShellStopQuery,
} from "@amoshydra/oktoso-contracts";
import type { ShellService } from "../../services/shell-service";
import type { AppEnv } from "../types";
import { badRequest } from "../../domain/errors";

export function registerShellRoutes(
  app: Hono<AppEnv>,
  shells: ShellService,
): void {
  app.get("/api/v1/shells", async (c) => {
    const parsed = zShellListQuery.safeParse(c.req.query());
    if (!parsed.success) {
      throw badRequest("Invalid shell query", {
        issues: parsed.error.issues,
      });
    }
    return c.json(await shells.list(parsed.data));
  });

  app.delete("/api/v1/shells/:id", async (c) => {
    const parsed = zShellStopQuery.safeParse(c.req.query());
    if (!parsed.success) {
      throw badRequest("Invalid shell stop query", {
        issues: parsed.error.issues,
      });
    }
    await shells.stop(c.req.param("id"), parsed.data.sessionRef);
    return c.body(null, 204);
  });

  app.get("/api/v1/shells/:id/output", async (c) => {
    const parsed = zShellOutputQuery.safeParse(c.req.query());
    if (!parsed.success) {
      throw badRequest("Invalid shell output query", {
        issues: parsed.error.issues,
      });
    }
    return c.json(await shells.output(c.req.param("id"), parsed.data));
  });
}
