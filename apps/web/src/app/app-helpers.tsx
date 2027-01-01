import { useEffect, type RefObject } from "react";
import type {
  AttentionType,
  AuthCheck,
  ModelOption,
  ReplyOption,
  Session,
  SessionStatus,
} from "@amoshydra/oktoso-contracts";
import type { ConnectionStatus } from "@amoshydra/oktoso-client";
import type { IconName } from "./Icon";
import { groupModelOptions } from "./model-options";
import { DEFAULT_ROUTE, type Route } from "./router";
import { sessionStatusText } from "./session-status";
import { isSessionUnread } from "./session-unread";

export const TOKEN_KEY = "oktoso-token";
export const THEME_KEY = "oktoso-theme";
export const DESIGN_KEY = "oktoso-design";
export type DesignTheme = "oktoso" | "flight" | "broadside" | "prism";

export const DESIGN_THEMES: readonly {
  id: DesignTheme;
  label: string;
  description: string;
}[] = [
  {
    id: "oktoso",
    label: "Oktoso",
    description: "The shipped dark and light interface.",
  },
  {
    id: "flight",
    label: "Flight Deck",
    description: "Control surface · instrument rules and mono readouts.",
  },
  {
    id: "broadside",
    label: "Broadside",
    description: "Editorial · paper, serif titles, ink rules.",
  },
  {
    id: "prism",
    label: "Prism",
    description: "Ambient · glass panels and indigo glow.",
  },
];

export function isDesignTheme(value: string | null | undefined): value is DesignTheme {
  return DESIGN_THEMES.some((theme) => theme.id === value);
}

export const SESSION_REFRESH_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;

export type AuthState = "checking" | "signed-out" | "signed-in";
export type View =
  | "foundation"
  | "inbox"
  | "sessions"
  | "search"
  | "providers"
  | "settings";
export type SearchState = Omit<Extract<Route, { name: "search" }>, "name">;

export const VIEW_META: Record<
  View,
  {
    label: string;
    icon: IconName;
    sub: string;
    phase: string;
    description: string;
  }
> = {
  foundation: {
    label: "Overview",
    icon: "activity",
    sub: "Live work, cost, and hub health",
    phase: "0",
    description: "Usage, runtime status, and the event stream.",
  },
  inbox: {
    label: "Inbox",
    icon: "inbox",
    sub: "Attention",
    phase: "3",
    description: "The unified approval, question, unread, and error inbox.",
  },
  sessions: {
    label: "Sessions",
    icon: "message",
    sub: "All providers",
    phase: "2",
    description: "The provider-backed session index, transcript, and composer.",
  },
  search: {
    label: "Search",
    icon: "search",
    sub: "Sessions and projects",
    phase: "6",
    description: "Session, project, and message search across providers.",
  },
  providers: {
    label: "Providers",
    icon: "server",
    sub: "Provider health",
    phase: "0",
    description: "Configured endpoints, health, and capability discovery.",
  },
  settings: {
    label: "Settings",
    icon: "sliders",
    sub: "Runtime and preferences",
    phase: "0",
    description: "Theme, client preferences, diagnostics, and hub information.",
  },
};

export const RAIL_VIEWS: View[] = [
  "foundation",
  "inbox",
  "sessions",
  "search",
  "providers",
  "settings",
];
export const BOTTOM_VIEWS: View[] = [
  "foundation",
  "inbox",
  "sessions",
  "search",
  "settings",
];

export const ATTENTION_FILTERS: Array<[string, string]> = [
  ["all", "All"],
  ["approval", "Approvals"],
  ["question", "Questions"],
  ["unread", "Unread"],
  ["error", "Errors"],
];

export const ATTENTION_LABELS: Record<AttentionType, string> = {
  permission: "Permission",
  approval: "Approval",
  question: "Question",
  unread: "Unread",
  error: "Error",
};

export function viewForRoute(route: Route): View {
  switch (route.name) {
    case "foundation":
      return "foundation";
    case "inbox":
      return "inbox";
    case "sessions":
    case "chat":
      return "sessions";
    case "search":
      return "search";
    case "file":
      return "sessions";
    case "providers":
      return "providers";
    case "settings":
      return "settings";
    case "login":
      return "foundation";
  }
}

export function credentialLabel(identity: AuthCheck["auth"]): string {
  if (identity?.kind === "owner") return "Owner";
  if (identity?.profile === "g2") return "G2";
  if (identity?.profile === "phone") return "Phone";
  if (identity?.kind === "session") return "Paired session";
  return "Unavailable";
}

