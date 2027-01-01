import type { SessionStatus } from "@amoshydra/oktoso-contracts";

export type SearchStatus = SessionStatus | "all";
export type SearchScope = "sessions" | "messages";
export type InspectorTab = "details" | "artifacts";

export type SettingsSection =
  | "general"
  | "assistant"
  | "notifications"
  | "automation"
  | "data";

const SETTINGS_SECTIONS: readonly SettingsSection[] = [
  "general",
  "assistant",
  "notifications",
  "automation",
  "data",
];

export type Route =
  | { name: "foundation" }
  | { name: "inbox"; filter: string }
  | { name: "sessions"; newSession?: boolean }
  | { name: "chat";
      ref: string;
      /** Right-slot Inspector tab; absent when the Inspector is closed. */
      inspector?: InspectorTab;
      preview?: string;
      attention?: string;
      /** Focus this message in the transcript, e.g. from search or the assistant. */
      message?: string;
    }
  | {
      name: "file";
      ref: string;
      path: string;
    }
  | {
      name: "search";
      query: string;
      provider: string;
      status: SearchStatus;
      scope: SearchScope;
    }
  | {
      name: "providers";
      editor?: { mode: "add" } | { mode: "edit"; id: string };
    }
  | { name: "settings"; section?: SettingsSection }
  | { name: "login"; next?: string };

export const DEFAULT_ROUTE: Route = { name: "foundation" };

const SESSION_STATUSES: readonly SessionStatus[] = [
  "running",
  "idle",
  "error",
  "offline",
];

function decodeSegment(value: string): string | undefined {
  try {
    return decodeURIComponent(value);
  } catch {
    return undefined;
  }
}

function searchStatus(value: string | null): SearchStatus {
  return value && (SESSION_STATUSES as readonly string[]).includes(value)
    ? (value as SessionStatus)
    : "all";
}

function settingsSection(value: string | null): SettingsSection | undefined {
  return value &&
    (SETTINGS_SECTIONS as readonly string[]).includes(value)
    ? (value as SettingsSection)
    : undefined;
}

export function parseRoute(pathname: string, search = ""): Route | null {
  const segments = pathname.split("/").filter(Boolean);
  const params = new URLSearchParams(search);

  if (segments.length === 0) return { name: "foundation" };

  const [head, ...rest] = segments;
  switch (head) {
    case "foundation":
      return rest.length === 0 ? { name: "foundation" } : null;

    case "inbox":
      return rest.length === 0
        ? { name: "inbox", filter: params.get("filter") ?? "all" }
        : null;

    case "sessions": {
      if (rest.length === 0) {
        return {
          name: "sessions",
          newSession: params.get("new") === "1",
        };
      }
      if (rest.length !== 1) return null;
      const ref = decodeSegment(rest[0]!);
      if (!ref) return null;
      const requested = params.get("preview");
      const preview =
        requested &&
        requested.length <= 1024 &&
        !requested.split(/[\\/]/).includes("..")
          ? requested
          : undefined;
      const attention = params.get("attention");
      const message = params.get("message");
      const legacyDetails = params.get("details") === "1";
      const legacyArtifacts = params.get("artifacts") === "1";
      const rawInspector = params.get("inspector");
      const inspector: InspectorTab | undefined =
        rawInspector === "details" || rawInspector === "artifacts"
          ? rawInspector
          : rawInspector === "1" || rawInspector === ""
            ? params.get("tab") === "artifacts"
              ? "artifacts"
              : "details"
            : rawInspector !== null
              ? undefined
              : legacyDetails
                ? "details"
                : legacyArtifacts
                  ? "artifacts"
                  : undefined;
      return {
        name: "chat",
        ref,
        ...(inspector ? { inspector } : {}),
        ...(preview ? { preview } : {}),
        ...(attention ? { attention } : {}),
        ...(message && message.length <= 200 ? { message } : {}),
      };
    }

    case "file": {
      if (rest.length !== 0) return null;
      const ref = params.get("session");
      const path = params.get("path");
      if (
        !ref ||
        !path ||
        path.length > 1024 ||
        path.split(/[\\/]/).includes("..")
      ) {
        return null;
      }
      return { name: "file", ref, path };
    }

    case "search":
      if (rest.length !== 0) return null;
      return {
        name: "search",
        query: params.get("q") ?? "",
        provider: params.get("provider") ?? "all",
        status: searchStatus(params.get("status")),
        scope: params.get("scope") === "messages" ? "messages" : "sessions",
      };

    case "providers": {
      if (rest.length !== 0) return null;
      const add = params.get("add") === "1";
      const edit = params.get("edit");
      if (add) return { name: "providers", editor: { mode: "add" } };
      if (edit) {
        return { name: "providers", editor: { mode: "edit", id: edit } };
      }
      return { name: "providers" };
    }

    case "settings": {
      if (rest.length !== 0) return null;
      const section = settingsSection(params.get("section"));
      return {
        name: "settings",
        ...(section && section !== "general" ? { section } : {}),
      };
    }

    case "login": {
      if (rest.length !== 0) return null;
      const next = params.get("next");
      return {
        name: "login",
        ...(next && isInternalNext(next) ? { next } : {}),
      };
    }

    default:
      return null;
  }
}

