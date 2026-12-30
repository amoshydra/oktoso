import type {
  BranchPoint,
  CreateSessionInput,
  EditMessageInput,
  ForkInput,
  Message,
  MessagePage,
  MessagesQuery,
  ProviderOptions,
  RetryPreview,
  SearchResult,
  SendDelivery,
  SendInput,
  SendResult,
  Session,
  SessionHistory,
  SessionLineage,
  SessionLineageNode,
  SessionListQuery,
  SessionMoveInput,
  SessionPage,
  SessionSelectionInput,
  SessionWarning,
} from "@amoshydra/oktoso-contracts";
import {
  artifactReferencesFromMessages,
  resolveArtifactPath,
  type ArtifactOperation,
  type ArtifactReference,
  type FileMatch,
  type FileResolution,
} from "@amoshydra/oktoso-contracts";
import { posix } from "node:path";
import {
  ProviderError,
  type ProviderAdapter,
  type ProviderFileRequest,
  type ProviderInboxItem,
  type ProviderResource,
  type ProviderResourceOpen,
  type ProviderSyntheticInput,
} from "@amoshydra/oktoso-providers";
import { AppError, badRequest, conflict, notFound, notImplemented } from "../domain/errors";
import { mediaMaxBytes, openBufferedResource } from "../http/resource-response";
import type { EventBus } from "./event-bus";
import type { Logger } from "../lib/logger";
import type { StateStore, WorkspaceArchive } from "@amoshydra/oktoso-storage";
import type { AttachmentStore } from "./attachment-store";
import { compactMessagePage } from "./message-media";
import { snippetAround, tokenize } from "./search-index";
import type { TranscriptCacheService } from "./transcript-cache";
import type { ProviderRegistry } from "./provider-registry";
import {
  DEFAULT_SESSION_COLD_START_MS,
  DEFAULT_SYNC_TIMEOUT_MS,
  operationSignal,
  providerOfflineError,
  providerUnavailableReason,
  syncSignal,
  waitAtMost,
} from "./provider-sync";

/** A provider that advertises file reads; `fileRequest` guarantees `readFile`. */
type FileAdapter = ProviderAdapter &
  Required<Pick<ProviderAdapter, "readFile">>;

export interface MessageReadOptions {
  /** Optional caller cancellation, combined with the provider operation timeout. */
  signal?: AbortSignal;
  /** Projection scans can skip transcript-cache write-through. */
  recordTranscript?: boolean;
}

function toLineageNode(
  session: Session,
  depth: number,
  current: boolean,
): SessionLineageNode {
  return {
    ref: session.ref,
    title: session.title,
    ...(session.parentRef ? { parentRef: session.parentRef } : {}),
    ...(session.forkRef ? { forkRef: session.forkRef } : {}),
    providerID: session.providerID,
    ...(session.project ? { project: session.project } : {}),
    status: session.status,
    createdAt: session.createdAt,
    updatedAt: session.updatedAt,
    depth,
    current,
  };
}

/**
 * The edge that joins a session to its family. Subagent children use
 * `parentRef`; provider-native forks use `forkRef`. A session with both is
 * treated as a subagent first so the Sessions tree and lineage agree.
 */
function familyParentRef(session: Session): string | undefined {
  return session.parentRef ?? session.forkRef;
}

/**
 * A provider can report a parent as idle while one of its subagents is still
 * running: the parent's own turn has finished, but the family is active. For
 * status purposes a running descendant makes every ancestor running, and the
 * ancestor carries the descendant count so clients can show a delegated mark
 * instead of the solid mark of a session running its own turn. A session that
 * is already running keeps the solid mark: its own work is the source.
 *
 * Error is not inherited: a failed child does not turn a successful parent
 * into an error, because the parent may have handled the failure and
 * completed.
 */
export function withRunningDescendants(sessions: Session[]): Session[] {
  const byRef = new Map(sessions.map((session) => [session.ref, session]));
  const children = new Map<string, string[]>();
  for (const session of sessions) {
    if (!session.parentRef) continue;
    const list = children.get(session.parentRef) ?? [];
    list.push(session.ref);
    children.set(session.parentRef, list);
  }

  const active = new Set<string>();
  const upgraded = new Set<string>();

  for (const session of sessions) {
    if (session.status !== "running") continue;
    active.add(session.ref);
    const seen = new Set<string>([session.ref]);
    let parentRef = session.parentRef;
    while (parentRef && !seen.has(parentRef)) {
      const parent = byRef.get(parentRef);
      if (!parent || parent.status === "offline") break;
      seen.add(parent.ref);
      active.add(parent.ref);
      if (parent.status !== "running") upgraded.add(parent.ref);
      parentRef = parent.parentRef;
    }
  }

  if (upgraded.size === 0) return sessions;
  return sessions.map((session) => {
    if (!upgraded.has(session.ref)) return session;
    // Count direct subagent branches that are active. That is the same unit
    // as the row's disclosure ("N subagents · M running").
    const runningSubagents = (children.get(session.ref) ?? []).filter((ref) =>
      active.has(ref),
    ).length;
    return {
      ...session,
      status: "running",
      runningSubagents,
    };
  });
}

export interface SessionServiceOptions {
  ttlMs?: number;
  now?: () => number;
  store?: StateStore;
  attachments?: AttachmentStore;
  /** Optional write-through transcript cache; the provider stays authoritative. */
  transcripts?: TranscriptCacheService;
  syncTimeoutMs?: number;
  coldStartWaitMs?: number;
  /** Provider-host directories allowed in addition to session/project roots. */
  previewRoots?: string[];
  /** Bus for hub-owned changes that no provider event will announce. */
  events?: Pick<EventBus, "publish">;
}

type CursorValue =
  | { v: 1; offset: number }
  | { v: 2; updatedAt: number; ref: string };

const DEFAULT_LIMIT = 50;
const MAX_LIMIT = 200;
/** Bound one provider sync while allowing histories far beyond a single page. */
const MAX_SYNC_PAGES = 100;
const MAX_LINEAGE_DEPTH = 25;
const MAX_LINEAGE_NODES = 100;
/** Lineage pages the current provider; 20 pages of 200 is the scan cap. */
const MAX_LINEAGE_SCAN_PAGES = 20;
const FILE_ROOT_TTL_MS = 60_000;
const FILE_ARTIFACT_TTL_MS = 30_000;
const MAX_FILE_ACCESS_ENTRIES = 100;
const MAX_ARTIFACT_PAGES = 10;
const FILE_SEARCH_WARN_INTERVAL_MS = 60_000;

export class SessionService {
  private readonly sessions = new Map<string, Session>();
  private readonly ttlMs: number;
  private readonly now: () => number;
  private readonly store?: StateStore;
  private readonly attachments?: AttachmentStore;
  private readonly transcripts?: TranscriptCacheService;
  private readonly events?: Pick<EventBus, "publish">;
  private readonly syncTimeoutMs: number;
  private readonly coldStartWaitMs: number;
  private readonly previewRoots: string[];
  private readonly rootCache = new Map<
    string,
    { at: number; roots: string[] }
  >();
  private readonly artifactCache = new Map<
    string,
    { at: number; paths: Set<string>; references: ArtifactReference[] }
  >();
  private readonly artifactToolSignatures = new Map<string, string>();
  private readonly fileSearchWarnedAt = new Map<string, number>();
  private readonly fileResolutionCounters = {
    searches: 0,
    searchFailures: 0,
    artifactFetches: 0,
    resolved: 0,
    ambiguous: 0,
    notFound: 0,
  };
  private lastSyncAt = 0;
  private synced = false;
  private refreshing?: Promise<void>;

  constructor(
    private readonly registry: ProviderRegistry,
    private readonly logger: Logger,
    options: SessionServiceOptions = {},
  ) {
    this.ttlMs = options.ttlMs ?? 30_000;
    this.now = options.now ?? Date.now;
    this.store = options.store;
    this.attachments = options.attachments;
    this.transcripts = options.transcripts;
    this.events = options.events;
    this.previewRoots = (options.previewRoots ?? [])
      .map(absoluteRoot)
      .filter((root): root is string => Boolean(root));
    this.syncTimeoutMs = options.syncTimeoutMs ?? DEFAULT_SYNC_TIMEOUT_MS;
    this.coldStartWaitMs =
      options.coldStartWaitMs ?? DEFAULT_SESSION_COLD_START_MS;
  }

  get sessionCount(): number {
    return this.sessions.size;
  }

  get lastSync(): number {
    return this.lastSyncAt;
  }

  /** Runtime counters for the short file mention resolver. */
  fileResolutionStats(): {
    searches: number;
    searchFailures: number;
    artifactFetches: number;
    resolved: number;
    ambiguous: number;
    notFound: number;
  } {
    return { ...this.fileResolutionCounters };
  }

  cached(): Session[] {
    // Archived sessions stay out of attention, shells, and metrics.
    return [...this.sessions.values()].filter(
      (session) => !this.sessionArchiveRecord(session.ref),
    );
  }

