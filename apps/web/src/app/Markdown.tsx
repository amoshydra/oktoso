import {
  useEffect,
  useMemo,
  useRef,
  useSyncExternalStore,
} from "react";
import type { HubClient } from "@amoshydra/oktoso-client";
import { copyTextToClipboard } from "./clipboard";
import { downloadAttachment, saveBlob } from "./download";
import { highlightCodeBlocks } from "./highlight";
import { renderMarkdown, splitMarkdownBlocks } from "./markdown";
import { formatBytes, lineCount } from "./payload";
import { openPayload } from "./payload-store";
import {
  getMermaidTheme,
  renderMermaidIn,
  subscribeMermaidTheme,
} from "./mermaid";
import { previewableFilePath, type ResourceContext } from "./urls";
import { resolveFileMentionPath } from "./file-resolution";
import { openViewer } from "./viewer-store";

const codeCopyTimers = new WeakMap<HTMLButtonElement, number>();
const RENDER_CACHE_LIMIT = 400;

const PAYLOAD_EXTENSIONS: Record<string, string> = {
  ts: "ts",
  tsx: "tsx",
  js: "js",
  jsx: "jsx",
  json: "json",
  sh: "sh",
  bash: "sh",
  py: "py",
  go: "go",
  rust: "rs",
  sql: "sql",
  yaml: "yaml",
  yml: "yaml",
  html: "html",
  css: "css",
};

function stubPayload(stub: HTMLElement, source: string): string {
  const start = Number(stub.dataset.payloadStart ?? 0);
  const end = Number(stub.dataset.payloadEnd ?? 0);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return "";
  return source.slice(start, end);
}

function decodeBase64(value: string): ArrayBuffer {
  const binary = atob(value.replace(/\s+/g, ""));
  const bytes = new Uint8Array(binary.length);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  return bytes.buffer;
}

function payloadDownload(
  stub: HTMLElement,
  payload: string,
): { blob: Blob; name: string } {
  const kind = stub.dataset.payloadKind;
  if (kind === "base64") {
    try {
      return {
        blob: new Blob([decodeBase64(payload)]),
        name: "payload.bin",
      };
    } catch {
      return {
        blob: new Blob([payload], { type: "text/plain" }),
        name: "payload.txt",
      };
    }
  }
  if (kind === "image") {
    const comma = payload.indexOf(",");
    const mime = stub.dataset.payloadMime || "application/octet-stream";
    const extension = mime.split("/")[1]?.split("+")[0] ?? "bin";
    try {
      return {
        blob: new Blob([decodeBase64(payload.slice(comma + 1))], { type: mime }),
        name: `payload.${extension}`,
      };
    } catch {
      return {
        blob: new Blob([payload], { type: "text/plain" }),
        name: "payload.txt",
      };
    }
  }
  const language = stub.dataset.payloadLanguage?.toLowerCase() ?? "";
  return {
    blob: new Blob([payload], { type: "text/plain" }),
    name: `payload.${PAYLOAD_EXTENSIONS[language] ?? "txt"}`,
  };
}

function dropEmptyMediaToggle(node: Element): void {
  const figure = node.closest<HTMLElement>(".output-media");
  if (!figure || figure.querySelector("img, video, audio")) return;
  const block = figure.closest(".output-block");
  const toggle = block?.querySelector<HTMLButtonElement>("[data-media-toggle]");
  if (toggle) toggle.hidden = true;
}

function replaceUnavailableMedia(element: HTMLElement): void {
  if (!element.isConnected) return;
  if (element.tagName === "SOURCE") {
    const parent = element.parentElement;
    element.remove();
    if (
      parent?.tagName === "VIDEO" &&
      !parent.querySelector("source") &&
      !parent.getAttribute("src")
    ) {
      replaceUnavailableMedia(parent as HTMLElement);
    }
    return;
  }
  const fallback = document.createElement("span");
  fallback.className = "media-missing";
  fallback.textContent = "Media unavailable";
  element.replaceWith(fallback);
  dropEmptyMediaToggle(fallback);
}

