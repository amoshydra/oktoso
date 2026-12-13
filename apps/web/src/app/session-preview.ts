import type { AttentionSummary } from "@amoshydra/oktoso-contracts";
import type { SessionTreeNode } from "./session-tree";

/** How many roots a folder previews before collapsing the rest into `+N`. */
export const PREVIEW_ROW_LIMIT = 3;
/** A folder with only stale roots shows one row as context. */
export const STALE_PREVIEW_LIMIT = 1;
/** A folder or settled root older than this is backlog, not current work. */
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
 * The compact folder preview: the newest roots in the folder, capped at three.
 * A folder with no recent root shows one stale root as context. The input is
 * already in newest-first order, and selection never changes this order.
 */
export function previewFolderNodes(
  nodes: SessionTreeNode[],
  now: number,
): SessionTreeNode[] {
  const hasRecent = nodes.some(
    (node) => now - node.latestAt <= STALE_AFTER_MS,
  );
  return nodes.slice(0, hasRecent ? PREVIEW_ROW_LIMIT : STALE_PREVIEW_LIMIT);
}