  async refresh(): Promise<void> {
    if (this.refreshing) return this.refreshing;

    const run = (async () => {
      const wasSynced = this.synced;
      const changed = new Map<string, Session>();
      const adapters = this.registry
        .adapters()
        .filter(
          (adapter) =>
            !providerUnavailableReason(this.registry, adapter.id),
        );
      const gone = new Set<string>();
      await Promise.allSettled(
        adapters.map(async (adapter) => {
          try {
            const synced: Session[] = [];
            const seenCursors = new Set<string>();
            let cursor: string | undefined;
            let complete = false;
            for (let pageIndex = 0; pageIndex < MAX_SYNC_PAGES; pageIndex += 1) {
              const page = await adapter.listSessions(
                {
                  limit: MAX_LIMIT,
                  ...(cursor ? { cursor } : {}),
                },
                syncSignal(this.registry, adapter.id, this.syncTimeoutMs),
              );
              synced.push(...page.data);
              const next = page.cursor.next ?? undefined;
              if (!next) {
                complete = true;
                break;
              }
              if (seenCursors.has(next)) break;
              seenCursors.add(next);
              cursor = next;
            }
            const refs = new Set<string>();
            for (const session of synced) {
              refs.add(session.ref);
              const cached = this.sessions.get(session.ref);
              if (cached && cached.title !== session.title) {
                // A provider-side rename does not bump the revision. Reindex
                // before caching so a failure is retried on the next refresh.
                await this.transcripts
                  ?.retitle(session.ref, session.title, session.updatedAt)
                  .catch(() => undefined);
              }
              const next = this.applyReadMarker(
                this.carryWorkspace(session),
              );
              // Foreign-origin providers (for example Hermes/Telegram) have
              // no live stream for turns the hub did not start. A sync diff
              // is their only change notification; emit one debounced
              // session.updated so transcripts and handoff capture catch up.
              if (
                wasSynced &&
                (!cached ||
                  cached.updatedAt !== next.updatedAt ||
                  cached.status !== next.status ||
                  cached.title !== next.title ||
                  cached.readOnly !== next.readOnly)
              ) {
                changed.set(next.ref, next);
              }
              this.sessions.set(session.ref, next);
            }
            // The provider is authoritative for its own sessions. Drop cached
            // rows it no longer reports, but never drop rows for a provider
            // that failed, was skipped, or did not finish paging.
            if (complete) {
              for (const [ref, session] of this.sessions) {
                if (session.providerID === adapter.id && !refs.has(ref)) {
                  this.sessions.delete(ref);
                  gone.add(ref);
                }
              }
            }
            this.synced = true;
          } catch (error) {
            this.logger.warn("Session sync failed", {
              providerID: adapter.id,
              error: error instanceof Error ? error.message : String(error),
            });
          }
        }),
      );

      if (gone.size > 0) {
        for (const ref of gone) {
          this.rootCache.delete(ref);
          this.artifactCache.delete(ref);
          this.artifactToolSignatures.delete(ref);
          void this.transcripts?.forget(ref).catch(() => undefined);
        }
        if (this.store) {
          await this.store.update((state) => {
            for (const ref of gone) {
              delete state.sessionArchives[ref];
              delete state.workspaceArchives[ref];
              for (const [id, ack] of Object.entries(state.attention)) {
                if (ack.sessionRef === ref) delete state.attention[id];
              }
            }
          });
        }
      }
      this.lastSyncAt = this.now();
      this.synced = true;
      if (wasSynced) {
        for (const session of changed.values()) {
          this.publishSessionEvent(
            "session.updated",
            session.ref,
            session,
            "session.sync",
          );
        }
      }
    })();

    this.refreshing = run;
    try {
      await run;
    } finally {
      this.refreshing = undefined;
    }
  }

  private startRefresh(): Promise<void> {
    return this.refresh().catch((error) => {
      this.logger.warn("Session refresh failed", {
        error: error instanceof Error ? error.message : String(error),
      });
    });
  }

  async list(query: SessionListQuery): Promise<SessionPage> {
    const search = query.q?.trim();
    if (search) return this.searchSessions(query, search);

    if (!this.synced || this.now() - this.lastSyncAt >= this.ttlMs) {
      const refresh = this.startRefresh();
      if (!this.synced) {
        await waitAtMost(refresh, this.coldStartWaitMs);
      } else {
        void refresh;
      }
      // Warm cache: return immediately while the refresh continues in the
      // background. Slow or offline providers must not hold up the response.
    }
    const visible = [...this.sessions.values()].map((session) =>
      this.withSessionArchive(this.withArchive(session)),
    );
    return this.paginate(
      this.filterSessions(withRunningDescendants(visible), query),
      query,
    );
  }

  private archiveRecord(ref: string): WorkspaceArchive | undefined {
    return this.store?.getState().workspaceArchives[ref];
  }

  private sessionArchiveRecord(ref: string) {
    return this.store?.getState().sessionArchives[ref];
  }

  /** Overlay the hub-owned session archive; the provider session is untouched. */
  private withSessionArchive(session: Session): Session {
    const archive = this.sessionArchiveRecord(session.ref);
    return archive
      ? {
          ...session,
          archived: true,
          archivedAt: archive.archivedAt,
          unread: false,
          attention: undefined,
        }
      : session;
  }

  /**
   * Provider list rows never carry the workspace probe. Keep the last known
   * result so a background refresh cannot erase it from the list; opening the
   * session again is what re-probes it.
   */
  private carryWorkspace(session: Session): Session {
    if (session.workspace) return session;
    const cached = this.sessions.get(session.ref);
    return cached?.workspace
      ? { ...session, workspace: cached.workspace }
      : session;
  }

  /** Overlay the hub-owned archive without replacing an attached session. */
  private withArchive(session: Session): Session {
    const archive = this.archiveRecord(session.ref);
    if (!archive) return session;
    if (session.workspace?.state === "attached") return session;
    session.workspace = archive;
    session.unread = false;
    session.attention = undefined;
    return session;
  }

  private async clearArchive(ref: string): Promise<void> {
    if (!this.store?.getState().workspaceArchives[ref]) return;
    await this.store.update((state) => {
      delete state.workspaceArchives[ref];
    });
  }

  private filterSessions(
    data: Session[],
    query: SessionListQuery,
  ): Session[] {
    let filtered = data;
    if (!query.includeArchived) {
      filtered = filtered.filter(
        (session) => !this.sessionArchiveRecord(session.ref),
      );
    }
    if (query.scope === "root") {
      filtered = filtered.filter((session) => !session.parentRef);
    }
    if (query.provider) {
      filtered = filtered.filter(
        (session) => session.providerID === query.provider,
      );
    }
    if (query.project) {
      filtered = filtered.filter(
        (session) => session.project === query.project,
      );
    }
    if (query.status) {
      filtered = filtered.filter(
        (session) => session.status === query.status,
      );
    }
    filtered.sort(
      (left, right) =>
        right.updatedAt - left.updatedAt || left.ref.localeCompare(right.ref),
    );
    return filtered;
  }

  private paginate(
    data: Session[],
    query: SessionListQuery,
  ): SessionPage {
    const cursor = decodeCursor(query.cursor);
    const limit = clampLimit(query.limit);
    if (cursor?.v === 1) {
      // A cursor from before the keyset format survives in client caches.
      const page = data.slice(cursor.offset, cursor.offset + limit);
      const nextOffset = cursor.offset + limit;
      return {
        data: page,
        cursor: {
          next: nextOffset < data.length ? encodeOffsetCursor(nextOffset) : null,
          previous:
            cursor.offset > 0
              ? encodeOffsetCursor(Math.max(0, cursor.offset - limit))
              : null,
        },
      };
    }

    // Keyset: the next page starts strictly after the last row, by the same
    // comparator the list is sorted with. A row that moves while the user pages
    // can no longer shift every row below it.
    const anchor = cursor;
    const start = anchor
      ? data.findIndex(
          (session) =>
            session.updatedAt < anchor.updatedAt ||
            (session.updatedAt === anchor.updatedAt &&
              session.ref.localeCompare(anchor.ref) > 0),
        )
      : 0;
    const remaining = start < 0 ? [] : data.slice(start);
    const page = remaining.slice(0, limit);
    const last = page.at(-1);
    return {
      data: page,
      cursor: {
        next:
          remaining.length > limit && last
            ? encodeCursor(last.updatedAt, last.ref)
            : null,
        previous: null,
      },
    };
  }

  private async searchSessions(
    query: SessionListQuery,
    search: string,
  ): Promise<SessionPage> {
    const limit = clampLimit(query.limit);
    const needle = search.toLowerCase();
    const merged = new Map<string, Session>();

    // Start with recent cache matches, then let provider results replace them.
    for (const session of this.sessions.values()) {
      if (matchesSearch(session, needle)) {
        merged.set(
          session.ref,
          this.withSessionArchive(this.withArchive(session)),
        );
      }
    }

    const adapters = this.registry
      .adapters()
      .filter(
        (adapter) =>
          (!query.provider || adapter.id === query.provider) &&
          !providerUnavailableReason(this.registry, adapter.id),
      );

    const warnings: SessionWarning[] = [];
    const results = await Promise.all(
      adapters.map(async (adapter) => {
        try {
          const page = await adapter.listSessions(
            { q: search, limit },
            syncSignal(this.registry, adapter.id, this.syncTimeoutMs),
          );
          return { page };
        } catch (error) {
          const message =
            error instanceof Error ? error.message : String(error);
          warnings.push({ providerID: adapter.id, message });
          this.logger.warn("Session search failed", {
            provider: adapter.id,
            error: message,
          });
          return { page: undefined };
        }
      }),
    );

    for (const result of results) {
      if (!result.page) continue;
      for (const session of result.page.data) {
        merged.set(
          session.ref,
          this.withSessionArchive(
            this.withArchive(this.applyReadMarker(session)),
          ),
        );
      }
    }

    // Provider cursors are opaque, so cross-provider search stays single-page.
    return {
      data: this.filterSessions(
        withRunningDescendants([...merged.values()]),
        query,
      ).slice(0, limit),
      cursor: { next: null, previous: null },
      ...(warnings.length > 0 ? { warnings } : {}),
    };
  }

  /** Cached session metadata; never asks the provider. */
  peek(ref: string): Session | undefined {
    return this.sessions.get(ref);
  }

  /** Cached status including activity in running subagent descendants. */
  statusFor(ref: string): Session["status"] | undefined {
    const session = this.sessions.get(ref);
    return session ? this.withFamilyStatus(session).status : undefined;
  }

  /** Hub-owned archive flag, for services that read the cache directly. */
  isArchived(ref: string): boolean {
    return Boolean(this.sessionArchiveRecord(ref));
  }

  /** Provider metadata for callers that only need capabilities. */
  providerInfo(providerID: string): { id: string; create: boolean } | undefined {
    const adapter = this.registry.adapter(providerID);
    if (!adapter) return undefined;
    return {
      id: adapter.id,
      create: Boolean(adapter.capabilities.create),
    };
  }

  /** Every configured provider, including one with no loaded sessions yet. */
  providerList(): Array<{ id: string; create: boolean }> {
    return this.registry.adapters().map((adapter) => ({
      id: adapter.id,
      create: Boolean(adapter.capabilities.create),
    }));
  }

