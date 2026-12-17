import {
  memo,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactElement,
} from "react";
import type { HubClient } from "@amoshydra/oktoso-client";
import { ActivityDiff } from "./ActivityDiff";
import { Icon, type IconName } from "./Icon";
import { relativeTime } from "./app-helpers";
import { trapTabKey } from "./focus";
import { tokenize, type SyntaxRun } from "./highlight";
import { formatBytes } from "./metrics";
import { INLINE_LIMIT, lineCount } from "./payload";
import { openPayload } from "./payload-store";
import {
  type ArtifactOp,
  type SessionArtifact,
  type SessionArtifacts,
  type SessionFileArtifact,
  type SessionImageArtifact,
} from "./session-artifacts";
import { resolveSessionResource, type ResourceContext } from "./urls";
import { closeViewer, openViewer } from "./viewer-store";

export type { SessionArtifact, SessionArtifacts } from "./session-artifacts";
export { deriveSessionArtifacts } from "./session-artifacts";

const ALL_IMAGE_PREVIEW = 6;
const ALL_FILE_PREVIEW = 7;
const IMAGE_PAGE = 48;
const FILE_PAGE = 50;

const OP_LABEL: Record<ArtifactOp, string> = {
  read: "Read",
  write: "Wrote",
  edit: "Edited",
};

const OP_ICON: Record<ArtifactOp, IconName> = {
  read: "eye",
  write: "file-plus",
  edit: "pencil",
};

type Filter = "all" | "images" | "files";

function artifactMatches(artifact: SessionArtifact, query: string): boolean {
  if (!query) return true;
  const needle = query.toLowerCase();
  return (
    artifact.name.toLowerCase().includes(needle) ||
    artifact.displayPath.toLowerCase().includes(needle) ||
    (artifact.kind === "image"
      ? (artifact.mimeType ?? "")
      : OP_LABEL[artifact.op]
    )
      .toLowerCase()
      .includes(needle)
  );
}

function isModalOpen(): boolean {
  return Boolean(
    document.querySelector(".file-preview, .media-viewer, .composer-sheet"),
  );
}

