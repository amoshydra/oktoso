import type {
  Attention,
  AttentionAction,
  Handoff,
} from "@amoshydra/oktoso-contracts";
import {
  clampLine,
  plainTextForGlass,
  wrapText,
} from "@amoshydra/oktoso-wearable-core";

const RELAY_ID_PREFIX = "relay:";

export interface RelayAttentionPayload {
  relay: true;
  handoffID: string;
  targetTitle: string;
  sourceTitle: string;
  targetRef: string;
  reason?: string;
  evidence?: string;
}

export type RelayAction = "send" | "read" | "cancel";

/**
 * A pending relay proposal becomes a blocking approval row on the glass. It
 * uses the existing approval glyph and action screen; the payload marker keeps
 * API dispatch separate from automation approvals and provider attention.
 */
export function relayAttention(handoff: Handoff): Attention {
  const message =
    plainTextForGlass(handoff.message).trim() || handoff.message.trim();
  const actions: AttentionAction[] = [
    { id: "send_relay", label: "Send relay", style: "primary" },
  ];
  if (
    wrapText(message, 54, 1000).length > 2 ||
    Boolean(handoff.reason?.trim()) ||
    Boolean(handoff.evidence?.trim())
  ) {
    actions.push({ id: "read_relay", label: "Read relay…", style: "default" });
  }
  actions.push({ id: "cancel_relay", label: "Cancel", style: "danger" });
  return {
    id: `${RELAY_ID_PREFIX}${handoff.id}`,
    sessionRef: handoff.sourceRef,
    type: "approval",
    priority: "blocking",
    title: `Relay to ${handoff.targetTitle}`,
    summary: message,
    createdAt: handoff.createdAt,
    actions,
    payload: {
      relay: true,
      handoffID: handoff.id,
      targetTitle: handoff.targetTitle,
      sourceTitle: handoff.sourceTitle,
      targetRef: handoff.targetRef,
      ...(handoff.reason?.trim() ? { reason: handoff.reason.trim() } : {}),
      ...(handoff.evidence?.trim()
        ? { evidence: handoff.evidence.trim() }
        : {}),
    } satisfies RelayAttentionPayload,
  };
}

export function relayPayload(
  item: Attention,
): RelayAttentionPayload | undefined {
  const payload = item.payload;
  if (!payload || typeof payload !== "object") return undefined;
  const value = payload as Partial<RelayAttentionPayload>;
  if (value.relay !== true) return undefined;
  if (typeof value.handoffID !== "string" || !value.handoffID) return undefined;
  return value as RelayAttentionPayload;
}

export function isRelayAttention(item: Attention): boolean {
  return relayPayload(item) !== undefined;
}

export function relayHandoffID(item: Attention): string | undefined {
  return relayPayload(item)?.handoffID;
}

export function relayAction(actionID: string): RelayAction {
  if (actionID === "read_relay") return "read";
  if (actionID === "cancel_relay") return "cancel";
  return "send";
}

export function relayReaderHeader(item: Attention): string {
  const target = relayPayload(item)?.targetTitle ?? item.title;
  return clampLine(`RELAY · ${target}`, 40);
}

/** Full review text behind `Read relay…`, including optional why/evidence. */
export function relayReaderText(item: Attention): string {
  const payload = relayPayload(item);
  const parts: string[] = [];
  if (payload?.sourceTitle && payload.targetTitle) {
    parts.push(`From ${payload.sourceTitle} to ${payload.targetTitle}`);
  }
  parts.push(item.summary);
  if (payload?.reason) parts.push(`Why: ${payload.reason}`);
  if (payload?.evidence) parts.push(`Evidence: ${payload.evidence}`);
  return parts.join("\n\n");
}
