import type { Session } from "@amoshydra/oktoso-contracts";

export const HIDDEN_SECTIONS_KEY = "oktoso-even-g2-hidden-sections";
const MAX_HIDDEN_SECTIONS = 100;

export interface SectionStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  removeItem(key: string): void;
}

const ORIGIN_LABELS: Record<string, string> = {
  telegram: "Telegram",
  cron: "Cron",
  oneshot: "One-shot",
};

function directoryName(directory: string | undefined): string | undefined {
  if (!directory) return undefined;
  const clean = directory.replace(/\/+$/, "");
  const name = clean.slice(clean.lastIndexOf("/") + 1);
  return name || undefined;
}

/**
 * Human label for the surface that owns a session. `api_server` is the hub's
 * own surface and falls through to `No project`.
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

export interface SessionSection {
  /** Provider-scoped folder key, matching the web folder grouping shape. */
  key: string;
  providerID: string;
  /** Project or directory leaf, then origin label, then `No project`. */
  path: string;
}

/**
 * The provider-scoped section a session belongs to.
 *
 * Project and directory stay the working context; origin is a fallback label
 * for messaging and scheduled sessions, never a project of its own.
 */
export function sessionSection(
  session: Pick<Session, "providerID" | "project" | "directory" | "origin">,
): SessionSection {
  const namedProject =
    session.project?.trim() || directoryName(session.directory);
  const raw = namedProject || originLabel(session.origin) || "No project";
  const segments = raw
    .split("/")
    .map((part) => part.trim())
    .filter(Boolean);
  const path = segments.length > 0 ? segments.join(" / ") : raw;
  return {
    key: `${session.providerID}:${path}`,
    providerID: session.providerID,
    path,
  };
}

export function isSessionVisible(
  session: Pick<Session, "providerID" | "project" | "directory" | "origin">,
  hiddenSections: ReadonlySet<string>,
): boolean {
  if (hiddenSections.size === 0) return true;
  return !hiddenSections.has(sessionSection(session).key);
}

export function filterVisibleSessions<T extends Session>(
  sessions: readonly T[],
  hiddenSections: ReadonlySet<string>,
): T[] {
  if (hiddenSections.size === 0) return [...sessions];
  return sessions.filter((session) => isSessionVisible(session, hiddenSections));
}

export interface SessionSectionSummary extends SessionSection {
  count: number;
  latestAt: number;
  hidden: boolean;
}

/** Sections present in the loaded session window, newest section first. */
export function collectSessionSections(
  sessions: readonly Session[],
  hiddenSections: ReadonlySet<string> = new Set(),
): SessionSectionSummary[] {
  const sections = new Map<string, SessionSectionSummary>();
  for (const session of sessions) {
    const section = sessionSection(session);
    const existing = sections.get(section.key);
    if (existing) {
      existing.count += 1;
      existing.latestAt = Math.max(existing.latestAt, session.updatedAt);
    } else {
      sections.set(section.key, {
        ...section,
        count: 1,
        latestAt: session.updatedAt,
        hidden: hiddenSections.has(section.key),
      });
    }
  }
  return [...sections.values()].sort(
    (left, right) =>
      right.latestAt - left.latestAt ||
      left.path.localeCompare(right.path) ||
      left.providerID.localeCompare(right.providerID),
  );
}

export function sessionSectionDisplay(
  section: Pick<SessionSection, "path" | "providerID">,
  providerName?: string,
): string {
  const provider = providerName?.trim() || section.providerID;
  return `${section.path} · ${provider}`;
}

function browserStorage(): SectionStorage | undefined {
  if (typeof window === "undefined") return undefined;
  try {
    return window.localStorage;
  } catch {
    return undefined;
  }
}

export function loadHiddenSections(
  storage: SectionStorage | undefined = browserStorage(),
): Set<string> {
  if (!storage) return new Set();
  try {
    const raw = storage.getItem(HIDDEN_SECTIONS_KEY);
    if (!raw) return new Set();
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return new Set();
    return new Set(
      parsed
        .filter((value): value is string => typeof value === "string")
        .map((value) => value.trim())
        .filter(Boolean)
        .slice(-MAX_HIDDEN_SECTIONS),
    );
  } catch {
    return new Set();
  }
}

export function saveHiddenSections(
  sections: ReadonlySet<string>,
  storage: SectionStorage | undefined = browserStorage(),
): void {
  if (!storage) return;
  try {
    storage.setItem(
      HIDDEN_SECTIONS_KEY,
      JSON.stringify([...sections].slice(-MAX_HIDDEN_SECTIONS)),
    );
  } catch {
    // Storage can be unavailable or full; filtering still works in memory.
  }
}
