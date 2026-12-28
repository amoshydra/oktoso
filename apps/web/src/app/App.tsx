import {
  Fragment,
  useCallback,
  useDeferredValue,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  useSyncExternalStore,
  type ClipboardEvent,
  type KeyboardEvent as ReactKeyboardEvent,
  type ReactNode,
  type RefObject,
} from "react";
import { MAX_ATTACHMENTS_PER_MESSAGE } from "@amoshydra/oktoso-contracts";
import type {
  AssistantView,
  Attention,
  AttentionType,
  AuthCheck,
  AutomationApproval,
  BranchPoint,
  Diagnostics,
  Health,
  Handoff,
  HubEvent,
  InboxItem,
  Message,
  MessagePart,
  SearchResult,
  SessionLineage,
  ModelOption,
  Provider,
  ProviderAuthKind,
  ProviderHealth,
  ProviderInput,
  ProviderOptions,
  ProviderUpdateInput,
  QuestionPrompt,
  ReplyOption,
  SendDelivery,
  Session,
  SessionHistory,
  SessionSelectionInput,
  SessionStatus,
  SessionWarning,
  Shell,
  Snapshot,
} from "@amoshydra/oktoso-contracts";
import {
  HubClient,
  HubError,
  canScanPairingQr,
  messageDeltaFromHubEvent,
  messageFromHubEvent,
  scanPairingQr,
  type ConnectionStatus,
} from "@amoshydra/oktoso-client";
import { ActivityTiles as ActivityGrid } from "./ActivityTiles";
import { itemsFromChatSteps } from "./activity-model";
import {
  ATTACHMENT_ACCEPT,
  attachmentValidationError,
  createStagedAttachment,
  readAttachmentTextPreview,
  type StagedAttachment,
} from "./attachment-draft";
import { AssistantDock } from "./AssistantDock";
import { BrandMark } from "./BrandMark";
import { copyTextToClipboard, pastedFiles } from "./clipboard";
import {
  filterSessions,
  inlineSegments,
  pickerContext,
  relayCommand,
  referenceToken,
  type InlineSegment,
  type PickerContext,
  type RelayTokenState,
} from "./composer-inline";
import { downloadAttachment, saveBlob } from "./download";
import { FilePreview } from "./FilePreview";
import { originLabel } from "./session-context";
import { trapTabKey } from "./focus";
import { Icon, type IconName } from "./Icon";
import { Markdown } from "./Markdown";
import { TicketMedia } from "./TicketMedia";
import {
  appendTranscript,
  formatDictationDuration,
  messageCopyText,
  pickAudioMimeType,
} from "./chat-actions";
import { createID } from "./ids";
import { groupModelOptions } from "./model-options";
import { contextLimits, contextUsage } from "./context-usage";
import {
  applyMessageDeltas,
  mergeHydratedPage,
  mergeLatestPage,
  mergeLiveMessageUpdates,
  mergeMessageUpdates,
  pendingSteerMessages,
} from "./message-order";
import {
  useBackTo,
  useHistoryLocation,
  useNavigate,
  useNavigationType,
  useRouteDataKey,
  type AssistantHistoryState,
  type NavigateOptions,
} from "./history";
import {
  currentHref,
  DEFAULT_ROUTE,
  isInternalNext,
  parseRouteHref,
  type InspectorTab,
  type Route,
  type SearchScope,
  type SettingsSection,
} from "./router";
import {
  clearRouteCache,
  readRouteCache,
  readRouteCacheEntry,
  searchDataKey,
  writeRouteCache,
} from "./route-cache";
import {
  useRevalidationActive,
  useRevalidationIndicator,
} from "./revalidation";
import { hasSavedScroll, useScrollRestoration } from "./scroll";
import { NotificationSettingsPanel } from "./settings-notifications";
import { SoundSettingsPanel } from "./settings-sound";
import {
  installSoundUnlock,
  newAttentionCue,
  playSoundCue,
} from "./sound-cues";
import { AutomationSettingsPanel } from "./settings-automation";
import { automationReasonLabel } from "./automation-copy";
import { highlightParts } from "./search-highlight";
import { transcriptPhase } from "./transcript-state";
import { OverviewUsage } from "./overview-usage";
import { OverviewShells } from "./overview-shells";
import { OverviewNeeds } from "./overview-needs";
import { relayAttention } from "./attention-preview";
import { OverviewConnection } from "./overview-connection";
import { OverviewHealth } from "./overview-health";
import { ProvidersPanel } from "./providers-panel";
import { HandoffSettingsPanel } from "./settings-handoffs";
import { LocalDataSettingsPanel } from "./settings-local-data";
import {
  readSessionCache,
  removeSessionCache,
  writeSessionCache,
} from "./offline-cache";
import { markSessionReadInClientCaches } from "./session-read-cache";
import {
  clearTranscriptCache,
  readTranscriptCache,
  removeTranscriptCache,
  writeTranscriptCache,
} from "./transcript-cache";
import {
  clearPersistedTranscripts,
  readPersistedTranscript,
  removePersistedTranscript,
  writePersistedTranscript,
} from "./persisted-transcript";
import {
  enqueueSend,
  isOnline,
  queuedMessages,
  removeQueued as removeQueuedSend,
  shouldQueue,
  subscribeQueueResults,
} from "./send-queue";
import { useSendQueue } from "./use-send-queue";
import {
  draftSlotStatusText,
  useDraftSlot,
} from "./use-draft-slot";
import {
  createOptimisticMessage,
  isOptimisticMessage,
  optimisticSend,
  updateOptimisticStatus,
} from "./optimistic";
import {
  resolveSessionResource,
  sessionFileTarget,
  type ResourceContext,
  type SessionFileTarget,
} from "./urls";
import {
  collectToolImages,
  sanitizeToolOutput,
  toolOutputText,
} from "./tool-images";
import { formatBytes, formatChars, formatDuration } from "./metrics";
import {
  isTextPreview,
  previewKind,
  previewMaxBytes,
  previewMimeType,
  type PreviewKind,
} from "./file-preview";
import { SessionRow } from "./SessionRow";
import { SessionTree, type SessionTreeLabels } from "./SessionTree";
import {
  buildSessionTree,
  countTreeSessions,
  filterSessionTree,
} from "./session-tree";
import {
  hasOpenStepPanel,
  updateStepPanelOwners,
} from "./step-panels";
import {
  compactionPart,
  shellPart,
  messageSegments,
  stepsFromMessages,
  stepsFromParts,
  subagentRef,
  toolKind,
  type ActivityStep,
  type StepKind,
  type StepStatus,
} from "./activity";
import { createTranscriptDerivationsTracker } from "./transcript-derivations";
import {
  answeredQuestions,
  type AnsweredQuestionPart,
} from "./question-answer";
import {
  questionPromptAnswerInput,
  questionPromptAttention,
} from "./question-prompt";

import {
  ATTENTION_LABELS,
  BOTTOM_VIEWS,
  composeModel,
  connectionLabel,
  connectionTone,
  credentialLabel,
  credentialScopes,
  Detail,
  formatDateTime,
  formatTime,
  formatUptime,
  inputText,
  microphoneErrorMessage,
  ModelSelectOptions,
  Placeholder,
  providerErrorMessage,
  providerLabel,
  DESIGN_KEY,
  DESIGN_THEMES,
  isDesignTheme,
  RAIL_VIEWS,
  relativeTime,
  roleTag,
  routeForView,
  safeExternalURL,
  SESSION_REFRESH_WINDOW_MS,
  splitModel,
  statusLabel,
  stopMediaStream,
  THEME_KEY,
  TOKEN_KEY,
  VIEW_META,
  viewForRoute,
  type AuthState,
  type DesignTheme,
  type SearchState,
  type View,
} from "./app-helpers";
import { Login } from "./LoginView";
import { SpeechPlayer } from "./SpeechPlayer";
import { previousUserMessage, retryPartialOutput } from "./RetryReview";
import { useHeadphones } from "./audio-output";
import { useAutoSpeak } from "./playback-settings";
import {
  clearSpeechCache,
  getSpeechPlayback,
  playSpeech,
  setSpeechConfigFingerprint,
  stopSpeech,
} from "./speech";
import { AssistantSettingsPanel } from "./settings-assistant";
import {
  AttentionCard,
  attentionDetailText,
  InboxView,
  latestQuestionText,
} from "./InboxView";
import { SearchView } from "./SearchView";
import {
  ChatSidebar,
  NewSessionDialog,
  NewSessionForm,
  SessionsView,
  type NewSessionDefaults,
} from "./SessionsView";
import {
  groupTranscript,
  HandoffCard,
  mergeHandoffs,
  mergePendingMessages,
  SessionDetails,
  TranscriptSkeleton,
  type HandoffAutoStatus,
} from "./TranscriptViews";
import {
  TranscriptTimeline,
  type TranscriptActions,
} from "./TranscriptTimeline";
import {
  SessionArtifactsContent,
  type SessionArtifact,
} from "./SessionArtifacts";
import { SessionInspector } from "./SessionInspector";
import { createSessionArtifactsTracker } from "./session-artifacts";
import { useStableHandlers } from "./use-stable-handlers";
import { LiveWorkStatus, type LiveWorkItem } from "./LiveWorkStatus";
import {
  ArchiveSessionDialog,
  MoveSessionDialog,
  WorkspaceBanner,
} from "./WorkspaceRecovery";

const SETTINGS_TABS: readonly { id: SettingsSection; label: string }[] = [
  { id: "general", label: "General" },
  { id: "assistant", label: "Assistant" },
  { id: "notifications", label: "Notifications" },
  { id: "automation", label: "Automation" },
  { id: "data", label: "Data" },
];

function SettingsTabs(props: {
  active: SettingsSection;
  onSelect: (section: SettingsSection) => void;
}) {
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const move = (
    event: ReactKeyboardEvent<HTMLButtonElement>,
    index: number,
  ) => {
    let next = index;
    if (event.key === "ArrowRight") {
      next = (index + 1) % SETTINGS_TABS.length;
    } else if (event.key === "ArrowLeft") {
      next = (index - 1 + SETTINGS_TABS.length) % SETTINGS_TABS.length;
    } else if (event.key === "Home") {
      next = 0;
    } else if (event.key === "End") {
      next = SETTINGS_TABS.length - 1;
    } else {
      return;
    }
    event.preventDefault();
    props.onSelect(SETTINGS_TABS[next]!.id);
    refs.current[next]?.focus();
  };

  return (
    <div
      className="settings-tabs"
      role="tablist"
      aria-label="Settings sections"
    >
      {SETTINGS_TABS.map((tab, index) => (
        <button
          key={tab.id}
          ref={(element) => {
            refs.current[index] = element;
          }}
          id={`settings-tab-${tab.id}`}
          className={`chip${props.active === tab.id ? " active" : ""}`}
          type="button"
          role="tab"
          aria-selected={props.active === tab.id}
          aria-controls={`settings-section-${tab.id}`}
          tabIndex={props.active === tab.id ? 0 : -1}
          onClick={() => props.onSelect(tab.id)}
          onKeyDown={(event) => move(event, index)}
        >
          {tab.label}
        </button>
      ))}
    </div>
  );
}

/** A 2px indeterminate line on the topbar: cached content stays in place. */
function TopbarProgress() {
  const active = useRevalidationActive();
  return (
    <>
      <span className="sr-only" role="status" aria-live="polite">
        {active ? "Refreshing data" : ""}
      </span>
      <div className="topbar-progress" data-active={active} aria-hidden="true" />
    </>
  );
}

