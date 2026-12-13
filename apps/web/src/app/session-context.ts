import type { Session } from "@amoshydra/oktoso-contracts";
import type { SessionTreeNode } from "./session-tree";

export interface SessionFolderContext {
  /** The title exactly as the provider stored it. */
  rawTitle: string;
  /** The task half after a leading `Folder - ` prefix is lifted. */
  title: string;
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
 * Split a manually prefixed title into a folder label and a task title.
 *
 * This is intentionally an experiment: it trusts the leading `Folder - `
 * convention instead of guessing from the directory path, because a worktree
 * path often does not carry the parent repo name. The raw title is preserved.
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
  const title = match?.[2]?.trim() || rawTitle;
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
    title: prefix ? title : rawTitle,
    folder,
    segments,
    path: segments.join(" / "),
    projectPath: baseSegments.join(" / "),
    ...(repo ? { repo } : {}),
  };
}

/**
 * A row title for the experimental layouts. A and B intentionally lift the
 * leading folder prefix into the path; C and the shipped row keep the stored
 * title exactly as the provider wrote it.
 */
export function rowTitle(
  session: Session,
  layout?: "a" | "b" | "c",
): string {
  const context = sessionFolderContext(session);
  return layout === "a" || layout === "b" ? context.title : context.rawTitle;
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
  const list = [...groups.values()].sort(
    (left, right) => right.latestAt - left.latestAt,
  );
  for (const group of list) {
    group.sessions.sort((left, right) => right.updatedAt - left.updatedAt);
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
  const list = [...groups.values()].sort(
    (left, right) => right.latestAt - left.latestAt,
  );
  for (const group of list) {
    group.nodes.sort((left, right) => right.latestAt - left.latestAt);
  }
  return list;
}
