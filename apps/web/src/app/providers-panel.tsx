import { useEffect, useRef, useState } from "react";
import type {
  Provider,
  ProviderUpdateInput,
} from "@amoshydra/oktoso-contracts";
import type { HubClient } from "@amoshydra/oktoso-client";
import { isFakeProvider, providerMark, relativeTime } from "./app-helpers";
import { ProviderForm } from "./SessionsView";

export interface ProviderEditorState {
  mode: "add" | "edit";
  provider?: Provider;
}

interface ProviderStatusView {
  label: string;
  tone: string;
}

function statusView(provider: Provider): ProviderStatusView {
  if (!provider.enabled) return { label: "disabled", tone: "" };
  if (provider.status === "auth-error") {
    return { label: "auth error", tone: "error" };
  }
  if (provider.status === "offline") return { label: "offline", tone: "offline" };
  if (provider.status === "online") return { label: "online", tone: "online" };
  return { label: "not checked", tone: "" };
}

/**
 * The facts line keeps the row honest: version and last check are already on
 * the provider, and an auth failure names the cause instead of leaving a red
 * chip with no next step.
 */
function factsView(provider: Provider): {
  version?: string;
  text: string;
  error: boolean;
} {
  if (!provider.enabled) {
    return { text: "Not checked while disabled", error: false };
  }
  const checked = provider.lastCheckedAt
    ? `${relativeTime(provider.lastCheckedAt)} ago`
    : "never checked";
  if (provider.status === "auth-error") {
    return {
      version: provider.version ? `v${provider.version}` : undefined,
      text: `Authentication rejected · ${checked}`,
      error: true,
    };
  }
  return {
    version: provider.version ? `v${provider.version}` : undefined,
    text: checked,
    error: false,
  };
}

function ProviderRow(props: {
  client: HubClient;
  provider: Provider;
  onEdit: (provider: Provider) => void;
  onChanged: (provider: Provider) => void;
}) {
  const { provider } = props;
  const [pending, setPending] = useState<boolean>();
  const [checking, setChecking] = useState(false);
  const [error, setError] = useState<string>();

  const enabled = pending ?? provider.enabled;
  const status =
    pending === true
      ? { label: "checking", tone: "" }
      : statusView({ ...provider, enabled });
  const facts =
    pending === true
      ? { version: undefined, text: "Checking…", error: false }
      : factsView({ ...provider, enabled });

  const toggle = async () => {
    if (pending !== undefined || checking) return;
    const next = !enabled;
    setPending(next);
    setError(undefined);
    // Flip the row and the summary now; the request only confirms it.
    props.onChanged({
      ...provider,
      enabled: next,
      ...(next ? {} : { status: "unknown" as const }),
    });
    try {
      const saved = await props.client.updateProvider(provider.id, {
        type: provider.type as ProviderUpdateInput["type"],
        baseUrl: provider.baseUrl,
        enabled: next,
      });
      props.onChanged(saved);
    } catch {
      props.onChanged(provider);
      setError("Couldn’t change this provider.");
    } finally {
      setPending(undefined);
    }
  };

  const check = async () => {
    if (!enabled || checking || pending !== undefined) return;
    setChecking(true);
    setError(undefined);
    try {
      const health = await props.client.checkProvider(provider.id);
      props.onChanged({
        ...provider,
        status: health.status,
        ...(health.version ? { version: health.version } : {}),
        lastCheckedAt: Date.now(),
      });
    } catch {
      setError("Couldn’t reach this provider.");
    } finally {
      setChecking(false);
    }
  };

  const fake = import.meta.env.DEV && isFakeProvider(provider.baseUrl);

  return (
    <li className={`provider-row ${enabled ? "" : "is-off"}`}>
      <span
        className={`provider-mark provider-mark-${provider.type}`}
        aria-hidden="true"
      >
        {providerMark(provider.type)}
      </span>
      <div className="provider-main">
        <span className="provider-name-line">
          <strong>{provider.name}</strong>
          {fake ? <span className="dev-badge">fake</span> : null}
        </span>
        <span className="mono">{provider.baseUrl}</span>
      </div>
      <div className="provider-foot">
        <span className={`status-chip ${status.tone}`}>
          <i />
          {status.label}
        </span>
        <span
          className={`provider-facts ${facts.error ? "err" : ""}`}
          title={[facts.version, facts.text]
            .filter((part): part is string => Boolean(part))
            .join(" · ")}
        >
          {facts.version ? (
            <span className="provider-version">{facts.version} · </span>
          ) : null}
          {facts.text}
        </span>
        <span className="provider-actions">
          <button
            className="text-button"
            type="button"
            disabled={!enabled || checking || pending !== undefined}
            onClick={() => void check()}
          >
            {checking ? "Checking…" : "Check"}
          </button>
          <button
            className="text-button"
            type="button"
            onClick={() => props.onEdit(provider)}
          >
            {provider.enabled && provider.status === "auth-error" ? "Fix" : "Edit"}
          </button>
        </span>
      </div>
      <button
        className="provider-switch"
        type="button"
        role="switch"
        aria-checked={enabled}
        aria-label={`${enabled ? "Disable" : "Enable"} ${provider.name}`}
        disabled={pending !== undefined || checking}
        onClick={() => void toggle()}
      >
        <span className="provider-switch-track" />
      </button>
      {error ? (
        <span className="provider-row-error" role="alert">
          {error}
        </span>
      ) : null}
    </li>
  );
}

