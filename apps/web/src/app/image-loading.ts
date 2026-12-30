import {
  useCallback,
  useEffect,
  useMemo,
  useState,
  type RefObject,
} from "react";
import type { HubClient } from "@amoshydra/oktoso-client";
import { resolveSessionResource, type ResourceContext } from "./urls";
import { resolveFileMentionPath } from "./file-resolution";

const IMAGE_NEAR_MARGIN = "160px 0px";
const IMAGE_FETCH_CONCURRENCY = 4;
const MAX_CACHED_SOURCES = 96;
const sourceCache = new Map<string, { src: string; used: number }>();
let sourceClock = 0;

function cachedSource(key: string): string | undefined {
  const entry = sourceCache.get(key);
  if (!entry) return undefined;
  entry.used = ++sourceClock;
  return entry.src;
}

function storeSource(key: string, blob: Blob): string {
  const existing = sourceCache.get(key);
  if (existing) {
    existing.used = ++sourceClock;
    return existing.src;
  }
  const src = URL.createObjectURL(blob);
  sourceCache.set(key, { src, used: ++sourceClock });
  while (sourceCache.size > MAX_CACHED_SOURCES) {
    const oldest = [...sourceCache.entries()].sort(
      (left, right) => left[1].used - right[1].used,
    )[0];
    if (!oldest) break;
    sourceCache.delete(oldest[0]);
    URL.revokeObjectURL(oldest[1].src);
  }
  return src;
}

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

/**
 * Share the browser's fetch slots between the Artifacts panel and activity
 * thumbnails so many images never fire all at once.
 */
export function enqueueImageFetch(run: () => Promise<void>): () => void {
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

/**
 * Reveal an image only as it approaches the scrolling viewport.
 *
 * Pass the panel scroller when one is available; omitted, the hook discovers
 * the nearest `.chat-panel` or falls back to the window viewport.
 */
export function useNearViewport(root?: RefObject<HTMLElement | null>): {
  nodeRef: (node: HTMLElement | null) => void;
  near: boolean;
} {
  const [node, setNode] = useState<HTMLElement | null>(null);
  const [near, setNear] = useState(false);
  const nodeRef = useCallback(
    (next: HTMLElement | null) => setNode(next),
    [],
  );
  const explicitRoot = root?.current ?? null;
  useEffect(() => {
    if (near || !node) return;
    if (typeof IntersectionObserver === "undefined") {
      setNear(true);
      return;
    }
    const rootElement =
      explicitRoot ?? node.closest<HTMLElement>(".chat-panel") ?? null;
    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries.some((entry) => entry.isIntersecting)) return;
        setNear(true);
        observer.disconnect();
      },
      { root: rootElement, rootMargin: IMAGE_NEAR_MARGIN },
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [explicitRoot, near, node, root]);
  return { nodeRef, near };
}

const pendingProxyLoads = new Map<string, Promise<string>>();

/**
 * Load a resolved provider attachment or media URL into a displayable source.
 * Shares the image cache and fetch budget with lazy thumbnails.
 */
export function loadProxyImageSource(
  url: string,
  client: HubClient,
  providerID?: string,
): Promise<string> {
  const isMedia = url.startsWith("/api/v1/media/");
  if (!isMedia && !providerID) {
    return Promise.reject(new Error("No provider for this image."));
  }
  const cacheKey = isMedia ? `media:${url}` : `attachment:${providerID}:${url}`;
  const cached = cachedSource(cacheKey);
  if (cached) return Promise.resolve(cached);
  const pending = pendingProxyLoads.get(cacheKey);
  if (pending) return pending;
  const request = new Promise<string>((resolvePromise, rejectPromise) => {
    enqueueImageFetch(async () => {
      try {
        const blob = isMedia
          ? await client.media(url)
          : await client.attachment(providerID!, url);
        resolvePromise(storeSource(cacheKey, blob));
      } catch (error) {
        rejectPromise(error);
      }
    });
  });
  pendingProxyLoads.set(cacheKey, request);
  void request
    .finally(() => {
      if (pendingProxyLoads.get(cacheKey) === request) {
        pendingProxyLoads.delete(cacheKey);
      }
    })
    .catch(() => undefined);
  return request;
}

/**
 * Resolve an image URL to a displayable source once its tile is near view.
 *
 * Direct/data URLs become the `<img>` source; provider attachments and
 * session files fetch a blob through the shared concurrency queue.
 */
export function useLazyImageSource(
  url: string | undefined,
  client: HubClient | undefined,
  resource: ResourceContext,
  enabled: boolean,
): { src?: string; failed?: boolean } {
  const resolved = useMemo(
    () =>
      url
        ? resolveSessionResource(url, resource, "image")
        : { attachment: false },
    [resource, url],
  );
  const direct = resolved.attachment ? undefined : resolved.url;
  const [state, setState] = useState<{ src?: string; failed?: boolean }>({});

  useEffect(() => {
    if (!enabled) return;
    if (!url) {
      setState({ failed: true });
      return;
    }
    if (direct) {
      setState({ src: direct });
      return;
    }
    if (!resolved.attachment || !client) {
      setState({ failed: true });
      return;
    }
    const sessionPath =
      resolved.sessionPath && resource.sessionRef
        ? resolved.sessionPath
        : undefined;
    const mediaURL = resolved.media ? resolved.url : undefined;
    const cacheKey = mediaURL
      ? `media:${mediaURL}`
      : sessionPath
        ? `session:${resource.sessionRef}:${sessionPath}`
        : resource.providerID
          ? `attachment:${resource.providerID}:${resolved.url ?? url}`
          : undefined;
    if (cacheKey) {
      const cached = cachedSource(cacheKey);
      if (cached) {
        setState({ src: cached });
        return;
      }
    }
    let cancelled = false;
    setState({});
    const cancelQueued = enqueueImageFetch(async () => {
      if (cancelled) return;
      try {
        let blob: Blob;
        if (mediaURL) {
          blob = await client.media(mediaURL);
        } else if (sessionPath && resource.sessionRef) {
          const resolvedPath = await resolveFileMentionPath(
            client,
            resource.sessionRef,
            sessionPath,
            { directory: resource.directory },
          );
          blob = await client.sessionFile(resource.sessionRef, resolvedPath);
        } else if (resource.providerID) {
          blob = await client.attachment(
            resource.providerID,
            resolved.url ?? url,
          );
        } else {
          throw new Error("No provider for this image.");
        }
        if (cancelled) return;
        const src = cacheKey ? storeSource(cacheKey, blob) : URL.createObjectURL(blob);
        setState({ src });
      } catch {
        if (!cancelled) setState({ failed: true });
      }
    });
    return () => {
      cancelled = true;
      cancelQueued();
    };
  }, [
    client,
    direct,
    enabled,
    resolved.attachment,
    resolved.media,
    resolved.sessionPath,
    resolved.url,
    resource.directory,
    resource.providerID,
    resource.sessionRef,
    url,
  ]);

  return state;
}
