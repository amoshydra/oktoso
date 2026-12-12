import { describe, expect, it } from "vitest";
import type { Session } from "@amoshydra/oktoso-contracts";
import {
  ancestorRefs,
  branchChildLabel,
  buildSessionTree,
  countTreeSessions,
  filterSessionTree,
  partitionUnread,
} from "./session-tree";

function session(
  ref: string,
  updatedAt: number,
  parentRef?: string,
  status: Session["status"] = "idle",
): Session {
  return {
    ref,
    providerID: "desktop-opencode",
    nativeID: ref,
    title: ref,
    status,
    unread: false,
    updatedAt,
    createdAt: 0,
    ...(parentRef ? { parentRef } : {}),
  };
}

describe("buildSessionTree", () => {
  it("nests children under their parent and sorts newest first", () => {
    const tree = buildSessionTree([
      session("root-a", 10),
      session("child-a1", 30, "root-a"),
      session("child-a2", 20, "root-a"),
      session("root-b", 40),
    ]);

    expect(tree.nodes.map((node) => node.session.ref)).toEqual([
      "root-b",
      "root-a",
    ]);
    expect(tree.nodes[1]?.children.map((node) => node.session.ref)).toEqual([
      "child-a1",
      "child-a2",
    ]);
    expect(tree.nodes[1]?.latestAt).toBe(30);
    expect(tree.childCount).toBe(2);
  });

  it("keeps subagents whose parent is outside the page as orphans", () => {
    const tree = buildSessionTree([
      session("root", 10),
      session("orphan", 20, "missing-parent"),
    ]);
    expect(tree.orphans.map((item) => item.ref)).toEqual(["orphan"]);
    expect(tree.childCount).toBe(1);
  });

  it("nests more than one level without losing a grandchild", () => {
    const tree = buildSessionTree([
      session("root", 10),
      session("child", 20, "root"),
      session("grandchild", 30, "child"),
    ]);
    expect(tree.nodes[0]?.children[0]?.children[0]?.session.ref).toBe(
      "grandchild",
    );
    expect(tree.nodes[0]?.latestAt).toBe(30);
    expect(countTreeSessions(tree.nodes)).toBe(3);
  });
});

describe("partitionUnread", () => {
  it("preserves the newest-first order on both sides", () => {
    const items = [
      { id: "read-newest", unread: false },
      { id: "unread-a", unread: true },
      { id: "read-older", unread: false },
      { id: "unread-b", unread: true },
    ];
    const parts = partitionUnread(items, (item) => item.unread);
    expect(parts.unread.map((item) => item.id)).toEqual([
      "unread-a",
      "unread-b",
    ]);
    expect(parts.read.map((item) => item.id)).toEqual([
      "read-newest",
      "read-older",
    ]);
  });

  it("moves an unread branch above a newer read root without splitting it", () => {
    const unreadRoot = { ...session("unread-root", 10), unread: true };
    const readNewer = session("read-newer", 40);
    const child = session("child", 20, "unread-root");
    const tree = buildSessionTree([readNewer, unreadRoot, child]);
    const parts = partitionUnread(tree.nodes, (node) => node.session.unread);

    expect(parts.unread.map((node) => node.session.ref)).toEqual([
      "unread-root",
    ]);
    expect(parts.unread[0]?.children.map((node) => node.session.ref)).toEqual([
      "child",
    ]);
    expect(parts.read.map((node) => node.session.ref)).toEqual(["read-newer"]);
  });
});

describe("branchChildLabel", () => {
  it("names running children and never counts subagent unread", () => {
    const tree = buildSessionTree([
      session("root", 10),
      {
        ...session("child-a", 20, "root"),
        status: "running",
        unread: true,
      },
      { ...session("child-b", 30, "root"), unread: true },
    ]);
    expect(branchChildLabel(tree.nodes[0]!)).toBe(
      "2 subagents · 1 running",
    );
  });

  it("stays quiet for a leaf", () => {
    const tree = buildSessionTree([session("root", 10)]);
    expect(branchChildLabel(tree.nodes[0]!)).toBeUndefined();
  });
});

describe("filterSessionTree", () => {
  it("keeps a parent when only a child matches", () => {
    const tree = buildSessionTree([
      session("root", 10),
      session("child-a", 20, "root"),
      session("child-b", 30, "root"),
    ]);
    const filtered = filterSessionTree(tree.nodes, (item) => item.ref === "child-b");
    expect(filtered).toHaveLength(1);
    expect(filtered[0]?.session.ref).toBe("root");
    expect(filtered[0]?.children.map((node) => node.session.ref)).toEqual([
      "child-b",
    ]);
  });

  it("drops a branch with no matching session", () => {
    const tree = buildSessionTree([session("root", 10), session("child", 20, "root")]);
    expect(filterSessionTree(tree.nodes, () => false)).toEqual([]);
  });
});

describe("ancestorRefs", () => {
  const tree = buildSessionTree([
    session("root-a", 10),
    session("child-a1", 30, "root-a"),
    session("grandchild-a1", 40, "child-a1"),
    session("root-b", 20),
  ]);

  it("returns the root-to-parent path for a nested session", () => {
    expect(ancestorRefs(tree.nodes, "grandchild-a1")).toEqual([
      "root-a",
      "child-a1",
    ]);
  });

  it("returns an empty path for a root", () => {
    expect(ancestorRefs(tree.nodes, "root-b")).toEqual([]);
  });

  it("returns undefined when the session is not in the tree", () => {
    expect(ancestorRefs(tree.nodes, "missing")).toBeUndefined();
  });
});
