import { useEffect, useState } from "react";
import type {
  AutomationApproval,
  AutomationApprovalAction,
  AutomationRun,
  AutomationTrigger,
  AutomationView,
} from "@amoshydra/oktoso-contracts";
import type { HubClient } from "@amoshydra/oktoso-client";
import { automationReasonLabel } from "./automation-copy";
import { SettingsStatus } from "./settings-status";

const DECISION_LABELS: Record<AutomationRun["decision"], string> = {
  acted: "Acted",
  escalated: "Escalated",
  dry_run: "Dry run",
  skipped: "Skipped",
  failed: "Failed",
};

function triggerLabel(trigger: AutomationTrigger): string {
  if (trigger.kind === "attention") return trigger.types.join(", ");
  if (trigger.kind === "session") return `session ${trigger.on}`;
  return `every ${Math.round(trigger.everyMs / 60_000)}m`;
}

function formatWhen(at: number): string {
  return new Intl.DateTimeFormat(undefined, {
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(at));
}

export function AutomationSettingsPanel(props: {
  client: HubClient;
  onOpenSession?: (ref: string) => void;
}) {
  const [view, setView] = useState<AutomationView>();
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState<string>();
  const [confirmShape, setConfirmShape] = useState<string>();
  type PanelKey =
    | "automation"
    | "watchers"
    | "templates"
    | "approvals"
    | "shapes"
    | "runs";
  const [error, setError] = useState<{ panel: PanelKey; text: string }>();
  const [notice, setNotice] = useState<{ panel: PanelKey; text: string }>();
  const [templateError, setTemplateError] = useState<{
    message: string;
    ref?: string;
  }>();

  const load = async (spinner = true) => {
    if (spinner) setLoading(true);
    setError((current) =>
      current?.panel === "automation" ? undefined : current,
    );
    try {
      setView(await props.client.automation());
    } catch (reason) {
      setError({
        panel: "automation",
        text:
          reason instanceof Error
            ? reason.message
            : "Unable to load automation",
      });
    } finally {
      if (spinner) setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void load(false);
    }, 15_000);
    return () => window.clearInterval(timer);
  }, [props.client]);

  const run = async (
    key: string,
    panel: PanelKey,
    action: () => Promise<void>,
  ) => {
    setBusy(key);
    setError(undefined);
    setNotice(undefined);
    try {
      await action();
    } catch (reason) {
      setError({
        panel,
        text:
          reason instanceof Error
            ? reason.message
            : "Automation action failed",
      });
    } finally {
      setBusy(undefined);
    }
  };

  const panelStatus = (panel: PanelKey) => (
    <SettingsStatus
      notice={notice?.panel === panel ? notice.text : undefined}
      error={error?.panel === panel ? error.text : undefined}
    />
  );

  const togglePause = () =>
    run("pause", "automation", async () => {
      if (!view) return;
      setView(await props.client.saveAutomation({ paused: !view.paused }));
      setNotice({
        panel: "automation",
        text: view.paused ? "Automation resumed." : "Automation paused.",
      });
    });

  const toggleDryRun = () =>
    run("dry-run", "automation", async () => {
      if (!view) return;
      setView(await props.client.saveAutomation({ dryRun: !view.dryRun }));
      setNotice({
        panel: "automation",
        text: view.dryRun
          ? "Dry run disabled. Watchers may act."
          : "Dry run enabled. Watchers will only record.",
      });
    });

  const toggleWatcher = (id: string, paused: boolean) =>
    run(`watcher:${id}`, "watchers", async () => {
      setView(await props.client.pauseWatcher(id, !paused));
      setNotice({
        panel: "watchers",
        text: paused ? "Watcher resumed." : "Watcher paused.",
      });
    });

  /**
   * A manual start is a human action: it ignores pause, dry run, budgets, and
   * quiet hours, and creates no automation run. Open the session on success;
   * keep the panel and name the ref when the session exists but its first
   * prompt failed.
   */
  const startTemplate = async (id: string, name: string) => {
    setBusy(`template:${id}`);
    setTemplateError(undefined);
    setNotice(undefined);
    try {
      const session = await props.client.startTemplate(id);
      props.onOpenSession?.(session.ref);
      setNotice({ panel: "templates", text: `Started ${name}.` });
    } catch (reason) {
      const ref = (reason as { details?: { ref?: unknown } } | undefined)
        ?.details?.ref;
      setTemplateError({
        message: `Could not start ${name}: ${
          reason instanceof Error ? reason.message : "the hub request failed"
        }`,
        ...(typeof ref === "string" ? { ref } : {}),
      });
    } finally {
      setBusy(undefined);
    }
  };

  const decide = (
    approval: AutomationApproval,
    action: AutomationApprovalAction,
  ) =>
    run(`approval:${approval.id}`, "approvals", async () => {
      await props.client.actOnApproval(approval.id, action);
      setConfirmShape(undefined);
      await load(false);
      setNotice({
        panel: "approvals",
        text:
          action === "deny"
            ? "Approval denied."
            : action === "always"
              ? "Approval executed and this shape remembered."
              : "Approval executed.",
      });
    });

  const revokeShape = (id: string) =>
    run(`shape:${id}`, "shapes", async () => {
      await props.client.revokeAutomationShape(id);
      await load(false);
      setNotice({ panel: "shapes", text: "Allowed shape revoked." });
    });

  const badge = view?.paused
    ? "paused"
    : view?.dryRun
      ? "dry run"
      : view?.enabled
        ? "armed"
        : "off";

  return (
    <section className="settings-automation">
      <article className="panel">
        <div className="panel-head">
          <div>
            <h2>Automation</h2>
            <p>
              Watchers act on attention under a policy. Dry run is the default
              and never sends.
            </p>
          </div>
          <span className="mode-badge">{badge}</span>
        </div>

        {view?.enabled ? (
        <div className="form-actions">
          {panelStatus("automation")}
          <button
            className={view?.paused ? "btn primary small" : "btn small"}
            type="button"
            disabled={!view || busy === "pause"}
            onClick={() => void togglePause()}
          >
            {busy === "pause" ? "Saving…" : view?.paused ? "Resume" : "Pause all"}
          </button>
          <button
            className="btn small"
            type="button"
            disabled={!view || busy === "dry-run"}
            onClick={() => void toggleDryRun()}
          >
            {busy === "dry-run"
              ? "Saving…"
              : view?.dryRun
                ? "Disable dry run"
                : "Use dry run"}
          </button>
        </div>
        ) : error?.panel === "automation" ? (
          <div className="form-actions">{panelStatus("automation")}</div>
        ) : null}

        {view && !view.enabled ? (
          <p className="form-note">
            Automation is off in the hub config. Add watchers under{" "}
            <code>automation.watchers</code> and set{" "}
            <code>automation.enabled</code>.
          </p>
        ) : null}
      </article>

      {view?.enabled ? (
        <>
      <article className="panel">
        <div className="panel-head">
          <div>
            <h2>Watchers</h2>
            <p>Configured in the hub file. Pause one without editing it.</p>
          </div>
          <span className="mode-badge">{view?.watchers.length ?? 0}</span>
        </div>

        {loading && !view ? (
          <p className="form-note">Loading automation…</p>
        ) : view && view.watchers.length > 0 ? (
          <ul className="automation-list">
            {view.watchers.map((watcher) => {
              const paused = view.pausedWatchers.includes(watcher.id);
              return (
                <li key={watcher.id}>
                  <div className="settings-device-meta">
                    <span className="settings-device-name">
                      {watcher.name ?? watcher.id}
                    </span>
                    <span className="settings-device-detail">
                      {triggerLabel(watcher.trigger)} · {watcher.action.kind}
                      {watcher.dryRun ? " · dry run" : ""}
                      {paused ? " · paused" : ""}
                    </span>
                  </div>
                  <button
                    className="btn small"
                    type="button"
                    disabled={busy === `watcher:${watcher.id}`}
                    aria-label={`${paused ? "Resume" : "Pause"} ${watcher.name ?? watcher.id}`}
                    onClick={() => void toggleWatcher(watcher.id, paused)}
                  >
                    {busy === `watcher:${watcher.id}`
                      ? "Saving…"
                      : paused
                        ? "Resume"
                        : "Pause"}
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="form-note">No watchers configured.</p>
        )}
        {notice?.panel === "watchers" || error?.panel === "watchers" ? (
          <div className="form-actions">{panelStatus("watchers")}</div>
        ) : null}
      </article>

      <article className="panel">
        <div className="panel-head">
          <div>
            <h2>Templates</h2>
            <p>
              Start a configured recipe as yourself. Pause, dry run, budgets,
              and quiet hours do not apply.
            </p>
          </div>
          <span className="mode-badge">{view?.templates.length ?? 0}</span>
        </div>

        {loading && !view ? (
          <p className="form-note">Loading templates…</p>
        ) : view && view.templates.length > 0 ? (
          <ul className="automation-list">
            {view.templates.map((template) => {
              const label = template.name ?? template.title;
              return (
                <li key={template.id}>
                  <div className="settings-device-meta">
                    <span className="settings-device-name">{label}</span>
                    <span className="settings-device-detail">
                      {template.id} · {template.providerID}
                      {template.text ? " · first prompt" : ""}
                    </span>
                  </div>
                  <button
                    className="btn small"
                    type="button"
                    aria-label={`Start ${label}`}
                    disabled={busy === `template:${template.id}`}
                    onClick={() => void startTemplate(template.id, label)}
                  >
                    {busy === `template:${template.id}`
                      ? "Starting…"
                      : "Start"}
                  </button>
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="form-note">
            No templates configured. Add <code>automation.templates</code> in
            the hub config.
          </p>
        )}

        {templateError ? (
          <div className="form-error" role="alert">
            <span>{templateError.message}</span>
            {templateError.ref && props.onOpenSession ? (
              <button
                className="btn small"
                type="button"
                onClick={() => props.onOpenSession?.(templateError.ref!)}
              >
                Open session
              </button>
            ) : null}
          </div>
        ) : null}
        {notice?.panel === "templates" || error?.panel === "templates" ? (
          <div className="form-actions">{panelStatus("templates")}</div>
        ) : null}
      </article>

      <article className="panel">
        <div className="panel-head">
          <div>
            <h2>Approvals</h2>
            <p>Actions the policy would not take without a human.</p>
          </div>
          <span className="mode-badge">{view?.approvals.length ?? 0}</span>
        </div>

        {view && view.approvals.length > 0 ? (
          <ul className="automation-list">
            {view.approvals.map((approval) => (
              <li key={approval.id}>
                <div className="settings-device-meta">
                  <span className="settings-device-name">
                    {approval.title}
                  </span>
                  <span className="settings-device-detail">
                    {approval.watcherID} ·{" "}
                    {automationReasonLabel(approval.reason)} ·{" "}
                    {approval.proposed?.text ?? approval.summary}
                  </span>
                </div>
                <div className="automation-actions">
                  <button
                    className="btn primary small"
                    type="button"
                    disabled={busy === `approval:${approval.id}`}
                    aria-label={`Approve ${approval.title}`}
                    onClick={() => void decide(approval, "approve")}
                  >
                    Approve
                  </button>
                  {approval.allowShape ? (
                    confirmShape === approval.id ? (
                      <>
                        <button
                          className="btn primary small"
                          type="button"
                          disabled={busy === `approval:${approval.id}`}
                          aria-label={`Confirm always allow for ${approval.title}`}
                          onClick={() => void decide(approval, "always")}
                        >
                          Confirm always
                        </button>
                        <button
                          className="btn small"
                          type="button"
                          onClick={() => setConfirmShape(undefined)}
                        >
                          Cancel
                        </button>
                      </>
                    ) : (
                      <button
                        className="btn small"
                        type="button"
                        disabled={busy === `approval:${approval.id}`}
                        aria-label={`Always allow ${approval.title}`}
                        onClick={() => setConfirmShape(approval.id)}
                      >
                        Always allow
                      </button>
                    )
                  ) : null}
                  <button
                    className="btn small"
                    type="button"
                    disabled={busy === `approval:${approval.id}`}
                    aria-label={`Deny ${approval.title}`}
                    onClick={() => void decide(approval, "deny")}
                  >
                    Deny
                  </button>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="form-note">Nothing is waiting for approval.</p>
        )}
        {notice?.panel === "approvals" || error?.panel === "approvals" ? (
          <div className="form-actions">{panelStatus("approvals")}</div>
        ) : null}
      </article>

      <article className="panel">
        <div className="panel-head">
          <div>
            <h2>Allowed shapes</h2>
            <p>
              Patterns you approved for automatic answers. Revoke one to make
              the policy ask again.
            </p>
          </div>
          <span className="mode-badge">
            {view?.allowedShapes.length ?? 0}
          </span>
        </div>

        {view && view.allowedShapes.length > 0 ? (
          <ul className="automation-list">
            {view.allowedShapes.map((shape) => (
              <li key={shape.id}>
                <div className="settings-device-meta">
                  <span className="settings-device-name">{shape.label}</span>
                  <span className="settings-device-detail">
                    {shape.watcherID} · {shape.kind} · {shape.uses} use
                    {shape.uses === 1 ? "" : "s"} · {shape.choices.join(" / ")}
                  </span>
                </div>
                <button
                  className="btn small"
                  type="button"
                  disabled={busy === `shape:${shape.id}`}
                  aria-label={`Revoke ${shape.label}`}
                  onClick={() => void revokeShape(shape.id)}
                >
                  {busy === `shape:${shape.id}` ? "Revoking…" : "Revoke"}
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <p className="form-note">No shapes have been remembered yet.</p>
        )}
        {notice?.panel === "shapes" || error?.panel === "shapes" ? (
          <div className="form-actions">{panelStatus("shapes")}</div>
        ) : null}
      </article>

      <article className="panel">
        <div className="panel-head">
          <div>
            <h2>Recent runs</h2>
            <p>Newest first. Dry runs send nothing.</p>
          </div>
        </div>

        {view && view.runs.length > 0 ? (
          <ul className="automation-list">
            {view.runs.slice(0, 8).map((run) => (
              <li key={run.id}>
                <span className={`run-decision ${run.decision}`}>
                  {DECISION_LABELS[run.decision]}
                </span>
                <div className="settings-device-meta">
                  <span className="settings-device-name">
                    {run.watcherID} · {run.action ?? run.trigger}
                  </span>
                  <span className="settings-device-detail">
                    {run.detail ?? automationReasonLabel(run.reason)} ·{" "}
                    {formatWhen(run.at)}
                  </span>
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="form-note">No automation runs yet.</p>
        )}
      </article>
        </>
      ) : null}
    </section>
  );
}
