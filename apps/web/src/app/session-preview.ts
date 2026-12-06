import type { SessionTreeNode } from "./session-tree";
import { isSessionUnread } from "./session-unread";

/** How many roots a folder previews before collapsing the rest into `+N`. */
export const PREVIEW_ROW_LIMIT = 3;
/** A folder with only stale roots shows one row as context. */
export const STALE_PREVIEW_LIMIT = 1;
/** A folder or settled root older than this is backlog, not current work. */
export const STALE_AFTER_MS = 24 * 60 * 60 * 1000;
/** A root touched this recently is still being managed and is never capped. */
export const ACTIVE_WINDOW_MS = 60 * 60 * 1000;

/**
 * A root is active while it is open, running, unread, needs attention, was
 * touched this hour, or contains an active descendant.
 */
export function nodeIsActive(node: SessionTreeNode, activeRef = ""): boolean {
  const session = node.session;
  if (activeRef && session.ref === activeRef) return true;
  if (
    session.status === "running" ||
    isSessionUnread(session) ||
    session.attention
  ) {
    return true;
  }
  if (Date.now() - session.updatedAt <= ACTIVE_WINDOW_MS) return true;
  return node.children.some((child) => nodeIsActive(child, activeRef));
}

export function nodeContainsRef(
  node: SessionTreeNode,
  activeRef: string,
): boolean {
  return (
    node.session.ref === activeRef ||
    node.children.some((child) => nodeContainsRef(child, activeRef))
  );
}

/** A folder needs attention when any root or descendant carries attention. */
export function nodeHasAttention(node: SessionTreeNode): boolean {
  return (
    Boolean(node.session.attention) ||
    node.children.some((child) => nodeHasAttention(child))
  );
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
 * The compact folder preview: active roots first, then recent settled roots,
 * capped at three. A folder with no active or recent root shows one stale root
 * as context instead of an empty body.
 */
export function previewFolderNodes(
  nodes: SessionTreeNode[],
  activeRef: string,
  now: number,
): SessionTreeNode[] {
  const active = nodes.filter((node) => nodeIsActive(node, activeRef));
  const recent = nodes.filter(
    (node) =>
      !active.includes(node) && now - node.latestAt <= STALE_AFTER_MS,
  );
  const stale = nodes.filter(
    (node) =>
      !active.includes(node) && now - node.latestAt > STALE_AFTER_MS,
  );
  const pool =
    active.length + recent.length > 0 ? [...active, ...recent] : stale;
  const limit =
    active.length + recent.length > 0
      ? PREVIEW_ROW_LIMIT
      : STALE_PREVIEW_LIMIT;
  const picked = pool.slice(0, limit);
  const current = activeRef
    ? nodes.find((node) => nodeContainsRef(node, activeRef))
    : undefined;
  if (current && !picked.includes(current)) {
    return [current, ...picked.slice(0, Math.max(0, limit - 1))];
  }
  return picked;
}
