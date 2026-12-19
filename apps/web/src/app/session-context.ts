import type { Session } from "@amoshydra/oktoso-contracts";
import { nodeAttention } from "./session-preview";
import type { SessionTreeNode } from "./session-tree";

export interface SessionFolderContext {
  /** The title exactly as the provider stored it. */
  rawTitle: string;
  /** The leaf folder or project, used as the last breadcrumb segment. */
  folder: string;
  /** Repo/worktree path for the compact folder line. */
  segments: string[];
  path: string;
  /** The real project/directory path, without a title-derived repo prefix. */
  projectPath: string;
  /** The repo prefix when it adds a level above the project. */
  repo?: string;
}

export function normalizeFolderName(value: string): string {
  return String(value)
    .toLowerCase()
    .replace(/[\s_-]+/g, "");
}

function directoryName(directory: string | undefined): string | undefined {
  if (!directory) return undefined;
  const clean = directory.replace(/\/+$/, "");
  const name = clean.slice(clean.lastIndexOf("/") + 1);
  return name || undefined;
}

const ORIGIN_LABELS: Record<string, string> = {
  telegram: "Telegram",
  cron: "Cron",
  oneshot: "One-shot",
};

/**
 * Human label for the surface that owns a session. `api_server` is the hub's
 * own surface and returns undefined so it falls back to "No project".
 */