  async get(ref: string): Promise<Session> {
    const adapter = this.adapterForRef(ref);
    if (!adapter) {
      const cached = this.sessions.get(ref);
      if (!cached) throw notFound("Session not found");
      return this.withSessionArchive(this.withFamilyStatus(cached));
    }

    const unavailable = providerUnavailableReason(this.registry, adapter.id);
    if (unavailable) {
      const cached = this.sessions.get(ref);
      if (cached) {
        return this.withSessionArchive(
          this.withFamilyStatus(this.withArchive(cached)),
        );
      }
      throw providerOfflineError(adapter.id, unavailable);
    }

    try {
      const signal = operationSignal(this.registry, adapter.id, 15_000);
      // The workspace probe only needs the ref; run it alongside the session
      // read instead of adding a second provider round trip.
      const sessionPromise = adapter.getSession(ref, signal);
      const workspacePromise =
        adapter.capabilities?.workspace && adapter.workspaceStatus
          ? adapter.workspaceStatus(ref, signal).catch(() => undefined)
          : Promise.resolve(undefined);
      const [rawSession, workspace] = await Promise.all([
        sessionPromise,
        workspacePromise,
      ]);
      const session = this.applyReadMarker(rawSession);
      if (workspace) session.workspace = workspace;
      const archive = this.archiveRecord(ref);
      if (archive) {
        if (session.workspace?.state === "attached") {
          await this.clearArchive(ref);
        } else {
          session.workspace = archive;
          session.unread = false;
          session.attention = undefined;
        }
      }
      this.sessions.set(session.ref, session);
      return this.withSessionArchive(this.withFamilyStatus(session));
    } catch (error) {
      if (error instanceof ProviderError && error.code === "not_found") {
        // The provider deleted the session. Do not keep a cached zombie that
        // still reports its last status or appears in search forever.
        this.sessions.delete(ref);
        await this.transcripts?.forget(ref).catch(() => undefined);
        if (this.store) {
          await this.store.update((state) => {
            delete state.sessionArchives[ref];
            delete state.workspaceArchives[ref];
            for (const [id, ack] of Object.entries(state.attention)) {
              if (ack.sessionRef === ref) delete state.attention[id];
            }
          });
        }
        throw error;
      }
      const cached = this.sessions.get(ref);
      if (cached) {
        return this.withSessionArchive(
          this.withFamilyStatus(this.withArchive(cached)),
        );
      }
      throw error;
    }
  }

  /**
   * The status a caller should show for one session: its own status, upgraded
   * to running while any descendant is active. The cache keeps the provider's
   * raw status so a refresh can still report the run that actually ended.
   */
  private withFamilyStatus(session: Session): Session {
    const all = new Map(this.sessions);
    all.set(session.ref, session);
    return (
      withRunningDescendants([...all.values()]).find(
        (candidate) => candidate.ref === session.ref,
      ) ?? session
    );
  }

  /**
   * Archive a session whose checkout is already gone. The hub keeps the
   * transcript and move destinations; no worktree is deleted here.
   */
  async archive(ref: string): Promise<Session> {
    const session = await this.get(ref);
    if (session.workspace?.state === "archived") return session;
    if (session.status === "running") {
      throw conflict("Archive waits for the current run to finish");
    }
    if (session.workspace?.state !== "missing") {
      throw conflict(
        "Only a session with a missing checkout can be archived in this phase",
      );
    }
    if (!this.store) {
      throw notImplemented("Archiving requires hub state");
    }
    const archive: WorkspaceArchive = {
      state: "archived",
      archivedAt: this.now(),
      ...(session.directory ? { lastDirectory: session.directory } : {}),
      ...(session.workspace.directories
        ? { directories: session.workspace.directories }
        : {}),
    };
    await this.store.update((state) => {
      state.workspaceArchives[session.ref] = archive;
    });
    session.workspace = archive;
    session.unread = false;
    session.attention = undefined;
    this.sessions.set(session.ref, session);
    this.publishSessionEvent("session.updated", session.ref, session);
    return session;
  }

  /** Return an archived session to the missing state without moving it. */
  async unarchive(ref: string): Promise<Session> {
    const archive = this.archiveRecord(ref);
    if (!archive) return this.get(ref);
    await this.clearArchive(ref);
    const cached = this.sessions.get(ref);
    if (cached) {
      cached.workspace = {
        state: "missing",
        ...(archive.directories ? { directories: archive.directories } : {}),
      };
      this.sessions.set(ref, cached);
    }
    const session = await this.get(ref);
    this.publishSessionEvent("session.updated", ref, session);
    return session;
  }

  /**
   * Hub-owned session archive. It hides the session from lists, attention,
   * shells, and search; the provider session and transcript stay intact.
   */
  async setArchived(ref: string, archived: boolean): Promise<Session> {
    if (!this.store) throw notImplemented("Session archive requires hub state");
    await this.get(ref);
    await this.store.update((state) => {
      if (archived) {
        state.sessionArchives[ref] = { archivedAt: this.now() };
      } else {
        delete state.sessionArchives[ref];
      }
    });
    const session = await this.get(ref);
    this.publishSessionEvent("session.updated", ref, session);
    return session;
  }

  /** Announce a hub-owned change that no provider event will publish. */
  private publishSessionEvent(
    type: "session.updated" | "session.deleted",
    ref: string,
    session?: Session,
    eventType: string = type,
  ): void {
    if (!this.events) return;
    void this.events
      .publish(
        type,
        {
          eventType,
          ...(session ? { session } : {}),
        },
        { sessionRef: ref },
      )
      .catch(() => undefined);
  }

  async delete(ref: string): Promise<void> {
    const adapter = this.adapterForRef(ref);
    if (!adapter) throw notFound("Session not found");
    if (!adapter.capabilities.delete || !adapter.deleteSession) {
      throw notImplemented("This provider does not support deleting sessions");
    }
    await this.ensureWritable(ref);
    this.assertProviderAvailable(adapter.id);
    try {
      await adapter.deleteSession(
        ref,
        operationSignal(this.registry, adapter.id, 15_000, 5_000),
      );
    } catch (error) {
      // The provider may have deleted it already; the local cleanup below is
      // still the desired end state.
      if (!(error instanceof ProviderError && error.code === "not_found")) {
        throw error;
      }
    }
    this.evictSession(ref);
    this.rootCache.delete(ref);
    this.artifactCache.delete(ref);
    this.artifactToolSignatures.delete(ref);
    await this.transcripts?.forget(ref).catch(() => undefined);
    if (this.store) {
      await this.store.update((state) => {
        delete state.readMarkers[ref];
        delete state.drafts[ref];
        delete state.workspaceArchives[ref];
        delete state.sessionArchives[ref];
        for (const [id, ack] of Object.entries(state.attention)) {
          if (ack.sessionRef === ref) delete state.attention[id];
        }
      });
    }
    this.publishSessionEvent("session.deleted", ref);
  }

  /** Remove a session and every cached child, so the list cannot show a zombie. */
  private evictSession(ref: string): void {
    this.sessions.delete(ref);
    for (const [childRef, session] of this.sessions) {
      if (session.parentRef === ref) this.evictSession(childRef);
    }
  }

  async rename(ref: string, title: string): Promise<Session> {
    const adapter = this.adapterForRef(ref);
    if (!adapter) throw notFound("Session not found");
    if (!adapter.capabilities.rename || !adapter.renameSession) {
      throw notImplemented("This provider does not support renaming sessions");
    }
    await this.ensureWritable(ref);
    this.assertProviderAvailable(adapter.id);
    const session = await adapter.renameSession(
      ref,
      title,
      operationSignal(this.registry, adapter.id, 15_000, 5_000),
    );
    const merged = this.applyReadMarker(this.carryWorkspace(session));
    this.sessions.set(session.ref, merged);
    await this.transcripts
      ?.retitle(session.ref, session.title, session.updatedAt)
      .catch(() => undefined);
    return merged;
  }

  /**
   * Move a session to another project directory. The transcript stays; the
   * provider changes the location used by future turns and file previews.
   */
  async move(ref: string, input: SessionMoveInput): Promise<Session> {
    const adapter = this.adapterForRef(ref);
    if (!adapter) throw notFound("Session not found");
    if (!adapter.capabilities.move || !adapter.moveSession) {
      throw notImplemented("This provider does not support moving sessions");
    }
    await this.ensureWritable(ref);
    this.assertProviderAvailable(adapter.id);
    const session = await adapter.moveSession(
      ref,
      input,
      operationSignal(this.registry, adapter.id, 30_000, 5_000),
    );
    await this.clearArchive(ref).catch(() => undefined);
    session.workspace = { state: "attached" };
    this.sessions.set(session.ref, session);
    this.rootCache.delete(ref);
    this.artifactCache.delete(ref);
    this.artifactToolSignatures.delete(ref);
    return session;
  }

  /**
   * Return the last synced session without touching the provider. Read-path
   * callers use this for cheap metadata on a latency budget.
   */
  cachedSession(ref: string): Session | undefined {
    return this.sessions.get(ref);
  }

  async messages(
    ref: string,
    query: MessagesQuery,
    options: MessageReadOptions = {},
  ): Promise<MessagePage> {
    const adapter = this.adapterForRef(ref);
    if (!adapter) {
      const session = this.sessions.get(ref);
      if (!session) throw notFound("Session not found");
      return { data: [], cursor: { next: null, previous: null } };
    }
    this.assertProviderAvailable(adapter.id);
    const timeoutSignal = operationSignal(this.registry, adapter.id, 15_000);
    const signal = options.signal
      ? AbortSignal.any([timeoutSignal, options.signal])
      : timeoutSignal;
    const page = query.after
      ? await this.messagesAfter(adapter, ref, query, signal)
      : await adapter.getMessages(ref, query, signal);
    // A transcript read that carries new or changed tool parts invalidates the
    // artifact cache without making every streaming refresh refetch it.
    const signature = toolPartSignature(page.data);
    if (signature && this.artifactToolSignatures.get(ref) !== signature) {
      this.artifactCache.delete(ref);
      if (this.artifactToolSignatures.size >= MAX_FILE_ACCESS_ENTRIES) {
        this.artifactToolSignatures.clear();
      }
      this.artifactToolSignatures.set(ref, signature);
    }
    // Write-through only. A cache failure must never fail a transcript read,
    // and the provider response is what the client sees.
    const session = this.sessions.get(ref);
    if (this.transcripts && session && options.recordTranscript !== false) {
      // Fire and forget: the provider response is what the client waits for.
      void this.transcripts.record(session, page, query).catch((error: unknown) => {
        this.logger.warn("Transcript cache write failed", {
          ref,
          error: error instanceof Error ? error.message : String(error),
        });
      });
    }
    return this.attachments
      ? compactMessagePage(page, this.attachments)
      : page;
  }

