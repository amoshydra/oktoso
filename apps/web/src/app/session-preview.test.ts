import { describe, expect, it } from "vitest";
import type { Session } from "@amoshydra/oktoso-contracts";
import type { SessionTreeNode } from "./session-tree";
import {
  ACTIVE_WINDOW_MS,
  STALE_AFTER_MS,
  folderSignal,
  nodeHasAttention,
  nodeHasRunning,
  nodeIsActive,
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

describe("nodeIsActive", () => {
  it("is active when touched inside the active window", () => {
    expect(
      nodeIsActive(node({ updatedAt: Date.now() - ACTIVE_WINDOW_MS + 1000 })),
    ).toBe(true);
  });

  it("is not active when settled and stale", () => {
    expect(
      nodeIsActive(node({ updatedAt: Date.now() - STALE_AFTER_MS - 1000 })),
    ).toBe(false);
  });

  it("is active when unread", () => {
    expect(
      nodeIsActive(
        node({ unread: true, updatedAt: Date.now() - STALE_AFTER_MS - 1000 }),
      ),
    ).toBe(true);
  });

  it("lifts a parent when a child is active", () => {
    expect(
      nodeIsActive(
        node({ updatedAt: Date.now() - STALE_AFTER_MS - 1000 }, [
          node({ ref: "desktop-opencode:ses_child", unread: true }),
        ]),
      ),
    ).toBe(true);
  });

  it("does not treat a subagent's unread flag as activity", () => {
    expect(
      nodeIsActive(
        node({ updatedAt: Date.now() - STALE_AFTER_MS - 1000 }, [
          node({
            ref: "desktop-opencode:ses_child",
            unread: true,
            parentRef: "desktop-opencode:ses_one",
            updatedAt: Date.now() - STALE_AFTER_MS - 1000,
          }),
        ]),
      ),
    ).toBe(false);
  });

  it("keeps the explicit active ref", () => {
    expect(
      nodeIsActive(
        node({ updatedAt: Date.now() - STALE_AFTER_MS - 1000 }),
        "desktop-opencode:ses_one",
      ),
    ).toBe(true);
  });
});

describe("previewFolderNodes", () => {
  const now = Date.now();

  it("caps active roots at three", () => {
    const nodes = ["a", "b", "c", "d"].map((ref) =>
      node({ ref: `desktop-opencode:ses_${ref}`, updatedAt: now }),
    );

    expect(previewFolderNodes(nodes, "", now).map((n) => n.session.ref)).toEqual(
      [
        "desktop-opencode:ses_a",
        "desktop-opencode:ses_b",
        "desktop-opencode:ses_c",
      ],
    );
  });

  it("shows one stale root when the folder has no current work", () => {
    const nodes = ["a", "b", "c"].map((ref) =>
      node({
        ref: `desktop-opencode:ses_${ref}`,
        updatedAt: now - STALE_AFTER_MS - 1000,
      }),
    );

    expect(previewFolderNodes(nodes, "", now)).toHaveLength(1);
  });

  it("puts active roots ahead of settled ones", () => {
    const nodes = [
      node({
        ref: "desktop-opencode:ses_settled",
        updatedAt: now - STALE_AFTER_MS - 1000,
      }),
      node({ ref: "desktop-opencode:ses_active", unread: true }),
    ];

    expect(previewFolderNodes(nodes, "", now).map((n) => n.session.ref)).toEqual(
      ["desktop-opencode:ses_active"],
    );
  });

  it("keeps the open session in the preview", () => {
    const nodes = ["a", "b", "c", "open"].map((ref) =>
      node({ ref: `desktop-opencode:ses_${ref}`, updatedAt: now }),
    );

    const preview = previewFolderNodes(
      nodes,
      "desktop-opencode:ses_open",
      now,
    );

    expect(preview.map((n) => n.session.ref)).toContain(
      "desktop-opencode:ses_open",
    );
    expect(preview).toHaveLength(3);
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
