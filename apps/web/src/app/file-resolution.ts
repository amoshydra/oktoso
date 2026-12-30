import type { FileResolution } from "@amoshydra/oktoso-contracts";
import type { HubClient } from "@amoshydra/oktoso-client";

const CACHE_TTL_MS = 30_000;
const MAX_CACHE_ENTRIES = 100;

interface CacheEntry {
  at: number;
  resolution: FileResolution;
}

const cacheByClient = new WeakMap<HubClient, Map<string, CacheEntry>>();
const inFlightByClient = new WeakMap<
  HubClient,
  Map<string, Promise<FileResolution>>
>();

function cacheFor(client: HubClient): Map<string, CacheEntry> {
  let cache = cacheByClient.get(client);
  if (!cache) {
    cache = new Map();
    cacheByClient.set(client, cache);
  }
  return cache;
}

function inFlightFor(client: HubClient): Map<string, Promise<FileResolution>> {
  let map = inFlightByClient.get(client);
  if (!map) {
    map = new Map();
    inFlightByClient.set(client, map);
  }
  return map;
}

function cacheKey(
  ref: string,
  directory: string | undefined,
  path: string,
  filter: string | undefined,
): string {
  return `${ref}\0${directory ?? ""}\0${path}\0${filter ?? ""}`;
}

/**
 * Resolve a short file mention with a per-tab cache and in-flight dedupe.
 *
 * The cache key includes the session directory so moving a session invalidates
 * prior candidates without any explicit reset. Repeated clicks on the same
 * mention within the TTL reuse the result.
 */
export async function resolveFileMention(
  client: HubClient,
  ref: string,
  path: string,
  options: { directory?: string; filter?: string } = {},
): Promise<FileResolution> {
  if (path.startsWith("/")) {
    return { status: "resolved", path, source: "search" };
  }
  const filter = options.filter?.trim() || undefined;
  const key = cacheKey(ref, options.directory, path, filter);
  const cache = cacheFor(client);
  const cached = cache.get(key);
  if (cached && Date.now() - cached.at < CACHE_TTL_MS) {
    return cached.resolution;
  }
  if (cached) cache.delete(key);

  const inFlight = inFlightFor(client);
  const active = inFlight.get(key);
  if (active) return active;

  const request = client
    .resolveSessionFile(ref, path, filter ? { filter } : {})
    .then((resolution) => {
      cache.set(key, { at: Date.now(), resolution });
      while (cache.size > MAX_CACHE_ENTRIES) {
        const oldest = cache.keys().next().value;
        if (oldest === undefined) break;
        cache.delete(oldest);
      }
      return resolution;
    })
    .finally(() => {
      if (inFlight.get(key) === request) inFlight.delete(key);
    });
  inFlight.set(key, request);
  return request;
}

/** Resolve when possible; otherwise keep the original path for legacy fallback. */
export async function resolveFileMentionPath(
  client: HubClient,
  ref: string,
  path: string,
  options: { directory?: string; filter?: string } = {},
): Promise<string> {
  if (!ref || !path || path.startsWith("/")) return path;
  try {
    const resolution = await resolveFileMention(client, ref, path, options);
    return resolution.status === "resolved" ? resolution.path : path;
  } catch {
    return path;
  }
}