function ProviderEditorDialog(props: {
  client: HubClient;
  editor?: ProviderEditorState;
  onClose: () => void;
  onSaved: (provider: Provider) => void;
}) {
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const { editor } = props;

  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (editor && !dialog.open) dialog.showModal();
    if (!editor && dialog.open) dialog.close();
  }, [editor]);

  return (
    <dialog
      className="provider-dialog"
      ref={dialogRef}
      aria-label={editor?.mode === "add" ? "Add provider" : "Edit provider"}
      onCancel={(event) => {
        event.preventDefault();
        props.onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) props.onClose();
      }}
    >
      {editor ? (
        <ProviderForm
          key={`${editor.mode}:${editor.provider?.id ?? "new"}`}
          client={props.client}
          provider={editor.provider}
          onClose={props.onClose}
          onSaved={props.onSaved}
        />
      ) : null}
    </dialog>
  );
}

/**
 * The Providers screen: one lead with the summary and page actions, one flat
 * list, and the edit form in a dialog so it can never open below the fold.
 */
export function ProvidersPanel(props: {
  client: HubClient;
  providers: Provider[];
  checking: boolean;
  editor?: ProviderEditorState;
  onAdd: () => void;
  onEdit: (provider: Provider) => void;
  onCloseEditor: () => void;
  onSaved: (provider: Provider) => void;
  onChanged: (provider: Provider) => void;
  onRecheck: () => void;
}) {
  const online = props.providers.filter(
    (provider) => provider.enabled && provider.status === "online",
  ).length;
  const attention = props.providers.filter(
    (provider) =>
      provider.enabled &&
      (provider.status === "offline" || provider.status === "auth-error"),
  ).length;
  const disabled = props.providers.filter(
    (provider) => !provider.enabled,
  ).length;
  const checkable = props.providers.some((provider) => provider.enabled);

  return (
    <div className="providers-column">
      <div className="providers-lead">
        <p className="providers-summary">
          {props.providers.length} configured
          {online > 0 ? (
            <>
              {" · "}
              <b className="ok">{online} online</b>
            </>
          ) : null}
          {attention > 0 ? (
            <>
              {" · "}
              <b className="warn">{attention} need attention</b>
            </>
          ) : null}
          {disabled > 0 ? (
            <>
              {" · "}
              <b>{disabled} disabled</b>
            </>
          ) : null}
        </p>
        <div className="providers-lead-actions">
          <button
            className="btn small"
            type="button"
            disabled={props.checking || !checkable}
            onClick={props.onRecheck}
          >
            {props.checking ? "Checking…" : "Check all"}
          </button>
          <button className="btn primary small" type="button" onClick={props.onAdd}>
            + Add provider
          </button>
        </div>
      </div>

      <section className="panel providers-panel" aria-label="Configured providers">
        {props.providers.length === 0 ? (
          <div className="empty">
            No providers configured. Add OpenCode, Open WebUI, or Hermes.
          </div>
        ) : (
          <ul className="provider-list">
            {props.providers.map((provider) => (
              <ProviderRow
                key={provider.id}
                client={props.client}
                provider={provider}
                onEdit={props.onEdit}
                onChanged={props.onChanged}
              />
            ))}
          </ul>
        )}
      </section>

      <ProviderEditorDialog
        client={props.client}
        editor={props.editor}
        onClose={props.onCloseEditor}
        onSaved={props.onSaved}
      />
    </div>
  );
}
