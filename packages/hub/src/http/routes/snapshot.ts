import type { Hono } from "hono";
import type {
  AttentionPage,
  AutomationApprovalPage,
  Snapshot,
} from "@amoshydra/oktoso-contracts";
import type { EventBus } from "../../services/event-bus";
import type { ProviderRegistry } from "../../services/provider-registry";
import type { AttentionService } from "../../services/attention-service";
import type { AutomationService } from "../../services/automation-service";
import type { AssistantService } from "../../services/assistant-service";
import type { HandoffService } from "../../services/handoff-service";
import type { AssistantSettingsService } from "../../services/assistant-settings";
import type { AuthScope } from "../../auth/profiles";
import type { StateStore } from "@amoshydra/oktoso-storage";
import type { AppEnv } from "../types";
import { VERSION } from "../../version";

interface SnapshotDeps {
  startedAt: number;
  eventBus: EventBus;
  registry: ProviderRegistry;
  store: StateStore;
  attention: AttentionService;
  settings: AssistantSettingsService;
  automation?: AutomationService;
  assistant?: AssistantService;
  handoffs?: HandoffService;
}

/**
 * Combined boot payload so a high-latency client does not pay five round trips
 * for health, providers, diagnostics, attention, and approvals.
 */
export function registerSnapshotRoute(
  app: Hono<AppEnv>,
  deps: SnapshotDeps,
): void {
  app.get("/api/v1/snapshot", async (c) => {
    c.header("Cache-Control", "no-store");
    const identity = c.get("auth");
    const allowed = (scope: AuthScope) =>
      !identity ||
      identity.kind === "owner" ||
      identity.scopes.includes(scope);

    const now = Date.now();
    const uptimeMs = Math.max(0, now - deps.startedAt);
    const attentionPromise = allowed("attention.read")
      ? deps.attention.list().catch(() => undefined)
      : Promise.resolve(undefined);
    const attention = await attentionPromise;

    const snapshot: Snapshot = {
      version: VERSION,
      auth:
        !identity || identity.kind === "owner"
          ? { kind: "owner", profile: "owner" }
          : {
              kind: "session",
              profile: identity.profile,
              scopes: identity.scopes,
              expiresAt: identity.expiresAt,
            },
      health: {
        ok: true,
        version: VERSION,
        pid: process.pid,
        uptimeMs,
        startedAt: deps.startedAt,
        eventSeq: deps.eventBus.lastSeq,
      },
      ...(allowed("providers.read")
        ? { providers: deps.registry.list() }
        : {}),
      ...(allowed("settings.read")
        ? {
            diagnostics: {
              version: VERSION,
              node: process.version,
              uptimeMs,
              startedAt: deps.startedAt,
              providers: deps.registry.diagnostics().map((provider) => ({
                id: provider.id,
                type: provider.type,
                status: provider.status,
                ...(provider.lastCheckedAt
                  ? { lastCheckedAt: provider.lastCheckedAt }
                  : {}),
                ...(provider.lastError
                  ? { lastError: provider.lastError }
                  : {}),
              })),
              events: {
                lastSeq: deps.eventBus.lastSeq,
                bufferSize: deps.eventBus.bufferLength,
                subscribers: deps.eventBus.subscriberCount,
              },
              storage: { kind: deps.store.kind },
            },
            assistantSettings: deps.settings.view(),
            ...(deps.assistant
              ? { assistantStatus: deps.assistant.status() }
              : {}),
          }
        : {}),
      ...(attention ? { attention: attention as AttentionPage } : {}),
      ...(allowed("automation.read") && deps.automation
        ? {
            approvals: {
              data: deps.automation.approvals(),
            } satisfies AutomationApprovalPage,
          }
        : {}),
      ...(allowed("handoffs") && deps.handoffs
        ? { handoffs: { data: deps.handoffs.list({ status: "pending" }) } }
        : {}),
    };
    return c.json(snapshot);
  });
}