export function routeHref(route: Route): string {
  switch (route.name) {
    case "foundation":
      return "/foundation";
    case "inbox": {
      const params = new URLSearchParams();
      if (route.filter !== "all") params.set("filter", route.filter);
      return withQuery("/inbox", params);
    }
    case "sessions": {
      const params = new URLSearchParams();
      if (route.newSession) params.set("new", "1");
      return withQuery("/sessions", params);
    }
    case "chat": {
      const params = new URLSearchParams();
      if (route.inspector) params.set("inspector", route.inspector);
      if (route.preview) params.set("preview", route.preview);
      if (route.attention) params.set("attention", route.attention);
      if (route.message) params.set("message", route.message);
      return withQuery(`/sessions/${encodeURIComponent(route.ref)}`, params);
    }
    case "file": {
      const params = new URLSearchParams();
      params.set("session", route.ref);
      params.set("path", route.path);
      return withQuery("/file", params);
    }
    case "search": {
      const params = new URLSearchParams();
      if (route.query) params.set("q", route.query);
      if (route.provider !== "all") params.set("provider", route.provider);
      if (route.status !== "all") params.set("status", route.status);
      if (route.scope === "messages") params.set("scope", "messages");
      return withQuery("/search", params);
    }
    case "providers": {
      const params = new URLSearchParams();
      if (route.editor?.mode === "add") params.set("add", "1");
      if (route.editor?.mode === "edit") {
        params.set("edit", route.editor.id);
      }
      return withQuery("/providers", params);
    }
    case "settings": {
      const params = new URLSearchParams();
      if (route.section && route.section !== "general") {
        params.set("section", route.section);
      }
      return withQuery("/settings", params);
    }
    case "login": {
      const params = new URLSearchParams();
      if (route.next) params.set("next", route.next);
      return withQuery("/login", params);
    }
  }
}

/**
 * Deep link to a session preview, including an unresolved short mention so a
 * new tab can run the normal resolver or open the candidate picker.
 */
export function sessionPreviewHref(ref: string, path: string): string {
  return routeHref({ name: "chat", ref, preview: path });
}

/** Deep link to the shell-free standalone file view page. */
export function fileViewHref(ref: string, path: string): string {
  return routeHref({ name: "file", ref, path });
}

function withQuery(path: string, params: URLSearchParams): string {
  const query = params.toString();
  return query ? `${path}?${query}` : path;
}

export function parseRouteHref(href: string): Route | null {
  try {
    const url = new URL(href, "http://oktoso.local");
    if (url.origin !== "http://oktoso.local") return null;
    return parseRoute(url.pathname, url.search);
  } catch {
    return null;
  }
}

export function isInternalNext(value: string | undefined): value is string {
  if (!value || !value.startsWith("/") || value.startsWith("//")) return false;
  const path = value.split(/[?#]/, 1)[0];
  if (!path || path === "/login" || path.startsWith("/login/")) return false;
  return parseRouteHref(value) !== null;
}

export function currentHref(): string {
  return `${window.location.pathname}${window.location.search}`;
}