  /**
   * Read recent text-bearing message data for background search indexing.
   * Unlike `messages`, this does not write the transcript cache or materialize
   * embedded media; callers project text parts and discard the rest.
   */
  async indexMessages(
    ref: string,
    options: { maxPages?: number; maxMessages?: number; signal?: AbortSignal } = {},
  ): Promise<{ messages: Message[]; complete: boolean }> {
    const adapter = this.adapterForRef(ref);
    if (!adapter) throw notFound("Session not found");
    this.assertProviderAvailable(adapter.id);
    const timeoutSignal = operationSignal(this.registry, adapter.id, 20_000, 5_000);
    const signal = options.signal
      ? AbortSignal.any([timeoutSignal, options.signal])
      : timeoutSignal;
    const maxPages = Math.max(1, options.maxPages ?? 2);
    const maxMessages = Math.max(1, options.maxMessages ?? 400);
    const collected: Message[] = [];
    let cursor: string | undefined;
    let complete = false;
    for (let pageIndex = 0; pageIndex < maxPages; pageIndex += 1) {
      const page = await adapter.getMessages(
        ref,
        {
          limit: 200,
          order: "desc",
          ...(cursor ? { cursor } : {}),
        },
        signal,
      );
      collected.push(...page.data);
      if (collected.length >= maxMessages) break;
      const next = page.cursor.next ?? undefined;
      if (!next) {
        complete = true;
        break;
      }
      if (page.data.length === 0) break;
      cursor = next;
    }
    return {
      messages: [...collected.slice(0, maxMessages)].reverse(),
      complete,
    };
  }

  /**
   * Bounded on-demand message search over recent sessions not present in the
   * local index. Nothing is persisted; callers receive partial results with a
   * `complete` flag when the session/time budget was exhausted.
   */
  async deepSearchMessages(options: {
    q: string;
    provider?: string;
    status?: Session["status"];
    limit?: number;
    maxSessions?: number;
    timeoutMs?: number;
    signal?: AbortSignal;
  }): Promise<{ data: SearchResult[]; scanned: number; complete: boolean }> {
    const terms = [...new Set(tokenize(options.q))];
    if (terms.length === 0) {
      return { data: [], scanned: 0, complete: true };
    }
    const maxSessions = Math.max(1, options.maxSessions ?? 40);
    const page = await this.list({
      limit: MAX_LIMIT,
      ...(options.provider ? { provider: options.provider } : {}),
      ...(options.status ? { status: options.status } : {}),
    });
    let complete = page.cursor.next === null;
    const candidates = page.data.slice(0, maxSessions);
    if (page.data.length > candidates.length) complete = false;

    const timeout = AbortSignal.timeout(options.timeoutMs ?? 20_000);
    const signal = options.signal
      ? AbortSignal.any([options.signal, timeout])
      : timeout;
    const rows: SearchResult[] = [];
    let scanned = 0;
    let failed = 0;
    let next = 0;
    const worker = async (): Promise<void> => {
      for (;;) {
        if (signal.aborted) return;
        const index = next;
        next += 1;
        const session = candidates[index];
        if (!session) return;
        try {
          const result = await this.indexMessages(session.ref, {
            maxPages: 2,
            maxMessages: 200,
            signal,
          });
          if (signal.aborted) return;
          scanned += 1;
          for (const message of result.messages) {
            const text = message.parts
              .flatMap((part) => (part.type === "text" ? [part.text] : []))
              .join("\n")
              .trim();
            if (!text) continue;
            const lower = text.toLowerCase();
            if (!terms.every((term) => lower.includes(term))) continue;
            let occurrences = 0;
            for (const term of terms) {
              let from = 0;
              for (;;) {
                const found = lower.indexOf(term, from);
                if (found < 0) break;
                occurrences += 1;
                from = found + term.length;
              }
            }
            rows.push({
              ref: session.ref,
              title: session.title,
              providerID: session.providerID,
              ...(session.project ? { project: session.project } : {}),
              ...(session.directory ? { directory: session.directory } : {}),
              updatedAt: session.updatedAt,
              snippet: snippetAround(text, options.q),
              match: "message",
              messageID: message.id,
              role: message.role,
              createdAt: message.createdAt,
              score: occurrences,
            });
          }
        } catch {
          if (!signal.aborted) failed += 1;
        }
      }
    };
    await Promise.all(Array.from({ length: Math.min(3, candidates.length) }, worker));
    if (signal.aborted || failed > 0 || scanned < candidates.length) {
      complete = false;
    }
    return { data: rows, scanned, complete };
  }

  /**
   * Return only messages newer than `after` without exposing a new provider
   * cursor shape. Providers stay authoritative: we walk backwards from the
   * newest page until the anchor is found, bounded so an unknown anchor cannot
   * scan a whole history.
   */
  private async messagesAfter(
    adapter: ProviderAdapter,
    ref: string,
    query: MessagesQuery,
    signal: AbortSignal,
  ): Promise<MessagePage> {
    const limit = Math.min(Math.max(query.limit ?? 50, 1), 200);
    const collected: Message[] = [];
    let cursor: string | undefined;
    for (let pageIndex = 0; pageIndex < 5; pageIndex += 1) {
      const page = await adapter.getMessages(
        ref,
        {
          limit: 200,
          order: "desc",
          ...(cursor ? { cursor } : {}),
        },
        signal,
      );
      const anchorIndex = page.data.findIndex(
        (message) => message.id === query.after,
      );
      if (anchorIndex >= 0) {
        collected.push(
          ...page.data.slice(0, query.includeLast ? anchorIndex + 1 : anchorIndex),
        );
        break;
      }
      collected.push(...page.data);
      if (collected.length >= limit) break;
      cursor = page.cursor.next ?? undefined;
      if (!cursor || page.data.length === 0) break;
    }
    const newestFirst = collected.slice(0, limit);
    return {
      data: query.order === "asc" ? [...newestFirst].reverse() : newestFirst,
      cursor: { next: null, previous: null },
    };
  }

  /**
   * Read a file from a session's working directory.
   *
   * The provider owns the filesystem, so the hub asks it to resolve the path
   * instead of reading the host disk. `path` is jailed to the session directory
   * before it reaches the adapter.
   */
  async readFile(ref: string, path: string): Promise<ProviderResource> {
    const { adapter, input } = await this.fileRequest(ref, path);
    return adapter.readFile(
      input,
      operationSignal(this.registry, adapter.id, 20_000),
    );
  }

  /**
   * Stream a session file, forwarding a seek upstream.
   *
   * Browsers seek media with `Range`. Asking the provider for that slice keeps
   * the hub from pulling a 100 MB clip again for every seek. Only the provider
   * *answer* is on a timeout; the body is relayed under its own stream deadline
   * so a long video is not cut off at the read timeout.
   */
  async openFile(
    ref: string,
    path: string,
    options: { range?: string; signal?: AbortSignal } = {},
  ): Promise<ProviderResourceOpen> {
    const { adapter, input } = await this.fileRequest(ref, path);
    const request = options.range ? { ...input, range: options.range } : input;
    if (!adapter.openFile) {
      const resource = await adapter.readFile(
        request,
        operationSignal(this.registry, adapter.id, 20_000),
      );
      return openBufferedResource(resource, options.range);
    }

    const controller = new AbortController();
    const timer = setTimeout(
      () => controller.abort(),
      this.registry.timeoutMs(adapter.id),
    );
    (timer as { unref?: () => void }).unref?.();
    try {
      const signal = options.signal
        ? AbortSignal.any([controller.signal, options.signal])
        : controller.signal;
      return await adapter.openFile(request, signal);
    } catch (error) {
      // A provider that never answers is offline from the client's point of
      // view, not a failed file read.
      if (controller.signal.aborted) {
        throw providerOfflineError(adapter.id, "unresponsive");
      }
      throw error;
    } finally {
      clearTimeout(timer);
    }
  }

  /**
   * Every provider path the session may preview: the session's project
   * worktrees, validated lineage roots, and the operator's configured roots.
   */
  async fileRoots(ref: string): Promise<string[]> {
    const cached = this.rootCache.get(ref);
    if (cached && this.now() - cached.at < FILE_ROOT_TTL_MS) {
      return cached.roots;
    }

    const adapter = this.adapterForRef(ref);
    if (!adapter) throw notFound("Session not found");
    this.assertProviderAvailable(adapter.id);

    const session = await this.requireSession(ref);
    const roots = new Set<string>();
    const signal = operationSignal(this.registry, adapter.id, 30_000, 5_000);
    const own = adapter.fileRoots
      ? await adapter.fileRoots(ref, signal).catch(() => [])
      : [];
    for (const root of own) addAbsoluteRoot(roots, root);
    if (own.length === 0 && session.directory) {
      addAbsoluteRoot(roots, session.directory);
    }

    const lineage = await this.lineage(ref).catch(() => undefined);
    let visited = 0;
    for (const node of lineage?.nodes ?? []) {
      if (node.ref === ref || visited >= 8) continue;
      visited += 1;
      if (adapter.fileRoots) {
        const nodeRoots = await adapter
          .fileRoots(node.ref, signal)
          .catch(() => []);
        for (const root of nodeRoots) addAbsoluteRoot(roots, root);
      } else {
        const nodeSession = await this.trySession(node.ref).catch(() => undefined);
        if (nodeSession?.directory) addAbsoluteRoot(roots, nodeSession.directory);
      }
    }

    for (const root of this.previewRoots) addAbsoluteRoot(roots, root);
    const value = [...roots];
    this.cacheRoots(ref, value);
    return value;
  }

  /**
   * Resolve a short file mention to a previewable path.
   *
   * Provider paths and recorded artifacts resolve exact and unique suffix
   * matches; multiple matches return sorted candidates for the picker.
   * Provider file search runs first and cached artifacts avoid a transcript
   * fetch unless the search is unavailable, empty, or ambiguous.
   */
  async resolveFile(
    ref: string,
    path: string,
    options: { limit?: number; filter?: string } = {},
  ): Promise<FileResolution> {
    const result = await this.resolveFileInternal(ref, path, options);
    if (result.status === "resolved") this.fileResolutionCounters.resolved += 1;
    else if (result.status === "ambiguous") {
      this.fileResolutionCounters.ambiguous += 1;
    } else {
      this.fileResolutionCounters.notFound += 1;
    }
    return result;
  }

