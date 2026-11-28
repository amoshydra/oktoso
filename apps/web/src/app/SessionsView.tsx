import { useEffect, useMemo, useRef, useState } from "react";
import type {
  HubEvent,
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
import { SessionTree, type SessionTreeLabels } from "./SessionTree";
import { SessionUnreadGroup } from "./SessionUnreadGroup";
import {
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

export function ChatSidebar(props: {
  client: HubClient;
  events: HubEvent[];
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

  const load = async () => {
    setError(undefined);
    try {
      const page = await props.client.sessions({ limit: 100 });
      setSessions(page.data);
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : "Unable to load sessions",
      );
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
  }, [props.client]);

  const liveSeq =
    props.events.find(
      (event) => event.type.startsWith("session.") || event.type === "resync",
    )?.seq ?? 0;
  useEffect(() => {
    if (!liveSeq) return;
    const timer = setTimeout(() => void load(), 600);
    return () => clearTimeout(timer);
  }, [liveSeq]);

  const all = [...sessions];
  if (
    props.activeSession &&
    !all.some((session) => session.ref === props.activeSession!.ref)
  ) {
    all.push(props.activeSession);
  }
  all.sort((left, right) => right.updatedAt - left.updatedAt);

  const tree = buildSessionTree(all);
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  useEffect(() => {
    const parentRef = props.activeSession?.parentRef;
    if (!parentRef) return;
    setExpanded((current) =>
      current.has(parentRef) ? current : new Set(current).add(parentRef),
    );
  }, [props.activeSession?.parentRef]);

  const needle = query.trim().toLowerCase();
  const matches = (session: Session) => {
    if (provider !== "all" && session.providerID !== provider) return false;
    if (status !== "all" && session.status !== status) return false;
    if (!needle) return true;
    return searchResultLabel(session).toLowerCase().includes(needle);
  };
  const filteredNodes = filterSessionTree(tree.nodes, matches);
  const filteredOrphans = tree.orphans.filter(matches);
  const filteredCount =
    countTreeSessions(filteredNodes) + filteredOrphans.length;

  const groups: Array<{
    label: string;
    nodes: typeof filteredNodes;
    orphans: Session[];
  }> = [];
  for (const node of filteredNodes) {
    const label = sidebarGroupLabel(node.latestAt);
    const group = groups.find((candidate) => candidate.label === label);
    if (group) group.nodes.push(node);
    else groups.push({ label, nodes: [node], orphans: [] });
  }
  for (const orphan of filteredOrphans) {
    const label = sidebarGroupLabel(orphan.updatedAt);
    const group = groups.find((candidate) => candidate.label === label);
    if (group) group.orphans.push(orphan);
    else groups.push({ label, nodes: [], orphans: [orphan] });
  }

  const toggle = (ref: string) => {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(ref)) next.delete(ref);
      else next.add(ref);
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

  return (
    <aside className="chat-sidebar" aria-label="Session list">
      <div className="chat-sidebar-head">
        <span className="chat-sidebar-label">Sessions</span>
        <span className="chat-sidebar-count">{filteredCount}</span>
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

      <div className="chat-sidebar-list">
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
        ) : filteredCount === 0 ? (
          <div className="chat-sidebar-empty">No sessions match.</div>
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
                  />
                ) : null}
                {group.orphans.map((session) => (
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
                    onOpen={() => props.onOpen(session.ref)}
                  />
                ))}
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
}

export function SessionsView(props: {
  client: HubClient;
  events: HubEvent[];
  providers: Provider[];
  showNew: boolean;
  onShowNew: () => void;
  onCloseNew: () => void;
  onCreated: (ref: string) => void;
  onOpen: (ref: string) => void;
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
  const [scope, setScope] = useState<"all" | "root" | "subagent">("all");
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
    () => partitionUnread(tree.nodes, (node) => node.session.unread),
    [tree.nodes],
  );
  const subagentGroups = useMemo(
    () => partitionUnread(subagentSessions, (session) => session.unread),
    [subagentSessions],
  );
  const orphanGroups = useMemo(
    () => partitionUnread(tree.orphans, (session) => session.unread),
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
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const toggle = (ref: string) => {
    setExpanded((current) => {
      const next = new Set(current);
      if (next.has(ref)) next.delete(ref);
      else next.add(ref);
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
    mode: "initial" | "revalidate" | "silent" = "initial",
  ) => {
    if (next) setLoadingMore(true);
    else if (mode === "initial") setLoading(true);
    else if (mode === "revalidate") setChecking(true);
    if (mode !== "silent") setError(undefined);
    try {
      const page = await props.client.sessions({ limit: 50, cursor: next });
      setSessions((current) => {
        if (!next) return page.data;
        const seen = new Set(current.map((session) => session.ref));
        return [
          ...current,
          ...page.data.filter((session) => !seen.has(session.ref)),
        ];
      });
      setCursor(page.cursor.next);
      setError(undefined);
      if (!next) {
        writeSessionsCache({ sessions: page.data, cursor: page.cursor.next });
        setSyncedAt(Date.now());
      }
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : "Unable to load sessions",
      );
    } finally {
      if (!next) setLoading(false);
      setLoadingMore(false);
      if (mode === "revalidate") setChecking(false);
    }
  };

  useEffect(() => {
    void load(undefined, cached ? "revalidate" : "initial");
  }, [props.client, key]);

  const liveSeq =
    props.events.find(
      (event) =>
        event.type.startsWith("session.") || event.type === "resync",
    )?.seq ?? 0;
  const seenLiveSeq = useRef(liveSeq);
  useEffect(() => {
    if (liveSeq <= seenLiveSeq.current) return;
    seenLiveSeq.current = liveSeq;
    const timer = setTimeout(() => void load(undefined, "silent"), 500);
    return () => clearTimeout(timer);
  }, [liveSeq]);

  useEffect(() => {
    if (loading || loadingMore || checking || error) return;
    writeRouteCache(key, "sessions-list", { sessions, cursor });
  }, [checking, cursor, error, key, loading, loadingMore, sessions]);

  return (
    <>
      <div className="page-toolbar">
        <p className="page-lead">
          Sessions from every connected provider. Unread sessions stay at the
          top; open one to mark it read. The Inbox handles decisions and
          failures.
        </p>
        <div className="page-toolbar-actions">
          <button
            className="btn small"
            type="button"
            disabled={loading || checking}
            onClick={() =>
              void load(
                undefined,
                cached || sessions.length > 0 ? "revalidate" : "initial",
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

      <section className="panel sessions-panel">
        <div className="panel-head">
          <div>
            <h2>All sessions</h2>
            <p>
              {scope === "all"
                ? `${sessions.length} sessions · ${tree.childCount} subagents`
                : scope === "root"
                  ? `${tree.nodes.length} root sessions`
                  : `${subagentSessions.length} subagents`}{" "}
              · unread first, then newest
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
            onClick={() => void load(cursor)}
          >
            {loadingMore ? "Loading…" : "Load more"}
          </button>
        ) : null}
      </section>
    </>
  );
}

export function ProviderForm(props: {
  client: HubClient;
  provider?: Provider;
  onClose: () => void;
  onSaved: (provider: Provider) => void;
}) {
  const editing = props.provider;
  const initialType =
    editing?.type === "openwebui" ? "openwebui" : "opencode";
  const initialAuth: ProviderAuthKind =
    editing?.authKind ?? (initialType === "openwebui" ? "bearer" : "basic");
  const [id, setId] = useState(editing?.id ?? "");
  const [type, setType] = useState<"opencode" | "openwebui">(initialType);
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

  const chooseType = (next: "opencode" | "openwebui") => {
    setType(next);
    setAuthKind(next === "openwebui" ? "bearer" : "basic");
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
    type === "openwebui"
      ? [
          ["bearer", "Bearer token"],
          ["none", "No authentication"],
        ]
      : [
          ["basic", "Basic auth"],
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
                  | "openwebui",
              )
            }
          >
            <option value="opencode">OpenCode</option>
            <option value="openwebui">Open WebUI</option>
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

export function NewSessionForm(props: {
  client: HubClient;
  providers: Provider[];
  onClose: () => void;
  onCreated: (ref: string) => void;
}) {
  const creatable = props.providers.filter(
    (provider) => provider.enabled && provider.capabilities.create,
  );
  const [providerID, setProviderID] = useState(creatable[0]?.id ?? "");
  const [options, setOptions] = useState<ProviderOptions>();
  const [title, setTitle] = useState("");
  const [directory, setDirectory] = useState("");
  const [agent, setAgent] = useState("");
  const [model, setModel] = useState("");
  const [prompt, setPrompt] = useState("");
  const [loading, setLoading] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string>();
  const [createdRef, setCreatedRef] = useState<string>();
  const panelRef = useRef<HTMLElement | null>(null);
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  useInlinePanelFocus(panelRef, headingRef);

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
    if (!providerID) return;
    let cancelled = false;
    setLoading(true);
    setError(undefined);
    setOptions(undefined);
    props.client
      .options(providerID)
      .then((next) => {
        if (cancelled) return;
        setOptions(next);
        setDirectory(next.defaults?.directory ?? next.directories[0] ?? "");
        setAgent(next.defaults?.agent ?? next.agents[0]?.id ?? "");
        setModel(next.defaults?.model ?? next.models[0]?.id ?? "");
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
  }, [props.client, providerID]);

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
        ...(directory ? { directory } : {}),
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
            Create an OpenCode session and optionally send the first prompt.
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
                value={title}
                aria-required="true"
                placeholder="Investigate auth race"
                onChange={(event) =>
                  setTitle((event.currentTarget as HTMLInputElement).value)
                }
              />
            </label>
            <label className="form-field span-2">
              <span>Project directory</span>
              <input
                value={directory}
                list="new-session-directories"
                placeholder="/home/me/oktoso"
                onChange={(event) =>
                  setDirectory((event.currentTarget as HTMLInputElement).value)
                }
              />
              <datalist id="new-session-directories">
                {(options?.directories ?? []).map((item) => (
                  <option value={item} key={item} />
                ))}
              </datalist>
            </label>
            <label className="form-field">
              <span>Agent</span>
              <select
                value={agent}
                disabled={loading}
                onChange={(event) =>
                  setAgent((event.currentTarget as HTMLSelectElement).value)
                }
              >
                {(options?.agents ?? []).map((item) => (
                  <option value={item.id} key={item.id}>
                    {item.label}
                  </option>
                ))}
              </select>
            </label>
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
