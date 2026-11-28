import type { ReactNode } from "react";

/**
 * The pinned unread section on the Sessions page.
 *
 * The head carries the visible state and count; the rows keep their own
 * trailing unread marker so the cue survives scrolling and search-style lists
 * that do not render this section.
 */
export function SessionUnreadGroup(props: {
  count: number;
  hasRest: boolean;
  children: ReactNode;
}) {
  return (
    <section
      className={`session-unread-group${props.hasRest ? "" : " is-only"}`}
      aria-label="Unread sessions"
    >
      <div className="session-unread-head">
        <span className="session-unread-label">Unread</span>
        <span className="session-unread-line" aria-hidden="true" />
        <span className="session-unread-count">{props.count}</span>
      </div>
      {props.children}
    </section>
  );
}