  private async resolveFileInternal(
    ref: string,
    path: string,
    options: { limit?: number; filter?: string },
  ): Promise<FileResolution> {
    const adapter = this.adapterForRef(ref);
    if (!adapter) throw notFound("Session not found");
    this.assertProviderAvailable(adapter.id);
    if (!adapter.capabilities.files) return { status: "not_found" };

    const raw = path.trim();
    if (
      !raw ||
      raw.length > 1024 ||
      raw.includes("\0") ||
      raw.startsWith("/") ||
      /^[a-zA-Z]:\//.test(raw)
    ) {
      return { status: "not_found" };
    }
    const mention = normalizeFileMention(raw);
    if (!mention) return { status: "not_found" };

    const session = await this.requireSession(ref);
    const directory = session.directory?.replace(/\/+$/, "");
    const limit = Math.max(1, Math.min(options.limit ?? 20, 50));
    const filter = options.filter?.trim().toLowerCase() ?? "";

    const findFiles = adapter.findFiles?.bind(adapter);
    let searchPaths: string[] | undefined;
    if (findFiles && directory) {
      const signal = operationSignal(this.registry, adapter.id, 15_000, 5_000);
      this.fileResolutionCounters.searches += 1;
      try {
        const query = mention.includes("/") ? mention : baseNameOfPath(mention);
        let paths = await findFiles(
          { ref, directory, query, limit: 100 },
          signal,
        );
        if (paths.length === 0 && mention.includes("/")) {
          paths = await findFiles(
            {
              ref,
              directory,
              query: baseNameOfPath(mention),
              limit: 100,
            },
            signal,
          );
        }
        searchPaths = paths;
      } catch (error) {
        this.fileResolutionCounters.searchFailures += 1;
        this.warnFileSearchFailure(adapter.id, error);
      }
    }

    const matchedSearch = (searchPaths ?? [])
      .map((value) => normalizeFileMention(value))
      .filter(
        (value): value is string =>
          value !== undefined &&
          filePathMatchesMention(value, mention),
      );
    const exactSearchPresent = matchedSearch.some((value) => value === mention);

    let references = this.cachedArtifactReferences(ref);
    if (
      references === undefined &&
      !exactSearchPresent &&
      (searchPaths === undefined ||
        matchedSearch.length === 0 ||
        matchedSearch.length > 1)
    ) {
      references = await this.artifactReferences(ref).catch(
        () => [] as ArtifactReference[],
      );
    }
    const knownReferences = references ?? [];

    const artifacts = new Map<
      string,
      { operation?: ArtifactOperation; at: number }
    >();
    for (const reference of knownReferences) {
      const current = artifacts.get(reference.path);
      if (!current || reference.at >= current.at) {
        artifacts.set(reference.path, {
          operation: reference.operation,
          at: reference.at,
        });
      }
    }

    const candidates = new Map<
      string,
      FileMatch & { at?: number; artifact: boolean }
    >();
    const addCandidate = (
      absolute: string,
      source: FileMatch["source"],
      operation?: ArtifactOperation,
      at?: number,
    ): void => {
      const existing = candidates.get(absolute);
      if (existing && (existing.artifact || source !== "artifact")) {
        if (source === "artifact" && !existing.artifact) {
          // Replace a search hit with the recorded artifact metadata.
        } else {
          return;
        }
      }
      candidates.set(absolute, {
        path: displayFileCandidatePath(session.directory, absolute),
        source,
        ...(operation ? { operation } : {}),
        ...(at !== undefined ? { at } : {}),
        artifact: source === "artifact",
      });
    };

    const exactAbsolute = resolveArtifactPath(session.directory, mention);
    for (const [absolute, info] of artifacts) {
      const display = displayFileCandidatePath(session.directory, absolute);
      if (
        absolute === exactAbsolute ||
        filePathMatchesMention(display, mention) ||
        filePathMatchesMention(absolute, mention)
      ) {
        addCandidate(absolute, "artifact", info.operation, info.at);
      }
    }

    let exactSearchAbsolute: string | undefined;
    for (const relative of matchedSearch) {
      if (!directory) continue;
      const absolute = posix.normalize(`${directory}/${relative}`);
      if (absolute !== directory && !absolute.startsWith(`${directory}/`)) {
        continue;
      }
      if (relative === mention) exactSearchAbsolute = absolute;
      addCandidate(absolute, "search");
    }

    const exactArtifactAbsolute =
      exactAbsolute && artifacts.has(exactAbsolute)
        ? exactAbsolute
        : undefined;
    const exactPath = exactArtifactAbsolute ?? exactSearchAbsolute;
    if (exactPath) {
      const candidate = candidates.get(exactPath);
      if (candidate) {
        return {
          status: "resolved",
          path: candidate.path,
          source: candidate.source,
        };
      }
      return {
        status: "resolved",
        path: displayFileCandidatePath(session.directory, exactPath),
        source: exactArtifactAbsolute ? "artifact" : "search",
      };
    }

    if (candidates.size === 0) return { status: "not_found" };
    let sorted = [...candidates.values()].sort((left, right) => {
      const leftInside = !left.path.startsWith("/");
      const rightInside = !right.path.startsWith("/");
      if (leftInside !== rightInside) return leftInside ? -1 : 1;
      if (left.artifact !== right.artifact) return left.artifact ? -1 : 1;
      const time = (right.at ?? 0) - (left.at ?? 0);
      if (time !== 0) return time;
      return (
        left.path.length - right.path.length ||
        left.path.localeCompare(right.path)
      );
    });
    if (filter) {
      sorted = sorted.filter((candidate) =>
        candidate.path.toLowerCase().includes(filter),
      );
    }
    if (sorted.length === 0) return { status: "not_found" };
    if (sorted.length === 1) {
      const only = sorted[0]!;
      return { status: "resolved", path: only.path, source: only.source };
    }
    const visible = sorted.slice(0, limit).map((candidate) => ({
      path: candidate.path,
      source: candidate.source,
      ...(candidate.operation ? { operation: candidate.operation } : {}),
    }));
    return {
      status: "ambiguous",
      candidates: visible,
      ...(sorted.length > limit ? { truncated: true } : {}),
    };
  }

  /** Fresh recorded artifacts without touching the provider. */
  private cachedArtifactReferences(
    ref: string,
  ): ArtifactReference[] | undefined {
    const cached = this.artifactCache.get(ref);
    return cached && this.now() - cached.at < FILE_ARTIFACT_TTL_MS
      ? cached.references
      : undefined;
  }

  /** Exact paths from write/edit/read tool parts. */
  private async artifactPaths(ref: string): Promise<Set<string>> {
    const cached = this.artifactCache.get(ref);
    if (cached && this.now() - cached.at < FILE_ARTIFACT_TTL_MS) {
      return cached.paths;
    }
    await this.artifactReferences(ref);
    return this.artifactCache.get(ref)?.paths ?? new Set<string>();
  }

  /** Recorded artifact references with their operation and latest timestamp. */
  private async artifactReferences(ref: string): Promise<ArtifactReference[]> {
    const cached = this.cachedArtifactReferences(ref);
    if (cached) return cached;

    const adapter = this.adapterForRef(ref);
    if (!adapter) throw notFound("Session not found");
    this.assertProviderAvailable(adapter.id);
    const session = await this.requireSession(ref);

    let messages: MessagePage["data"] = [];
    let cursor: string | undefined;
    for (let page = 0; page < MAX_ARTIFACT_PAGES; page += 1) {
      const next = await adapter.getMessages(
        ref,
        {
          limit: 200,
          order: "desc",
          ...(cursor ? { cursor } : {}),
        },
        operationSignal(this.registry, adapter.id, 20_000, 5_000),
      );
      messages = messages.concat(next.data);
      cursor = next.cursor.next ?? undefined;
      if (!cursor) break;
    }

    this.fileResolutionCounters.artifactFetches += 1;
    const references = artifactReferencesFromMessages(
      messages,
      session.directory,
    );
    const paths = new Set(references.map((reference) => reference.path));
    this.cacheArtifacts(ref, references, paths);
    const signature = toolPartSignature(messages);
    if (signature) {
      if (this.artifactToolSignatures.size >= MAX_FILE_ACCESS_ENTRIES) {
        this.artifactToolSignatures.clear();
      }
      this.artifactToolSignatures.set(ref, signature);
    }
    return references;
  }

  private warnFileSearchFailure(providerID: string, error: unknown): void {
    const now = this.now();
    const previous = this.fileSearchWarnedAt.get(providerID);
    if (previous !== undefined && now - previous < FILE_SEARCH_WARN_INTERVAL_MS) {
      return;
    }
    if (this.fileSearchWarnedAt.size >= MAX_FILE_ACCESS_ENTRIES) {
      this.fileSearchWarnedAt.clear();
    }
    this.fileSearchWarnedAt.set(providerID, now);
    this.logger.warn("Session file search failed", {
      providerID,
      error: error instanceof Error ? error.message : String(error),
    });
  }

  /**
   * Resolve a requested path to the provider root and relative path.
   *
   * A path under a known root uses that root. Anything else must exactly match
   * a write/edit/read artifact; its parent directory becomes the root for that
   * one read. Unknown absolute paths are refused.
   */
  private async resolveFileTarget(
    ref: string,
    path: string,
  ): Promise<{
    absolute: string;
    root: string;
    path: string;
    exact: boolean;
  }> {
    const session = await this.requireSession(ref);
    const absolute = resolveArtifactPath(session.directory, path);
    if (!absolute) {
      throw new ProviderError("invalid_request", "A file path is required");
    }

    const roots = await this.fileRoots(ref);
    let matched: string | undefined;
    for (const root of roots) {
      if (absolute === root) continue;
      if (
        absolute.startsWith(`${root}/`) &&
        (!matched || root.length > matched.length)
      ) {
        matched = root;
      }
    }
    if (matched) {
      return {
        absolute,
        root: matched,
        path: absolute.slice(matched.length + 1),
        exact: false,
      };
    }

    const artifacts = await this.artifactPaths(ref).catch(
      () => new Set<string>(),
    );
    if (!artifacts.has(absolute)) {
      throw new ProviderError(
        "invalid_request",
        "The file is outside the session's allowed roots and recorded artifacts",
      );
    }
    return {
      absolute,
      root: posix.dirname(absolute),
      path: posix.basename(absolute),
      exact: true,
    };
  }

