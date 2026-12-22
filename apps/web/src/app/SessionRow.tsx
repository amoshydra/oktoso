import type { Session } from "@amoshydra/oktoso-contracts";
import type { ReactNode } from "react";
import { rowTitle, sessionFolderContext } from "./session-context";
import { sessionStatusDotClass } from "./session-status";
import { isSessionUnread } from "./session-unread";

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
  /** Hide the provider when every visible session comes from one provider. */
  /**
   * Folder row. Unset keeps the classic row used by search and the inbox.
   */
  layout?: "c";
  onOpen: () => void;
}

/**
 * The quiet relationship tag for a session row. Subagent children and
 * provider-native forks share a parent in lineage, but they are different
 * kinds of session and must read differently.
 */
export function sessionKindTag(session: Session) {
  const tags = [];
  if (session.parentRef) {
    tags.push(
      <span className="session-subagent-tag" key="subagent">
        Subagent
      </span>,
    );
  } else if (session.forkRef) {
    tags.push(
      <span className="session-fork-tag" key="fork">
        Fork
      </span>,
    );
  }
  if (session.archived || session.workspace?.state === "archived") {
    tags.push(
      <span className="session-archived-tag" key="archived">
        Archived
      </span>,
    );
  }
  return tags.length > 0 ? <>{tags}</> : undefined;
}

function timeAndAttention(props: SessionRowProps) {
  const { session } = props;
  const unread = isSessionUnread(session);
  return (
    <span className="session-list-side session-row-exp-side">
      {unread ? <span className="sr-only">Unread</span> : null}
      <span className="session-list-time">
        {unread ? (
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
  );
}

function folderTitle(props: SessionRowProps) {
  const archived =
    props.session.archived || props.session.workspace?.state === "archived";
  return (
    <span className="session-row-exp-titleline">
      <span className="session-row-exp-titlewrap">
        <strong className="session-row-exp-title">
          {rowTitle(props.session)}
        </strong>
        {archived ? (
          <span className="session-archived-tag">Archived</span>
        ) : null}
      </span>
    </span>
  );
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
  const rawTitle = title;
  const unread = isSessionUnread(session);
  const activeClass = props.active ? "active" : "";
  const rootClass = [
    "session-list-item",
    unread ? "unread" : "",
    activeClass,
    props.reserveTrailing ? "session-row-trailing" : "",
    props.layout ? "session-row-folder" : "",
    props.layout ? `session-row-exp-${props.layout}` : "",
  ]
    .filter(Boolean)
    .join(" ");

  if (props.layout) {
    const context = sessionFolderContext(session);
    return (
      <button
        className={rootClass}
        type="button"
        aria-current={props.active ? "page" : undefined}
        aria-label={props.ariaLabel}
        data-session-ref={session.ref}
        title={context.rawTitle}
        onClick={props.onOpen}
      >
        {props.attention ? (
          <span className="session-attention-glyph" aria-hidden="true">
            <svg
              viewBox="0 0 12 12"
              width="12"
              height="12"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinecap="round"
              strokeLinejoin="round"
              focusable="false"
            >
              <path d="M4.2 4.1a2.2 2.2 0 1 1 3.5 1.6c-.8.5-1.7 1.1-1.7 2.2v.3" />
              <path d="M6 10.2h.01" />
            </svg>
          </span>
        ) : (
          <span className={sessionStatusDotClass(session)} />
        )}
        <span className="session-row-exp-main">
          {folderTitle(props)}
        </span>
        {timeAndAttention(props)}
      </button>
    );
  }

  return (
    <button
      className={rootClass}
      type="button"
      aria-current={props.active ? "page" : undefined}
      aria-label={props.ariaLabel}
      onClick={props.onOpen}
    >
      {props.attention ? (
        <span className="session-attention-glyph" aria-hidden="true">
          <svg
            viewBox="0 0 12 12"
            width="12"
            height="12"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.7"
            strokeLinecap="round"
            strokeLinejoin="round"
            focusable="false"
          >
            <path d="M4.2 4.1a2.2 2.2 0 1 1 3.5 1.6c-.8.5-1.7 1.1-1.7 2.2v.3" />
            <path d="M6 10.2h.01" />
          </svg>
        </span>
      ) : (
        <span className={sessionStatusDotClass(session)} />
      )}
      <span className="session-list-main">
        <strong>{rawTitle}</strong>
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
        {unread ? <span className="sr-only">Unread</span> : null}
        <span className="session-list-time">
          {unread ? (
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
