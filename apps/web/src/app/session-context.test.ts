import { describe, expect, it } from "vitest";
import type { Session } from "@amoshydra/oktoso-contracts";
import {
  cloneFolderGroups,
  countGroupSessions,
  countGroupSubagents,
  groupPositions,
  groupSessionTreesByFolder,
  groupSessionsByFolder,
  holdContent,
  holdPending,
  mergeActiveSession,
  mergeHeldGroups,
  rowTitle,
  sessionFolderContext,
} from "./session-context";
import { buildSessionTree } from "./session-tree";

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

describe("sessionFolderContext", () => {
  it("lifts a repo prefix and keeps the worktree as the second segment", () => {
    const context = sessionFolderContext(
      session({
        title: "Beacon - Relay UI",
        project: "relay-ui",
      }),
    );

    expect(context).toMatchObject({
      rawTitle: "Beacon - Relay UI",
      repo: "Beacon",
      folder: "relay-ui",
      segments: ["Beacon", "relay-ui"],
      path: "Beacon / relay-ui",
      projectPath: "relay-ui",
    });
  });

  it("does not duplicate a repo that normalizes to the project name", () => {
    const context = sessionFolderContext(
      session({
        title: "Agent Hub - Sidebar UI polishing",
        project: "agent-hub",
      }),
    );

    expect(context.repo).toBeUndefined();
    expect(context.path).toBe("agent-hub");
  });

  it("splits only the first dash and preserves the rest of the task", () => {
    const context = sessionFolderContext(
      session({
        title: "TREK - china trip - server setup",
        project: "atlas",
      }),
    );

    expect(context.repo).toBe("TREK");
    expect(context.path).toBe("TREK / atlas");
  });

  it("groups a session without a project under its source", () => {
    const context = sessionFolderContext(
      session({
        title: "Family - plans",
        project: undefined,
        directory: undefined,
        origin: "telegram",
      }),
    );

    expect(context.folder).toBe("Telegram");
    expect(context.path).toBe("Telegram");
    expect(context.repo).toBeUndefined();
  });

  it("keeps the hub surface under No project", () => {
    const context = sessionFolderContext(
      session({
        title: "Hello - world",
        project: undefined,
        directory: undefined,
        origin: "api_server",
      }),
    );

    expect(context.folder).toBe("No project");
  });

  it("humanizes scheduled and one-shot sources", () => {
    const oneShot = sessionFolderContext(
      session({ project: undefined, directory: undefined, origin: "oneshot" }),
    );
    const cron = sessionFolderContext(
      session({ project: undefined, directory: undefined, origin: "cron" }),
    );
    const unknown = sessionFolderContext(
      session({ project: undefined, directory: undefined, origin: "discord" }),
    );

    expect(oneShot.folder).toBe("One-shot");
    expect(cron.folder).toBe("Cron");
    expect(unknown.folder).toBe("Discord");
  });

  it("leaves a title without a prefix alone", () => {
    const context = sessionFolderContext(
      session({
        title: "Location tracker",
        project: "mapper",
      }),
    );

    expect(context.repo).toBeUndefined();
    expect(context.path).toBe("mapper");
    expect(context.rawTitle).toBe("Location tracker");
  });

  it("keeps an Open WebUI folder path as breadcrumb segments", () => {
    const context = sessionFolderContext(
      session({
        title: "Compare retrieval strategies",
        providerID: "human-openwebui",
        project: "Research / retrieval",
        directory: undefined,
      }),
    );

    expect(context.folder).toBe("retrieval");
    expect(context.segments).toEqual(["Research", "retrieval"]);
    expect(context.path).toBe("Research / retrieval");
  });

  it("falls back to the directory leaf when the project is missing", () => {
    const context = sessionFolderContext(
      session({
        title: "Untitled session",
        project: undefined,
        directory: "/home/me/repos/example/",
      }),
    );

    expect(context.folder).toBe("example");
    expect(context.path).toBe("example");
  });
});

