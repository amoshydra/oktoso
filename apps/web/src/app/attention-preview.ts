import type {
  Attention,
  AutomationApproval,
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

/**
 * The compact read-only inbox preview: blocking work first, then high, then
 * normal, newest first inside each rank.
 */
export function attentionPreview(
  items: Attention[],
  approvals: AutomationApproval[],
  limit: number,
): Attention[] {
  const merged = [...items, ...approvals.map(approvalAttention)];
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
): number {
  return items.length + approvals.length;
}
