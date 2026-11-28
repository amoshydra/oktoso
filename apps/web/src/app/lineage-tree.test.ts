import { describe, expect, it } from "vitest";
import type { SessionLineage, SessionLineageNode } from "@amoshydra/oktoso-contracts";
import { buildLineageTree } from "./lineage-tree";

function node(
  ref: string,
  overrides: Partial<SessionLineageNode> = {},
): SessionLineageNode {
  return {
    ref,
    title: ref,
    providerID: "test",
    status: "idle",
    createdAt: 1,
    updatedAt: 1,
    depth: 1,
    current: false,
    ...overrides,
  };
}

function lineage(
  root: string,
  current: string,
  nodes: SessionLineageNode[],
): SessionLineage {
  return { root, current, nodes, truncated: false };
}

describe("buildLineageTree", () => {
  it("puts subagent children before fork children at every level", () => {
    const root = node("test:a", { depth: 0, createdAt: 1 });
    const fork = node("test:f", {
      forkRef: root.ref,
      createdAt: 3,
    });
    const nestedFork = node("test:f2", {
      forkRef: fork.ref,
      createdAt: 4,
      depth: 2,
    });
    const siblingFork = node("test:f3", {
      forkRef: root.ref,
      createdAt: 5,
    });
    const subagent = node("test:s", {
      parentRef: root.ref,
      createdAt: 2,
    });
    const forkSubagent = node("test:fs", {
      parentRef: siblingFork.ref,
      createdAt: 6,
      depth: 2,
    });

    const tree = buildLineageTree(
      lineage(root.ref, fork.ref, [
        root,
        fork,
        nestedFork,
        siblingFork,
        subagent,
        forkSubagent,
      ]),
    );

    expect(tree?.kind).toBe("root");
    expect(tree?.children.map((child) => child.node.ref)).toEqual([
      subagent.ref,
      fork.ref,
      siblingFork.ref,
    ]);
    expect(tree?.children[1]?.children.map((child) => child.node.ref)).toEqual([
      nestedFork.ref,
    ]);
    expect(tree?.children[2]?.children.map((child) => child.node.ref)).toEqual([
      forkSubagent.ref,
    ]);
  });

  it("stops at a cycle instead of repeating a node", () => {
    const a = node("test:a", { depth: 0 });
    const b = node("test:b", { forkRef: a.ref });
    a.forkRef = b.ref;

    const tree = buildLineageTree(lineage(a.ref, a.ref, [a, b]));

    expect(tree?.node.ref).toBe(a.ref);
    expect(tree?.children.map((child) => child.node.ref)).toEqual([b.ref]);
    expect(tree?.children[0]?.children).toEqual([]);
  });

  it("returns undefined when the root is not in the page", () => {
    expect(
      buildLineageTree(
        lineage("test:missing", "test:current", [
          node("test:current", { depth: 1 }),
        ]),
      ),
    ).toBeUndefined();
  });
});