export function App() {
  const {
    route,
    key: routeKey,
    assistant: historyAssistant,
  } = useHistoryLocation();
  const navigationType = useNavigationType();
  const navigate = useNavigate();
  const backTo = useBackTo();

  const view = viewForRoute(route);
  const settingsSection: SettingsSection =
    route.name === "settings" ? route.section ?? "general" : "general";
  const selectedSessionRef = route.name === "chat" ? route.ref : undefined;
  const chatOpen = route.name === "chat";
  const inspectorTab = route.name === "chat" ? route.inspector : undefined;
  const inspectorOpen = inspectorTab !== undefined;
  const previewPath = route.name === "chat" ? route.preview : undefined;

  const [theme, setTheme] = useState(
    document.documentElement.dataset.theme === "light" ? "light" : "dark",
  );
  const [design, setDesign] = useState<DesignTheme>(() => {
    const stored = document.documentElement.dataset.design;
    return isDesignTheme(stored) ? stored : "oktoso";
  });
  const [token, setToken] = useState(() => sessionStorage.getItem(TOKEN_KEY) ?? "");
  const [auth, setAuth] = useState<AuthState>("checking");
  const [authIdentity, setAuthIdentity] = useState<AuthCheck["auth"]>();
  const [client, setClient] = useState<HubClient | null>(null);
  const [health, setHealth] = useState<Health>();
  const [diagnostics, setDiagnostics] = useState<Diagnostics>();
  const [providers, setProviders] = useState<Provider[]>([]);
  const providersRef = useRef<Provider[]>([]);
  providersRef.current = providers;
  const [attentionCount, setAttentionCount] = useState(0);
  const [approvalCount, setApprovalCount] = useState(0);
  const [attentionItems, setAttentionItems] = useState<Attention[]>([]);
  const [approvalItems, setApprovalItems] = useState<AutomationApproval[]>([]);
  const [relayItems, setRelayItems] = useState<Handoff[]>([]);
  const [connection, setConnection] = useState<ConnectionStatus>("connecting");
  const queuedCount = useSendQueue(client, connection);
  const [events, setEvents] = useState<HubEvent[]>([]);
  const [artifactCount, setArtifactCount] = useState(0);
  const [settingsQuery, setSettingsQuery] = useState("");
  const [settingsResults, setSettingsResults] = useState<
    Array<{ section: SettingsSection; sectionLabel: string; title: string }>
  >([]);

  // The sessions list and sidebar only need the tip of the stream, not the
  // array. Passing numbers keeps an unrelated event from re-rendering them.
  // Attention events also refresh the list because its rows carry the hub's
  // blocking-attention overlay.
  const liveSessionSeq = useMemo(
    () =>
      events.find(
        (event) =>
          event.type.startsWith("session.") ||
          event.type.startsWith("attention.") ||
          event.type === "automation.approval" ||
          event.type === "handoff.created" ||
          event.type === "handoff.updated" ||
          event.type === "resync",
      )?.seq ?? 0,
    [events],
  );
  const attentionEventSeq = useMemo(
    () =>
      events.reduce(
        (max, event) =>
          event.type.startsWith("attention.") ||
          event.type.startsWith("automation.approval") ||
          event.type === "handoff.created" ||
          event.type === "handoff.updated" ||
          event.type === "resync"
            ? Math.max(max, event.seq)
            : max,
        0,
      ),
    [events],
  );
  // The open chat only reacts to its own events, resync, and session-level
  // events: renames and creations for the relay picker, plus child sessions it
  // tracks. Scoping the array — and keeping its identity while unrelated
  // events arrive — stops another session's stream from re-rendering the chat.
  const scopedEvents = useMemo(
    () =>
      selectedSessionRef
        ? events.filter(
            (event) =>
              event.sessionRef === selectedSessionRef ||
              event.type === "resync" ||
              event.type.startsWith("session."),
          )
        : events,
    [events, selectedSessionRef],
  );
  const scopedEventsKey =
    scopedEvents.length === 0
      ? ""
      : `${scopedEvents[0]!.seq}:${scopedEvents.length}`;
  const sessionEvents = useMemo(() => scopedEvents, [scopedEventsKey]);
  const [checkingProviders, setCheckingProviders] = useState(false);
  const [error, setError] = useState<string>();
  const [loginError, setLoginError] = useState<string>();
  const [loginBusy, setLoginBusy] = useState(false);
  const signingOut = useRef(false);
  const didRefresh = useRef(false);
  const [activeSession, setActiveSession] = useState<Session>();
  const [sidebarVisible, setSidebarVisible] = useState(() =>
    window.matchMedia("(min-width: 761px)").matches,
  );
  const [assistant, setAssistant] = useState<AssistantHistoryState | null>(
    historyAssistant ?? null,
  );
  const [assistantAvailable, setAssistantAvailable] = useState(false);
  const lastSeq = useRef(loadEventSeq());
  const eventSeqTimer = useRef<number | undefined>(undefined);
  const attentionTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const seenAttention = useRef<Set<string>>(new Set());
  const soundSeeded = useRef(false);
  const contentRef = useRef<HTMLElement | null>(null);
  const headingRef = useRef<HTMLHeadingElement | null>(null);
  const lastInspectorTabRef = useRef<InspectorTab>(inspectorTab ?? "details");
  const routeRef = useRef(route);
  routeRef.current = route;
  const autoInspectorKey = useRef<string | undefined>(undefined);
  const pushedInspectorEntries = useRef<Set<string>>(new Set());
  const inspectorPushed = useRef(false);

  useEffect(() => installSoundUnlock(), []);

  const flushEventSeq = useCallback(() => {
    if (eventSeqTimer.current !== undefined) {
      window.clearTimeout(eventSeqTimer.current);
      eventSeqTimer.current = undefined;
    }
    try {
      if (lastSeq.current <= 0) localStorage.removeItem(EVENT_SEQ_KEY);
      else localStorage.setItem(EVENT_SEQ_KEY, String(lastSeq.current));
    } catch {
      // Storage may be unavailable; replay still heals through resync.
    }
  }, []);

  const scheduleEventSeqFlush = useCallback(() => {
    if (eventSeqTimer.current !== undefined) return;
    eventSeqTimer.current = window.setTimeout(() => {
      eventSeqTimer.current = undefined;
      flushEventSeq();
    }, EVENT_SEQ_SAVE_MS);
  }, [flushEventSeq]);

  const rememberEventSeq = useCallback(
    (seq: number) => {
      if (!Number.isInteger(seq) || seq <= lastSeq.current) return;
      lastSeq.current = seq;
      scheduleEventSeqFlush();
    },
    [scheduleEventSeqFlush],
  );

  useEffect(() => {
    const onVisibility = () => {
      if (document.visibilityState === "hidden") flushEventSeq();
    };
    const onPageHide = () => flushEventSeq();
    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", onPageHide);
    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", onPageHide);
    };
  }, [flushEventSeq]);

  useEffect(() => {
    setAssistant(historyAssistant ?? null);
  }, [historyAssistant, routeKey]);

  const providerEditorRoute =
    route.name === "providers" ? route.editor : undefined;
  const providerEditor: { mode: "add" | "edit"; provider?: Provider } | undefined =
    providerEditorRoute?.mode === "add"
      ? { mode: "add" }
      : providerEditorRoute?.mode === "edit"
        ? (() => {
            const provider = providers.find(
              (item) => item.id === providerEditorRoute.id,
            );
            return provider ? { mode: "edit", provider } : undefined;
          })()
        : undefined;

  useScrollRestoration(contentRef, "content");

  useEffect(() => {
    setActiveSession(undefined);
  }, [selectedSessionRef]);

  useEffect(() => {
    if (route.name !== "chat") {
      autoInspectorKey.current = undefined;
      inspectorPushed.current = false;
      return;
    }
    if (route.inspector) {
      autoInspectorKey.current = routeKey;
      lastInspectorTabRef.current = route.inspector;
      if (navigationType === "push") {
        pushedInspectorEntries.current.add(routeKey);
        inspectorPushed.current = true;
      } else if (navigationType === "pop") {
        inspectorPushed.current = pushedInspectorEntries.current.has(routeKey);
      }
      return;
    }
    if (autoInspectorKey.current === routeKey) return;
    autoInspectorKey.current = routeKey;
    inspectorPushed.current = false;
    if (navigationType === "pop") return;
    // An assistant entry on the same chat URL must not be replaced by the
    // wide-screen auto-open.
    if (historyAssistant) return;
    if (!window.matchMedia("(min-width: 1320px)").matches) return;
    navigate({ ...route, inspector: "details" }, { replace: true });
  }, [route, routeKey, navigationType, navigate, historyAssistant]);

  useEffect(() => {
    setArtifactCount(0);
  }, [selectedSessionRef]);

  useEffect(() => {
    if (view === "settings") return;
    setSettingsQuery("");
    setSettingsResults([]);
  }, [view]);

  useEffect(() => {
    const query = window.matchMedia("(min-width: 761px)");
    const onChange = () => setSidebarVisible(query.matches);
    query.addEventListener("change", onChange);
    return () => query.removeEventListener("change", onChange);
  }, []);

  useLayoutEffect(() => {
    if (navigationType === "push") {
      contentRef.current?.scrollTo({ top: 0 });
    }
  }, [routeKey, navigationType]);

  useEffect(() => {
    const label = chatOpen
      ? activeSession?.title ?? "Session"
      : VIEW_META[view].label;
    document.title = `${label} · Oktoso`;
  }, [chatOpen, activeSession?.title, view]);

  useEffect(() => () => stopSpeech(), []);

  useEffect(() => {
    if (auth !== "signed-in") {
      stopSpeech();
      clearSpeechCache();
    }
  }, [auth]);

  useEffect(() => {
    if (navigationType !== "push") return;
    const current = routeRef.current;
    if (current.name === "search") return;
    if (
      current.name === "chat" &&
      current.inspector &&
      window.matchMedia("(max-width: 1319px)").matches
    ) {
      return;
    }
    headingRef.current?.focus({ preventScroll: true });
  }, [routeKey, navigationType]);

  useEffect(() => {
    if (auth !== "signed-in") return;
    const onKeyDown = (event: KeyboardEvent) => {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        if (routeRef.current.name === "search") return;
        navigate({
          name: "search",
          query: "",
          provider: "all",
          status: "all",
          scope: "sessions",
        });
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [auth, navigate]);

  useEffect(() => {
    if (auth === "signed-out" && route.name !== "login") {
      const next = currentHref();
      navigate(
        {
          name: "login",
          ...(isInternalNext(next) ? { next } : {}),
        },
        { replace: true },
      );
      return;
    }
    if (auth === "signed-in" && route.name === "login") {
      const target =
        route.next && isInternalNext(route.next)
          ? parseRouteHref(route.next)
          : undefined;
      navigate(target ?? DEFAULT_ROUTE, { replace: true });
    }
  }, [auth, route, navigate]);

  useEffect(() => {
    const editor = route.name === "providers" ? route.editor : undefined;
    if (editor?.mode !== "edit") return;
    if (providers.length === 0) return;
    if (providers.some((provider) => provider.id === editor.id)) return;
    navigate({ name: "providers" }, { replace: true });
  }, [navigate, providers, route]);

  const selectView = useCallback(
    (next: View) => {
      if (route.name === next) return;
      navigate(routeForView(next));
    },
    [navigate, route.name],
  );

  const selectSettingsSection = useCallback(
    (section: SettingsSection) => {
      if (route.name === "settings" && (route.section ?? "general") === section) {
        return;
      }
      navigate(
        {
          name: "settings",
          ...(section === "general" ? {} : { section }),
        },
        { replace: true },
      );
      contentRef.current?.scrollTo({ top: 0 });
    },
    [navigate, route],
  );

  const updateSettingsQuery = useCallback((value: string) => {
    setSettingsQuery(value);
    const query = value.trim().toLowerCase();
    if (!query) {
      setSettingsResults([]);
      return;
    }
    const tokens = query.split(/\s+/).filter(Boolean);
    const results: Array<{
      section: SettingsSection;
      sectionLabel: string;
      title: string;
    }> = [];
    for (const sectionElement of document.querySelectorAll<HTMLElement>(
      ".settings-section",
    )) {
      const raw = sectionElement.id.replace(/^settings-section-/, "");
      const section = SETTINGS_TABS.find((tab) => tab.id === raw)?.id;
      if (!section) continue;
      const sectionLabel =
        SETTINGS_TABS.find((tab) => tab.id === section)?.label ?? section;
      for (const panel of sectionElement.querySelectorAll<HTMLElement>(
        ".panel",
      )) {
        const title = panel
          .querySelector(".panel-head h2")
          ?.textContent?.trim();
        if (!title) continue;
        const haystack = (panel.textContent ?? "").toLowerCase();
        if (!tokens.every((token) => haystack.includes(token))) continue;
        results.push({ section, sectionLabel, title });
      }
    }
    const seen = new Set<string>();
    setSettingsResults(
      results
        .filter((result) => {
          const key = `${result.section}:${result.title}`;
          if (seen.has(key)) return false;
          seen.add(key);
          return true;
        })
        .slice(0, 10),
    );
  }, []);

  const openSettingsResult = useCallback(
    (result: { section: SettingsSection; title: string }) => {
      setSettingsQuery("");
      setSettingsResults([]);
      selectSettingsSection(result.section);
      requestAnimationFrame(() => {
        const sectionElement = document.getElementById(
          `settings-section-${result.section}`,
        );
        const panel = [...(sectionElement?.querySelectorAll<HTMLElement>(".panel") ?? [])].find(
          (candidate) =>
            candidate.querySelector(".panel-head h2")?.textContent?.trim() ===
            result.title,
        );
        if (!panel) return;
        panel.scrollIntoView({ block: "start", behavior: "smooth" });
        panel.classList.add("settings-search-hit");
        window.setTimeout(
          () => panel.classList.remove("settings-search-hit"),
          1_600,
        );
        const heading = panel.querySelector<HTMLElement>(".panel-head h2");
        if (heading) {
          heading.tabIndex = -1;
          heading.focus({ preventScroll: true });
        }
      });
    },
    [selectSettingsSection],
  );

  const openSession = useCallback(
    (
      ref: string,
      options?: NavigateOptions & { message?: string; attention?: string },
    ) => {
      navigate(
        {
          name: "chat",
          ref,
          ...(options?.message ? { message: options.message } : {}),
          ...(options?.attention ? { attention: options.attention } : {}),
        },
        options,
      );
    },
    [navigate],
  );

  // Stable callbacks: the sessions list and sidebar are memoised, and a fresh
  // arrow on every event would defeat both.
  const viewAllSessions = useCallback(
    () => navigate({ name: "sessions" }),
    [navigate],
  );
  const showNewSession = useCallback(
    () => navigate({ name: "sessions", newSession: true }),
    [navigate],
  );
  const closeNewSession = useCallback(
    () => backTo({ name: "sessions" }),
    [backTo],
  );
  const createdSession = useCallback(
    (ref: string) => openSession(ref, { replace: true }),
    [openSession],
  );
  const openSessionAttention = useCallback(
    (ref: string, attention: string) => openSession(ref, { attention }),
    [openSession],
  );
  const openInboxAll = useCallback(
    () => navigate({ name: "inbox", filter: "all" }),
    [navigate],
  );

  const navigateSearch = useCallback(
    (next: SearchState, options?: NavigateOptions) => {
      navigate({ name: "search", ...next }, options);
    },
    [navigate],
  );

  const openAssistant = useCallback(
    (next: AssistantHistoryState) => {
      const current = routeRef.current;
      const swapped = current.name === "chat" && Boolean(current.inspector);
      let base: Route = current;
      if (current.name === "chat" && current.inspector) {
        const { inspector: _inspector, ...withoutInspector } = current;
        base = withoutInspector;
        inspectorPushed.current = false;
      }
      navigate(base, {
        assistant: next,
        ...(swapped ? { replace: true } : {}),
      });
    },
    [navigate],
  );

  const closeAssistant = useCallback(() => {
    navigate(routeRef.current, { replace: true, assistant: null });
  }, [navigate]);

  const handleChatBack = useCallback(() => {
    if (assistant) {
      closeAssistant();
      return;
    }
    backTo({ name: "sessions" });
  }, [assistant, backTo, closeAssistant]);

  const openInspector = useCallback(
    (tab: InspectorTab) => {
      const current = routeRef.current;
      if (current.name !== "chat") return;
      lastInspectorTabRef.current = tab;
      if (current.inspector === tab) return;
      const next = { ...current, inspector: tab };
      if (current.inspector) {
        // Switching tabs replaces the open Inspector entry instead of
        // stacking another history step.
        navigate(next, { replace: true });
        return;
      }
      const wide = window.matchMedia("(min-width: 1320px)").matches;
      inspectorPushed.current = !wide;
      navigate(next, { replace: wide });
    },
    [navigate],
  );

  const setInspectorTab = useCallback(
    (tab: InspectorTab) => {
      openInspector(tab);
    },
    [openInspector],
  );

  const closeInspector = useCallback(() => {
    const current = routeRef.current;
    if (current.name !== "chat" || !current.inspector) return;
    const { inspector: _inspector, ...withoutInspector } = current;
    if (inspectorPushed.current) {
      inspectorPushed.current = false;
      backTo(withoutInspector);
      return;
    }
    navigate(withoutInspector, { replace: true });
  }, [backTo, navigate]);

  const signOut = useCallback(() => {
    signingOut.current = true;
    didRefresh.current = false;
    if (eventSeqTimer.current !== undefined) {
      window.clearTimeout(eventSeqTimer.current);
      eventSeqTimer.current = undefined;
    }
    lastSeq.current = 0;
    sessionStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(EVENT_SEQ_KEY);
    clearRouteCache();
    clearTranscriptCache();
    void clearPersistedTranscripts();
    void new HubClient({}).signOut().catch(() => undefined);
    setToken("");
    setClient(null);
    setAuth("signed-out");
    setAuthIdentity(undefined);
    setHealth(undefined);
    setDiagnostics(undefined);
    setProviders([]);
    setAttentionCount(0);
    setApprovalCount(0);
    setAttentionItems([]);
    setApprovalItems([]);
    setRelayItems([]);
    seenAttention.current = new Set();
    soundSeeded.current = false;
    setEvents([]);
    setError(undefined);
  }, []);

  const applyAttentionCues = useCallback(
    (items: Attention[], approvals: AutomationApproval[]) => {
      const next = newAttentionCue(
        seenAttention.current,
        items,
        approvals.map((approval) => approval.id),
      );
      seenAttention.current = next.seen;
      // The first snapshot is a baseline; do not chime for work that was
      // already waiting when the app opened.
      if (!soundSeeded.current) {
        soundSeeded.current = true;
        return;
      }
      if (next.cue) playSoundCue(next.cue);
    },
    [],
  );

  const mergeProvider = useCallback((saved: Provider) => {
    setProviders((current) => {
      const index = current.findIndex((item) => item.id === saved.id);
      if (index < 0) return [...current, saved];
      return current.map((item) => (item.id === saved.id ? saved : item));
    });
  }, []);

  const applySnapshotData = useCallback(
    (snap: Snapshot) => {
      setHealth(snap.health);
      if (snap.providers) setProviders(snap.providers);
      if (snap.diagnostics) setDiagnostics(snap.diagnostics);
      if (snap.assistantStatus) {
        setAssistantAvailable(snap.assistantStatus.enabled);
      }
      const approvals = snap.approvals?.data ?? [];
      const pendingRelays = snap.handoffs?.data ?? [];
      setRelayItems(pendingRelays);
      if (snap.attention) {
        setAttentionCount(snap.attention.data.length);
        setAttentionItems(snap.attention.data);
        applyAttentionCues(
          [
            ...snap.attention.data,
            ...pendingRelays.map(relayAttention),
          ],
          approvals,
        );
      }
      if (snap.approvals) {
        setApprovalCount(approvals.length);
        setApprovalItems(approvals);
      }
      return {
        health: snap.health,
        providers: snap.providers ?? [],
        diagnostics: snap.diagnostics,
      };
    },
    [applyAttentionCues],
  );

  const loadSnapshot = useCallback(
    async (hub: HubClient) => {
      const snap = await hub.snapshot();
      if (snap.auth) setAuthIdentity(snap.auth);
      return applySnapshotData(snap);
    },
    [applySnapshotData],
  );

  const checkProviders = useCallback(
    async (hub: HubClient, list?: Provider[]) => {
      // Always read the latest providers: an initial snapshot check or a
      // delayed timer must not probe or overwrite a provider the user just
      // disabled from its row.
      const current = providersRef.current;
      const requested = list
        ? new Set(list.map((provider) => provider.id))
        : undefined;
      const targets = current.filter(
        (provider) =>
          provider.enabled &&
          (!requested || requested.has(provider.id)),
      );
      if (targets.length === 0) return;
      setCheckingProviders(true);
      try {
        const checked = await Promise.all(
          targets.map(async (provider) => {
            try {
              const result = await hub.checkProvider(provider.id);
              return [provider.id, result] as const;
            } catch {
              return undefined;
            }
          }),
        );
        const results = new Map<string, ProviderHealth>();
        for (const entry of checked) {
          if (entry) results.set(entry[0], entry[1]);
        }
        setProviders((latest) =>
          latest.map((provider) => {
            if (!provider.enabled) return provider;
            const result = results.get(provider.id);
            if (!result) return provider;
            return {
              ...provider,
              status: result.status,
              ...(result.version ? { version: result.version } : {}),
              lastCheckedAt: Date.now(),
            };
          }),
        );
      } finally {
        setCheckingProviders(false);
      }
    },
    [],
  );

  useEffect(() => {
    // Do not let the cookie bootstrap race an in-flight signout and sign the
    // user back in before the server clears the cookie.
    if (signingOut.current) return;

    let cancelled = false;
    // A paired browser has an HttpOnly session cookie and no local token.
    // A token, when present, is the explicit owner/dev fallback.
    const hub = new HubClient({
      ...(token ? { token } : {}),
      retries: 2,
    });
    setClient(hub);
    setAuth("checking");

    hub
      .snapshot()
      .then(async (snap) => {
        if (cancelled) return;
        const check = { auth: snap.auth };
        if (check.auth) setAuthIdentity(check.auth);

        // A pasted session token is not refreshed by the cookie middleware.
        // Rotate it here when it is close to expiry; owner tokens do not expire.
        if (
          !didRefresh.current &&
          token &&
          check.auth?.kind === "session" &&
          check.auth.expiresAt !== undefined &&
          check.auth.expiresAt - Date.now() <= SESSION_REFRESH_WINDOW_MS
        ) {
          try {
            const refreshed = await hub.refresh();
            didRefresh.current = true;
            hub.setToken(refreshed.token);
            sessionStorage.setItem(TOKEN_KEY, refreshed.token);
            setToken(refreshed.token);
            return;
          } catch {
            // Keep using the old token until it expires.
          }
        }

        // The snapshot is current through this event sequence, so the stream
        // can resume here instead of replaying stale events or resyncing.
        lastSeq.current = snap.health.eventSeq;
        scheduleEventSeqFlush();
        setAuth("signed-in");
        const applied = applySnapshotData(snap);
        if (!cancelled) {
          // Health probes are advisory and can wait until the first screen has
          // painted; the snapshot already carries the last known statuses.
          window.setTimeout(() => {
            if (!cancelled) void checkProviders(hub, applied.providers);
          }, 1_500);
        }
      })
      .catch((reason: unknown) => {
        if (cancelled) return;
        if (reason instanceof HubError && reason.status === 401) {
          signOut();
          return;
        }
        // Offline: keep the cached shell usable and let the next successful
        // check or SSE connection confirm the session. A real auth failure
        // still signs out above.
        if (
          reason instanceof HubError &&
          (reason.code === "network_error" || reason.code === "timeout")
        ) {
          // The snapshot read already retried quick transport failures. Keep
          // the cached shell usable instead of repeating a failed boot read.
          setAuth("signed-in");
          return;
        }
        setAuth("signed-out");
        setLoginError(
          reason instanceof Error ? reason.message : "Unable to reach the hub",
        );
      });

    return () => {
      cancelled = true;
    };
  }, [token, applySnapshotData, loadSnapshot, scheduleEventSeqFlush, signOut]);

  useEffect(() => {
    if (auth !== "signed-in" || !client) return;
    let disposed = false;
    // Background tabs do not need a live SSE radio wakeup: Web Push covers
    // notifications, and this tab resumes from the saved cursor when visible.
    let paused = document.visibilityState !== "visible";
    let controller: AbortController | undefined;

    const connect = () => {
      if (disposed || paused) return;
      controller?.abort();
      const active = new AbortController();
      controller = active;
      setConnection("connecting");

      void client
        .startEvents({
          after: lastSeq.current,
          // Events still arrive immediately; the keepalive is only liveness.
          heartbeatMs: 60_000,
          signal: active.signal,
          onStatus: (status) => {
            if (disposed || paused || controller !== active) return;
            setConnection(status);
          },
          onEvent: (event) => {
            if (disposed || paused || controller !== active) return;
            rememberEventSeq(event.seq);
            setHealth((current) =>
              current ? { ...current, eventSeq: Math.max(current.eventSeq, event.seq) } : current,
            );
            // Keep the full hub replay window so a background return cannot
            // truncate events an open transcript still needs to apply.
            setEvents((current) => [event, ...current].slice(0, 500));
            if (event.type === "resync") {
              void loadSnapshot(client).catch(() => undefined);
            }
            if (
              event.type.startsWith("attention.") ||
              event.type === "automation.approval" ||
              event.type === "handoff.created" ||
              event.type === "handoff.updated"
            ) {
              if (attentionTimer.current) clearTimeout(attentionTimer.current);
              attentionTimer.current = setTimeout(() => {
                void Promise.all([
                  client.attention(),
                  client.automationApprovals().catch(() => []),
                  client.handoffs({ status: "pending" }).catch(() => []),
                ])
                  .then(([page, approvals, pendingRelays]) => {
                    setAttentionCount(page.data.length);
                    setApprovalCount(approvals.length);
                    setAttentionItems(page.data);
                    setApprovalItems(approvals);
                    setRelayItems(pendingRelays);
                    applyAttentionCues(
                      [
                        ...page.data,
                        ...pendingRelays.map(relayAttention),
                      ],
                      approvals,
                    );
                  })
                  .catch(() => undefined);
              }, 250);
            }
            if (event.type === "provider.status") {
              const provider = (event.data as { provider?: Provider }).provider;
              if (provider) {
                setProviders((current) =>
                  current.map((item) =>
                    item.id === provider.id ? provider : item,
                  ),
                );
              }
            }
          },
        })
        .catch((reason: unknown) => {
          if (active.signal.aborted || disposed || paused || controller !== active) return;
          setConnection("closed");
          if (reason instanceof HubError && reason.status === 401) signOut();
          else setError(reason instanceof Error ? reason.message : "Event stream failed");
        });
    };

    const onVisibilityChange = () => {
      if (document.visibilityState === "visible") {
        if (!paused) return;
        paused = false;
        connect();
        return;
      }
      paused = true;
      const active = controller;
      controller = undefined;
      active?.abort();
      if (attentionTimer.current) {
        window.clearTimeout(attentionTimer.current);
        attentionTimer.current = undefined;
      }
    };

    document.addEventListener("visibilitychange", onVisibilityChange);
    connect();
    return () => {
      disposed = true;
      document.removeEventListener("visibilitychange", onVisibilityChange);
      const active = controller;
      controller = undefined;
      active?.abort();
      if (attentionTimer.current) window.clearTimeout(attentionTimer.current);
    };
  }, [auth, applyAttentionCues, client, loadSnapshot, rememberEventSeq, signOut]);

  const handleConnect = async (nextToken: string) => {
    setLoginBusy(true);
    setLoginError(undefined);
    signingOut.current = false;
    didRefresh.current = false;
    const hub = new HubClient({ token: nextToken, retries: 2 });
    try {
      const check = await hub.authCheck();
      if (check.auth) setAuthIdentity(check.auth);
      sessionStorage.setItem(TOKEN_KEY, nextToken);
      setClient(hub);
      setToken(nextToken);
      setAuth("checking");
    } catch (reason) {
      setLoginError(
        reason instanceof HubError
          ? reason.message
          : "Unable to connect to the hub",
      );
    } finally {
      setLoginBusy(false);
    }
  };

  const toggleTheme = () => {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    document.documentElement.dataset.theme = next;
    localStorage.setItem(THEME_KEY, next);
  };

  const selectDesign = (next: DesignTheme) => {
    setDesign(next);
    document.documentElement.dataset.design = next;
    localStorage.setItem(DESIGN_KEY, next);
  };

  const current = VIEW_META[view];
  const pageTitle = chatOpen ? activeSession?.title ?? "Session" : current.label;
  const pageSub = chatOpen
    ? activeSession
      ? `${providerLabel(activeSession.providerID)} · ${statusLabel(activeSession.status)}`
      : "Loading session…"
    : current.sub;
  const totalAttention = attentionCount + approvalCount + relayItems.length;
  const badge = totalAttention > 99 ? "99+" : String(totalAttention);
  const attentionAria =
    totalAttention === 1 ? "1 item needs attention" : `${totalAttention} items need attention`;

  if (auth === "signed-out") {
    return (
      <Login
        busy={loginBusy}
        error={loginError}
        onSubmit={handleConnect}
        theme={theme}
        onToggleTheme={toggleTheme}
      />
    );
  }

  if (auth === "checking") {
    return (
      <div className="login-page">
        <div className="login-card boot-card">
          <div className="brand-mark">
            <BrandMark size={40} />
          </div>
          <h1>Oktoso</h1>
          <p>Checking the hub connection…</p>
          <div className="loading-line" />
        </div>
      </div>
    );
  }

  if (route.name === "login") {
    return (
      <div className="login-page">
        <div className="login-card boot-card">
          <div className="brand-mark">
            <BrandMark size={40} />
          </div>
          <h1>Oktoso</h1>
          <p>Opening Oktoso…</p>
          <div className="loading-line" />
        </div>
      </div>
    );
  }

  const diagnosticsPanel = (
    <section className="panel diagnostics">
      <div className="panel-head">
        <div>
          <h2>Diagnostics</h2>
          <p>Safe operational state. No provider credentials or message bodies.</p>
        </div>
      </div>
      <div className="details-grid">
        <Detail label="Version" value={health?.version ?? "—"} />
        <Detail label="Event sequence" value={String(health?.eventSeq ?? 0)} />
        <Detail label="Subscribers" value={String(diagnostics?.events.subscribers ?? 0)} />
        <Detail label="Replay buffer" value={String(diagnostics?.events.bufferSize ?? 0)} />
        <Detail label="Storage" value={diagnostics?.storage.kind ?? "—"} />
        <Detail label="Node" value={diagnostics?.node ?? "—"} />
      </div>
    </section>
  );

  return (
    <div className={`app-shell ${chatOpen ? "chat-open" : ""}`}>
      <aside className="rail" aria-label="Primary navigation">
        <div className="rail-logo" role="img" aria-label="Oktoso" title="Oktoso">
          <BrandMark size={36} />
        </div>
        <nav className="rail-nav">
          {RAIL_VIEWS.map((id) => {
            const item = VIEW_META[id];
            return (
              <button
                className={`rail-item ${view === id ? "active" : ""}`}
                type="button"
                key={id}
                aria-current={view === id ? "page" : undefined}
                onClick={() => selectView(id)}
                title={item.label}
                aria-label={
                  id === "inbox" && totalAttention > 0
                    ? `${item.label}, ${attentionAria}`
                    : item.label
                }
              >
                <span className="rail-mark" aria-hidden="true">
                  <Icon name={item.icon} size={18} />
                  {id === "inbox" && totalAttention > 0 ? (
                    <span className="nav-badge">{badge}</span>
                  ) : null}
                </span>
                <span className="rail-label">{item.label}</span>
              </button>
            );
          })}
        </nav>
        <div className="rail-footer">
          <span
            className={`status-dot ${connectionTone(connection)}`}
            role="img"
            aria-label={`Hub connection: ${connectionLabel(connection)}`}
            title={`Hub connection: ${connectionLabel(connection)}`}
          />
        </div>
      </aside>

      <div className="main-column">
        <header className="topbar">
          {chatOpen ? (
            <button
              className="icon-btn topbar-back"
              type="button"
              onClick={handleChatBack}
              aria-label="Back"
            >
              <Icon name="arrow-left" size={18} />
            </button>
          ) : null}
          <div className="topbar-title-block">
            <h1 className="topbar-title" ref={headingRef} tabIndex={-1}>
              {pageTitle}
            </h1>
            <span className="topbar-sub">{pageSub}</span>
          </div>
          {chatOpen && activeSession && assistantAvailable ? (
            <button
              className="btn small topbar-ask"
              type="button"
              aria-expanded={assistant?.scope.kind === "session"}
              aria-controls={
                assistant?.scope.kind === "session" ? "session-assistant" : undefined
              }
              onClick={() => {
                if (assistant) {
                  closeAssistant();
                  return;
                }
                openAssistant({
                  scope: {
                    kind: "session",
                    sessionRef: selectedSessionRef!,
                  },
                  title: activeSession.title,
                  project: activeSession.project,
                });
              }}
            >
              Ask
            </button>
          ) : null}
          {view === "foundation" && assistantAvailable ? (
            <button
              className="btn small topbar-ask"
              type="button"
              aria-expanded={assistant?.scope.kind === "global"}
              aria-controls={
                assistant?.scope.kind === "global" ? "session-assistant" : undefined
              }
              onClick={() =>
                assistant?.scope.kind === "global"
                  ? closeAssistant()
                  : openAssistant({
                      scope: { kind: "global" },
                      title: "All sessions",
                    })
              }
            >
              Ask
            </button>
          ) : null}
          {chatOpen && activeSession ? (
            <button
              className="btn small topbar-inspector"
              type="button"
              aria-expanded={inspectorOpen}
              aria-controls={inspectorOpen ? "session-inspector" : undefined}
              aria-label={
                artifactCount > 0
                  ? `Inspector, ${artifactCount} ${artifactCount === 1 ? "item" : "items"}`
                  : "Inspector"
              }
              title="Session details and artifacts"
              onClick={() => {
                if (inspectorOpen) {
                  closeInspector();
                  return;
                }
                if (assistant) closeAssistant();
                openInspector(lastInspectorTabRef.current);
              }}
            >
              <Icon name="layers" size={14} />
              <span className="topbar-inspector-label">Inspector</span>
              {artifactCount > 0 ? (
                <span className="topbar-inspector-count">{artifactCount}</span>
              ) : null}
            </button>
          ) : null}
          {queuedCount > 0 ? (
            <span
              className="status-chip topbar-queued"
              title={`${queuedCount} message${queuedCount === 1 ? "" : "s"} waiting to send`}
            >
              {queuedCount} queued
            </span>
          ) : null}
          <button
            className="icon-btn topbar-theme"
            type="button"
            onClick={toggleTheme}
            aria-label={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
            title={theme === "dark" ? "Switch to light theme" : "Switch to dark theme"}
          >
            <Icon name={theme === "dark" ? "sun" : "moon"} size={16} />
          </button>
          <button className="btn small topbar-disconnect" type="button" onClick={signOut}>
            Disconnect
          </button>
          <TopbarProgress />
        </header>

        {client ? (
          <SpeechPlayer client={client} onOpenSession={openSession} />
        ) : null}

        <main className={`content ${chatOpen ? "chat-content" : ""}`} ref={contentRef}>
          <div className={`page ${chatOpen ? "page-chat" : ""}`}>
            {view === "foundation" ? (
              <>
                <OverviewNeeds
                  items={attentionItems}
                  approvals={approvalItems}
                  handoffs={relayItems}
                  onOpenInbox={openInboxAll}
                />

                {error ? (
                  <div className="alert" role="alert">
                    {error}
                    <button className="text-button" type="button" onClick={() => setError(undefined)}>
                      Dismiss
                    </button>
                  </div>
                ) : null}

                <div className="overview-grid">
                  <OverviewShells
                    client={client as HubClient}
                    events={events}
                    providers={providers}
                    onOpenSession={openSession}
                  />
                  <OverviewUsage client={client as HubClient} />
                </div>

                <OverviewHealth
                  health={health}
                  diagnostics={diagnostics}
                  providers={providers}
                  checking={checkingProviders}
                  onRecheck={() => client && void checkProviders(client)}
                  onManage={() => navigate({ name: "providers" })}
                />

                <OverviewConnection
                  connection={connection}
                  queuedCount={queuedCount}
                />
              </>
            ) : view === "inbox" ? (
              <InboxView
                client={client as HubClient}
                events={events}
                filter={route.name === "inbox" ? route.filter : "all"}
                onFilterChange={(filter) =>
                  navigate({ name: "inbox", filter })
                }
                onOpen={openSession}
                onNewSession={() =>
                  navigate({ name: "sessions", newSession: true })
                }
              />
            ) : view === "sessions" ? (
              selectedSessionRef ? (
                <>
                <div className="chat-shell">
                  {sidebarVisible ? (
                    <ChatSidebar
                      client={client as HubClient}
                      liveSeq={liveSessionSeq}
                      providers={providers}
                      activeRef={selectedSessionRef}
                      activeSession={activeSession}
                      onOpen={openSession}
                      onViewAll={viewAllSessions}
                    />
                  ) : null}
                  <SessionDetail
                    key={selectedSessionRef}
                    client={client as HubClient}
                    sessionRef={selectedSessionRef}
                    events={sessionEvents}
                    providers={providers}
                    inspectorTab={inspectorTab}
                    previewPath={previewPath}
                    onPreviewClose={
                      route.name === "chat"
                        ? () =>
                            navigate(
                              { ...route, preview: undefined },
                              { replace: true },
                            )
                        : undefined
                    }
                    onInspectorTabChange={setInspectorTab}
                    onInspectorClose={closeInspector}
                    onArtifactCountChange={setArtifactCount}
                    onSessionChange={setActiveSession}
                    onOpenSession={openSession}
                    onOpenHandoffSettings={() =>
                      navigate({ name: "settings", section: "automation" })
                    }
                    attentionID={route.name === "chat" ? route.attention : undefined}
                    messageID={route.name === "chat" ? route.message : undefined}
                    onBack={handleChatBack}
                  />
                </div>
                </>
              ) : (
                <SessionsView
                  client={client as HubClient}
                  liveSeq={liveSessionSeq}
                  attentionSeq={attentionEventSeq}
                  providers={providers}
                  showNew={route.name === "sessions" && route.newSession === true}
                  onShowNew={showNewSession}
                  onCloseNew={closeNewSession}
                  onCreated={createdSession}
                  onOpen={openSession}
                  onOpenAttention={openSessionAttention}
                  onOpenInbox={openInboxAll}
                />
              )
            ) : view === "search" ? (
              <SearchView
                client={client as HubClient}
                providers={providers}
                query={route.name === "search" ? route.query : ""}
                provider={route.name === "search" ? route.provider : "all"}
                status={route.name === "search" ? route.status : "all"}
                scope={route.name === "search" ? route.scope : "sessions"}
                onNavigate={navigateSearch}
                onOpen={(ref, messageID) =>
                  openSession(ref, messageID ? { message: messageID } : undefined)
                }
              />
            ) : view === "providers" ? (
              <div className="providers-layout">
                <ProvidersPanel
                  client={client as HubClient}
                  providers={providers}
                  checking={checkingProviders}
                  editor={providerEditor}
                  onAdd={() =>
                    navigate({ name: "providers", editor: { mode: "add" } })
                  }
                  onEdit={(provider) =>
                    navigate({
                      name: "providers",
                      editor: { mode: "edit", id: provider.id },
                    })
                  }
                  onCloseEditor={() => backTo({ name: "providers" })}
                  onSaved={(saved) => {
                    mergeProvider(saved);
                    backTo({ name: "providers" });
                  }}
                  onChanged={mergeProvider}
                  onRecheck={() => client && void checkProviders(client)}
                />
                {diagnosticsPanel}
              </div>
            ) : view === "settings" ? (
              <div className="settings-page">
                <div className="settings-toolbar">
                  <SettingsTabs
                    active={settingsSection}
                    onSelect={selectSettingsSection}
                  />
                  <div className="settings-search" role="search">
                    <Icon name="search" size={14} />
                    <input
                      id="settings-search"
                      type="search"
                      aria-label="Search settings"
                      placeholder="Search settings"
                      value={settingsQuery}
                      onChange={(event) =>
                        updateSettingsQuery(event.currentTarget.value)
                      }
                      onKeyDown={(event) => {
                        if (event.key === "Escape") {
                          updateSettingsQuery("");
                        } else if (
                          event.key === "Enter" &&
                          settingsResults[0]
                        ) {
                          event.preventDefault();
                          openSettingsResult(settingsResults[0]);
                        }
                      }}
                    />
                    {settingsQuery ? (
                      <button
                        className="settings-search-clear"
                        type="button"
                        aria-label="Clear settings search"
                        onClick={() => {
                          updateSettingsQuery("");
                          document.getElementById("settings-search")?.focus();
                        }}
                      >
                        <Icon name="x" size={14} />
                      </button>
                    ) : null}
                  </div>
                </div>
                {settingsQuery.trim() ? (
                  <div className="settings-search-results" aria-live="polite">
                    {settingsResults.length > 0 ? (
                      <ul>
                        {settingsResults.map((result) => (
                          <li key={`${result.section}:${result.title}`}>
                            <button
                              className="settings-search-result"
                              type="button"
                              onClick={() => openSettingsResult(result)}
                            >
                              <span className="settings-search-section">
                                {result.sectionLabel}
                              </span>
                              <span>{result.title}</span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    ) : (
                      <p className="form-note">
                        No settings match “{settingsQuery.trim()}”.
                      </p>
                    )}
                  </div>
                ) : null}
                <section
                  className="settings-section"
                  id="settings-section-general"
                  role="tabpanel"
                  aria-labelledby="settings-tab-general"
                  hidden={settingsSection !== "general"}
                >
                  <section className="grid-two">
                    <article className="panel">
                      <div className="panel-head">
                        <div>
                          <h2>Appearance</h2>
                          <p>Theme saves automatically in this browser.</p>
                        </div>
                      </div>
                      <div className="appearance-block">
                        <span className="appearance-label">Mode</span>
                        <div>
                          <button className="btn small" type="button" onClick={toggleTheme}>
                            Use {theme === "dark" ? "light" : "dark"} theme
                          </button>
                        </div>
                      </div>
                      <div className="appearance-block">
                        <span className="appearance-label" id="design-theme-label">
                          Design theme
                        </span>
                        <div
                          className="theme-picker"
                          role="group"
                          aria-labelledby="design-theme-label"
                        >
                          {DESIGN_THEMES.map((option) => (
                            <button
                              key={option.id}
                              className={`theme-option${design === option.id ? " active" : ""}`}
                              type="button"
                              aria-pressed={design === option.id}
                              onClick={() => selectDesign(option.id)}
                            >
                              <span
                                className={`theme-swatch swatch-${option.id}`}
                                aria-hidden="true"
                              />
                              <span className="theme-option-copy">
                                <strong>{option.label}</strong>
                                <span>{option.description}</span>
                              </span>
                            </button>
                          ))}
                        </div>
                      </div>
                    </article>
                    <article className="panel">
                      <div className="panel-head">
                        <div>
                          <h2>Providers</h2>
                          <p>Provider connections move under Providers.</p>
                        </div>
                      </div>
                      <button className="btn small" type="button" onClick={() => selectView("providers")}>
                        Open providers
                      </button>
                    </article>
                    <article className="panel">
                      <div className="panel-head">
                        <div>
                          <h2>Access</h2>
                          <p>How this browser is authenticated.</p>
                        </div>
                        <button className="btn small" type="button" onClick={signOut}>
                          Disconnect
                        </button>
                      </div>
                      <div className="details-grid">
                        <Detail
                          label="Credential"
                          value={credentialLabel(authIdentity)}
                          mono={false}
                        />
                        <Detail
                          label="Scopes"
                          value={credentialScopes(authIdentity)}
                          mono={false}
                        />
                        <Detail
                          label="Expires"
                          value={
                            authIdentity?.kind === "owner"
                              ? "Never"
                              : authIdentity?.kind === "session" &&
                                  authIdentity.expiresAt
                                ? new Date(authIdentity.expiresAt).toLocaleString()
                                : "Unknown"
                          }
                        />
                        <Detail
                          label="Admin"
                          value={authIdentity?.kind === "owner" ? "Yes" : "No"}
                          mono={false}
                        />
                      </div>
                      <p className="form-note">
                        {authIdentity?.kind === "owner"
                          ? "Owner credential. Pairing links, metrics, and MCP tokens require it. Use a paired session for everyday browsing."
                          : authIdentity?.profile === "g2"
                            ? "G2 profile. Sessions, inbox, approvals, and read-only provider/settings access. No provider edits, pairing, metrics, or MCP-token administration."
                            : authIdentity?.kind === "session"
                              ? "Phone profile. Sessions, inbox, providers, settings, and automation. No pairing, metrics, or MCP-token administration. Refreshes automatically before expiry."
                              : "The hub did not return the credential type. Reconnect to check."}
                      </p>
                    </article>
                    <article className="panel">
                      <div className="panel-head">
                        <div>
                          <h2>About</h2>
                          <p>Frozen reference and runtime build.</p>
                        </div>
                      </div>
                      <span className="mono">design-v1.107 · v{health?.version ?? "0.1.0"}</span>
                    </article>
                  </section>
                </section>
                <section
                  className="settings-section"
                  id="settings-section-assistant"
                  role="tabpanel"
                  aria-labelledby="settings-tab-assistant"
                  hidden={settingsSection !== "assistant"}
                >
                  <AssistantSettingsPanel client={client as HubClient} />
                </section>
                <section
                  className="settings-section"
                  id="settings-section-notifications"
                  role="tabpanel"
                  aria-labelledby="settings-tab-notifications"
                  hidden={settingsSection !== "notifications"}
                >
                  <NotificationSettingsPanel client={client as HubClient} />
                  <SoundSettingsPanel />
                </section>
                <section
                  className="settings-section"
                  id="settings-section-automation"
                  role="tabpanel"
                  aria-labelledby="settings-tab-automation"
                  hidden={settingsSection !== "automation"}
                >
                  <HandoffSettingsPanel client={client as HubClient} />
                  <AutomationSettingsPanel
                    client={client as HubClient}
                    onOpenSession={(ref) => navigate({ name: "chat", ref })}
                  />
                </section>
                <section
                  className="settings-section"
                  id="settings-section-data"
                  role="tabpanel"
                  aria-labelledby="settings-tab-data"
                  hidden={settingsSection !== "data"}
                >
                  <LocalDataSettingsPanel client={client as HubClient} />
                  {diagnosticsPanel}
                </section>
              </div>
            ) : (
              <Placeholder view={view} onBack={() => navigate(DEFAULT_ROUTE)} />
            )}

          </div>
        </main>

        {assistant && client ? (
          <AssistantDock
            key={JSON.stringify(assistant.scope)}
            client={client}
            initialScope={assistant.scope}
            title={assistant.title}
            project={assistant.project}
            presentation={
              assistant.scope.kind === "global" ? "dialog" : "dock"
            }
            onOpenSettings={() => {
              navigate({ name: "settings", section: "assistant" });
            }}
            onOpenMessage={(ref, messageID) => {
              const current = routeRef.current;
              if (
                !messageID &&
                current.name === "chat" &&
                current.ref === ref
              ) {
                closeAssistant();
                return;
              }
              openSession(
                ref,
                messageID ? { message: messageID } : undefined,
              );
            }}
            onClose={closeAssistant}
          />
        ) : null}

        <nav className="bottom-nav" aria-label="Mobile navigation">
          {BOTTOM_VIEWS.map((id) => {
            const item = VIEW_META[id];
            return (
              <button
                className={`bottom-btn ${view === id ? "active" : ""}`}
                type="button"
                key={id}
                aria-current={view === id ? "page" : undefined}
                onClick={() => selectView(id)}
                aria-label={
                  id === "inbox" && totalAttention > 0
                    ? `${item.label}, ${attentionAria}`
                    : item.label
                }
              >
                <span className="bottom-mark" aria-hidden="true">
                  <Icon name={item.icon} size={18} />
                  {id === "inbox" && totalAttention > 0 ? (
                    <span className="nav-badge">{badge}</span>
                  ) : null}
                </span>
                <span>{item.label}</span>
              </button>
            );
          })}
        </nav>
      </div>
    </div>
  );
}

type PendingScroll = { mode: "bottom" };

const FIELD_SIZING_SUPPORTED =
  typeof CSS !== "undefined" &&
  typeof CSS.supports === "function" &&
  CSS.supports("field-sizing", "content");

const EVENT_SEQ_KEY = "oktoso-event-seq";
/** Batch cursor writes; one storage write per burst instead of per event. */
const EVENT_SEQ_SAVE_MS = 5_000;
/** Small first page keeps a cold open light on a high-latency link. */
const MESSAGE_PAGE_SIZE = 50;
/** Older pages and locate scans stay at the provider maximum. */
const OLDER_MESSAGE_PAGE_SIZE = 200;
const MAX_MESSAGE_LOOKUP_PAGES = 20;
/** Keep the in-memory transcript window bounded even when older pages load. */
const MAX_LOADED_MESSAGES = 5000;

function boundTranscript(messages: Message[]): Message[] {
  return messages.length > MAX_LOADED_MESSAGES
    ? messages.slice(-MAX_LOADED_MESSAGES)
    : messages;
}

function loadEventSeq(): number {
  try {
    const raw = localStorage.getItem(EVENT_SEQ_KEY);
    const seq = raw ? Number(raw) : 0;
    return Number.isInteger(seq) && seq >= 0 ? seq : 0;
  } catch {
    return 0;
  }
}

const MAX_DICTATION_MS = 120_000;

type DraftStatus = "idle" | "saving" | "saved" | "error";

type DictationState =
  | { phase: "idle" }
  | { phase: "starting" }
  | { phase: "recording"; startedAt: number }
  | { phase: "transcribing" }
  | { phase: "error"; message: string };

function useSessionDraft(client: HubClient, sessionRef: string) {
  const [text, setTextState] = useState("");
  const [status, setStatus] = useState<DraftStatus>("idle");
  const textRef = useRef("");
  const revisionRef = useRef(0);
  const lastSavedRef = useRef<string | null>(null);
  const activeRef = useRef(sessionRef);
  const timerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const statusTimerRef = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const queueRef = useRef<Promise<unknown>>(Promise.resolve());

  activeRef.current = sessionRef;

  const setText = useCallback((value: string) => {
    textRef.current = value;
    setTextState(value);
  }, []);

  const enqueue = useCallback(
    (ref: string, value: string): Promise<void> => {
      const request = queueRef.current
        .catch(() => undefined)
        .then(async () => {
          if (value === "") {
            await client.deleteDraft(ref);
          } else {
            await client.saveDraft(ref, value);
          }
        });
      queueRef.current = request;
      return request;
    },
    [client],
  );

  const showSaved = useCallback(() => {
    if (statusTimerRef.current) clearTimeout(statusTimerRef.current);
    setStatus("saved");
    statusTimerRef.current = setTimeout(() => {
      statusTimerRef.current = undefined;
      setStatus("idle");
    }, 2_000);
  }, []);

  const persist = useCallback(
    (ref: string, value: string) => {
      if (value === lastSavedRef.current) return;
      setStatus("saving");
      void enqueue(ref, value)
        .then(() => {
          if (activeRef.current !== ref || textRef.current !== value) return;
          lastSavedRef.current = value === "" ? null : value;
          showSaved();
        })
        .catch(() => {
          if (activeRef.current === ref) setStatus("error");
        });
    },
    [enqueue, showSaved],
  );

  const scheduleSave = useCallback(
    (value: string) => {
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = undefined;
      }
      if (statusTimerRef.current) {
        clearTimeout(statusTimerRef.current);
        statusTimerRef.current = undefined;
      }
      setStatus("idle");
      if (value === lastSavedRef.current) return;
      const ref = activeRef.current;
      timerRef.current = setTimeout(() => {
        timerRef.current = undefined;
        persist(ref, value);
      }, 600);
    },
    [persist],
  );

  const update = useCallback(
    (value: string) => {
      revisionRef.current += 1;
      setText(value);
      scheduleSave(value);
    },
    [scheduleSave, setText],
  );

  useEffect(() => {
    activeRef.current = sessionRef;
    revisionRef.current = 0;
    lastSavedRef.current = null;
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = undefined;
    }
    if (statusTimerRef.current) {
      clearTimeout(statusTimerRef.current);
      statusTimerRef.current = undefined;
    }
    setText("");
    setStatus("idle");
    let cancelled = false;

    void client
      .draft(sessionRef)
      .then((saved) => {
        if (cancelled || revisionRef.current > 0) return;
        const value = saved?.text ?? "";
        setText(value);
        lastSavedRef.current = saved ? saved.text : null;
        if (saved) showSaved();
      })
      .catch(() => {
        if (cancelled || revisionRef.current > 0) return;
        setStatus("error");
      });

    return () => {
      cancelled = true;
      if (timerRef.current) {
        clearTimeout(timerRef.current);
        timerRef.current = undefined;
      }
      if (statusTimerRef.current) {
        clearTimeout(statusTimerRef.current);
        statusTimerRef.current = undefined;
      }
      const value = textRef.current;
      if (value !== lastSavedRef.current) {
        void enqueue(sessionRef, value).catch(() => undefined);
      }
    };
  }, [client, sessionRef, enqueue, setText, showSaved]);

  const discard = useCallback(async () => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = undefined;
    }
    if (statusTimerRef.current) {
      clearTimeout(statusTimerRef.current);
      statusTimerRef.current = undefined;
    }
    revisionRef.current += 1;
    lastSavedRef.current = null;
    setText("");
    setStatus("idle");
    await queueRef.current.catch(() => undefined);
    setStatus("saving");
    try {
      await client.deleteDraft(sessionRef);
      setStatus("idle");
    } catch {
      setStatus("error");
    }
  }, [client, sessionRef, setText]);

  return { text, status, update, discard };
}

function draftStatusLabel(status: DraftStatus): string {
  if (status === "saving") return "Saving draft…";
  if (status === "saved") return "Draft saved";
  if (status === "error") return "Draft not saved";
  return "";
}

function promptFailure(reason: unknown): string {
  return reason instanceof Error ? reason.message : "Unable to send the prompt";
}

function SessionDetail(props: {
  client: HubClient;
  sessionRef: string;
  events: HubEvent[];
  providers: Provider[];
  /** Active Inspector tab, or undefined when the Inspector is closed. */
  inspectorTab?: InspectorTab;
  previewPath?: string;
  onPreviewClose?: () => void;
  onInspectorTabChange: (tab: InspectorTab) => void;
  onInspectorClose: () => void;
  onArtifactCountChange: (count: number) => void;
  onSessionChange: (session: Session | undefined) => void;
  onOpenSession: (ref: string) => void;
  onOpenHandoffSettings?: () => void;
  attentionID?: string;
  messageID?: string;
  onBack: () => void;
}) {
  const [session, setSession] = useState<Session | undefined>(() =>
    readSessionCache(props.sessionRef),
  );
  const [cachedTranscript] = useState(() =>
    readTranscriptCache(props.sessionRef),
  );
  const [messages, setMessages] = useState<Message[]>(() =>
    cachedTranscript
      ? [...cachedTranscript.messages, ...queuedMessages(props.sessionRef)]
      : [],
  );
  const [online, setOnline] = useState(() => isOnline());
  const [olderCursor, setOlderCursor] = useState<string | null>(() =>
    cachedTranscript?.olderCursor ?? null,
  );
  const [loading, setLoading] = useState(
    () => !cachedTranscript || !session,
  );
  const [checking, setChecking] = useState(Boolean(cachedTranscript));
  const [loadingOlder, setLoadingOlder] = useState(false);
  const [messageLookup, setMessageLookup] = useState<
    "idle" | "loading" | "missing"
  >("idle");
  const lookupMessageRef = useRef<string | undefined>(undefined);
  const lookupRunRef = useRef(0);
  const [messageBarDismissed, setMessageBarDismissed] = useState(false);
  const [forkingMessageID, setForkingMessageID] = useState<string>();
  useRevalidationIndicator(checking);
  const [sending, setSending] = useState(false);
  const [moveOpen, setMoveOpen] = useState(false);
  const [archiveOpen, setArchiveOpen] = useState(false);
  const [newSessionOpen, setNewSessionOpen] = useState(false);
  const [newSessionDefaults, setNewSessionDefaults] =
    useState<NewSessionDefaults>();
  const [workspaceBusy, setWorkspaceBusy] = useState(false);
  const [interrupting, setInterrupting] = useState(false);
  const [markingRead, setMarkingRead] = useState(false);
  const restoreScroll = useRef(hasSavedScroll("transcript"));
  const [atBottom, setAtBottom] = useState(() => !restoreScroll.current);
  const atBottomRef = useRef(atBottom);
  const markedReadAt = useRef(0);
  const [showJump, setShowJump] = useState(false);
  const jumpTimer = useRef<number | undefined>(undefined);
  const focusBarRef = useRef<HTMLDivElement | null>(null);
  const [focusBarHeight, setFocusBarHeight] = useState(0);
  const [scrollable, setScrollable] = useState(false);
  const composerHeightRef = useRef(0);
  const [inlineAttention, setInlineAttention] = useState<Attention[]>([]);
  const [pendingQuestion, setPendingQuestion] = useState<QuestionPrompt | null>(
    null,
  );
  const [questionBusy, setQuestionBusy] = useState(false);
  const [questionError, setQuestionError] = useState<string>();
  const attentionSignature = useMemo(
    () =>
      inlineAttention
        .map(
          (item) =>
            `${item.id}:${(item.fields ?? [])
              .map(
                (field) =>
                  `${field.id}:${field.description ?? ""}:${field.options?.length ?? 0}`,
              )
              .join(",")}`,
        )
        .join("|"),
    [inlineAttention],
  );

  const [attentionBusyID, setAttentionBusyID] = useState<string>();
  const [attentionError, setAttentionError] = useState<string>();
  const focusedAttention = useRef<string | undefined>(undefined);
  const [selectionOptions, setSelectionOptions] = useState<ProviderOptions>();
  const [selectionSaving, setSelectionSaving] = useState(false);
  const [selectionError, setSelectionError] = useState<string>();
  const [agentValue, setAgentValue] = useState("");
  const [modelValue, setModelValue] = useState("");
  const [variantValue, setVariantValue] = useState("");
  const { text: draft, status: draftStatus, update: updateDraft, discard: discardDraft } =
    useSessionDraft(props.client, props.sessionRef);
  const [error, setError] = useState<string>();
  const [retryingTranscript, setRetryingTranscript] = useState(false);
  const autoRetried = useRef(false);
  const [sendError, setSendError] = useState<string>();
  const [handoffs, setHandoffs] = useState<Handoff[]>([]);
  const [handoffDrafts, setHandoffDrafts] = useState<Record<string, string>>({});
  const [handoffBusy, setHandoffBusy] = useState<string>();
  const [handoffNotice, setHandoffNotice] = useState("");
  const [handoffAbortNotice, setHandoffAbortNotice] = useState("");
  const [handoffError, setHandoffError] = useState<string>();
  const [handoffScanBusy, setHandoffScanBusy] = useState(false);
  const readOnlyScanRef = useRef<string | undefined>(undefined);
  const [handoffAutoStatus, setHandoffAutoStatus] =
    useState<HandoffAutoStatus>("loading");
  const [inbox, setInbox] = useState<InboxItem[]>([]);
  const [queuedOpen, setQueuedOpen] = useState(false);
  const [inboxBusy, setInboxBusy] = useState<string>();
  const [inboxError, setInboxError] = useState<string>();
  const phase = transcriptPhase({
    loading,
    error,
    messageCount: messages.length,
    running: session?.status === "running",
  });
  const workspaceMissing = session?.workspace?.state === "missing";
  const workspaceArchived = session?.workspace?.state === "archived";
  const workspaceBlocked = workspaceMissing || workspaceArchived;
  const readOnly = Boolean(session?.readOnly);
  const sessionOrigin = originLabel(session?.origin);
  const [previewPath, setPreviewPath] = useState<string | undefined>(
    props.previewPath,
  );
  useEffect(() => {
    setPreviewPath(props.previewPath);
  }, [props.previewPath]);
  const [stepPanelOwners, setStepPanelOwners] = useState<Set<string>>(
    () => new Set(),
  );
  const setStepPanel = useCallback((ownerID: string, open: boolean) => {
    setStepPanelOwners((current) =>
      updateStepPanelOwners(current, ownerID, open),
    );
  }, []);
  // Derived, not stored: one panel closing must not clear another's open step.
  const stepPanelOpen = hasOpenStepPanel(stepPanelOwners);
  const [stagedAttachments, setStagedAttachments] = useState<
    StagedAttachment[]
  >([]);
  const stagedAttachmentsRef = useRef<StagedAttachment[]>([]);
  const uploadControllers = useRef(new Map<string, AbortController>());
  const uploadActiveRef = useRef(false);
  const trackedPreviewUrls = useRef(new Set<string>());
  const mountedRef = useRef(true);
  const [attachmentError, setAttachmentError] = useState<string>();
  const attachments = useMemo(
    () =>
      stagedAttachments.flatMap((item) =>
        item.uploaded ? [item.uploaded] : [],
      ),
    [stagedAttachments],
  );
  const uploadingAttachments = useMemo(
    () =>
      stagedAttachments.filter(
        (item) => item.status === "queued" || item.status === "uploading",
      ).length,
    [stagedAttachments],
  );
  const replaceStaged = useCallback(
    (
      updater:
        | StagedAttachment[]
        | ((current: StagedAttachment[]) => StagedAttachment[]),
    ) => {
      const next =
        typeof updater === "function"
          ? updater(stagedAttachmentsRef.current)
          : updater;
      stagedAttachmentsRef.current = next;
      setStagedAttachments(next);
    },
    [],
  );
  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
      for (const controller of uploadControllers.current.values()) {
        controller.abort();
      }
      uploadControllers.current.clear();
      for (const url of trackedPreviewUrls.current) URL.revokeObjectURL(url);
      trackedPreviewUrls.current.clear();
    };
  }, []);
  useEffect(() => {
    const active = new Set<string>();
    for (const item of stagedAttachments) {
      if (item.previewUrl) active.add(item.previewUrl);
    }
    for (const message of messages) {
      if (!isOptimisticMessage(message)) continue;
      for (const part of message.parts) {
        if (part.type === "file" && part.url?.startsWith("blob:")) {
          active.add(part.url);
        }
      }
    }
    for (const url of Array.from(trackedPreviewUrls.current)) {
      if (!active.has(url)) {
        URL.revokeObjectURL(url);
        trackedPreviewUrls.current.delete(url);
      }
    }
    for (const url of active) trackedPreviewUrls.current.add(url);
  }, [stagedAttachments, messages]);
  const [branches, setBranches] = useState<BranchPoint[]>([]);
  const [previewRoots, setPreviewRoots] = useState<string[]>([]);
  const [history, setHistory] = useState<SessionHistory | undefined>();
  const [historyBusy, setHistoryBusy] = useState<"undo" | "redo">();
  const [historyError, setHistoryError] = useState<string>();
  const [historyNotice, setHistoryNotice] = useState<string>();
  const [historyFilesOpen, setHistoryFilesOpen] = useState(false);
  const [historyPromptOpen, setHistoryPromptOpen] = useState(false);
  const [historyConfirmOpen, setHistoryConfirmOpen] = useState(false);
  const [historyRestoring, setHistoryRestoring] = useState(false);
  const historyRestoreRef = useRef<HTMLButtonElement | null>(null);

  const cancelHistoryConfirm = useCallback(() => {
    setHistoryConfirmOpen(false);
    requestAnimationFrame(() => historyRestoreRef.current?.focus());
  }, []);

  useEffect(() => {
    if (!historyConfirmOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        cancelHistoryConfirm();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [historyConfirmOpen, cancelHistoryConfirm]);
  const [branchBusy, setBranchBusy] = useState<string>();
  const [retryBusy, setRetryBusy] = useState<string>();
  const [continueBusy, setContinueBusy] = useState<string>();
  const [branchError, setBranchError] = useState<string>();
  const [editingMessageID, setEditingMessageID] = useState<string>();
  const [editText, setEditText] = useState("");
  const editDraft = useDraftSlot({
    client: props.client,
    key: editingMessageID
      ? `draft:edit:${props.sessionRef}:${editingMessageID}`
      : undefined,
    enabled: Boolean(editingMessageID),
    onLoad: (text) => {
      if (text) setEditText(text);
    },
  });
  const [editBusy, setEditBusy] = useState(false);
  const [editError, setEditError] = useState<string>();
  const [dictation, setDictation] = useState<DictationState>({ phase: "idle" });
  const [dictationElapsedMs, setDictationElapsedMs] = useState(0);
  const [dictationEnabled, setDictationEnabled] = useState(false);
  const [speechEnabled, setSpeechEnabled] = useState(false);
  const [suggestEnabled, setSuggestEnabled] = useState(false);
  const autoSpeak = useAutoSpeak();
  const headphones = useHeadphones();
  const autoSpeakTracker = useRef<
    | {
        sessionRef: string;
        seen: Set<string>;
        since: number;
      }
    | undefined
  >(undefined);
  const [suggestions, setSuggestions] = useState<ReplyOption[]>([]);
  const [suggestState, setSuggestState] = useState<
    "idle" | "loading" | "error"
  >("idle");
  const [suggestError, setSuggestError] = useState<string>();
  const dictationStream = useRef<MediaStream | null>(null);
  const dictationRecorder = useRef<MediaRecorder | null>(null);
  const dictationChunks = useRef<Blob[]>([]);
  const dictationAbort = useRef<AbortController | null>(null);
  const dictationStopTimer = useRef<number | undefined>(undefined);
  const dictationMounted = useRef(true);
  const dictationStopRef = useRef<() => void>(() => undefined);
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const messageIDRef = useRef(props.messageID);
  messageIDRef.current = props.messageID;
  const transcriptRef = useRef<HTMLElement | null>(null);
  // TranscriptTimeline restores the keyed row anchor (with pixel fallback)
  // after its rows are windowed; this hook still saves the pixel offset.
  useScrollRestoration(transcriptRef, "transcript", !loading, false);
  const pendingScroll = useRef<PendingScroll | undefined>(undefined);
  const messagesRef = useRef<Message[]>([]);
  messagesRef.current = messages;
  const messageCountRef = useRef(0);
  messageCountRef.current = messages.length;
  const processedSeq = useRef(props.events[0]?.seq ?? 0);
  const refreshTimer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const pendingRefresh = useRef({
    replace: false,
    full: false,
    rebase: false,
    includeLast: false,
    history: false,
  });
  const refreshSeq = useRef(0);
  const sessionProvider = session
    ? props.providers.find((provider) => provider.id === session.providerID)
    : undefined;
  const optionProviderID =
    session?.providerID ??
    (props.sessionRef.includes(":")
      ? props.sessionRef.slice(0, props.sessionRef.indexOf(":"))
      : undefined);
  const optionsSupported = Boolean(
    props.providers.find((provider) => provider.id === optionProviderID)
      ?.capabilities.options,
  );

  const dictationSupported =
    dictationEnabled &&
    window.isSecureContext &&
    Boolean(navigator.mediaDevices?.getUserMedia) &&
    typeof MediaRecorder !== "undefined";
  const dictationBusy =
    dictation.phase === "starting" ||
    dictation.phase === "recording" ||
    dictation.phase === "transcribing";
  const attachSupported = Boolean(sessionProvider?.capabilities.attach);
  const branchesSupported = Boolean(sessionProvider?.capabilities.branches);
  const historySupported = Boolean(
    sessionProvider?.capabilities.undo && sessionProvider?.capabilities.redo,
  );
  const restoreFilesSupported = Boolean(
    sessionProvider?.capabilities.restoreFiles,
  );
  const canBranchEdit = Boolean(sessionProvider?.capabilities.branchEdit);
  const canForkEdit = Boolean(sessionProvider?.capabilities.fork);
  const editMode = canBranchEdit
    ? "branch"
    : canForkEdit
      ? "fork"
      : undefined;
  const canEdit = canBranchEdit ? session?.status !== "running" : canForkEdit;
  const attachmentInputRef = useRef<HTMLInputElement | null>(null);
  const toolsRef = useRef<HTMLDivElement | null>(null);
  const toolsToggleRef = useRef<HTMLButtonElement | null>(null);
  const [toolsOpen, setToolsOpen] = useState(false);
  const [picker, setPicker] = useState<PickerContext>();
  const [pickerSessions, setPickerSessions] = useState<Session[]>([]);
  const [pickerLoading, setPickerLoading] = useState(false);
  const [pickerError, setPickerError] = useState<string>();
  const [relayCaptureWarning, setRelayCaptureWarning] = useState<string>();
  const [pickerActiveIndex, setPickerActiveIndex] = useState(0);
  const [relayLookup, setRelayLookup] = useState<{
    query: string;
    status: "checking" | "valid" | "invalid";
    title?: string;
  }>();
  const pickerLoaded = useRef(false);
  const pickerDismissed = useRef<
    { draft: string; caret: number } | undefined
  >(undefined);
  const inlineEditing = useRef(false);
  const highlightRef = useRef<HTMLDivElement | null>(null);
  const lastPickerSync = useRef<{ value: string; caret: number } | undefined>(
    undefined,
  );
  const [contextOpen, setContextOpen] = useState(false);
  const contextChipRef = useRef<HTMLButtonElement | null>(null);
  const contextSheetRef = useRef<HTMLElement | null>(null);
  const contextCloseRef = useRef<HTMLButtonElement | null>(null);
  const composerInputRef = useRef<HTMLTextAreaElement | null>(null);
  const [narrow, setNarrow] = useState(() =>
    window.matchMedia("(max-width: 360px)").matches,
  );
  const [compact, setCompact] = useState(() =>
    window.matchMedia("(max-width: 420px)").matches,
  );
  const prefetchedSuggestKey = useRef("");
  const suggestPrefetchTimer = useRef<number | undefined>(undefined);
  const [documentVisible, setDocumentVisible] = useState(
    () => document.visibilityState === "visible",
  );
  const inboxSupported = Boolean(sessionProvider?.capabilities.queue);
  const canSteer = Boolean(sessionProvider?.capabilities.steer) && !readOnly;
  const canQueue = inboxSupported && !readOnly;
  const running = session?.status === "running";
  const queuedItems = useMemo(
    () =>
      inbox.filter(
        (item) =>
          item.delivery === "queue" &&
          item.type === "user" &&
          item.text.trim().length > 0,
      ),
    [inbox],
  );
  const queuedNotices = useMemo(
    () =>
      inbox.filter(
        (item) =>
          item.type === "synthetic" &&
          (item.text.trim().length > 0 ||
            Boolean(item.description?.trim())),
      ),
    [inbox],
  );
  const pendingSteer = useMemo(
    () => pendingSteerMessages(props.sessionRef, messages, inbox),
    [messages, inbox, props.sessionRef],
  );

  const refreshInbox = useCallback(async () => {
    if (!inboxSupported) {
      setInbox([]);
      setInboxError(undefined);
      return;
    }
    try {
      const page = await props.client.inbox(props.sessionRef);
      setInbox(page.data);
      setInboxError(undefined);
    } catch (reason) {
      setInboxError(
        reason instanceof Error ? reason.message : "Unable to read the queue",
      );
    }
  }, [inboxSupported, props.client, props.sessionRef]);

  useEffect(() => {
    if (loading) return;
    void refreshInbox();
  }, [loading, refreshInbox]);

  useEffect(() => {
    if (!inboxSupported) return;
    if (!running && queuedItems.length === 0 && queuedNotices.length === 0) {
      return;
    }
    const timer = window.setInterval(() => {
      if (document.visibilityState === "visible") void refreshInbox();
    }, 5_000);
    return () => window.clearInterval(timer);
  }, [
    inboxSupported,
    queuedItems.length,
    queuedNotices.length,
    refreshInbox,
    running,
  ]);

  const loadHandoffs = useCallback(async () => {
    const list = await props.client.handoffs({
      sourceRef: props.sessionRef,
    });
    const open = list.filter(
      (handoff) =>
        handoff.status === "pending" ||
        handoff.status === "failed" ||
        handoff.status === "sending",
    );
    // Keep the newest sent receipts so the transcript retains a record
    // without accumulating every handoff this session ever made.
    const sent = list
      .filter((handoff) => handoff.status === "sent")
      .slice(0, 5);
    const visible = [...open, ...sent].sort(
      (left, right) => left.createdAt - right.createdAt,
    );
    setHandoffs(visible);
    setHandoffDrafts((current) => {
      const next: Record<string, string> = {};
      for (const handoff of visible) {
        if (handoff.status === "sent") continue;
        next[handoff.id] = current[handoff.id] ?? handoff.message;
      }
      return next;
    });
  }, [props.client, props.sessionRef]);

  const scanHandoffs = useCallback(async () => {
    setHandoffScanBusy(true);
    setHandoffError(undefined);
    try {
      await props.client.scanHandoffs(props.sessionRef);
      await loadHandoffs();
    } catch (reason) {
      setHandoffError(
        reason instanceof Error
          ? reason.message
          : "The relay scan could not be completed.",
      );
    } finally {
      setHandoffScanBusy(false);
    }
  }, [props.client, props.sessionRef, loadHandoffs]);

  const loadHandoffAutoStatus = useCallback(async () => {
    try {
      const view = await props.client.handoffPolicy();
      setHandoffAutoStatus(
        view.policy.enabled ? (view.policy.paused ? "paused" : "on") : "off",
      );
    } catch {
      setHandoffAutoStatus("unavailable");
    }
  }, [props.client]);

  useEffect(() => {
    if (loading) return;
    void loadHandoffs().catch(() => undefined);
    void loadHandoffAutoStatus();
  }, [loading, loadHandoffs, loadHandoffAutoStatus]);

  useEffect(() => {
    // Opening a foreign-origin session is a user action; reconcile its latest
    // turn once so a relay block written on another surface becomes a card.
    // A provider error stays quiet here; the Scan for relay button retries
    // and surfaces it.
    if (!readOnly || !session || !props.sessionRef) return;
    if (readOnlyScanRef.current === props.sessionRef) return;
    readOnlyScanRef.current = props.sessionRef;
    void props.client
      .scanHandoffs(props.sessionRef)
      .then(() => loadHandoffs())
      .catch(() => undefined);
  }, [readOnly, session, props.sessionRef, props.client, loadHandoffs]);

  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === "visible") void loadHandoffAutoStatus();
    };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [loadHandoffAutoStatus]);

  const latestHandoffEvent = useMemo(() => {
    let latest: HubEvent | undefined;
    for (const event of props.events) {
      if (
        event.type !== "handoff.created" &&
        event.type !== "handoff.updated"
      ) {
        continue;
      }
      if (event.sessionRef !== props.sessionRef) continue;
      if (!latest || event.seq > latest.seq) latest = event;
    }
    return latest;
  }, [props.events, props.sessionRef]);
  const handoffLiveSeq = latestHandoffEvent?.seq ?? 0;
  useEffect(() => {
    if (!handoffLiveSeq) return;
    void loadHandoffs().catch(() => undefined);
    void loadHandoffAutoStatus();
    if (latestHandoffEvent?.type !== "handoff.updated") return;
    const handoff = (latestHandoffEvent.data as { handoff?: Handoff } | undefined)
      ?.handoff;
    if (handoff?.status !== "cancelled") return;
    setHandoffAbortNotice(
      handoff.cancelReason === "session-advanced"
        ? "Pending handoff cancelled because the session moved on."
        : "Handoff cancelled.",
    );
  }, [handoffLiveSeq, latestHandoffEvent, loadHandoffs, loadHandoffAutoStatus]);

  useEffect(() => {
    if (!handoffNotice) return;
    const timer = window.setTimeout(() => setHandoffNotice(""), 4_000);
    return () => window.clearTimeout(timer);
  }, [handoffNotice]);

  useEffect(() => {
    if (!handoffAbortNotice) return;
    const timer = window.setTimeout(() => setHandoffAbortNotice(""), 6_000);
    return () => window.clearTimeout(timer);
  }, [handoffAbortNotice]);

  const sendHandoff = async (handoff: Handoff) => {
    const message = (handoffDrafts[handoff.id] ?? handoff.message).trim();
    if (!message) return;
    setHandoffBusy(handoff.id);
    setHandoffError(undefined);
    try {
      const next = await props.client.approveHandoff(handoff.id, message);
      if (next.status === "sent") {
        setHandoffs((current) =>
          current.map((entry) => (entry.id === next.id ? next : entry)),
        );
        setHandoffNotice(`Handoff sent to ${next.targetTitle}.`);
      } else {
        setHandoffs((current) =>
          current.map((entry) => (entry.id === next.id ? next : entry)),
        );
        setHandoffError(next.error ?? "The handoff could not be sent.");
      }
    } catch (reason) {
      setHandoffError(
        reason instanceof Error
          ? reason.message
          : "The handoff could not be sent.",
      );
    } finally {
      setHandoffBusy(undefined);
    }
  };

  const setHandoffAuto = async (handoff: Handoff, value: boolean) => {
    setHandoffBusy(handoff.id);
    setHandoffError(undefined);
    try {
      const next = await props.client.setHandoffAuto(handoff.id, value);
      setHandoffs((current) =>
        current.map((entry) => (entry.id === next.id ? next : entry)),
      );
    } catch (reason) {
      setHandoffError(
        reason instanceof Error
          ? reason.message
          : "The thread setting could not be saved.",
      );
    } finally {
      setHandoffBusy(undefined);
    }
  };

  const cancelHandoff = async (handoff: Handoff) => {
    setHandoffBusy(handoff.id);
    setHandoffError(undefined);
    try {
      await props.client.cancelHandoff(handoff.id);
      setHandoffs((current) =>
        current.filter((entry) => entry.id !== handoff.id),
      );
    } catch (reason) {
      setHandoffError(
        reason instanceof Error ? reason.message : "The handoff could not be cancelled.",
      );
    } finally {
      setHandoffBusy(undefined);
    }
  };

  const inboxLiveSeq =
    props.events.find(
      (event) =>
        (event.sessionRef === undefined ||
          event.sessionRef === props.sessionRef) &&
        (event.type === "session.updated" ||
          event.type === "message.created" ||
          event.type === "resync"),
    )?.seq ?? 0;
  useEffect(() => {
    if (!inboxSupported || !inboxLiveSeq) return;
    const timer = window.setTimeout(() => {
      void refreshInbox();
    }, 600);
    return () => window.clearTimeout(timer);
  }, [inboxSupported, inboxLiveSeq, refreshInbox]);

  useEffect(() => {
    if (queuedItems.length === 0) setQueuedOpen(false);
  }, [queuedItems.length]);

  useEffect(() => {
    if (!toolsOpen) return;
    const onPointerDown = (event: PointerEvent) => {
      if (!toolsRef.current?.contains(event.target as Node)) {
        setToolsOpen(false);
      }
    };
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setToolsOpen(false);
      toolsToggleRef.current?.focus();
    };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [toolsOpen]);

  useEffect(() => {
    setToolsOpen(false);
    setContextOpen(false);
  }, [props.sessionRef]);

  useEffect(() => {
    const mq = window.matchMedia("(max-width: 360px)");
    const onChange = () => setNarrow(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  useEffect(() => {
    const mq = window.matchMedia("(max-width: 420px)");
    const onChange = () => setCompact(mq.matches);
    mq.addEventListener("change", onChange);
    return () => mq.removeEventListener("change", onChange);
  }, []);

  useLayoutEffect(() => {
    if (FIELD_SIZING_SUPPORTED) return;
    const input = composerInputRef.current;
    if (!input) return;
    input.style.height = "auto";
    const height = Math.min(input.scrollHeight, 180);
    input.style.height = `${height}px`;
    // The transcript only needs re-pinning when the composer actually changed
    // height. Leaving it alone otherwise keeps a keystroke from writing layout
    // and firing a scroll on every character.
    if (height === composerHeightRef.current) return;
    composerHeightRef.current = height;
    // Growing the composer shrinks the transcript. Keep the reader pinned to
    // the bottom when that is where they were before typing; otherwise leave
    // their scroll position alone.
    const scroller = transcriptRef.current;
    if (scroller && atBottomRef.current && !stepPanelOpen) {
      scroller.scrollTop = scroller.scrollHeight;
    }
  }, [draft, stepPanelOpen]);

  useEffect(() => {
    if (!contextOpen) return;
    const previous = contextChipRef.current;
    contextCloseRef.current?.focus();
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        setContextOpen(false);
        return;
      }
      trapTabKey(event, contextSheetRef.current);
    };
    document.addEventListener("keydown", onKeyDown);
    const mq = window.matchMedia("(min-width: 761px)");
    const onMediaChange = () => {
      if (mq.matches) setContextOpen(false);
    };
    mq.addEventListener("change", onMediaChange);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      mq.removeEventListener("change", onMediaChange);
      previous?.focus();
    };
  }, [contextOpen]);

  const suggestPrefetchKey = useCallback(() => {
    const last = messages.at(-1);
    return `${props.sessionRef}:${session?.updatedAt ?? 0}:${messages.length}:${last?.id ?? ""}`;
  }, [messages, props.sessionRef, session?.updatedAt]);

  useEffect(() => {
    const onChange = () =>
      setDocumentVisible(document.visibilityState === "visible");
    document.addEventListener("visibilitychange", onChange);
    return () => document.removeEventListener("visibilitychange", onChange);
  }, []);

  // Warm the hub cache for the session the reader is looking at. The result is
  // discarded; Suggest still renders its own loading state if the context
  // changed since the prefetch. Failures stay silent.
  useEffect(() => {
    if (!suggestEnabled || running || !documentVisible || messages.length === 0) {
      return;
    }
    const key = suggestPrefetchKey();
    if (prefetchedSuggestKey.current === key) return;
    suggestPrefetchTimer.current = window.setTimeout(() => {
      suggestPrefetchTimer.current = undefined;
      if (document.visibilityState !== "visible") return;
      prefetchedSuggestKey.current = key;
      void props.client
        .replyOptions(props.sessionRef, "reply")
        .catch(() => undefined);
    }, 1_000);
    return () => {
      if (suggestPrefetchTimer.current) {
        window.clearTimeout(suggestPrefetchTimer.current);
        suggestPrefetchTimer.current = undefined;
      }
    };
  }, [
    documentVisible,
    messages.length,
    props.client,
    props.sessionRef,
    running,
    suggestEnabled,
    suggestPrefetchKey,
  ]);

  const getScroller = () => transcriptRef.current;

  const isAtBottom = () => {
    const scroller = getScroller();
    if (!scroller) return true;
    return scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 80;
  };

  const updateScrollState = useCallback(() => {
    const scroller = getScroller();
    if (!scroller) return;
    const max = scroller.scrollHeight - scroller.clientHeight;
    const overflows = max > 2;
    const atTop = scroller.scrollTop <= 2;
    const atEnd = scroller.scrollTop >= max - 2;
    scroller.classList.toggle("has-above", overflows && !atTop);
    scroller.classList.toggle("has-below", overflows && !atEnd);
    setScrollable(overflows);
    setShowJump(overflows && !atEnd);
    if (restoreScroll.current) {
      atBottomRef.current = false;
    } else if (!stepPanelOpen) {
      const nextAtBottom =
        scroller.scrollHeight - scroller.scrollTop - scroller.clientHeight < 80;
      atBottomRef.current = nextAtBottom;
      setAtBottom(nextAtBottom);
    }
  }, [stepPanelOpen]);

  const finishScrollRestore = useCallback(() => {
    if (!restoreScroll.current) return;
    restoreScroll.current = false;
    requestAnimationFrame(() => updateScrollState());
  }, [updateScrollState]);

  const jumpToLatest = () => {
    const scroller = getScroller();
    if (!scroller) return;
    atBottomRef.current = true;
    setAtBottom(true);
    scroller.scrollTo({
      top: scroller.scrollHeight,
      behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
        ? "auto"
        : "smooth",
    });
    // The transcript can grow while the smooth scroll runs (streaming text or
    // a newly loaded page). Re-pin once it settles so the pill and divider
    // cannot be left visible just short of the true bottom.
    if (jumpTimer.current) window.clearTimeout(jumpTimer.current);
    jumpTimer.current = window.setTimeout(() => {
      jumpTimer.current = undefined;
      if (!scroller.isConnected) return;
      scroller.scrollTop = scroller.scrollHeight;
      atBottomRef.current = true;
      setAtBottom(true);
      updateScrollState();
    }, 600);
  };

  useLayoutEffect(() => {
    const bar = focusBarRef.current;
    if (!bar) {
      setFocusBarHeight(0);
      return;
    }
    const update = () => setFocusBarHeight(bar.getBoundingClientRect().height);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(bar);
    return () => observer.disconnect();
  }, [messageBarDismissed, props.messageID]);

  useEffect(
    () => () => {
      if (jumpTimer.current) window.clearTimeout(jumpTimer.current);
    },
    [],
  );

  const cleanupDictation = useCallback(() => {
    if (dictationStopTimer.current) {
      clearTimeout(dictationStopTimer.current);
      dictationStopTimer.current = undefined;
    }
    dictationAbort.current?.abort();
    dictationAbort.current = null;

    const recorder = dictationRecorder.current;
    if (recorder && recorder.state !== "inactive") {
      recorder.onstop = null;
      try {
        recorder.stop();
      } catch {
        // The recorder may already be tearing down.
      }
    }
    dictationRecorder.current = null;
    stopMediaStream(dictationStream.current);
    dictationStream.current = null;
    dictationChunks.current = [];
  }, []);

  async function transcribeDictation() {
    const recorder = dictationRecorder.current;
    const mimeType =
      recorder?.mimeType || pickAudioMimeType() || "audio/webm";
    const chunks = dictationChunks.current;
    dictationChunks.current = [];
    dictationRecorder.current = null;

    const blob = new Blob(chunks, { type: mimeType });
    if (blob.size === 0) {
      setDictation({
        phase: "error",
        message: "No audio was captured. Try again.",
      });
      return;
    }

    const controller = new AbortController();
    dictationAbort.current = controller;
    setDictation({ phase: "transcribing" });
    try {
      const result = await props.client.transcribe(blob, {
        signal: controller.signal,
      });
      if (controller.signal.aborted) return;
      const text = result.text.trim();
      if (!text) {
        setDictation({
          phase: "error",
          message: "No speech was detected. Try again.",
        });
        return;
      }
      updateDraft(appendTranscript(draftRef.current, text));
      setDictation({ phase: "idle" });
    } catch (reason) {
      if (controller.signal.aborted) return;
      setDictation({
        phase: "error",
        message:
          reason instanceof Error
            ? reason.message
            : "Unable to transcribe the recording.",
      });
    } finally {
      if (dictationAbort.current === controller) dictationAbort.current = null;
    }
  }

  async function startDictation() {
    if (!dictationSupported || dictationBusy) return;
    setDictation({ phase: "starting" });
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      if (!dictationMounted.current) {
        stopMediaStream(stream);
        return;
      }
      const mimeType = pickAudioMimeType();
      const recorder = mimeType
        ? new MediaRecorder(stream, { mimeType })
        : new MediaRecorder(stream);
      dictationStream.current = stream;
      dictationRecorder.current = recorder;
      dictationChunks.current = [];
      recorder.ondataavailable = (event) => {
        if (event.data.size > 0) dictationChunks.current.push(event.data);
      };
      recorder.onerror = () => {
        cleanupDictation();
        setDictation({
          phase: "error",
          message: "Recording failed. Check the microphone and try again.",
        });
      };
      recorder.onstop = () => {
        void transcribeDictation();
      };
      recorder.start(250);
      setDictation({ phase: "recording", startedAt: Date.now() });
    } catch (reason) {
      cleanupDictation();
      setDictation({ phase: "error", message: microphoneErrorMessage(reason) });
    }
  }

  function stopDictation() {
    const recorder = dictationRecorder.current;
    if (recorder && recorder.state !== "inactive") {
      setDictation({ phase: "transcribing" });
      recorder.stop();
    }
    stopMediaStream(dictationStream.current);
    dictationStream.current = null;
  }

  dictationStopRef.current = stopDictation;

  useEffect(() => {
    let cancelled = false;
    void props.client
      .assistantSettings()
      .then((view) => {
        if (cancelled) return;
        setDictationEnabled(view.transcription.enabled);
        setSpeechEnabled(view.speech.enabled);
        setSpeechConfigFingerprint(
          [
            view.speech.baseUrl,
            view.speech.model,
            view.speech.voice,
            view.speech.format,
            view.speech.speed,
            view.speech.instruct,
            view.speech.languageVoices.zh,
            view.speech.languageVoices.ja,
            view.speech.summarize,
            view.speech.alwaysSummarize,
            view.reply.enabled,
            view.reply.baseUrl,
            view.reply.model,
            view.reply.disableThinking,
          ].join("|"),
        );
        setSuggestEnabled(
          view.reply.enabled &&
            view.reply.baseUrl.trim().length > 0 &&
            view.reply.model.trim().length > 0,
        );
      })
      .catch(() => {
        if (!cancelled) {
          setDictationEnabled(false);
          setSpeechEnabled(false);
          setSuggestEnabled(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [props.client]);

  useEffect(() => {
    const completed = messages.filter(
      (message) =>
        message.role === "assistant" &&
        !message.streaming &&
        Boolean(messageCopyText(message)),
    );
    let tracker = autoSpeakTracker.current;
    if (!tracker || tracker.sessionRef !== props.sessionRef) {
      autoSpeakTracker.current = {
        sessionRef: props.sessionRef,
        seen: new Set(completed.map((message) => message.id)),
        since: Date.now(),
      };
      return;
    }

    const newest = completed[completed.length - 1];
    if (!newest) return;
    if (tracker.seen.has(newest.id)) {
      for (const message of completed) tracker.seen.add(message.id);
      return;
    }
    // Cached history can arrive after the first effect. Do not speak it just
    // because the session opened.
    if (newest.createdAt < tracker.since - 5_000) {
      for (const message of completed) tracker.seen.add(message.id);
      return;
    }
    if (!session) return;
    if (session.status === "running") {
      for (const message of completed.slice(0, -1)) {
        tracker.seen.add(message.id);
      }
      return;
    }

    const text = messageCopyText(newest);
    tracker.seen.add(newest.id);
    for (const message of completed) tracker.seen.add(message.id);
    if (
      !autoSpeak ||
      !speechEnabled ||
      headphones.status !== "detected" ||
      !documentVisible ||
      !text
    ) {
      return;
    }
    const active = getSpeechPlayback();
    if (
      active &&
      active.phase !== "finished" &&
      active.phase !== "error"
    ) {
      return;
    }
    void playSpeech(props.client, {
      messageId: newest.id,
      sessionRef: props.sessionRef,
      sessionTitle: session.title,
      text,
    });
  }, [
    messages,
    session,
    autoSpeak,
    speechEnabled,
    headphones.status,
    documentVisible,
    props.client,
    props.sessionRef,
  ]);

  useEffect(() => {
    dictationMounted.current = true;
    return () => {
      dictationMounted.current = false;
    };
  }, []);

  useEffect(() => {
    const onOnline = () => setOnline(true);
    const onOffline = () => setOnline(false);
    window.addEventListener("online", onOnline);
    window.addEventListener("offline", onOffline);
    return () => {
      window.removeEventListener("online", onOnline);
      window.removeEventListener("offline", onOffline);
    };
  }, []);

  useEffect(() => {
    setDictation({ phase: "idle" });
    setDictationElapsedMs(0);
    return () => cleanupDictation();
  }, [props.sessionRef, cleanupDictation]);

  useEffect(() => {
    setSuggestions([]);
    setSuggestState("idle");
    setSuggestError(undefined);
  }, [props.sessionRef]);

  useEffect(() => {
    if (dictation.phase !== "recording") {
      setDictationElapsedMs(0);
      return;
    }
    const startedAt = dictation.startedAt;
    setDictationElapsedMs(Date.now() - startedAt);
    const timer = window.setInterval(() => {
      setDictationElapsedMs(Date.now() - startedAt);
    }, 1_000);
    return () => window.clearInterval(timer);
  }, [dictation]);

  useEffect(() => {
    if (dictation.phase !== "recording") return;
    const remaining = Math.max(
      0,
      MAX_DICTATION_MS - (Date.now() - dictation.startedAt),
    );
    dictationStopTimer.current = window.setTimeout(() => {
      dictationStopRef.current();
    }, remaining);
    return () => {
      if (dictationStopTimer.current) {
        clearTimeout(dictationStopTimer.current);
        dictationStopTimer.current = undefined;
      }
    };
  }, [dictation]);

  const refreshHistory = useCallback(async () => {
    if (!sessionProvider?.capabilities.undo) {
      setHistory(undefined);
      return;
    }
    try {
      setHistory(await props.client.history(props.sessionRef));
    } catch {
      // History is an affordance, not the transcript. Keep the last known
      // state rather than hiding the banner on a transient provider error.
    }
  }, [props.client, props.sessionRef, sessionProvider?.capabilities.undo]);

  const refreshLatest = useCallback(
    async (
      forceBottom = false,
      replace = false,
      full = false,
      rebase = false,
      includeLastAnchor = false,
    ) => {
      // With a live transcript, ask only for messages after the newest one we
      // already hold. Rebase fetches the fresh latest page and drops cached
      // rows inside that window that the provider no longer has.
      let anchor: string | undefined;
      let includeLast = false;
      if (!replace && !full && !rebase) {
        const list = messagesRef.current;
        for (let index = list.length - 1; index >= 0; index -= 1) {
          const message = list[index]!;
          if (!isOptimisticMessage(message)) {
            anchor = message.id;
            // A live completion snapshot can be partial (for example v2
            // session events carry no tool parts); session.updated refreshes
            // must include the anchor so the authoritative message replaces it.
            includeLast = includeLastAnchor || message.streaming === true;
            break;
          }
        }
      }
      const requestSeq = ++refreshSeq.current;
      const sessionPromise = props.client
        .session(props.sessionRef)
        .then((nextSession) => {
          if (requestSeq === refreshSeq.current) {
            setSession(nextSession);
            writeSessionCache(nextSession);
          }
          return nextSession;
        });
      const [nextSession, page] = await Promise.all([
        sessionPromise,
        props.client.messages(props.sessionRef, {
          limit: MESSAGE_PAGE_SIZE,
          order: "desc",
          ...(anchor ? { after: anchor } : {}),
          ...(includeLast ? { includeLast: true } : {}),
        }),
      ]);
      if (requestSeq !== refreshSeq.current) return nextSession;
      const latest = [...page.data].reverse();
      const stick =
        (forceBottom || isAtBottom()) &&
        !restoreScroll.current &&
        !messageIDRef.current;
      setError(undefined);
      setMessages((current) => {
        if (replace) return boundTranscript(latest);
        if (rebase) {
          return boundTranscript(mergeHydratedPage(current, latest));
        }
        if (anchor) {
          return latest.length === 0
            ? current
            : boundTranscript(mergeMessageUpdates(current, latest));
        }
        return boundTranscript(mergeLatestPage(current, latest));
      });
      setOlderCursor((current) =>
        replace || rebase
          ? page.cursor.next
          : anchor
            ? current
            : current ?? page.cursor.next,
      );
      if (stick) pendingScroll.current = { mode: "bottom" };
      return nextSession;
    },
    [props.client, props.sessionRef],
  );

  useEffect(() => {
    if (loading) return;
    let cancelled = false;
    setHistory(undefined);
    setHistoryError(undefined);
    setHistoryNotice(undefined);
    setHistoryFilesOpen(false);
    setHistoryPromptOpen(false);
    setHistoryConfirmOpen(false);
    if (!sessionProvider?.capabilities.undo) return;
    void props.client
      .history(props.sessionRef)
      .then((next) => {
        if (!cancelled) setHistory(next);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [
    loading,
    props.client,
    props.sessionRef,
    sessionProvider?.capabilities.undo,
  ]);

  useEffect(() => {
    if (!historyNotice || history?.staged) return;
    const timer = window.setTimeout(() => setHistoryNotice(undefined), 4_000);
    return () => window.clearTimeout(timer);
  }, [historyNotice, history?.staged]);

  const retryTranscript = useCallback(async () => {
    if (retryingTranscript) return;
    setRetryingTranscript(true);
    try {
      await refreshLatest(true);
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : "Unable to load the transcript",
      );
    } finally {
      setRetryingTranscript(false);
    }
  }, [refreshLatest, retryingTranscript]);

  useEffect(
    () =>
      subscribeQueueResults(({ idempotencyKey, status, error }) => {
        setMessages((current) =>
          current.map((message) => {
            const payload = optimisticSend(message);
            if (!payload || payload.idempotencyKey !== idempotencyKey) {
              return message;
            }
            return status === "sent"
              ? updateOptimisticStatus(message, "sent")
              : updateOptimisticStatus(message, "failed", error);
          }),
        );
        if (status === "sent") {
          window.setTimeout(
            () => void refreshLatest(true).catch(() => undefined),
            300,
          );
        }
      }),
    [refreshLatest],
  );

  const loadOlder = useCallback(async () => {
    const remaining = MAX_LOADED_MESSAGES - messageCountRef.current;
    if (!olderCursor || loadingOlder || remaining <= 0) return;
    setLoadingOlder(true);
    setError(undefined);
    try {
      const page = await props.client.messages(props.sessionRef, {
        limit: Math.min(OLDER_MESSAGE_PAGE_SIZE, remaining),
        order: "desc",
        cursor: olderCursor,
      });
      const raw = [...page.data].reverse();
      const older = raw.length > remaining ? raw.slice(-remaining) : raw;
      setMessages((current) => {
        const seen = new Set(current.map((message) => message.id));
        let prepend = older.filter((message) => !seen.has(message.id));
        const room = Math.max(0, MAX_LOADED_MESSAGES - current.length);
        if (prepend.length > room) prepend = prepend.slice(-room);
        return prepend.length > 0
          ? boundTranscript([...prepend, ...current])
          : current;
      });
      setOlderCursor(page.cursor.next);
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Unable to load older messages");
    } finally {
      setLoadingOlder(false);
    }
  }, [olderCursor, loadingOlder, props.client, props.sessionRef]);

  useEffect(() => {
    lookupRunRef.current += 1;
    lookupMessageRef.current = undefined;
    setMessageLookup("idle");
    setMessageBarDismissed(false);
    if (props.messageID) {
      // A focused message is not a bottom-following view; keep scroll intents
      // from snapping back to the latest turn while the target loads/unrolls.
      atBottomRef.current = false;
      setAtBottom(false);
    }
    return () => {
      lookupRunRef.current += 1;
    };
  }, [props.messageID, props.sessionRef]);

  useEffect(() => {
    const target = props.messageID;
    if (!target) return;
    if (loading) return;
    if (messages.some((message) => message.id === target)) {
      lookupMessageRef.current = target;
      setMessageLookup("idle");
      return;
    }
    if (lookupMessageRef.current === target) return;
    if (!olderCursor || messages.length >= MAX_LOADED_MESSAGES) {
      lookupMessageRef.current = target;
      setMessageLookup("missing");
      return;
    }
    lookupMessageRef.current = target;
    setMessageLookup("loading");
    const run = ++lookupRunRef.current;
    let cursor: string | null = olderCursor;
    let loadedCount = messages.length;
    const knownIds = new Set(messages.map((message) => message.id));
    void (async () => {
      let found = false;
      for (
        let pageIndex = 0;
        pageIndex < MAX_MESSAGE_LOOKUP_PAGES &&
        cursor &&
        loadedCount < MAX_LOADED_MESSAGES;
        pageIndex += 1
      ) {
        const remaining = MAX_LOADED_MESSAGES - loadedCount;
        const page = await props.client.messages(props.sessionRef, {
          limit: Math.min(OLDER_MESSAGE_PAGE_SIZE, remaining),
          order: "desc",
          cursor,
        });
        if (lookupRunRef.current !== run) return;
        const raw = [...page.data].reverse();
        if (raw.length === 0) {
          cursor = null;
          break;
        }
        let fresh = raw.filter((message) => !knownIds.has(message.id));
        const room = Math.max(0, MAX_LOADED_MESSAGES - loadedCount);
        if (fresh.length > room) fresh = fresh.slice(-room);
        for (const message of fresh) knownIds.add(message.id);
        loadedCount += fresh.length;
        if (fresh.length > 0) {
          setMessages((current) => {
            const seen = new Set(current.map((message) => message.id));
            let prepend = fresh.filter((message) => !seen.has(message.id));
            const capacity = Math.max(0, MAX_LOADED_MESSAGES - current.length);
            if (prepend.length > capacity) prepend = prepend.slice(-capacity);
            return prepend.length > 0
              ? boundTranscript([...prepend, ...current])
              : current;
          });
        }
        cursor = page.cursor.next;
        setOlderCursor(cursor);
        if (raw.some((message) => message.id === target)) {
          found = true;
          break;
        }
        if (loadedCount >= MAX_LOADED_MESSAGES) break;
      }
      if (lookupRunRef.current !== run) return;
      setOlderCursor(cursor);
      setMessageLookup(found ? "idle" : "missing");
    })().catch((reason) => {
      if (lookupRunRef.current !== run) return;
      setMessageLookup("missing");
      setError(
        reason instanceof Error
          ? reason.message
          : "Unable to locate the message",
      );
    });
  }, [
    loading,
    messages,
    olderCursor,
    props.client,
    props.messageID,
    props.sessionRef,
  ]);

  const forkFromMessage = useCallback(
    async (message: Message) => {
      if (forkingMessageID) return;
      setForkingMessageID(message.id);
      setError(undefined);
      try {
        const forked = await props.client.forkSession(props.sessionRef, {
          before: message.id,
        });
        props.onOpenSession(forked.ref);
      } catch (reason) {
        setError(
          reason instanceof Error
            ? reason.message
            : "Unable to fork this session",
        );
      } finally {
        setForkingMessageID(undefined);
      }
    },
    [
      forkingMessageID,
      props.client,
      props.onOpenSession,
      props.sessionRef,
    ],
  );

  const refreshBranches = useCallback(async () => {
    if (!branchesSupported) {
      setBranches([]);
      return;
    }
    try {
      setBranches(await props.client.branches(props.sessionRef));
    } catch {
      setBranches([]);
    }
  }, [branchesSupported, props.client, props.sessionRef]);

  useEffect(() => {
    if (loading) return;
    void refreshBranches();
  }, [loading, refreshBranches]);

  const refreshFileRoots = useCallback(async () => {
    if (!sessionProvider?.capabilities.files) {
      setPreviewRoots([]);
      return;
    }
    try {
      setPreviewRoots(await props.client.fileRoots(props.sessionRef));
    } catch {
      setPreviewRoots([]);
    }
  }, [props.client, props.sessionRef, sessionProvider?.capabilities.files]);

  useEffect(() => {
    if (loading) return;
    void refreshFileRoots();
  }, [loading, refreshFileRoots]);

  const retryMessage = async (messageId: string) => {
    if (retryBusy) throw new Error("A retry is already running.");
    setRetryBusy(messageId);
    setBranchError(undefined);
    try {
      await props.client.retryMessage(props.sessionRef, messageId);
      await refreshLatest(true, true);
      await refreshBranches();
      void refreshHistory();
      atBottomRef.current = true;
      setAtBottom(true);
    } catch (reason) {
      throw reason instanceof Error
        ? reason
        : new Error("Unable to retry the message.");
    } finally {
      setRetryBusy(undefined);
    }
  };

  const undoLastTurn = async () => {
    if (!historySupported || historyBusy) return;
    setToolsOpen(false);
    setHistoryBusy("undo");
    setHistoryError(undefined);
    setHistoryNotice(undefined);
    setHistoryFilesOpen(false);
    setHistoryPromptOpen(false);
    setHistoryConfirmOpen(false);
    try {
      const previousPrompt = history?.prompt?.text;
      const next = await props.client.undoLastTurn(props.sessionRef);
      setHistory(next);
      const text = next.prompt?.text ?? "";
      // A draft the previous undo restored is not user text: replace it so a
      // second undo shows the turn that is now undone.
      const untouched = !draftRef.current.trim() || draftRef.current === previousPrompt;
      if (text && untouched) {
        updateDraft(text);
        setHistoryNotice("Prompt restored to the composer.");
      } else if (text) {
        setHistoryNotice("Draft kept. Show prompt to insert the undone prompt.");
      }
      pendingScroll.current = { mode: "bottom" };
      atBottomRef.current = true;
      setAtBottom(true);
    } catch (reason) {
      setHistoryError(
        reason instanceof Error
          ? reason.message
          : "Unable to undo the last turn.",
      );
    } finally {
      setHistoryBusy(undefined);
    }
  };

  const redoLastTurn = async () => {
    if (!historySupported || historyBusy) return;
    const stagedPrompt = history?.prompt?.text;
    setHistoryBusy("redo");
    setHistoryError(undefined);
    setHistoryNotice(undefined);
    try {
      const next = await props.client.redoLastTurn(props.sessionRef);
      setHistory(next);
      setHistoryFilesOpen(false);
      setHistoryPromptOpen(false);
      setHistoryConfirmOpen(false);
      if (stagedPrompt && draftRef.current === stagedPrompt) {
        await discardDraft();
      }
      setHistoryNotice("Turn restored.");
      await refreshLatest(true);
      atBottomRef.current = true;
      setAtBottom(true);
    } catch (reason) {
      setHistoryError(
        reason instanceof Error
          ? reason.message
          : "Unable to redo the last turn.",
      );
    } finally {
      setHistoryBusy(undefined);
    }
  };

  const restoreHistoryFiles = async () => {
    if (!restoreFilesSupported || historyRestoring) return;
    setHistoryRestoring(true);
    setHistoryError(undefined);
    setHistoryNotice(undefined);
    try {
      const next = await props.client.restoreHistoryFiles(props.sessionRef);
      setHistory(next);
      setHistoryConfirmOpen(false);
      setHistoryNotice("Files restored.");
    } catch (reason) {
      setHistoryError(
        reason instanceof Error ? reason.message : "Unable to restore files.",
      );
    } finally {
      setHistoryRestoring(false);
    }
  };

  const continueTurn = async (messageId: string) => {
    if (continueBusy || sending) return;
    setContinueBusy(messageId);
    setBranchError(undefined);
    setSendError(undefined);
    try {
      await props.client.sendMessage(props.sessionRef, {
        text: "Continue from where you left off.",
      });
      setSession((current) =>
        current ? { ...current, status: "running" } : current,
      );
      await refreshLatest(true);
      atBottomRef.current = true;
      setAtBottom(true);
    } catch (reason) {
      setBranchError(
        reason instanceof Error
          ? reason.message
          : "Unable to continue the session.",
      );
    } finally {
      setContinueBusy(undefined);
    }
  };

  const switchBranch = async (point: BranchPoint, siblingId: string) => {
    if (branchBusy) return;
    setBranchBusy(point.messageId);
    setBranchError(undefined);
    try {
      await props.client.switchBranch(props.sessionRef, siblingId);
      await refreshLatest(true, true);
      await refreshBranches();
      void refreshHistory();
      atBottomRef.current = true;
      setAtBottom(true);
    } catch (reason) {
      setBranchError(
        reason instanceof Error
          ? reason.message
          : "Unable to switch the branch.",
      );
    } finally {
      setBranchBusy(undefined);
    }
  };

  const suggestReplies = async () => {
    if (!suggestEnabled || suggestState === "loading" || sending) return;
    if (suggestPrefetchTimer.current) {
      window.clearTimeout(suggestPrefetchTimer.current);
      suggestPrefetchTimer.current = undefined;
    }
    prefetchedSuggestKey.current = suggestPrefetchKey();
    setSuggestState("loading");
    setSuggestError(undefined);
    setSuggestions([]);
    try {
      const options = await props.client.replyOptions(
        props.sessionRef,
        "reply",
      );
      // A finished or running turn is still a conversation: show the model's
      // suggestions instead of a "no reply needed" notice.
      const modelOptions = options.data.filter(
        (option) => option.source === "model" && option.text.trim(),
      );
      if (modelOptions.length === 0) {
        setSuggestState("error");
        setSuggestError(
          "No grounded suggestions. Try again or check the reply model.",
        );
        return;
      }
      setSuggestions(modelOptions);
      setSuggestState("idle");
    } catch (reason) {
      setSuggestState("error");
      setSuggestError(
        reason instanceof Error ? reason.message : "Unable to suggest replies",
      );
    }
  };

  const insertSuggestion = (option: ReplyOption) => {
    const text = option.text.trim();
    if (!text) return;
    const current = draftRef.current.trimEnd();
    const next = current ? `${current}\n${text}` : text;
    updateDraft(next);
    setSuggestions([]);
    setSuggestState("idle");
    setSuggestError(undefined);
    requestAnimationFrame(() => {
      const input = document.getElementById(
        "chat-composer-input",
      ) as HTMLTextAreaElement | null;
      if (!input) return;
      input.focus();
      input.setSelectionRange(next.length, next.length);
    });
  };

  const dismissSuggestions = () => {
    setSuggestions([]);
    setSuggestState("idle");
    setSuggestError(undefined);
  };

  const runSuggest = () => {
    setToolsOpen(false);
    void suggestReplies();
  };

  const relayCommandState = useMemo(() => relayCommand(draft), [draft]);
  const pickerQuery = picker?.query ?? "";
  const filteredPickerSessions = useMemo(
    () =>
      picker
        ? filterSessions(
            pickerSessions,
            pickerQuery,
            picker.mode,
            props.sessionRef,
          )
        : [],
    [picker, pickerSessions, pickerQuery, props.sessionRef],
  );
  const pickerProviders = useMemo(
    () =>
      [...new Set(pickerSessions.map((candidate) => candidate.providerID))].sort(),
    [pickerSessions],
  );
  const pickerActive =
    filteredPickerSessions.length === 0
      ? 0
      : Math.min(pickerActiveIndex, filteredPickerSessions.length - 1);
  const pickerTitle =
    picker?.mode === "reference" ? "Reference a session" : "Relay to a session";

  const relayTargetStatus = useMemo(() => {
    if (!relayCommandState) return undefined;
    const query = relayCommandState.query.trim();
    if (!query) {
      return { kind: "incomplete" as const, text: "Choose a relay session." };
    }
    if (query.endsWith(":")) {
      return {
        kind: "incomplete" as const,
        text: `Choose a session under ${query.slice(0, -1)}.`,
      };
    }
    if (!query.includes(":")) {
      return {
        kind: "incomplete" as const,
        text: "Use provider:session-id for a relay target.",
      };
    }
    if (query === props.sessionRef) {
      return {
        kind: "self" as const,
        text: "You can't relay to the current session.",
      };
    }
    if (pickerError) {
      return {
        kind: "unknown" as const,
        text: "Unable to check the relay target.",
      };
    }
    const listed = pickerSessions.find((candidate) => candidate.ref === query);
    if (listed) {
      return {
        kind: "valid" as const,
        text: relayCommandState.hasBody
          ? `Relay to ${listed.title}`
          : `Relay to ${listed.title} · add a message`,
      };
    }
    if (relayLookup?.query === query) {
      if (relayLookup.status === "checking") {
        return { kind: "checking" as const, text: "Checking relay session…" };
      }
      if (relayLookup.status === "invalid") {
        return {
          kind: "unknown" as const,
          text: "No session matches this relay target.",
        };
      }
      return {
        kind: "valid" as const,
        text: relayCommandState.hasBody
          ? `Relay to ${relayLookup.title ?? query}`
          : `Relay to ${relayLookup.title ?? query} · add a message`,
      };
    }
    if (!pickerLoaded.current) {
      return { kind: "checking" as const, text: "Checking relay session…" };
    }
    return { kind: "unknown" as const, text: "No session matches this relay target." };
  }, [
    relayCommandState,
    pickerSessions,
    relayLookup,
    pickerError,
    props.sessionRef,
  ]);

  const relayTokenState: RelayTokenState | undefined = relayTargetStatus
    ? relayTargetStatus.kind === "valid"
      ? "valid"
      : relayTargetStatus.kind === "unknown" ||
          relayTargetStatus.kind === "self"
        ? "invalid"
        : "pending"
    : undefined;

  const pickerRefs = useMemo(
    () => pickerSessions.map((candidate) => candidate.ref),
    [pickerSessions],
  );
  // The token underlay is decoration. Computing it from a deferred draft lets
  // the character commit at full priority and paints the highlight a frame
  // later, instead of doing token work inside the keystroke.
  const highlightDraft = useDeferredValue(draft);
  const highlightRelay = useMemo(
    () => relayCommand(highlightDraft),
    [highlightDraft],
  );
  const inlineHighlight = useMemo(
    () =>
      inlineSegments(highlightDraft, {
        relay:
          highlightRelay && relayTokenState
            ? {
                start: highlightRelay.start,
                end: highlightRelay.end,
                state: relayTokenState,
              }
            : undefined,
        refs: pickerRefs,
      }),
    [highlightDraft, highlightRelay, relayTokenState, pickerRefs],
  );
  // With nothing to underline the layer would only duplicate the draft's text
  // layout and paint, so it is not rendered at all.
  const highlightActive = useMemo(
    () => inlineHighlight.some((segment: InlineSegment) => segment.kind !== "text"),
    [inlineHighlight],
  );
  // The underlay mounts after the textarea may already have scrolled past the
  // 180px cap; start it at the caret's scroll offset instead of the top.
  useLayoutEffect(() => {
    if (!highlightActive) return;
    const input = composerInputRef.current;
    const highlight = highlightRef.current;
    if (!input || !highlight) return;
    highlight.scrollTop = input.scrollTop;
    highlight.scrollLeft = input.scrollLeft;
  }, [highlightActive]);

  const loadPickerSessions = useCallback(async () => {
    if (pickerLoaded.current) return;
    setPickerLoading(true);
    setPickerError(undefined);
    try {
      const page = await props.client.sessions({ limit: 50 });
      setPickerSessions(page.data);
      pickerLoaded.current = true;
    } catch (reason) {
      setPickerError(
        reason instanceof Error
          ? reason.message
          : "Unable to load sessions for a relay.",
      );
    } finally {
      setPickerLoading(false);
    }
  }, [props.client]);

  const pickerOpen = Boolean(picker);

  useEffect(() => {
    if (pickerOpen) void loadPickerSessions();
  }, [pickerOpen, loadPickerSessions]);

  // A new or renamed session invalidates the relay picker snapshot, so opening
  // the picker later refetches instead of offering a stale list.
  const pickerLiveSeq =
    props.events.find(
      (event) =>
        event.type === "session.created" ||
        event.type === "session.updated" ||
        event.type === "resync",
    )?.seq ?? 0;
  useEffect(() => {
    if (!pickerLiveSeq) return;
    pickerLoaded.current = false;
    // A picker or relay token already on screen must not sit on "Checking…"
    // until the next keystroke.
    if (pickerOpen || relayCommandState) void loadPickerSessions();
    // Only a new event tip re-runs this; the refetched list must not.
  }, [pickerLiveSeq, loadPickerSessions]);

  // A loaded draft or a pasted reference should highlight without opening a
  // picker first.
  useEffect(() => {
    if (relayCommandState || draft.includes("@")) {
      void loadPickerSessions();
    }
  }, [draft, relayCommandState, loadPickerSessions]);

  useEffect(() => {
    const query = relayCommandState?.query.trim() ?? "";
    if (!query || query.endsWith(":") || query === props.sessionRef) {
      setRelayLookup(undefined);
      return;
    }
    if (!query.includes(":") || !pickerLoaded.current) return;
    if (pickerSessions.some((candidate) => candidate.ref === query)) {
      setRelayLookup(undefined);
      return;
    }
    let cancelled = false;
    setRelayLookup({ query, status: "checking" });
    const timer = setTimeout(() => {
      void props.client
        .session(query)
        .then((session) => {
          if (cancelled) return;
          if (session.ref === props.sessionRef) {
            setRelayLookup({ query, status: "invalid" });
            return;
          }
          setRelayLookup({
            query,
            status: "valid",
            title: session.title,
          });
        })
        .catch(() => {
          if (cancelled) return;
          setRelayLookup({ query, status: "invalid" });
        });
    }, 350);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [
    relayCommandState,
    pickerSessions,
    props.client,
    props.sessionRef,
  ]);

  const openPicker = (context: PickerContext) => {
    // A complete target is a starting point, not a filter: show the other
    // sessions too so the target can be changed, with the current one active.
    const exact = pickerSessions.find(
      (candidate) => candidate.ref === context.query,
    );
    if (exact) {
      const list = filterSessions(
        pickerSessions,
        "",
        context.mode,
        props.sessionRef,
      );
      setPicker({ ...context, query: "" });
      setPickerActiveIndex(
        Math.max(
          0,
          list.findIndex((candidate) => candidate.ref === exact.ref),
        ),
      );
      return;
    }
    setPicker(context);
    setPickerActiveIndex(0);
  };

  const applyInlineEdit = (
    start: number,
    end: number,
    text: string,
    caret: number,
  ): string => {
    const input = composerInputRef.current;
    if (!input) return "";
    input.focus();
    input.setSelectionRange(start, end);
    inlineEditing.current = true;
    let inserted = false;
    try {
      inserted = document.execCommand("insertText", false, text);
    } catch {
      inserted = false;
    }
    if (!inserted) {
      const next = input.value.slice(0, start) + text + input.value.slice(end);
      const setter = Object.getOwnPropertyDescriptor(
        HTMLTextAreaElement.prototype,
        "value",
      )?.set;
      if (setter) setter.call(input, next);
      else input.value = next;
      input.dispatchEvent(new Event("input", { bubbles: true }));
    }
    inlineEditing.current = false;
    input.setSelectionRange(caret, caret);
    return input.value;
  };

  // Reads the caret from the element, not from `draft`, so its identity stays
  // stable while typing: a new callback on every render would defeat the memo
  // boundary around the transcript. `openPicker` only depends on the two
  // values already listed below.
  const syncPicker = useCallback(() => {
    const input = composerInputRef.current;
    const value = input?.value ?? draftRef.current;
    const caret = input?.selectionStart ?? value.length;
    if (inlineEditing.current) return;
    // A dragged or shift selection is text selection, not a caret in a token.
    if (input && input.selectionStart !== input.selectionEnd) {
      lastPickerSync.current = undefined;
      setPicker(undefined);
      return;
    }
    // Typing fires both change and select for the same position; the second
    // pass would scan the draft again to reach the same answer.
    const synced = lastPickerSync.current;
    if (synced && synced.value === value && synced.caret === caret) return;
    lastPickerSync.current = { value, caret };
    const dismissed = pickerDismissed.current;
    if (dismissed && dismissed.draft === value && dismissed.caret === caret) {
      setPicker(undefined);
      return;
    }
    pickerDismissed.current = undefined;
    const context = pickerContext(value, caret);
    if (context) openPicker(context);
    else setPicker(undefined);
  }, [pickerSessions, props.sessionRef]);

  const closePicker = () => {
    const input = composerInputRef.current;
    pickerDismissed.current = {
      draft: input?.value ?? draft,
      caret: input?.selectionStart ?? draft.length,
    };
    setPicker(undefined);
    requestAnimationFrame(() => composerInputRef.current?.focus());
  };

  const startRelay = () => {
    setToolsOpen(false);
    const input = composerInputRef.current;
    if (!input) return;
    const value = input.value;
    const existing = relayCommand(value);
    if (existing) {
      input.focus();
      pickerDismissed.current = undefined;
      openPicker({
        mode: "relay",
        start: existing.start,
        end: existing.end,
        query: existing.query,
      });
      return;
    }
    const bare = /^(\s*)\/relay\b/i.exec(value);
    if (bare) {
      const at = bare[0].length;
      const next = applyInlineEdit(at, at, " ", at + 1);
      pickerDismissed.current = { draft: next, caret: at + 1 };
    } else {
      const leading = /^\s*/.exec(value)![0].length;
      const next = applyInlineEdit(leading, leading, "/relay ", leading + 7);
      pickerDismissed.current = { draft: next, caret: leading + 7 };
    }
    const command = relayCommand(input.value);
    if (command) {
      openPicker({
        mode: "relay",
        start: command.start,
        end: command.end,
        query: command.query,
      });
    }
  };

  const startReference = () => {
    setToolsOpen(false);
    const input = composerInputRef.current;
    if (!input) return;
    const value = input.value;
    const caret = input.selectionStart ?? value.length;
    const existing = referenceToken(value, caret);
    if (existing) {
      input.focus();
      pickerDismissed.current = undefined;
      openPicker({ mode: "reference", ...existing });
      return;
    }
    const before = value.slice(0, caret);
    const needsSpace = before.length > 0 && !/[\s([{"']$/.test(before);
    const inserted = needsSpace ? " @" : "@";
    const nextCaret = caret + inserted.length;
    applyInlineEdit(caret, caret, inserted, nextCaret);
    const token = referenceToken(input.value, nextCaret);
    if (token) openPicker({ mode: "reference", ...token });
  };

  const choosePickerTarget = (target: Session) => {
    const context = picker;
    if (!context) return;
    const body = draft.slice(context.end);
    const hasBody = body.trim().length > 0;
    let replacement: string;
    if (context.mode === "relay") {
      replacement = hasBody ? target.ref : `${target.ref} `;
    } else {
      const next = draft[context.end] ?? "";
      replacement = next === "" ? `${target.ref} ` : target.ref;
    }
    const nextValue =
      draft.slice(0, context.start) + replacement + draft.slice(context.end);
    let caret = context.start + replacement.length;
    while (caret < nextValue.length && /\s/.test(nextValue[caret]!)) caret += 1;
    applyInlineEdit(context.start, context.end, replacement, caret);
    setPicker(undefined);
    setPickerError(undefined);
    pickerDismissed.current = {
      draft: composerInputRef.current?.value ?? nextValue,
      caret,
    };
    requestAnimationFrame(() => composerInputRef.current?.focus());
  };

  const handleComposerPaste = (event: ClipboardEvent<HTMLTextAreaElement>) => {
    const text = event.clipboardData.getData("text");
    if (!/^\s*\/relay\s+/i.test(text)) return;
    const input = event.currentTarget;
    const current = input.value;
    const command = relayCommand(current);
    const partialRelay =
      /^\s*\/relay\b/i.test(current) && !(command?.hasBody);
    // Pasting a full command over an empty or partial relay command replaces
    // it instead of producing "/relay /relay …". Pasting into a body stays
    // native so prose can be pasted at the caret.
    if (current.trim() && !partialRelay) return;
    event.preventDefault();
    const next = applyInlineEdit(0, current.length, text, text.length);
    const pasted = relayCommand(next);
    if (pasted && !pasted.hasBody) {
      openPicker({
        mode: "relay",
        start: pasted.start,
        end: pasted.end,
        query: pasted.query,
      });
    } else {
      pickerDismissed.current = { draft: next, caret: text.length };
      setPicker(undefined);
    }
  };

  const toggleDictation = () => {
    setToolsOpen(false);
    if (dictation.phase === "recording") stopDictation();
    else void startDictation();
  };

  const send = async (override?: SendDelivery) => {
    setToolsOpen(false);
    const text = draft.trim();
    const sentStaged = stagedAttachmentsRef.current;
    const uploadedAttachments = sentStaged.flatMap((item) =>
      item.uploaded ? [item.uploaded] : [],
    );
    const optimisticAttachments = sentStaged.flatMap((item) =>
      item.uploaded
        ? [
            {
              ...item.uploaded,
              ...(item.previewUrl ? { previewUrl: item.previewUrl } : {}),
            },
          ]
        : [],
    );
    const attachmentIDs = uploadedAttachments.map(
      (attachment) => attachment.id,
    );
    if (
      (!text && attachmentIDs.length === 0) ||
      sending ||
      selectionSaving ||
      dictationBusy ||
      uploadingAttachments > 0 ||
      (running && !canSteer && !canQueue)
    ) {
      return;
    }
    if (workspaceBlocked) {
      setSendError(
        workspaceArchived
          ? "Restore this session to continue."
          : "Move this session to continue.",
      );
      return;
    }
    if (readOnly) {
      setSendError(
        `This chat is read-only. It is owned by ${
          sessionOrigin ?? "another surface"
        }; reply there to continue.`,
      );
      return;
    }
    if (
      relayTargetStatus &&
      (relayTargetStatus.kind === "incomplete" ||
        relayTargetStatus.kind === "checking" ||
        relayTargetStatus.kind === "unknown" ||
        relayTargetStatus.kind === "self")
    ) {
      setSendError(relayTargetStatus.text);
      return;
    }
    if (/^\s*\/relay\b/i.test(text) && !/^\s*\/relay\s+\S+\s+[\s\S]+$/i.test(text)) {
      setSendError("Use /relay <session> <message>.");
      return;
    }
    // Send always means steer while a steer-capable agent runs. Queue is an
    // explicit secondary action, never a mode that changes Send's meaning.
    const delivery: SendDelivery | undefined = running
      ? (override ?? (canSteer ? "steer" : canQueue ? "queue" : undefined))
      : undefined;
    const queueDelivery =
      delivery === "queue" && running && canQueue;
    const historyWasStaged = Boolean(history?.staged);
    const sentStagedIds = new Set(sentStaged.map((item) => item.localId));
    const clearSentAttachments = () => {
      replaceStaged((current) =>
        current.filter((item) => !sentStagedIds.has(item.localId)),
      );
    };
    setSending(true);
    setSendError(undefined);

    let idempotencyKey: string;
    let created: Message;
    try {
      idempotencyKey = createID();
      created = createOptimisticMessage({
        sessionRef: props.sessionRef,
        text,
        attachments: optimisticAttachments,
        idempotencyKey,
      });
    } catch (reason) {
      setSendError(promptFailure(reason));
      setSending(false);
      return;
    }

    let appended = false;
    const queue = () => {
      enqueueSend({
        id: created.id,
        sessionRef: props.sessionRef,
        text,
        attachments: uploadedAttachments,
        idempotencyKey,
        createdAt: created.createdAt,
        ...(delivery ? { delivery } : {}),
      });
      if (appended) {
        setMessages((current) =>
          current.map((message) =>
            message.id === created.id
              ? updateOptimisticStatus(message, "queued")
              : message,
          ),
        );
      } else {
        appended = true;
        setMessages((current) =>
          boundTranscript([
            ...current,
            updateOptimisticStatus(created, "queued"),
          ]),
        );
        pendingScroll.current = { mode: "bottom" };
      }
    };

    try {
      if (!queueDelivery) {
        appended = true;
        setMessages((current) => boundTranscript([...current, created]));
        pendingScroll.current = { mode: "bottom" };
        clearSentAttachments();
      }
      await discardDraft();
      dismissSuggestions();

      if (!isOnline()) {
        clearSentAttachments();
        queue();
        return;
      }

      await props.client.sendMessage(
        props.sessionRef,
        {
          text,
          ...(attachmentIDs.length > 0 ? { attachments: attachmentIDs } : {}),
          ...(delivery ? { delivery } : {}),
        },
        { idempotencyKey },
      );
      playSoundCue("sent");
      clearSentAttachments();
      if (queueDelivery) {
        await refreshInbox();
      } else if (appended) {
        setMessages((current) =>
          current.map((message) =>
            message.id === created.id
              ? updateOptimisticStatus(message, "sent")
              : message,
          ),
        );
        void refreshInbox();
      }
      setSession((current) => (current ? { ...current, status: "running" } : current));
      setHistoryNotice(undefined);
      window.setTimeout(() => {
        void refreshLatest(true, historyWasStaged).catch(() => undefined);
        void refreshBranches();
        void refreshHistory();
      }, 500);
    } catch (reason) {
      if (shouldQueue(reason)) {
        clearSentAttachments();
        queue();
        return;
      }
      const message = promptFailure(reason);
      if (text && !draftRef.current.trim()) {
        // The draft was deleted before the request. Restore it so a reload
        // does not lose the failed message, unless the user already typed a
        // new draft.
        void props.client.saveDraft(props.sessionRef, text).catch(() => undefined);
      }
      if (appended) {
        setMessages((current) =>
          current.map((item) =>
            item.id === created.id
              ? updateOptimisticStatus(item, "failed", message)
              : item,
          ),
        );
      } else {
        // The failure happened before the optimistic message existed, so there
        // is nothing in the transcript to carry the error. Surface it directly.
        setSendError(message);
      }
    } finally {
      setSending(false);
    }
  };

  const retryOptimistic = async (message: Message) => {
    const payload = optimisticSend(message);
    if (!payload) return;
    setMessages((current) =>
      current.map((item) =>
        item.id === message.id ? updateOptimisticStatus(item, "sending") : item,
      ),
    );
    try {
      await props.client.sendMessage(
        props.sessionRef,
        {
          text: payload.text,
          ...(payload.attachmentIDs.length > 0
            ? { attachments: payload.attachmentIDs }
            : {}),
        },
        { idempotencyKey: payload.idempotencyKey },
      );
      setMessages((current) =>
        current.map((item) =>
          item.id === message.id ? updateOptimisticStatus(item, "sent") : item,
        ),
      );
      setSession((current) => (current ? { ...current, status: "running" } : current));
      if (!draftRef.current.trim()) {
        void props.client.deleteDraft(props.sessionRef).catch(() => undefined);
      }
      window.setTimeout(() => {
        void refreshLatest(true).catch(() => undefined);
        void refreshBranches();
      }, 500);
    } catch (reason) {
      const error = promptFailure(reason);
      setMessages((current) =>
        current.map((item) =>
          item.id === message.id
            ? updateOptimisticStatus(item, "failed", error)
            : item,
        ),
      );
    }
  };

  const discardOptimistic = (message: Message) => {
    const payload = optimisticSend(message);
    if (payload) removeQueuedSend(payload.idempotencyKey);
    setMessages((current) => current.filter((item) => item.id !== message.id));
    for (const id of payload?.attachmentIDs ?? []) {
      void props.client.deleteAttachment(id).catch(() => undefined);
    }
    if (!draftRef.current.trim()) {
      void props.client.deleteDraft(props.sessionRef).catch(() => undefined);
    }
  };

  const promoteQueued = async (item: InboxItem) => {
    if (inboxBusy) return;
    setInboxBusy(item.id);
    setSendError(undefined);
    try {
      await props.client.updateInboxDelivery(
        props.sessionRef,
        item.id,
        "steer",
      );
      await refreshInbox();
      await refreshLatest(true);
      atBottomRef.current = true;
      setAtBottom(true);
    } catch (reason) {
      setSendError(
        reason instanceof Error
          ? reason.message
          : "Unable to steer the queued message.",
      );
    } finally {
      setInboxBusy(undefined);
    }
  };

  const removeQueued = async (item: InboxItem) => {
    if (inboxBusy) return;
    setInboxBusy(item.id);
    setSendError(undefined);
    try {
      await props.client.deleteInbox(props.sessionRef, item.id);
      await refreshInbox();
    } catch (reason) {
      setSendError(
        reason instanceof Error
          ? reason.message
          : "Unable to remove the queued message.",
      );
    } finally {
      setInboxBusy(undefined);
    }
  };

  const beginEdit = (message: Message) => {
    if (!canEdit || message.role !== "user" || optimisticSend(message)) return;
    const text = messageCopyText(message);
    if (!text) return;
    setEditingMessageID(message.id);
    setEditText(text);
    setEditError(undefined);
  };

  const cancelEdit = () => {
    if (editBusy) return;
    void editDraft.clear();
    setEditingMessageID(undefined);
    setEditText("");
    setEditError(undefined);
  };

  const saveEdit = async () => {
    if (!editingMessageID || editBusy || !editText.trim()) return;
    setEditBusy(true);
    setEditError(undefined);
    try {
      await editDraft.flush();
      if (editMode === "branch") {
        await props.client.editMessage(
          props.sessionRef,
          editingMessageID,
          editText.trim(),
        );
        await editDraft.clear();
        setEditingMessageID(undefined);
        setEditText("");
        await refreshLatest(true, true);
        await refreshBranches();
        void refreshHistory();
        atBottomRef.current = true;
        setAtBottom(true);
      } else {
        const forked = await props.client.forkSession(props.sessionRef, {
          before: editingMessageID,
        });
        await props.client.saveDraft(forked.ref, editText.trim());
        await editDraft.clear();
        setEditingMessageID(undefined);
        setEditText("");
        props.onOpenSession(forked.ref);
      }
    } catch (reason) {
      setEditError(
        reason instanceof Error
          ? reason.message
          : "Unable to edit this message.",
      );
    } finally {
      setEditBusy(false);
    }
  };

  async function processUploadQueue(): Promise<void> {
    if (uploadActiveRef.current || !mountedRef.current) return;
    const next = stagedAttachmentsRef.current.find(
      (item) => item.status === "queued",
    );
    if (!next) return;
    uploadActiveRef.current = true;
    const controller = new AbortController();
    uploadControllers.current.set(next.localId, controller);
    replaceStaged((current) =>
      current.map((item) =>
        item.localId === next.localId
          ? { ...item, status: "uploading", progress: 0, error: undefined }
          : item,
      ),
    );
    let lastPercent = -1;
    try {
      const uploaded = await props.client.uploadAttachment(next.file, {
        signal: controller.signal,
        onProgress: (loaded, total) => {
          if (!mountedRef.current || controller.signal.aborted) return;
          const ratio = total > 0 ? Math.min(1, loaded / total) : 0;
          const percent = Math.min(100, Math.floor(ratio * 100));
          if (percent === lastPercent) return;
          lastPercent = percent;
          replaceStaged((current) =>
            current.map((item) =>
              item.localId === next.localId && item.status === "uploading"
                ? { ...item, progress: ratio }
                : item,
            ),
          );
        },
      });
      const stillStaged = stagedAttachmentsRef.current.some(
        (item) => item.localId === next.localId,
      );
      if (!mountedRef.current || !stillStaged) {
        void props.client.deleteAttachment(uploaded.id).catch(() => undefined);
      } else {
        replaceStaged((current) =>
          current.map((item) =>
            item.localId === next.localId
              ? {
                  ...item,
                  status: "done",
                  progress: 1,
                  uploaded,
                  error: undefined,
                }
              : item,
          ),
        );
      }
    } catch (reason) {
      if (mountedRef.current) {
        const exists = stagedAttachmentsRef.current.some(
          (item) => item.localId === next.localId,
        );
        if (exists && !controller.signal.aborted) {
          replaceStaged((current) =>
            current.map((item) =>
              item.localId === next.localId
                ? {
                    ...item,
                    status: "failed",
                    progress: 0,
                    error:
                      reason instanceof Error
                        ? reason.message
                        : "Unable to upload the attachment.",
                  }
                : item,
            ),
          );
        }
      }
    } finally {
      uploadControllers.current.delete(next.localId);
      uploadActiveRef.current = false;
      if (
        mountedRef.current &&
        stagedAttachmentsRef.current.some((item) => item.status === "queued")
      ) {
        void processUploadQueue();
      }
    }
  }

  const uploadAttachments = (files: FileList | File[] | null) => {
    if (!files || files.length === 0) return;
    const incoming = Array.from(files);
    if (attachmentInputRef.current) attachmentInputRef.current.value = "";
    const remaining = Math.max(
      0,
      MAX_ATTACHMENTS_PER_MESSAGE - stagedAttachmentsRef.current.length,
    );
    if (remaining === 0) {
      setAttachmentError(
        `You can attach up to ${MAX_ATTACHMENTS_PER_MESSAGE} files.`,
      );
      return;
    }
    const errors: string[] = [];
    let limitReported = false;
    const accepted: StagedAttachment[] = [];
    for (const file of incoming) {
      if (accepted.length >= remaining) {
        if (!limitReported) {
          errors.push(
            `You can attach up to ${MAX_ATTACHMENTS_PER_MESSAGE} files.`,
          );
          limitReported = true;
        }
        break;
      }
      const problem = attachmentValidationError(file);
      if (problem) {
        errors.push(problem);
        continue;
      }
      const staged = createStagedAttachment(file, createID());
      if (staged.previewUrl) trackedPreviewUrls.current.add(staged.previewUrl);
      accepted.push(staged);
    }
    setAttachmentError(errors.length > 0 ? errors.join(" ") : undefined);
    if (accepted.length === 0) return;
    replaceStaged((current) => [...current, ...accepted]);
    for (const item of accepted) {
      if (item.previewKind !== "text") continue;
      void readAttachmentTextPreview(item.file).then((textPreview) => {
        if (!textPreview || !mountedRef.current) return;
        replaceStaged((current) =>
          current.map((candidate) =>
            candidate.localId === item.localId &&
            candidate.textPreview === undefined
              ? { ...candidate, textPreview }
              : candidate,
          ),
        );
      });
    }
    void processUploadQueue();
  };

  const retryAttachment = (localId: string) => {
    const item = stagedAttachmentsRef.current.find(
      (candidate) =>
        candidate.localId === localId && candidate.status === "failed",
    );
    if (!item) return;
    replaceStaged((current) =>
      current.map((candidate) =>
        candidate.localId === localId
          ? { ...candidate, status: "queued", progress: 0, error: undefined }
          : candidate,
      ),
    );
    void processUploadQueue();
  };

  const removeAttachment = (localId: string) => {
    const item = stagedAttachmentsRef.current.find(
      (candidate) => candidate.localId === localId,
    );
    if (!item) return;
    const controller = uploadControllers.current.get(localId);
    if (controller) {
      controller.abort();
      uploadControllers.current.delete(localId);
    }
    replaceStaged((current) =>
      current.filter((candidate) => candidate.localId !== localId),
    );
    if (item.uploaded) {
      void props.client.deleteAttachment(item.uploaded.id).catch(() => undefined);
    }
  };

  const pasteAttachments = (event: ClipboardEvent<HTMLFormElement>) => {
    if (!attachSupported) return;
    const files = pastedFiles(event.clipboardData);
    if (files.length === 0) return;
    event.preventDefault();
    void uploadAttachments(files);
  };

  const interrupt = async () => {
    if (interrupting) return;
    setInterrupting(true);
    setSendError(undefined);
    try {
      await props.client.interrupt(props.sessionRef);
      await refreshLatest();
    } catch (reason) {
      setSendError(reason instanceof Error ? reason.message : "Unable to interrupt");
    } finally {
      setInterrupting(false);
    }
  };

  const loadAttention = useCallback(async () => {
    try {
      const page = await props.client.attention({ sessionRef: props.sessionRef });
      setInlineAttention(
        page.data.filter(
          (item) =>
            item.type === "permission" ||
            item.type === "approval" ||
            item.type === "question" ||
            item.type === "error",
        ),
      );
      setAttentionError(undefined);
    } catch (reason) {
      setAttentionError(
        reason instanceof Error ? reason.message : "Unable to load approvals",
      );
    }
  }, [props.client, props.sessionRef]);

  const loadPendingQuestion = useCallback(async () => {
    try {
      const next = await props.client.question(props.sessionRef);
      setPendingQuestion(next);
    } catch {
      // The transcript and inline attention stay usable if discovery fails.
    }
  }, [props.client, props.sessionRef]);

  const answerPendingQuestion = async (
    action: string,
    input: Record<string, unknown> = {},
  ) => {
    const current = pendingQuestion;
    if (action !== "answer" || !current || questionBusy) return;
    if (readOnly) {
      setQuestionError(
        "This session is read-only; answer it on its owning surface.",
      );
      return;
    }
    const fields =
      input.fields && typeof input.fields === "object"
        ? (input.fields as Record<string, unknown>)
        : {};
    const payload = questionPromptAnswerInput(current, fields);
    if (!payload) {
      setQuestionError("Answer every question before sending.");
      return;
    }
    setQuestionBusy(true);
    setQuestionError(undefined);
    try {
      await props.client.sendMessage(props.sessionRef, payload, {
        idempotencyKey: createID(),
      });
      setPendingQuestion(null);
      setSession((session) =>
        session ? { ...session, status: "running" } : session,
      );
      await refreshLatest(true);
      atBottomRef.current = true;
      setAtBottom(true);
    } catch (reason) {
      const status = (reason as { status?: unknown } | undefined)?.status;
      if (status === 409) {
        await Promise.all([
          loadPendingQuestion(),
          refreshLatest(true).catch(() => undefined),
        ]);
      }
      setQuestionError(
        reason instanceof Error
          ? reason.message
          : "Unable to send the answer.",
      );
    } finally {
      setQuestionBusy(false);
    }
  };

  const actOnAttention = async (
    item: Attention,
    action: string,
    input: Record<string, unknown> = {},
  ) => {
    setAttentionBusyID(item.id);
    setAttentionError(undefined);
    try {
      await props.client.actOnAttention(item.id, action, input);
      setInlineAttention((current) => current.filter((candidate) => candidate.id !== item.id));
      window.setTimeout(() => void loadAttention().catch(() => undefined), 600);
    } catch (reason) {
      setAttentionError(
        reason instanceof Error ? reason.message : "Unable to complete the action",
      );
    } finally {
      setAttentionBusyID(undefined);
    }
  };

  const applySessionReadLocally = useCallback(() => {
    markSessionReadInClientCaches(props.sessionRef);
    setSession((current) =>
      current && current.unread ? { ...current, unread: false } : current,
    );
  }, [props.sessionRef]);

  const markRead = async () => {
    if (markingRead) return;
    setMarkingRead(true);
    try {
      await props.client.markRead(props.sessionRef);
      applySessionReadLocally();
    } catch (reason) {
      setSendError(reason instanceof Error ? reason.message : "Unable to mark the session read");
    } finally {
      setMarkingRead(false);
    }
  };

  const unarchiveWorkspace = async () => {
    if (!session || workspaceBusy) return;
    setWorkspaceBusy(true);
    setSendError(undefined);
    try {
      const next = await props.client.unarchiveSession(session.ref);
      setSession(next);
      writeSessionCache(next);
      props.onSessionChange(next);
    } catch (reason) {
      setSendError(
        reason instanceof Error
          ? reason.message
          : "Unable to unarchive the session.",
      );
    } finally {
      setWorkspaceBusy(false);
    }
  };

  const startNewSession = () => {
    if (!session) return;
    const workspace = session.workspace?.state;
    setNewSessionDefaults({
      providerID: session.providerID,
      ...(workspace !== "missing" && workspace !== "archived" && session.directory
        ? { directory: session.directory }
        : {}),
      ...(session.agent ? { agent: session.agent } : {}),
      ...(session.model ? { model: session.model } : {}),
    });
    setNewSessionOpen(true);
  };

  const applySelection = async (input: SessionSelectionInput) => {
    if (selectionSaving) return;
    setSelectionSaving(true);
    setSelectionError(undefined);
    try {
      const updated = await props.client.setSessionSelection(props.sessionRef, input);
      setSession(updated);
    } catch (reason) {
      setSelectionError(
        reason instanceof Error
          ? reason.message
          : "Unable to change the model or agent",
      );
      if (session) {
        const parsed = splitModel(session.model);
        setAgentValue(
          session.agent ??
            selectionOptions?.defaults?.agent ??
            selectionOptions?.agents[0]?.id ??
            "",
        );
        setModelValue(
          parsed.model ||
            selectionOptions?.defaults?.model ||
            selectionOptions?.models[0]?.id ||
            "",
        );
        setVariantValue(parsed.variant ?? "");
      }
    } finally {
      setSelectionSaving(false);
    }
  };

  useEffect(() => {
    if (loading) return;
    if (!optionProviderID || !optionsSupported) {
      setSelectionOptions(undefined);
      return;
    }
    let cancelled = false;
    props.client
      .options(optionProviderID)
      .then((options) => {
        if (!cancelled) setSelectionOptions(options);
      })
      .catch(() => {
        if (!cancelled) setSelectionOptions(undefined);
      });
    return () => {
      cancelled = true;
    };
  }, [loading, optionProviderID, optionsSupported, props.client]);

  useEffect(() => {
    if (!session || !selectionOptions) return;
    const parsed = splitModel(session.model);
    setAgentValue(
      session.agent ??
        selectionOptions.defaults?.agent ??
        selectionOptions.agents[0]?.id ??
        "",
    );
    setModelValue(
      parsed.model ||
        selectionOptions.defaults?.model ||
        selectionOptions.models[0]?.id ||
        "",
    );
    setVariantValue(parsed.variant ?? "");
    setSelectionError(undefined);
  }, [session?.model, session?.agent, selectionOptions]);

  useEffect(() => {
    props.onSessionChange(session);
  }, [session, props.onSessionChange]);

  useEffect(
    () => () => {
      props.onSessionChange(undefined);
    },
    [props.onSessionChange],
  );

  const attentionSeq = props.events.reduce(
    (latest, event) =>
      event.type === "resync" ||
      (event.type.startsWith("attention.") && event.sessionRef === props.sessionRef)
        ? Math.max(latest, event.seq)
        : latest,
    0,
  );

  useEffect(() => {
    void loadAttention();
  }, [loadAttention]);

  useEffect(() => {
    setPendingQuestion(null);
    setQuestionError(undefined);
    setQuestionBusy(false);
    void loadPendingQuestion();
  }, [loadPendingQuestion]);

  const questionSeq = props.events.reduce(
    (latest, event) => {
      const relevant =
        event.type === "resync" ||
        ((event.type === "message.created" ||
          event.type === "message.updated" ||
          event.type === "session.updated" ||
          event.type.startsWith("attention.")) &&
          event.sessionRef === props.sessionRef);
      return relevant ? Math.max(latest, event.seq) : latest;
    },
    0,
  );

  useEffect(() => {
    if (!questionSeq) return;
    const timer = setTimeout(() => void loadPendingQuestion(), 400);
    return () => clearTimeout(timer);
  }, [questionSeq, loadPendingQuestion]);

  useEffect(() => {
    if (!attentionSeq) return;
    const timer = setTimeout(() => void loadAttention(), 500);
    return () => clearTimeout(timer);
  }, [attentionSeq, loadAttention]);

  // A notification deep link names one item. Scroll it into view once it
  // arrives; the inline card is the action surface, so no separate sheet.
  useEffect(() => {
    if (!props.attentionID) {
      focusedAttention.current = undefined;
      return;
    }
    if (focusedAttention.current === props.attentionID) return;
    const element = document.getElementById(`attention-${props.attentionID}`);
    if (!element) return;
    focusedAttention.current = props.attentionID;
    const frame = requestAnimationFrame(() => {
      element.scrollIntoView({
        block: "center",
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "auto"
          : "smooth",
      });
    });
    return () => cancelAnimationFrame(frame);
  }, [props.attentionID, inlineAttention]);

  useEffect(() => {
    if (!atBottom || stepPanelOpen) return;
    const scroller = getScroller();
    if (!scroller) return;
    const frame = requestAnimationFrame(() => {
      scroller.scrollTop = scroller.scrollHeight;
    });
    return () => cancelAnimationFrame(frame);
  }, [
    attentionSignature,
    pendingQuestion?.messageId,
    pendingQuestion?.revision,
    atBottom,
    stepPanelOpen,
  ]);

  useEffect(() => {
    const scroller = getScroller();
    if (!scroller) return;
    let frame = 0;
    const onScroll = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        updateScrollState();
      });
    };
    scroller.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      scroller.removeEventListener("scroll", onScroll);
    };
  }, [session, updateScrollState]);

  useEffect(() => {
    const scroller = getScroller();
    if (!scroller) return;
    const observer = new ResizeObserver(() => {
      if (atBottomRef.current && !stepPanelOpen) {
        scroller.scrollTop = scroller.scrollHeight;
      }
      updateScrollState();
    });
    observer.observe(scroller);
    return () => observer.disconnect();
  }, [session, stepPanelOpen, updateScrollState]);

  useEffect(() => {
    if (loading) return;
    const scroller = getScroller();
    if (!scroller) return;
    // A reader scrolled up is not following the stream. Reading scrollHeight
    // here would force a reflow of the whole transcript for nothing, so this
    // effect only runs while the view is pinned to the bottom.
    if (!atBottomRef.current) return;
    const frame = requestAnimationFrame(() => {
      if (atBottomRef.current && !stepPanelOpen) {
        scroller.scrollTop = scroller.scrollHeight;
        updateScrollState();
      }
    });
    return () => cancelAnimationFrame(frame);
  }, [loading, messages, pendingSteer.length, stepPanelOpen, updateScrollState]);

  useEffect(() => {
    let cancelled = false;
    pendingScroll.current = undefined;
    restoreScroll.current = hasSavedScroll("transcript");
    autoRetried.current = false;
    const cachedSession = readSessionCache(props.sessionRef);
    const queued = queuedMessages(props.sessionRef);
    setSession(cachedSession);
    setMessages(
      cachedTranscript
        ? [...cachedTranscript.messages, ...queued]
        : queued,
    );
    setOlderCursor(cachedTranscript?.olderCursor ?? null);
    setLoading(!cachedTranscript || !cachedSession);
    setChecking(Boolean(cachedTranscript));
    setError(undefined);
    setSendError(undefined);
    setMoveOpen(false);
    setArchiveOpen(false);
    setNewSessionOpen(false);
    setNewSessionDefaults(undefined);
    setWorkspaceBusy(false);
    setInlineAttention([]);
    setAttentionBusyID(undefined);
    setAttentionError(undefined);
    const initialAtBottom = !restoreScroll.current && !props.messageID;
    atBottomRef.current = initialAtBottom;
    setAtBottom(initialAtBottom);
    setShowJump(false);
    setScrollable(false);

    const hydrateAndRefresh = async () => {
      if (!cachedTranscript) {
        const persisted = await readPersistedTranscript(props.sessionRef).catch(
          () => undefined,
        );
        if (cancelled) return;
        if (persisted && persisted.messages.length > 0) {
          // Give the refresh an anchor before it resolves, so a reload fetches
          // only the messages that arrived since the cached transcript.
          messagesRef.current = persisted.messages;
          setMessages([...persisted.messages, ...queued]);
          setOlderCursor(persisted.olderCursor);
          setLoading(!cachedSession);
          setChecking(true);
        }
      }
      try {
        // Cached rows are a paint aid, not proof the provider still has the
        // same content. Rebase on the fresh page before trusting them.
        const next = await refreshLatest(true, false, false, true);
        if (!cancelled) {
          markedReadAt.current = next.updatedAt;
          void props.client
            .markRead(props.sessionRef)
            .then(() => {
              markSessionReadInClientCaches(props.sessionRef);
              if (!cancelled) {
                setSession((current) =>
                  current && current.unread
                    ? { ...current, unread: false }
                    : current,
                );
              }
            })
            .catch(() => undefined);
        }
      } catch (reason) {
        if (cancelled) return;
        if ((reason as { status?: number } | undefined)?.status === 404) {
          removeSessionCache(props.sessionRef);
          removeTranscriptCache(props.sessionRef);
          void removePersistedTranscript(props.sessionRef);
          setSession(undefined);
          setMessages([]);
          props.onSessionChange(undefined);
        }
        setError(
          reason instanceof Error
            ? reason.message
            : "Unable to load the session",
        );
      } finally {
        if (!cancelled) {
          setLoading(false);
          setChecking(false);
        }
      }
    };
    void hydrateAndRefresh();
    return () => {
      cancelled = true;
    };
  }, [props.client, props.sessionRef, refreshLatest]);

  useEffect(() => {
    if (loading || checking || error) return;
    // A streaming message changes on every coalesced update. Copying the whole
    // transcript into the cache each time is pure churn; the settled version is
    // written when the stream ends.
    if (messages.at(-1)?.streaming) return;
    const settled = messages.filter((message) => !isOptimisticMessage(message));
    writeTranscriptCache(props.sessionRef, {
      messages: settled,
      olderCursor,
    });
    void writePersistedTranscript(props.sessionRef, {
      messages: settled,
      olderCursor,
    });
  }, [checking, error, loading, messages, olderCursor, props.sessionRef]);

  /**
   * One automatic retry when a running session has not written its first
   * message yet. The provider may accept a prompt before it is readable; a
   * second read a moment later usually settles it. One shot only, reset per
   * session, so a stuck provider cannot loop.
   */
  useEffect(() => {
    if (phase !== "waiting" || autoRetried.current) return;
    autoRetried.current = true;
    const timer = window.setTimeout(() => void retryTranscript(), 1200);
    return () => window.clearTimeout(timer);
  }, [phase, retryTranscript]);

  useEffect(() => {
    const fresh = props.events
      .filter((event) => event.seq > processedSeq.current)
      .sort((left, right) => left.seq - right.seq);
    if (fresh.length === 0) return;
    processedSeq.current = Math.max(
      processedSeq.current,
      ...fresh.map((event) => event.seq),
    );

    const upserts: Message[] = [];
    const deltas: NonNullable<ReturnType<typeof messageDeltaFromHubEvent>>[] = [];
    let needsRefresh = false;
    let needsHistory = false;
    let replaceTranscript = false;
    let fullRefresh = false;
    let rebaseTranscript = false;
    let includeLastRefresh = false;
    for (const event of fresh) {
      if (event.type === "resync") {
        needsRefresh = true;
        needsHistory = true;
        // The hub lost the cursor continuity; cached/loaded rows may have
        // changed or disappeared, so reboot from the fresh latest page.
        fullRefresh = true;
        rebaseTranscript = true;
        continue;
      }
      if (event.sessionRef !== props.sessionRef) continue;
      if (event.type === "message.created" || event.type === "message.updated") {
        const message = messageFromHubEvent(event);
        if (message) upserts.push(message);
        continue;
      }
      if (event.type === "message.delta") {
        const delta = messageDeltaFromHubEvent(event);
        if (!delta) {
          needsRefresh = true;
          continue;
        }
        deltas.push(delta);
        continue;
      }
      if (event.type === "session.updated") {
        needsRefresh = true;
        includeLastRefresh = true;
        const eventType =
          event.data && typeof event.data === "object" && "eventType" in event.data
            ? (event.data as { eventType?: unknown }).eventType
            : undefined;
        if (
          typeof eventType === "string" &&
          eventType.startsWith("session.revert.")
        ) {
          needsHistory = true;
          if (eventType === "session.revert.committed") replaceTranscript = true;
        }
      }
    }

    if (upserts.length > 0) {
      setMessages((current) =>
        boundTranscript(mergeLiveMessageUpdates(current, upserts)),
      );
    }
    if (deltas.length > 0) {
      const ids = new Set(messagesRef.current.map((message) => message.id));
      const missing = deltas.some((delta) => !ids.has(delta.messageID));
      if (missing) {
        needsRefresh = true;
        fullRefresh = true;
        rebaseTranscript = true;
      } else {
        setMessages((current) =>
          boundTranscript(applyMessageDeltas(current, deltas)),
        );
      }
    }
    if (needsRefresh) {
      const pending = pendingRefresh.current;
      pending.replace ||= replaceTranscript;
      pending.full ||= fullRefresh;
      pending.rebase ||= rebaseTranscript;
      pending.includeLast ||= includeLastRefresh;
      pending.history ||= needsHistory;
      // Keep the first timer armed. Resetting it on every event lets a steady
      // stream postpone the refresh until it stops.
      if (!refreshTimer.current) {
        refreshTimer.current = setTimeout(() => {
          refreshTimer.current = undefined;
          const nextRefresh = pendingRefresh.current;
          pendingRefresh.current = {
            replace: false,
            full: false,
            rebase: false,
            includeLast: false,
            history: false,
          };
          void refreshLatest(
            false,
            nextRefresh.replace,
            nextRefresh.full,
            nextRefresh.rebase,
            nextRefresh.includeLast,
          )
            .then((next) => {
              if (
                next.status !== "running" &&
                atBottomRef.current &&
                !stepPanelOpen &&
                document.visibilityState === "visible" &&
                next.updatedAt > markedReadAt.current
              ) {
                markedReadAt.current = next.updatedAt;
                void props.client
                  .markRead(props.sessionRef)
                  .then(() => {
                    applySessionReadLocally();
                  })
                  .catch(() => undefined);
              }
            })
            .catch(() => undefined);
          if (nextRefresh.history) void refreshHistory();
        }, 400);
      }
    }
  }, [
    applySessionReadLocally,
    props.events,
    props.sessionRef,
    refreshLatest,
    refreshHistory,
    stepPanelOpen,
  ]);


  useEffect(() => {
    const latest = props.events
      .filter(
        (event) =>
          event.type === "handoff.capture_failed" &&
          event.sessionRef === props.sessionRef,
      )
      .sort((left, right) => right.seq - left.seq)[0];
    if (!latest) return;
    const reason = (latest.data as { reason?: unknown } | undefined)?.reason;
    setRelayCaptureWarning(
      typeof reason === "string"
        ? reason
        : "A relay reply block could not be matched to a sent relay.",
    );
  }, [props.events, props.sessionRef]);

  useEffect(
    () => () => {
      if (refreshTimer.current) clearTimeout(refreshTimer.current);
    },
    [],
  );

  useEffect(() => {
    const pending = pendingScroll.current;
    const scroller = getScroller();
    if (!pending || !scroller) return;
    pendingScroll.current = undefined;
    const frame = requestAnimationFrame(() => {
      scroller.scrollTop = scroller.scrollHeight;
    });
    return () => cancelAnimationFrame(frame);
  }, [messages]);

  useEffect(() => {
    const scroller = getScroller();
    if (!scroller || !olderCursor || loadingOlder) return;
    let frame = 0;
    const onScroll = () => {
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        if (scroller.scrollTop < 120) void loadOlder();
      });
    };
    scroller.addEventListener("scroll", onScroll, { passive: true });
    return () => {
      cancelAnimationFrame(frame);
      scroller.removeEventListener("scroll", onScroll);
    };
  }, [session, olderCursor, loadingOlder, loadOlder]);

  const agents = selectionOptions?.agents ?? [];
  const retryModels = useMemo(
    () => selectionOptions?.models ?? [],
    [selectionOptions],
  );
  const models = retryModels;
  // How full the window is comes from the newest turn's own usage, not from
  // the session total: the session total is spend, this is capacity.
  const modelLimits = useMemo(() => contextLimits(models), [models]);
  const contextReading = useMemo(
    () => contextUsage(messages, modelLimits, session?.model),
    [messages, modelLimits, session?.model],
  );
  const agentChoices =
    agentValue && !agents.some((agent) => agent.id === agentValue)
      ? [...agents, { id: agentValue, label: agentValue }]
      : agents;
  const modelChoices =
    modelValue && !models.some((model) => model.id === modelValue)
      ? [...models, { id: modelValue, label: modelValue }]
      : models;
  const selectedModelOption = models.find((model) => model.id === modelValue);
  const variants = selectedModelOption?.variants ?? [];
  const variantChoices =
    variantValue && !variants.some((variant) => variant.id === variantValue)
      ? [...variants, { id: variantValue, label: variantValue }]
      : variants;
  const variantSelectLabel = variantChoices.some((variant) =>
    /^(max|high|medium|low|minimal|none|default)$/i.test(variant.id),
  )
    ? "Reasoning"
    : "Variant";
  const showSelection = Boolean(
    selectionOptions && (agents.length > 0 || models.length > 0),
  );
  // Model and agent switches are session-scoped. OpenCode applies them from
  // the next model call, so a running turn may keep editing them: a steered or
  // queued message then uses the new value. Only serialize the write with a
  // send that is already in flight.
  const selectionDisabled = selectionSaving || sending;
  const undoAvailable = Boolean(historySupported && history?.canUndo);
  const undoDisabledReason = running
    ? "Undo waits for the current run to finish"
    : sending
      ? "Undo waits for the send to finish"
      : historyBusy === "undo"
        ? "Undoing the last turn"
        : undefined;
  const stagedHistory = history?.staged;
  const stagedFiles = stagedHistory?.files ?? [];
  const hasComposerTools = true;
  const selectedAgentLabel =
    agentChoices.find((agent) => agent.id === agentValue)?.label ?? "";
  const selectedModelLabel =
    modelChoices.find((model) => model.id === modelValue)?.label ?? "";
  const contextChipTitle = [selectedAgentLabel, selectedModelLabel]
    .filter(Boolean)
    .join(" · ");
  const contextChipLabel = selectedAgentLabel || "Model";
  const renderSelection = (layout: "inline" | "sheet") => {
    const fieldClass =
      layout === "inline" ? "composer-option" : "composer-sheet-field";
    return (
      <>
        {agentChoices.length > 0 ? (
          <label className={fieldClass}>
            <span>Agent</span>
            <span className="composer-select">
<select
              value={agentValue}
              disabled={selectionDisabled}
              aria-label="Agent"
              onChange={(event) => {
                const next = event.currentTarget.value;
                setAgentValue(next);
                void applySelection({ agent: next });
              }}
            >
              {agentChoices.map((agent) => (
                <option value={agent.id} key={agent.id}>
                  {agent.label}
                </option>
              ))}
            </select>
<Icon name="chevron-down" size={16} className="composer-select-chevron" />
</span>
          </label>
        ) : null}
        {modelChoices.length > 0 ? (
          <label className={fieldClass}>
            <span>Model</span>
            <span className="composer-select">
<select
              value={modelValue}
              disabled={selectionDisabled}
              aria-label="Model"
              title={modelValue || undefined}
              onChange={(event) => {
                const next = event.currentTarget.value;
                const nextVariants =
                  models.find((model) => model.id === next)?.variants ?? [];
                const nextVariant = nextVariants.some(
                  (variant) => variant.id === variantValue,
                )
                  ? variantValue
                  : "";
                setModelValue(next);
                setVariantValue(nextVariant);
                void applySelection({
                  model: composeModel(next, nextVariant),
                });
              }}
            >
              <ModelSelectOptions models={modelChoices} />
            </select>
<Icon name="chevron-down" size={16} className="composer-select-chevron" />
</span>
          </label>
        ) : null}
        {variantChoices.length > 0 ? (
          <label className={fieldClass}>
            <span>{variantSelectLabel}</span>
            <span className="composer-select">
<select
              value={variantValue}
              disabled={selectionDisabled}
              aria-label={variantSelectLabel}
              onChange={(event) => {
                const next = event.currentTarget.value;
                setVariantValue(next);
                void applySelection({
                  model: composeModel(modelValue, next),
                });
              }}
            >
              <option value="">Default</option>
              {variantChoices.map((variant) => (
                <option value={variant.id} key={variant.id}>
                  {variant.label}
                </option>
              ))}
            </select>
<Icon name="chevron-down" size={16} className="composer-select-chevron" />
</span>
          </label>
        ) : null}
        {selectionSaving ? (
          <span
            className={`composer-option-status ${layout === "sheet" ? "composer-sheet-status" : ""}`}
          >
            Saving…
          </span>
        ) : null}
        {selectionError ? (
          <span
            className={`composer-option-status error ${layout === "sheet" ? "composer-sheet-status" : ""}`}
          >
            {selectionError}
          </span>
        ) : null}
      </>
    );
  };
  useEffect(() => {
    if (!showSelection) setContextOpen(false);
  }, [showSelection]);
  const errorAttention = inlineAttention.find((item) => item.type === "error");
  const errorMessage = useMemo(() => {
    for (let index = messages.length - 1; index >= 0; index -= 1) {
      const message = messages[index];
      if (message?.metadata?.error) return message;
    }
    return undefined;
  }, [messages]);
  const errorRetryPrompt = useMemo(
    () => (errorMessage ? previousUserMessage(messages, errorMessage.id) : undefined),
    [messages, errorMessage],
  );
  const providerError = errorMessage?.metadata?.error;
  const attentionDetail =
    errorAttention && providerError ? providerErrorMessage(providerError) : undefined;
  const promptAttention = useMemo(
    () =>
      pendingQuestion && !pendingQuestion.attentionID
        ? questionPromptAttention(pendingQuestion)
        : undefined,
    [pendingQuestion],
  );
  const hasBlockingAttention =
    Boolean(promptAttention) ||
    inlineAttention.some((item) => item.priority === "blocking");
  const latestQuestion = useMemo(
    () => latestQuestionText(messages),
    [messages],
  );
  const stagedBoundary = history?.staged?.messageId;
  const transcriptMessages = useMemo(() => {
    if (!stagedBoundary) return messages;
    const index = messages.findIndex((message) => message.id === stagedBoundary);
    return index < 0 ? messages : messages.slice(0, index);
  }, [messages, stagedBoundary]);
  const queuedNoticeMessages = useMemo(
    () =>
      queuedNotices.map((item) => ({
        id: item.id,
        sessionRef: props.sessionRef,
        role: "system" as const,
        createdAt: item.createdAt,
        parts: [
          {
            type: "synthetic" as const,
            text: item.text,
            ...(item.description ? { description: item.description } : {}),
            metadata: { ...(item.metadata ?? {}), queued: true },
          },
        ],
      })),
    [queuedNotices, props.sessionRef],
  );
  const pendingInboxMessages = useMemo(
    () => [...queuedNoticeMessages, ...pendingSteer],
    [queuedNoticeMessages, pendingSteer],
  );
  const transcriptItems = useMemo(
    () =>
      groupTranscript(
        mergePendingMessages(transcriptMessages, pendingInboxMessages),
      ),
    [transcriptMessages, pendingInboxMessages],
  );
  const [derivationsTracker] = useState(() =>
    createTranscriptDerivationsTracker(),
  );
  const [artifactsTracker] = useState(() => createSessionArtifactsTracker());
  const [artifactsVisited, setArtifactsVisited] = useState(false);
  useEffect(() => {
    if (props.inspectorTab === "artifacts") setArtifactsVisited(true);
    else if (!props.inspectorTab) setArtifactsVisited(false);
  }, [props.inspectorTab]);
  // The topbar badge only needs the cheap incremental count. Full artifact
  // derivation (snapshots, diffs, metrics) waits until the Artifacts panel is
  // actually mounted, so loading older pages for the windowed transcript does
  // not re-derive the whole history.
  const artifactCount = useMemo(
    () => artifactsTracker.count(transcriptMessages, session?.directory),
    [artifactsTracker, transcriptMessages, session?.directory],
  );
  const artifactsPanelActive =
    Boolean(props.inspectorTab) &&
    (props.inspectorTab === "artifacts" || artifactsVisited);
  const sessionArtifacts = useMemo(
    () =>
      artifactsPanelActive
        ? artifactsTracker.update(transcriptMessages, session?.directory)
        : undefined,
    [
      artifactsTracker,
      artifactsPanelActive,
      transcriptMessages,
      session?.directory,
    ],
  );
  const artifactFocusToken = useRef(0);
  const [artifactFocus, setArtifactFocus] = useState<{
    messageId: string;
    partId: string;
    token: number;
  }>();
  const locateArtifact = useCallback(
    (artifact: SessionArtifact) => {
      artifactFocusToken.current += 1;
      if (window.matchMedia("(max-width: 1319px)").matches) {
        props.onInspectorClose();
      }
      atBottomRef.current = false;
      setAtBottom(false);
      setArtifactFocus({
        messageId: artifact.ref.messageId,
        partId: artifact.ref.partId,
        token: artifactFocusToken.current,
      });
    },
    [props.onInspectorClose],
  );
  useEffect(() => {
    props.onArtifactCountChange(artifactCount);
  }, [props.onArtifactCountChange, artifactCount]);
  const sentHandoffs = useMemo(
    () => handoffs.filter((handoff) => handoff.status === "sent"),
    [handoffs],
  );
  const openHandoffs = useMemo(
    () => handoffs.filter((handoff) => handoff.status !== "sent"),
    [handoffs],
  );
  const timelineItems = useMemo(
    () => mergeHandoffs(transcriptItems, sentHandoffs),
    [transcriptItems, sentHandoffs],
  );
  const focusedMessage = useMemo(
    () =>
      props.messageID
        ? messages.find((message) => message.id === props.messageID)
        : undefined,
    [messages, props.messageID],
  );
  const activeUpload = stagedAttachments.find(
    (item) => item.status === "uploading",
  );
  const composerHint =
    activeUpload
      ? `Uploading ${Math.round(activeUpload.progress * 100)}%`
      : uploadingAttachments > 0
        ? "Waiting to upload…"
        : dictation.phase === "starting"
        ? "Starting dictation…"
      : dictation.phase === "recording"
        ? "Recording…"
        : dictation.phase === "transcribing"
          ? "Transcribing…"
          : stagedHistory
            ? history?.mode === "revert"
              ? "Sending accepts the undo"
              : "Sending starts a new branch"
          : draftStatusLabel(draftStatus);
  const artifactPaths = useMemo(
    () => derivationsTracker.artifactPaths(messages, session?.directory),
    [derivationsTracker, messages, session?.directory],
  );
  // Stable identity matters: it is a prop of the memoized transcript, and a
  // fresh object per render would defeat it.
  const resource: ResourceContext = useMemo(
    () => ({
      baseUrl: sessionProvider?.baseUrl,
      providerID: session?.providerID,
      providerType: sessionProvider?.type,
      directory: session?.directory,
      sessionRef: session?.ref,
      fileRead: Boolean(sessionProvider?.capabilities.files),
      previewRoots,
      artifactPaths,
    }),
    [
      sessionProvider?.baseUrl,
      sessionProvider?.type,
      sessionProvider?.capabilities.files,
      session?.providerID,
      session?.directory,
      session?.ref,
      previewRoots,
      artifactPaths,
    ],
  );
  // A background subagent's launch call completes immediately, so the tool
  // part keeps a stale `running` status. Liveness comes from the child session.
  const subagentRefsRaw = useMemo(
    () => derivationsTracker.subagentRefs(messages, session?.providerID),
    [derivationsTracker, messages, session?.providerID],
  );
  // Content-stable identity: the derivation returns a fresh array on every
  // transcript update, and these refs feed callbacks and effects that fetch
  // child sessions. Without this, a streaming answer would refetch every child
  // on every coalesced update.
  const subagentKey = subagentRefsRaw.join("\n");
  const stableSubagentRefs = useMemo(() => subagentRefsRaw, [subagentKey]);

  // One stable action map for the memoized transcript. Each entry forwards to
  // the handler from the latest render, so typing in the composer does not
  // re-create the timeline's props and rebuild every row.
  const transcriptActions = useStableHandlers<TranscriptActions>({
    switchBranch: (point, siblingId) => void switchBranch(point, siblingId),
    retry: (messageId) => retryMessage(messageId),
    retryModelChange: (model) => {
      if (selectionSaving) return;
      const nextVariants =
        retryModels.find((option) => option.id === model)?.variants ?? [];
      const nextVariant = nextVariants.some(
        (variant) => variant.id === variantValue,
      )
        ? variantValue
        : "";
      setModelValue(model);
      setVariantValue(nextVariant);
      void applySelection({ model: composeModel(model, nextVariant) });
    },
    continueTurn: (messageId) => void continueTurn(messageId),
    retryOptimistic: (message) => void retryOptimistic(message),
    discardOptimistic: (message) => discardOptimistic(message),
    edit: (message) => beginEdit(message),
    editTextChange: (value) => {
      setEditText(value);
      editDraft.save(value);
    },
    saveEdit: () => void saveEdit(),
    cancelEdit: () => cancelEdit(),
    previewFile: (path) => setPreviewPath(path),
    openSession: (ref) => props.onOpenSession(ref),
    stepOpenChange: (ownerID, open) => {
      setStepPanel(ownerID, open);
      if (open) {
        atBottomRef.current = false;
        setAtBottom(false);
      }
    },
    handoffAuto: (handoff, value) => void setHandoffAuto(handoff, value),
    openHandoffSettings: () => props.onOpenHandoffSettings?.(),
  });

  // Stable callbacks for the memoized details panel, same reason.
  const detailsActions = useStableHandlers({
    markRead: () => void markRead(),
    interrupt: () => void interrupt(),
    updated: (next: Session) => {
      setSession(next);
      writeSessionCache(next);
      props.onSessionChange(next);
      void refreshFileRoots();
    },
    deleted: () => {
      setSession(undefined);
      props.onSessionChange(undefined);
      props.onBack();
    },
    move: () => setMoveOpen(true),
    newSession: () => startNewSession(),
  });

  const [childStatus, setChildStatus] = useState<
    Record<string, Session["status"] | "unknown">
  >({});
  const [liveShells, setLiveShells] = useState<Shell[]>([]);

  const refreshChildren = useCallback(async () => {
    if (stableSubagentRefs.length === 0) return;
    const results = await Promise.allSettled(
      stableSubagentRefs.map(async (ref) => {
        const child = await props.client.session(ref);
        return [ref, child.status] as const;
      }),
    );
    setChildStatus((current) => {
      const next = { ...current };
      stableSubagentRefs.forEach((ref, index) => {
        const result = results[index];
        next[ref] =
          result && result.status === "fulfilled"
            ? result.value[1]
            : "unknown";
      });
      return next;
    });
  }, [props.client, stableSubagentRefs]);

  useEffect(() => {
    void refreshChildren().catch(() => undefined);
  }, [refreshChildren]);

  useEffect(() => {
    const live = stableSubagentRefs.some(
      (ref) => childStatus[ref] === "running",
    );
    if (!live) return;
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") {
        void refreshChildren().catch(() => undefined);
      }
    }, 15_000);
    return () => clearInterval(timer);
  }, [childStatus, refreshChildren, stableSubagentRefs]);

  useEffect(() => {
    const touched = props.events.some(
      (event) =>
        event.type.startsWith("session.") &&
        typeof event.sessionRef === "string" &&
        stableSubagentRefs.includes(event.sessionRef),
    );
    if (touched) void refreshChildren().catch(() => undefined);
  }, [props.events, refreshChildren, stableSubagentRefs]);

  const refreshShells = useCallback(async () => {
    if (!session?.providerID) return;
    try {
      const page = await props.client.shells({
        provider: session.providerID,
        sessionRef: props.sessionRef,
      });
      setLiveShells(page.data);
    } catch {
      // Shell tracking is auxiliary; keep the last snapshot.
    }
  }, [props.client, props.sessionRef, session?.providerID]);

  useEffect(() => {
    if (loading) return;
    void refreshShells();
  }, [loading, refreshShells]);

  const lastShellEvent = useMemo(() => {
    // Events arrive newest first; the first match is the live tip.
    for (const event of props.events) {
      if (event.type.startsWith("shell.")) return event.seq;
      if (event.type !== "session.updated") continue;
      const data = event.data as { eventType?: unknown } | undefined;
      if (
        typeof data?.eventType === "string" &&
        data.eventType.startsWith("shell.")
      ) {
        return event.seq;
      }
    }
    return undefined;
  }, [props.events]);

  useEffect(() => {
    if (lastShellEvent === undefined) return;
    void refreshShells();
  }, [lastShellEvent, refreshShells]);

  const hasLiveShells = liveShells.some(
    (shell) => shell.status === "running",
  );
  useEffect(() => {
    // Shell events already announce lifecycle changes. Only poll while a shell
    // is actually running, and never from a hidden tab.
    if (!hasLiveShells) return;
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void refreshShells();
    }, 15_000);
    return () => clearInterval(timer);
  }, [hasLiveShells, refreshShells]);

  const [liveWorkOpen, setLiveWorkOpen] = useState(false);
  const [stoppedShellIDs, setStoppedShellIDs] = useState<Set<string>>(
    () => new Set(),
  );
  const [stoppedSubagentRefs, setStoppedSubagentRefs] = useState<Set<string>>(
    () => new Set(),
  );

  useEffect(() => {
    setStoppedShellIDs(new Set());
    setStoppedSubagentRefs(new Set());
  }, [props.sessionRef]);

  const liveWorkItems = useMemo<LiveWorkItem[]>(() => {
    const items: LiveWorkItem[] = [];
    const seenShells = new Set<string>();

    for (const shell of liveShells) {
      if (shell.status !== "running") continue;
      if (stoppedShellIDs.has(shell.nativeID)) continue;
      seenShells.add(shell.nativeID);
      items.push({
        kind: "shell",
        key: `shell:${shell.id}`,
        shell,
      });
    }

    for (const message of messages) {
      const part = shellPart(message);
      if (
        !part ||
        part.status !== "running" ||
        seenShells.has(part.id) ||
        stoppedShellIDs.has(part.id)
      ) {
        continue;
      }
      if (!session?.providerID || !part.id) continue;
      seenShells.add(part.id);
      items.push({
        kind: "shell",
        key: `shell:${part.id}`,
        shell: {
          id: `${session.providerID}:${part.id}`,
          nativeID: part.id,
          providerID: session.providerID,
          sessionRef: props.sessionRef,
          command: part.command,
          status: "running",
          background: part.background,
          ...(part.startedAt !== undefined
            ? { startedAt: part.startedAt }
            : {}),
          ...(part.completedAt !== undefined
            ? { completedAt: part.completedAt }
            : {}),
          ...(part.output ? { output: part.output } : {}),
        },
      });
    }

    for (const message of messages) {
      for (const part of message.parts) {
        if (part.type !== "tool" || toolKind(part.name) !== "subagent") continue;
        const ref = subagentRef(part, session?.providerID);
        if (!ref || childStatus[ref] !== "running") continue;
        if (stoppedSubagentRefs.has(ref)) continue;
        const agent = inputText(part.input, ["agent"]);
        const description = inputText(part.input, ["description"]);
        const prompt = inputText(part.input, ["prompt"]);
        items.push({
          kind: "subagent",
          key: `subagent:${part.id}`,
          ref,
          ...(agent ? { agent } : {}),
          title: description || agent || "Subagent",
          ...(prompt || description
            ? { detail: prompt ?? description }
            : {}),
          ...(part.startedAt !== undefined
            ? { startedAt: part.startedAt }
            : {}),
        });
      }
    }

    return items;
  }, [
    messages,
    session?.providerID,
    childStatus,
    liveShells,
    stoppedShellIDs,
    stoppedSubagentRefs,
  ]);

  useEffect(() => {
    if (loading) return;
    const scroller = getScroller();
    if (!scroller) return;
    const frame = requestAnimationFrame(() => {
      if (atBottomRef.current && !stepPanelOpen) {
        scroller.scrollTop = scroller.scrollHeight;
      }
      updateScrollState();
    });
    return () => cancelAnimationFrame(frame);
  }, [
    liveWorkItems.length,
    liveWorkOpen,
    handoffAbortNotice,
    handoffs.length,
    loading,
    stepPanelOpen,
    updateScrollState,
  ]);

  return (
    <div
      className={`chat-layout ${props.inspectorTab && session ? "inspector-open" : ""}`}
    >
      <div className="chat-main">
        {loading && !session ? (
          <div className="empty chat-loading" aria-busy="true">
            <TranscriptSkeleton />
            <span className="sr-only" role="status" aria-live="polite">
              Loading transcript…
            </span>
          </div>
        ) : error && !session ? (
          <div className="alert" role="alert">
            {error}
            <button className="text-button" type="button" onClick={props.onBack}>
              Back
            </button>
          </div>
        ) : session ? (
          <>
            {error ? (
              <div className="alert" role="alert">
                {error}
                {messages.length === 0 ? (
                  <button
                    className="text-button"
                    type="button"
                    disabled={retryingTranscript}
                    onClick={() => void retryTranscript()}
                  >
                    {retryingTranscript ? "Retrying…" : "Retry"}
                  </button>
                ) : null}
                <button className="text-button" type="button" onClick={() => setError(undefined)}>
                  Dismiss
                </button>
              </div>
            ) : null}

            <div className="chat-transcript">
              <section
                className="chat-panel"
                aria-label="Session transcript"
                ref={transcriptRef}
                tabIndex={0}
                aria-busy={phase === "loading" || checking}
              >
              {phase === "loading" ? (
                <span className="sr-only" role="status" aria-live="polite">
                  Loading transcript…
                </span>
              ) : null}
              <header className="chat-doc-head">
                <div className="chat-meta">
                  {session.project || session.directory ? (
                    <span>{session.project ?? session.directory}</span>
                  ) : null}
                  {session.agent ? (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>{session.agent}</span>
                    </>
                  ) : null}
                  {session.model ? (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="mono">{session.model}</span>
                    </>
                  ) : null}
                  {sessionOrigin ? (
                    <>
                      <span aria-hidden="true">·</span>
                      <span>
                        {sessionOrigin}
                        {session.readOnly ? " · read-only" : ""}
                      </span>
                    </>
                  ) : null}
                  <span className={`status-chip ${session.status}`}>
                    <i />
                    {statusLabel(session.status)}
                  </span>
                </div>
              </header>

              {olderCursor ? (
                <div className="chat-history-control">
                  {messages.length >= MAX_LOADED_MESSAGES ? (
                    <span className="chat-history-ceiling" role="status">
                      Earlier messages aren&apos;t loaded in this view. Reload
                      the session to reset the loaded history.
                    </span>
                  ) : (
                    <button
                      className="btn small"
                      type="button"
                      disabled={loadingOlder}
                      onClick={() => void loadOlder()}
                    >
                      {loadingOlder ? "Loading older…" : "Load older messages"}
                    </button>
                  )}
                </div>
              ) : null}

              {phase === "loading" ? (
                <TranscriptSkeleton />
              ) : phase === "waiting" ? (
                <div className="empty transcript-waiting">
                  The agent is running, but no messages have been written yet.
                  <button
                    className="text-button"
                    type="button"
                    disabled={retryingTranscript}
                    onClick={() => void retryTranscript()}
                  >
                    {retryingTranscript ? "Retrying…" : "Retry"}
                  </button>
                </div>
              ) : phase === "empty" && checking ? (
                <div className="empty">Checking for messages…</div>
              ) : phase === "empty" && timelineItems.length === 0 ? (
                <div className="empty">
                  {sessionProvider?.capabilities.send === false
                    ? "No messages yet."
                    : "No messages yet. Send the first prompt below."}
                </div>
              ) : phase === "error" ? null : (
                <TranscriptTimeline
                  items={timelineItems}
                  messageID={props.messageID}
                  client={props.client}
                  sessionRef={props.sessionRef}
                  sessionTitle={session?.title ?? "Session"}
                  providerID={session?.providerID}
                  directory={session?.directory}
                  resource={resource}
                  branches={branches}
                  branchBusy={branchBusy}
                  canRetry={
                    Boolean(sessionProvider?.capabilities.retry) && !readOnly
                  }
                  retryBusy={retryBusy}
                  retryModels={retryModels}
                  retryModelValue={modelValue}
                  retryModelLabel={selectedModelLabel}
                  retryModelBusy={selectionSaving}
                  retryModelError={selectionError}
                  canContinue={
                    Boolean(sessionProvider?.capabilities.send) && !readOnly
                  }
                  continueBusy={continueBusy}
                  canEdit={canEdit}
                  editMode={editMode}
                  editingMessageID={editingMessageID}
                  editText={editText}
                  editBusy={editBusy}
                  editError={editError}
                  editDraftStatus={draftSlotStatusText(editDraft.status)}
                  suppressError={Boolean(errorAttention)}
                  subagentStatus={childStatus}
                  speechEnabled={speechEnabled}
                  handoffBusy={handoffBusy}
                  handoffAutoStatus={handoffAutoStatus}
                  {...(artifactFocus ? { artifactFocus } : {})}
                  scrollerRef={transcriptRef}
                  followBottom={atBottom && !stepPanelOpen}
                  onScrollRestored={finishScrollRestore}
                  actions={transcriptActions}
                />
              )}

              {inlineAttention.length > 0 ||
              promptAttention ||
              questionError ? (
                <div
                  className="chat-inline-attention"
                  role="group"
                  aria-label="Needs your input"
                >
                  {inlineAttention.map((item) => (
                    <div
                      className={`chat-inline-attention-item${props.attentionID === item.id ? " is-focused" : ""}`}
                      id={`attention-${item.id}`}
                      key={item.id}
                    >
                      <AttentionCard
                        client={props.client}
                        item={item}
                        busy={attentionBusyID === item.id}
                        inline
                        detail={
                          item.type === "error"
                            ? attentionDetail
                            : item.type === "question"
                              ? item.fields?.some((field) =>
                                  field.description?.trim(),
                                )
                                ? undefined
                                : attentionDetailText(item) ?? latestQuestion
                              : undefined
                        }
                        onAction={(action, input) => void actOnAttention(item, action, input)}
                        onRetry={
                          item.type === "error" &&
                          errorMessage &&
                          sessionProvider?.capabilities.retry &&
                          !readOnly
                            ? () => retryMessage(errorMessage.id)
                            : undefined
                        }
                        retryBusy={retryBusy === errorMessage?.id}
                        retryReview={
                          item.type === "error" &&
                          errorMessage &&
                          sessionProvider?.capabilities.retry &&
                          !readOnly
                            ? {
                                messageId: errorMessage.id,
                                prompt: errorRetryPrompt,
                                failedModel: errorMessage.usage?.model,
                                partial: retryPartialOutput(errorMessage),
                                model: {
                                  value: modelValue,
                                  label: selectedModelLabel || modelValue,
                                  choices: retryModels,
                                  busy: selectionSaving,
                                  error: selectionError,
                                  onChange: (model: string) =>
                                    transcriptActions.retryModelChange(model),
                                },
                                canEdit,
                                onEdit: (message: Message) => beginEdit(message),
                              }
                            : undefined
                        }
                        onContinue={
                          item.type === "error" &&
                          errorMessage &&
                          sessionProvider?.capabilities.send
                            ? () => void continueTurn(errorMessage.id)
                            : undefined
                        }
                        continueBusy={continueBusy === errorMessage?.id}
                      />
                    </div>
                  ))}
                  {promptAttention ? (
                    <div
                      className={`chat-inline-attention-item${props.attentionID === promptAttention.id ? " is-focused" : ""}`}
                      id={`attention-${promptAttention.id}`}
                      key={promptAttention.id}
                    >
                      <AttentionCard
                        client={props.client}
                        item={promptAttention}
                        busy={questionBusy}
                        inline
                        onAction={(action, input) =>
                          void answerPendingQuestion(action, input)
                        }
                      />
                    </div>
                  ) : null}
                  {questionError ? (
                    <div className="chat-inline-note" role="alert">
                      {questionError}
                      <button
                        className="text-button"
                        type="button"
                        onClick={() => setQuestionError(undefined)}
                      >
                        Dismiss
                      </button>
                    </div>
                  ) : null}
                </div>
              ) : null}

              {attentionError ? (
                <div className="chat-inline-note" role="alert">
                  {attentionError}
                  <button className="text-button" type="button" onClick={() => void loadAttention()}>
                    Retry
                  </button>
                </div>
              ) : null}

              {openHandoffs.length > 0 || handoffError ? (
                <div className="chat-inline-handoff">
                  {handoffError ? (
                    <div className="handoff-error-banner" role="alert">
                      {handoffError}
                      <button
                        className="text-button"
                        type="button"
                        onClick={() => setHandoffError(undefined)}
                      >
                        Dismiss
                      </button>
                    </div>
                  ) : null}
                  {openHandoffs.map((handoff) => (
                    <HandoffCard
                      key={handoff.id}
                      handoff={handoff}
                      draft={handoffDrafts[handoff.id] ?? handoff.message}
                      busy={handoffBusy === handoff.id}
                      onChange={(value) =>
                        setHandoffDrafts((current) => ({
                          ...current,
                          [handoff.id]: value,
                        }))
                      }
                      onSend={() => void sendHandoff(handoff)}
                      onCancel={() => void cancelHandoff(handoff)}
                    />
                  ))}
                </div>
              ) : null}

              {handoffAbortNotice ? (
                <div className="handoff-notice" role="status">
                  <span>{handoffAbortNotice}</span>
                  <button
                    className="text-button"
                    type="button"
                    onClick={() => setHandoffAbortNotice("")}
                  >
                    Dismiss
                  </button>
                </div>
              ) : null}
              </section>
              {props.messageID && !messageBarDismissed ? (
                <div
                  className="chat-focus-bar"
                  ref={focusBarRef}
                  role="region"
                  aria-label="Focused message"
                >
                  <span className="chat-focus-text" role="status">
                    {focusedMessage
                      ? `Focused ${focusedMessage.role === "user" ? "message" : "agent message"} · ${formatTime(focusedMessage.createdAt)}`
                      : messageLookup === "loading"
                        ? "Loading message…"
                        : "Message is outside the loaded transcript."}
                  </span>
                  {focusedMessage && sessionProvider?.capabilities.fork ? (
                    <button
                      className="btn small primary"
                      type="button"
                      disabled={forkingMessageID === focusedMessage.id}
                      onClick={() => void forkFromMessage(focusedMessage)}
                    >
                      {forkingMessageID === focusedMessage.id
                        ? "Forking…"
                        : "Fork from here"}
                    </button>
                  ) : messageLookup === "missing" &&
                    olderCursor &&
                    messages.length < MAX_LOADED_MESSAGES ? (
                    <button
                      className="text-button"
                      type="button"
                      onClick={() => {
                        lookupMessageRef.current = undefined;
                        void loadOlder();
                      }}
                    >
                      Load older
                    </button>
                  ) : null}
                  <button
                    className="text-button"
                    type="button"
                    onClick={() => setMessageBarDismissed(true)}
                  >
                    Dismiss
                  </button>
                </div>
              ) : null}
              <button
                className="chat-jump-float"
                type="button"
                data-visible={showJump}
                hidden={!scrollable}
                aria-hidden={showJump ? undefined : true}
                tabIndex={showJump ? 0 : -1}
                inert={!showJump}
                style={{ bottom: focusBarHeight ? focusBarHeight + 12 : undefined }}
                onClick={jumpToLatest}
              >
                {hasBlockingAttention ? "Input needed" : "Jump to latest"}
                <Icon name="arrow-down" size={14} />
              </button>
            </div>

            {sendError ? (
              <div className="alert" role="alert">
                {sendError}
                <button
                  className="text-button"
                  type="button"
                  onClick={() => setSendError(undefined)}
                >
                  Dismiss
                </button>
              </div>
            ) : null}

            {dictation.phase === "error" ? (
              <div className="alert" role="alert">
                {dictation.message}
                <button
                  className="text-button"
                  type="button"
                  onClick={() => setDictation({ phase: "idle" })}
                >
                  Dismiss
                </button>
              </div>
            ) : null}

            {attachmentError ? (
              <div className="alert" role="alert">
                {attachmentError}
                <button
                  className="text-button"
                  type="button"
                  onClick={() => setAttachmentError(undefined)}
                >
                  Dismiss
                </button>
              </div>
            ) : null}

            {branchError ? (
              <div className="alert" role="alert">
                {branchError}
                <button
                  className="text-button"
                  type="button"
                  onClick={() => setBranchError(undefined)}
                >
                  Dismiss
                </button>
              </div>
            ) : null}

            {historyError ? (
              <div className="alert" role="alert">
                {historyError}
                <button
                  className="text-button"
                  type="button"
                  onClick={() => setHistoryError(undefined)}
                >
                  Dismiss
                </button>
              </div>
            ) : null}

            {relayCaptureWarning ? (
              <div
                className="alert handoff-capture-warning"
                role="alert"
              >
                <span>{relayCaptureWarning}</span>
                <button
                  className="text-button"
                  type="button"
                  onClick={() => setRelayCaptureWarning(undefined)}
                >
                  Dismiss
                </button>
              </div>
            ) : null}
            <div className="chat-composer-wrap">
              {session ? (
                <WorkspaceBanner
                  session={session}
                  busy={workspaceBusy}
                  onMove={() => setMoveOpen(true)}
                  onArchive={() => setArchiveOpen(true)}
                  onUnarchive={() => void unarchiveWorkspace()}
                />
              ) : null}
              <LiveWorkStatus
                client={props.client}
                sessionRef={props.sessionRef}
                items={liveWorkItems}
                onOpenSession={props.onOpenSession}
                onRefreshShells={() => void refreshShells()}
                onRefreshChildren={() => void refreshChildren()}
                onShellStopped={(nativeID) =>
                  setStoppedShellIDs((current) => {
                    const next = new Set(current);
                    next.add(nativeID);
                    return next;
                  })
                }
                onSubagentStopped={(ref) =>
                  setStoppedSubagentRefs((current) => {
                    const next = new Set(current);
                    next.add(ref);
                    return next;
                  })
                }
                onOpenChange={setLiveWorkOpen}
              />
              <span className="sr-only" role="status" aria-live="polite">
                {handoffNotice}
              </span>
              <span className="sr-only" role="status" aria-live="polite">
                {queuedItems.length > 0
                  ? `${queuedItems.length} queued message${
                      queuedItems.length === 1 ? "" : "s"
                    }`
                  : ""}
              </span>
              {!online ? (
                <p className="composer-offline-note" role="status">
                  Offline · sends will be queued.
                </p>
              ) : null}
              {queuedItems.length > 0 ? (
                <div
                  className="composer-queued"
                  role="region"
                  aria-label="Queued messages"
                >
                  <button
                    className="composer-queued-summary"
                    type="button"
                    aria-expanded={queuedOpen}
                    aria-controls="composer-queued-list"
                    onClick={() => setQueuedOpen((open) => !open)}
                  >
                    <span className="composer-queued-label">Queued</span>
                    <span className="composer-queued-count">
                      {queuedItems.length}
                    </span>
                    {!queuedOpen ? (
                      <span className="composer-queued-preview">
                        {queuedItems[0]?.text}
                      </span>
                    ) : null}
                    <Icon
                      name="chevron-right"
                      size={14}
                      className="composer-queued-chevron"
                    />
                  </button>
                  {inboxError ? (
                    <div className="composer-queued-error" role="status">
                      {inboxError}
                    </div>
                  ) : null}
                  {queuedOpen ? (
                    <div
                      className="composer-queued-list"
                      id="composer-queued-list"
                    >
                      {queuedItems.map((item) => (
                        <div className="composer-queued-item" key={item.id}>
                          <span className="composer-queued-text">{item.text}</span>
                          <div className="composer-queued-actions">
                            {running ? (
                              <button
                                type="button"
                                disabled={inboxBusy === item.id}
                                onClick={() => void promoteQueued(item)}
                              >
                                Send now
                              </button>
                            ) : null}
                            <button
                              className="composer-queued-remove"
                              type="button"
                              aria-label="Remove queued message"
                              disabled={inboxBusy === item.id}
                              onClick={() => void removeQueued(item)}
                            >
                              <Icon name="x" size={14} />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : null}
                </div>
              ) : null}
              {stagedHistory ? (
                <div
                  className="composer-history"
                  role="group"
                  aria-label="Undo staged"
                >
                  <span className="sr-only" role="status" aria-live="polite">
                    {history?.mode === "revert"
                      ? "Last turn undone."
                      : "Last turn hidden."}
                    {historyNotice ? ` ${historyNotice}` : ""}
                  </span>
                  <div className="composer-history-head">
                    <span className="composer-history-title">Undo staged</span>
                    <span className="composer-history-detail">
                      {history?.mode === "revert"
                        ? stagedFiles.length === 0
                          ? "No files changed"
                          : stagedHistory.filesRestored
                            ? `${stagedFiles.length} file${
                                stagedFiles.length === 1 ? "" : "s"
                              } restored`
                            : `${stagedFiles.length} file${
                                stagedFiles.length === 1 ? "" : "s"
                              } changed, not restored`
                        : "Last turn hidden"}
                    </span>
                    <div className="composer-history-buttons">
                      {restoreFilesSupported &&
                      history?.mode === "revert" &&
                      stagedFiles.length > 0 &&
                      !stagedHistory.filesRestored ? (
                        <button
                          ref={historyRestoreRef}
                          className="composer-history-action danger"
                          type="button"
                          disabled={historyRestoring || running}
                          onClick={() => setHistoryConfirmOpen(true)}
                        >
                          Restore files
                        </button>
                      ) : null}
                      {history?.prompt &&
                      (history.prompt.text !== draft ||
                        history.prompt.attachments.length > 0) ? (
                        <button
                          className="composer-history-action"
                          type="button"
                          aria-expanded={historyPromptOpen}
                          onClick={() => setHistoryPromptOpen((open) => !open)}
                        >
                          {historyPromptOpen ? "Hide prompt" : "Show prompt"}
                        </button>
                      ) : null}
                      {stagedFiles.length > 0 ? (
                        <button
                          className="composer-history-action"
                          type="button"
                          aria-expanded={historyFilesOpen}
                          onClick={() => setHistoryFilesOpen((open) => !open)}
                        >
                          {historyFilesOpen ? "Hide files" : "Show files"}
                        </button>
                      ) : null}
                      {/*
                        Redo is last and pinned right: the other actions appear
                        and disappear as the draft changes, and a Redo that
                        moved would break repeated clicks.
                      */}
                      <button
                        className="composer-history-action composer-history-redo"
                        type="button"
                        disabled={running || historyBusy === "redo"}
                        title={
                          running
                            ? "Redo waits for the current run to finish"
                            : "Restore the undone turn"
                        }
                        onClick={() => void redoLastTurn()}
                      >
                        {historyBusy === "redo" ? "Restoring…" : "Redo"}
                      </button>
                    </div>
                  </div>
                  {historyConfirmOpen ? (
                    <div
                      className="composer-history-confirm"
                      role="group"
                      aria-label="Restore files"
                    >
                      <p>
                        Restore {stagedFiles.length} file
                        {stagedFiles.length === 1 ? "" : "s"} to their state
                        before this turn? Current edits to these paths may be
                        overwritten. Redo restores the conversation and files to
                        how they were when you undid the turn.
                      </p>
                      <div className="composer-history-buttons">
                        <button
                          className="composer-history-action"
                          type="button"
                          autoFocus
                          disabled={historyRestoring}
                          onClick={cancelHistoryConfirm}
                        >
                          Cancel
                        </button>
                        <button
                          className="composer-history-action danger"
                          type="button"
                          disabled={historyRestoring}
                          onClick={() => void restoreHistoryFiles()}
                        >
                          {historyRestoring ? "Restoring…" : "Restore files"}
                        </button>
                      </div>
                    </div>
                  ) : null}
                  {historyPromptOpen && history?.prompt ? (
                    <div className="composer-history-prompt">
                      <p>
                        {history.prompt.text || "This turn had no text."}
                      </p>
                      {history.prompt.attachments.length > 0 ? (
                        <p className="composer-history-attachments">
                          Attachments: {history.prompt.attachments.join(", ")}
                        </p>
                      ) : null}
                      <button
                        className="composer-history-action"
                        type="button"
                        onClick={() => {
                          updateDraft(history.prompt?.text ?? "");
                          setHistoryNotice("Prompt inserted.");
                        }}
                      >
                        Insert prompt
                      </button>
                    </div>
                  ) : null}
                  {historyFilesOpen && stagedFiles.length > 0 ? (
                    <ul className="composer-history-files">
                      {stagedFiles.map((file) => (
                        <li key={file.path}>
                          <span className="composer-history-file-path">
                            {file.path}
                          </span>
                          <span
                            className={`composer-history-file-status ${file.status}`}
                          >
                            {file.status}
                          </span>
                        </li>
                      ))}
                    </ul>
                  ) : null}
                  {historyNotice ? (
                    <p className="composer-history-note">{historyNotice}</p>
                  ) : null}
                </div>
              ) : historyNotice ? (
                <p className="composer-history-notice" role="status">
                  {historyNotice}
                </p>
              ) : null}
              {readOnly ? (
                <div className="composer-readonly" role="status">
                  <Icon name="lock" size={14} />
                  <p>
                    <strong>Read-only</strong> · owned by{" "}
                    {sessionOrigin ?? "another surface"}. Reply there to
                    continue.{" "}
                    <button
                      className="text-button"
                      type="button"
                      disabled={handoffScanBusy}
                      onClick={() => void scanHandoffs()}
                    >
                      {handoffScanBusy ? "Scanning…" : "Scan for relay"}
                    </button>
                  </p>
                </div>
              ) : (
              <form
                className={`chat-composer${workspaceMissing ? " is-workspace-missing" : workspaceArchived ? " is-workspace-archived" : ""}`}
                onPaste={pasteAttachments}
                onSubmit={(event) => {
                  event.preventDefault();
                  void send();
                }}
              >
                {attachSupported ? (
                  <input
                    ref={attachmentInputRef}
                    id="chat-attachment-input"
                    name="attachment"
                    type="file"
                    multiple
                    hidden
                    accept={ATTACHMENT_ACCEPT}
                    onChange={(event) =>
                      uploadAttachments(event.currentTarget.files)
                    }
                  />
                ) : null}
                {stagedAttachments.length > 0 ? (
                  <ul
                    className="composer-attachments"
                    aria-label="Attachments"
                  >
                    {stagedAttachments.map((item) => {
                      const name = item.uploaded?.name ?? item.file.name;
                      const percent = Math.round(item.progress * 100);
                      const pending =
                        item.status === "queued" ||
                        item.status === "uploading";
                      const icon: IconName =
                        item.previewKind === "image"
                          ? "image"
                          : item.previewKind === "text"
                            ? "file"
                            : item.previewKind === "pdf"
                              ? "file"
                              : "paperclip";
                      return (
                        <li
                          className={`composer-attachment is-${item.status}`}
                          key={item.localId}
                        >
                          <span
                            className="composer-attachment-preview"
                            aria-hidden="true"
                          >
                            {item.previewUrl ? (
                              <img src={item.previewUrl} alt="" />
                            ) : (
                              <Icon name={icon} size={18} />
                            )}
                          </span>
                          <span className="composer-attachment-info">
                            <span className="composer-attachment-name" title={name}>
                              {name}
                            </span>
                            {item.status === "failed" ? (
                              <span
                                className="composer-attachment-error"
                                role="alert"
                              >
                                {item.error ?? "Unable to upload the attachment."}
                              </span>
                            ) : item.status === "uploading" ? (
                              <span className="composer-attachment-status">
                                {percent}% ·{" "}
                                {formatBytes(
                                  Math.round(item.file.size * item.progress),
                                )}{" "}
                                of {formatBytes(item.file.size)}
                              </span>
                            ) : item.status === "queued" ? (
                              <span className="composer-attachment-status">
                                Waiting · {formatBytes(item.file.size)}
                              </span>
                            ) : (
                              <span className="composer-attachment-size">
                                {formatBytes(item.file.size)}
                              </span>
                            )}
                            {item.textPreview && item.status !== "failed" ? (
                              <span className="composer-attachment-snippet">
                                {item.textPreview}
                              </span>
                            ) : null}
                            {pending ? (
                              <span
                                className="composer-attachment-progress"
                                role="progressbar"
                                aria-label={`Uploading ${name}`}
                                aria-valuemin={0}
                                aria-valuemax={100}
                                aria-valuenow={percent}
                              >
                                <span style={{ width: `${percent}%` }} />
                              </span>
                            ) : null}
                          </span>
                          <span className="composer-attachment-actions">
                            {item.status === "failed" ? (
                              <button
                                className="composer-attachment-retry"
                                type="button"
                                onClick={() => retryAttachment(item.localId)}
                              >
                                Retry
                              </button>
                            ) : null}
                            <button
                              className="composer-attachment-remove"
                              type="button"
                              aria-label={
                                pending
                                  ? `Cancel upload of ${name}`
                                  : `Remove ${name}`
                              }
                              onClick={() => removeAttachment(item.localId)}
                            >
                              <Icon name="x" size={14} />
                            </button>
                          </span>
                        </li>
                      );
                    })}
                  </ul>
                ) : null}
                {picker ? (
                  <div
                    className="composer-relay"
                    id="composer-inline-picker"
                    role="dialog"
                    aria-label={pickerTitle}
                  >
                    <div className="composer-relay-head">
                      <span>{pickerTitle}</span>
                      <button
                        type="button"
                        aria-label="Close session picker"
                        onClick={closePicker}
                      >
                        <Icon name="x" size={14} />
                      </button>
                    </div>
                    {pickerLoading ? (
                      <p className="composer-relay-note">Loading sessions…</p>
                    ) : null}
                    {pickerError ? (
                      <p className="composer-relay-note error" role="alert">
                        {pickerError}
                      </p>
                    ) : null}
                    {!pickerLoading && !pickerError ? (
                      <>
                        {picker.mode === "relay" &&
                        !pickerQuery &&
                        pickerProviders.length > 0 ? (
                          <div
                            className="composer-relay-providers"
                            aria-label="Filter by provider"
                          >
                            {pickerProviders.map((provider) => (
                              <button
                                key={provider}
                                type="button"
                                onClick={() => {
                                  const prefix = `${provider}:`;
                                  const caret = picker.start + prefix.length;
                                  applyInlineEdit(
                                    picker.start,
                                    picker.end,
                                    prefix,
                                    caret,
                                  );
                                  setPicker({
                                    ...picker,
                                    end: caret,
                                    query: prefix,
                                  });
                                }}
                              >
                                {provider}:
                              </button>
                            ))}
                          </div>
                        ) : null}
                        <div
                          className="composer-relay-list"
                          role="listbox"
                          aria-label="Sessions"
                        >
                          {filteredPickerSessions.map((candidate, index) => (
                            <button
                              key={candidate.ref}
                              type="button"
                              role="option"
                              aria-selected={index === pickerActive}
                              className={`composer-relay-row${index === pickerActive ? " active" : ""}`}
                              onMouseEnter={() => setPickerActiveIndex(index)}
                              onClick={() => choosePickerTarget(candidate)}
                            >
                              <span className="composer-relay-title">
                                {candidate.title}
                              </span>
                              <span className="composer-relay-meta">
                                {[candidate.project, candidate.providerID]
                                  .filter(Boolean)
                                  .join(" · ") || candidate.ref}
                              </span>
                            </button>
                          ))}
                          {filteredPickerSessions.length === 0 ? (
                            <p className="composer-relay-note">
                              {pickerQuery
                                ? "No sessions match that provider or search."
                                : picker.mode === "relay"
                                  ? "No other sessions available."
                                  : "No sessions available."}
                            </p>
                          ) : null}
                        </div>
                      </>
                    ) : null}
                  </div>
                ) : null}
                {suggestState !== "idle" || suggestions.length > 0 ? (
                  <div className="composer-suggest" aria-live="polite">
                    <div className="composer-suggest-head">
                      <span className="composer-suggest-label">Suggested</span>
                      {suggestState === "loading" ? (
                        <span className="composer-suggest-status">
                          Reading session…
                        </span>
                      ) : null}
                      {suggestState === "error" ? (
                        <span className="composer-suggest-status error">
                          {suggestError}
                        </span>
                      ) : null}
                      {suggestions.length > 0 ? (
                        <button
                          className="composer-suggest-dismiss"
                          type="button"
                          aria-label="Dismiss suggestions"
                          onClick={dismissSuggestions}
                        >
                          <Icon name="x" size={14} />
                        </button>
                      ) : null}
                    </div>
                    {suggestions.length > 0 ? (
                      <div className="composer-suggest-list">
                        {suggestions.map((option) => (
                          <button
                            className="composer-suggest-chip"
                            type="button"
                            key={option.id}
                            aria-label={`Use suggestion: ${option.text}`}
                            onClick={() => insertSuggestion(option)}
                          >
                            <span>{option.text}</span>
                            {roleTag(option.role) ? (
                              <span className="composer-suggest-tag">
                                {roleTag(option.role)}
                              </span>
                            ) : null}
                          </button>
                        ))}
                      </div>
                    ) : null}
                    {suggestState === "error" ? (
                      <button
                        className="composer-suggest-retry"
                        type="button"
                        onClick={() => void suggestReplies()}
                      >
                        Retry
                      </button>
                    ) : null}
                  </div>
                ) : null}
                <div className="composer-field">
                  {highlightActive ? (
                    <div
                      className="composer-highlight"
                      ref={highlightRef}
                      aria-hidden="true"
                    >
                      {inlineHighlight.map((segment, index) =>
                        segment.kind === "text" ? (
                          <Fragment key={`${index}-text`}>
                            {segment.text}
                          </Fragment>
                        ) : (
                          <span
                            key={`${index}-${segment.kind}`}
                            className={`composer-token ${segment.kind}`}
                          >
                            {segment.text}
                          </span>
                        ),
                      )}
                      {"\u200b"}
                    </div>
                  ) : null}
                  <textarea
                    ref={composerInputRef}
                    id="chat-composer-input"
                    name="message"
                    rows={1}
                    value={draft}
                    aria-label={`Reply to ${session.title}`}
                    aria-describedby={
                      workspaceBlocked
                        ? "chat-composer-hint workspace-banner-copy"
                        : "chat-composer-hint"
                    }
                    aria-haspopup="dialog"
                    aria-expanded={Boolean(picker)}
                    aria-controls={
                      picker ? "composer-inline-picker" : undefined
                    }
                    placeholder={
                      workspaceArchived
                        ? "Restore this session to continue"
                        : workspaceMissing
                          ? "Move this session to continue"
                          : readOnly
                            ? `Read-only · owned by ${
                                sessionOrigin ?? "another surface"
                              }`
                            : "Reply…"
                    }
                    readOnly={workspaceBlocked || readOnly}
                    onChange={(event) => {
                      updateDraft(event.currentTarget.value);
                      syncPicker();
                    }}
                    onSelect={() => syncPicker()}
                    onPaste={handleComposerPaste}
                    onScroll={(event) => {
                      const highlight = highlightRef.current;
                      if (!highlight) return;
                      highlight.scrollTop = event.currentTarget.scrollTop;
                      highlight.scrollLeft = event.currentTarget.scrollLeft;
                    }}
                    onKeyDown={(event) => {
                      if (picker) {
                        if (
                          event.key === "ArrowDown" ||
                          event.key === "ArrowUp"
                        ) {
                          if (filteredPickerSessions.length > 0) {
                            event.preventDefault();
                            const delta = event.key === "ArrowDown" ? 1 : -1;
                            setPickerActiveIndex(
                              (pickerActive +
                                delta +
                                filteredPickerSessions.length) %
                                filteredPickerSessions.length,
                            );
                          }
                          return;
                        }
                        if (
                          event.key === "Enter" &&
                          !event.metaKey &&
                          !event.ctrlKey &&
                          filteredPickerSessions[pickerActive]
                        ) {
                          event.preventDefault();
                          choosePickerTarget(
                            filteredPickerSessions[pickerActive]!,
                          );
                          return;
                        }
                        if (event.key === "Escape") {
                          event.preventDefault();
                          closePicker();
                          return;
                        }
                      }
                      if (
                        event.key === "Enter" &&
                        (event.metaKey || event.ctrlKey)
                      ) {
                        event.preventDefault();
                        void send();
                      }
                    }}
                  />
                </div>
                {dictation.phase === "starting" ||
                dictation.phase === "recording" ||
                dictation.phase === "transcribing" ? (
                  <>
                    <span className="sr-only" role="status" aria-live="polite">
                      {dictation.phase === "starting"
                        ? "Starting dictation"
                        : dictation.phase === "recording"
                          ? "Recording"
                          : "Transcribing"}
                    </span>
                    <div className="composer-dictation">
                      <span
                        className="composer-dictation-dot"
                        aria-hidden="true"
                      />
                      <span>
                        {dictation.phase === "starting"
                          ? "Starting dictation…"
                          : dictation.phase === "recording"
                            ? "Recording"
                            : "Transcribing…"}
                      </span>
                      {dictation.phase === "recording" ? (
                        <span
                          className="composer-dictation-time"
                          aria-hidden="true"
                        >
                          {formatDictationDuration(dictationElapsedMs)}
                        </span>
                      ) : null}
                    </div>
                  </>
                ) : null}
                {relayTargetStatus ? (
                  <p
                    className={`composer-relay-status ${
                      relayTargetStatus.kind === "valid"
                        ? "valid"
                        : relayTargetStatus.kind === "incomplete" ||
                            relayTargetStatus.kind === "checking"
                          ? "pending"
                          : "invalid"
                    }`}
                    role={
                      relayTargetStatus.kind === "valid" ||
                      relayTargetStatus.kind === "incomplete" ||
                      relayTargetStatus.kind === "checking"
                        ? "status"
                        : "alert"
                    }
                  >
                    <span
                      className="composer-relay-status-dot"
                      aria-hidden="true"
                    />
                    <span>{relayTargetStatus.text}</span>
                  </p>
                ) : null}
                <div className={`chat-composer-bar ${running ? "running" : ""}`}>
                  {showSelection ? (
                    <button
                      ref={contextChipRef}
                      className={`composer-context-chip ${selectionError ? "error" : ""}`}
                      type="button"
                      aria-haspopup="dialog"
                      aria-expanded={contextOpen}
                      aria-controls="composer-context-sheet"
                      aria-label={`Model and agent: ${contextChipTitle || contextChipLabel}`}
                      title={contextChipTitle || undefined}
                      onClick={() => {
                        setToolsOpen(false);
                        setContextOpen(true);
                      }}
                    >
                      <span className="composer-context-label">
                        {selectedAgentLabel ? (
                          <span className="composer-context-agent">
                            {selectedAgentLabel}
                          </span>
                        ) : selectedModelLabel ? null : (
                          <span className="composer-context-agent">
                            {contextChipLabel}
                          </span>
                        )}
                        {selectedModelLabel ? (
                          <span className="composer-context-model">
                            {selectedAgentLabel
                              ? ` · ${selectedModelLabel}`
                              : selectedModelLabel}
                          </span>
                        ) : null}
                      </span>
                      <Icon
                        name="chevron-down"
                        size={12}
                        className="composer-context-chevron"
                      />
                    </button>
                  ) : null}
                  <div className="composer-inline-tools">
                    {attachSupported ? (
                      <button
                        className="composer-voice composer-icon composer-desktop-tool"
                        type="button"
                        aria-label="Attach"
                        title="Attach a file"
                        disabled={uploadingAttachments > 0}
                        onClick={() => attachmentInputRef.current?.click()}
                      >
                        <Icon name="paperclip" size={20} />
                      </button>
                    ) : null}
                  </div>
                  {showSelection ? (
                    <div className="composer-options">
                      {renderSelection("inline")}
                    </div>
                  ) : null}
                  <span
                    id="chat-composer-hint"
                    className={`composer-hint ${draftStatus === "error" ? "error" : ""}`}
                  >
                    {composerHint}
                  </span>
                  <div className="composer-actions">
                    {hasComposerTools ? (
                      <div className="composer-tools" ref={toolsRef}>
                        <button
                          ref={toolsToggleRef}
                          className="composer-voice composer-tools-toggle"
                          type="button"
                          aria-label="More composer actions"
                          aria-expanded={toolsOpen}
                          aria-controls="composer-tools-menu"
                          onClick={() => setToolsOpen((open) => !open)}
                        >
                          <Icon name="ellipsis" size={20} />
                        </button>
                        {toolsOpen ? (
                          <div
                            className="composer-tools-menu"
                            id="composer-tools-menu"
                            role="group"
                            aria-label="Composer tools"
                          >
                            {suggestEnabled ? (
                              <button
                                type="button"
                                disabled={
                                  suggestState === "loading" ||
                                  dictationBusy ||
                                  sending
                                }
                                onClick={() => {
                                  setToolsOpen(false);
                                  runSuggest();
                                }}
                              >
                                <Icon name="bulb" size={16} />
                                <span>
                                  {suggestState === "loading"
                                    ? "Reading…"
                                    : "Suggest a reply"}
                                </span>
                              </button>
                            ) : null}
                            {undoAvailable ? (
                              <>
                                <button
                                  type="button"
                                  title={undoDisabledReason}
                                  disabled={
                                    running || sending || historyBusy === "undo"
                                  }
                                  onClick={() => void undoLastTurn()}
                                >
                                  <Icon name="undo" size={16} />
                                  <span>
                                    {historyBusy === "undo"
                                      ? "Undoing…"
                                      : history?.staged
                                        ? "Undo one more turn"
                                        : "Undo last turn"}
                                  </span>
                                </button>
                                {undoDisabledReason ? (
                                  <span className="composer-tools-note">
                                    {undoDisabledReason}
                                  </span>
                                ) : null}
                              </>
                            ) : null}
                            {running && canSteer && canQueue ? (
                              <button
                                type="button"
                                disabled={
                                  sending ||
                                  selectionSaving ||
                                  (!draft.trim() && attachments.length === 0) ||
                                  dictationBusy ||
                                  uploadingAttachments > 0
                                }
                                onClick={() => void send("queue")}
                              >
                                <Icon name="layers" size={16} />
                                <span>Queue</span>
                              </button>
                            ) : null}
                            <button type="button" onClick={startRelay}>
                              <Icon name="fork" size={16} />
                              <span>Relay to a session</span>
                            </button>
                            <button type="button" onClick={startReference}>
                              <Icon name="message" size={16} />
                              <span>Reference a session</span>
                            </button>
                            {attachSupported ? (
                              <button
                                type="button"
                                className="composer-tools-mobile"
                                disabled={uploadingAttachments > 0}
                                onClick={() => {
                                  setToolsOpen(false);
                                  attachmentInputRef.current?.click();
                                }}
                              >
                                <Icon name="paperclip" size={16} />
                                <span>
                                  {uploadingAttachments > 0
                                    ? "Uploading…"
                                    : "Attach a file"}
                                </span>
                              </button>
                            ) : null}
                            {dictationSupported ? (
                              <button
                                type="button"
                                className={
                                  dictation.phase === "recording"
                                    ? "recording"
                                    : undefined
                                }
                                disabled={
                                  dictation.phase === "starting" ||
                                  dictation.phase === "transcribing"
                                }
                                aria-pressed={dictation.phase === "recording"}
                                onClick={() => {
                                  setToolsOpen(false);
                                  toggleDictation();
                                }}
                              >
                                <Icon name="mic" size={16} />
                                <span>
                                  {dictation.phase === "starting"
                                    ? "Starting…"
                                    : dictation.phase === "recording"
                                      ? "Stop dictation"
                                      : dictation.phase === "transcribing"
                                        ? "Transcribing…"
                                        : "Dictate"}
                                </span>
                              </button>
                            ) : null}
                          </div>
                        ) : null}
                      </div>
                    ) : null}
                    {running ? (
                      <button
                        className="btn small composer-interrupt"
                        type="button"
                        disabled={interrupting || readOnly}
                        aria-label={
                          interrupting
                            ? "Interrupting"
                            : "Interrupt the running agent"
                        }
                        title={
                          interrupting
                            ? "Interrupting"
                            : "Interrupt the running agent"
                        }
                        onClick={() => void interrupt()}
                      >
                        <span className="composer-interrupt-long">
                          {interrupting ? "Interrupting…" : "Interrupt"}
                        </span>
                        <span className="composer-interrupt-short">
                          {interrupting ? "Stopping…" : "Stop"}
                        </span>
                        <span
                          className="composer-stop-square"
                          aria-hidden="true"
                        />
                      </button>
                    ) : null}
                    {running && canSteer && canQueue ? (
                      <button
                        className="composer-voice composer-queue composer-desktop-tool"
                        type="button"
                        aria-label="Queue message for the running agent"
                        disabled={
                          readOnly ||
                          sending ||
                          selectionSaving ||
                          (!draft.trim() && attachments.length === 0) ||
                          dictationBusy ||
                          uploadingAttachments > 0
                        }
                        onClick={() => void send("queue")}
                      >
                        Queue
                      </button>
                    ) : null}
                    <button
                      className="btn primary composer-send"
                      type="submit"
                      aria-label={
                        workspaceArchived
                          ? "Restore the session to send"
                          : workspaceMissing
                            ? "Move the session to send"
                            : running && canSteer
                            ? "Steer the running agent"
                            : running && canQueue
                              ? "Queue message for the running agent"
                              : sending
                                ? "Sending message"
                                : "Send message"
                      }
                      disabled={
                        readOnly ||
                        workspaceBlocked ||
                        sending ||
                        selectionSaving ||
                        (!draft.trim() && attachments.length === 0) ||
                        dictationBusy ||
                        uploadingAttachments > 0 ||
                        (running && !canSteer && !canQueue)
                      }
                    >
                      <span className="composer-send-label">
                        {running && canSteer
                          ? "Steer"
                          : running && canQueue
                            ? "Queue"
                            : sending
                              ? "Sending…"
                              : "Send"}
                      </span>
                    </button>
                  </div>
                </div>
              </form>
              )}
            </div>
          </>
        ) : null}
      </div>

      {session && props.inspectorTab ? (
        <SessionInspector
          tab={props.inspectorTab}
          artifactCount={artifactCount}
          onTabChange={props.onInspectorTabChange}
          onClose={props.onInspectorClose}
          details={
            <SessionDetails
              client={props.client}
              session={session}
              provider={sessionProvider}
              markingRead={markingRead}
              interrupting={interrupting}
              context={contextReading}
              onMarkRead={detailsActions.markRead}
              onInterrupt={detailsActions.interrupt}
              onSessionUpdated={detailsActions.updated}
              onSessionDeleted={detailsActions.deleted}
              onMoveSession={detailsActions.move}
              onNewSession={detailsActions.newSession}
              onOpenSession={props.onOpenSession}
            />
          }
          artifacts={
            sessionArtifacts ? (
              <SessionArtifactsContent
                artifacts={sessionArtifacts}
                client={props.client}
                resource={resource}
                loading={loading || checking || phase === "loading"}
                onLocate={locateArtifact}
              />
            ) : null
          }
        />
      ) : null}

      {session ? (
        <MoveSessionDialog
          open={moveOpen}
          client={props.client}
          session={session}
          onClose={() => setMoveOpen(false)}
          onMoved={(next) => {
            setSession(next);
            writeSessionCache(next);
            props.onSessionChange(next);
            void refreshFileRoots();
            setMoveOpen(false);
            requestAnimationFrame(() => composerInputRef.current?.focus());
          }}
        />
      ) : null}

      {session ? (
        <ArchiveSessionDialog
          open={archiveOpen}
          client={props.client}
          session={session}
          onClose={() => setArchiveOpen(false)}
          onArchived={(next) => {
            setSession(next);
            writeSessionCache(next);
            props.onSessionChange(next);
            setArchiveOpen(false);
          }}
        />
      ) : null}

      <NewSessionDialog
        open={newSessionOpen}
        client={props.client}
        providers={props.providers}
        defaults={newSessionDefaults}
        context={
          session
            ? {
                providerLabel:
                  props.providers.find(
                    (provider) => provider.id === session.providerID,
                  )?.name ?? session.providerID,
                ...(session.project ? { project: session.project } : {}),
                ...(newSessionDefaults?.directory
                  ? { directory: newSessionDefaults.directory }
                  : {}),
                ...(session.agent ? { agent: session.agent } : {}),
                ...(session.model ? { model: session.model } : {}),
              }
            : undefined
        }
        onClose={() => setNewSessionOpen(false)}
        onCreated={(ref) => {
          setNewSessionOpen(false);
          props.onOpenSession(ref);
        }}
      />

      {previewPath && resource.sessionRef ? (
        <FilePreview
          path={previewPath}
          client={props.client}
          resource={resource}
          onClose={() => {
            setPreviewPath(undefined);
            props.onPreviewClose?.();
          }}
          onPreviewFile={(path) => setPreviewPath(path)}
        />
      ) : null}

      {contextOpen && showSelection ? (
        <>
          <div
            className="composer-sheet-scrim"
            aria-hidden="true"
            onClick={() => setContextOpen(false)}
          />
          <section
            ref={contextSheetRef}
            className="composer-sheet"
            id="composer-context-sheet"
            role="dialog"
            aria-modal="true"
            aria-labelledby="composer-context-title"
          >
            <header className="composer-sheet-head">
              <h2 className="composer-sheet-title" id="composer-context-title">
                Model &amp; agent
              </h2>
              <button
                ref={contextCloseRef}
                className="icon-btn"
                type="button"
                aria-label="Close model and agent"
                onClick={() => setContextOpen(false)}
              >
                <Icon name="x" size={16} />
              </button>
            </header>
            <div className="composer-sheet-body">
              {renderSelection("sheet")}
            </div>
            <footer className="composer-sheet-foot">
              <span className="composer-sheet-note">
                {running
                  ? "Applies from the next model call."
                  : "Applies to this session."}
              </span>
              <button
                className="btn small"
                type="button"
                onClick={() => setContextOpen(false)}
              >
                Done
              </button>
            </footer>
          </section>
        </>
      ) : null}
    </div>
  );
}