describe("groupSessionsByFolder", () => {
  it("groups by workspace path and orders groups and rows newest-first", () => {
    const rows = [
      session({
        ref: "a:1",
        title: "Alpha - one",
        project: "one",
        updatedAt: 10,
      }),
      session({
        ref: "a:2",
        title: "Alpha - two",
        project: "one",
        updatedAt: 30,
      }),
      session({
        ref: "a:3",
        title: "Beta - three",
        project: "two",
        updatedAt: 20,
      }),
    ];

    const groups = groupSessionsByFolder(rows);

    expect(groups.map((group) => group.path)).toEqual(["one", "two"]);
    expect(groups[0]?.sessions.map((row) => row.ref)).toEqual(["a:2", "a:1"]);
    expect(groups[0]?.latestAt).toBe(30);
  });

  it("promotes a folder and row with a blocking prompt", () => {
    const rows = [
      session({
        ref: "a:1",
        title: "Alpha - one",
        project: "one",
        updatedAt: 10,
      }),
      session({
        ref: "a:2",
        title: "Alpha - two",
        project: "one",
        updatedAt: 20,
        attention: { type: "question", priority: "blocking" },
      }),
      session({
        ref: "a:3",
        title: "Beta - three",
        project: "two",
        updatedAt: 30,
      }),
    ];

    const groups = groupSessionsByFolder(rows);

    expect(groups.map((group) => group.path)).toEqual(["one", "two"]);
    expect(groups[0]?.sessions.map((row) => row.ref)).toEqual(["a:2", "a:1"]);
  });
});

describe("groupSessionTreesByFolder", () => {
  it("ignores a title prefix when grouping by the real workspace", () => {
    const parent = session({
      title: "TREK - china trip - privacy (fork #1)",
      project: "atlas",
      directory: "/home/me/atlas",
    });

    const tree = buildSessionTree([parent]);
    const groups = groupSessionTreesByFolder(tree.nodes);

    expect(groups[0]?.path).toBe("atlas");
  });

  it("keeps subagents inside their parent tree instead of folder rows", () => {
    const parent = session({
      ref: "a:parent",
      title: "Alpha - parent",
      project: "one",
      updatedAt: 10,
    });
    const child = session({
      ref: "a:child",
      title: "Child task",
      project: "one",
      parentRef: "a:parent",
      updatedAt: 20,
    });

    const tree = buildSessionTree([parent, child]);
    const groups = groupSessionTreesByFolder(tree.nodes);

    expect(groups).toHaveLength(1);
    expect(groups[0]?.path).toBe("one");
    expect(groups[0]?.nodes).toHaveLength(1);
    expect(groups[0]?.nodes[0]?.session.ref).toBe("a:parent");
    expect(groups[0]?.nodes[0]?.children[0]?.session.ref).toBe("a:child");
    expect(groups[0]?.latestAt).toBe(20);
  });
});


describe("rowTitle", () => {
  const value = session({ title: "TREK - china trip - privacy (fork #1)" });

  it("keeps the stored title for C and the shipped row", () => {
    expect(rowTitle(value)).toBe("TREK - china trip - privacy (fork #1)");
  });

  it("promotes the folder and root that need an answer", () => {
    const promptRoot = session({
      ref: "a:prompt",
      title: "Alpha - prompt",
      project: "one",
      updatedAt: 10,
    });
    const promptChild = session({
      ref: "a:prompt-child",
      title: "Prompt child",
      project: "one",
      parentRef: promptRoot.ref,
      updatedAt: 5,
      attention: { type: "question", priority: "blocking" },
    });
    const newerRoot = session({
      ref: "a:newer",
      title: "Alpha - newer",
      project: "one",
      updatedAt: 20,
    });
    const otherFolder = session({
      ref: "b:other",
      title: "Beta - other",
      project: "two",
      updatedAt: 30,
    });
    const tree = buildSessionTree([
      promptRoot,
      promptChild,
      newerRoot,
      otherFolder,
    ]);
    const groups = groupSessionTreesByFolder(tree.nodes);

    expect(groups.map((group) => group.path)).toEqual(["one", "two"]);
    expect(groups[0]?.nodes.map((node) => node.session.ref)).toEqual([
      "a:prompt",
      "a:newer",
    ]);
  });
});

