import { describe, expect, it } from "vitest";
import type { Session } from "@amoshydra/oktoso-contracts";
import type { SessionTreeNode } from "./session-tree";
import {
  STALE_AFTER_MS,
  folderSignal,
  nodeAttention,
  nodeHasAttention,
  nodeHasRunning,
  previewFolderNodes,
} from "./session-preview";

function session(overrides: Partial<Session> = {}): Session {
  return {
    ref: "desktop-opencode:ses_one",
    providerID: "desktop-opencode",
    nativeID: "ses_one",
    title: "Untitled session",
    project: "agent-hub",
    directory: "/home/me/project",
    status: "idle",
    unread: false,
    updatedAt: 1,
    createdAt: 1,
    ...overrides,
  };
}

function node(
  overrides: Partial<Session> = {},
  children: SessionTreeNode[] = [],
): SessionTreeNode {
  const value = session(overrides);
  return {
    session: value,
    children,
    latestAt: Math.max(
      value.updatedAt,
      ...children.map((child) => child.latestAt),
    ),
  };
}

describe("previewFolderNodes", () => {
  const now = Date.now();

  it("shows every recent root without a three-row cap", () => {
    const nodes = ["a", "b", "c", "d"].map((ref) =>
      node({ ref: `desktop-opencode:ses_${ref}`, updatedAt: now }),
    );

    expect(previewFolderNodes(nodes, now).map((n) => n.session.ref)).toEqual([
      "desktop-opencode:ses_a",
      "desktop-opencode:ses_b",
      "desktop-opencode:ses_c",
      "desktop-opencode:ses_d",
    ]);
  });

  it("hides a folder whose roots are all old and quiet", () => {
    const nodes = ["a", "b", "c"].map((ref) =>
      node({
        ref: `desktop-opencode:ses_${ref}`,
        updatedAt: now - STALE_AFTER_MS - 1000,
      }),
    );

    expect(previewFolderNodes(nodes, now)).toEqual([]);
  });

  it("keeps old quiet roots behind the recent ones", () => {
    const nodes = [
      node({ ref: "desktop-opencode:ses_new", updatedAt: now }),
      node({
        ref: "desktop-opencode:ses_old_quiet",
        updatedAt: now - STALE_AFTER_MS - 1000,
      }),
      node({ ref: "desktop-opencode:ses_recent", updatedAt: now - 2000 }),
    ];

    expect(previewFolderNodes(nodes, now).map((n) => n.session.ref)).toEqual([
      "desktop-opencode:ses_new",
      "desktop-opencode:ses_recent",
    ]);
  });

  it("keeps old roots that need attention, are running, or are unread", () => {
    const old = now - STALE_AFTER_MS - 1000;
    const nodes = [
      node({
        ref: "desktop-opencode:ses_attention",
        updatedAt: old,
        attention: { type: "question", priority: "blocking" },
      }),
      node({
        ref: "desktop-opencode:ses_running",
        updatedAt: old,
        status: "running",
      }),
      node({
        ref: "desktop-opencode:ses_unread",
        updatedAt: old,
        unread: true,
      }),
      node({
        ref: "desktop-opencode:ses_old_quiet",
        updatedAt: now - STALE_AFTER_MS - 2000,
      }),
    ];

    expect(previewFolderNodes(nodes, now).map((n) => n.session.ref)).toEqual([
      "desktop-opencode:ses_attention",
      "desktop-opencode:ses_running",
      "desktop-opencode:ses_unread",
    ]);
  });

  it("keeps a running root visible without lifting it above newer roots", () => {
    const nodes = [
      node({ ref: "desktop-opencode:ses_new", updatedAt: now }),
      node({ ref: "desktop-opencode:ses_mid", updatedAt: now - 1000 }),
      node({ ref: "desktop-opencode:ses_recent", updatedAt: now - 2000 }),
      node({
        ref: "desktop-opencode:ses_old_running",
        status: "running",
        updatedAt: now - STALE_AFTER_MS - 1000,
      }),
      node({
        ref: "desktop-opencode:ses_old_quiet",
        updatedAt: now - STALE_AFTER_MS - 2000,
      }),
    ];

    expect(previewFolderNodes(nodes, now).map((n) => n.session.ref)).toEqual([
      "desktop-opencode:ses_new",
      "desktop-opencode:ses_mid",
      "desktop-opencode:ses_recent",
      "desktop-opencode:ses_old_running",
    ]);
  });

  it("counts a recent child as recent activity for its parent root", () => {
    const parent = node(
      {
        ref: "desktop-opencode:ses_parent",
        updatedAt: now - STALE_AFTER_MS - 1000,
      },
      [
        node({
          ref: "desktop-opencode:ses_child",
          parentRef: "desktop-opencode:ses_parent",
          updatedAt: now - 1000,
        }),
      ],
    );

    expect(previewFolderNodes([parent], now).map((n) => n.session.ref)).toEqual([
      "desktop-opencode:ses_parent",
    ]);
  });

  it("never adds an open old quiet session to the preview", () => {
    const nodes = [
      ...["a", "b", "c"].map((ref) =>
        node({ ref: `desktop-opencode:ses_${ref}`, updatedAt: now }),
      ),
      node({
        ref: "desktop-opencode:ses_open",
        updatedAt: now - STALE_AFTER_MS - 1000,
      }),
    ];

    expect(previewFolderNodes(nodes, now).map((n) => n.session.ref)).toEqual([
      "desktop-opencode:ses_a",
      "desktop-opencode:ses_b",
      "desktop-opencode:ses_c",
    ]);
  });
});

