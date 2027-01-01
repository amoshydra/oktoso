import { useEffect, useLayoutEffect, useRef, useState } from "react";
import type { FileMatch } from "@amoshydra/oktoso-contracts";
import { HubError, type HubClient } from "@amoshydra/oktoso-client";
import { FileMatchPicker } from "./FileMatchPicker";
import { Markdown } from "./Markdown";
import { TicketMedia } from "./TicketMedia";
import { useDialogBack } from "./dialog-history";
import { Icon } from "./Icon";
import { resolveFileMention } from "./file-resolution";
import {
  isTextPreview,
  previewKind,
  previewMaxBytes,
  previewMimeType,
  type PreviewKind,
} from "./file-preview";
import { trapTabKey } from "./focus";
import { openViewer } from "./viewer-store";
import type { ResourceContext } from "./urls";

/**
 * Preview a file the transcript mentions, without leaving the chat.
 *
 * The body is the live file from the session directory, so a mention opens what
 * is on disk now rather than the snapshot a tool call reported. Text renders as
 * a document, images and media as themselves, HTML and PDF in a sandboxed frame.
 */
export function FilePreview(props: {
  path: string;
  client: HubClient;
  resource: ResourceContext;
  onClose: () => void;
  /** The router already owns this preview through its URL query. */
  backedByRoute?: boolean;
  /** Render as a shell-free page instead of a modal sheet. */
  standalone?: boolean;
  onPreviewFile?: (path: string) => void;
  /** Keep a shareable URL/title in sync with a resolved preview path. */
  onPathCommit?: (path: string) => void;
}) {
  const [state, setState] = useState<
    | { status: "loading" }
    | {
        status: "picker";
        candidates: FileMatch[];
        truncated?: boolean;
        searching?: boolean;
        filterable?: boolean;
      }
    | { status: "text"; text: string; kind: PreviewKind }
    | { status: "media"; url: string; kind: PreviewKind }
    | { status: "error"; message: string }
  >({ status: "loading" });
  const [activePath, setActivePath] = useState<string>();
  const filterRequest = useRef(0);
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const previewRef = useRef<HTMLDialogElement | null>(null);
  const onClose = useRef(props.onClose);
  onClose.current = props.onClose;
  const onPathCommit = useRef(props.onPathCommit);
  onPathCommit.current = props.onPathCommit;
  useDialogBack(!props.backedByRoute && !props.standalone, () => onClose.current());

  const sessionRef = props.resource.sessionRef;
  const shownPath = activePath ?? props.path;
  const name = shownPath.split(/[\\/]/).filter(Boolean).at(-1) ?? shownPath;
  const kind =
    state.status === "text" || state.status === "media"
      ? state.kind
      : previewKind(props.path);
  const mediaSheet =
    state.status === "picker"
      ? false
      : kind === "text" || kind === "markdown"
        ? false
        : true;

  const previousFocus = useRef<HTMLElement | null>(null);
  useLayoutEffect(() => {
    const dialog = previewRef.current;
    if (!dialog || props.standalone) return;
    previousFocus.current =
      document.activeElement instanceof HTMLElement
        ? document.activeElement
        : null;
    if (!dialog.open) dialog.showModal();
    return () => {
      if (dialog.open) dialog.close();
      const previous = previousFocus.current;
      previousFocus.current = null;
      if (previous?.isConnected) previous.focus();
    };
  }, [props.standalone]);

  useEffect(() => {
    if (props.standalone) return;
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      if (event.target instanceof Element) {
        const owner = event.target.closest("dialog");
        // A nested viewer or reader owns Escape and Tab while it is open.
        if (owner && owner !== previewRef.current) return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        // Keep the sheet's Escape from also closing the details panel behind it.
        event.stopPropagation();
        onClose.current();
        return;
      }
      trapTabKey(event, previewRef.current);
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
    };
  }, [props.standalone]);

  useEffect(() => {
    if (!sessionRef) return;
    filterRequest.current += 1;
    let cancelled = false;
    const raw = props.path;
    setActivePath(undefined);
    setState({ status: "loading" });
    if (raw.startsWith("/")) {
      setActivePath(raw);
      return;
    }
    void resolveFileMention(props.client, sessionRef, raw, {
      directory: props.resource.directory,
    })
      .then((resolution) => {
        if (cancelled) return;
        if (resolution.status === "resolved") {
          setActivePath(resolution.path);
          onPathCommit.current?.(resolution.path);
        } else if (resolution.status === "ambiguous") {
          setState({
            status: "picker",
            candidates: resolution.candidates,
            ...(resolution.truncated ? { truncated: true } : {}),
            filterable:
              resolution.truncated === true ||
              resolution.candidates.length > 8,
          });
        } else {
          // Whatever existed before this resolver still tries the raw path.
          setActivePath(raw);
        }
      })
      .catch(() => {
        if (!cancelled) setActivePath(raw);
      });
    return () => {
      cancelled = true;
    };
  }, [
    props.client,
    props.path,
    props.resource.directory,
    sessionRef,
  ]);

  const filterPicker = (value: string) => {
    if (!sessionRef) return;
    const filter = value.trim();
    const token = ++filterRequest.current;
    setState((current) =>
      current.status === "picker" ? { ...current, searching: true } : current,
    );
    void resolveFileMention(props.client, sessionRef, props.path, {
      directory: props.resource.directory,
      ...(filter ? { filter } : {}),
    })
      .then((resolution) => {
        if (token !== filterRequest.current) return;
        setState((current) => {
          if (current.status !== "picker") return current;
          const base = {
            status: "picker" as const,
            searching: false,
            filterable: current.filterable === true,
          };
          if (resolution.status === "resolved") {
            return {
              ...base,
              candidates: [
                { path: resolution.path, source: resolution.source },
              ],
            };
          }
          if (resolution.status === "ambiguous") {
            return {
              ...base,
              candidates: resolution.candidates,
              ...(resolution.truncated ? { truncated: true } : {}),
            };
          }
          return { ...base, candidates: [] };
        });
      })
      .catch(() => {
        if (token !== filterRequest.current) return;
        setState((current) =>
          current.status === "picker"
            ? { ...current, searching: false }
            : current,
        );
      });
  };

  useEffect(() => {
    if (!sessionRef || !activePath) return;
    let cancelled = false;
    let objectURL: string | undefined;
    setState({ status: "loading" });
    const path = activePath;

    // HTML needs a URL rooted in the session directory so its relative assets
    // (maps, styles, scripts) resolve. A ticket does that without the token.
    const loadFrame = async () => {
      const ticket = await props.client.previewTicket(sessionRef, path);
      if (!cancelled) {
        setState({ status: "media", url: ticket.url, kind: "html" });
      }
    };

    const load = async () => {
      const guessed = previewKind(path);
      if (guessed === "html") {
        await loadFrame();
        return;
      }
      // Video and audio stream through a short-lived, path-scoped ticket: a
      // media element cannot carry the bearer token, and a 100 MB blob is
      // worse than a ranged URL.
      if (guessed === "video" || guessed === "audio") {
        const ticket = await props.client.previewTicket(sessionRef, path);
        if (!cancelled) {
          setState({ status: "media", url: ticket.url, kind: guessed });
        }
        return;
      }

      const blob = await props.client.sessionFile(sessionRef, path);
      if (cancelled) return;
      const resolved = previewKind(path, blob.type);
      if (resolved === "html") {
        await loadFrame();
        return;
      }
      if (blob.size > previewMaxBytes(resolved)) {
        setState({ status: "error", message: "This file is too large to preview." });
        return;
      }

      if (isTextPreview(resolved)) {
        const text = await blob.text();
        if (!cancelled) setState({ status: "text", text, kind: resolved });
        return;
      }

      const typed =
        blob.type && blob.type !== "application/octet-stream"
          ? blob
          : new Blob([blob], { type: previewMimeType(path) });
      objectURL = URL.createObjectURL(typed);
      setState({ status: "media", url: objectURL, kind: resolved });
    };

    void load().catch((reason: unknown) => {
      if (cancelled) return;
      setState({ status: "error", message: previewErrorMessage(reason) });
    });

    return () => {
      cancelled = true;
      if (objectURL) URL.revokeObjectURL(objectURL);
    };
  }, [activePath, props.client, sessionRef]);

  const TitleTag = props.standalone ? "h1" : "h2";
  const header = (
        <header className="file-preview-head">
          <div className="file-preview-titles">
            <TitleTag className="file-preview-title" id="file-preview-title">
              {state.status === "picker" ? "Which file?" : name}
            </TitleTag>
            <span className="file-preview-path">{shownPath}</span>
          </div>
          {props.standalone ? null : (
            <button
              className="icon-btn"
              type="button"
              aria-label="Close preview"
              ref={closeRef}
              onClick={props.onClose}
            >
              <Icon name="x" size={16} />
            </button>
          )}
        </header>
  );
  const body = (
        <div className="file-preview-body">
          {state.status === "loading" ? (
            <div className="empty">Loading…</div>
          ) : state.status === "picker" ? (
            sessionRef ? (
              <FileMatchPicker
                query={props.path}
                sessionRef={sessionRef}
                candidates={state.candidates}
                {...(state.truncated ? { truncated: true } : {})}
                {...(state.filterable ? { filterable: true } : {})}
                {...(state.searching ? { searching: true } : {})}
                onFilter={filterPicker}
                onPick={(path) => {
                  filterRequest.current += 1;
                  setState({ status: "loading" });
                  setActivePath(path);
                  onPathCommit.current?.(path);
                  requestAnimationFrame(() => closeRef.current?.focus());
                }}
              />
            ) : (
              <div className="alert" role="alert">
                This preview needs a session.
              </div>
            )
          ) : state.status === "error" ? (
            <div className="alert" role="alert">
              {state.message}
            </div>
          ) : state.status === "text" ? (
            kind === "markdown" ? (
              <Markdown
                text={state.text}
                client={props.client}
                resource={props.resource}
                headingOffset={1}
                onPreviewFile={props.onPreviewFile}
              />
            ) : (
              <pre>{state.text}</pre>
            )
          ) : kind === "image" ? (
            <img
              className="file-preview-image media-openable"
              src={state.url}
              alt={name}
              tabIndex={0}
              role="button"
              aria-label={`Zoom ${name}`}
              onClick={() =>
                openViewer({
                  kind: "image",
                  title: name,
                  src: state.url,
                  alt: name,
                })
              }
              onKeyDown={(event) => {
                if (event.key !== "Enter" && event.key !== " ") return;
                event.preventDefault();
                openViewer({
                  kind: "image",
                  title: name,
                  src: state.url,
                  alt: name,
                });
              }}
            />
          ) : kind === "video" ? (
            sessionRef ? (
              <TicketMedia
                client={props.client}
                sessionRef={sessionRef}
                path={shownPath}
                kind="video"
                className="file-preview-video"
                initialSrc={state.url}
              />
            ) : (
              <video
                className="file-preview-video"
                src={state.url}
                controls
                playsInline
                preload="metadata"
              />
            )
          ) : kind === "audio" ? (
            sessionRef ? (
              <TicketMedia
                client={props.client}
                sessionRef={sessionRef}
                path={shownPath}
                kind="audio"
                className="file-preview-audio"
                initialSrc={state.url}
              />
            ) : (
              <audio className="file-preview-audio" src={state.url} controls />
            )
          ) : (
            <iframe
              className="file-preview-frame"
              src={state.url}
              title={name}
              sandbox={kind === "html" ? "allow-scripts" : undefined}
            />
          )}
        </div>
  );
  if (props.standalone) {
    return (
      <main
        className={`file-view ${mediaSheet ? "file-preview-media" : ""}`.trim()}
        aria-labelledby="file-preview-title"
      >
        {header}
        {body}
      </main>
    );
  }
  return (
    <dialog
      className={`file-preview ${mediaSheet ? "file-preview-media" : ""}`.trim()}
      aria-labelledby="file-preview-title"
      ref={previewRef}
      onCancel={(event) => {
        event.preventDefault();
        onClose.current();
      }}
      onClick={(event) => {
        if (event.target === previewRef.current) onClose.current();
      }}
    >
      {header}
      {body}
    </dialog>
  );
}

function previewErrorMessage(reason: unknown): string {
  if (reason instanceof HubError) {
    if (reason.status === 404) {
      return "This file is not in the session directory.";
    }
    if (reason.status === 501) {
      return "This provider cannot preview files.";
    }
    if (reason.status === 400) {
      return "This path is outside the session directory.";
    }
  }
  return reason instanceof Error ? reason.message : "Unable to open this file.";
}