describe("mergeActiveSession", () => {
  it("keeps the settled position while taking live content", () => {
    const settled = [
      session({ ref: "a:old", updatedAt: 10, title: "Old title" }),
      session({ ref: "a:new", updatedAt: 20 }),
    ];
    const merged = mergeActiveSession(settled, {
      ...settled[0]!,
      title: "Live title",
      status: "running",
      updatedAt: 100,
    });

    expect(merged[0]).toMatchObject({
      ref: "a:old",
      title: "Live title",
      status: "running",
      updatedAt: 10,
    });
    expect([...merged].sort((left, right) => right.updatedAt - left.updatedAt))
      .toMatchObject([{ ref: "a:new" }, { ref: "a:old" }]);
  });

  it("appends an active session that is not in the settled list", () => {
    const settled = [session({ ref: "a:new", updatedAt: 20 })];
    const merged = mergeActiveSession(settled, session({ ref: "a:old", updatedAt: 10 }));

    expect(merged.map((item) => item.ref)).toEqual(["a:new", "a:old"]);
  });

  it("keeps the list's delegated state over an older active snapshot", () => {
    const settled = [
      session({
        ref: "a:root",
        updatedAt: 20,
        status: "running",
        runningSubagents: 3,
      }),
    ];
    const merged = mergeActiveSession(
      settled,
      session({ ref: "a:root", updatedAt: 10 }),
    );

    expect(merged[0]).toMatchObject({
      status: "running",
      runningSubagents: 3,
    });
  });

  it("lets the open session's own run win over a delegated list row", () => {
    const settled = [
      session({
        ref: "a:root",
        updatedAt: 20,
        status: "running",
        runningSubagents: 3,
      }),
    ];
    const merged = mergeActiveSession(
      settled,
      session({ ref: "a:root", status: "running", updatedAt: 30 }),
    );

    expect(merged[0]).toMatchObject({ status: "running" });
    expect(merged[0]!.runningSubagents).toBeUndefined();
  });

  it("drops a stale family count when the list says the family stopped", () => {
    const settled = [session({ ref: "a:root", updatedAt: 20 })];
    const merged = mergeActiveSession(
      settled,
      session({
        ref: "a:root",
        updatedAt: 10,
        status: "running",
        runningSubagents: 3,
      }),
    );

    expect(merged[0]).toMatchObject({ status: "idle" });
    expect(merged[0]!.runningSubagents).toBeUndefined();
  });

  it("keeps the list's blocking prompt over an older active snapshot", () => {
    const attention = { type: "question", priority: "blocking" } as const;
    const settled = [
      session({ ref: "a:root", updatedAt: 20, attention }),
    ];
    const merged = mergeActiveSession(
      settled,
      session({ ref: "a:root", updatedAt: 10 }),
    );

    expect(merged[0]?.attention).toEqual(attention);
  });

  it("drops an active prompt the fresh list says was resolved", () => {
    const settled = [session({ ref: "a:root", updatedAt: 20 })];
    const merged = mergeActiveSession(
      settled,
      session({
        ref: "a:root",
        updatedAt: 10,
        attention: { type: "question", priority: "blocking" },
      }),
    );

    expect(merged[0]?.attention).toBeUndefined();
  });
});