  /** The absolute path plus its provider root, for preview tickets. */
  async fileTarget(
    ref: string,
    path: string,
  ): Promise<{
    absolute: string;
    root: string;
    path: string;
    exact: boolean;
  }> {
    return this.resolveFileTarget(ref, path);
  }

  /**
   * Recorded artifacts under one directory, relative to it. An exact preview
   * ticket uses this allowlist so an HTML artifact can load its sibling CSS/JS
   * without opening the whole directory.
   */
  async previewArtifacts(ref: string, directory: string): Promise<string[]> {
    const paths = await this.artifactPaths(ref).catch(() => new Set<string>());
    const base = posix.normalize(directory).replace(/\/+$/, "") || "/";
    const prefix = base === "/" ? "/" : `${base}/`;
    return [...paths]
      .filter((path) => path.startsWith(prefix) && path.length > prefix.length)
      .map((path) => path.slice(prefix.length));
  }

  private cacheRoots(ref: string, roots: string[]): void {
    if (this.rootCache.size >= MAX_FILE_ACCESS_ENTRIES) {
      this.rootCache.clear();
    }
    this.rootCache.set(ref, { at: this.now(), roots });
  }

  private cacheArtifacts(
    ref: string,
    references: ArtifactReference[],
    paths: Set<string>,
  ): void {
    if (this.artifactCache.size >= MAX_FILE_ACCESS_ENTRIES) {
      this.artifactCache.clear();
    }
    this.artifactCache.set(ref, {
      at: this.now(),
      references,
      paths,
    });
  }

  private async fileRequest(
    ref: string,
    path: string,
  ): Promise<{ adapter: FileAdapter; input: ProviderFileRequest }> {
    const adapter = this.adapterForRef(ref);
    if (!adapter) throw notFound("Session not found");
    if (!adapter.capabilities.files || !adapter.readFile) {
      throw notImplemented("This provider does not expose session files");
    }
    this.assertProviderAvailable(adapter.id);

    const target = await this.resolveFileTarget(ref, path);
    return {
      adapter: adapter as FileAdapter,
      input: {
        ref,
        directory: target.root,
        path: target.path,
        ...(mediaMaxBytes(path) === undefined
          ? {}
          : { maxBytes: mediaMaxBytes(path) }),
      },
    };
  }

  async sendMessage(
    ref: string,
    input: SendInput,
    signal?: AbortSignal,
  ): Promise<SendResult> {
    const adapter = this.adapterForRef(ref);
    if (!adapter?.capabilities.send) {
      throw notImplemented("This provider does not support sending messages");
    }
    const writable = await this.ensureWritable(ref);
    this.assertProviderAvailable(adapter.id);
    const attachmentIDs = input.attachments ?? [];
    if (input.text.trim().length === 0 && attachmentIDs.length === 0) {
      throw badRequest("A message needs text or an attachment");
    }
    if (attachmentIDs.length > 0 && !adapter.capabilities.attach) {
      throw notImplemented("This provider does not accept attachments");
    }

    const files = [];
    if (attachmentIDs.length > 0) {
      if (!this.attachments) {
        throw notImplemented("Attachment staging is not configured");
      }
      for (const id of attachmentIDs) {
        const staged = await this.attachments.read(id);
        files.push({
          name: staged.attachment.name,
          mimeType: staged.attachment.mimeType,
          data: staged.data,
        });
      }
    }

    const cached = this.sessions.get(ref) ?? writable;
    const operation = operationSignal(
      this.registry,
      adapter.id,
      180_000,
      5_000,
    );
    const result = await adapter.sendMessage(
      ref,
      {
        ...input,
        ...(files.length > 0 ? { files } : {}),
        ...(cached?.model ? { model: cached.model } : {}),
      },
      signal ? AbortSignal.any([operation, signal]) : operation,
    );

    for (const id of attachmentIDs) {
      await this.attachments?.remove(id).catch(() => undefined);
    }

    const session = this.sessions.get(ref);
    if (session) this.sessions.set(ref, { ...session, status: "running" });
    return result;
  }

  /**
   * Queue a synthetic notice for the session's next turn.
   *
   * Returns false when the provider has no synthetic-message capability. The
   * notice never starts a turn; it is delivered by the provider when the
   * session next runs.
   */
  async queueSynthetic(
    ref: string,
    input: ProviderSyntheticInput,
    signal?: AbortSignal,
  ): Promise<boolean> {
    const adapter = this.adapterForRef(ref);
    if (!adapter) throw notFound("Session not found");
    await this.ensureWritable(ref);
    if (!adapter.queueSynthetic) return false;
    this.assertProviderAvailable(adapter.id);
    const operation = operationSignal(
      this.registry,
      adapter.id,
      15_000,
      5_000,
    );
    await adapter.queueSynthetic(
      ref,
      input,
      signal ? AbortSignal.any([operation, signal]) : operation,
    );
    return true;
  }

  async listBranches(ref: string): Promise<BranchPoint[]> {
    const adapter = this.adapterForRef(ref);
    if (!adapter) throw notFound("Session not found");
    if (!adapter.capabilities.branches || !adapter.listBranches) {
      return [];
    }
    this.assertProviderAvailable(adapter.id);
    return adapter.listBranches(
      ref,
      operationSignal(this.registry, adapter.id, 15_000, 5_000),
    );
  }

  async listInbox(ref: string): Promise<ProviderInboxItem[]> {
    const adapter = this.adapterForRef(ref);
    if (!adapter) throw notFound("Session not found");
    if (!adapter.listInbox) {
      throw notImplemented("This provider does not expose a message inbox");
    }
    this.assertProviderAvailable(adapter.id);
    return adapter.listInbox(
      ref,
      operationSignal(this.registry, adapter.id, 15_000, 5_000),
    );
  }

  async updateInbox(
    ref: string,
    inboxID: string,
    delivery: SendDelivery,
  ): Promise<void> {
    const adapter = this.adapterForRef(ref);
    if (!adapter) throw notFound("Session not found");
    if (!adapter.updateInbox) {
      throw notImplemented("This provider cannot change queued delivery");
    }
    await this.ensureWritable(ref);
    this.assertProviderAvailable(adapter.id);
    await adapter.updateInbox(
      ref,
      inboxID,
      delivery,
      operationSignal(this.registry, adapter.id, 15_000, 5_000),
    );
  }

  async deleteInbox(ref: string, inboxID: string): Promise<void> {
    const adapter = this.adapterForRef(ref);
    if (!adapter) throw notFound("Session not found");
    if (!adapter.deleteInbox) {
      throw notImplemented("This provider cannot cancel queued messages");
    }
    await this.ensureWritable(ref);
    this.assertProviderAvailable(adapter.id);
    await adapter.deleteInbox(
      ref,
      inboxID,
      operationSignal(this.registry, adapter.id, 15_000, 5_000),
    );
  }

  /**
   * Read what a retry will do before the owner confirms it.
   *
   * Provider-cheap read only: reports whether the old answer stays reachable,
   * the model the retry runs on, and any refusal (changed files, attachments,
   * older turns) the adapter can already see.
   */
  async retryPreview(
    ref: string,
    messageId: string,
    signal?: AbortSignal,
  ): Promise<RetryPreview> {
    const adapter = this.adapterForRef(ref);
    if (!adapter) throw notFound("Session not found");
    if (!adapter.capabilities.retry || !adapter.retryPreview) {
      throw notImplemented("This provider does not support retrying messages");
    }
    await this.ensureWritable(ref);
    this.assertProviderAvailable(adapter.id);
    const operation = operationSignal(
      this.registry,
      adapter.id,
      15_000,
      5_000,
    );
    const preview = await adapter.retryPreview(
      ref,
      messageId,
      signal ? AbortSignal.any([operation, signal]) : operation,
    );
    const model = preview.model ?? this.sessions.get(ref)?.model;
    return model && model !== preview.model ? { ...preview, model } : preview;
  }

  async retryMessage(
    ref: string,
    messageId: string,
    signal?: AbortSignal,
  ): Promise<SendResult> {
    const adapter = this.adapterForRef(ref);
    if (!adapter) throw notFound("Session not found");
    if (!adapter.capabilities.retry || !adapter.retryMessage) {
      throw notImplemented("This provider does not support retrying messages");
    }
    await this.ensureWritable(ref);
    this.assertProviderAvailable(adapter.id);
    const operation = operationSignal(
      this.registry,
      adapter.id,
      180_000,
      5_000,
    );
    const result = await adapter.retryMessage(
      ref,
      messageId,
      signal ? AbortSignal.any([operation, signal]) : operation,
    );
    const session = this.sessions.get(ref);
    if (session) this.sessions.set(ref, { ...session, status: "running" });
    return result;
  }

  /**
   * Edit a user message as an in-chat sibling and regenerate the answer.
   *
   * The provider owns the branch tree; the hub only gates the capability and
   * invalidates the cached transcript so the new path is read back.
   */
  async editMessage(
    ref: string,
    input: EditMessageInput,
    signal?: AbortSignal,
  ): Promise<SendResult> {
    const adapter = this.adapterForRef(ref);
    if (!adapter) throw notFound("Session not found");
    if (!adapter.capabilities.branchEdit || !adapter.editMessage) {
      throw notImplemented("This provider does not support editing messages");
    }
    await this.ensureWritable(ref);
    this.assertProviderAvailable(adapter.id);
    const operation = operationSignal(
      this.registry,
      adapter.id,
      180_000,
      5_000,
    );
    const result = await adapter.editMessage(
      ref,
      input,
      signal ? AbortSignal.any([operation, signal]) : operation,
    );
    const session = this.sessions.get(ref);
    if (session) this.sessions.set(ref, { ...session, status: "running" });
    await this.transcripts?.forget(ref).catch(() => undefined);
    return result;
  }

