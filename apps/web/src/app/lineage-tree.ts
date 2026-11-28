import type {
  SessionLineage,
  SessionLineageNode,
} from "@amoshydra/oktoso-contracts";

export type LineageKind = "root" | "fork" | "subagent";

export interface LineageTreeNode {
  node: SessionLineageNode;
  kind: LineageKind;
  children: LineageTreeNode[];
}

export function lineageKind(node: SessionLineageNode): LineageKind {
  if (node.parentRef) return "subagent";
  if (node.forkRef) return "fork";
  return "root";
}

/**
 * Turn the flat lineage page into the family tree the details panel renders.
 * Subagent children sort before fork children at every level; indentation is
 * the only depth signal once the tree is built.
 */
export function buildLineageTree(
  lineage: SessionLineage,
): LineageTreeNode | undefined {
  const byRef = new Map(lineage.nodes.map((node) => [node.ref, node]));
  const children = new Map<string, SessionLineageNode[]>();
  for (const node of lineage.nodes) {
    const parentRef = node.parentRef ?? node.forkRef;
    if (!parentRef || !byRef.has(parentRef)) continue;
    const siblings = children.get(parentRef) ?? [];
    siblings.push(node);
    children.set(parentRef, siblings);
  }
  for (const siblings of children.values()) {
    siblings.sort((left, right) => {
      const kindOrder = (kind: LineageKind) => (kind === "subagent" ? 0 : 1);
      return (
        kindOrder(lineageKind(left)) - kindOrder(lineageKind(right)) ||
        left.createdAt - right.createdAt ||
        left.ref.localeCompare(right.ref)
      );
    });
  }

  const root =
    byRef.get(lineage.root) ??
    lineage.nodes.find((node) => node.depth === 0);
  if (!root) return undefined;

  const seen = new Set<string>();
  const build = (node: SessionLineageNode): LineageTreeNode => {
    seen.add(node.ref);
    const descendants = (children.get(node.ref) ?? [])
      .filter((child) => !seen.has(child.ref))
      .map(build);
    return { node, kind: lineageKind(node), children: descendants };
  };
  return build(root);
}
