import type {
  Attention,
  AutomationApproval,
  Handoff,
} from "@amoshydra/oktoso-contracts";

const PRIORITY_RANK: Record<Attention["priority"], number> = {
  blocking: 0,
  high: 1,
  normal: 2,
};

/** Present a pending automation approval as an attention item. */
export function approvalAttention(approval: AutomationApproval): Attention {
  return {
    id: approval.id,
    sessionRef: approval.sessionRef,
    type: "approval",
    priority: "blocking",
    title: approval.title,
    summary: approval.summary,
    createdAt: approval.createdAt,
    actions: [
      { id: "approve_once", label: "Approve", style: "primary" },
      { id: "deny", label: "Deny", style: "danger" },
    ],
    payload: { watcherID: approval.watcherID, reason: approval.reason },
  };
}

/** Present a pending relay proposal as an attention card. */
export function relayAttention(handoff: Handoff): Attention {
  return {
    id: `relay:${handoff.id}`,
    sessionRef: handoff.sourceRef,
    type: "approval",
    priority: "blocking",
    title: `Relay to ${handoff.targetTitle}`,
    summary: handoff.message.trim(),
    createdAt: handoff.createdAt,
    actions: [
      { id: "send_relay", label: "Send relay", style: "primary" },
      { id: "cancel_relay", label: "Cancel", style: "danger" },
    ],
    payload: {
      relay: true,
      handoffID: handoff.id,
      sourceTitle: handoff.sourceTitle,
      targetTitle: handoff.targetTitle,
      targetRef: handoff.targetRef,
      ...(handoff.reason ? { reason: handoff.reason } : {}),
      ...(handoff.evidence ? { evidence: handoff.evidence } : {}),
    },
  };
}

export function isRelayAttention(item: Attention): boolean {
  const payload = item.payload;
  if (!payload || typeof payload !== "object") return false;
  const value = payload as { relay?: unknown; handoffID?: unknown };
  return value.relay === true && typeof value.handoffID === "string";
}

export function relayHandoffID(item: Attention): string | undefined {
  const payload = item.payload;
  if (!payload || typeof payload !== "object") return undefined;
  const value = (payload as { handoffID?: unknown }).handoffID;
  return typeof value === "string" && value ? value : undefined;
}

/** One detail line for a relay card: source session plus Why/Evidence. */
export function relayDetailText(item: Attention): string | undefined {
  if (!isRelayAttention(item)) return undefined;
  const payload = item.payload as {
    sourceTitle?: unknown;
    reason?: unknown;
    evidence?: unknown;
  };
  const parts: string[] = [];
  if (typeof payload.sourceTitle === "string" && payload.sourceTitle.trim()) {
    parts.push(`From ${payload.sourceTitle.trim()}`);
  }
  if (typeof payload.reason === "string" && payload.reason.trim()) {
    parts.push(`Why: ${payload.reason.trim()}`);
  }
  if (typeof payload.evidence === "string" && payload.evidence.trim()) {
    parts.push(`Evidence: ${payload.evidence.trim()}`);
  }
  return parts.length > 0 ? parts.join(" · ") : undefined;
}

/**
 * The compact read-only inbox preview: blocking work first, then high, then
 * normal, newest first inside each rank.
 */
export function attentionPreview(
  items: Attention[],
  approvals: AutomationApproval[],
  limit: number,
  handoffs: Handoff[] = [],
): Attention[] {
  const merged = [
    ...items,
    ...approvals.map(approvalAttention),
    ...handoffs.map(relayAttention),
  ];
  merged.sort(
    (left, right) =>
      PRIORITY_RANK[left.priority] - PRIORITY_RANK[right.priority] ||
      right.createdAt - left.createdAt,
  );
  return merged.slice(0, Math.max(0, limit));
}

export function attentionTotal(
  items: Attention[],
  approvals: AutomationApproval[],
  handoffs: Handoff[] = [],
): number {
  return items.length + approvals.length + handoffs.length;
}