  async switchBranch(ref: string, siblingId: string): Promise<void> {
    const adapter = this.adapterForRef(ref);
    if (!adapter) throw notFound("Session not found");
    if (!adapter.capabilities.branches || !adapter.switchBranch) {
      throw notImplemented("This provider does not support switching branches");
    }
    await this.ensureWritable(ref);
    this.assertProviderAvailable(adapter.id);
    await adapter.switchBranch(
      ref,
      siblingId,
      operationSignal(this.registry, adapter.id, 15_000, 5_000),
    );
  }

  async history(ref: string): Promise<SessionHistory> {
    const adapter = this.adapterForRef(ref);
    if (!adapter) throw notFound("Session not found");
    if (!adapter.capabilities.undo || !adapter.history) {
      throw notImplemented("This provider does not support undo");
    }
    this.assertProviderAvailable(adapter.id);
    return adapter.history(
      ref,
      operationSignal(this.registry, adapter.id, 30_000, 5_000),
    );
  }

  /**
   * Undo the latest turn without touching files. Providers report the files the
   * turn changed; the hub never applies them in v1.
   */
  async undoLastTurn(ref: string): Promise<SessionHistory> {
    const adapter = this.adapterForRef(ref);
    if (!adapter) throw notFound("Session not found");
    if (
      !adapter.capabilities.undo ||
      !adapter.capabilities.redo ||
      !adapter.undoLastTurn
    ) {
      throw notImplemented("This provider does not support undo");
    }
    await this.ensureWritable(ref);
    this.assertProviderAvailable(adapter.id);
    return adapter.undoLastTurn(
      ref,
      operationSignal(this.registry, adapter.id, 60_000, 5_000),
    );
  }

  async redoLastTurn(ref: string): Promise<SessionHistory> {
    const adapter = this.adapterForRef(ref);
    if (!adapter) throw notFound("Session not found");
    if (
      !adapter.capabilities.undo ||
      !adapter.capabilities.redo ||
      !adapter.redoLastTurn
    ) {
      throw notImplemented("This provider does not support redo");
    }
    await this.ensureWritable(ref);
    this.assertProviderAvailable(adapter.id);
    return adapter.redoLastTurn(
      ref,
      operationSignal(this.registry, adapter.id, 60_000, 5_000),
    );
  }

  /**
   * Apply the undone turn's file changes. The caller has already confirmed
   * that current edits to those paths may be overwritten.
   */
  async restoreHistoryFiles(ref: string): Promise<SessionHistory> {
    const adapter = this.adapterForRef(ref);
    if (!adapter) throw notFound("Session not found");
    if (
      !adapter.capabilities.restoreFiles ||
      !adapter.restoreHistoryFiles
    ) {
      throw notImplemented("This provider cannot restore files for an undo");
    }
    await this.ensureWritable(ref);
    this.assertProviderAvailable(adapter.id);
    return adapter.restoreHistoryFiles(
      ref,
      operationSignal(this.registry, adapter.id, 120_000, 5_000),
    );
  }

  /**
   * Page the current session's provider so lineage sees fresh family members,
   * including forks outside the recent-session cache. The cache keeps the
   * newest 200 sessions, which is enough for the list but can hide a sibling
   * fork.
   */
  private async scanProviderSessions(
    providerID: string,
  ): Promise<{ sessions: Session[]; capped: boolean }> {
    const adapter = this.registry.adapter(providerID);
    if (!adapter || !adapter.capabilities.list) {
      return { sessions: [], capped: false };
    }
    const sessions: Session[] = [];
    let cursor: string | undefined;
    try {
      for (let page = 0; page < MAX_LINEAGE_SCAN_PAGES; page += 1) {
        const result = await adapter.listSessions(
          { limit: MAX_LIMIT, ...(cursor ? { cursor } : {}) },
          operationSignal(this.registry, adapter.id, this.syncTimeoutMs, 5_000),
        );
        sessions.push(...result.data);
        cursor = result.cursor.next ?? undefined;
        if (!cursor) return { sessions, capped: false };
      }
    } catch (error) {
      this.logger.warn("Lineage scan failed", {
        providerID,
        error: error instanceof Error ? error.message : String(error),
      });
      return { sessions, capped: true };
    }
    return { sessions, capped: true };
  }

  /**
   * Resolves the family of one session through subagent and fork edges: its
   * ancestors up to the root, then every descendant the hub can see. Cycles
   * and runaway depth are cut, and the result says when a cap truncated it.
   */
  async lineage(ref: string): Promise<SessionLineage> {
    const current = await this.requireSession(ref);
    const nodes = new Map<string, SessionLineageNode>();
    const chain: Session[] = [current];
    const seen = new Set<string>([current.ref]);

    let cursor = familyParentRef(current);
    while (cursor && chain.length < MAX_LINEAGE_DEPTH) {
      if (seen.has(cursor)) break;
      seen.add(cursor);
      const parent = await this.trySession(cursor);
      if (!parent) break;
      chain.unshift(parent);
      cursor = familyParentRef(parent);
    }

    for (let depth = 0; depth < chain.length; depth += 1) {
      const session = chain[depth]!;
      nodes.set(session.ref, toLineageNode(session, depth, session.ref === current.ref));
    }
    const root = chain[0]!;

    // Descendants come from the hub's merged recent-session cache plus a fresh
    // page walk of the current provider. The cache alone can hide a sibling
    // fork, either because it is older than the newest 200 rows or because the
    // cache is inside its refresh window.
    const page = await this.list({ limit: MAX_LIMIT });
    const known = new Map<string, Session>();
    for (const session of [...chain, ...page.data]) known.set(session.ref, session);
    const scan = await this.scanProviderSessions(current.providerID);
    for (const session of scan.sessions) known.set(session.ref, session);
    let truncated = scan.capped;
    const children = new Map<string, Session[]>();
    for (const session of known.values()) {
      const parentRef = familyParentRef(session);
      if (!parentRef) continue;
      const siblings = children.get(parentRef) ?? [];
      siblings.push(session);
      children.set(parentRef, siblings);
    }
    for (const siblings of children.values()) {
      siblings.sort((left, right) => left.createdAt - right.createdAt);
    }

    const visited = new Set<string>([root.ref]);
    const queue: Array<{ session: Session; depth: number }> = [
      { session: root, depth: 0 },
    ];
    while (queue.length > 0) {
      const entry = queue.shift()!;
      for (const child of children.get(entry.session.ref) ?? []) {
        // Walk through ancestors that are already in the tree, so their
        // children are still reachable, but never revisit a ref.
        if (visited.has(child.ref)) continue;
        visited.add(child.ref);
        if (!nodes.has(child.ref)) {
          if (nodes.size >= MAX_LINEAGE_NODES) {
            truncated = true;
            continue;
          }
          nodes.set(
            child.ref,
            toLineageNode(child, entry.depth + 1, child.ref === current.ref),
          );
        }
        queue.push({ session: child, depth: entry.depth + 1 });
      }
    }

    return {
      root: root.ref,
      current: current.ref,
      nodes: [...nodes.values()].sort(
        (left, right) =>
          left.depth - right.depth ||
          left.createdAt - right.createdAt ||
          left.ref.localeCompare(right.ref),
      ),
      truncated,
    };
  }

  private async requireSession(ref: string): Promise<Session> {
    const cached = this.sessions.get(ref);
    if (cached) return cached;
    return this.get(ref);
  }

  private async trySession(ref: string): Promise<Session | undefined> {
    try {
      return await this.requireSession(ref);
    } catch {
      return undefined;
    }
  }

  async fork(ref: string, input: ForkInput): Promise<Session> {
    const adapter = this.adapterForRef(ref);
    if (!adapter) throw notFound("Session not found");
    if (!adapter.capabilities.fork || !adapter.forkSession) {
      throw notImplemented("This provider does not support forking sessions");
    }
    await this.ensureWritable(ref);
    this.assertProviderAvailable(adapter.id);
    const session = await adapter.forkSession(
      ref,
      input,
      operationSignal(this.registry, adapter.id, 30_000, 5_000),
    );
    this.sessions.set(session.ref, session);
    return session;
  }

  async setSessionOptions(
    ref: string,
    input: SessionSelectionInput,
  ): Promise<Session> {
    const adapter = this.adapterForRef(ref);
    if (!adapter) throw notFound("Session not found");
    if (!adapter.setSessionOptions) {
      throw notImplemented("This provider does not support changing the model or agent");
    }
    await this.ensureWritable(ref);
    this.assertProviderAvailable(adapter.id);

    await adapter.setSessionOptions(
      ref,
      input,
      operationSignal(this.registry, adapter.id, 15_000, 5_000),
    );
    const cached = this.sessions.get(ref);
    const fetched = await this.get(ref).catch(() => undefined);
    const base = fetched ?? cached;
    if (!base) throw notFound("Session not found");

    const updated: Session = {
      ...base,
      ...(input.model ? { model: input.model } : {}),
      ...(input.agent ? { agent: input.agent } : {}),
    };
    this.sessions.set(ref, updated);
    return updated;
  }

  async create(
    input: CreateSessionInput,
    signal?: AbortSignal,
  ): Promise<Session> {
    const adapter = this.registry.adapter(input.providerID);
    if (!adapter) {
      // An unknown id and a provider type without a session adapter both land
      // here, but only one of them is the caller's mistake.
      if (!this.registry.get(input.providerID)) {
        throw notFound(`Provider not found: ${input.providerID}`);
      }
      throw notImplemented("This provider does not support creating sessions");
    }
    if (!adapter.capabilities.create) {
      throw notImplemented("This provider does not support creating sessions");
    }
    this.assertProviderAvailable(adapter.id);
    const operation = operationSignal(
      this.registry,
      adapter.id,
      30_000,
      5_000,
    );
    const text = input.text?.trim();
    if (text && !adapter.capabilities.send) {
      throw notImplemented(
        "This provider can create sessions but cannot send messages",
      );
    }
    // Adapters never see `text`; the hub sends it, so an adapter that starts
    // honouring the field cannot send the first prompt twice.
    const { text: _text, ...rest } = input;
    const session = await adapter.createSession(
      rest,
      signal ? AbortSignal.any([operation, signal]) : operation,
    );
    this.sessions.set(session.ref, session);
    if (!text) return session;

    try {
      await this.sendMessage(session.ref, { text }, signal);
    } catch (error) {
      const failure = error instanceof Error ? error.message : String(error);
      const message = `Session ${session.ref} was created, but the first prompt failed: ${failure}`;
      if (error instanceof AppError) {
        // Keep the original status code (400/501/504/...) and add the ref. The
        // session exists now, so retrying would create a second one.
        throw new AppError(error.code, message, error.status, {
          retryable: false,
          details: { ...error.details, ref: session.ref },
          cause: error,
        });
      }
      if (error instanceof ProviderError) {
        throw new ProviderError(error.code, message, {
          retryable: false,
          ...(error.status !== undefined ? { status: error.status } : {}),
          details: { ...error.details, ref: session.ref },
          cause: error,
        });
      }
      throw new AppError("internal", message, 500, {
        retryable: false,
        details: { ref: session.ref },
        cause: error,
      });
    }
    // The send flips the cached copy to `running`; return that, not the
    // pre-send object.
    return this.sessions.get(session.ref) ?? session;
  }

