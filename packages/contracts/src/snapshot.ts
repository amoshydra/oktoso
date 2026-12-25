import { z } from "zod";
import { zProvider } from "./common";
import { zDiagnostics, zHealth, zAuthCheck } from "./health";
import { zAttentionPage } from "./attention";
import { zAutomationApprovalPage } from "./automation";
import { zHandoffPage } from "./handoffs";
import { zAssistantView } from "./settings";
import { zAssistantStatus } from "./assistant";
import { zSession } from "./sessions";
import { zMessagePage } from "./messages";

/** Everything a client needs on boot, in one compressed response. */
export const zSnapshot = z.object({
  version: z.string(),
  auth: zAuthCheck.shape.auth,
  health: zHealth,
  providers: z.array(zProvider).optional(),
  diagnostics: zDiagnostics.optional(),
  attention: zAttentionPage.optional(),
  approvals: zAutomationApprovalPage.optional(),
  /** Pending relay proposals waiting for the owner's decision. */
  handoffs: zHandoffPage.optional(),
  assistantSettings: zAssistantView.optional(),
  assistantStatus: zAssistantStatus.optional(),
});

export const zSessionThread = z.object({
  session: zSession,
  messages: zMessagePage,
});

export type Snapshot = z.infer<typeof zSnapshot>;
export type SessionThread = z.infer<typeof zSessionThread>;
