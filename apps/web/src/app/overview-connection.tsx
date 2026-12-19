import type { ConnectionStatus } from "@amoshydra/oktoso-client";
import { connectionLabel, connectionTone } from "./app-helpers";

const CONNECTION_DETAIL: Record<ConnectionStatus, string> = {
  open: "Live updates connected",
  connecting: "Connecting to live updates",
  reconnecting: "Restoring live updates",
  closed: "Live updates offline",
};

/**
 * Connection status for the Overview bottom bar.
 *
 * The topbar no longer carries a status pill; the sidebar shows a dot badge and
 * this report row gives the readable state on every width, including mobile
 * where the rail is hidden.
 */
export function OverviewConnection(props: {
  connection: ConnectionStatus;
  queuedCount: number;
}) {
  const tone = connectionTone(props.connection);
  const label = connectionLabel(props.connection);
  return (
    <section
      className={`panel overview-connection ${tone}`}
      aria-label="Hub connection status"
    >
      <span className={`status-dot ${tone}`} aria-hidden="true" />
      <strong>Hub connection</strong>
      <span className={`overview-connection-label ${tone}`}>{label}</span>
      <span className="overview-connection-detail">
        {CONNECTION_DETAIL[props.connection]}
      </span>
      {props.queuedCount > 0 ? (
        <span
          className="status-chip overview-connection-queued"
          title={`${props.queuedCount} message${props.queuedCount === 1 ? "" : "s"} waiting to send`}
        >
          {props.queuedCount} queued
        </span>
      ) : null}
    </section>
  );
}
