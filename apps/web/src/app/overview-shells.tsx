import { useCallback, useEffect, useMemo, useState } from "react";
import type {
  HubEvent,
  Provider,
  Shell,
  ShellWarning,
} from "@amoshydra/oktoso-contracts";
import type { HubClient } from "@amoshydra/oktoso-client";
import { Icon } from "./Icon";
import { formatDuration } from "./metrics";
import { providerLabel, safeExternalURL } from "./app-helpers";
import { useRouteDataKey } from "./history";
import { readRouteCache, writeRouteCache } from "./route-cache";
import { useRevalidationIndicator } from "./revalidation";

const POLL_MS = 5_000;
const OUTPUT_LINES = 8;

function isShellEvent(event: HubEvent): boolean {
  if (event.type === "resync") return true;
  if (event.type.startsWith("shell.")) return true;
  if (event.type !== "session.updated") return false;
  const data = event.data as { eventType?: unknown } | undefined;
  return (
    typeof data?.eventType === "string" &&
    data.eventType.startsWith("shell.")
  );
}

function useLastShellEvent(events: HubEvent[]): number | undefined {
  return useMemo(() => {
    // The hub sends events newest first; the first match is the latest one.
    for (const event of events) {
      if (isShellEvent(event)) return event.seq;
    }
    return undefined;
  }, [events]);
}

function preview(output: string): string {
  const lines = output.split("\n");
  if (lines.length <= OUTPUT_LINES) return output;
  return `…\n${lines.slice(-OUTPUT_LINES).join("\n")}`;
}

interface ShellLink {
  key: string;
  label: string;
  href?: string;
  source: string;
}