describe("held folder groups", () => {
  function heldTree() {
    const first = session({
      ref: "a:first",
      title: "First",
      project: "one",
      updatedAt: 100,
    });
    const second = session({
      ref: "a:second",
      title: "Second",
      project: "one",
      updatedAt: 50,
    });
    const other = session({
      ref: "b:other",
      title: "Other",
      project: "two",
      updatedAt: 75,
    });
    const tree = buildSessionTree([first, second, other]);
    const groups = groupSessionTreesByFolder(tree.nodes);
    return { first, second, other, tree, groups };
  }

  it("clones structure without sharing the child arrays", () => {
    const { groups } = heldTree();
    const clone = cloneFolderGroups(groups);
    clone[0]!.nodes.push({
      ...clone[0]!.nodes[0]!,
      session: { ...clone[0]!.nodes[0]!.session, ref: "a:extra" },
    });
    expect(groups[0]!.nodes).toHaveLength(2);
    expect(clone[0]!.nodes).toHaveLength(3);
  });

  it("keeps the held order while content updates and omissions drop", () => {
    const { first, second, other, groups } = heldTree();
    const live = new Map([
      [second.ref, { ...second, updatedAt: 500, status: "running" as const }],
      [other.ref, { ...other, updatedAt: 400 }],
    ]);
    const merged = mergeHeldGroups(groups, live);
    expect(merged.flatMap((group) => group.nodes.map((node) => node.session.ref)))
      .toEqual([second.ref, other.ref]);
    expect(merged[0]!.nodes[0]!.session.updatedAt).toBe(500);
    expect(merged[0]!.nodes[0]!.session.status).toBe("running");
    expect(merged[0]!.nodes[0]!.latestAt).toBe(500);
    expect(merged[0]!.nodes[0]!.session.ref).toBe(second.ref);
    expect(merged[0]!.nodes[0]!.session.ref).not.toBe(first.ref);
  });

  it("counts every nested session and maps positions", () => {
    const { first, groups } = heldTree();
    const child = session({
      ref: "a:child",
      title: "Child",
      project: "one",
      parentRef: first.ref,
      updatedAt: 40,
    });
    const tree = buildSessionTree([
      ...groups.flatMap((group) => group.nodes.map((node) => node.session)),
      child,
    ]);
    const nested = groupSessionTreesByFolder(tree.nodes);
    expect(countGroupSessions(nested)).toBe(4);
    expect(countGroupSubagents(nested)).toBe(1);
    const positions = groupPositions(nested);
    expect(positions.get(first.ref)).toBeDefined();
    expect(positions.get(child.ref)).toBe(`${positions.get(first.ref)}.0`);
  });

  it("counts only changes that move, plus new sessions and attention", () => {
    const { first, second, other, groups } = heldTree();
    const content = holdContent(groups);
    const moved = { ...second, updatedAt: 600 };
    const liveTree = buildSessionTree([first, moved, other]);
    const liveGroups = groupSessionTreesByFolder(liveTree.nodes);
    // second is now newest and moved above first; first itself did not change.
    expect(holdPending(liveGroups, groups, content)).toEqual({
      pending: 1,
      attention: 0,
    });

    // With the live order held there is no position change, so the content
    // update updates in place without a pending count.
    expect(holdPending(liveGroups, liveGroups, content)).toEqual({
      pending: 0,
      attention: 0,
    });

    const extra = session({
      ref: "a:new",
      title: "New",
      project: "one",
      updatedAt: 700,
    });
    const extraTree = buildSessionTree([first, moved, other, extra]);
    const extraGroups = groupSessionTreesByFolder(extraTree.nodes);
    // The new row is the only pending row; second's held and live positions
    // are both after first in this comparison.
    expect(holdPending(extraGroups, groups, content).pending).toBe(1);
  });

  it("counts new attention even when the row would not move", () => {
    const { first, groups } = heldTree();
    const content = holdContent(groups);
    const attention = { type: "question", priority: "blocking" } as const;
    const live = buildSessionTree([
      { ...first, attention },
      ...groups[0]!.nodes
        .filter((node) => node.session.ref !== first.ref)
        .map((node) => node.session),
      ...groups[1]!.nodes.map((node) => node.session),
    ]);
    const liveGroups = groupSessionTreesByFolder(live.nodes);
    expect(holdPending(liveGroups, groups, content).attention).toBe(1);
  });
});
