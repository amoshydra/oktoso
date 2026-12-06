import type { ReactNode } from "react";
import type {
  Attention,
  Session,
} from "@amoshydra/oktoso-contracts";
import { ATTENTION_LABELS, providerLabel, relativeTime } from "./app-helpers";
import { rowTitle } from "./session-context";

const compactNumber = new Intl.NumberFormat(undefined, {
  notation: "compact",
  maximumFractionDigits: 1,
});

export interface SessionRailStats {
  sessions: number;
  tokens: number;
  cost: number;
  hasCost: boolean;
}

export interface SessionRailProps {
  items: Attention[];
  total: number;
  loading: boolean;
  error: boolean;
  titles: Map<string, string>;
  running: Session[];
  runningTotal: number;
  loadedOnly: boolean;
  stats: SessionRailStats;
  onOpenAttention: (ref: string, attentionID: string) => void;
  onOpenSession: (ref: string) => void;
  onOpenInbox: () => void;
}

function RailSection(props: {
  label: string;
  count?: number;
  title?: string;
  children: ReactNode;
}) {
  return (
    <section className="session-rail-section">
      <div className="session-rail-head">
        <span className="session-rail-label" title={props.title}>
          {props.label}
        </span>
        {props.count !== undefined ? (
          <span className="session-rail-count">{props.count}</span>
        ) : null}
      </div>
      {props.children}
    </section>
  );
}

function NeedsList(props: {
  items: Attention[];
  titles: Map<string, string>;
  limit: number;
  onOpenAttention: (ref: string, attentionID: string) => void;
  onOpenSession: (ref: string) => void;
}) {
  return (
    <>
      {props.items.slice(0, props.limit).map((item) => (
        <button
          className="session-rail-item"
          key={item.id}
          type="button"
          title={item.summary || item.title}
          onClick={() =>
            item.type === "unread"
              ? props.onOpenSession(item.sessionRef)
              : props.onOpenAttention(item.sessionRef, item.id)
          }
        >
          <span className={`type-badge ${item.type}`}>
            {ATTENTION_LABELS[item.type]}
          </span>
          <span className="session-rail-item-title">
            {props.titles.get(item.sessionRef) ?? item.title}
          </span>
          <span className="session-rail-item-age">
            {relativeTime(item.createdAt)}
          </span>
        </button>
      ))}
    </>
  );
}

function NeedsEmpty(props: {
  loading: boolean;
  error: boolean;
  total: number;
}) {
  if (props.loading && props.total === 0) {
    return <p className="session-rail-empty">Checking…</p>;
  }
  if (props.error && props.total === 0) {
    return <p className="session-rail-empty">Inbox unavailable.</p>;
  }
  if (props.total === 0) {
    return <p className="session-rail-empty">Nothing needs you right now.</p>;
  }
  return null;
}

/**
 * The read-only session overview rail. It summarizes the Inbox without
 * duplicating its actions; every row links to the exact attention item and
 * "Open Inbox" is the only handoff.
 */
export function SessionRail(props: SessionRailProps) {
  return (
    <aside className="session-rail" aria-label="Session overview">
      <RailSection label="Needs you" count={props.total}>
        <NeedsEmpty
          loading={props.loading}
          error={props.error}
          total={props.total}
        />
        <NeedsList
          items={props.items}
          titles={props.titles}
          limit={3}
          onOpenAttention={props.onOpenAttention}
          onOpenSession={props.onOpenSession}
        />
        {props.total > 0 ? (
          <button
            className="text-button session-rail-link"
            type="button"
            onClick={props.onOpenInbox}
          >
            Open Inbox →
          </button>
        ) : null}
      </RailSection>

      {props.running.length > 0 ? (
        <RailSection label="Running now" count={props.runningTotal}>
          {props.running.map((session) => (
            <button
              className="session-rail-running"
              key={session.ref}
              type="button"
              onClick={() => props.onOpenSession(session.ref)}
            >
              <span className="session-rail-running-dot" aria-hidden="true" />
              <span className="session-rail-running-main">
                <span className="session-rail-running-title">
                  {rowTitle(session)}
                </span>
                <span className="session-rail-running-meta">
                  {providerLabel(session.providerID)}
                </span>
              </span>
              <span className="session-rail-running-time">
                {relativeTime(session.updatedAt)}
              </span>
            </button>
          ))}
        </RailSection>
      ) : null}

      <RailSection
        label={props.loadedOnly ? "Today · loaded" : "Today"}
        title="Across the loaded sessions"
      >
        <div className="session-rail-stats">
          <span className="session-rail-stat">
            <span className="session-rail-stat-value">
              {props.stats.sessions}
            </span>
            <span className="session-rail-stat-label">Sessions</span>
          </span>
          <span className="session-rail-stat">
            <span className="session-rail-stat-value">
              {compactNumber.format(props.stats.tokens)}
            </span>
            <span className="session-rail-stat-label">Tokens</span>
          </span>
          <span className="session-rail-stat">
            <span className="session-rail-stat-value">
              {props.stats.hasCost ? `$${props.stats.cost.toFixed(2)}` : "—"}
            </span>
            <span className="session-rail-stat-label">Cost</span>
          </span>
        </div>
      </RailSection>
    </aside>
  );
}

/**
 * The ≤1100px version of the rail. It keeps the same read-only grammar and
 * two items, so the Sessions page still surfaces work at narrower widths.
 */
export function SessionNeedsStrip(props: {
  items: Attention[];
  total: number;
  titles: Map<string, string>;
  onOpenAttention: (ref: string, attentionID: string) => void;
  onOpenSession: (ref: string) => void;
  onOpenInbox: () => void;
}) {
  if (props.total === 0) return null;

  return (
    <section className="session-needs-strip" aria-label="Needs you">
      <div className="session-needs-strip-head">
        <span className="session-rail-label">
          Needs you <span className="session-rail-count">{props.total}</span>
        </span>
        <button
          className="text-button"
          type="button"
          onClick={props.onOpenInbox}
        >
          Open Inbox
        </button>
      </div>
      <NeedsList
        items={props.items}
        titles={props.titles}
        limit={2}
        onOpenAttention={props.onOpenAttention}
        onOpenSession={props.onOpenSession}
      />
    </section>
  );
}