function linksFor(shells: Shell[]): ShellLink[] {
  const seen = new Set<string>();
  const coveredPorts = new Set<number>();
  const links: ShellLink[] = [];
  for (const shell of shells) {
    for (const url of shell.urls ?? []) {
      const href = safeExternalURL(url);
      const key = `url:${url}`;
      if (seen.has(key)) continue;
      seen.add(key);
      try {
        const parsed = new URL(url);
        if (parsed.port) coveredPorts.add(Number(parsed.port));
      } catch {
        // Keep the text link even when it cannot be parsed.
      }
      links.push({
        key,
        label: url.replace(/^https?:\/\//, "").replace(/\/$/, ""),
        ...(href ? { href } : {}),
        source: shell.sessionTitle ?? shell.command,
      });
    }
    for (const port of shell.ports ?? []) {
      if (coveredPorts.has(port)) continue;
      const key = `port:${port}`;
      if (seen.has(key)) continue;
      seen.add(key);
      links.push({
        key,
        label: `port ${port}`,
        source: shell.sessionTitle ?? shell.command,
      });
    }
  }
  return links;
}

/** Active provider shells across every agent, for the Overview screen. */
export function OverviewShells(props: {
  client: HubClient;
  events: HubEvent[];
  providers: Provider[];
  onOpenSession: (ref: string) => void;
}) {
  const key = useRouteDataKey();
  const [cached] = useState<Shell[] | undefined>(() =>
    readRouteCache<Shell[]>(key, "overview-shells"),
  );
  const [shells, setShells] = useState<Shell[]>(() => cached ?? []);
  const [warnings, setWarnings] = useState<ShellWarning[]>([]);
  const [loading, setLoading] = useState(!cached);
  const [checking, setChecking] = useState(Boolean(cached));
  const [error, setError] = useState<string>();
  useRevalidationIndicator(checking);

  const refresh = useCallback(
    async (foreground: boolean) => {
      if (foreground) setLoading(true);
      else setChecking(true);
      try {
        const page = await props.client.shells();
        setShells(page.data);
        setWarnings(page.warnings ?? []);
        setError(undefined);
        writeRouteCache(key, "overview-shells", page.data);
      } catch (reason) {
        setError(
          reason instanceof Error ? reason.message : "Unable to load shells",
        );
      } finally {
        setLoading(false);
        setChecking(false);
      }
    },
    [props.client, key],
  );

  useEffect(() => {
    let cancelled = false;
    if (!cached) setLoading(true);
    else setChecking(true);
    setError(undefined);
    props.client
      .shells()
      .then((page) => {
        if (cancelled) return;
        setShells(page.data);
        setWarnings(page.warnings ?? []);
        writeRouteCache(key, "overview-shells", page.data);
      })
      .catch((reason: unknown) => {
        if (cancelled) return;
        setError(
          reason instanceof Error ? reason.message : "Unable to load shells",
        );
      })
      .finally(() => {
        if (cancelled) return;
        setLoading(false);
        setChecking(false);
      });
    return () => {
      cancelled = true;
    };
    // `cached` is the first render's cache; later refreshes use `refresh`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.client, key]);

  const lastEvent = useLastShellEvent(props.events);
  useEffect(() => {
    if (lastEvent === undefined) return;
    void refresh(false);
  }, [lastEvent, refresh]);

  const live = shells.some((shell) => shell.status === "running");
  useEffect(() => {
    if (!live) return;
    const timer = setInterval(() => void refresh(false), POLL_MS);
    return () => clearInterval(timer);
  }, [live, refresh]);

  const links = useMemo(() => linksFor(shells), [shells]);
  const running = shells.filter((shell) => shell.status === "running").length;
  const providerCount = new Set(shells.map((shell) => shell.providerID)).size;

  return (
    <section className="panel overview-shells" aria-labelledby="overview-shells-title">
      <div className="panel-head">
        <div>
          <h2 id="overview-shells-title">Shells</h2>
          <p>
            {loading && shells.length === 0
              ? "Loading running commands…"
              : running === 0
                ? "No shells are running across your agents."
                : `${running} running across ${providerCount} provider${providerCount === 1 ? "" : "s"}.`}
          </p>
        </div>
        <div className="panel-actions">
          <button
            className="btn small"
            type="button"
            disabled={checking}
            onClick={() => {
              void refresh(true);
            }}
          >
            {checking ? "Checking…" : "Refresh"}
          </button>
        </div>
      </div>

      {error ? (
        <p className="form-note" role="alert">
          {error}
          <button
            className="text-button"
            type="button"
            onClick={() => {
              void refresh(true);
            }}
          >
            Retry
          </button>
        </p>
      ) : null}

      {warnings.length > 0 ? (
        <p className="form-note">
          {warnings.length} provider{warnings.length === 1 ? "" : "s"} did not
          answer; the list is partial.
        </p>
      ) : null}

      {shells.length === 0 ? (
        error ? null : (
          <div className="empty">
            {loading || checking ? "Checking shells…" : "No running shells."}
          </div>
        )
      ) : (
        <ul className="shell-list">
          {shells.map((shell) => (
            <ShellOverviewRow
              key={shell.id}
              shell={shell}
              provider={props.providers.find(
                (entry) => entry.id === shell.providerID,
              )}
              onOpenSession={props.onOpenSession}
            />
          ))}
        </ul>
      )}

      {links.length > 0 ? (
        <div className="shell-links">
          <div className="chat-details-label">Ports & URLs</div>
          <div className="shell-link-list">
            {links.map((link) =>
              link.href ? (
                <a
                  className="shell-link"
                  href={link.href}
                  key={link.key}
                  target="_blank"
                  rel="noreferrer"
                  title={`${link.source} · ${link.href}`}
                >
                  {link.label}
                </a>
              ) : (
                <span
                  className="shell-link shell-link-plain"
                  key={link.key}
                  title={link.source}
                >
                  {link.label}
                </span>
              ),
            )}
          </div>
        </div>
      ) : null}
    </section>
  );
}

function ShellOverviewRow(props: {
  shell: Shell;
  provider?: Provider;
  onOpenSession: (ref: string) => void;
}) {
  const { shell } = props;
  const [open, setOpen] = useState(false);
  const running = shell.status === "running";
  const elapsed =
    shell.startedAt !== undefined
      ? formatDuration(
          (shell.completedAt ?? (running ? Date.now() : shell.startedAt)) -
            shell.startedAt,
        )
      : undefined;
  const output = shell.output ? preview(shell.output) : "";

  return (
    <li className="shell-item">
      <div className="shell-item-head">
        <span className="shell-item-icon" aria-hidden="true">
          <Icon name="terminal" size={16} />
        </span>
        <code className="shell-item-command" title={shell.command}>
          {shell.command}
        </code>
        <span className={`tool-status ${running ? "running" : ""}`}>
          {running ? "running" : shell.status}
        </span>
        {elapsed ? <span className="shell-item-time">{elapsed}</span> : null}
      </div>
      <div className="shell-item-meta">
        <span>{props.provider?.name ?? providerLabel(shell.providerID)}</span>
        {shell.sessionRef ? (
          <button
            className="text-button shell-item-session"
            type="button"
            onClick={() => props.onOpenSession(shell.sessionRef!)}
          >
            {shell.sessionTitle ?? "Open session"}
          </button>
        ) : null}
        {shell.cwd ? <span className="mono">{shell.cwd}</span> : null}
      </div>
      {output ? (
        <div className="shell-item-output-wrap">
          <button
            className="text-button shell-item-toggle"
            type="button"
            aria-expanded={open}
            onClick={() => setOpen((value) => !value)}
          >
            {open ? "Hide output" : "Show output"}
          </button>
          {open ? (
            <pre className="shell-item-output">{output}</pre>
          ) : null}
          {shell.outputTruncated ? (
            <span className="shell-item-output-note">
              Showing the latest output preview
              {shell.outputSize !== undefined
                ? ` of ${shell.outputSize} bytes`
                : ""}
              .
            </span>
          ) : null}
        </div>
      ) : null}
    </li>
  );
}