  /**
   * Queue a context compaction. The provider runs it asynchronously; the
   * transcript shows the running record and then the summary.
   */
  async compact(ref: string): Promise<void> {
    const adapter = this.adapterForRef(ref);
    if (!adapter?.compactSession) {
      throw notImplemented("This provider does not support compacting sessions");
    }
    await this.ensureWritable(ref);
    this.assertProviderAvailable(adapter.id);
    const session = this.sessions.get(ref);
    if (session && this.withFamilyStatus(session).status === "running") {
      throw conflict("The session is running; wait for the turn to finish");
    }
    await adapter.compactSession(
      ref,
      operationSignal(this.registry, adapter.id, 30_000),
    );
  }

  async interrupt(ref: string): Promise<void> {
    const adapter = this.adapterForRef(ref);
    if (!adapter?.interrupt) {
      throw notImplemented("This provider does not support interrupting sessions");
    }
    await this.ensureWritable(ref);
    this.assertProviderAvailable(adapter.id);
    await adapter.interrupt(
      ref,
      operationSignal(this.registry, adapter.id, 15_000, 5_000),
    );
    const session = this.sessions.get(ref);
    if (session) this.sessions.set(ref, { ...session, status: "idle" });
  }

  async options(providerID: string): Promise<ProviderOptions> {
    if (!this.synced || this.now() - this.lastSyncAt >= this.ttlMs) {
      void this.startRefresh();
    }
    const adapter = this.registry.adapter(providerID);
    if (!adapter?.getOptions) {
      throw notImplemented("This provider does not expose creation options");
    }
    this.assertProviderAvailable(providerID);
    const options = await adapter.getOptions(
      operationSignal(this.registry, providerID, 15_000, 5_000),
    );
    const providerSessions = [...this.sessions.values()]
      .filter((session) => session.providerID === providerID)
      .sort((left, right) => right.updatedAt - left.updatedAt);
    const latest = providerSessions[0];
    const directories = [
      ...new Set(
        providerSessions
          .map((session) => session.directory)
          .filter((directory): directory is string => Boolean(directory))
          .sort(),
      ),
    ];
    const latestModel = latest?.model?.split("#")[0];
    return {
      ...options,
      directories: directories.length > 0 ? directories : options.directories,
      defaults: {
        ...options.defaults,
        ...(latest?.directory ?? directories[0]
          ? { directory: latest?.directory ?? directories[0] }
          : {}),
        ...(options.agents[0] && !options.defaults?.agent
          ? { agent: latest?.agent ?? options.agents[0].id }
          : {}),
        ...(latestModel && options.models.some((model) => model.id === latestModel)
          ? { model: latestModel }
          : options.models[0] && !options.defaults?.model
            ? { model: options.models[0].id }
            : {}),
      },
    };
  }

  invalidate(): void {
    this.lastSyncAt = 0;
  }

  async markRead(ref: string): Promise<void> {
    const adapter = this.adapterForRef(ref);
    const session = this.sessions.get(ref);
    const unavailable = adapter
      ? providerUnavailableReason(this.registry, adapter.id)
      : undefined;
    if (!adapter?.markRead || unavailable) {
      if (!session) throw notFound("Session not found");
    } else {
      await adapter.markRead(
        ref,
        operationSignal(this.registry, adapter.id, 15_000, 5_000),
      );
    }

    const readAt = this.now();
    const updatedAt = session?.updatedAt ?? readAt;
    if (this.store) {
      const current = this.store.getState().readMarkers[ref];
      if (!current || current.updatedAt < updatedAt) {
        await this.store.update((state) => {
          // A slow read call must not replace a newer marker with the older
          // snapshot it captured before the provider answered. The app may
          // re-read the session after a run settles while an earlier mark-read
          // request is still in flight.
          const latest = state.readMarkers[ref];
          if (latest && latest.updatedAt > updatedAt) return;
          state.readMarkers[ref] = { readAt, updatedAt };
        });
      }
    }
    if (session) this.sessions.set(ref, { ...session, unread: false });
  }

  private applyReadMarker(session: Session): Session {
    // A subagent is implementation detail for its parent. It must never carry
    // the user-facing unread state, even if the provider reports one.
    const normalized =
      session.parentRef && session.unread
        ? { ...session, unread: false }
        : session;
    const marker = this.store?.getState().readMarkers[normalized.ref];
    if (!marker || normalized.updatedAt > marker.updatedAt) return normalized;
    return normalized.unread ? { ...normalized, unread: false } : normalized;
  }

  private assertProviderAvailable(providerID: string): void {
    const reason = providerUnavailableReason(this.registry, providerID);
    if (reason) throw providerOfflineError(providerID, reason);
  }

  /**
   * Reject a provider write to a foreign-origin session. Read-only is a hub
   * write boundary, not a read limit: transcripts, receipts, and hub-owned
   * state (read markers, archives, drafts) stay available.
   */
  async ensureWritable(ref: string): Promise<Session | undefined> {
    let session = this.sessions.get(ref);
    if (!session) {
      const adapter = this.adapterForRef(ref);
      if (adapter && typeof adapter.getSession === "function") {
        session = await this.get(ref).catch(() => undefined);
      }
    }
    if (session?.readOnly) {
      throw conflict(
        `This session is read-only${session.origin ? ` (${session.origin} owns it)` : ""}; the hub cannot write to it.`,
      );
    }
    return session;
  }

  private adapterForRef(ref: string): ProviderAdapter | undefined {
    const providerID = ref.slice(0, ref.indexOf(":"));
    if (!providerID) throw notFound("Session not found");
    return this.registry.adapter(providerID);
  }
}

function clampLimit(limit: number | undefined): number {
  if (limit === undefined) return DEFAULT_LIMIT;
  if (!Number.isInteger(limit) || limit < 1 || limit > MAX_LIMIT) {
    throw badRequest("limit must be between 1 and 200");
  }
  return limit;
}

function matchesSearch(session: Session, needle: string): boolean {
  return [session.title, session.project, session.directory, session.agent]
    .filter(Boolean)
    .join(" ")
    .toLowerCase()
    .includes(needle);
}

function encodeCursor(updatedAt: number, ref: string): string {
  const cursor: CursorValue = { v: 2, updatedAt, ref };
  return Buffer.from(JSON.stringify(cursor), "utf8").toString("base64url");
}

function encodeOffsetCursor(offset: number): string {
  const cursor: CursorValue = { v: 1, offset };
  return Buffer.from(JSON.stringify(cursor), "utf8").toString("base64url");
}

function decodeCursor(cursor: string | undefined): CursorValue | undefined {
  if (!cursor) return undefined;
  try {
    const parsed = JSON.parse(
      Buffer.from(cursor, "base64url").toString("utf8"),
    ) as Partial<CursorValue>;
    if (
      parsed.v === 2 &&
      typeof parsed.updatedAt === "number" &&
      Number.isInteger(parsed.updatedAt) &&
      parsed.updatedAt >= 0 &&
      typeof parsed.ref === "string" &&
      parsed.ref.length > 0
    ) {
      return { v: 2, updatedAt: parsed.updatedAt, ref: parsed.ref };
    }
    if (
      parsed.v === 1 &&
      Number.isInteger(parsed.offset) &&
      (parsed.offset ?? 0) >= 0
    ) {
      return { v: 1, offset: parsed.offset ?? 0 };
    }
    throw new Error("invalid");
  } catch {
    throw badRequest("Invalid session cursor");
  }
}

function absoluteRoot(value: string): string | undefined {
  const slashed = value.trim().replace(/\\/g, "/");
  if (!slashed.startsWith("/")) return undefined;
  const normalized = posix.normalize(slashed).replace(/\/+$/, "");
  return normalized || "/";
}

function addAbsoluteRoot(roots: Set<string>, value: string): void {
  const root = absoluteRoot(value);
  if (root) roots.add(root);
}

function toolPartSignature(messages: readonly Message[]): string | undefined {
  let first: string | undefined;
  let last: string | undefined;
  for (const message of messages) {
    for (const part of message.parts) {
      if (part.type !== "tool") continue;
      const key = `${message.id}:${part.id}`;
      first ??= key;
      last = key;
    }
  }
  return first ? `${first}|${last}` : undefined;
}

function normalizeFileMention(value: string): string | undefined {
  const slashed = value.trim().replace(/\\/g, "/");
  if (
    !slashed ||
    slashed.startsWith("/") ||
    /^[a-zA-Z]:\//.test(slashed)
  ) {
    return undefined;
  }
  const segments = slashed
    .split("/")
    .filter((segment) => segment !== "" && segment !== ".");
  if (segments.length === 0 || segments.some((segment) => segment === "..")) {
    return undefined;
  }
  return segments.join("/");
}

function baseNameOfPath(value: string): string {
  return value.split("/").filter(Boolean).at(-1) ?? value;
}

function filePathMatchesMention(candidate: string, mention: string): boolean {
  const left = candidate.toLowerCase();
  const right = mention.toLowerCase();
  return left === right || left.endsWith(`/${right}`);
}

function displayFileCandidatePath(
  directory: string | undefined,
  absolute: string,
): string {
  const root = directory?.trim().replace(/\/+$/, "");
  if (root && absolute.startsWith(`${root}/`)) {
    return absolute.slice(root.length + 1);
  }
  return absolute;
}