export function credentialScopes(identity: AuthCheck["auth"]): string {
  if (identity?.kind === "owner") return "All";
  if (identity?.profile === "g2") {
    return "Sessions · Inbox · Search · Providers (read) · Settings (read) · Approvals · Voice · Events";
  }
  if (identity?.profile === "phone" || identity?.kind === "session") {
    return "Sessions · Inbox · Handoffs · Search · Providers · Settings · Assistant · Automation · Notifications · Local data · Voice · Events";
  }
  return "Unknown";
}

export function routeForView(view: View): Route {
  switch (view) {
    case "foundation":
      return DEFAULT_ROUTE;
    case "inbox":
      return { name: "inbox", filter: "all" };
    case "sessions":
      return { name: "sessions", newSession: false };
    case "search":
      return {
        name: "search",
        query: "",
        provider: "all",
        status: "all",
        scope: "sessions",
      };
    case "providers":
      return { name: "providers" };
    case "settings":
      return { name: "settings" };
  }
}

export function sidebarGroupLabel(at: number): string {
  const now = new Date();
  const start = (date: Date) =>
    new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
  const days = Math.round((start(now) - start(new Date(at))) / 86_400_000);
  if (days <= 0) return "Today";
  if (days === 1) return "Yesterday";
  return "Earlier";
}

export function searchResultLabel(
  session: Session,
  parentTitle?: string,
): string {
  const title =
    typeof session.title === "string" && session.title.trim()
      ? session.title
      : "Untitled session";
  const cues = [
    isSessionUnread(session) ? "unread" : undefined,
    session.attention
      ? `${ATTENTION_LABELS[session.attention.type]} needs attention`
      : undefined,
  ].filter(Boolean);
  return [
    title,
    session.parentRef ? "subagent" : undefined,
    session.forkRef ? "fork" : undefined,
    parentTitle ? `of ${parentTitle}` : undefined,
    providerLabel(session.providerID),
    session.project ?? session.directory,
    sessionStatusText(session),
    ...cues,
  ]
    .filter(Boolean)
    .join(", ");
}

export function inputText(input: unknown, keys: string[]): string | undefined {
  if (!input || typeof input !== "object") return undefined;
  const record = input as Record<string, unknown>;
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string") return value;
  }
  return undefined;
}

export function Placeholder(props: { view: View; onBack: () => void }) {
  const item = VIEW_META[props.view];
  return (
    <section className="hero placeholder">
      <div>
        <p className="eyebrow">Coming next</p>
        <h2>{item.label} is next</h2>
        <p>{item.description} This screen is not wired to the hub yet.</p>
      </div>
      <button className="btn small" type="button" onClick={props.onBack}>
        Back to Overview
      </button>
    </section>
  );
}

/** Short role tag for a suggestion chip, or undefined for the primary answer. */
export function roleTag(role: ReplyOption["role"]): string | undefined {
  switch (role) {
    case "opposite":
      return "Alt";
    case "next":
      return "Next";
    case "verify":
      return "Check";
    case "extend":
      return "More";
    case "ask":
      return "Ask";
    default:
      return undefined;
  }
}

export function safeExternalURL(value: string | undefined): string | undefined {
  if (!value) return undefined;
  try {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:"
      ? url.toString()
      : undefined;
  } catch {
    return undefined;
  }
}