export function Markdown(props: {
  text: string;
  client: HubClient;
  resource: ResourceContext;
  headingOffset?: number;
  onPreviewFile?: (path: string) => void;
}) {
  const blocks = useMemo(
    () => splitMarkdownBlocks(props.text) ?? [props.text],
    [props.text],
  );
  const renderCache = useRef<Map<string, string>>(new Map());
  const resource = props.resource;
  const rendered = useMemo(() => {
    const cacheKeyPrefix = [
      props.headingOffset ?? 0,
      resource.baseUrl ?? "",
      resource.providerID ?? "",
      resource.providerType ?? "",
      resource.directory ?? "",
      resource.sessionRef ?? "",
      resource.fileRead === true ? "1" : "0",
      (resource.previewRoots ?? []).join("\u0001"),
      (resource.artifactPaths ?? []).join("\u0001"),
    ].join("\u0000");
    const cache = renderCache.current;
    return blocks.map((block) => {
      const key = `${cacheKeyPrefix}\u0000${block}`;
      let html = cache.get(key);
      if (html === undefined) {
        html = renderMarkdown(block, resource, {
          headingOffset: props.headingOffset,
        });
        cache.set(key, html);
        while (cache.size > RENDER_CACHE_LIMIT) {
          const oldest = cache.keys().next().value;
          if (oldest === undefined) break;
          cache.delete(oldest);
        }
      }
      return html;
    });
  }, [
    blocks,
    props.headingOffset,
    resource.baseUrl,
    resource.providerID,
    resource.providerType,
    resource.directory,
    resource.sessionRef,
    resource.fileRead,
    // File links only become previewable once the roots and artifacts
    // arrive, so a late list must re-render the markup.
    resource.previewRoots,
    resource.artifactPaths,
  ]);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const providerID = props.resource.providerID;
  const theme = useSyncExternalStore(
    subscribeMermaidTheme,
    getMermaidTheme,
    () => "dark" as const,
  );

  const openImage = (image: HTMLImageElement) => {
    if (!image.complete || image.naturalWidth === 0) return;
    const source = image.currentSrc || image.src;
    if (!source) return;
    openViewer({
      kind: "image",
      title: image.alt?.trim() || "Image",
      src: source,
      alt: image.alt,
    });
  };

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let cancelled = false;
    // Wait for a pause in streaming before parsing diagrams; an incomplete
    // fence fails and would otherwise re-render on every delta.
    const timer = window.setTimeout(() => {
      void renderMermaidIn(container, { cancelled: () => cancelled });
    }, 250);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [rendered, theme]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    let cancelled = false;
    // A fence that is still streaming should stay plain until it settles.
    const timer = window.setTimeout(() => {
      void highlightCodeBlocks(container, () => cancelled);
    }, 200);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [rendered]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;
    const scrollers = Array.from(
      container.querySelectorAll<HTMLElement>(".table-block .table-scroll"),
    );
    if (scrollers.length === 0) return;
    const update = () => {
      for (const scroller of scrollers) {
        if (!scroller.isConnected) continue;
        const block = scroller.closest<HTMLElement>(".table-block");
        if (!block) continue;
        if (scroller.scrollWidth > scroller.clientWidth + 4) {
          block.dataset.overflow = "true";
        } else {
          delete block.dataset.overflow;
        }
      }
    };
    update();
    if (typeof ResizeObserver === "undefined") {
      window.addEventListener("resize", update);
      return () => window.removeEventListener("resize", update);
    }
    const observer = new ResizeObserver(update);
    for (const scroller of scrollers) observer.observe(scroller);
    return () => observer.disconnect();
  }, [rendered]);

  useEffect(() => {
    const container = containerRef.current;
    const sessionRef = props.resource.sessionRef;
    if (!container || !sessionRef) return;
    let cancelled = false;
    // Media elements cannot send the hub token: swap the session path for a
    // short-lived ticket URL that the preview route serves with ranges.
    const elements = Array.from(
      container.querySelectorAll<HTMLElement>("[data-preview-path]"),
    );
    for (const element of elements) {
      const path = element.getAttribute("data-preview-path");
      if (!path || element.getAttribute("src")) continue;
      element.addEventListener(
        "error",
        () => {
          if (!cancelled) replaceUnavailableMedia(element);
        },
        { once: true },
      );
      const setSource = async () => {
        const resolved = await resolveFileMentionPath(
          props.client,
          sessionRef,
          path,
          { directory: props.resource.directory },
        );
        if (cancelled || !element.isConnected) return;
        const ticket = await props.client.previewTicket(sessionRef, resolved);
        if (cancelled || !element.isConnected) return;
        element.setAttribute("src", ticket.url);
      };
      void setSource().catch(() => {
        if (!cancelled) replaceUnavailableMedia(element);
      });
    }
    return () => {
      cancelled = true;
    };
  }, [rendered, props.client, props.resource.directory, props.resource.sessionRef]);

  useEffect(() => {
    const container = containerRef.current;
    const sessionRef = props.resource.sessionRef;
    if (!container || !sessionRef) return;
    let cancelled = false;
    const created: string[] = [];
    const images = Array.from(
      container.querySelectorAll<HTMLImageElement>("img[data-session-path]"),
    );
    for (const image of images) {
      const path = image.dataset.sessionPath;
      if (!path) continue;
      const loadImage = async () => {
        const resolved = await resolveFileMentionPath(
          props.client,
          sessionRef,
          path,
          { directory: props.resource.directory },
        );
        return props.client.sessionFile(sessionRef, resolved);
      };
      void loadImage()
        .then((blob) => {
          if (cancelled) return;
          const url = URL.createObjectURL(blob);
          created.push(url);
          image.src = url;
          image.removeAttribute("data-session-path");
        })
        .catch(() => {
          if (cancelled) return;
          const fallback = document.createElement("span");
          fallback.className = "message-image-missing";
          fallback.textContent = image.alt?.trim() || "Image unavailable";
          image.replaceWith(fallback);
          dropEmptyMediaToggle(fallback);
        });
    }
    return () => {
      cancelled = true;
      for (const url of created) URL.revokeObjectURL(url);
    };
  }, [rendered, props.client, props.resource.directory, props.resource.sessionRef]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container || !providerID) return;
    let cancelled = false;
    const created: string[] = [];
    const images = Array.from(
      container.querySelectorAll<HTMLImageElement>("img[data-attachment-url]"),
    );

    for (const image of images) {
      const target = image.dataset.attachmentUrl;
      if (!target) continue;
      void props.client
        .attachment(providerID, target)
        .then((blob) => {
          if (cancelled) return;
          const url = URL.createObjectURL(blob);
          created.push(url);
          image.addEventListener(
            "error",
            () => {
              if (cancelled) return;
              const fallback = document.createElement("span");
              fallback.className = "message-image-missing";
              fallback.textContent = image.alt?.trim() || "Image unavailable";
              image.replaceWith(fallback);
            },
            { once: true },
          );
          image.src = url;
          image.removeAttribute("data-attachment-url");
        })
        .catch(() => {
          if (cancelled) return;
          const fallback = document.createElement("span");
          fallback.className = "message-image-missing";
          fallback.textContent = image.alt?.trim() || "Image unavailable";
          image.replaceWith(fallback);
        });
    }

    return () => {
      cancelled = true;
      for (const url of created) URL.revokeObjectURL(url);
    };
  }, [rendered, props.client, providerID]);

  return (
    <div
      className="message-markdown"
      ref={containerRef}
      onClick={(event) => {
        const diagramExpand = (event.target as HTMLElement).closest(
          "button[data-mermaid-expand]",
        );
        if (diagramExpand instanceof HTMLButtonElement) {
          event.preventDefault();
          const block = diagramExpand.closest(".mermaid-block");
          const svg =
            block?.querySelector<HTMLElement>(".mermaid-diagram")?.innerHTML
              .trim() ?? "";
          if (svg) {
            openViewer({ kind: "diagram", title: "Mermaid diagram", svg });
          }
          return;
        }

        const tableExpand = (event.target as HTMLElement).closest(
          "button[data-table-expand]",
        );
        if (tableExpand instanceof HTMLButtonElement) {
          event.preventDefault();
          const table = tableExpand
            .closest(".table-block")
            ?.querySelector("table");
          if (table) {
            openViewer({ kind: "table", title: "Table", html: table.outerHTML });
          }
          return;
        }

        const diagram = (event.target as HTMLElement).closest(
          ".mermaid-diagram",
        );
        if (diagram) {
          const svg = diagram.querySelector("svg")?.outerHTML ?? "";
          if (svg) {
            event.preventDefault();
            openViewer({ kind: "diagram", title: "Mermaid diagram", svg });
          }
          return;
        }

        const image = (event.target as HTMLElement).closest(
          "img.media-openable",
        );
        if (image instanceof HTMLImageElement) {
          event.preventDefault();
          openImage(image);
          return;
        }

        const mediaToggle = (event.target as HTMLElement).closest(
          "button[data-media-toggle]",
        );
        if (mediaToggle instanceof HTMLButtonElement) {
          event.preventDefault();
          const block = mediaToggle.closest(".output-block");
          const figure = block?.querySelector<HTMLElement>(".output-media");
          if (figure) {
            const hidden = figure.hidden;
            figure.hidden = !hidden;
            mediaToggle.textContent = hidden ? "Hide media" : "Show media";
          }
          return;
        }

        const payloadCopy = (event.target as HTMLElement).closest(
          "button[data-payload-copy]",
        );
        if (payloadCopy instanceof HTMLButtonElement) {
          event.preventDefault();
          const stub = payloadCopy.closest<HTMLElement>(".payload-stub");
          if (!stub) return;
          const status = stub.querySelector<HTMLElement>("[data-payload-status]");
          void copyTextToClipboard(stubPayload(stub, props.text)).then((copied) => {
            payloadCopy.textContent = copied ? "Copied" : "Copy failed";
            if (status) {
              status.textContent = copied
                ? "Payload copied to clipboard"
                : "Could not copy the payload";
            }
            window.setTimeout(() => {
              payloadCopy.textContent = "Copy raw";
              if (status) status.textContent = "";
            }, 2_000);
          });
          return;
        }

        const payloadDownloadButton = (event.target as HTMLElement).closest(
          "button[data-payload-download]",
        );
        if (payloadDownloadButton instanceof HTMLButtonElement) {
          event.preventDefault();
          const stub = payloadDownloadButton.closest<HTMLElement>(".payload-stub");
          if (!stub) return;
          const payload = stubPayload(stub, props.text);
          const file = payloadDownload(stub, payload);
          saveBlob(file.blob, file.name);
          return;
        }

        const payloadOpen = (event.target as HTMLElement).closest(
          "button[data-payload-open]",
        );
        if (payloadOpen instanceof HTMLButtonElement) {
          event.preventDefault();
          const stub = payloadOpen.closest<HTMLElement>(".payload-stub");
          if (!stub) return;
          const payload = stubPayload(stub, props.text);
          openPayload({
            title: stub.dataset.payloadTitle || "Payload",
            meta: `${formatBytes(Number(stub.dataset.payloadBytes ?? payload.length))} · ${lineCount(
              payload.replace(/\n$/, ""),
            ).toLocaleString()} lines`,
            text: payload,
            language: stub.dataset.payloadLanguage || undefined,
          });
          return;
        }

        const payloadPreview = (event.target as HTMLElement).closest(
          "button[data-payload-preview]",
        );
        if (payloadPreview instanceof HTMLButtonElement) {
          event.preventDefault();
          const stub = payloadPreview.closest<HTMLElement>(".payload-stub");
          if (!stub) return;
          const payload = stubPayload(stub, props.text);
          openViewer({
            kind: "image",
            title: stub.dataset.payloadTitle || "Image",
            src: payload,
            alt: stub.dataset.payloadTitle || "Image",
          });
          return;
        }

        const copyButton = (event.target as HTMLElement).closest(
          "button[data-code-copy]",
        );
        if (copyButton instanceof HTMLButtonElement) {
          event.preventDefault();
          const block = copyButton.closest(".code-block, .output-block");
          const code = block?.querySelector("pre code");
          if (!code) return;
          const previous = codeCopyTimers.get(copyButton);
          if (previous) window.clearTimeout(previous);
          const status = block?.querySelector("[data-code-status]");
          const rawMessage = block?.querySelector("[data-copy-whole-message]");
          const text = rawMessage ? props.text.trim() : (code.textContent ?? "");
          void copyTextToClipboard(text).then((copied) => {
            if (!copyButton.isConnected) return;
            copyButton.textContent = copied ? "Copied" : "Copy failed";
            copyButton.dataset.copied = copied ? "true" : "false";
            if (status instanceof HTMLElement) {
              status.textContent = copied ? "Copied to clipboard" : "Copy failed";
            }
            const timer = window.setTimeout(() => {
              if (!copyButton.isConnected) return;
              copyButton.textContent = copyButton.dataset.copyLabel ?? "Copy";
              delete copyButton.dataset.copied;
              if (status instanceof HTMLElement) status.textContent = "";
            }, 2_000);
            codeCopyTimers.set(copyButton, timer);
          });
          return;
        }

        const sessionAnchor = (event.target as HTMLElement).closest(
          "a[data-session-path]",
        );
        if (sessionAnchor instanceof HTMLAnchorElement) {
          const path = sessionAnchor.dataset.sessionPath;
          const sessionRef = props.resource.sessionRef;
          if (!path || !sessionRef) return;
          // Previewable session links open the same sheet as file mentions.
          // Links without a preview kind keep the download fallback.
          const previewPath = props.onPreviewFile
            ? previewableFilePath(
                path,
                props.resource.directory,
                props.resource.previewRoots,
                props.resource.artifactPaths,
              )
            : undefined;
          if (
            previewPath &&
            (event.button !== 0 ||
              event.metaKey ||
              event.ctrlKey ||
              event.shiftKey ||
              event.altKey)
          ) {
            // Let the browser follow the real href in a new tab or window.
            return;
          }
          event.preventDefault();
          if (previewPath) {
            props.onPreviewFile?.(previewPath);
            return;
          }
          void props.client
            .sessionFile(sessionRef, path)
            .then((blob) =>
              saveBlob(
                blob,
                sessionAnchor.dataset.sessionName ?? "file",
              ),
            )
            .catch(() => undefined);
          return;
        }

        const mention = (event.target as HTMLElement).closest(
          "a[data-file-path]",
        );
        if (mention instanceof HTMLAnchorElement) {
          if (
            event.button !== 0 ||
            event.metaKey ||
            event.ctrlKey ||
            event.shiftKey ||
            event.altKey
          ) {
            // Native anchor behavior opens the preview deep link in a new tab.
            return;
          }
          event.preventDefault();
          const path = mention.dataset.filePath;
          if (path) props.onPreviewFile?.(path);
          return;
        }

        const anchor = (event.target as HTMLElement).closest(
          "a[data-attachment-url]",
        );
        if (!(anchor instanceof HTMLAnchorElement)) return;
        const target = anchor.dataset.attachmentUrl;
        if (!target || !providerID) return;
        event.preventDefault();
        void downloadAttachment(
          props.client,
          providerID,
          target,
          anchor.dataset.attachmentName ?? "attachment",
        ).catch(() => {
          const href = anchor.getAttribute("href");
          if (href) window.open(href, "_blank", "noopener,noreferrer");
        });
      }}
      onKeyDown={(event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        const image = (event.target as HTMLElement).closest(
          "img.media-openable",
        );
        if (!(image instanceof HTMLImageElement)) return;
        event.preventDefault();
        openImage(image);
      }}
    >
      {rendered.map((block, index) => (
        <div
          key={index}
          className="markdown-block"
          dangerouslySetInnerHTML={{ __html: block }}
        />
      ))}
    </div>
  );
}