function useArtifactImageSource(
  artifact: SessionImageArtifact,
  client: HubClient,
  resource: ResourceContext,
): { src?: string; failed?: boolean } {
  const resolved = useMemo(
    () => resolveSessionResource(artifact.url, resource, "image"),
    [artifact.url, resource],
  );
  const direct = resolved.attachment ? undefined : resolved.url;
  const [state, setState] = useState<{ src?: string; failed?: boolean }>(() =>
    direct ? { src: direct } : {},
  );

  useEffect(() => {
    if (direct) {
      setState((current) => (current.src === direct ? current : { src: direct }));
      return;
    }
    if (!resolved.attachment) {
      setState({ failed: true });
      return;
    }
    let cancelled = false;
    let objectUrl: string | undefined;
    setState({});
    const load = async () => {
      try {
        let blob: Blob;
        if (resolved.sessionPath && resource.sessionRef) {
          blob = await client.sessionFile(resource.sessionRef, resolved.sessionPath);
        } else if (resource.providerID) {
          blob = await client.attachment(
            resource.providerID,
            resolved.url ?? artifact.url,
          );
        } else {
          throw new Error("No provider for this image.");
        }
        if (cancelled) return;
        objectUrl = URL.createObjectURL(blob);
        setState({ src: objectUrl });
      } catch {
        if (!cancelled) setState({ failed: true });
      }
    };
    void load();
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [
    artifact.url,
    client,
    direct,
    resolved.attachment,
    resolved.sessionPath,
    resolved.url,
    resource.providerID,
    resource.sessionRef,
  ]);

  return state;
}

function ArtifactThumb(props: {
  artifact: SessionImageArtifact;
  index: number;
  client: HubClient;
  resource: ResourceContext;
  onOpen: (index: number, source: string) => void;
}) {
  const { src, failed } = useArtifactImageSource(
    props.artifact,
    props.client,
    props.resource,
  );
  if (failed) {
    return (
      <span
        className="artifact-thumb artifact-thumb-unavailable"
        title={props.artifact.displayPath}
      >
        <span className="artifact-thumb-frame">
          <span className="artifact-thumb-pending">Unavailable</span>
        </span>
        <span className="artifact-thumb-name">{props.artifact.name}</span>
      </span>
    );
  }
  return (
    <button
      className="artifact-thumb"
      type="button"
      disabled={!src}
      title={props.artifact.displayPath}
      aria-label={`Open ${props.artifact.name}, read ${relativeTime(props.artifact.at)} ago`}
      onClick={() => {
        if (src) props.onOpen(props.index, src);
      }}
    >
      <span className="artifact-thumb-frame">
        {src ? (
          <img src={src} alt="" loading="lazy" decoding="async" />
        ) : (
          <span className="artifact-thumb-pending" aria-hidden="true">
            …
          </span>
        )}
      </span>
      <span className="artifact-thumb-name">{props.artifact.name}</span>
    </button>
  );
}

function ArtifactCode(props: { text: string; language?: string }) {
  const [runs, setRuns] = useState<SyntaxRun[] | null>(null);

  useEffect(() => {
    let cancelled = false;
    if (!props.language) {
      setRuns(null);
      return;
    }
    setRuns(null);
    void tokenize(props.text, props.language)
      .then((next) => {
        if (!cancelled) setRuns(next);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [props.language, props.text]);

  return (
    <pre className="artifact-preview-code" tabIndex={0}>
      <code>
        {runs
          ? runs.map((run, index) =>
              run.kind ? (
                <span
                  className={`tok-${run.kind === "keyword" ? "k" : run.kind === "string" ? "s" : "c"}`}
                  key={index}
                >
                  {run.text}
                </span>
              ) : (
                run.text
              ),
            )
          : props.text}
      </code>
    </pre>
  );
}

function ArtifactPreviewSheet(props: {
  artifact: SessionFileArtifact;
  onClose: () => void;
  onLocate: (artifact: SessionFileArtifact) => void;
}) {
  const { artifact } = props;
  const sheetRef = useRef<HTMLDialogElement | null>(null);
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const onCloseRef = useRef(props.onClose);
  onCloseRef.current = props.onClose;
  const label = OP_LABEL[artifact.op];

  useLayoutEffect(() => {
    const dialog = sheetRef.current;
    if (!dialog) return;
    if (!dialog.open) dialog.showModal();
    return () => {
      if (dialog.open) dialog.close();
    };
  }, []);

  useEffect(() => {
    const previous = document.activeElement;
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => {
      // A payload reader opened from this sheet is a native modal dialog above
      // it; it owns Escape and Tab while open.
      if (event.target instanceof Element) {
        const owner = event.target.closest("dialog");
        if (owner && owner !== sheetRef.current) return;
      }
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (event.key === "Tab") {
        trapTabKey(event, sheetRef.current);
      }
    };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      if (previous instanceof HTMLElement && previous.isConnected) {
        previous.focus();
      }
    };
  }, []);

  let body;
  if (artifact.op === "edit") {
    if (artifact.oldText === undefined && artifact.newText === undefined) {
      body = (
        <p className="form-note">
          This edit step did not record old and new text.
        </p>
      );
    } else {
      body = (
        <ActivityDiff
          path={artifact.displayPath}
          oldText={artifact.oldText ?? ""}
          newText={artifact.newText ?? ""}
        />
      );
    }
  } else if (artifact.content === undefined) {
    body = (
      <p className="form-note">
        This step did not record a text snapshot for this file.
      </p>
    );
  } else if (artifact.content.length > INLINE_LIMIT) {
    const bytes = new TextEncoder().encode(artifact.content).byteLength;
    const lines = lineCount(artifact.content);
    body = (
      <div className="payload-stub artifact-payload-stub">
        <div className="payload-stub-main">
          <div className="payload-stub-head">
            <span className="payload-stub-kind">
              {artifact.name} snapshot
            </span>
            <span className="payload-stub-size">{formatBytes(bytes)}</span>
            <span className="payload-stub-lines">
              {lines.toLocaleString()} lines
            </span>
          </div>
          <p className="payload-stub-detail">
            This snapshot is too large to show inline.
          </p>
        </div>
        <div className="payload-stub-actions">
          <button
            className="payload-stub-open"
            type="button"
            onClick={() =>
              openPayload({
                title: `${artifact.name} snapshot`,
                meta: `${formatBytes(bytes)} · ${lines.toLocaleString()} lines`,
                text: artifact.content ?? "",
                ...(artifact.language
                  ? { language: artifact.language }
                  : {}),
              })
            }
          >
            Open
          </button>
        </div>
      </div>
    );
  } else {
    body = (
      <ArtifactCode
        text={artifact.content}
        {...(artifact.language ? { language: artifact.language } : {})}
      />
    );
  }

  return (
      <dialog
        className="file-preview artifact-preview-sheet"
        aria-labelledby="artifact-preview-title"
        ref={sheetRef}
        onCancel={(event) => {
          event.preventDefault();
          onCloseRef.current();
        }}
        onClick={(event) => {
          if (event.target === sheetRef.current) onCloseRef.current();
        }}
      >
        <header className="file-preview-head">
          <div className="file-preview-titles">
            <div className="artifact-preview-title-row">
              <h2 className="file-preview-title" id="artifact-preview-title">
                {artifact.name}
              </h2>
              <span className="artifact-preview-op" data-op={artifact.op}>
                {label}
              </span>
            </div>
            <span className="file-preview-path">{artifact.displayPath}</span>
          </div>
          <button
            className="icon-btn"
            type="button"
            aria-label="Close preview"
            ref={closeRef}
            onClick={props.onClose}
          >
            <Icon name="x" size={16} />
          </button>
        </header>
        <div className="file-preview-body artifact-preview-body">{body}</div>
        <footer className="artifact-preview-foot">
          <span className="artifact-preview-facts">
            {label} · {artifact.metric} · {relativeTime(artifact.at)} ago
          </span>
          <button
            className="btn small"
            type="button"
            onClick={() => {
              props.onClose();
              window.setTimeout(() => props.onLocate(artifact), 0);
            }}
          >
            <Icon name="message" size={13} />
            Show in chat
          </button>
        </footer>
      </dialog>
  );
}

export interface SessionArtifactsPanelProps {
  artifacts: SessionArtifacts;
  client: HubClient;
  resource: ResourceContext;
  loading?: boolean;
  onClose: () => void;
  onLocate: (artifact: SessionArtifact) => void;
}

export const SessionArtifactsPanel = memo(function SessionArtifactsPanel(
  props: SessionArtifactsPanelProps,
) {
  const { artifacts } = props;
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [imageLimit, setImageLimit] = useState(IMAGE_PAGE);
  const [fileLimit, setFileLimit] = useState(FILE_PAGE);
  const [previewId, setPreviewId] = useState<string>();
  const [overlay, setOverlay] = useState(() =>
    window.matchMedia("(max-width: 1319px)").matches,
  );
  const asideRef = useRef<HTMLElement | null>(null);
  const closeRef = useRef<HTMLButtonElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);
  const openerRef = useRef<HTMLElement | null>(
    document.activeElement instanceof HTMLElement
      ? document.activeElement
      : null,
  );
  const onCloseRef = useRef(props.onClose);
  onCloseRef.current = props.onClose;

  useEffect(() => {
    // The panel opens from an explicit action, so it takes focus for keyboard
    // users in both the sidebar and the overlay layouts.
    closeRef.current?.focus();
  }, []);

  const closePanel = () => {
    const opener = openerRef.current;
    const focusableOpener =
      opener &&
      opener.isConnected &&
      opener.matches(
        'button, a[href], input, select, textarea, [tabindex]:not([tabindex="-1"])',
      )
        ? opener
        : null;
    onCloseRef.current();
    const target =
      focusableOpener ?? document.querySelector<HTMLElement>(".topbar-artifacts");
    target?.focus({ preventScroll: true });
  };

  useEffect(() => {
    const media = window.matchMedia("(max-width: 1319px)");
    const onChange = () => setOverlay(media.matches);
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      if (isModalOpen()) return;
      if (document.activeElement === searchRef.current && query) {
        event.preventDefault();
        setQuery("");
        setImageLimit(IMAGE_PAGE);
        setFileLimit(FILE_PAGE);
        return;
      }
      event.preventDefault();
      closePanel();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [query]);

  useEffect(() => {
    if (!overlay) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Tab" || isModalOpen()) return;
      trapTabKey(event, asideRef.current);
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [overlay]);

  const trimmedQuery = query.trim();
  const images = artifacts.images;
  const files = artifacts.files;
  const showImages = filter === "all" || filter === "images";
  const showFiles = filter === "all" || filter === "files";
  const matchingImages = useMemo(
    () =>
      showImages
        ? images.filter((artifact) => artifactMatches(artifact, trimmedQuery))
        : [],
    [images, showImages, trimmedQuery],
  );
  const matchingFiles = useMemo(
    () =>
      showFiles
        ? files.filter((artifact) => artifactMatches(artifact, trimmedQuery))
        : [],
    [files, showFiles, trimmedQuery],
  );
  const imageCap =
    filter === "all" && !trimmedQuery ? ALL_IMAGE_PREVIEW : imageLimit;
  const fileCap =
    filter === "all" && !trimmedQuery ? ALL_FILE_PREVIEW : fileLimit;
  const visibleImages = matchingImages.slice(0, imageCap);
  const visibleFiles = matchingFiles.slice(0, fileCap);
  const imageIndex = useMemo(
    () => new Map(images.map((artifact, index) => [artifact.id, index])),
    [images],
  );
  const changedCount = matchingFiles.filter(
    (artifact) => artifact.op !== "read",
  ).length;
  const readCount = matchingFiles.length - changedCount;
  const preview = previewId
    ? files.find((artifact) => artifact.id === previewId)
    : undefined;

  const changeFilter = (next: Filter) => {
    setFilter(next);
    setImageLimit(IMAGE_PAGE);
    setFileLimit(FILE_PAGE);
  };

  const changeQuery = (next: string) => {
    setQuery(next);
    setImageLimit(IMAGE_PAGE);
    setFileLimit(FILE_PAGE);
  };

  const openImageAt = (index: number, source?: string) => {
    const artifact = images[index];
    if (!artifact) return;
    const src = source ?? artifact.url;
    openViewer({
      kind: "image",
      title: artifact.name,
      src,
      alt: `${artifact.name} from agent activity`,
      artifact: {
        index,
        total: images.length,
        meta: `Read · ${artifact.mimeType ?? "image"} · ${relativeTime(artifact.at)} ago${artifact.count > 1 ? ` · ${artifact.count}×` : ""}`,
        ...(index > 0 ? { onPrev: () => openImageAt(index - 1) } : {}),
        ...(index < images.length - 1
          ? { onNext: () => openImageAt(index + 1) }
          : {}),
        onLocate: () => {
          closeViewer();
          window.setTimeout(() => props.onLocate(artifact), 0);
        },
      },
    });
  };

  const statusText = trimmedQuery
    ? `${matchingImages.length + matchingFiles.length} ${matchingImages.length + matchingFiles.length === 1 ? "artifact matches" : "artifacts match"} “${trimmedQuery}”.`
    : `${matchingImages.length} images, ${matchingFiles.length} files.`;

  const sections: ReactElement[] = [];
  if (showImages && visibleImages.length > 0) {
    const truncated = matchingImages.length > visibleImages.length;
    const showingAllTab = filter === "all" && !trimmedQuery;
    sections.push(
      <section
        className="session-artifact-section"
        aria-labelledby="session-artifacts-images-label"
        key="images"
      >
        <div className="artifact-section-head">
          <h3
            className="artifact-section-label"
            id="session-artifacts-images-label"
          >
            Images
            <span className="artifact-section-count">
              {matchingImages.length}
            </span>
          </h3>
          {truncated ? (
            <button
              className="artifact-section-action"
              type="button"
              onClick={() =>
                showingAllTab
                  ? changeFilter("images")
                  : setImageLimit((current) => current + IMAGE_PAGE)
              }
            >
              {showingAllTab
                ? `View all ${matchingImages.length}`
                : "Show more"}
            </button>
          ) : null}
        </div>
        <div className="artifact-grid">
          {visibleImages.map((artifact) => (
            <ArtifactThumb
              key={artifact.id}
              artifact={artifact}
              index={imageIndex.get(artifact.id) ?? 0}
              client={props.client}
              resource={props.resource}
              onOpen={openImageAt}
            />
          ))}
        </div>
      </section>,
    );
  }
  if (showFiles && visibleFiles.length > 0) {
    const truncated = matchingFiles.length > visibleFiles.length;
    const showingAllTab = filter === "all" && !trimmedQuery;
    sections.push(
      <section
        className="session-artifact-section"
        aria-labelledby="session-artifacts-files-label"
        key="files"
      >
        <div className="artifact-section-head">
          <h3
            className="artifact-section-label"
            id="session-artifacts-files-label"
          >
            Files
            <span className="artifact-section-count">
              {matchingFiles.length}
            </span>
          </h3>
          <span className="artifact-section-note">
            {changedCount} changed · {readCount} read
          </span>
          {truncated ? (
            <button
              className="artifact-section-action"
              type="button"
              onClick={() =>
                showingAllTab
                  ? changeFilter("files")
                  : setFileLimit((current) => current + FILE_PAGE)
              }
            >
              {showingAllTab ? `View all ${matchingFiles.length}` : "Show more"}
            </button>
          ) : null}
        </div>
        <div className="artifact-files">
          {visibleFiles.map((artifact) => (
            <button
              className="artifact-file"
              type="button"
              key={artifact.id}
              data-op={artifact.op}
              title={artifact.path}
              onClick={() => setPreviewId(artifact.id)}
            >
              <span className="artifact-file-icon" aria-hidden="true">
                <Icon name={OP_ICON[artifact.op]} size={16} />
              </span>
              <span className="artifact-file-main">
                <span className="artifact-file-name">{artifact.name}</span>
                <span className="artifact-file-meta">
                  {artifact.folder || "root"} · {artifact.metric}
                </span>
              </span>
              <span className="artifact-file-side">
                <span className="artifact-file-op">
                  {OP_LABEL[artifact.op]}
                </span>
                <span className="artifact-file-time">
                  {relativeTime(artifact.at)}
                </span>
              </span>
            </button>
          ))}
        </div>
      </section>,
    );
  }

  return (
    <>
      <div
        className="session-artifacts-scrim"
        aria-hidden="true"
        onClick={closePanel}
      />
      <aside
        className="session-artifacts"
        id="session-artifacts"
        aria-label="Artifacts"
        {...(overlay
          ? { role: "dialog", "aria-modal": true, "aria-labelledby": "session-artifacts-title" }
          : {})}
        ref={asideRef}
      >
        <header className="session-artifacts-head">
          <div className="session-artifacts-head-main">
            <h2 className="session-artifacts-title" id="session-artifacts-title">
              Artifacts
            </h2>
            <p className="session-artifacts-sub">
              Images and files from agent activity
            </p>
          </div>
          <button
            className="icon-btn session-artifacts-close"
            type="button"
            ref={closeRef}
            aria-label="Close artifacts"
            onClick={closePanel}
          >
            <Icon name="x" size={16} />
          </button>
        </header>
        <div className="session-artifacts-controls">
          <div
            className="artifact-filters"
            role="group"
            aria-label="Filter artifacts"
          >
            {(
              [
                ["all", "All", artifacts.total],
                ["images", "Images", artifacts.images.length],
                ["files", "Files", artifacts.files.length],
              ] as const
            ).map(([value, label, count]) => (
              <button
                className={`chip artifact-chip${filter === value ? " active" : ""}`}
                type="button"
                key={value}
                aria-pressed={filter === value}
                onClick={() => changeFilter(value)}
              >
                {label}
                <span className="artifact-chip-count">{count}</span>
              </button>
            ))}
          </div>
          <label className="artifact-search">
            <Icon name="search" size={14} />
            <input
              className="artifact-search-input"
              ref={searchRef}
              type="search"
              value={query}
              placeholder="Filter by name or path"
              aria-label="Filter artifacts by name or path"
              autoComplete="off"
              spellCheck={false}
              onChange={(event) => changeQuery(event.currentTarget.value)}
            />
          </label>
        </div>
        <div className="session-artifacts-body">
          <span className="sr-only" role="status" aria-live="polite">
            {statusText}
          </span>
          {sections.length > 0 ? (
            sections
          ) : props.loading && !trimmedQuery ? (
            <div className="session-artifacts-empty" aria-busy="true">
              <Icon name="search" size={22} />
              <p>Loading activity…</p>
            </div>
          ) : (
            <div className="session-artifacts-empty">
              <Icon name="search" size={22} />
              <h3>{trimmedQuery ? "No matches" : "Nothing yet"}</h3>
              <p>
                {trimmedQuery
                  ? `Nothing in loaded activity matches “${trimmedQuery}”.`
                  : "Images and files the agent reads, writes, or edits in the loaded transcript will appear here."}
              </p>
              {trimmedQuery ? (
                <button
                  className="btn small"
                  type="button"
                  onClick={() => {
                    changeQuery("");
                    searchRef.current?.focus();
                  }}
                >
                  Clear search
                </button>
              ) : null}
            </div>
          )}
        </div>
      </aside>
      {preview ? (
        <ArtifactPreviewSheet
          artifact={preview}
          onClose={() => setPreviewId(undefined)}
          onLocate={props.onLocate}
        />
      ) : null}
    </>
  );
});
