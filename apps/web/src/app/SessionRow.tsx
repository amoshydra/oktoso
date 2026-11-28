import type { Session } from "@amoshydra/oktoso-contracts";
import type { ReactNode } from "react";

export interface SessionRowProps {
  session: Session;
  provider: string;
  time: string;
  /** Absolute update time, so the visible relative label is machine-readable. */
  timeAt?: number;
  ariaLabel: string;
  active?: boolean;
  attention?: { type: string; label: string };
  metaPrefix?: ReactNode;
  metaSuffix?: ReactNode;
  reserveTrailing?: boolean;
  onOpen: () => void;
}

/**
 * The quiet relationship tag for a session row. Subagent children and
 * provider-native forks share a parent in lineage, but they are different
 * kinds of session and must read differently.
 */
export function sessionKindTag(session: Session) {
  if (session.parentRef) {
    return <span className="session-subagent-tag">Subagent</span>;
  }
  if (session.forkRef) {
    return <span className="session-fork-tag">Fork</span>;
  }
  return undefined;
}

/**
 * One session row, shared by the Sessions list, the chat sidebar, and search.
 *
 * The tree owns nesting and the disclosure; this component is only the row so
 * every surface keeps the same status, unread, attention, and metadata grammar.
 */
export function SessionRow(props: SessionRowProps) {
  const { session } = props;
  const title =
    typeof session.title === "string" && session.title.trim()
      ? session.title
      : "Untitled session";
  return (
    <button
      className={`session-list-item ${session.unread ? "unread" : ""} ${
        props.active ? "active" : ""
      } ${props.reserveTrailing ? "session-row-trailing" : ""}`}
      type="button"
      aria-current={props.active ? "page" : undefined}
      aria-label={props.ariaLabel}
      onClick={props.onOpen}
    >
      <span className={`session-status-dot ${session.status}`} />
      <span className="session-list-main">
        <strong>{title}</strong>
        {props.metaPrefix ? (
          <span className="session-list-tags">{props.metaPrefix}</span>
        ) : null}
      </span>
      <span className="session-list-facts">
        <span className="session-meta-provider">{props.provider}</span>
        {session.project || session.directory || props.metaSuffix ? (
          <span className="session-meta-context">
            {session.project ?? session.directory}
            {props.metaSuffix ? (
              <>
                {session.project || session.directory ? " · " : ""}
                {props.metaSuffix}
              </>
            ) : null}
          </span>
        ) : null}
      </span>
      <span className="session-list-side">
        {props.attention ? (
          <span className={`type-badge ${props.attention.type}`}>
            {props.attention.label}
          </span>
        ) : null}
        {session.unread ? <span className="sr-only">Unread</span> : null}
        <span className="session-list-time">
          {session.unread ? (
            <span className="session-unread-dot" aria-hidden="true" />
          ) : null}
          {props.timeAt !== undefined ? (
            <time
              className="mono"
              dateTime={new Date(props.timeAt).toISOString()}
            >
              {props.time}
            </time>
          ) : (
            <span className="mono">{props.time}</span>
          )}
        </span>
      </span>
    </button>
  );
}
