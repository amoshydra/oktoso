import { useEffect, useRef, useState } from "react";
import type {
  Provider,
  SearchResult,
  Session,
  SessionStatus,
  SessionWarning,
} from "@amoshydra/oktoso-contracts";
import type { HubClient } from "@amoshydra/oktoso-client";
import { useRouteDataKey, type NavigateOptions } from "./history";
import { type SearchScope } from "./router";
import {
  readRouteCache,
  searchDataKey,
  writeRouteCache,
} from "./route-cache";
import { useRevalidationIndicator } from "./revalidation";
import { highlightParts } from "./search-highlight";
import { SessionRow, sessionKindTag } from "./SessionRow";
import {
  ATTENTION_LABELS,
  providerLabel,
  relativeTime,
  searchResultLabel,
  statusLabel,
  type SearchState,
} from "./app-helpers";

interface SearchSnapshot {
  sessions: Session[];
  hits: SearchResult[];
  warnings: SessionWarning[];
  indexed: { enabled: boolean; ready: boolean };
  deep?: { scanned: number; complete: boolean };
}

export function SearchView(props: {
  client: HubClient;
  providers: Provider[];
  query: string;
  provider: string;
  status: SessionStatus | "all";
  scope: SearchScope;
  onNavigate: (next: SearchState, options?: NavigateOptions) => void;
  onOpen: (ref: string, messageID?: string) => void;
}) {
  const key = useRouteDataKey();
  const [cached] = useState<SearchSnapshot | undefined>(() =>
    readRouteCache<SearchSnapshot>(key, "search"),
  );
  const [draft, setDraft] = useState(props.query);
  const [sessions, setSessions] = useState<Session[]>(
    () => cached?.sessions ?? [],
  );
  const [hits, setHits] = useState<SearchResult[]>(() => cached?.hits ?? []);
  const [indexed, setIndexed] = useState(
    () => cached?.indexed ?? { enabled: true, ready: true },
  );
  const [deep, setDeep] = useState(false);
  const [deepInfo, setDeepInfo] = useState(cached?.deep);
  const initialQuery = props.query.trim();
  const initialHasRequest =
    props.scope === "messages"
      ? initialQuery.length > 0
      : initialQuery.length > 0 ||
        props.provider !== "all" ||
        props.status !== "all";
  const [loading, setLoading] = useState(!cached && initialHasRequest);
  const [checking, setChecking] = useState(Boolean(cached));
  const [warnings, setWarnings] = useState<SessionWarning[]>(
    () => cached?.warnings ?? [],
  );
  const [error, setError] = useState<string>();
  const [attempt, setAttempt] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const requestRef = useRef(0);
  const sentQuery = useRef(props.query);
  const { provider, status, scope } = props;
  useRevalidationIndicator(checking);

  const trimmed = draft.trim();
  const hasFilters = provider !== "all" || status !== "all";
  const messages = scope === "messages";

  useEffect(() => {
    const request = ++requestRef.current;
    setError(undefined);

    if (messages ? !trimmed : !trimmed && !hasFilters) {
      setSessions([]);
      setHits([]);
      setWarnings([]);
      setLoading(false);
      setChecking(false);
      return;
    }

    const requestKey = `${searchDataKey({
      query: trimmed,
      provider,
      status,
      scope,
    })}${messages && deep ? "|deep" : ""}`;
    const cachedPage = readRouteCache<SearchSnapshot>(requestKey, "search");
    if (cachedPage) {
      setSessions(cachedPage.sessions);
      setHits(cachedPage.hits);
      setWarnings(cachedPage.warnings);
      setIndexed(cachedPage.indexed);
      setDeepInfo(cachedPage.deep);
      setLoading(false);
      setChecking(true);
    } else {
      setDeepInfo(undefined);
      setLoading(true);
      setChecking(false);
    }

    const timer = setTimeout(() => {
      const done = (run: () => void) => {
        if (request !== requestRef.current) return;
        run();
        setLoading(false);
        setChecking(false);
      };

      if (messages) {
        props.client
          .search({
            q: trimmed,
            scope: "messages",
            ...(provider !== "all" ? { provider } : {}),
            ...(status !== "all" ? { status } : {}),
            ...(deep ? { deep: true } : {}),
            limit: 50,
          })
          .then((page) => {
            const nextIndexed = { enabled: page.enabled, ready: page.ready };
            const nextDeep = page.deep;
            done(() => {
              setSessions([]);
              setHits(page.data);
              setWarnings([]);
              setIndexed(nextIndexed);
              setDeepInfo(nextDeep);
              writeRouteCache<SearchSnapshot>(requestKey, "search", {
                sessions: [],
                hits: page.data,
                warnings: [],
                indexed: nextIndexed,
                ...(nextDeep ? { deep: nextDeep } : {}),
              });
            });
          })
          .catch((reason: unknown) =>
            done(() => {
              if (!cachedPage) setHits([]);
              setError(
                reason instanceof Error
                  ? reason.message
                  : "Unable to search messages",
              );
            }),
          );
        return;
      }

      props.client
        .sessions({
          ...(trimmed ? { q: trimmed } : {}),
          ...(provider !== "all" ? { provider } : {}),
          ...(status !== "all" ? { status } : {}),
          limit: 100,
        })
        .then((page) => {
          const nextWarnings = page.warnings ?? [];
          done(() => {
            setSessions(page.data);
            setHits([]);
            setWarnings(nextWarnings);
            writeRouteCache<SearchSnapshot>(requestKey, "search", {
              sessions: page.data,
              hits: [],
              warnings: nextWarnings,
              indexed,
            });
          });
        })
        .catch((reason: unknown) =>
          done(() => {
            if (!cachedPage) setSessions([]);
            setError(
              reason instanceof Error
                ? reason.message
                : "Unable to search sessions",
            );
          }),
        );
    }, 300);

    return () => clearTimeout(timer);
  }, [
    props.client,
    messages,
    trimmed,
    provider,
    status,
    scope,
    deep,
    hasFilters,
    attempt,
  ]);

  useEffect(() => {
    if (props.query === sentQuery.current) return;
    sentQuery.current = props.query;
    setDraft(props.query);
  }, [props.query]);

  useEffect(() => {
    if (draft === sentQuery.current) return;
    const timer = window.setTimeout(() => {
      sentQuery.current = draft;
      props.onNavigate(
        { query: draft, provider, status, scope },
        { replace: true },
      );
    }, 300);
    return () => window.clearTimeout(timer);
  }, [draft, provider, status, scope, props.onNavigate]);

  const selectProvider = (value: string) => {
    sentQuery.current = draft;
    props.onNavigate({ query: draft, provider: value, status, scope });
  };

  const selectStatus = (value: SessionStatus | "all") => {
    sentQuery.current = draft;
    props.onNavigate({ query: draft, provider, status: value, scope });
  };

  const selectScope = (value: SearchScope) => {
    sentQuery.current = draft;
    if (value !== "messages") setDeep(false);
    props.onNavigate({ query: draft, provider, status, scope: value });
  };

  useEffect(() => {
    inputRef.current?.focus();
  }, []);

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const sessionCount = sessions.length;
  const messageCount = hits.length;
  const deepSuffix =
    messages && deep && deepInfo
      ? ` · scanned ${deepInfo.scanned} session${
          deepInfo.scanned === 1 ? "" : "s"
        }${deepInfo.complete ? "" : " (partial)"}`
      : "";
  const resultSummary = loading
    ? messages
      ? "Searching messages…"
      : "Searching sessions…"
    : messages
      ? `${messageCount} message${messageCount === 1 ? "" : "s"} matched${deepSuffix}${
          indexed.ready || deep ? "" : " · index catching up"
        }`
      : `${sessionCount} session${sessionCount === 1 ? "" : "s"} matched`;

  const emptyPrompt = messages
    ? indexed.enabled
      ? "Type a query to search indexed message text."
      : "Message search needs the transcript cache enabled. Turn it on in Settings → Local data."
    : "Type a query or choose a provider or status filter to search sessions across providers.";

  return (
    <>
      <section className="panel search-panel">
        <label className="sr-only" htmlFor="session-search">
          {messages ? "Search messages" : "Search sessions"}
        </label>
        <input
          id="session-search"
          ref={inputRef}
          className="search-input"
          type="search"
          value={draft}
          placeholder={messages ? "Search messages…" : "Search sessions…"}
          autoComplete="off"
          spellCheck={false}
          onChange={(event) => setDraft(event.currentTarget.value)}
          onKeyDown={(event) => {
            if (event.key === "Escape") {
              event.preventDefault();
              setDraft("");
            }
          }}
        />

        <div className="search-filters" role="group" aria-label="Search scope">
          <span className="search-filter-label">Scope</span>
          <button
            className={`chip ${scope === "sessions" ? "active" : ""}`}
            type="button"
            aria-pressed={scope === "sessions"}
            onClick={() => selectScope("sessions")}
          >
            Sessions
          </button>
          <button
            className={`chip ${scope === "messages" ? "active" : ""}`}
            type="button"
            aria-pressed={scope === "messages"}
            onClick={() => selectScope("messages")}
          >
            Messages
          </button>
          {messages ? (
            <button
              className={`chip ${deep ? "active" : ""}`}
              type="button"
              aria-pressed={deep}
              title="Also scan recent sessions not in the local index"
              onClick={() => setDeep((value) => !value)}
            >
              Deep search
            </button>
          ) : null}
        </div>

        <div
          className="search-filters"
          role="group"
          aria-label="Provider filter"
        >
          <span className="search-filter-label">Provider</span>
          <button
            className={`chip ${provider === "all" ? "active" : ""}`}
            type="button"
            aria-pressed={provider === "all"}
            onClick={() => selectProvider("all")}
          >
            All
          </button>
          {props.providers.map((item) => (
            <button
              className={`chip ${provider === item.id ? "active" : ""}`}
              type="button"
              key={item.id}
              aria-pressed={provider === item.id}
              onClick={() => selectProvider(item.id)}
            >
              {item.name}
            </button>
          ))}
        </div>

        <div className="search-filters" role="group" aria-label="Status filter">
          <span className="search-filter-label">Status</span>
          <button
            className={`chip ${status === "all" ? "active" : ""}`}
            type="button"
            aria-pressed={status === "all"}
            onClick={() => selectStatus("all")}
          >
            Any
          </button>
          {(["running", "idle", "error", "offline"] as const).map((value) => (
            <button
              className={`chip ${status === value ? "active" : ""}`}
              type="button"
              key={value}
              aria-pressed={status === value}
              onClick={() => selectStatus(value)}
            >
              {statusLabel(value)}
            </button>
          ))}
        </div>
      </section>

      {error ? (
        <div className="alert" role="alert">
          {error}
          <button
            className="text-button"
            type="button"
            onClick={() => setAttempt((value) => value + 1)}
          >
            Retry
          </button>
        </div>
      ) : null}

      {(messages ? !trimmed : !trimmed && !hasFilters) ? (
        <div className="empty">{emptyPrompt}</div>
      ) : (loading || checking) && (messages ? hits : sessions).length === 0 ? (
        <div className="empty">
          {checking && !loading
            ? messages
              ? "Checking messages…"
              : "Checking for sessions…"
            : messages
              ? "Searching messages…"
              : "Searching sessions…"}
        </div>
      ) : !loading &&
        !checking &&
        (messages ? hits : sessions).length === 0 &&
        !error ? (
        messages && !deep && !indexed.enabled ? (
          <div className="empty">{emptyPrompt}</div>
        ) : messages && !deep && !indexed.ready ? (
          <div className="empty">
            The search index is still catching up. Try again in a moment.
          </div>
        ) : (
          <div className="empty">
            No {messages ? "messages" : "sessions"} match{" "}
            {trimmed ? `“${trimmed}”` : "these filters"}
            {messages && deep ? " in the sessions searched" : ""}.
          </div>
        )
      ) : messages && hits.length > 0 ? (
        <section
          className="panel search-results-panel"
          aria-busy={loading || checking}
        >
          <div className="panel-head">
            <div>
              <h2>Results</h2>
              <p role="status">{resultSummary}</p>
            </div>
            <span className="mode-badge">
              {deep ? "Deep search" : "Search index"}
            </span>
          </div>
          <ul className={`search-hits ${loading ? "search-loading" : ""}`}>
            {hits.map((hit) => (
              <li key={`${hit.ref}:${hit.messageID ?? hit.createdAt}`}>
                <button
                  className="search-hit"
                  type="button"
                  data-message-id={hit.messageID ?? ""}
                  onClick={() => props.onOpen(hit.ref, hit.messageID)}
                >
                  <span className="search-hit-head">
                    <span className="search-hit-title">{hit.title}</span>
                    <span className="search-hit-time">
                      {relativeTime(hit.createdAt ?? hit.updatedAt)}
                    </span>
                  </span>
                  <span className="search-hit-meta">
                    {providerLabel(hit.providerID)}
                    {hit.project ? ` · ${hit.project}` : ""}
                    {hit.role ? ` · ${hit.role}` : ""}
                  </span>
                  {hit.snippet ? (
                    <span className="search-hit-snippet">
                      {highlightParts(hit.snippet, trimmed).map(
                        (part, index) =>
                          part.match ? (
                            <mark key={index}>{part.text}</mark>
                          ) : (
                            <span key={index}>{part.text}</span>
                          ),
                      )}
                    </span>
                  ) : null}
                </button>
              </li>
            ))}
          </ul>
        </section>
      ) : sessions.length > 0 ? (
        <section
          className="panel search-results-panel"
          aria-busy={loading || checking}
        >
          <div className="panel-head">
            <div>
              <h2>Results</h2>
              <p role="status">{resultSummary}</p>
            </div>
            <span className="mode-badge">Session metadata</span>
          </div>
          {warnings.length > 0 ? (
            <p className="search-warning" role="status">
              Could not search{" "}
              {warnings
                .map((warning) => providerLabel(warning.providerID))
                .join(", ")}
              . Results may be incomplete.
            </p>
          ) : null}
          <div className={`session-list ${loading ? "search-loading" : ""}`}>
            {sessions.map((session) => (
              <SessionRow
                key={session.ref}
                session={session}
                provider={providerLabel(session.providerID)}
                time={relativeTime(session.updatedAt)}
                timeAt={session.updatedAt}
                ariaLabel={searchResultLabel(session)}
                attention={
                  session.attention
                    ? {
                        type: session.attention.type,
                        label: ATTENTION_LABELS[session.attention.type],
                      }
                    : undefined
                }
                metaPrefix={sessionKindTag(session)}
                metaSuffix={session.agent}
                onOpen={() => props.onOpen(session.ref)}
              />
            ))}
          </div>
        </section>
      ) : null}
    </>
  );
}
