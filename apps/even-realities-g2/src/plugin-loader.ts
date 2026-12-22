/**
 * Integration with the Even G2 Plugin Loader
 * (https://github.com/takashicompany/plugin-loader).
 *
 * The loader opens the target with a top-level `location.assign()` and appends
 * `?even_loader=1`. The target keeps running in the same host plugin session,
 * so the loader's page containers are still present: the first paint must use
 * `rebuildPageContainer`, not a second `createStartUpPageContainer`.
 *
 * The loader also injects a shim when the target is served through its proxy or
 * Vite plugin. The shim uses the same session flag and rewrites
 * `shutDownPageContainer` to `history.back()`. We implement the same contract
 * natively so a hub-hosted build works when the loader points at the hub
 * directly, with or without the shim.
 */
export const LOADER_PARAM = "even_loader";
export const LOADER_SESSION_FLAG = "even_loader_opened_from_loader";
export const LOADER_PROXY_FLAG = "__EVEN_LOADER_FROM_PROXY";

export interface LoaderContext {
  /** Opened from the loader; the host page already exists, so paint with rebuild. */
  viaLoader: boolean;
  /** Root Back returns to the loader when the loader (or its proxy shim) is present. */
  active: boolean;
  /** Current URL with the one-shot loader parameter removed, when it was present. */
  cleanedHref?: string;
}

export function loaderContext(input: {
  href: string;
  storedFlag?: string | null;
  proxyFlag?: boolean;
}): LoaderContext {
  let fromParam = false;
  let cleanedHref: string | undefined;
  try {
    const url = new URL(input.href);
    fromParam = url.searchParams.get(LOADER_PARAM) === "1";
    if (fromParam) {
      url.searchParams.delete(LOADER_PARAM);
      cleanedHref = url.toString();
    }
  } catch {
    fromParam = input.href.includes(`${LOADER_PARAM}=1`);
  }
  const viaLoader = fromParam || input.storedFlag === "1";
  const active = viaLoader || Boolean(input.proxyFlag);
  return {
    viaLoader,
    active,
    ...(cleanedHref ? { cleanedHref } : {}),
  };
}

/**
 * What double-tapping Back on the root screen should do.
 *
 * A loader launch has the loader page one entry back in history, so returning
 * to it is a back navigation. In a normal Even Hub launch the root Back must
 * open the system exit confirmation (`shutDownPageContainer(1)`), which is a
 * QA requirement. A stale flag without an entry behind us also falls back to
 * the dialog instead of leaving the app stuck.
 */
export function rootBackAction(input: {
  loaderActive: boolean;
  historyLength: number;
}): "loader" | "shutdown" {
  return input.loaderActive && input.historyLength > 1 ? "loader" : "shutdown";
}