export function originLabel(origin: string | undefined): string | undefined {
  if (!origin) return undefined;
  if (origin === "api_server") return undefined;
  const known = ORIGIN_LABELS[origin];
  if (known) return known;
  return origin
    .split(/[_-]+/)
    .filter(Boolean)
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

/**
 * Read the folder path for a session. The leading `Folder - ` convention adds
 * a searchable repo segment, while the row keeps the stored title and the
 * grouping key stays the real project or directory.
 */
export function sessionFolderContext(session: Session): SessionFolderContext {
  const rawTitle =
    typeof session.title === "string" && session.title.trim()
      ? session.title.trim()
      : "Untitled session";
  const namedProject =
    session.project?.trim() || directoryName(session.directory);
  const project = namedProject || originLabel(session.origin) || "No project";
  const projectSegments = project
    .split("/")
    .map((part) => part.trim())
    .filter(Boolean);
  const folder = projectSegments.at(-1) ?? project;
  const baseSegments =
    projectSegments.length > 0 ? projectSegments : [folder];

  // The `Folder - Task` convention belongs to work sessions. A messaging or
  // scheduled conversation with no project keeps its title intact.
  const match = namedProject
    ? rawTitle.match(/^(.+?)\s*[-–—]\s+(.+)$/)
    : null;
  const prefix = match?.[1]?.trim();
  const repo =
    prefix && normalizeFolderName(prefix) !== normalizeFolderName(folder)
      ? prefix
      : undefined;
  const segments =
    repo &&
    !baseSegments.some(
      (segment) => normalizeFolderName(segment) === normalizeFolderName(repo),
    )
      ? [repo, ...baseSegments]
      : baseSegments;

  return {
    rawTitle,
    folder,
    segments,
    path: segments.join(" / "),
    projectPath: baseSegments.join(" / "),
    ...(repo ? { repo } : {}),
  };
}

/**
 * The folder row keeps the stored title exactly as the provider wrote it; the
 * folder path carries the workspace context.
 */
export function rowTitle(session: Session): string {
  return sessionFolderContext(session).rawTitle;
}

/**
 * Merge the live active session into the settled list without letting its
 * newer updatedAt reorder the list on selection. The list keeps its timestamp
 * as the sort key until the next settled refresh; title, status, unread, and
 * attention still come from the live session.
 */
export function mergeActiveSession(
  sessions: Session[],
  active?: Session,
): Session[] {
  if (!active) return [...sessions];
  const index = sessions.findIndex((session) => session.ref === active.ref);
  if (index === -1) return [...sessions, active];
  const settled = sessions[index]!;
  const merged: Session = { ...active, updatedAt: settled.updatedAt };
  const settledBelow = settled.runningSubagents ?? 0;
  const activeRunsItself =
    active.status === "running" && (active.runningSubagents ?? 0) === 0;

  if (activeRunsItself) {
    // The open session started its own turn; the list may still describe the
    // previous delegated state.
    delete merged.runningSubagents;
  } else if (settledBelow > 0) {
    // The list's rollup is the only source of the family count, and it is
    // fresher than an active snapshot that predates a subagent starting.
    merged.status = "running";
    merged.runningSubagents = settledBelow;
  } else if ((merged.runningSubagents ?? 0) > 0) {
    // The active snapshot still describes a family run the fresh list no
    // longer reports.
    merged.status = settled.status;
    delete merged.runningSubagents;
  }

  // The list carries the hub's blocking-attention overlay and is refreshed by
  // attention events. Do not keep a prompt that the list says was resolved.
  if (settled.attention) merged.attention = settled.attention;
  else delete merged.attention;

  const next = sessions.slice();
  next[index] = merged;
  return next;
}

/**
 * Group sessions by their displayed folder path and provider. Groups are
 * newest-first, and rows inside a group are newest-first.
 */
export interface SessionFolderGroup {
  key: string;
  path: string;
  sessions: Session[];
  latestAt: number;
}

export function groupSessionsByFolder(sessions: Session[]): SessionFolderGroup[] {
  const groups = new Map<string, SessionFolderGroup>();
  for (const session of sessions) {
    const context = sessionFolderContext(session);
    const key = `${session.providerID}:${context.projectPath}`;
    const existing = groups.get(key);
    if (existing) {
      existing.sessions.push(session);
      existing.latestAt = Math.max(existing.latestAt, session.updatedAt);
    } else {
      groups.set(key, {
        key,
        path: context.projectPath,
        sessions: [session],
        latestAt: session.updatedAt,
      });
    }
  }
  const attentionRank = (session: Session) => (session.attention ? 1 : 0);
  const list = [...groups.values()].sort(
    (left, right) =>
      Math.max(...right.sessions.map(attentionRank)) -
        Math.max(...left.sessions.map(attentionRank)) ||
      right.latestAt - left.latestAt,
  );
  for (const group of list) {
    group.sessions.sort(
      (left, right) =>
        attentionRank(right) - attentionRank(left) ||
        right.updatedAt - left.updatedAt,
    );
  }
  return list;
}

export interface SessionFolderTreeGroup {
  key: string;
  path: string;
  nodes: SessionTreeNode[];
  latestAt: number;
}

/**
 * Group root session trees by their displayed folder path and provider. Nested
 * subagents stay inside their parent node and do not become folder rows.
 */
export function groupSessionTreesByFolder(
  nodes: SessionTreeNode[],
): SessionFolderTreeGroup[] {
  const groups = new Map<string, SessionFolderTreeGroup>();
  for (const node of nodes) {
    const context = sessionFolderContext(node.session);
    const key = `${node.session.providerID}:${context.projectPath}`;
    const existing = groups.get(key);
    if (existing) {
      existing.nodes.push(node);
      existing.latestAt = Math.max(existing.latestAt, node.latestAt);
    } else {
      groups.set(key, {
        key,
        path: context.projectPath,
        nodes: [node],
        latestAt: node.latestAt,
      });
    }
  }
  const attentionRank = (node: SessionTreeNode) =>
    nodeAttention(node) ? 1 : 0;
  const list = [...groups.values()].sort(
    (left, right) =>
      Math.max(...right.nodes.map(attentionRank)) -
        Math.max(...left.nodes.map(attentionRank)) ||
      right.latestAt - left.latestAt,
  );
  for (const group of list) {
    group.nodes.sort(
      (left, right) =>
        attentionRank(right) - attentionRank(left) ||
        right.latestAt - left.latestAt,
    );
  }
  return list;
}

/**
 * The content fields that can change without the held order changing. The row
 * updates in place; only a sort change is counted as pending.
 */
export interface HeldSessionContent {
  updatedAt: number;
  status: Session["status"];
  attention?: Session["attention"];
}

/** A structural copy of the folder groups; session content is read live. */
export function cloneFolderGroups(
  groups: SessionFolderTreeGroup[],
): SessionFolderTreeGroup[] {
  const cloneNode = (node: SessionTreeNode): SessionTreeNode => ({
    ...node,
    children: node.children.map(cloneNode),
  });
  return groups.map((group) => ({
    ...group,
    nodes: group.nodes.map(cloneNode),
  }));
}

/**
 * Keep the held groups' order and membership, but replace every session with
 * its live content. Sessions the provider no longer reports are dropped; new
 * sessions are not inserted until release.
 */
export function mergeHeldGroups(
  groups: SessionFolderTreeGroup[],
  byRef: Map<string, Session>,
): SessionFolderTreeGroup[] {
  const mergeNode = (node: SessionTreeNode): SessionTreeNode | undefined => {
    const session = byRef.get(node.session.ref);
    if (!session) return undefined;
    const children = node.children
      .map(mergeNode)
      .filter((child): child is SessionTreeNode => Boolean(child));
    const latestAt = Math.max(
      session.updatedAt,
      ...children.map((child) => child.latestAt),
    );
    return { ...node, session, children, latestAt };
  };
  return groups
    .map((group) => {
      const nodes = group.nodes
        .map(mergeNode)
        .filter((node): node is SessionTreeNode => Boolean(node));
      const latestAt = Math.max(0, ...nodes.map((node) => node.latestAt));
      return { ...group, nodes, latestAt };
    })
    .filter((group) => group.nodes.length > 0);
}

/** Every ref's folder/root/child position in the displayed order. */
export function groupPositions(
  groups: SessionFolderTreeGroup[],
): Map<string, string> {
  const positions = new Map<string, string>();
  const walk = (node: SessionTreeNode, prefix: string) => {
    positions.set(node.session.ref, prefix);
    node.children.forEach((child, index) => {
      walk(child, `${prefix}.${index}`);
    });
  };
  groups.forEach((group, groupIndex) => {
    group.nodes.forEach((node, nodeIndex) => {
      walk(node, `${groupIndex}:${nodeIndex}`);
    });
  });
  return positions;
}

/** Sessions in folder groups, including nested subagents. */
export function countGroupSessions(groups: SessionFolderTreeGroup[]): number {
  let total = 0;
  const count = (node: SessionTreeNode) => {
    total += 1;
    node.children.forEach(count);
  };
  groups.forEach((group) => group.nodes.forEach(count));
  return total;
}

/** Sessions in folder groups that have a parent (subagents and orphans). */
export function countGroupSubagents(
  groups: SessionFolderTreeGroup[],
): number {
  let total = 0;
  const count = (node: SessionTreeNode) => {
    if (node.session.parentRef) total += 1;
    node.children.forEach(count);
  };
  groups.forEach((group) => group.nodes.forEach(count));
  return total;
}

/** Snapshot the content fields at hold start. */
export function holdContent(
  groups: SessionFolderTreeGroup[],
): Map<string, HeldSessionContent> {
  const content = new Map<string, HeldSessionContent>();
  const walk = (node: SessionTreeNode) => {
    const session = node.session;
    content.set(session.ref, {
      updatedAt: session.updatedAt,
      status: session.status,
      ...(session.attention ? { attention: session.attention } : {}),
    });
    node.children.forEach(walk);
  };
  groups.forEach((group) => group.nodes.forEach(walk));
  return content;
}

/**
 * Count sessions that changed content and would move in the live order, plus
 * new sessions. A content change that does not reorder the row is not counted;
 * the row already updated in place.
 */
export function holdPending(
  liveGroups: SessionFolderTreeGroup[],
  heldGroups: SessionFolderTreeGroup[],
  content: Map<string, HeldSessionContent>,
): { pending: number; attention: number } {
  const livePositions = groupPositions(liveGroups);
  const heldPositions = groupPositions(heldGroups);
  let pending = 0;
  let attention = 0;
  const walk = (node: SessionTreeNode) => {
    const session = node.session;
    const prior = content.get(session.ref);
    const changed =
      !prior ||
      prior.updatedAt !== session.updatedAt ||
      prior.status !== session.status ||
      Boolean(prior.attention) !== Boolean(session.attention);
    const heldAt = heldPositions.get(session.ref);
    const liveAt = livePositions.get(session.ref);
    if (changed && (heldAt === undefined || heldAt !== liveAt)) pending += 1;
    if (session.attention && !prior?.attention) attention += 1;
    node.children.forEach(walk);
  };
  liveGroups.forEach((group) => group.nodes.forEach(walk));
  return { pending, attention };
}
