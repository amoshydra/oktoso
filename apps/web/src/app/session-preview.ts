import type { AttentionSummary } from "@amoshydra/oktoso-contracts";
import type { SessionTreeNode } from "./session-tree";
import { isSessionUnread } from "./session-unread";

/** A root older than this is quiet backlog unless it needs the user. */
export const STALE_AFTER_MS = 24 * 60 * 60 * 1000;

export function nodeContainsRef(
  node: SessionTreeNode,
  activeRef: string,
): boolean {
  return (
    node.session.ref === activeRef ||
    node.children.some((child) => nodeContainsRef(child, activeRef))
  );
}

const ATTENTION_PRIORITY: Record<AttentionSummary["priority"], number> = {
  blocking: 0,
  high: 1,
  normal: 2,
};

/**
 * The strongest attention item in a branch. A child prompt blocks the parent
 * task too, so the parent row must carry the marker even when the child row is
 * collapsed.
 */
export function nodeAttention(
  node: SessionTreeNode,
): AttentionSummary | undefined {
  if (node.session.attention) return node.session.attention;
  let best: AttentionSummary | undefined;
  for (const child of node.children) {
    const attention = nodeAttention(child);
    if (!attention) continue;
    if (
      !best ||
      ATTENTION_PRIORITY[attention.priority] <
        ATTENTION_PRIORITY[best.priority]
    ) {
      best = attention;
    }
  }
  return best;
}

/** A folder needs attention when any root or descendant carries attention. */
export function nodeHasAttention(node: SessionTreeNode): boolean {
  return nodeAttention(node) !== undefined;
}

/** A folder is live when any root or descendant is running. */
export function nodeHasRunning(node: SessionTreeNode): boolean {
  return (
    node.session.status === "running" ||
    node.children.some((child) => nodeHasRunning(child))
  );
}

/** The strongest folder signal: attention outranks running. */
export function folderSignal(
  nodes: SessionTreeNode[],
): "attention" | "running" | undefined {
  if (nodes.some((node) => nodeHasAttention(node))) return "attention";
  if (nodes.some((node) => nodeHasRunning(node))) return "running";
  return undefined;
}

/**
 * A root belongs in the sidebar preview when it is recent, needs attention,
 * is running (including a running descendant), or is unread. Old quiet roots
 * stay in the folder behind `+N` instead of occupying preview slots.
 */
export function isRelevantNode(node: SessionTreeNode, now: number): boolean {
  return (
    now - node.latestAt <= STALE_AFTER_MS ||
    nodeHasAttention(node) ||
    nodeHasRunning(node) ||
    isSessionUnread(node.session)
  );
}

/**
 * The folder preview: every root that matters to the user, in the folder's
 * existing order. Recent roots are never capped to three, and a folder with
 * only old quiet roots shows no rows until `+N` is opened.
 */
export function previewFolderNodes(
  nodes: SessionTreeNode[],
  now: number,
): SessionTreeNode[] {
  return nodes.filter((node) => isRelevantNode(node, now));
}