describe("folder signals", () => {
  it("finds attention in a descendant", () => {
    const parent = node({}, [
      node({
        ref: "desktop-opencode:ses_child",
        attention: { type: "permission", priority: "blocking" },
      }),
    ]);

    expect(nodeHasAttention(parent)).toBe(true);
    expect(folderSignal([parent])).toBe("attention");
  });

  it("finds running work in a descendant", () => {
    const parent = node({}, [
      node({ ref: "desktop-opencode:ses_child", status: "running" }),
    ]);

    expect(nodeHasRunning(parent)).toBe(true);
    expect(folderSignal([parent])).toBe("running");
  });

  it("prefers attention over running", () => {
    const group = [
      node({ status: "running" }),
      node({ attention: { type: "question", priority: "high" } }),
    ];

    expect(folderSignal(group)).toBe("attention");
  });

  it("has no signal for quiet trees", () => {
    expect(folderSignal([node({})])).toBeUndefined();
  });
});

describe("nodeAttention", () => {
  it("rolls a child prompt up to the parent row", () => {
    const permission = { type: "permission", priority: "blocking" } as const;
    const parent = node({}, [
      node({ ref: "desktop-opencode:ses_child", attention: permission }),
    ]);

    expect(nodeAttention(parent)).toEqual(permission);
  });

  it("keeps the parent's own prompt over a child's", () => {
    const own = { type: "question", priority: "blocking" } as const;
    const parent = node({ attention: own }, [
      node({
        ref: "desktop-opencode:ses_child",
        attention: { type: "permission", priority: "blocking" },
      }),
    ]);

    expect(nodeAttention(parent)).toEqual(own);
  });

  it("picks the strongest prompt across branches", () => {
    const parent = node({}, [
      node({
        ref: "desktop-opencode:ses_a",
        attention: { type: "question", priority: "high" },
      }),
      node({
        ref: "desktop-opencode:ses_b",
        attention: { type: "permission", priority: "blocking" },
      }),
    ]);

    expect(nodeAttention(parent)).toEqual({
      type: "permission",
      priority: "blocking",
    });
  });

  it("stays undefined for a quiet tree", () => {
    expect(nodeAttention(node({}, [node({})]))).toBeUndefined();
  });
});