export function formatJson(value: unknown): string {
  if (typeof value === "string") return value;
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

export function stopMediaStream(stream: MediaStream | null): void {
  stream?.getTracks().forEach((track) => track.stop());
}

export function microphoneErrorMessage(error: unknown): string {
  if (error instanceof DOMException) {
    if (error.name === "NotAllowedError" || error.name === "SecurityError") {
      return "Microphone permission was denied. Allow microphone access and try again.";
    }
    if (error.name === "NotFoundError") {
      return "No microphone was found.";
    }
    if (error.name === "NotReadableError") {
      return "The microphone is already in use by another app.";
    }
  }
  return "Unable to start recording. Check the microphone and try again.";
}

/**
 * Inline panels are not modal. They move focus to their first field when they
 * open, and hand focus back to the opener when they close. Tab stays free.
 * The opener is captured on mount, so no extra prop is needed.
 */
export function useInlinePanelFocus(
  rootRef: RefObject<HTMLElement | null>,
  headingRef: RefObject<HTMLElement | null>,
  preferredSelector?: string,
): void {
  useEffect(() => {
    const opener = document.activeElement;
    // The app focuses the page title for push navigations. A panel is the real
    // content of that navigation, so queue this focus after the parent effect
    // (children run first) instead of racing it.
    queueMicrotask(() => {
      const preferred = preferredSelector
        ? rootRef.current?.querySelector<HTMLElement>(preferredSelector)
        : null;
      const field =
        preferred ??
        rootRef.current?.querySelector<HTMLElement>(
          "input:not([disabled]), select:not([disabled]), textarea:not([disabled])",
        );
      (field ?? headingRef.current)?.focus();
    });
    return () => {
      queueMicrotask(() => {
        if (opener instanceof HTMLElement && opener.isConnected) opener.focus();
      });
    };
    // Mount and unmount only; re-renders must not steal focus.
  }, []);
}

export function relativeTime(at: number): string {
  const seconds = Math.max(0, Math.round((Date.now() - at) / 1000));
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h`;
  return `${Math.floor(hours / 24)}d`;
}

export function Detail(props: {
  label: string;
  value: string;
  mono?: boolean;
}) {
  return (
    <div className="detail">
      <span>{props.label}</span>
      <strong className={props.mono === false ? undefined : "mono"}>
        {props.value}
      </strong>
    </div>
  );
}

export function splitModel(value: string | undefined): {
  model: string;
  variant?: string;
} {
  if (!value) return { model: "" };
  const separator = value.indexOf("#");
  if (separator === -1) return { model: value };
  return {
    model: value.slice(0, separator),
    ...(value.slice(separator + 1)
      ? { variant: value.slice(separator + 1) }
      : {}),
  };
}

export function composeModel(model: string, variant: string): string {
  return variant ? `${model}#${variant}` : model;
}

export function providerLabel(providerID: string): string {
  if (providerID.includes("opencode")) return "OpenCode";
  if (providerID.includes("openwebui")) return "Open WebUI";
  if (providerID.includes("hermes")) return "Hermes";
  return providerID;
}

export function statusLabel(status: SessionStatus): string {
  if (status === "running") return "Running";
  if (status === "idle") return "Idle";
  if (status === "error") return "Error";
  return "Offline";
}

export function isFakeProvider(baseUrl: string): boolean {
  return /^http:\/\/127\.0\.0\.1:410[1-3]$/.test(baseUrl);
}

export function providerMark(type: string): string {
  if (type === "opencode") return "OC";
  if (type === "openwebui") return "OW";
  if (type === "hermes") return "H";
  return type.slice(0, 2).toUpperCase();
}

export function ModelSelectOptions({ models }: { models: ModelOption[] }) {
  const { ungrouped, groups } = groupModelOptions(models);
  const renderOption = (model: ModelOption) => (
    <option value={model.id} key={model.id}>
      {model.label}
    </option>
  );

  if (groups.length <= 1 && ungrouped.length === 0) {
    return <>{models.map(renderOption)}</>;
  }

  return (
    <>
      {ungrouped.map(renderOption)}
      {groups.map((group) => (
        <optgroup label={group.label} key={group.provider}>
          {group.models.map(renderOption)}
        </optgroup>
      ))}
    </>
  );
}

export function connectionLabel(status: ConnectionStatus): string {
  if (status === "open") return "Live";
  if (status === "connecting") return "Connecting";
  if (status === "reconnecting") return "Reconnecting";
  return "Offline";
}

export function connectionTone(
  status: ConnectionStatus,
): "online" | "pending" | "offline" {
  if (status === "open") return "online";
  if (status === "closed") return "offline";
  return "pending";
}

export function formatUptime(ms: number): string {
  const seconds = Math.floor(ms / 1000);
  if (seconds < 60) return `${seconds}s`;
  const minutes = Math.floor(seconds / 60);
  if (minutes < 60) return `${minutes}m`;
  return `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
}

export function formatTime(at: number): string {
  return new Date(at).toLocaleTimeString([], {
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function formatDateTime(at: number): string {
  return new Date(at).toLocaleString([], {
    dateStyle: "medium",
    timeStyle: "short",
  });
}

export function dateLabel(at: number, now = new Date()): string {
  const date = new Date(at);
  const startOfDay = (value: Date) =>
    new Date(value.getFullYear(), value.getMonth(), value.getDate()).getTime();
  const days = Math.round((startOfDay(now) - startOfDay(date)) / 86_400_000);
  const absolute = date.toLocaleDateString([], {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
  if (days === 0) return `Today · ${absolute}`;
  if (days === 1) return `Yesterday · ${absolute}`;
  return absolute;
}

export function formatTokenSummary(
  tokens: Session["tokens"],
  total: number,
): string {
  if (!tokens) return total.toLocaleString();
  const parts = [
    tokens.input !== undefined
      ? `${tokens.input.toLocaleString()} in`
      : undefined,
    tokens.output !== undefined
      ? `${tokens.output.toLocaleString()} out`
      : undefined,
    `${total.toLocaleString()} total`,
  ].filter(Boolean);
  return parts.join(" · ");
}

export function providerErrorMessage(value: unknown): string {
  if (value && typeof value === "object" && "message" in value) {
    const message = (value as { message?: unknown }).message;
    if (typeof message === "string" && message.trim()) return message;
  }
  if (typeof value === "string" && value.trim()) return value;
  return "The provider reported an error.";
}
