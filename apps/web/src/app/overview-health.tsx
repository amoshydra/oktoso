import type {
  Diagnostics,
  Health,
  Provider,
} from "@amoshydra/oktoso-contracts";
import { Icon } from "./Icon";
import { Detail, formatUptime, providerMark } from "./app-helpers";

function providerStatus(provider: Provider): {
  label: string;
  tone: string;
} {
  if (!provider.enabled) return { label: "disabled", tone: "" };
  if (provider.status === "online") return { label: "online", tone: "online" };
  if (provider.status === "offline") return { label: "offline", tone: "offline" };
  if (provider.status === "auth-error") {
    return { label: "auth error", tone: "error" };
  }
  return { label: "not checked", tone: "" };
}

/**
 * The Overview's operator surface, folded into one closed disclosure.
 *
 * The page answers "is the hub healthy?" in the summary line: providers
 * online, uptime, and version. The provider list and runtime counters are one
 * gesture away. Keeping this closed is what makes the default screen about
 * work rather than about the process that serves it.
 */
export function OverviewHealth(props: {
  health?: Health;
  diagnostics?: Diagnostics;
  providers: Provider[];
  checking: boolean;
  onRecheck: () => void;
  onManage: () => void;
}) {
  const enabled = props.providers.filter((provider) => provider.enabled);
  const online = enabled.filter(
    (provider) => provider.status === "online",
  ).length;
  const total = enabled.length;
  const disabled = props.providers.length - total;
  const healthy = total > 0 && online === total;

  const facts = [
    props.providers.length === 0
      ? "No providers"
      : total === 0
        ? "No enabled providers"
        : `${online} / ${total} provider${total === 1 ? "" : "s"} online`,
    disabled > 0 ? `${disabled} disabled` : undefined,
    props.health ? `up ${formatUptime(props.health.uptimeMs)}` : undefined,
    props.health ? `v${props.health.version}` : undefined,
  ].filter((fact): fact is string => Boolean(fact));

  return (
    <details className="panel overview-health">
      <summary className="overview-health-summary">
        <h2 id="overview-health-title">Hub health</h2>
        <span
          className={`overview-health-facts ${healthy ? "ok" : total === 0 ? "" : "warn"}`}
        >
          {total === 0 || healthy ? null : (
            <span className="overview-health-dot" aria-hidden="true" />
          )}
          {facts.join(" · ")}
        </span>
        <Icon
          className="overview-health-chevron"
          name="chevron-down"
          size={16}
        />
      </summary>

      <div className="overview-health-body">
        <div className="overview-health-group">
          <div className="overview-health-label">
            {total === 0
              ? "Providers"
              : `${online} of ${total} providers online`}
            <span className="overview-health-actions">
              <button
                className="text-button"
                type="button"
                onClick={props.onManage}
              >
                Manage providers
              </button>
              <button
                className="btn small"
                type="button"
                disabled={props.checking}
                onClick={props.onRecheck}
              >
                {props.checking ? "Checking…" : "Recheck"}
              </button>
            </span>
          </div>
          {total === 0 ? (
            <p className="form-note">
              No providers configured. Manage providers to connect one.
            </p>
          ) : (
            <ul className="overview-health-providers">
              {props.providers.map((provider) => {
                const status = providerStatus(provider);
                return (
                  <li
                    className={`overview-health-provider ${provider.enabled ? "" : "is-off"}`}
                    key={provider.id}
                  >
                    <span
                      className={`provider-mark provider-mark-${provider.type}`}
                      aria-hidden="true"
                    >
                      {providerMark(provider.type)}
                    </span>
                    <span className="overview-health-name">
                      {provider.name}
                    </span>
                    <span className={`status-chip ${status.tone}`}>
                      <i />
                      {status.label}
                    </span>
                  </li>
                );
              })}
            </ul>
          )}
        </div>

        <div className="overview-health-group">
          <div className="overview-health-label">Runtime</div>
          <div className="details-grid">
            <Detail label="Version" value={props.health?.version ?? "—"} />
            <Detail
              label="Uptime"
              value={props.health ? formatUptime(props.health.uptimeMs) : "—"}
            />
            <Detail
              label="Event sequence"
              value={String(props.health?.eventSeq ?? 0)}
            />
            <Detail
              label="Subscribers"
              value={String(props.diagnostics?.events.subscribers ?? 0)}
            />
            <Detail
              label="Replay buffer"
              value={String(props.diagnostics?.events.bufferSize ?? 0)}
            />
            <Detail
              label="Storage"
              value={props.diagnostics?.storage.kind ?? "—"}
            />
            <Detail label="Node" value={props.diagnostics?.node ?? "—"} />
          </div>
        </div>

        <p className="form-note">
          Safe operational state. No provider credentials or message bodies.
        </p>
      </div>
    </details>
  );
}
