import type { Session } from "@amoshydra/oktoso-contracts";
import type { ReactNode } from "react";
import { Icon } from "./Icon";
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
  showProvider?: boolean;
  /**
   * Device-local sidebar experiment. Unset keeps the shipped row exactly as
   * it is; a/b/c are only rendered when the experiment is enabled.
   */
  layout?: "a" | "b" | "c";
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
      {props.attention ? (
        <span className={`type-badge ${props.attention.type}`}>
          {props.attention.label}
        </span>
      ) : null}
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

function experimentalPath(props: SessionRowProps) {
  const context = sessionFolderContext(props.session);
  return (
    <span className="session-row-exp-pathline">
      <Icon name="folder" size={12} className="session-row-exp-folder-icon" />
      <span className="session-row-exp-path">{context.path}</span>
    </span>
  );
}

function experimentalTitle(props: SessionRowProps) {
  return (
    <span className="session-row-exp-titleline">
      <span className="session-row-exp-titlewrap">
        <strong className="session-row-exp-title">
          {rowTitle(props.session, props.layout)}
        </strong>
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
    props.layout ? "session-row-experimental" : "",
    props.layout ? `session-row-exp-${props.layout}` : "",
  ]
    .filter(Boolean)
    .join(" ");

  if (props.layout) {
    const context = sessionFolderContext(session);
    const common = {
      className: rootClass,
      type: "button" as const,
      "aria-current": props.active ? ("page" as const) : undefined,
      "aria-label": props.ariaLabel,
      "data-session-ref": session.ref,
      title: context.rawTitle,
      onClick: props.onOpen,
    };

    if (props.layout === "b") {
      return (
        <button {...common}>
          <span className={sessionStatusDotClass(session)} />
          {experimentalPath(props)}
          {timeAndAttention(props)}
          <span className="session-row-exp-titleline session-row-exp-b-title">
            <span className="session-row-exp-titlewrap">
              <strong className="session-row-exp-title">{context.title}</strong>
            </span>
            {props.showProvider !== false ? (
              <span className="session-row-exp-provider">{props.provider}</span>
            ) : null}
          </span>
        </button>
      );
    }

    return (
      <button {...common}>
        <span className={sessionStatusDotClass(session)} />
        <span className="session-row-exp-main">
          {experimentalTitle(props)}
          {props.layout === "a" ? (
            <span className="session-row-exp-facts">
              {experimentalPath(props)}
              {props.showProvider !== false ? (
                <>
                  <span className="session-row-exp-sep">·</span>
                  <span className="session-row-exp-provider">
                    {props.provider}
                  </span>
                </>
              ) : null}
            </span>
          ) : null}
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
      <span className={sessionStatusDotClass(session)} />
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
        {props.attention ? (
          <span className={`type-badge ${props.attention.type}`}>
            {props.attention.label}
          </span>
        ) : null}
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
