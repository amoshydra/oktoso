import { useEffect, useMemo, useState } from "react";
import type { HubClient } from "@amoshydra/oktoso-client";
import type { Provider, Session } from "@amoshydra/oktoso-contracts";
import { FilePreview } from "./FilePreview";
import { fileViewHref } from "./router";
import type { ResourceContext } from "./urls";

function baseNameOf(path: string): string {
  return path.split(/[\\/]/).filter(Boolean).at(-1) ?? path;
}

/**
 * Shell-free file view opened by a new tab.
 *
 * It loads only the session metadata needed to construct the preview resource,
 * then reuses the normal FilePreview loader and picker. No rail, topbar,
 * transcript, composer, or Inspector is rendered.
 */
export function StandaloneFileView(props: {
  client: HubClient;
  sessionRef: string;
  path: string;
  providers: Provider[];
}) {
  const [path, setPath] = useState(props.path);
  const [session, setSession] = useState<Session>();
  const [roots, setRoots] = useState<string[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string>();

  useEffect(() => {
    setPath(props.path);
  }, [props.path]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(undefined);
    void Promise.all([
      props.client.session(props.sessionRef),
      props.client.fileRoots(props.sessionRef).catch(() => []),
    ])
      .then(([nextSession, nextRoots]) => {
        if (cancelled) return;
        setSession(nextSession);
        setRoots(nextRoots);
        setLoading(false);
      })
      .catch((reason: unknown) => {
        if (cancelled) return;
        setError(
          reason instanceof Error ? reason.message : "Unable to open this file.",
        );
        setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [props.client, props.sessionRef]);

  useEffect(() => {
    document.title = `${baseNameOf(path)} · Oktoso`;
  }, [path]);

  const provider = useMemo(
    () => props.providers.find((entry) => entry.id === session?.providerID),
    [props.providers, session?.providerID],
  );
  const resource = useMemo<ResourceContext>(
    () => ({
      baseUrl: provider?.baseUrl,
      providerID: session?.providerID,
      providerType: provider?.type,
      directory: session?.directory,
      sessionRef: props.sessionRef,
      fileRead: Boolean(provider?.capabilities.files),
      previewRoots: roots,
    }),
    [provider, props.sessionRef, roots, session?.directory, session?.providerID],
  );

  const replaceUrl = (next: string) => {
    window.history.replaceState(
      window.history.state,
      "",
      fileViewHref(props.sessionRef, next),
    );
    document.title = `${baseNameOf(next)} · Oktoso`;
  };

  if (loading || !session) {
    return (
      <main className="file-view" aria-busy={loading ? "true" : undefined}>
        <header className="file-preview-head">
          <div className="file-preview-titles">
            <h1 className="file-preview-title">{baseNameOf(path)}</h1>
            <span className="file-preview-path">{path}</span>
          </div>
        </header>
        <div className="file-preview-body">
          {error ? (
            <div className="alert" role="alert">
              {error}
            </div>
          ) : (
            <div className="empty">Loading file…</div>
          )}
        </div>
      </main>
    );
  }

  return (
    <FilePreview
      path={path}
      client={props.client}
      resource={resource}
      standalone
      onClose={() => undefined}
      onPreviewFile={(next) => {
        setPath(next);
        replaceUrl(next);
      }}
      onPathCommit={replaceUrl}
    />
  );
}
