import {
  memo,
  useCallback,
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
const IMAGE_NEAR_MARGIN = "160px 0px";
const IMAGE_FETCH_CONCURRENCY = 4;

let activeImageFetches = 0;
const queuedImageFetches: Array<{ cancelled: boolean; start: () => void }> = [];

function pumpImageFetches(): void {
  while (activeImageFetches < IMAGE_FETCH_CONCURRENCY) {
    const job = queuedImageFetches.shift();
    if (!job) return;
    if (job.cancelled) continue;
    activeImageFetches += 1;
    job.start();
  }
}

function enqueueImageFetch(run: () => Promise<void>): () => void {
  const job = {
    cancelled: false,
    start: () => {
      void run()
        .catch(() => undefined)
        .finally(() => {
          activeImageFetches -= 1;
          pumpImageFetches();
        });
    },
  };
  queuedImageFetches.push(job);
  pumpImageFetches();
  return () => {
    job.cancelled = true;
  };
}

function useNearViewport(root: {
  current: HTMLElement | null;
}): { nodeRef: (node: HTMLElement | null) => void; near: boolean } {
  const [node, setNode] = useState<HTMLElement | null>(null);
  const [near, setNear] = useState(false);
  const nodeRef = useCallback(
    (next: HTMLElement | null) => setNode(next),
    [],
  );
  useEffect(() => {
    if (near || !node) return;
    if (typeof IntersectionObserver === "undefined") {
      setNear(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        setNear(true);
        observer.disconnect();
      },
      { root: root.current, rootMargin: IMAGE_NEAR_MARGIN },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [near, node, root]);
  return { nodeRef, near };
}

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

function useArtifactImageSource(
  artifact: SessionImageArtifact,
  client: HubClient,
  resource: ResourceContext,
  enabled: boolean,
): { src?: string; failed?: boolean } {
  const resolved = useMemo(
    () => resolveSessionResource(artifact.url, resource, "image"),
    [artifact.url, resource],
  );
  const direct = resolved.attachment ? undefined : resolved.url;
  const [state, setState] = useState<{ src?: string; failed?: boolean }>({});

  useEffect(() => {
    if (!enabled) return;
    if (direct) {
      setState({ src: direct });
      return;
    }
    if (!resolved.attachment) {
      setState({ failed: true });
      return;
    }
    let cancelled = false;
    let objectUrl: string | undefined;
    setState({});
    const cancelQueued = enqueueImageFetch(async () => {
      if (cancelled) return;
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
    });
    return () => {
      cancelled = true;
      cancelQueued();
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [
    artifact.url,
    client,
    direct,
    enabled,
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
  root: { current: HTMLElement | null };
  onOpen: (index: number, source: string) => void;
}) {
  const { nodeRef, near } = useNearViewport(props.root);
  const { src, failed: sourceFailed } = useArtifactImageSource(
    props.artifact,
    props.client,
    props.resource,
    near,
  );
  const [loadedSrc, setLoadedSrc] = useState<string>();
  const [brokenSrc, setBrokenSrc] = useState<string>();
  const failed =
    sourceFailed || (src !== undefined && brokenSrc === src);
  const loaded = src !== undefined && loadedSrc === src;

  if (failed) {
    return (
      <span
        ref={nodeRef}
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
      ref={nodeRef}
      className="artifact-thumb"
      type="button"
      disabled={!src}
      aria-busy={loaded ? undefined : true}
      title={props.artifact.displayPath}
      aria-label={
        src
          ? `Open ${props.artifact.name}, read ${relativeTime(props.artifact.at)} ago`
          : `Loading ${props.artifact.name}`
      }
      onClick={() => {
        if (src) props.onOpen(props.index, src);
      }}
    >
      <span className="artifact-thumb-frame">
        {src ? (
          <img
            className={loaded ? "is-loaded" : undefined}
            src={src}
            alt=""
            loading="lazy"
            decoding="async"
            onLoad={() => setLoadedSrc(src)}
            onError={() => setBrokenSrc(src)}
          />
        ) : null}
        {loaded ? null : (
          <span className="artifact-thumb-skeleton" aria-hidden="true">
            <Icon name="image" size={16} />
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

export interface SessionArtifactsContentProps {
  artifacts: SessionArtifacts;
  client: HubClient;
  resource: ResourceContext;
  loading?: boolean;
  onLocate: (artifact: SessionArtifact) => void;
}

export const SessionArtifactsContent = memo(function SessionArtifactsContent(
  props: SessionArtifactsContentProps,
) {
  const { artifacts } = props;
  const [filter, setFilter] = useState<Filter>("all");
  const [query, setQuery] = useState("");
  const [imageLimit, setImageLimit] = useState(IMAGE_PAGE);
  const [fileLimit, setFileLimit] = useState(FILE_PAGE);
  const [previewId, setPreviewId] = useState<string>();
  const searchRef = useRef<HTMLInputElement | null>(null);
  const bodyRef = useRef<HTMLDivElement | null>(null);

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
  const showingAllTab = filter === "all" && !trimmedQuery;
  const remainingImages = matchingImages.length - visibleImages.length;
  const remainingFiles = matchingFiles.length - visibleFiles.length;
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

  const statusParts = [
    matchingImages.length > 0
      ? `${visibleImages.length} of ${matchingImages.length} images`
      : null,
    matchingFiles.length > 0
      ? `${visibleFiles.length} of ${matchingFiles.length} files`
      : null,
  ].filter((part): part is string => Boolean(part));
  const statusText = trimmedQuery
    ? statusParts.length > 0
      ? `Showing ${statusParts.join(" and ")} matching “${trimmedQuery}”.`
      : `0 artifacts matching “${trimmedQuery}”.`
    : statusParts.length > 0
      ? `Showing ${statusParts.join(" and ")}.`
      : "No artifacts.";

  const sections: ReactElement[] = [];
  if (showImages && visibleImages.length > 0) {
    const truncated = matchingImages.length > visibleImages.length;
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
          {truncated && showingAllTab ? (
            <button
              className="artifact-section-action"
              type="button"
              onClick={() => changeFilter("images")}
            >
              View all {matchingImages.length}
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
              root={bodyRef}
              onOpen={openImageAt}
            />
          ))}
        </div>
        {truncated && !showingAllTab ? (
          <div className="artifact-section-more">
            <button
              className="btn small artifact-show-more"
              type="button"
              onClick={() => setImageLimit((current) => current + IMAGE_PAGE)}
            >
              Show {Math.min(IMAGE_PAGE, remainingImages)} more
              <span className="sr-only"> images</span>
            </button>
          </div>
        ) : null}
      </section>,
    );
  }
  if (showFiles && visibleFiles.length > 0) {
    const truncated = matchingFiles.length > visibleFiles.length;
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
          {truncated && showingAllTab ? (
            <button
              className="artifact-section-action"
              type="button"
              onClick={() => changeFilter("files")}
            >
              View all {matchingFiles.length}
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
        {truncated && !showingAllTab ? (
          <div className="artifact-section-more">
            <button
              className="btn small artifact-show-more"
              type="button"
              onClick={() => setFileLimit((current) => current + FILE_PAGE)}
            >
              Show {Math.min(FILE_PAGE, remainingFiles)} more
              <span className="sr-only"> files</span>
            </button>
          </div>
        ) : null}
      </section>,
    );
  }

  return (
    <>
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
            onKeyDown={(event) => {
              if (event.key !== "Escape" || !query) return;
              event.preventDefault();
              event.stopPropagation();
              changeQuery("");
            }}
          />
        </label>
      </div>
      <div className="session-artifacts-body" ref={bodyRef}>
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
