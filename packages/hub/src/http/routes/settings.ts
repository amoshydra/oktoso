import type { Hono } from "hono";
import {
  zAssistantAgentTestInput,
  zAssistantG2ReplyInput,
  zAssistantInput,
} from "@amoshydra/oktoso-contracts";
import type { AssistantSettingsService } from "../../services/assistant-settings";
import type { AppEnv } from "../types";
import { badRequest } from "../../domain/errors";

export function registerSettingsRoutes(
  app: Hono<AppEnv>,
  settings: AssistantSettingsService,
): void {
  app.get("/api/v1/settings/assistant", (c) =>
    c.json({ data: settings.view() }),
  );

  // The Even G2 webview can update only its own reply-suggestion config.
  app.put("/api/v1/settings/assistant/reply-g2", async (c) => {
    const body = await c.req.json().catch(() => undefined);
    const parsed = zAssistantG2ReplyInput.safeParse(body);
    if (!parsed.success) {
      throw badRequest("Invalid Even G2 reply settings", {
        issues: parsed.error.issues,
      });
    }
    return c.json({
      data: await settings.update({ g2Reply: parsed.data.g2Reply }),
    });
  });

  app.put("/api/v1/settings/assistant", async (c) => {
    const body = await c.req.json().catch(() => undefined);
    const parsed = zAssistantInput.safeParse(body);
    if (!parsed.success) {
      throw badRequest("Invalid assistant settings", {
        issues: parsed.error.issues,
      });
    }
    return c.json({ data: await settings.update(parsed.data) });
  });

  app.post("/api/v1/settings/assistant/agent/test", async (c) => {
    const body = await c.req.json().catch(() => undefined);
    const parsed = zAssistantAgentTestInput.safeParse(body);
    if (!parsed.success) {
      throw badRequest("Invalid endpoint test", { issues: parsed.error.issues });
    }
    return c.json({ data: await settings.testAgent(parsed.data) });
  });

  app.get("/api/v1/settings/assistant/:target/models", async (c) => {
    const target = parseTarget(c.req.param("target"));
    try {
      return c.json({ data: await settings.listModels(target) });
    } catch (error) {
      throw badRequest(
        error instanceof Error ? error.message : "Unable to reach the endpoint",
      );
    }
  });
}

function parseTarget(
  value: string,
):
  | "agent"
  | "reply"
  | "reply-g2"
  | "transcription"
  | "speech-formatter"
  | "speech" {
  if (
    value === "agent" ||
    value === "reply" ||
    value === "reply-g2" ||
    value === "transcription" ||
    value === "speech-formatter" ||
    value === "speech"
  ) {
    return value;
  }
  throw badRequest("Unknown assistant settings target");
}
