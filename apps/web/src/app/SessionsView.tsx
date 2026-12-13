import {
  memo,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import type {
  Attention,
  AutomationApproval,
  Provider,
  ProviderAuthKind,
  ProviderInput,
  ProviderOptions,
  ProviderUpdateInput,
  Session,
  SessionStatus,
} from "@amoshydra/oktoso-contracts";
import type { HubClient } from "@amoshydra/oktoso-client";
import { useRouteDataKey } from "./history";
import { Icon } from "./Icon";
import { readSessionsCache, writeSessionsCache } from "./offline-cache";
import { readRouteCacheEntry, writeRouteCache } from "./route-cache";
import { useRevalidationIndicator } from "./revalidation";
import { SessionRow, sessionKindTag } from "./SessionRow";
import { SessionFolderGroups } from "./SessionFolderGroups";
import { nodeContainsRef, previewFolderNodes } from "./session-preview";
import { SessionNeedsStrip, SessionRail } from "./SessionRail";
import { SessionTree, type SessionTreeLabels } from "./SessionTree";
import { SessionUnreadGroup } from "./SessionUnreadGroup";
import {
  setSidebarExperiment,
  useSidebarExperiment,
} from "./experimental-sidebar";
import {
  groupSessionTreesByFolder,
  mergeActiveSession,
  rowTitle,
  sessionFolderContext,
} from "./session-context";
import { isSessionUnread } from "./session-unread";
import { useSettledSessionRefresh } from "./session-refresh";
import { mergeSessionPage } from "./session-page";
import { attentionPreview, attentionTotal } from "./attention-preview";
import {
  ancestorRefs,
  branchChildLabel,
  buildSessionTree,
  countTreeSessions,
  filterSessionTree,
  partitionUnread,
  type SessionTreeNode,
} from "./session-tree";
import {
  ATTENTION_LABELS,
  ModelSelectOptions,
  providerLabel,
  relativeTime,
  searchResultLabel,
  sidebarGroupLabel,
  useInlinePanelFocus,
} from "./app-helpers";

/** Sessions requested per page; pages are merged by ref, newest first. */
const PAGE_SIZE = 50;

export const ChatSidebar = memo(function ChatSidebar(props: {
  client: HubClient;
  liveSeq: number;
  providers: Provider[];
  activeRef: string;
  activeSession?: Session;
  onOpen: (ref: string) => void;
  onViewAll: () => void;
}) {
  const [sessions, setSessions] = useState<Session[]>([]);
  const [query, setQuery] = useState("");
  const [provider, setProvider] = useState("all");
  const [status, setStatus] = useState<SessionStatus | "all">("all");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();
  const experiment = useSidebarExperiment();
  const [collapsedFolders, setCollapsedFolders] = useState<Set<string>>(
    new Set(),
  );
  const [fullFolders, setFullFolders] = useState<Set<string>>(new Set());
  const listRef = useRef<HTMLDivElement | null>(null);
  const motionPositions = useRef<{
    folders: Map<string, number>;
    rows: Map<string, { top: number; folder: string }>;
  } | null>(null);
  const skipMotion = useRef(false);
  const motionLockTimer = useRef<number | undefined>(undefined);
  const motionLockToken = useRef(0);
  const revealStateRef = useRef<string | undefined>(undefined);

  const loadSeq = useRef(0);
  const load = async () => {
    const seq = ++loadSeq.current;
    setError(undefined);
    try {
      const page = await props.client.sessions({ limit: 100 });
      if (seq !== loadSeq.current) return;
      setSessions(page.data);
    } catch (reason) {
      if (seq !== loadSeq.current) return;
      setError(
        reason instanceof Error ? reason.message : "Unable to load sessions",
      );
    } finally {
      if (seq === loadSeq.current) setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [props.client]);

  useSettledSessionRefresh(props.liveSeq, () => {
    void load();
  });

  const all = useMemo(() => {
    const merged = mergeActiveSession(sessions, props.activeSession);
    return merged.sort((left, right) => right.updatedAt - left.updatedAt);
  }, [sessions, props.activeSession]);

  const tree = useMemo(() => buildSessionTree(all), [all]);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  const needle = query.trim().toLowerCase();
  // Filtering walks every loaded session, and a sidebar render is now cheap
  // besides this: keep it tied to the data and the filters, not to a clock.
  const filtered = useMemo(() => {
    const matches = (session: Session) => {
      if (provider !== "all" && session.providerID !== provider) return false;
      if (status !== "all" && session.status !== status) return false;
      if (!needle) return true;
      const context = sessionFolderContext(session);
      return [searchResultLabel(session), context.rawTitle, context.path, context.repo]
        .filter(Boolean)
        .join(" ")
        .toLowerCase()
        .includes(needle);
    };
    return {
      nodes: filterSessionTree(tree.nodes, matches),
      orphans: tree.orphans.filter(matches),
      list: all.filter(matches),
    };
  }, [all, tree, needle, provider, status]);

  const showProvider =
    new Set(filtered.list.map((session) => session.providerID)).size > 1;
  const filteredCount =
    countTreeSessions(filtered.nodes) + filtered.orphans.length;
  const folderGroups = useMemo(
    () =>
      experiment === "c"
        ? groupSessionTreesByFolder([
            ...filtered.nodes,
            ...filtered.orphans.map((session) => ({
              session,
              children: [],
              latestAt: session.updatedAt,
            })),
          ])
        : [],
    [experiment, filtered.nodes, filtered.orphans],
  );
  const displayedCount =
    experiment === "c" ? filtered.list.length : filteredCount;
  const rowLayout =
    experiment === "a" || experiment === "b" ? experiment : undefined;

  const groups = useMemo(() => {
    const result: Array<{
      label: string;
      nodes: typeof filtered.nodes;
      orphans: Session[];
    }> = [];
    for (const node of filtered.nodes) {
      const label = sidebarGroupLabel(node.latestAt);
      const group = result.find((candidate) => candidate.label === label);
      if (group) group.nodes.push(node);
      else result.push({ label, nodes: [node], orphans: [] });
    }
    for (const orphan of filtered.orphans) {
      const label = sidebarGroupLabel(orphan.updatedAt);
      const group = result.find((candidate) => candidate.label === label);
      if (group) group.orphans.push(orphan);
      else result.push({ label, nodes: [], orphans: [orphan] });
    }
    return result;
  }, [filtered.nodes, filtered.orphans]);

  const toggle = (ref: string) => {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(ref)) next.delete(ref);
      else next.add(ref);
      return next;
    });
  };

  const toggleFolder = (key: string) => {
    skipMotion.current = true;
    setCollapsedFolders((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const toggleFullFolder = (key: string) => {
    skipMotion.current = true;
    setFullFolders((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  // Re-run the reveal when the experiment changes the list structure.
  useEffect(() => {
    revealStateRef.current = undefined;
  }, [experiment]);

  // A deeplink may open a session that is outside the chronological preview,
  // inside a collapsed folder, under a collapsed subagent, or filtered out.
  // Reveal it in place: open, show the extra roots, expand ancestors, or clear
  // filters. Never change the sorted order.
  useEffect(() => {
    const active = props.activeRef;
    if (!active) {
      revealStateRef.current = undefined;
      return;
    }
    if (revealStateRef.current === active) return;

    const filtersActive =
      query.trim().length > 0 || provider !== "all" || status !== "all";
    const group =
      experiment === "c"
        ? folderGroups.find((candidate) =>
            candidate.nodes.some((node) => nodeContainsRef(node, active)),
          )
        : undefined;
    const inTree =
      tree.nodes.some((node) => nodeContainsRef(node, active)) ||
      tree.orphans.some((session) => session.ref === active);

    if (!group) {
      if (!inTree) return;
      if (filtersActive) {
        skipMotion.current = true;
        setQuery("");
        setProvider("all");
        setStatus("all");
        return;
      }
    }

    const root = group?.nodes.find((node) => nodeContainsRef(node, active));
    const base = group ? previewFolderNodes(group.nodes, Date.now()) : [];
    const needsOpen = Boolean(group && collapsedFolders.has(group.key));
    const needsFull = Boolean(
      group &&
        root &&
        !base.includes(root) &&
        !fullFolders.has(group.key),
    );
    const ancestors = ancestorRefs(tree.nodes, active) ?? [];
    const missingAncestors = ancestors.filter((ref) => !expanded.has(ref));

    if (needsOpen || needsFull || missingAncestors.length > 0) {
      skipMotion.current = true;
      if (needsOpen && group) {
        setCollapsedFolders((current) => {
          if (!current.has(group.key)) return current;
          const next = new Set(current);
          next.delete(group.key);
          return next;
        });
      }
      if (needsFull && group) {
        setFullFolders((current) => {
          if (current.has(group.key)) return current;
          const next = new Set(current);
          next.add(group.key);
          return next;
        });
      }
      if (missingAncestors.length > 0) {
        setExpanded((current) => {
          let next: Set<string> | undefined;
          for (const ref of missingAncestors) {
            if (current.has(ref)) continue;
            next ??= new Set(current);
            next.add(ref);
          }
          return next ?? current;
        });
      }
    }
    revealStateRef.current = active;
  }, [
    props.activeRef,
    sessions,
    experiment,
    folderGroups,
    tree,
    collapsedFolders,
    expanded,
    fullFolders,
    query,
    provider,
    status,
  ]);

  useEffect(
    () => () => {
      if (motionLockTimer.current) {
        window.clearTimeout(motionLockTimer.current);
      }
    },
    [],
  );

  useLayoutEffect(() => {
    const list = listRef.current;
    if (experiment !== "c") {
      motionPositions.current = null;
      skipMotion.current = false;
      if (list) {
        list.classList.remove("is-animating");
        list.removeAttribute("aria-busy");
      }
      return;
    }
    if (!list) return;

    // A reorder is a layout change, not a scroll command. Keep the list
    // exactly where the user left it even if the browser tries to anchor.
    const scrollTop = list.scrollTop;
    try {
      const folders = new Map<string, number>();
      const rows = new Map<string, { top: number; folder: string }>();
      list.querySelectorAll<HTMLElement>("[data-folder-key]").forEach((el) => {
        folders.set(el.dataset.folderKey!, el.getBoundingClientRect().top);
      });
      list.querySelectorAll<HTMLElement>("[data-session-ref]").forEach((el) => {
        const target = el.closest<HTMLElement>(".session-tree-row") ?? el;
        const folder =
          el.closest<HTMLElement>("[data-folder-key]")?.dataset.folderKey ?? "";
        rows.set(el.dataset.sessionRef!, {
          top: target.getBoundingClientRect().top,
          folder,
        });
      });

      if (rows.size === 0) {
        motionPositions.current = null;
        skipMotion.current = false;
        return;
      }

      const previous = motionPositions.current;
      const skip = skipMotion.current;
      skipMotion.current = false;
      motionPositions.current = { folders, rows };

      const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      if (!previous || skip || reduced) return;

      const lock = (pending: Promise<void>[]) => {
        const token = ++motionLockToken.current;
        list.classList.add("is-animating");
        list.setAttribute("aria-busy", "true");
        if (motionLockTimer.current) {
          window.clearTimeout(motionLockTimer.current);
        }
        const release = () => {
          if (token !== motionLockToken.current) return;
          list.classList.remove("is-animating");
          list.removeAttribute("aria-busy");
          if (motionLockTimer.current) {
            window.clearTimeout(motionLockTimer.current);
            motionLockTimer.current = undefined;
          }
        };
        motionLockTimer.current = window.setTimeout(release, 280);
        void Promise.allSettled(pending).then(() => {
          if (token !== motionLockToken.current) return;
          window.setTimeout(release, 32);
        });
      };

      const animations: Promise<void>[] = [];
      const moves: { el: HTMLElement; dy: number }[] = [];
      const queueMove = (el: HTMLElement, dy: number) => {
        if (Math.abs(dy) < 1) return false;
        moves.push({ el, dy });
        return true;
      };

      let animated = false;
      const movedFolders = new Set<string>();
      list.querySelectorAll<HTMLElement>("[data-folder-key]").forEach((el) => {
        const oldTop = previous.folders.get(el.dataset.folderKey!);
        if (oldTop === undefined) return;
        const dy = oldTop - el.getBoundingClientRect().top;
        if (queueMove(el, dy)) {
          movedFolders.add(el.dataset.folderKey!);
          animated = true;
        }
      });

      list.querySelectorAll<HTMLElement>("[data-session-ref]").forEach((el) => {
        const old = previous.rows.get(el.dataset.sessionRef!);
        if (!old) {
          const target = el.closest<HTMLElement>(".session-tree-row") ?? el;
          target.classList.add("session-row-enter");
          animations.push(
            new Promise<void>((resolve) => {
              window.setTimeout(() => {
                target.classList.remove("session-row-enter");
                resolve();
              }, 220);
            }),
          );
          animated = true;
          return;
        }
        if (movedFolders.has(old.folder)) return;
        const target = el.closest<HTMLElement>(".session-tree-row") ?? el;
        const dy = old.top - target.getBoundingClientRect().top;
        if (queueMove(target, dy)) animated = true;
      });

      if (moves.length > 0) {
        // Batch the inverted positions, force one reflow, then start every
        // transition in the same frame so the lock matches the motion.
        for (const { el, dy } of moves) {
          el.style.transition = "none";
          el.style.transform = `translateY(${dy}px)`;
        }
        void list.offsetHeight;
        for (const { el } of moves) {
          const done = new Promise<void>((resolve) => {
            let finished = false;
            const finish = () => {
              if (finished) return;
              finished = true;
              el.style.transition = "";
              el.style.transform = "";
              resolve();
            };
            const onEnd = (event: TransitionEvent) => {
              if (event.target === el && event.propertyName === "transform") {
                el.removeEventListener("transitionend", onEnd);
                finish();
              }
            };
            el.addEventListener("transitionend", onEnd);
            window.setTimeout(() => {
              el.removeEventListener("transitionend", onEnd);
              finish();
            }, 280);
          });
          el.style.transition = "transform 240ms cubic-bezier(0.2, 0.8, 0.2, 1)";
          el.style.transform = "";
          animations.push(done);
        }
      }

      if (animated) lock(animations);
    } finally {
      if (list.scrollTop !== scrollTop) list.scrollTop = scrollTop;
    }
  });

  const labels: SessionTreeLabels = {
    provider: providerLabel,
    time: relativeTime,
    aria: searchResultLabel,
    attention: (session) =>
      session.attention
        ? {
            type: session.attention.type,
            label: ATTENTION_LABELS[session.attention.type],
          }
        : undefined,
  };

  const sessionRow = (
    session: Session,
    layout?: "a" | "b" | "c",
    reserveTrailing?: boolean,
  ) => (
    <SessionRow
      key={session.ref}
      session={session}
      provider={providerLabel(session.providerID)}
      time={relativeTime(session.updatedAt)}
      timeAt={session.updatedAt}
      ariaLabel={searchResultLabel(session)}
      active={session.ref === props.activeRef}
      attention={
        session.attention
          ? {
              type: session.attention.type,
              label: ATTENTION_LABELS[session.attention.type],
            }
          : undefined
      }
      metaPrefix={sessionKindTag(session)}
      layout={layout}
      reserveTrailing={reserveTrailing}
      showProvider={showProvider}
      onOpen={() => props.onOpen(session.ref)}
    />
  );

  const nextExperiment =
    experiment === "a" ? "b" : experiment === "b" ? "c" : "a";

  return (
    <aside className="chat-sidebar" aria-label="Session list">
      <div className="chat-sidebar-head">
        <span className="chat-sidebar-label">Sessions</span>
        <div className="chat-sidebar-head-meta">
          {experiment !== "off" ? (
            <button
              className="chat-sidebar-experiment"
              type="button"
              title={`Experimental sidebar ${experiment.toUpperCase()}. Switch to ${nextExperiment.toUpperCase()}.`}
              aria-label={`Experimental sidebar ${experiment.toUpperCase()}. Switch to ${nextExperiment.toUpperCase()}.`}
              onClick={() => setSidebarExperiment(nextExperiment)}
            >
              {experiment.toUpperCase()}
            </button>
          ) : null}
          <span className="chat-sidebar-count">{displayedCount}</span>
        </div>
      </div>

      <div className="chat-sidebar-filters">
        <input
          className="chat-sidebar-search"
          type="search"
          value={query}
          placeholder="Search sessions…"
          aria-label="Search sessions"
          onChange={(event) => setQuery(event.currentTarget.value)}
        />
        <div className="chat-sidebar-selects">
          <select
            className="chat-sidebar-select"
            value={provider}
            aria-label="Filter by provider"
            onChange={(event) => setProvider(event.currentTarget.value)}
          >
            <option value="all">All providers</option>
            {props.providers.map((item) => (
              <option value={item.id} key={item.id}>
                {item.name}
              </option>
            ))}
          </select>
          <select
            className="chat-sidebar-select"
            value={status}
            aria-label="Filter by status"
            onChange={(event) =>
              setStatus(event.currentTarget.value as SessionStatus | "all")
            }
          >
            <option value="all">Any status</option>
            <option value="running">Running</option>
            <option value="idle">Idle</option>
            <option value="error">Error</option>
            <option value="offline">Offline</option>
          </select>
        </div>
      </div>

      <div className="chat-sidebar-list" ref={listRef}>
        {error ? (
          <div className="chat-sidebar-error">
            {error}
            <button
              className="text-button"
              type="button"
              onClick={() => void load()}
            >
              Retry
            </button>
          </div>
        ) : null}
        {loading && sessions.length === 0 ? (
          <div className="chat-sidebar-empty">Loading sessions…</div>
        ) : displayedCount === 0 ? (
          <div className="chat-sidebar-empty">No sessions match.</div>
        ) : experiment === "c" ? (
          <SessionFolderGroups
            groups={folderGroups}
            activeRef={props.activeRef}
            expanded={expanded}
            onToggle={toggle}
            onOpen={props.onOpen}
            labels={labels}
            collapsed={collapsedFolders}
            full={fullFolders}
            onToggleFolder={toggleFolder}
            onToggleFull={toggleFullFolder}
            idPrefix="sidebar-folder"
          />
        ) : (
          groups.map((group) => (
            <section className="chat-sidebar-group" key={group.label}>
              <div className="chat-sidebar-group-label">{group.label}</div>
              <div className="session-list">
                {group.nodes.length > 0 ? (
                  <SessionTree
                    nodes={group.nodes}
                    expanded={expanded}
                    onToggle={toggle}
                    onOpen={props.onOpen}
                    labels={labels}
                    activeRef={props.activeRef}
                    rowLayout={rowLayout}
                    showProvider={showProvider}
                  />
                ) : null}
                {group.orphans.map((session) =>
                  sessionRow(session, rowLayout),
                )}
              </div>
            </section>
          ))
        )}
      </div>

      <div className="chat-sidebar-footer">
        <button
          className="text-button"
          type="button"
          onClick={props.onViewAll}
        >
          All sessions
        </button>
      </div>
    </aside>
  );
});

export const SessionsView = memo(function SessionsView(props: {
  client: HubClient;
  liveSeq: number;
  attentionSeq: number;
  providers: Provider[];
  showNew: boolean;
  onShowNew: () => void;
  onCloseNew: () => void;
  onCreated: (ref: string) => void;
  onOpen: (ref: string) => void;
  onOpenAttention: (ref: string, attentionID: string) => void;
  onOpenInbox: () => void;
}) {
  const key = useRouteDataKey();
  const [cached] = useState<
    { sessions: Session[]; cursor: string | null; savedAt?: number } | undefined
  >(() => {
    const routeEntry = readRouteCacheEntry<{
      sessions: Session[];
      cursor: string | null;
    }>(key, "sessions-list");
    if (routeEntry) {
      return { ...routeEntry.value, savedAt: routeEntry.savedAt };
    }
    return readSessionsCache();
  });
  const [sessions, setSessions] = useState<Session[]>(
    () => cached?.sessions ?? [],
  );
  const [cursor, setCursor] = useState<string | null>(
    () => cached?.cursor ?? null,
  );
  const [syncedAt, setSyncedAt] = useState<number | undefined>(
    cached?.savedAt,
  );
  const [loading, setLoading] = useState(!cached);
  const [checking, setChecking] = useState(Boolean(cached));
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string>();
  // Page 1 feeds both the first paint and every revalidation, so the rows and
  // the cursor are committed together through a ref instead of a replace.
  const listRef = useRef<{ sessions: Session[]; cursor: string | null }>({
    sessions: cached?.sessions ?? [],
    cursor: cached?.cursor ?? null,
  });
  const loadSeq = useRef(0);
  const [scope, setScope] = useState<"all" | "root" | "subagent">("all");
  const [includeArchived, setIncludeArchived] = useState(false);
  const experiment = useSidebarExperiment();
  useRevalidationIndicator(checking);
  const tree = useMemo(() => buildSessionTree(sessions), [sessions]);
  const subagentSessions = useMemo(
    () =>
      sessions
        .filter((session) => Boolean(session.parentRef))
        .sort((left, right) => right.updatedAt - left.updatedAt),
    [sessions],
  );
  const rootGroups = useMemo(
    () => partitionUnread(tree.nodes, (node) => isSessionUnread(node.session)),
    [tree.nodes],
  );
  const subagentGroups = useMemo(
    () => partitionUnread(subagentSessions, (session) => isSessionUnread(session)),
    [subagentSessions],
  );
  const orphanGroups = useMemo(
    () => partitionUnread(tree.orphans, (session) => isSessionUnread(session)),
    [tree.orphans],
  );
  const parentTitles = useMemo(
    () =>
      new Map(
        sessions
          .filter((session) => !session.parentRef)
          .map((session) => [session.ref, session.title] as const),
      ),
    [sessions],
  );
  const allFolderGroups = useMemo(
    () =>
      groupSessionTreesByFolder([
        ...tree.nodes,
        ...tree.orphans.map((session) => ({
          session,
          children: [],
          latestAt: session.updatedAt,
        })),
      ]),
    [tree],
  );
  const rootFolderGroups = useMemo(
    () =>
      groupSessionTreesByFolder(
        tree.nodes.map((node) => ({ ...node, children: [] })),
      ),
    [tree.nodes],
  );
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const toggle = (ref: string) => {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(ref)) next.delete(ref);
      else next.add(ref);
      return next;
    });
  };
  const [collapsedFolders, setCollapsedFolders] = useState<Set<string>>(
    new Set(),
  );
  const [fullFolders, setFullFolders] = useState<Set<string>>(new Set());
  const toggleFolder = (key: string) => {
    setCollapsedFolders((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };
  const toggleFullFolder = (key: string) => {
    setFullFolders((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };
  const labels: SessionTreeLabels = {
    provider: providerLabel,
    time: relativeTime,
    aria: searchResultLabel,
    attention: (session) =>
      session.attention
        ? {
            type: session.attention.type,
            label: ATTENTION_LABELS[session.attention.type],
          }
        : undefined,
  };
  const sessionRow = (session: Session) => (
    <SessionRow
      key={session.ref}
      session={session}
      provider={providerLabel(session.providerID)}
      time={relativeTime(session.updatedAt)}
      timeAt={session.updatedAt}
      ariaLabel={searchResultLabel(
        session,
        session.parentRef ? parentTitles.get(session.parentRef) : undefined,
      )}
      attention={
        session.attention
          ? {
              type: session.attention.type,
              label: ATTENTION_LABELS[session.attention.type],
            }
          : undefined
      }
      metaPrefix={sessionKindTag(session)}
      onOpen={() => props.onOpen(session.ref)}
    />
  );
  const rootRow = (node: SessionTreeNode) => {
    const kindTag = sessionKindTag(node.session);
    const childLabel = branchChildLabel(node);
    return (
      <SessionRow
        key={node.session.ref}
        session={node.session}
        provider={providerLabel(node.session.providerID)}
        time={relativeTime(node.latestAt)}
        timeAt={node.latestAt}
        ariaLabel={searchResultLabel(node.session)}
        attention={
          node.session.attention
            ? {
                type: node.session.attention.type,
                label: ATTENTION_LABELS[node.session.attention.type],
              }
            : undefined
        }
        metaPrefix={
          kindTag || childLabel ? (
            <>
              {kindTag}
              {childLabel ? (
                <span className="session-child-count">{childLabel}</span>
              ) : null}
            </>
          ) : undefined
        }
        onOpen={() => props.onOpen(node.session.ref)}
      />
    );
  };

  const load = async (
    next?: string,
    mode: "initial" | "refresh" | "revalidate" | "silent" = "initial",
    archived = includeArchived,
  ) => {
    const seq = ++loadSeq.current;
    if (next) setLoadingMore(true);
    else if (mode === "initial") setLoading(true);
    else if (mode === "revalidate" || mode === "refresh") setChecking(true);
    if (mode !== "silent") setError(undefined);
    try {
      const page = await props.client.sessions({
        limit: PAGE_SIZE,
        cursor: next,
        ...(archived ? { includeArchived: true } : {}),
      });
      if (seq !== loadSeq.current) return;
      const previous = listRef.current;
      let committed: { sessions: Session[]; cursor: string | null };
      if (next) {
        const seen = new Set(previous.sessions.map((session) => session.ref));
        committed = {
          sessions: [
            ...previous.sessions,
            ...page.data.filter((session) => !seen.has(session.ref)),
          ],
          cursor: page.cursor.next,
        };
      } else if (mode === "initial" || mode === "refresh") {
        committed = { sessions: page.data, cursor: page.cursor.next };
      } else {
        // A revalidation refreshes page 1 in place instead of replacing the
        // rows the reader already loaded deeper.
        committed = mergeSessionPage(previous, {
          sessions: page.data,
          cursor: page.cursor.next,
        });
      }
      listRef.current = committed;
      setSessions(committed.sessions);
      setCursor(committed.cursor);
      setError(undefined);
      if (!next && !archived) {
        // The offline cache is a contiguous prefix; a deeper merged list is
        // covered by the route cache instead.
        if (committed.sessions.length <= PAGE_SIZE) {
          writeSessionsCache(committed);
        }
        setSyncedAt(Date.now());
      }
    } catch (reason) {
      if (seq !== loadSeq.current) return;
      setError(
        reason instanceof Error ? reason.message : "Unable to load sessions",
      );
    } finally {
      if (seq === loadSeq.current) {
        setLoading(false);
        setLoadingMore(false);
        setChecking(false);
      }
    }
  };

  useEffect(() => {
    void load(undefined, cached ? "revalidate" : "initial");
  }, [props.client, key]);

  useSettledSessionRefresh(props.liveSeq, () => {
    void load(undefined, "silent", includeArchived);
  });

  useEffect(() => {
    if (loading || loadingMore || checking || error) return;
    if (includeArchived) return;
    writeRouteCache(key, "sessions-list", { sessions, cursor });
  }, [checking, cursor, error, includeArchived, key, loading, loadingMore, sessions]);
  const [attentionItems, setAttentionItems] = useState<Attention[]>([]);
  const [approvalItems, setApprovalItems] = useState<AutomationApproval[]>([]);
  const [attentionLoading, setAttentionLoading] = useState(true);
  const [attentionError, setAttentionError] = useState(false);

  const loadAttention = useCallback(async () => {
    try {
      const [page, approvals] = await Promise.all([
        props.client.attention(),
        props.client.automationApprovals().catch(() => []),
      ]);
      setAttentionItems(page.data);
      setApprovalItems(approvals);
      setAttentionError(false);
    } catch {
      // The rail is a summary; a failure must not break the sessions list.
      setAttentionError(true);
    } finally {
      setAttentionLoading(false);
    }
  }, [props.client]);

  useEffect(() => {
    void loadAttention();
  }, [loadAttention]);

  const seenAttentionSeq = useRef(props.attentionSeq);
  useEffect(() => {
    if (props.attentionSeq <= seenAttentionSeq.current) return;
    seenAttentionSeq.current = props.attentionSeq;
    const timer = setTimeout(() => void loadAttention(), 500);
    return () => clearTimeout(timer);
  }, [props.attentionSeq, loadAttention]);

  const sessionTitles = useMemo(
    () =>
      new Map(
        sessions.map((session) => [
          session.ref,
          rowTitle(session),
        ]),
      ),
    [sessions],
  );
  const previewTotal = attentionTotal(attentionItems, approvalItems);
  const previewItems = useMemo(
    () => attentionPreview(attentionItems, approvalItems, 3),
    [attentionItems, approvalItems],
  );
  const runningSessions = useMemo(
    () =>
      sessions
        .filter((session) => session.status === "running")
        .sort((left, right) => right.updatedAt - left.updatedAt),
    [sessions],
  );
  const todayStats = useMemo(() => {
    const start = new Date();
    start.setHours(0, 0, 0, 0);
    const startOfDay = start.getTime();
    let count = 0;
    let tokens = 0;
    let cost = 0;
    let hasCost = false;
    for (const session of sessions) {
      if (session.updatedAt < startOfDay) continue;
      count += 1;
      tokens +=
        session.tokens?.total ??
        (session.tokens?.input ?? 0) + (session.tokens?.output ?? 0);
      if (session.cost !== undefined) {
        cost += session.cost;
        hasCost = true;
      }
    }
    return { sessions: count, tokens, cost, hasCost };
  }, [sessions]);

  return (
    <>
      <div className="page-toolbar">
        <p className="page-lead">
          {experiment === "c"
            ? "Sessions from every connected provider, grouped by folder. Each folder previews the sessions that need you first; expand it for the rest. Open one to mark it read. The Inbox handles decisions and failures."
            : "Sessions from every connected provider. Unread sessions stay at the top; open one to mark it read. The Inbox handles decisions and failures."}
        </p>
        <div className="page-toolbar-actions">
          <button
            className="btn small"
            type="button"
            aria-pressed={includeArchived}
            onClick={() => {
              const next = !includeArchived;
              setIncludeArchived(next);
              void load(undefined, "refresh", next);
            }}
          >
            {includeArchived ? "Hide archived" : "Show archived"}
          </button>
          <button
            className="btn small"
            type="button"
            disabled={loading || checking}
            onClick={() =>
              void load(
                undefined,
                cached || sessions.length > 0 ? "refresh" : "initial",
                includeArchived,
              )
            }
          >
            {loading ? "Loading…" : "Refresh"}
          </button>
          <button
            className="btn primary small"
            type="button"
            disabled={props.providers.every(
              (provider) => !provider.capabilities.create,
            )}
            onClick={props.onShowNew}
          >
            New session
          </button>
        </div>
      </div>

      {props.showNew ? (
        <NewSessionForm
          client={props.client}
          providers={props.providers}
          onClose={props.onCloseNew}
          onCreated={props.onCreated}
        />
      ) : null}

      {error ? (
        sessions.length > 0 ? (
          <p className="page-offline-note" role="status">
            Offline · showing the last synced list
            {syncedAt ? ` from ${new Date(syncedAt).toLocaleString()}` : ""}.
            <button
              className="text-button"
              type="button"
              onClick={() => void load()}
            >
              Retry
            </button>
          </p>
        ) : (
          <div className="alert" role="alert">
            {error}
            <button
              className="text-button"
              type="button"
              onClick={() => void load()}
            >
              Retry
            </button>
          </div>
        )
      ) : null}

      <SessionNeedsStrip
        items={previewItems}
        total={previewTotal}
        titles={sessionTitles}
        onOpenAttention={props.onOpenAttention}
        onOpenSession={props.onOpen}
        onOpenInbox={props.onOpenInbox}
      />

      <div className="sessions-layout">
        <section className="panel sessions-panel">
          <div className="panel-head">
            <div>
              <h2>All sessions</h2>
              <p>
                {scope === "all"
                  ? `${sessions.length} sessions · ${tree.childCount} subagents${
                      experiment === "c"
                        ? " · by folder"
                        : " · unread first, then newest"
                    }`
                  : scope === "root"
                    ? `${tree.nodes.length} root sessions${
                        experiment === "c"
                          ? " · by folder"
                          : " · unread first, then newest"
                      }`
                    : `${subagentSessions.length} subagents · unread first, then newest`}
              </p>
            </div>
            <div
              className="session-scope"
              role="group"
              aria-label="Session scope"
            >
              {(["all", "root", "subagent"] as const).map((value) => (
                <button
                  key={value}
                  className={`chip ${scope === value ? "active" : ""}`}
                  type="button"
                  aria-pressed={scope === value}
                  onClick={() => setScope(value)}
                >
                  {value === "all"
                    ? "All"
                    : value === "root"
                      ? "Root"
                      : "Subagents"}
                </button>
              ))}
            </div>
          </div>
          {loading && sessions.length === 0 ? (
            <div className="empty">Loading sessions…</div>
          ) : checking && sessions.length === 0 ? (
            <div className="empty">Checking for sessions…</div>
          ) : sessions.length === 0 ? (
            <div className="empty">No sessions returned by the provider.</div>
          ) : experiment === "c" ? (
            scope === "root" && tree.nodes.length === 0 ? (
              <div className="empty">No root sessions in the loaded page.</div>
            ) : (
              <SessionFolderGroups
                groups={scope === "root" ? rootFolderGroups : allFolderGroups}
                expanded={expanded}
                onToggle={toggle}
                onOpen={props.onOpen}
                labels={labels}
                collapsed={collapsedFolders}
                full={fullFolders}
                onToggleFolder={toggleFolder}
                onToggleFull={toggleFullFolder}
                idPrefix="page-folder"
                showSignals
              />
            )
          ) : scope === "all" ? (
            <div className="session-list">
              {rootGroups.unread.length > 0 ? (
                <SessionUnreadGroup
                  count={rootGroups.unread.length}
                  hasRest={
                    rootGroups.read.length > 0 || tree.orphans.length > 0
                  }
                >
                  <SessionTree
                    nodes={rootGroups.unread}
                    expanded={expanded}
                    onToggle={toggle}
                    onOpen={props.onOpen}
                    labels={labels}
                  />
                </SessionUnreadGroup>
              ) : null}
              {rootGroups.read.length > 0 ? (
                <SessionTree
                  nodes={rootGroups.read}
                  expanded={expanded}
                  onToggle={toggle}
                  onOpen={props.onOpen}
                  labels={labels}
                />
              ) : null}
              {tree.orphans.length > 0 ? (
                <div className="session-tree-orphans">
                  <div className="session-tree-section-label">
                    Subagents without a loaded parent
                  </div>
                  {[...orphanGroups.unread, ...orphanGroups.read].map(sessionRow)}
                </div>
              ) : null}
            </div>
          ) : scope === "root" ? (
            <div className="session-list">
              {tree.nodes.length === 0 ? (
                <div className="empty">No root sessions in the loaded page.</div>
              ) : (
                <>
                  {rootGroups.unread.length > 0 ? (
                    <SessionUnreadGroup
                      count={rootGroups.unread.length}
                      hasRest={rootGroups.read.length > 0}
                    >
                      {rootGroups.unread.map(rootRow)}
                    </SessionUnreadGroup>
                  ) : null}
                  {rootGroups.read.length > 0 ? (
                    <div className="session-list">
                      {rootGroups.read.map(rootRow)}
                    </div>
                  ) : null}
                </>
              )}
            </div>
          ) : (
            <div className="session-list">
              {subagentSessions.length === 0 ? (
                <div className="empty">No subagents in the loaded page.</div>
              ) : (
                <>
                  {subagentGroups.unread.length > 0 ? (
                    <SessionUnreadGroup
                      count={subagentGroups.unread.length}
                      hasRest={subagentGroups.read.length > 0}
                    >
                      {subagentGroups.unread.map(sessionRow)}
                    </SessionUnreadGroup>
                  ) : null}
                  {subagentGroups.read.length > 0 ? (
                    <div className="session-list">
                      {subagentGroups.read.map(sessionRow)}
                    </div>
                  ) : null}
                </>
              )}
            </div>
          )}
          {cursor ? (
            <button
              className="btn small load-more"
              type="button"
              disabled={loadingMore}
              onClick={() => void load(cursor, "initial", includeArchived)}
            >
              {loadingMore ? "Loading…" : "Load more"}
            </button>
          ) : null}
        </section>

        <SessionRail
          items={previewItems}
          total={previewTotal}
          loading={attentionLoading}
          error={attentionError}
          titles={sessionTitles}
          running={runningSessions.slice(0, 3)}
          runningTotal={runningSessions.length}
          loadedOnly={Boolean(cursor)}
          stats={todayStats}
          onOpenAttention={props.onOpenAttention}
          onOpenSession={props.onOpen}
          onOpenInbox={props.onOpenInbox}
        />
      </div>
    </>
  );
});


export function ProviderForm(props: {
  client: HubClient;
  provider?: Provider;
  onClose: () => void;
  onSaved: (provider: Provider) => void;
}) {
  const editing = props.provider;
  const initialType: "opencode" | "openwebui" | "hermes" =
    editing?.type === "openwebui"
      ? "openwebui"
      : editing?.type === "hermes"
        ? "hermes"
        : "opencode";
  const initialAuth: ProviderAuthKind =
    editing?.authKind ?? (initialType === "opencode" ? "basic" : "bearer");
  const [id, setId] = useState(editing?.id ?? "");
  const [type, setType] = useState<"opencode" | "openwebui" | "hermes">(
    initialType,
  );
  const [name, setName] = useState(editing?.name ?? "");
  const [baseUrl, setBaseUrl] = useState(editing?.baseUrl ?? "");
  const [authKind, setAuthKind] = useState<ProviderAuthKind>(initialAuth);
  const [username, setUsername] = useState(
    editing?.authUsername ?? "opencode",
  );
  const [secret, setSecret] = useState("");
  const [enabled, setEnabled] = useState(editing?.enabled ?? true);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string>();
  const formRef = useRef<HTMLFormElement | null>(null);
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  useInlinePanelFocus(formRef, headingRef);

  const authChanged = Boolean(editing) && editing?.authKind !== authKind;
  const secretRequired = authKind !== "none" && (!editing || authChanged);

  const chooseType = (next: "opencode" | "openwebui" | "hermes") => {
    setType(next);
    setAuthKind(next === "opencode" ? "basic" : "bearer");
    if (next === "opencode" && !username.trim()) setUsername("opencode");
  };

  const submit = async () => {
    if (submitting) return;
    const providerID = id.trim();
    if (!/^[a-zA-Z0-9._-]+$/.test(providerID)) {
      setError("Use letters, numbers, dot, underscore, or dash for the ID.");
      return;
    }
    try {
      new URL(baseUrl.trim());
    } catch {
      setError("Enter a valid base URL including the scheme.");
      return;
    }
    if (secretRequired && !secret.trim()) {
      setError(
        authKind === "basic"
          ? "Enter the password for this provider."
          : "Enter the token for this provider.",
      );
      return;
    }

    const normalizedBaseUrl = baseUrl.trim().replace(/\/+$/, "");
    setSubmitting(true);
    setError(undefined);
    try {
      if (!editing) {
        const auth: ProviderInput["auth"] =
          authKind === "none"
            ? { kind: "none" }
            : authKind === "basic"
              ? {
                  kind: "basic",
                  username: username.trim() || "opencode",
                  password: secret,
                }
              : { kind: "bearer", token: secret };
        const saved = await props.client.addProvider({
          id: providerID,
          type,
          ...(name.trim() ? { name: name.trim() } : {}),
          baseUrl: normalizedBaseUrl,
          auth,
          enabled,
        });
        props.onSaved(saved);
        return;
      }

      const auth: ProviderUpdateInput["auth"] =
        authKind === "none"
          ? { kind: "none" }
          : authKind === "basic"
            ? {
                kind: "basic",
                username: username.trim() || "opencode",
                ...(secret ? { password: secret } : {}),
              }
            : {
                kind: "bearer",
                ...(secret ? { token: secret } : {}),
              };
      const saved = await props.client.updateProvider(editing.id, {
        type,
        ...(name.trim() ? { name: name.trim() } : {}),
        baseUrl: normalizedBaseUrl,
        auth,
        enabled,
      });
      props.onSaved(saved);
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : "Unable to save the provider",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const authChoices: Array<[ProviderAuthKind, string]> =
    type === "opencode"
      ? [
          ["basic", "Basic auth"],
          ["none", "No authentication"],
        ]
      : [
          ["bearer", "Bearer token"],
          ["none", "No authentication"],
        ];

  return (
    <form
      className="provider-form"
      ref={formRef}
      onSubmit={(event) => {
        event.preventDefault();
        void submit();
      }}
    >
      <div className="panel-head">
        <div>
          <h3 ref={headingRef} tabIndex={-1}>
            {editing ? "Edit provider" : "Add provider"}
          </h3>
          <p>
            Stored in the hub config file. Credentials are write-only and never
            returned by the API.
          </p>
        </div>
        <button
          className="icon-btn"
          type="button"
          onClick={props.onClose}
          aria-label="Close provider form"
        >
          <Icon name="x" size={16} />
        </button>
      </div>

      <div className="form-grid">
        <label className="form-field">
          <span>Provider ID</span>
          <input
            value={id}
            disabled={Boolean(editing)}
            aria-required="true"
            placeholder="desktop-opencode"
            autoComplete="off"
            spellCheck={false}
            onChange={(event) =>
              setId((event.currentTarget as HTMLInputElement).value)
            }
          />
        </label>
        <label className="form-field">
          <span>Type</span>
          <select
            value={type}
            onChange={(event) =>
              chooseType(
                (event.currentTarget as HTMLSelectElement).value as
                  | "opencode"
                  | "openwebui"
                  | "hermes",
              )
            }
          >
            <option value="opencode">OpenCode</option>
            <option value="openwebui">Open WebUI</option>
            <option value="hermes">Hermes</option>
          </select>
        </label>
        <label className="form-field">
          <span>Name</span>
          <input
            value={name}
            placeholder="Desktop OpenCode"
            onChange={(event) =>
              setName((event.currentTarget as HTMLInputElement).value)
            }
          />
        </label>
        <label className="form-field">
          <span>Base URL</span>
          <input
            value={baseUrl}
            aria-required="true"
            placeholder="http://127.0.0.1:4096"
            autoComplete="off"
            spellCheck={false}
            onChange={(event) =>
              setBaseUrl((event.currentTarget as HTMLInputElement).value)
            }
          />
        </label>
        <label className="form-field">
          <span>Authentication</span>
          <select
            value={authKind}
            onChange={(event) =>
              setAuthKind(
                (event.currentTarget as HTMLSelectElement)
                  .value as ProviderAuthKind,
              )
            }
          >
            {authChoices.map(([value, label]) => (
              <option value={value} key={value}>
                {label}
              </option>
            ))}
          </select>
        </label>
        {authKind === "basic" ? (
          <label className="form-field">
            <span>Username</span>
            <input
              value={username}
              autoComplete="off"
              onChange={(event) =>
                setUsername((event.currentTarget as HTMLInputElement).value)
              }
            />
          </label>
        ) : null}
        {authKind !== "none" ? (
          <label className="form-field span-2">
            <span>{authKind === "basic" ? "Password" : "API token"}</span>
            <input
              type="password"
              value={secret}
              aria-required={secretRequired}
              autoComplete="new-password"
              placeholder={
                editing && !authChanged
                  ? "Leave blank to keep the current credential"
                  : "Required"
              }
              onChange={(event) =>
                setSecret((event.currentTarget as HTMLInputElement).value)
              }
            />
          </label>
        ) : null}
        {authKind !== "none" ? (
          <p className="form-note">
            {type === "opencode" ? (
              <>
                Run <code>opencode service get password</code> on the machine
                that runs OpenCode. The username is <code>opencode</code>.
              </>
            ) : (
              <>
                Create the key in Open WebUI under{" "}
                <strong>Settings → Account → API keys</strong>.
              </>
            )}
          </p>
        ) : null}
        <label className="check-field span-2">
          <input
            type="checkbox"
            checked={enabled}
            onChange={(event) =>
              setEnabled((event.currentTarget as HTMLInputElement).checked)
            }
          />
          Enabled
        </label>
      </div>

      {error ? (
        <div className="form-error" role="alert">
          {error}
        </div>
      ) : null}

      <div className="form-actions">
        <button className="btn small" type="button" onClick={props.onClose}>
          Cancel
        </button>
        <button
          className="btn primary small"
          type="submit"
          disabled={submitting}
        >
          {submitting
            ? "Saving…"
            : editing
              ? "Save provider"
              : "Add provider"}
        </button>
      </div>
    </form>
  );
}

export interface NewSessionDefaults {
  providerID?: string;
  directory?: string;
  agent?: string;
  model?: string;
}

export interface NewSessionContext {
  providerLabel?: string;
  project?: string;
  directory?: string;
  agent?: string;
  model?: string;
}

export function NewSessionDialog(props: {
  open: boolean;
  client: HubClient;
  providers: Provider[];
  defaults?: NewSessionDefaults;
  context?: NewSessionContext;
  onClose: () => void;
  onCreated: (ref: string) => void;
}) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const openerRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (props.open && !dialog.open) {
      openerRef.current =
        document.activeElement instanceof HTMLElement
          ? document.activeElement
          : null;
      dialog.showModal();
    }
    if (!props.open && dialog.open) dialog.close();
  }, [props.open]);

  return (
    <dialog
      className="new-session-dialog"
      ref={dialogRef}
      aria-label="New session"
      onClose={() => {
        if (props.open) props.onClose();
        const opener = openerRef.current;
        openerRef.current = null;
        if (opener?.isConnected) opener.focus();
      }}
      onCancel={() => {
        props.onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) props.onClose();
      }}
    >
      {props.open ? (
        <NewSessionForm
          client={props.client}
          providers={props.providers}
          defaults={props.defaults}
          context={props.context}
          variant="dialog"
          initialFocusSelector="#new-session-title-input"
          onClose={props.onClose}
          onCreated={props.onCreated}
        />
      ) : null}
    </dialog>
  );
}

export function NewSessionForm(props: {
  client: HubClient;
  providers: Provider[];
  defaults?: NewSessionDefaults;
  context?: NewSessionContext;
  variant?: "page" | "dialog";
  initialFocusSelector?: string;
  onClose: () => void;
  onCreated: (ref: string) => void;
}) {
  const creatable = props.providers.filter(
    (provider) => provider.enabled && provider.capabilities.create,
  );
  const defaultProvider =
    creatable.find((provider) => provider.id === props.defaults?.providerID) ??
    creatable[0];
  const [providerID, setProviderID] = useState(defaultProvider?.id ?? "");
  const [options, setOptions] = useState<ProviderOptions>();
  const [title, setTitle] = useState("");
  const [directory, setDirectory] = useState(props.defaults?.directory ?? "");
  const [agent, setAgent] = useState(props.defaults?.agent ?? "");
  const [model, setModel] = useState(props.defaults?.model ?? "");
  const [prompt, setPrompt] = useState("");
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string>();
  const [createdRef, setCreatedRef] = useState<string>();
  const panelRef = useRef<HTMLElement | null>(null);
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  useInlinePanelFocus(panelRef, headingRef, props.initialFocusSelector);

  const selectedProvider = creatable.find(
    (provider) => provider.id === providerID,
  );
  const supportsOptions = Boolean(selectedProvider?.capabilities.options);
  const supportsDirectory = Boolean(selectedProvider?.capabilities.directory);

  const contextAgent =
    options?.agents.find((item) => item.id === agent)?.label ??
    props.context?.agent;
  const contextModel =
    options?.models.find((item) => item.id === model)?.label ??
    props.context?.model;

  useEffect(() => {
    const available = props.providers.filter(
      (provider) => provider.enabled && provider.capabilities.create,
    );
    if (
      providerID &&
      available.some((provider) => provider.id === providerID)
    ) {
      return;
    }
    setProviderID(available[0]?.id ?? "");
  }, [props.providers, providerID]);

  useEffect(() => {
    const defaults =
      providerID === props.defaults?.providerID ? props.defaults : undefined;
    // Never carry a previous provider's directory, agent, or model into the
    // new provider's form.
    setAgent("");
    setModel("");
    setDirectory(supportsDirectory ? (defaults?.directory ?? "") : "");

    if (!providerID || !supportsOptions) {
      setOptions(undefined);
      setLoading(false);
      setError(undefined);
      return;
    }

    let cancelled = false;
    setLoading(true);
    setError(undefined);
    setOptions(undefined);
    props.client
      .options(providerID)
      .then((next) => {
        if (cancelled) return;
        setOptions(next);
        const agent = defaults?.agent
          ? next.agents.find((item) => item.id === defaults.agent)?.id
          : undefined;
        const model = defaults?.model
          ? next.models.find((item) => item.id === defaults.model)?.id
          : undefined;
        if (supportsDirectory) {
          setDirectory(
            defaults?.directory ??
              next.defaults?.directory ??
              next.directories[0] ??
              "",
          );
        }
        setAgent(agent ?? next.defaults?.agent ?? next.agents[0]?.id ?? "");
        setModel(model ?? next.defaults?.model ?? next.models[0]?.id ?? "");
      })
      .catch((reason) => {
        if (!cancelled) {
          setError(
            reason instanceof Error
              ? reason.message
              : "Unable to load provider options",
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [props.client, providerID, supportsOptions, supportsDirectory]);

  const sendFirstPrompt = async (ref: string) => {
    setSubmitting(true);
    setError(undefined);
    try {
      await props.client.sendMessage(ref, { text: prompt.trim() });
    } catch (reason) {
      // Keep the panel open: the session exists, so the failure must stay
      // visible and retryable instead of navigating into an empty chat.
      setCreatedRef(ref);
      setSubmitting(false);
      setError(
        reason instanceof Error
          ? `Session created, but the first prompt failed: ${reason.message}`
          : "Session created, but the first prompt failed",
      );
      return;
    }
    setSubmitting(false);
    props.onCreated(ref);
  };

  const submit = async () => {
    if (submitting) return;
    if (createdRef) {
      if (!prompt.trim()) return;
      await sendFirstPrompt(createdRef);
      return;
    }
    if (!providerID || !title.trim()) return;
    setSubmitting(true);
    setError(undefined);
    let session;
    try {
      session = await props.client.createSession({
        providerID,
        title: title.trim(),
        ...(supportsDirectory && directory ? { directory } : {}),
        ...(agent ? { agent } : {}),
        ...(model ? { model } : {}),
      });
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Unable to create the session",
      );
      setSubmitting(false);
      return;
    }

    if (prompt.trim()) {
      await sendFirstPrompt(session.ref);
      return;
    }
    setSubmitting(false);
    props.onCreated(session.ref);
  };

  return (
    <section className="panel new-session-panel" ref={panelRef}>
      <div className="panel-head">
        <div>
          <h2 ref={headingRef} tabIndex={-1}>
            New session
          </h2>
          <p>
            {props.variant === "dialog"
              ? "A fresh chat. History and lineage stay with the current session."
              : "Create a session and optionally send the first prompt."}
          </p>
        </div>
        <button
          className="icon-btn"
          type="button"
          onClick={props.onClose}
          aria-label="Close new session"
        >
          <Icon name="x" size={16} />
        </button>
      </div>

      {props.variant === "dialog" && props.context ? (
        <>
          <p className="new-session-context-label">Starting from</p>
          <div className="new-session-context">
            <span className="provider-badge">
              <i />
              {props.context.providerLabel ?? providerID}
            </span>
            {[
              props.context.project,
              props.context.directory,
              contextAgent,
              contextModel,
            ]
              .filter((value): value is string => Boolean(value))
              .map((value) => (
                <span key={value}>
                  <span className="dot-sep">·</span> {value}
                </span>
              ))}
          </div>
        </>
      ) : null}

      {creatable.length === 0 ? (
        <div className="empty">
          No configured provider supports session creation.
        </div>
      ) : (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            void submit();
          }}
        >
          <div className="form-grid">
            <label className="form-field">
              <span>Provider</span>
              <select
                value={providerID}
                onChange={(event) =>
                  setProviderID(
                    (event.currentTarget as HTMLSelectElement).value,
                  )
                }
              >
                {creatable.map((provider) => (
                  <option value={provider.id} key={provider.id}>
                    {provider.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="form-field">
              <span>Title</span>
              <input
                id="new-session-title-input"
                value={title}
                aria-required="true"
                placeholder="Investigate auth race"
                onChange={(event) =>
                  setTitle((event.currentTarget as HTMLInputElement).value)
                }
              />
            </label>
            {supportsDirectory ? (
              <label className="form-field span-2">
                <span>Project directory</span>
                <input
                  value={directory}
                  list="new-session-directories"
                  placeholder="/home/me/oktoso"
                  onChange={(event) =>
                    setDirectory(
                      (event.currentTarget as HTMLInputElement).value,
                    )
                  }
                />
                <datalist id="new-session-directories">
                  {(options?.directories ?? []).map((item) => (
                    <option value={item} key={item} />
                  ))}
                </datalist>
              </label>
            ) : null}
            {(options?.agents.length ?? 0) > 0 ? (
              <label className="form-field">
                <span>Agent</span>
                <select
                  value={agent}
                  disabled={loading}
                  onChange={(event) =>
                    setAgent((event.currentTarget as HTMLSelectElement).value)
                  }
                >
                  {options?.agents.map((item) => (
                    <option value={item.id} key={item.id}>
                      {item.label}
                    </option>
                  ))}
                </select>
              </label>
            ) : null}
            {(options?.models.length ?? 0) > 0 ? (
              <label className="form-field">
                <span>Model</span>
                <select
                  value={model}
                  disabled={loading}
                  onChange={(event) =>
                    setModel((event.currentTarget as HTMLSelectElement).value)
                  }
                >
                  <ModelSelectOptions models={options?.models ?? []} />
                </select>
              </label>
            ) : null}
            {!supportsOptions ? (
              <p className="form-note span-2">
                This provider manages its own model and working directory.
              </p>
            ) : null}
            <label className="form-field span-2">
              <span>First prompt</span>
              <textarea
                rows={3}
                value={prompt}
                placeholder="Start by reading the auth middleware."
                onChange={(event) =>
                  setPrompt((event.currentTarget as HTMLTextAreaElement).value)
                }
              />
            </label>
            {props.variant === "dialog" && props.context?.directory ? (
              <p className="new-session-shared-note span-2">
                Both chats share this checkout. Create a worktree first for
                genuinely parallel work.
              </p>
            ) : null}
          </div>

          {loading ? (
            <div className="form-note">Loading provider options…</div>
          ) : null}
          {error ? (
            <div className="form-error" role="alert">
              {error}
            </div>
          ) : null}

          <div className="form-actions">
            {createdRef ? (
              <>
                <button
                  className="btn small"
                  type="button"
                  onClick={() => props.onCreated(createdRef)}
                >
                  Open session
                </button>
                <button
                  className="btn primary small"
                  type="submit"
                  disabled={submitting || !prompt.trim()}
                >
                  {submitting ? "Sending…" : "Retry prompt"}
                </button>
              </>
            ) : (
              <>
                <button
                  className="btn small"
                  type="button"
                  onClick={props.onClose}
                >
                  Cancel
                </button>
                <button
                  className="btn primary small"
                  type="submit"
                  disabled={
                    loading || submitting || !title.trim() || !providerID
                  }
                >
                  {submitting ? "Creating…" : "Create session"}
                </button>
              </>
            )}
          </div>
        </form>
      )}
    </section>
  );
}
