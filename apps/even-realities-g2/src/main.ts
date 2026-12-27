import "@fontsource-variable/inter/wght.css";
import "@fontsource/ibm-plex-mono/latin-400.css";
import {
  AudioInputSource,
  CreateStartUpPageContainer,
  EvenAppBridge,
  ImageRawDataUpdate,
  ImageRawDataUpdateResult,
  MenuContainerProperty,
  MenuItemProperty,
  RebuildPageContainer,
  TextContainerProperty,
  TextContainerUpgrade,
  waitForEvenAppBridge,
} from "@evenrealities/even_hub_sdk";
import type {
  AnswerChoice,
  AssistantView,
  Attention,
  AttentionField,
  Message,
  PendingQuestion,
  PendingQuestionSummary,
  QuestionPrompt,
  ReplyOption,
  RetryPreview,
  SendAnswer,
  SendInput,
  Session,
  SessionPage,
  Snapshot,
  SpeechPreview,
} from "@amoshydra/oktoso-contracts";
import {
  HubClient,
  applyMessageDelta,
  canScanPairingQr,
  messageDeltaFromHubEvent,
  messageFromHubEvent,
  pairingCodeFromInput,
  scanPairingQr,
} from "@amoshydra/oktoso-client";
import {
  ReadAloudController,
  type ReadAloudState,
} from "@amoshydra/oktoso-read-aloud";
import {
  chatScrollStep,
  clampLine,
  frameSignature,
  pageChoices,
  wrapText,
} from "@amoshydra/oktoso-wearable-core";
import {
  activityForMessages,
  buildChat,
  compactChatMessages,
  initialViewport,
  mergeChatMessages,
  nextViewport,
  readableChatText,
  syntheticChatLines,
  type ChatBuild,
} from "./chat-model";
import {
  FIT_WIDTH_PAN_STEP,
  PHOTO_HEIGHT,
  analyzePhoto,
  clampFitWidthPan,
  fitWidthTiles,
  photoFitWidthPlane,
  photoOverlay,
  type FitWidthGeometry,
  type FitWidthPlane,
} from "./g2-image";
import {
  chatImageList,
  chatOverlayImage,
  clampMiddle,
  displayImageName,
  messageImageRefs,
  type ChatImage,
} from "./image-model";
import {
  batchStepAfter,
  buildAnswerMetadata,
  buildAnswerRows,
  buildAnswerSummary,
  buildBatchAnswerMetadata,
  buildBatchQuestionRows,
  buildBatchReviewRows,
  buildReaderView,
  buildReviewRows,
  buildReviewSummary,
  composeBatchAnswer,
  firstMissingBatchAnswer,
  isFreeAnswerSentinel,
  questionReaderText,
  replyModelConfigured,
  suggestionQuestionId,
  textOverflows,
  type AnswerRow,
  type BatchAnswerDraft,
  type ReaderView,
  type SuggestionTarget,
} from "./answer-model";
import { glassInput, type GlassInput } from "./input";
import {
  attentionActionsFor,
  opensChatDirectly,
  sortAttention,
  visibleAttention,
} from "./attention-model";
import { phoneListBody, stripActionPrefix } from "./phone-list";
import { LiveBatcher } from "./live-batch";
import {
  hasPendingQuestionTool,
  holdsQuestionDraft,
  shouldRefreshQuestion,
} from "./question-live";
import {
  approvalAction,
  approvalAttention,
  isAutomationApproval,
} from "./approval-model";
import {
  isRelayAttention,
  relayAction,
  relayAttention,
  relayHandoffID,
  relayPayload,
  relayReaderHeader,
  relayReaderText,
} from "./relay-model";
import {
  classifyFailure,
  providerIssueLabel,
  turnErrorText,
  type FailureInfo,
} from "./failure";
import {
  CHAT_IMAGE_BOTTOM_ID,
  CHAT_IMAGE_TOP_ID,
  chatImageOverlayPage,
  listPage,
  markerPage,
  minimalPage,
  photoPage,
  textPage,
} from "./layout";
import {
  forgetPendingSend,
  loadPendingSends,
  rememberPendingSend,
  type PendingSend,
} from "./pending-send";
import { selectSendKey } from "./send-key";
import {
  collectSessionSections,
  filterVisibleSessions,
  isSessionVisible,
  loadHiddenSections,
  saveHiddenSections,
  sessionSectionDisplay,
} from "./session-filter";
import { SESSIONS_PER_PAGE, sessionListPage } from "./sessions-model";
import { MENU_ID, menuForScreen, type MenuEntry } from "./menu";
import {
  newerSpeechAfter,
  speechQueueFromPosition,
  type SpeechItem,
} from "./speech";
import {
  deviceAwake,
  glassesStatusLabel,
  shouldPauseConnection,
  type GlassesSnapshot,
} from "./device";
import { landingScreen, type LaunchSourceName } from "./launch";
import {
  LOADER_PROXY_FLAG,
  LOADER_SESSION_FLAG,
  loaderContext,
  rootBackAction,
} from "./plugin-loader";
import {
  pcmBytes,
  pcmChunksToWav,
  orderReplyOptions,
  speechConfigured,
  transcriptionConfigured,
  voiceScreen,
  withVoiceOption,
  VOICE_REPLY_OPTION,
  type VoicePhase,
  type VoiceScreen,
} from "./voice";
import {
  attentionHeader,
  attentionRowLabel,
  sessionHeader,
  sessionRowLabel,
  sessionMarker,
  statusGlyph,
  legendRows,
} from "./labels";

const TOKEN_KEY = "oktoso-even-g2-token";
const CURRENT_KEY = "oktoso-even-g2-current";
const READ_SUPPRESSION_MS = 15_000;
/** Hub attention stays cached for a few seconds after mark-read; suppress its stale unread row. */
const recentlyRead = new Map<string, { readAt: number; updatedAt: number }>();
const APP_VERSION =
  typeof __APP_VERSION__ === "string" ? __APP_VERSION__ : "dev";
const SESSION_REFRESH_WINDOW_MS = 7 * 24 * 60 * 60 * 1000;
const RECENT_BATCH_SIZE = 25;
const RECENT_MAX_BATCHES = 8;
const READABLE_PAGE_SIZE = 50;
/** Match the 2,000-message transcript ceiling used by the web and assistant. */
const READABLE_MAX_PAGES = 40;

type Screen =
  | "pairing"
  | "home"
  | "inbox"
  | "sessions"
  | "attention"
  | "chat"
  | "images"
  | "image"
  | "pending"
  | "answer"
  | "answer-sent"
  | "answer-confirm"
  | "answer-stale"
  | "answer-suggestions"
  | "answer-review"
  | "answer-review-text"
  | "batch"
  | "batch-review"
  | "reply"
  | "choices"
  | "voice"
  | "failure"
  | "legend"
  | "settings"
  | "interrupt-confirm"
  | "turn-failed"
  | "turn-retry";

interface AppState {
  screen: Screen;
  attention: Attention[];
  attentionTotal: number;
  attentionExpanded: boolean;
  sessions: Session[];
  sessionPage: number;
  sessionsNext?: string;
  returnScreen: Screen;
  selectedAttention?: Attention;
  sessionRef?: string;
  sessionTitle?: string;
  sessionProject?: string;
  sessionParentRef?: string;
  sessionStatus?: Session["status"];
  sessionDirectory?: string;
  sessionModel?: string;
  turnRetryPreview?: RetryPreview;
  turnRetryLoading: boolean;
  turnRetryError?: string;
  chatMessages: Message[];
  chatLines: string[];
  chatLineMessages: number[];
  chatLineImages: Array<string | undefined>;
  chatImages: Record<string, ChatImage>;
  chatMessageCount: number;
  chatOffset: number;
  chatNewBelow: boolean;
  chatActivity: string;
  chatLoading: boolean;
  imageCurrent?: ChatImage;
  imageTiles: Uint8Array[];
  imageLoading: boolean;
  imageError?: string;
  imageReturnScreen: Screen;
  imageFit: "fit" | "width";
  imagePan: number;
  imageMaxPan: number;
  imageHeight: number;
  imageCanFitWidth: boolean;
  imagesReturnScreen: Screen;
  imagesCursor: number;
  replyOptions: ReplyOption[];
  replyPage: number;
  replyLoading: boolean;
  replyReturnScreen: Screen;
  choiceOptions: ReplyOption[];
  choicePage: number;
  suggestions: ReplyOption[];
  suggestionLoading: boolean;
  suggestionError?: string;
  /** What a tapped candidate does: send it, or store a batch question's answer. */
  suggestionTarget?: SuggestionTarget;
  question?: QuestionPrompt;
  questionSummaries: Record<string, PendingQuestionSummary>;
  batchAnswers: Record<string, BatchAnswerState>;
  /** The question the batch entries belong to; a revision change resets them. */
  batchRevision?: string;
  batchIndex: number;
  voicePurpose: "reply" | "batch";
  voiceQuestionId?: string;
  answerText?: string;
  pendingAnswerText?: string;
  answerBusy: boolean;
  answerError?: string;
  answerMode: boolean;
  answerStale?: "changed" | "resolved";
  answerKey?: string;
  answerKeyText?: string;
  messageKey?: string;
  messageKeyText?: string;
  messageBusy: boolean;
  pendingAnswerChoice?: AnswerChoice;
  reviewChoice?: AnswerChoice;
  reviewText?: string;
  reviewSendText?: string;
  reviewLabel?: string;
  /** Set only when the review is a long reply suggestion. */
  reviewReplyOption?: ReplyOption;
  reviewFrom: "answer" | "suggestions" | "reply";
  readerHeader?: string;
  readerText?: string;
  readerOffset: number;
  readerReturnScreen: Screen;
  notice?: string;
  failure?: FailureInfo;
  failureReturnScreen: Screen;
  voiceReturnScreen: Screen;
  interruptReturnScreen: Screen;
  turnFailureReturnScreen: Screen;
  chatFailure?: FailureInfo;
  streamStatus: "connecting" | "live" | "reconnecting" | "polling";
  settingsBusy: boolean;
  settingsNotice?: string;
  lastRefreshAt?: number;
}

interface BatchAnswerState {
  choice?: AnswerChoice;
  text: string;
}

const state: AppState = {
  screen: "pairing",
  attention: [],
  attentionTotal: 0,
  attentionExpanded: false,
  sessions: [],
  sessionPage: 0,
  sessionsNext: undefined,
  returnScreen: "home",
  chatMessages: [],
  chatLines: [],
  chatLineMessages: [],
  chatLineImages: [],
  chatImages: {},
  chatMessageCount: 0,
  chatOffset: 0,
  chatNewBelow: false,
  chatActivity: "",
  chatLoading: false,
  imageTiles: [],
  imageLoading: false,
  imageReturnScreen: "chat",
  imageFit: "fit",
  imagePan: 0,
  imageMaxPan: 0,
  imageHeight: 0,
  imageCanFitWidth: false,
  imagesReturnScreen: "chat",
  imagesCursor: 0,
  replyOptions: [],
  replyPage: 0,
  replyLoading: false,
  replyReturnScreen: "chat",
  choiceOptions: [],
  choicePage: 0,
  suggestions: [],
  suggestionLoading: false,
  suggestionTarget: undefined,
  question: undefined,
  questionSummaries: {},
  batchAnswers: {},
  batchRevision: undefined,
  batchIndex: 0,
  voicePurpose: "reply",
  voiceQuestionId: undefined,
  answerText: undefined,
  pendingAnswerText: undefined,
  answerBusy: false,
  answerError: undefined,
  answerMode: false,
  answerStale: undefined,
  answerKey: undefined,
  answerKeyText: undefined,
  messageKey: undefined,
  messageKeyText: undefined,
  messageBusy: false,
  pendingAnswerChoice: undefined,
  reviewChoice: undefined,
  reviewText: undefined,
  reviewSendText: undefined,
  reviewLabel: undefined,
  reviewFrom: "answer",
  reviewReplyOption: undefined,
  readerHeader: undefined,
  readerText: undefined,
  readerOffset: 0,
  readerReturnScreen: "answer-review",
  failureReturnScreen: "home",
  voiceReturnScreen: "chat",
  interruptReturnScreen: "chat",
  turnFailureReturnScreen: "chat",
  turnRetryLoading: false,
  streamStatus: "connecting",
  settingsBusy: false,
};

const MAX_VOICE_BYTES = 4_000_000;
const MAX_VOICE_MS = 60_000;
const SEND_TIMEOUT_MS = 30_000;
/** A tap that opened or closed the voice screen must not also act on the new one. */
const VOICE_TAP_GUARD_MS = 900;
let voiceActive = false;
let voiceBusy = false;
let voiceChunks: Uint8Array[] = [];
let voiceBytes = 0;
let voiceFrames = 0;
let voiceStartedAt = 0;
let voicePhase: VoicePhase = "listening";
let voiceDetail = "";
let voiceCaption = "";
let voiceHeard = "";
let voiceTapGuardUntil = 0;
let voiceAvailable = false;
let replyAvailable = false;
let replySettingsView: AssistantView | undefined;
let replySettingsBusy = false;
let speechAvailable = false;
let speechState: "idle" | "preparing" | "playing" = "idle";
let speechRequest = 0;
let speechQueue: SpeechItem[] = [];
let speechLastID: string | undefined;
let speechActiveItem: SpeechItem | undefined;
let speechFallbackItem: SpeechItem | undefined;
let speechFallbackTotal = 0;
let speechRetrying = false;
let speechPosition = 0;
let speechTotal = 0;
const readAloud = new ReadAloudController();
let voiceTimer: ReturnType<typeof setTimeout> | undefined;

let bridge: EvenAppBridge | undefined;
let client: HubClient | undefined;
let pendingSends: PendingSend[] = loadPendingSends();
let hiddenSections = loadHiddenSections();
let storedToken = localStorage.getItem(TOKEN_KEY) ?? "";
/** The phone's own compose target; it follows the glasses until pinned. */
let phoneComposeRef: string | undefined;
let phoneComposeTitle = "";
let phoneComposePinned = false;
let phoneSessionOptions: Session[] = [];
let phoneSessionsRequest = 0;
let pairingExpanded = false;
let pollTimer: ReturnType<typeof setTimeout> | undefined;
let pollDelay = 4_000;
let lastEventSeq = 0;
let eventSeqTimer: ReturnType<typeof setTimeout> | undefined;
let scanController: AbortController | undefined;
let replyRequest = 0;
let suggestionRequest = 0;
/** Generated candidates keyed by session + question revision + question. */
const suggestionCache = new Map<string, ReplyOption[]>();
const suggestionInflight = new Map<string, Promise<ReplyOption[]>>();
const SUGGESTION_CACHE_MAX = 12;
let replyPrefetchTimer: ReturnType<typeof setTimeout> | undefined;
let replyPrefetchKey = "";
let inputCount = 0;
let frameCount = 0;
let lastInputMs = 0;
let lastFrameMs = 0;
const CHAT_VISIBLE_LINES = 6;
const CHAT_SCROLL_BURST_MS = 500;
let eventQueue: any[] = [];
let eventBusy = false;
let previewListItems: string[] | undefined;
/**
 * The rows exactly as the host page declared them. A cursor move must not rebuild
 * the page, so it mirrors these instead of the preview labels: answer and review
 * pages hand the host stripped rows, and the preview labels keep their action
 * prefix.
 */
let mirrorItems: string[] | undefined;
let previewCursor = 0;
let phoneListStart = 0;
let previewHeaderText = "";
let previewBodyText = "";
let previewFooterText = "";
let mirrorActive = false;
let lastMirrorBody = "";
/**
 * Incremented on every marker move. A page rebuild paints the rows captured
 * when it was queued; if the marker moved while the rebuild was in flight, the
 * body must be rewritten with the current cursor or the glass shows the old one.
 */
let mirrorEpoch = 0;
let previewTapTimer: number | undefined;
let lastPreviewTapAt = 0;
let lastPreviewTapX = 0;
let lastPreviewTapY = 0;
let suppressPreviewClickUntil = 0;
let previewGesture: { x: number; y: number; pointerId: number } | undefined;
let glassesExpanded = false;
let lastGlassSignature = "";
/**
 * Whether this webview has already established a page in the host session.
 * A Plugin Loader launch and a foreground return both start with a page that
 * the host already holds, so the first write must replace it instead of
 * calling createStartUpPageContainer a second time.
 */
let pageReady = false;
let pageMayAlreadyExist = false;
let leavingToLoader = false;
let leaveTimer: ReturnType<typeof setTimeout> | undefined;
// Page rebuilds run one at a time. Two renders started close together can
// otherwise finish out of order, leaving the older page on the glass while the
// app state already moved on.
let paintQueue: Promise<void> = Promise.resolve();
let paintGeneration = 0;
/** What the chat containers currently hold; unchanged ones skip the BLE write. */
let lastChatBody = "";
let lastChatFooter = "";
/** The screen whose page is actually on the glass; incremental updates need it. */
let paintedScreen: Screen | undefined;
/** Menu labels painted with that page; a stale menu must force a rebuild. */
let paintedMenu = "";
let chatLoadSequence = 0;
let questionLoadSequence = 0;
let questionRefreshTimer: ReturnType<typeof setTimeout> | undefined;
let questionRefreshRef: string | undefined;
let questionRefreshForce = false;
let chatUpdateInFlight = false;
let chatUpdateQueued = false;
const chatImageCache = new Map<string, Uint8Array[]>();
let chatImageCurrent: ChatImage | undefined;
let chatImagePhase: "none" | "loading" | "ready" | "error" = "none";
let chatImageTiles: Uint8Array[] | undefined;
let chatImageSequence = 0;
let previewImageTiles: Uint8Array[] | undefined;
let previewImageURLs: string[] = [];
let imageSequence = 0;
let imageViewSequence = 0;
let imageQueue: Promise<void> = Promise.resolve();
let imagePaintedVersion = -1;
let imagePaintVersion = 0;
let imageLayoutKey = "";
let imageFitTiles: Uint8Array[] | undefined;
let imagePlane: { url: string; plane: FitWidthPlane } | undefined;
let imageBlob: Blob | undefined;
const imageWidthTileCache = new Map<string, Uint8Array[]>();
let previewPhotoTiles: Uint8Array[] | undefined;
let previewPhotoURLs: string[] = [];
let eventController: AbortController | undefined;
let eventStreamOpen = false;
let connectionPaused = false;
let eventRefreshTimer: ReturnType<typeof setTimeout> | undefined;
/**
 * Keyed so a burst of updates coalesces to one refresh each, not one per event.
 * A five-minute turn used to queue hundreds of identical refreshes.
 */
const eventRefreshActions = new Map<string, () => void | Promise<void>>();
let failureRetry: (() => void | Promise<void>) | undefined;
let lastChatScrollAt = 0;
let chatScrollBurst = 0;
let chatFollowText: string | undefined;
let chatNotice: string | undefined;
let chatNoticeTimer: ReturnType<typeof setTimeout> | undefined;
const CHAT_NOTICE_MS = 4_000;
/**
 * A running turn emits about five message updates a second. One batch per
 * 600 ms is still live to read and a fraction of the BLE and CPU work.
 */
const liveMessages = new LiveBatcher<Message>(
  (messages) => applyLiveMessages(messages),
  600,
);
const RELOADED = new URL(window.location.href).searchParams.has("reload");
const PLUGIN_LOADER = (() => {
  let storedFlag: string | null = null;
  try {
    storedFlag = sessionStorage.getItem(LOADER_SESSION_FLAG);
  } catch {
    // Storage may be unavailable in a locked-down webview.
  }
  const proxyFlag = Boolean(
    (window as unknown as Record<string, unknown>)[LOADER_PROXY_FLAG],
  );
  const context = loaderContext({
    href: window.location.href,
    storedFlag,
    proxyFlag,
  });
  try {
    if (context.viaLoader) sessionStorage.setItem(LOADER_SESSION_FLAG, "1");
  } catch {
    // The URL flag still covers this load.
  }
  if (context.cleanedHref) {
    try {
      history.replaceState(history.state, "", context.cleanedHref);
    } catch {
      // Leaving the parameter in the URL is harmless.
    }
  }
  return context;
})();
pageMayAlreadyExist = PLUGIN_LOADER.viaLoader;
let launchSource: LaunchSourceName | undefined;
let device: GlassesSnapshot = {};
let deviceKnown = false;
let booted = false;
let providerStates: Record<string, string> = {};
let providerNames: Record<string, string> = {};
let dismissedTurnID: string | undefined;
let phoneFormItem: Attention | undefined;
let phoneFormValues: Record<string, unknown> = {};
let phoneRelayItem: Attention | undefined;
let phoneRelayBusy = false;
/** Drafts and dismissals are keyed by attention ID, so they survive refreshes. */
const phoneFormDrafts = new Map<string, Record<string, unknown>>();
/** Cancelled forms stay in the needs list so they can be reopened. */
const phoneFormCancelled = new Set<string>();
/** Submitted forms leave the list even if the provider lag keeps the item pending. */
const phoneFormSubmitted = new Set<string>();
let phoneQuestionKey = "";

const phoneSession = byId<HTMLSpanElement>("phone-session");
const phoneSessionSelect = byId<HTMLSelectElement>("phone-session-select");
const phoneText = byId<HTMLTextAreaElement>("phone-text");
const phoneSend = byId<HTMLButtonElement>("phone-send");
const phoneStatus = byId<HTMLDivElement>("phone-status");
const sessionFilterSummary = byId<HTMLElement>("session-filter-summary");
const sessionFilterList = byId<HTMLDivElement>("session-filter-list");
const sessionFilterEmpty = byId<HTMLParagraphElement>("session-filter-empty");
const sessionFilterReset = byId<HTMLButtonElement>("session-filter-reset");
const sessionFilterStatus = byId<HTMLParagraphElement>("session-filter-status");
const phoneNeedsPanel = byId<HTMLElement>("phone-needs-panel");
const phoneNeedsList = byId<HTMLDivElement>("phone-needs-list");
const phoneNeedsCount = byId<HTMLElement>("phone-needs-count");
const phoneFormPanel = byId<HTMLElement>("phone-form-panel");
const phoneFormTitle = byId<HTMLElement>("phone-form-title");
const phoneFormSummary = byId<HTMLElement>("phone-form-summary");
const phoneFormFields = byId<HTMLDivElement>("phone-form-fields");
const phoneFormSubmit = byId<HTMLButtonElement>("phone-form-submit");
const phoneFormCancel = byId<HTMLButtonElement>("phone-form-cancel");
const phoneFormStatus = byId<HTMLDivElement>("phone-form-status");
const phoneRelayPanel = byId<HTMLElement>("phone-relay-panel");
const phoneRelayTitle = byId<HTMLElement>("phone-relay-title");
const phoneRelayRoute = byId<HTMLElement>("phone-relay-route");
const phoneRelayMessage = byId<HTMLElement>("phone-relay-message");
const phoneRelayReason = byId<HTMLElement>("phone-relay-reason");
const phoneRelayEvidence = byId<HTMLElement>("phone-relay-evidence");
const phoneRelaySend = byId<HTMLButtonElement>("phone-relay-send");
const phoneRelayCancel = byId<HTMLButtonElement>("phone-relay-cancel");
const phoneRelayClose = byId<HTMLButtonElement>("phone-relay-close");
const phoneRelayStatus = byId<HTMLDivElement>("phone-relay-status");
const phoneQuestionPanel = byId<HTMLElement>("phone-question-panel");
const phoneQuestionSession = byId<HTMLElement>("phone-question-session");
const phoneQuestionText = byId<HTMLElement>("phone-question-text");
const phoneQuestionChoices = byId<HTMLDivElement>("phone-question-choices");
const phoneBatchSend = byId<HTMLButtonElement>("phone-batch-send");
const phoneQuestionType = byId<HTMLButtonElement>("phone-question-type");
const phoneQuestionStatus = byId<HTMLDivElement>("phone-question-status");
const connection = byId<HTMLSpanElement>("connection");
const lede = byId<HTMLParagraphElement>("bridge-lede");
const connectionStatus = byId<HTMLDivElement>("connection-status");
const backToLoaderButton = byId<HTMLButtonElement>("back-to-loader");
const pairingCodeInput = byId<HTMLInputElement>("pairing-code");
const pairButton = byId<HTMLButtonElement>("pair");
const pairScan = byId<HTMLButtonElement>("pair-scan");
const pairVideo = byId<HTMLVideoElement>("pair-video");
const pairScanNote = byId<HTMLParagraphElement>("pair-scan-note");
const pairingStatus = byId<HTMLDivElement>("pairing-status");
const pairingBody = byId<HTMLDivElement>("pairing-body");
const pairingPanel = byId<HTMLElement>("pairing-panel");
const pairingSummary = byId<HTMLSpanElement>("pairing-summary");
const pairingToggle = byId<HTMLButtonElement>("pairing-toggle");
const bridgeStatus = byId<HTMLParagraphElement>("bridge-status");
const debug = byId<HTMLPreElement>("debug");
const glassesPreview = byId<HTMLDivElement>("glasses-preview");
const glassesPreviewHeader = byId<HTMLPreElement>("glass-preview-header");
const glassesPreviewBody = byId<HTMLPreElement>("glass-preview-body");
const glassesPreviewList = byId<HTMLDivElement>("glass-preview-list");
const glassesPreviewFooter = byId<HTMLPreElement>("glass-preview-footer");
const glassesPreviewImage = byId<HTMLDivElement>("glass-preview-image");
const glassesPreviewImageLabel = byId<HTMLSpanElement>("glass-preview-image-label");
const glassesPreviewImageTop = byId<HTMLImageElement>("glass-preview-image-top");
const glassesPreviewImageBottom = byId<HTMLImageElement>("glass-preview-image-bottom");
const glassesPreviewPhoto = byId<HTMLDivElement>("glass-preview-photo");
const glassesPreviewPhotoLabel = byId<HTMLSpanElement>("glass-preview-photo-label");
const glassesPreviewPhotoImgs = [0, 1, 2, 3].map((index) =>
  byId<HTMLImageElement>(`glass-preview-photo-${index}`),
);
const phoneViewImage = byId<HTMLButtonElement>("phone-view-image");
const glassesControlStatus = byId<HTMLParagraphElement>("glasses-control-status");
const glassesControlPanel = byId<HTMLElement>("glasses-control");
const glassesExpand = byId<HTMLButtonElement>("glasses-expand");
const previewSelection = byId<HTMLDivElement>("preview-selection");
const previewMenu = byId<HTMLDivElement>("preview-menu");
const previewMenuItems = byId<HTMLDivElement>("preview-menu-items");
const previewMenuButton = byId<HTMLButtonElement>("sim-menu");
const previewMenuClose = byId<HTMLButtonElement>("preview-menu-close");
const replySeparate = byId<HTMLInputElement>("reply-separate");
const replyInherited = byId<HTMLParagraphElement>("reply-inherited");
const replyEnabledRow = byId<HTMLLabelElement>("reply-enabled-row");
const replyEnabled = byId<HTMLInputElement>("reply-enabled");
const replyFields = byId<HTMLDivElement>("reply-fields");
const replyDisableThinking = byId<HTMLInputElement>("reply-disable-thinking");
const replyBaseUrl = byId<HTMLInputElement>("reply-base-url");
const replyModel = byId<HTMLSelectElement>("reply-model");
const replyTimeout = byId<HTMLInputElement>("reply-timeout");
const replyKeyNote = byId<HTMLSpanElement>("reply-key-note");
const replyApiKey = byId<HTMLInputElement>("reply-api-key");
const replyModelsButton = byId<HTMLButtonElement>("reply-models");
const replySaveButton = byId<HTMLButtonElement>("reply-save");
const replyStatus = byId<HTMLParagraphElement>("reply-status");

function log(message: string): void {
  debug.textContent = `${new Date().toLocaleTimeString()}  ${message}\n${debug.textContent ?? ""}`.slice(0, 4_000);
}

function setConnection(label: string, error = false): void {
  const connected = label === "Connected" || label.startsWith("Connected ");
  connection.textContent = label;
  connection.dataset.state = connected ? "connected" : error ? "error" : "offline";
  lede.textContent = connected
    ? "This phone is connected. Use it for longer replies and the questions the glasses hand off."
    : "Connect this phone to your hub. Use it for setup, longer replies, and questions the glasses hand off.";
  connectionStatus.textContent = error ? label : "";
  connectionStatus.className = error ? "status error" : "status";
  if (label === "Connected") {
    pairingExpanded = false;
    setPairingCollapsed(true);
  } else if (label.startsWith("Connected")) {
    if (!pairingExpanded) setPairingCollapsed(true);
  } else if (
    /expired|pair|failed|not connected|reconnect in phone/i.test(label)
  ) {
    pairingExpanded = false;
    setPairingCollapsed(false);
  }
}

function setPairingCollapsed(collapsed: boolean): void {
  pairingBody.hidden = collapsed;
  pairingSummary.hidden = !collapsed;
  pairingToggle.hidden = !collapsed;
  pairingPanel.classList.toggle("connected-panel", collapsed);
  pairingSummary.textContent = `Connected · ${hubHostLabel()}`;
  pairingSummary.title = hubBaseURL() || "hub";
}

function setPairingStatus(message: string, error = false): void {
  pairingStatus.textContent = message;
  pairingStatus.className = error ? "status error" : "status";
}

function updateBridgeStats(): void {
  if (!bridge) return;
  bridgeStatus.textContent = `Bridge · ${inputCount} input · ${frameCount} frames · input ${lastInputMs} ms · frame ${lastFrameMs} ms`;
}

function setStreamStatus(
  status: AppState["streamStatus"],
): void {
  state.streamStatus = status;
  if (status === "live") {
    stopPolling();
    pollDelay = POLL_MS;
  } else {
    schedulePolling();
  }
  if (status === "live") setConnection("Connected · live");
  else if (state.failure && failureAffectsConnection(state.failure)) {
    setConnection(state.failure.title, true);
  }
  else if (status === "connecting") setConnection("Connecting…");
  else if (status === "reconnecting") setConnection("Reconnecting…");
  else setConnection("Connected · polling");
  if (
    bridge &&
    (state.screen === "home" ||
      state.screen === "sessions" ||
      state.screen === "inbox" ||
      state.screen === "chat" ||
      state.screen === "settings")
  ) {
    render();
  }
}

function markRequestSuccess(): void {
  if (!client) return;
  setConnection(eventStreamOpen ? "Connected · live" : "Connected · polling");
}

function failureAffectsConnection(failure: FailureInfo): boolean {
  return failure.kind !== "not-found" && failure.kind !== "conflict";
}

function markStreamUnreachable(failure: FailureInfo): void {
  if (
    failure.kind === "offline" ||
    failure.kind === "timeout" ||
    failure.kind === "server"
  ) {
    eventStreamOpen = false;
  }
}

function clearFailure(): void {
  const hadFailure = Boolean(state.failure ?? state.chatFailure);
  state.failure = undefined;
  state.chatFailure = undefined;
  failureRetry = undefined;
  if (hadFailure) markRequestSuccess();
}

function showFailure(
  error: unknown,
  options: {
    returnScreen?: Screen;
    retry?: () => void | Promise<void>;
  } = {},
): FailureInfo {
  const failure = classifyFailure(error);
  markStreamUnreachable(failure);
  state.failure = failure;
  state.chatFailure = undefined;
  state.failureReturnScreen =
    options.returnScreen ??
    (state.screen === "failure" ? state.failureReturnScreen : state.screen);
  failureRetry = options.retry;
  state.screen = "failure";
  if (failureAffectsConnection(failure)) setConnection(failure.title, true);
  else markRequestSuccess();
  updatePhoneState();
  render();
  log(`Failure: ${failure.kind} · ${failure.title}`);
  return failure;
}

function isAuthFailure(error: unknown): boolean {
  return classifyFailure(error).kind === "auth";
}

function failureMessage(error: unknown): string {
  return classifyFailure(error).short;
}

function failureRowLabel(error: FailureInfo | undefined = state.failure): string {
  if (!error) return "";
  if (error.action === "pair") return "Pair this phone";
  if (error.action === "back") return `Back · ${error.title}`;
  return `Retry · ${error.title}`;
}

function failureActions(): Array<{
  id: "retry" | "pair" | "back";
  label: string;
}> {
  const failure = state.failure;
  if (!failure) return [];
  const actions: Array<{ id: "retry" | "pair" | "back"; label: string }> = [];
  if (failure.action === "pair") {
    actions.push({ id: "pair", label: "Pair this phone" });
  } else if (failure.action === "retry") {
    actions.push({ id: "retry", label: "Retry" });
  }
  actions.push({ id: "back", label: "Back" });
  return actions;
}

function retryFailure(): void {
  const retry = failureRetry;
  const target = state.failureReturnScreen;
  state.failure = undefined;
  state.chatFailure = undefined;
  failureRetry = undefined;
  state.screen = target === "failure" ? "home" : target;
  render();
  if (retry) void retry();
  else void refreshCurrent();
}

async function retryPendingSend(): Promise<void> {
  const item = pendingSends[0];
  if (!client || !item || state.messageBusy) return;
  state.messageBusy = true;
  render();
  try {
    await client.sendMessage(item.sessionRef, item.payload, {
      idempotencyKey: item.idempotencyKey,
      signal: sendSignal(),
    });
    pendingSends = forgetPendingSend(item.idempotencyKey);
    state.messageBusy = false;
    markRequestSuccess();
    if (pendingSends.length > 0) {
      render();
      return;
    }
    await openChat(item.sessionRef, item.sessionTitle, "home");
  } catch (error) {
    state.messageBusy = false;
    const status = (error as { status?: number }).status;
    if (status === 400 || status === 404 || status === 409) {
      pendingSends = forgetPendingSend(item.idempotencyKey);
    }
    showFailure(error, {
      returnScreen: pendingSends.length > 0 ? "pending" : "home",
      ...(pendingSends.length > 0
        ? { retry: () => retryPendingSend() }
        : {}),
    });
    log(`Pending send failed: ${failureMessage(error)}`);
  }
}

function discardPendingSend(): void {
  const item = pendingSends[0];
  if (!item || state.messageBusy) return;
  pendingSends = forgetPendingSend(item.idempotencyKey);
  if (pendingSends.length === 0) state.screen = "home";
  render();
}

function focusPairing(): void {
  setPairingCollapsed(false);
  setPairingStatus(
    "Session expired. Create a new pairing code, then pair this phone again.",
    true,
  );
  pairingCodeInput.scrollIntoView({ block: "center", behavior: "smooth" });
  pairingCodeInput.focus();
}

function streamLabel(): string {
  if (state.failure?.kind === "offline") return "Offline";
  if (state.failure?.kind === "auth") return "Pair";
  if (state.streamStatus === "reconnecting") return "Reconnecting";
  if (state.streamStatus === "live") return "Live";
  return "Polling";
}

function brandHeader(): string {
  return `OKTOSO · v${APP_VERSION}`;
}

function timeLabel(timestamp: number): string {
  const date = new Date(timestamp);
  return `${String(date.getHours()).padStart(2, "0")}:${String(
    date.getMinutes(),
  ).padStart(2, "0")}`;
}

function setPhoneStatus(message: string, error = false): void {
  phoneStatus.textContent = message;
  phoneStatus.className = error ? "status error" : "status";
}

/** Repaint the open chat after a transient footer notice changes. */
function refreshChatSurface(): void {
  if (state.screen !== "chat") return;
  if (bridge) void updateChatView();
  else render();
}

function clearChatNotice(repaint = true): void {
  if (chatNoticeTimer) {
    clearTimeout(chatNoticeTimer);
    chatNoticeTimer = undefined;
  }
  if (chatNotice === undefined) return;
  chatNotice = undefined;
  if (repaint) refreshChatSurface();
}

/** Show a short reason in the chat footer so a glass action never looks dead. */
function showChatNotice(message: string): void {
  chatNotice = message;
  if (chatNoticeTimer) clearTimeout(chatNoticeTimer);
  chatNoticeTimer = setTimeout(() => {
    chatNoticeTimer = undefined;
    chatNotice = undefined;
    refreshChatSurface();
  }, CHAT_NOTICE_MS);
  refreshChatSurface();
}

function setPhoneFormStatus(message: string, error = false): void {
  phoneFormStatus.textContent = message;
  phoneFormStatus.className = error ? "status error" : "status";
}

function setPhoneRelayStatus(message: string, error = false): void {
  phoneRelayStatus.textContent = message;
  phoneRelayStatus.className = error ? "status error" : "status";
}

function isAnswerableForm(item: Attention): boolean {
  return (
    (item.fields?.length ?? 0) > 0 &&
    item.actions.some((action) => action.id === "answer")
  );
}

/** The form's own title, which the attention summary leads with. */
function phoneFormLabel(item: Attention): string {
  const head = item.summary.split(" · ")[0]?.trim();
  return head || clampLine(item.title, 54);
}

function clearPhoneForm(): void {
  phoneFormItem = undefined;
  phoneFormValues = {};
  phoneFormFields.replaceChildren();
  phoneFormPanel.hidden = true;
  setPhoneFormStatus("");
  renderPhoneNeeds();
}

/** A new hub connection starts with no phone drafts or dismissals. */
function resetPhoneForms(): void {
  phoneFormDrafts.clear();
  phoneFormCancelled.clear();
  phoneFormSubmitted.clear();
  clearPhoneForm();
  clearPhoneRelay();
}

/** The item was submitted on the phone; its draft is done. */
function finishPhoneForm(item: Attention): void {
  phoneFormDrafts.delete(item.id);
  phoneFormCancelled.delete(item.id);
  phoneFormSubmitted.add(item.id);
  clearPhoneForm();
}

/** The item disappeared from attention; drop its draft. */
function resolvePhoneForm(id: string): void {
  phoneFormDrafts.delete(id);
  phoneFormCancelled.delete(id);
  phoneFormSubmitted.delete(id);
  clearPhoneForm();
}

/** Cancel is phone-local: drop the draft but keep the item recallable. */
function cancelPhoneForm(): void {
  if (phoneFormItem) {
    phoneFormDrafts.delete(phoneFormItem.id);
    phoneFormCancelled.add(phoneFormItem.id);
  }
  clearPhoneForm();
}

function syncPhoneRelayButtons(): void {
  phoneRelaySend.disabled = phoneRelayBusy;
  phoneRelayCancel.disabled = phoneRelayBusy;
  phoneRelayClose.disabled = phoneRelayBusy;
}

function renderPhoneRelayContent(item: Attention): void {
  const payload = relayPayload(item);
  phoneRelayTitle.textContent = item.title;
  phoneRelayRoute.textContent = payload
    ? `From ${payload.sourceTitle} to ${payload.targetTitle}`
    : "";
  phoneRelayMessage.textContent = item.summary;
  const reason = payload?.reason?.trim();
  phoneRelayReason.textContent = reason ? `Why: ${reason}` : "";
  phoneRelayReason.hidden = !reason;
  const evidence = payload?.evidence?.trim();
  phoneRelayEvidence.textContent = evidence ? `Evidence: ${evidence}` : "";
  phoneRelayEvidence.hidden = !evidence;
}

function clearPhoneRelay(): void {
  phoneRelayItem = undefined;
  phoneRelayBusy = false;
  phoneRelayPanel.hidden = true;
  phoneRelayTitle.textContent = "Relay";
  phoneRelayRoute.textContent = "";
  phoneRelayMessage.textContent = "";
  phoneRelayReason.textContent = "";
  phoneRelayReason.hidden = true;
  phoneRelayEvidence.textContent = "";
  phoneRelayEvidence.hidden = true;
  syncPhoneRelayButtons();
  setPhoneRelayStatus("");
  renderPhoneNeeds();
}

/** The relay is gone from attention; close its phone panel. */
function resolvePhoneRelay(id: string): void {
  if (phoneRelayItem?.id !== id) return;
  clearPhoneRelay();
}

function showPhoneRelay(
  item: Attention,
  options: { reveal?: boolean } = {},
): void {
  if (phoneRelayItem?.id === item.id && !phoneRelayPanel.hidden) {
    phoneRelayItem = item;
    renderPhoneRelayContent(item);
    renderPhoneNeeds();
    if (options.reveal) {
      phoneRelayPanel.scrollIntoView({ block: "nearest", behavior: "smooth" });
    }
    return;
  }
  phoneRelayItem = item;
  phoneRelayBusy = false;
  renderPhoneRelayContent(item);
  syncPhoneRelayButtons();
  setPhoneRelayStatus("");
  phoneRelayPanel.hidden = false;
  renderPhoneNeeds();
  if (options.reveal) {
    phoneRelayPanel.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }
}

function closePhoneRelay(): void {
  if (phoneRelayBusy) return;
  clearPhoneRelay();
}

function showPhoneForm(item: Attention, options: { reveal?: boolean } = {}): void {
  const fields = item.fields ?? [];
  if (fields.length === 0) {
    clearPhoneForm();
    return;
  }
  phoneFormCancelled.delete(item.id);
  if (phoneFormItem?.id === item.id && !phoneFormPanel.hidden) {
    // The phone already owns this draft; rebuilding would drop focus/caret.
    renderPhoneNeeds();
    return;
  }
  phoneFormItem = item;
  phoneFormValues = phoneFormDrafts.get(item.id) ?? {};
  phoneFormDrafts.set(item.id, phoneFormValues);
  phoneFormTitle.textContent = item.title;
  phoneFormSummary.textContent = item.summary;
  phoneFormFields.replaceChildren();
  setPhoneFormStatus("");
  for (const [index, field] of fields.entries()) {
    if (phoneFormValues[field.id] === undefined) {
      phoneFormValues[field.id] = fieldDefault(field);
    }
    phoneFormFields.append(renderPhoneField(field, index));
  }
  phoneFormSubmit.disabled = !item.actions.some((action) => action.id === "answer");
  phoneFormPanel.hidden = false;
  renderPhoneNeeds();
  if (options.reveal) {
    phoneFormPanel.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }
}

/**
 * The phone owns its form surface. Show the highest-priority unresolved form
 * from the inbox data, never from a glass navigation event.
 */
function autoSurfacePhoneForm(): void {
  if (!client || phoneFormItem) return;
  const item = state.attention.find(
    (candidate) =>
      isAnswerableForm(candidate) &&
      !phoneFormCancelled.has(candidate.id) &&
      !phoneFormSubmitted.has(candidate.id),
  );
  if (item) showPhoneForm(item);
}

/**
 * All unresolved forms and pending relays, with the current one marked. A
 * single active panel does not need a list; a cancelled form, a second item, or
 * a pending relay does.
 */
function renderPhoneNeeds(): void {
  const pending = state.attention.filter(
    (item) =>
      isRelayAttention(item) ||
      (isAnswerableForm(item) && !phoneFormSubmitted.has(item.id)),
  );
  const only = pending.length === 1 ? pending[0] : undefined;
  const onlyIsActive = only
    ? isRelayAttention(only)
      ? phoneRelayItem?.id === only.id
      : phoneFormItem?.id === only.id
    : false;
  const showList = pending.length > 1 || (pending.length === 1 && !onlyIsActive);
  phoneNeedsPanel.hidden = !showList;
  phoneNeedsCount.textContent = showList ? `${pending.length} open` : "";
  phoneNeedsList.replaceChildren();
  if (!showList) return;
  for (const item of pending) {
    const relay = isRelayAttention(item);
    const selected = relay
      ? item.id === phoneRelayItem?.id
      : item.id === phoneFormItem?.id;
    const button = document.createElement("button");
    button.type = "button";
    button.setAttribute("aria-pressed", String(selected));
    const title = document.createElement("strong");
    const detail = document.createElement("span");
    if (relay) {
      const payload = relayPayload(item);
      title.textContent = item.title;
      detail.textContent = payload?.sourceTitle
        ? `From ${payload.sourceTitle} · ${clampLine(item.summary, 60)}`
        : clampLine(item.summary, 60);
      button.addEventListener("click", () => {
        showPhoneRelay(item, { reveal: true });
      });
    } else {
      title.textContent = phoneFormLabel(item);
      detail.textContent = clampLine(item.title, 60);
      button.addEventListener("click", () => {
        phoneFormCancelled.delete(item.id);
        showPhoneForm(item, { reveal: true });
      });
    }
    button.append(title, detail);
    phoneNeedsList.append(button);
  }
}

/** Reconcile the phone panels with the latest attention list. */
function syncPhoneNeeds(): void {
  const openFormID = phoneFormItem?.id;
  if (
    openFormID &&
    !state.attention.some((item) => item.id === openFormID)
  ) {
    resolvePhoneForm(openFormID);
  }
  for (const id of phoneFormCancelled) {
    if (!state.attention.some((item) => item.id === id)) {
      phoneFormCancelled.delete(id);
    }
  }
  for (const id of phoneFormSubmitted) {
    if (!state.attention.some((item) => item.id === id)) {
      phoneFormSubmitted.delete(id);
    }
  }
  const openRelayID = phoneRelayItem?.id;
  if (openRelayID) {
    const nextRelay = state.attention.find(
      (item) => item.id === openRelayID && isRelayAttention(item),
    );
    if (nextRelay) {
      phoneRelayItem = nextRelay;
      renderPhoneRelayContent(nextRelay);
      syncPhoneRelayButtons();
    } else {
      resolvePhoneRelay(openRelayID);
    }
  }
  autoSurfacePhoneForm();
  renderPhoneNeeds();
}

function renderPhoneField(field: AttentionField, index: number): HTMLElement {
  if (field.type === "multiselect") {
    const fieldset = document.createElement("fieldset");
    const legend = document.createElement("legend");
    legend.textContent = `${field.label}${field.required ? " *" : ""}`;
    fieldset.append(legend);
    const selected = Array.isArray(phoneFormValues[field.id])
      ? (phoneFormValues[field.id] as string[])
      : [];
    for (const option of field.options ?? []) {
      const label = document.createElement("label");
      const checkbox = document.createElement("input");
      checkbox.type = "checkbox";
      checkbox.checked = selected.includes(option.value);
      checkbox.addEventListener("change", () => {
        const current = Array.isArray(phoneFormValues[field.id])
          ? (phoneFormValues[field.id] as string[])
          : [];
        phoneFormValues[field.id] = checkbox.checked
          ? [...current, option.value]
          : current.filter((value) => value !== option.value);
      });
      label.append(checkbox, document.createTextNode(option.label));
      fieldset.append(label);
    }
    if (field.description) {
      const help = document.createElement("small");
      help.className = "hint";
      help.textContent = field.description;
      fieldset.append(help);
    }
    return fieldset;
  }

  const label = document.createElement("label");
  label.textContent = `${field.label}${field.required ? " *" : ""}`;
  const id = `phone-form-field-${index}`;
  if (field.type === "boolean") {
    const input = document.createElement("input");
    input.id = id;
    input.type = "checkbox";
    input.checked = Boolean(phoneFormValues[field.id]);
    input.addEventListener("change", () => {
      phoneFormValues[field.id] = input.checked;
    });
    label.append(input);
  } else if (field.type === "select") {
    const select = document.createElement("select");
    select.id = id;
    const empty = document.createElement("option");
    empty.value = "";
    empty.textContent = "Choose…";
    select.append(empty);
    for (const option of field.options ?? []) {
      const item = document.createElement("option");
      item.value = option.value;
      item.textContent = option.label;
      select.append(item);
    }
    select.value =
      typeof phoneFormValues[field.id] === "string"
        ? (phoneFormValues[field.id] as string)
        : "";
    select.addEventListener("change", () => {
      phoneFormValues[field.id] = select.value;
    });
    label.append(select);
  } else if (field.type === "textarea") {
    const textarea = document.createElement("textarea");
    textarea.id = id;
    textarea.rows = 3;
    textarea.placeholder = field.placeholder ?? "";
    textarea.value =
      typeof phoneFormValues[field.id] === "string"
        ? (phoneFormValues[field.id] as string)
        : "";
    textarea.addEventListener("input", () => {
      phoneFormValues[field.id] = textarea.value;
    });
    label.append(textarea);
  } else {
    const input = document.createElement("input");
    input.id = id;
    input.type = field.type === "number" ? "number" : "text";
    input.placeholder = field.placeholder ?? "";
    input.value =
      typeof phoneFormValues[field.id] === "string" ||
      typeof phoneFormValues[field.id] === "number"
        ? String(phoneFormValues[field.id])
        : "";
    input.addEventListener("input", () => {
      phoneFormValues[field.id] = input.value;
    });
    label.append(input);
  }
  if (field.description) {
    const help = document.createElement("small");
    help.className = "hint";
    help.textContent = field.description;
    label.append(help);
  }
  return label;
}

function fieldDefault(field: AttentionField): unknown {
  if (field.defaultValue !== undefined) return field.defaultValue;
  if (field.type === "boolean") return false;
  if (field.type === "multiselect") return [];
  return "";
}

function missingPhoneFields(item: Attention): AttentionField[] {
  return (item.fields ?? []).filter((field) => {
    if (!field.required) return false;
    const value = phoneFormValues[field.id];
    return (
      value === undefined ||
      value === "" ||
      (Array.isArray(value) && value.length === 0)
    );
  });
}

async function submitPhoneForm(): Promise<void> {
  const item = phoneFormItem;
  if (!item || !client) return;
  const missing = missingPhoneFields(item);
  if (missing.length > 0) {
    setPhoneFormStatus(
      `Required: ${missing.map((field) => field.label).join(", ")}`,
      true,
    );
    return;
  }

  const fields: Record<string, unknown> = {};
  for (const field of item.fields ?? []) {
    const value = phoneFormValues[field.id];
    fields[field.id] =
      field.type === "number" && typeof value === "string" && value !== ""
        ? Number(value)
        : value;
  }

  phoneFormSubmit.disabled = true;
  setPhoneFormStatus("Submitting…");
  try {
    await client.actOnAttention(item.id, "answer", { fields });
    // A phone submit must not move the glasses if they are somewhere else.
    if (state.selectedAttention?.id === item.id) {
      state.selectedAttention = undefined;
      if (state.screen === "attention") state.screen = "inbox";
    }
    finishPhoneForm(item);
    await refreshInbox();
    render();
  } catch (error) {
    if (isAuthFailure(error)) {
      showFailure(error, { returnScreen: "attention" });
      return;
    }
    setPhoneFormStatus(failureMessage(error), true);
  } finally {
    phoneFormSubmit.disabled = false;
  }
}

async function sendPhoneRelay(): Promise<void> {
  const item = phoneRelayItem;
  if (!item || !client || phoneRelayBusy) return;
  const handoffID = relayHandoffID(item);
  if (!handoffID) {
    setPhoneRelayStatus("Relay proposal not found", true);
    return;
  }
  phoneRelayBusy = true;
  syncPhoneRelayButtons();
  setPhoneRelayStatus("Sending…");
  try {
    const result = await client.approveHandoff(handoffID);
    if (result.status !== "sent") {
      throw new Error(result.error ?? "The relay could not be sent.");
    }
    clearPhoneRelay();
    await refreshInbox();
    render();
  } catch (error) {
    phoneRelayBusy = false;
    syncPhoneRelayButtons();
    if (isAuthFailure(error)) {
      showFailure(error, { returnScreen: "attention" });
      return;
    }
    setPhoneRelayStatus(failureMessage(error), true);
  }
}

async function cancelPhoneRelay(): Promise<void> {
  const item = phoneRelayItem;
  if (!item || !client || phoneRelayBusy) return;
  const handoffID = relayHandoffID(item);
  if (!handoffID) {
    setPhoneRelayStatus("Relay proposal not found", true);
    return;
  }
  phoneRelayBusy = true;
  syncPhoneRelayButtons();
  setPhoneRelayStatus("Cancelling…");
  try {
    await client.cancelHandoff(handoffID);
    clearPhoneRelay();
    await refreshInbox();
    render();
  } catch (error) {
    phoneRelayBusy = false;
    syncPhoneRelayButtons();
    if (isAuthFailure(error)) {
      showFailure(error, { returnScreen: "attention" });
      return;
    }
    setPhoneRelayStatus(failureMessage(error), true);
  }
}

function phoneTargetRef(): string | undefined {
  return phoneComposeRef ?? state.sessionRef;
}

function phoneTargetTitle(ref: string | undefined): string {
  if (!ref) return "";
  if (ref === state.sessionRef) return state.sessionTitle ?? ref;
  return phoneComposeTitle || ref;
}

function resetPhoneCompose(): void {
  phoneComposePinned = false;
  phoneComposeRef = undefined;
  phoneComposeTitle = "";
  phoneSessionOptions = [];
  renderPhoneSessionSelect();
  renderSessionFilter();
}

async function refreshPhoneSessions(): Promise<void> {
  if (!client) return;
  const request = ++phoneSessionsRequest;
  try {
    const page = await client.sessions({ limit: 25, scope: "root" });
    if (request !== phoneSessionsRequest) return;
    phoneSessionOptions = page.data;
  } catch {
    if (request !== phoneSessionsRequest) return;
    phoneSessionOptions = [];
  }
  renderPhoneSessionSelect();
  renderSessionFilter();
}

function renderPhoneSessionSelect(): void {
  const follow = document.createElement("option");
  follow.value = "";
  follow.textContent = state.sessionTitle
    ? `Follow glasses · ${clampLine(state.sessionTitle, 34)}`
    : "Follow the glasses";
  const options = new Map<string, string>();
  if (state.sessionRef && state.sessionTitle) {
    options.set(state.sessionRef, state.sessionTitle);
  }
  for (const session of phoneSessionOptions) {
    if (!isSessionVisible(session, hiddenSections)) continue;
    options.set(session.ref, session.title);
  }
  if (phoneComposeRef && phoneComposeTitle) {
    options.set(phoneComposeRef, phoneComposeTitle);
  }
  phoneSessionSelect.replaceChildren(follow);
  for (const [ref, title] of options) {
    const option = document.createElement("option");
    option.value = ref;
    option.textContent = clampLine(title, 48);
    phoneSessionSelect.append(option);
  }
  phoneSessionSelect.value = phoneComposePinned && phoneComposeRef ? phoneComposeRef : "";
}

function recentSessionCatalog(): Session[] {
  const byRef = new Map<string, Session>();
  for (const session of state.sessions) byRef.set(session.ref, session);
  for (const session of phoneSessionOptions) {
    if (!byRef.has(session.ref)) byRef.set(session.ref, session);
  }
  return [...byRef.values()];
}

function visibleRecentSessions(): Session[] {
  return filterVisibleSessions(state.sessions, hiddenSections);
}

function updateSessionFilterSummary(): void {
  const hidden = hiddenSections.size;
  sessionFilterSummary.textContent =
    hidden > 0 ? `Session filter · ${hidden} hidden` : "Session filter";
  sessionFilterReset.hidden = hidden === 0;
}

function setSessionFilterStatus(message: string): void {
  sessionFilterStatus.textContent = message;
  sessionFilterStatus.className = "status";
}

function renderSessionFilter(): void {
  updateSessionFilterSummary();
  const sections = collectSessionSections(recentSessionCatalog(), hiddenSections);
  sessionFilterList.replaceChildren();
  sessionFilterEmpty.hidden = sections.length > 0;
  sessionFilterList.hidden = sections.length === 0;
  for (const section of sections) {
    const provider = providerNames[section.providerID]?.trim() || section.providerID;
    const display = sessionSectionDisplay(section, provider);
    const row = document.createElement("label");
    row.className = "section-filter-row";
    const checkbox = document.createElement("input");
    checkbox.type = "checkbox";
    checkbox.checked = !section.hidden;
    checkbox.dataset.sectionKey = section.key;
    checkbox.setAttribute("aria-label", `Show ${display} in Recent sessions`);
    checkbox.addEventListener("change", () => {
      applyHiddenSections(
        (next) => {
          if (checkbox.checked) next.delete(section.key);
          else next.add(section.key);
        },
        `${display} ${checkbox.checked ? "shown" : "hidden"}.`,
      );
    });
    const text = document.createElement("span");
    text.className = "section-filter-text";
    const name = document.createElement("span");
    name.className = "section-filter-name";
    name.textContent = section.path;
    const meta = document.createElement("span");
    meta.className = "section-filter-meta";
    meta.textContent = `${provider} · ${section.count} session${section.count === 1 ? "" : "s"}`;
    text.append(name, meta);
    row.append(checkbox, text);
    sessionFilterList.append(row);
  }
}

function applyHiddenSections(
  update: (next: Set<string>) => void,
  message?: string,
): void {
  const next = new Set(hiddenSections);
  update(next);
  if (
    next.size === hiddenSections.size &&
    [...next].every((key) => hiddenSections.has(key))
  ) {
    return;
  }
  const focusedKey =
    document.activeElement instanceof HTMLInputElement
      ? document.activeElement.dataset.sectionKey
      : undefined;
  hiddenSections = next;
  saveHiddenSections(hiddenSections);
  renderSessionFilter();
  if (focusedKey) {
    const inputs = [
      ...sessionFilterList.querySelectorAll<HTMLInputElement>(
        "input[data-section-key]",
      ),
    ];
    inputs.find((input) => input.dataset.sectionKey === focusedKey)?.focus();
  }
  if (message) setSessionFilterStatus(message);
  renderPhoneSessionSelect();
  syncPhoneSession();
  state.sessionPage = 0;
  if (state.screen === "sessions") {
    render();
    void fillRecentWindow();
  } else if (
    state.screen === "home" ||
    state.screen === "inbox" ||
    state.screen === "settings"
  ) {
    render();
  }
}

function resetHiddenSections(): void {
  if (hiddenSections.size === 0) return;
  applyHiddenSections(
    (next) => {
      next.clear();
    },
    "All sections shown.",
  );
}

/** The phone can pick its own reply target without changing the glass. */
function selectPhoneCompose(ref: string): void {
  if (ref) {
    phoneComposePinned = true;
    phoneComposeRef = ref;
    phoneComposeTitle =
      phoneSessionOptions.find((session) => session.ref === ref)?.title ||
      (ref === state.sessionRef ? state.sessionTitle : "") ||
      phoneComposeTitle ||
      ref;
  } else {
    phoneComposePinned = false;
    phoneComposeRef = state.sessionRef;
    phoneComposeTitle = state.sessionTitle ?? "";
  }
  // The question card belongs to the glasses' current session.
  if (phoneComposeRef !== state.sessionRef) state.answerMode = false;
  updatePhoneQuestion();
  syncPhoneSession();
  renderPhoneSessionSelect();
}

function syncPhoneSession(): void {
  const ref = phoneTargetRef();
  const title = phoneTargetTitle(ref);
  phoneSession.textContent = ref
    ? clampLine(
        `${sessionMarker(
          ref === state.sessionRef ? state.sessionParentRef : undefined,
          false,
        )}${title}`,
        48,
      )
    : "No session open";
  phoneSend.textContent = state.answerMode ? "Send answer" : "Send to session";
  phoneSend.disabled =
    !ref || !phoneText.value.trim() || state.answerBusy || state.messageBusy;
  phoneText.disabled = !ref;
  phoneText.placeholder = ref
    ? "Type a reply…"
    : "Choose a session, or open one on the glasses.";
}

function updatePhoneState(): void {
  syncPhoneSession();
  renderPreviewMenu();
  const images = transcriptImages();
  const showImages =
    images.length > 0 &&
    (state.screen === "chat" || state.screen === "reply");
  phoneViewImage.hidden = !showImages;
  phoneViewImage.textContent =
    images.length > 1 ? `View images (${images.length})` : "View image";
}

let previewMenuOpen = false;

function renderPreviewMenu(): void {
  previewMenu.hidden = !previewMenuOpen;
  previewMenuButton.setAttribute("aria-expanded", String(previewMenuOpen));
  if (!previewMenuOpen) return;
  previewMenuItems.replaceChildren();
  const entries = menuEntries();
  if (entries.length === 0) {
    const empty = document.createElement("p");
    empty.className = "preview-menu-empty";
    empty.textContent = "No menu on this screen.";
    previewMenuItems.append(empty);
    return;
  }
  for (const entry of entries) {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "preview-menu-item";
    button.textContent = entry.label;
    button.addEventListener("click", () => {
      previewMenuOpen = false;
      renderPreviewMenu();
      handleMenuAction(entry.id);
    });
    previewMenuItems.append(button);
  }
}

function activeQuestion(): PendingQuestion | undefined {
  return state.question?.questions[0];
}

function questionSummaryFor(ref?: string): PendingQuestionSummary | undefined {
  return ref ? state.questionSummaries[ref] : undefined;
}

function resetBatchAnswers(): void {
  const next: Record<string, BatchAnswerState> = {};
  for (const question of state.question?.questions ?? []) {
    next[question.id] = { text: "" };
  }
  state.batchAnswers = next;
  state.batchRevision = state.question?.revision;
  state.batchIndex = 0;
}

function summaryFromPrompt(prompt: QuestionPrompt): PendingQuestionSummary {
  const first = prompt.questions[0]!;
  return {
    sessionRef: prompt.sessionRef,
    messageId: prompt.messageId,
    revision: prompt.revision,
    askedAt: prompt.askedAt,
    questionCount: prompt.questions.length,
    text: first.text,
    ...(first.context ? { context: first.context } : {}),
    ...(prompt.attentionID ? { attentionID: prompt.attentionID } : {}),
  };
}

function rememberQuestionSummary(
  ref: string,
  prompt: QuestionPrompt | null,
): boolean {
  const previous = state.questionSummaries[ref];
  if (!prompt) {
    if (!previous) return false;
    delete state.questionSummaries[ref];
    return true;
  }
  const next = summaryFromPrompt(prompt);
  if (previous && JSON.stringify(previous) === JSON.stringify(next)) {
    return false;
  }
  state.questionSummaries[ref] = next;
  return true;
}

function discoveryRefs(): string[] {
  const refs = new Set<string>();
  if (state.sessionRef) refs.add(state.sessionRef);
  for (const item of state.attention) {
    if (!isAutomationApproval(item)) refs.add(item.sessionRef);
  }
  for (const session of state.sessions) refs.add(session.ref);
  return [...refs].slice(0, 10);
}

async function refreshQuestionSummaries(refs?: string[]): Promise<void> {
  if (!client) return;
  const unique = [...new Set((refs ?? discoveryRefs()).filter(Boolean))].slice(
    0,
    10,
  );
  if (unique.length === 0) return;
  try {
    const result = await client.questionSummaries(unique);
    const found = new Map(
      result.data.map((summary) => [summary.sessionRef, summary]),
    );
    const failed = new Set(result.failed ?? []);
    let changed = false;
    for (const ref of unique) {
      if (failed.has(ref)) continue;
      const next = found.get(ref);
      const previous = state.questionSummaries[ref];
      if (next) {
        if (JSON.stringify(previous) !== JSON.stringify(next)) {
          state.questionSummaries[ref] = next;
          changed = true;
        }
      } else if (previous) {
        delete state.questionSummaries[ref];
        changed = true;
      }
    }
    syncCurrentQuestion(unique, failed);
    if (
      changed &&
      (state.screen === "home" ||
        state.screen === "sessions" ||
        state.screen === "inbox" ||
        state.screen === "attention")
    ) {
      render();
    }
  } catch (error) {
    log(`Question discovery failed: ${errorMessage(error)}`);
  }
}

/**
 * The phone question card is data-driven. Keep the current session's full
 * prompt loaded even while the glasses are off Chat, so the phone can answer
 * without a glass navigation step.
 */
function syncCurrentQuestion(fetched: string[], failed: Set<string>): void {
  const ref = state.sessionRef;
  if (!ref || !fetched.includes(ref) || failed.has(ref)) return;
  // A draft screen owns its prompt until the send either lands or goes stale.
  if (holdsQuestionDraft(state.screen)) return;
  const summary = state.questionSummaries[ref];
  if (!summary) {
    if (state.question) {
      state.question = undefined;
      resetBatchAnswers();
      updatePhoneQuestion();
    }
    return;
  }
  if (state.question?.revision === summary.revision) return;
  void loadQuestion(ref);
}

function answerRows(): AnswerRow[] {
  const question = activeQuestion();
  return question && state.question
    ? buildAnswerRows(question, state.question, {
        voice: voiceAvailable,
        suggested: replyAvailable,
        failure: answerHasFailure(),
      })
    : [];
}

function answerHasFailure(): boolean {
  return Boolean(state.chatFailure || providerIssue() || turnFailure());
}

function isBatchQuestion(): boolean {
  return (state.question?.questions.length ?? 0) > 1;
}

function batchQuestion(): PendingQuestion | undefined {
  const prompt = state.question;
  if (!prompt || prompt.questions.length < 2) return undefined;
  const index = Math.min(
    Math.max(state.batchIndex, 0),
    prompt.questions.length - 1,
  );
  return prompt.questions[index];
}

function batchEntryList(): BatchAnswerState[] {
  return (state.question?.questions ?? []).map(
    (question) => state.batchAnswers[question.id] ?? { text: "" },
  );
}

function batchQuestionRows(): AnswerRow[] {
  const question = batchQuestion();
  return question
    ? buildBatchQuestionRows(question, {
        voice: voiceAvailable,
        suggested: replyAvailable,
      })
    : [];
}

function batchReviewRows(): AnswerRow[] {
  return buildBatchReviewRows(batchEntryList());
}

function batchQuestionBody(question: PendingQuestion): string {
  const lines = wrapText(question.text, 54, 2);
  if (lines.length < 2 && question.context) {
    lines.push(clampLine(question.context, 54));
  }
  return lines.join("\n");
}

function startBatch(): void {
  const prompt = state.question;
  if (!prompt || prompt.questions.length < 2) {
    state.screen = "answer";
    render();
    return;
  }
  // Entries belong to one revision: a new prompt starts a clean batch.
  if (state.batchRevision !== prompt.revision) resetBatchAnswers();
  state.batchRevision = prompt.revision;
  state.batchIndex = 0;
  state.answerError = undefined;
  state.answerMode = false;
  state.screen = "batch";
  phoneQuestionKey = "";
  updatePhoneQuestion();
  render();
}

function advanceBatch(): void {
  const total = state.question?.questions.length ?? 0;
  const step = batchStepAfter(state.batchIndex, total);
  state.answerMode = false;
  state.answerError = undefined;
  state.screen = step.screen;
  if (step.screen === "batch") state.batchIndex = step.index;
  phoneQuestionKey = "";
  updatePhoneQuestion();
  render();
}

async function performBatchRow(index: number): Promise<void> {
  const question = batchQuestion();
  if (!question) {
    state.screen = "answer";
    render();
    return;
  }
  const row = batchQuestionRows()[index];
  if (!row) return;
  if (row.kind === "choice") {
    state.batchAnswers[question.id] = {
      choice: row.choice,
      text: row.choice.text,
    };
    advanceBatch();
    return;
  }
  if (row.kind !== "action") return;

  if (row.action === "question") {
    openReader("QUESTION", questionReaderText(question), "batch");
  } else if (row.action === "voice") {
    state.voicePurpose = "batch";
    state.voiceQuestionId = question.id;
    state.voiceReturnScreen = "batch";
    void startVoice();
  } else if (row.action === "suggested") {
    await openAnswerSuggestions({ kind: "batch", questionId: question.id });
  } else if (row.action === "back") {
    back();
  } else if (row.action === "failure") {
    openAnswerFailure();
  }
}

function performBatchReviewRow(index: number): void {
  const row = batchReviewRows()[index];
  if (!row) return;
  if (row.kind === "answer") {
    state.batchIndex = row.questionIndex;
    state.answerError = undefined;
    state.screen = "batch";
    phoneQuestionKey = "";
    updatePhoneQuestion();
    render();
    return;
  }
  if (row.kind !== "action") return;
  if (row.action === "back") {
    back();
    return;
  }
  if (row.action !== "send") return;
  const missing = firstMissingBatchAnswer(batchEntryList());
  if (missing !== undefined) {
    // Never send a partial batch: point at the question that still needs one.
    state.answerError = `Answer question ${missing + 1} first.`;
    render();
    return;
  }
  state.answerError = undefined;
  void sendBatchAnswers();
}

function answerSummary(): string {
  const question = activeQuestion();
  return question
    ? buildAnswerSummary(question, state.question)
    : "";
}

function answerHeader(prefix = "ANSWER"): string {
  if (isBatchQuestion()) {
    return clampLine(
      `${prefix} · ${state.question?.questions.length ?? 0} questions`,
      40,
    );
  }
  return clampLine(
    `${prefix} · ${sessionMarker(state.sessionParentRef, false)}${state.sessionTitle ?? "Session"}`,
    40,
  );
}

function answerMetadata(choice?: AnswerChoice): SendAnswer | undefined {
  return state.question
    ? buildAnswerMetadata(state.question, choice)
    : undefined;
}

/** The glass titles a batch's suggestion list by the question it fills. */
function suggestionHeader(): string {
  const target = state.suggestionTarget;
  if (target?.kind === "batch") {
    const questions = state.question?.questions ?? [];
    const index = questions.findIndex((item) => item.id === target.questionId);
    const label = index >= 0 ? `Q${index + 1}/${questions.length}` : "Q";
    return clampLine(`SUGGESTED · ${label}`, 40);
  }
  return answerHeader("SUGGESTED");
}

function suggestionSummary(): string {
  const target = state.suggestionTarget;
  if (target?.kind === "batch") {
    const question = state.question?.questions.find(
      (item) => item.id === target.questionId,
    );
    return question ? batchQuestionBody(question) : "";
  }
  return answerSummary();
}

function answerKeyFor(text: string): string {
  const next = selectSendKey(
    { key: state.answerKey, text: state.answerKeyText },
    text,
  );
  state.answerKey = next.key;
  state.answerKeyText = next.text;
  return next.key;
}

function messageKeyFor(text: string): string {
  const next = selectSendKey(
    { key: state.messageKey, text: state.messageKeyText },
    text,
  );
  state.messageKey = next.key;
  state.messageKeyText = next.text;
  return next.key;
}

function sendSignal(): AbortSignal {
  return AbortSignal.timeout(SEND_TIMEOUT_MS);
}

function trackPendingSend(
  payload: SendInput,
  idempotencyKey: string,
  sessionRef = state.sessionRef,
  sessionTitle = state.sessionTitle ?? state.sessionRef,
): void {
  if (!sessionRef) return;
  pendingSends = rememberPendingSend({
    idempotencyKey,
    sessionRef,
    sessionTitle: sessionTitle || sessionRef,
    payload,
    createdAt: Date.now(),
  });
}

function clearPendingSend(idempotencyKey: string): void {
  pendingSends = forgetPendingSend(idempotencyKey);
}

const buildHubURL = (import.meta.env.VITE_HUB_URL ?? "").replace(/\/+$/, "");

function hubBaseURL(): string {
  if (buildHubURL) return buildHubURL;
  return window.location.origin === "null" ? "" : window.location.origin;
}

function hubHostLabel(): string {
  const base = hubBaseURL();
  if (!base) return "hub";
  try {
    return new URL(base).host || "hub";
  } catch {
    return "hub";
  }
}

async function refreshStoredSession(
  hub: HubClient,
  check: { auth?: { kind: string; expiresAt?: number } },
  viaToken: boolean,
): Promise<void> {
  if (!viaToken) return;
  if (check.auth?.kind !== "session") return;
  if (check.auth.expiresAt === undefined) return;
  if (check.auth.expiresAt - Date.now() > SESSION_REFRESH_WINDOW_MS) return;

  try {
    const refreshed = await hub.refresh();
    hub.setToken(refreshed.token);
    storedToken = refreshed.token;
    localStorage.setItem(TOKEN_KEY, refreshed.token);
  } catch {
    // Keep the old token until it expires.
  }
}

function storeSessionToken(token: string): void {
  storedToken = token;
  localStorage.setItem(TOKEN_KEY, token);
}

interface StoredCurrent {
  ref: string;
  title: string;
  project?: string;
  parentRef?: string;
}

function loadStoredCurrent(): StoredCurrent | undefined {
  try {
    const raw = localStorage.getItem(CURRENT_KEY);
    if (!raw) return undefined;
    const parsed = JSON.parse(raw) as Partial<StoredCurrent>;
    if (typeof parsed.ref !== "string" || typeof parsed.title !== "string") {
      return undefined;
    }
    return {
      ref: parsed.ref,
      title: parsed.title,
      ...(typeof parsed.project === "string" ? { project: parsed.project } : {}),
      ...(typeof parsed.parentRef === "string"
        ? { parentRef: parsed.parentRef }
        : {}),
    };
  } catch {
    return undefined;
  }
}

function clearCurrentSession(): void {
  state.sessionRef = undefined;
  state.sessionTitle = undefined;
  state.sessionProject = undefined;
  state.sessionParentRef = undefined;
  state.sessionStatus = undefined;
  state.sessionDirectory = undefined;
  state.sessionModel = undefined;
  state.turnRetryPreview = undefined;
  state.turnRetryLoading = false;
  state.turnRetryError = undefined;
  endChatImageOverlay();
  state.chatMessages = [];
  state.chatLines = [];
  state.chatLineMessages = [];
  state.chatLineImages = [];
  state.chatImages = {};
  state.chatMessageCount = 0;
  state.chatOffset = 0;
  state.chatActivity = "";
  clearChatNotice(false);
  state.question = undefined;
  state.returnScreen = "home";
  if (!phoneComposePinned) {
    phoneComposeRef = undefined;
    phoneComposeTitle = "";
    renderPhoneSessionSelect();
  }
  persistCurrent();
  updatePhoneQuestion();
  updatePhoneState();
}

function persistCurrent(): void {
  if (!state.sessionRef || !state.sessionTitle) {
    localStorage.removeItem(CURRENT_KEY);
    return;
  }
  const current: StoredCurrent = {
    ref: state.sessionRef,
    title: state.sessionTitle,
    ...(state.sessionProject ? { project: state.sessionProject } : {}),
    ...(state.sessionParentRef ? { parentRef: state.sessionParentRef } : {}),
  };
  localStorage.setItem(CURRENT_KEY, JSON.stringify(current));
}

function restoreCurrent(): void {
  const current = loadStoredCurrent();
  if (!current) return;
  state.sessionRef = current.ref;
  state.sessionTitle = current.title;
  state.sessionProject = current.project;
  state.sessionParentRef = current.parentRef;
  state.sessionStatus = undefined;
  if (!phoneComposePinned) {
    phoneComposeRef = current.ref;
    phoneComposeTitle = current.title;
  }
  renderPhoneSessionSelect();
}

function snapshotAttention(snap: Snapshot): Attention[] {
  const items = snap.attention?.data ?? [];
  const approvals = snap.approvals?.data ?? [];
  const handoffs = snap.handoffs?.data ?? [];
  const now = Date.now();
  for (const [ref, marker] of recentlyRead) {
    if (now - marker.readAt > READ_SUPPRESSION_MS) recentlyRead.delete(ref);
  }
  return sortAttention(
    [...items, ...approvals.map(approvalAttention), ...handoffs.map(relayAttention)].filter(
      (item) =>
        item.type !== "unread" ||
        !recentlyRead.has(item.sessionRef) ||
        (item.createdAt ?? 0) > recentlyRead.get(item.sessionRef)!.updatedAt,
    ),
  );
}

function applySnapshotState(snap: Snapshot): void {
  if (snap.providers) {
    providerStates = Object.fromEntries(
      snap.providers.map((provider) => [provider.id, provider.status]),
    );
    providerNames = Object.fromEntries(
      snap.providers.map((provider) => [provider.id, provider.name]),
    );
    renderSessionFilter();
  }
  if (snap.attention || snap.approvals || snap.handoffs) {
    state.attention = snapshotAttention(snap);
    state.attentionTotal = state.attention.length;
    syncPhoneNeeds();
    updatePhoneState();
  }
  if (snap.assistantSettings) {
    fillReplySettings(snap.assistantSettings);
    replyStatus.textContent = "";
    replySaveButton.disabled = false;
    voiceAvailable = transcriptionConfigured(snap.assistantSettings);
    replyAvailable = replyModelConfigured(snap.assistantSettings);
    speechAvailable =
      speechConfigured(snap.assistantSettings) && typeof Audio !== "undefined";
  }
}

async function activateClient(
  hub: HubClient,
  preloaded?: {
    snapshot?: Snapshot;
    sessions?: Promise<SessionPage | undefined>;
  },
): Promise<void> {
  client = hub;
  const tokenInput = byId<HTMLInputElement>("hub-token");
  tokenInput.value = "";
  tokenInput.placeholder = storedToken ? "Saved token" : "Paired with cookie";
  resetPhoneForms();
  resetPhoneCompose();
  clearFailure();
  setConnection("Connected");
  restoreCurrent();
  log("Hub connected");
  if (preloaded?.snapshot) {
    // The snapshot already contains state up to this sequence. Resuming from
    // it avoids replaying old attention events and the resync that follows.
    lastEventSeq = preloaded.snapshot.health.eventSeq;
    try {
      localStorage.setItem(eventSeqKey(), String(lastEventSeq));
    } catch {
      // Ignore storage failure.
    }
  }
  startEventStream();
  if (preloaded?.sessions) {
    void preloaded.sessions.then((page) => {
      if (!page || client !== hub) return;
      phoneSessionOptions = page.data;
      renderPhoneSessionSelect();
    });
  } else {
    void refreshPhoneSessions();
  }
  const snap = preloaded?.snapshot ?? (await hub.snapshot());
  applySnapshotState(snap);
  if (!snap.assistantSettings) void loadReplySettings();
  state.screen = "home";
  render();
}

async function connectWithToken(token: string): Promise<boolean> {
  const baseUrl = hubBaseURL();
  try {
    const hub = new HubClient({ baseUrl, token, retries: 2 });
    const sessions = hub
      .sessions({ limit: 25, scope: "root" })
      .catch(() => undefined);
    const snap = await hub.snapshot();
    storeSessionToken(token);
    await refreshStoredSession(hub, { auth: snap.auth }, true);
    await activateClient(hub, { snapshot: snap, sessions });
    return true;
  } catch (error) {
    log(`Token connect failed: ${errorMessage(error)}`);
    return false;
  }
}

async function connect(): Promise<void> {
  const tokenInput = byId<HTMLInputElement>("hub-token");
  const inputToken = tokenInput.value.trim();
  const token = inputToken || storedToken;
  setConnection("Connecting…");

  if (token && (await connectWithToken(token))) return;

  try {
    const hub = new HubClient({ baseUrl: hubBaseURL(), retries: 2 });
    const session = await hub
      .sessions({ limit: 25, scope: "root" })
      .catch(() => undefined);
    const snap = await hub.snapshot();
    storedToken = "";
    localStorage.removeItem(TOKEN_KEY);
    await activateClient(hub, { snapshot: snap, sessions: Promise.resolve(session) });
    return;
  } catch {
    // Try the next credential.
  }

  client = undefined;
  setConnection(token ? "Connection failed" : "Pair or enter token", true);
  log("Connect failed: no accepted hub credential");
  render();
}

async function pairWithCode(raw: string): Promise<void> {
  // The code is redeemed against the hub configured for this app, so the
  // scanned URL only needs to look like a pairing link. This also works when
  // the app is served by Vite or packaged under a different webview origin.
  const code = pairingCodeFromInput(raw);
  if (!code) {
    setPairingStatus(
      "Paste the pairing link or code from the hub terminal.",
      true,
    );
    return;
  }

  pairButton.disabled = true;
  setPairingStatus("Pairing…");
  try {
    const hub = new HubClient({ baseUrl: hubBaseURL(), retries: 2 });
    const session = await hub.connect(code, "g2");
    pairingCodeInput.value = "";
    if (await connectWithToken(session.token)) {
      setPairingStatus("Paired. This phone can close setup.");
    } else {
      setPairingStatus(
        "Paired, but the hub rejected the new session. Run Pair again.",
        true,
      );
    }
  } catch (error) {
    const message = errorMessage(error);
    const expired = /expired|already used|401|unauthorized/i.test(message);
    setPairingStatus(
      expired
        ? "That pairing link expired or was already used. Create a new one with `p` in the hub terminal."
        : message,
      true,
    );
    log(`Pairing failed: ${message}`);
  } finally {
    pairButton.disabled = false;
  }
}

async function togglePairScan(): Promise<void> {
  if (scanController) {
    scanController.abort();
    scanController = undefined;
    pairVideo.hidden = true;
    pairScan.textContent = "Scan QR";
    return;
  }
  if (!canScanPairingQr()) {
    setPairingStatus(
      "Camera QR scanning needs HTTPS in this webview. Paste the pairing code instead.",
      true,
    );
    return;
  }

  const controller = new AbortController();
  scanController = controller;
  pairVideo.hidden = false;
  pairScan.textContent = "Stop scanning";
  setPairingStatus("Point the camera at the hub terminal QR.");
  try {
    const url = await scanPairingQr(pairVideo, controller.signal);
    if (controller.signal.aborted) return;
    if (!url) {
      setPairingStatus(
        "No pairing QR found. Try again or paste the code.",
        true,
      );
      return;
    }
    pairingCodeInput.value = url;
    setPairingStatus("QR found. Pairing…");
    pairVideo.hidden = true;
    pairScan.textContent = "Scan QR";
    scanController = undefined;
    await pairWithCode(url);
    return;
  } catch (error) {
    if (!controller.signal.aborted) {
      setPairingStatus(errorMessage(error), true);
      log(`QR scan failed: ${errorMessage(error)}`);
    }
  } finally {
    if (scanController === controller) {
      scanController = undefined;
      pairVideo.hidden = true;
      pairScan.textContent = "Scan QR";
    }
  }
}

async function applyLanding(): Promise<void> {
  if (!client || !launchSource || !booted) return;
  const source = launchSource;
  launchSource = undefined;
  const landing = landingScreen({
    source,
    hasSession: Boolean(state.sessionRef && state.sessionTitle),
    reloaded: RELOADED,
  });
  if (landing === "inbox") {
    state.screen = "inbox";
    render();
    return;
  }
  if (landing === "chat" && state.sessionRef && state.sessionTitle) {
    await openChat(state.sessionRef, state.sessionTitle, "home");
  }
}

function applyDeviceStatus(status: {
  batteryLevel?: number;
  isCharging?: boolean;
  isInCase?: boolean;
  isWearing?: boolean;
}): void {
  const wasAwake = deviceAwake(device, deviceKnown);
  device = {
    ...(typeof status.batteryLevel === "number"
      ? { batteryLevel: status.batteryLevel }
      : {}),
    ...(typeof status.isCharging === "boolean"
      ? { charging: status.isCharging }
      : {}),
    ...(typeof status.isInCase === "boolean" ? { inCase: status.isInCase } : {}),
    ...(typeof status.isWearing === "boolean"
      ? { wearing: status.isWearing }
      : {}),
  };
  deviceKnown = true;
  if (wasAwake && device.inCase === true && voiceActive) void cancelVoice();
  syncConnectionActivity();
  if (state.screen === "settings") render();
}

function sessionProviderID(): string | undefined {
  const ref = state.sessionRef;
  if (!ref) return undefined;
  return ref.split(":")[0] || undefined;
}

function providerIssue(): string | undefined {
  const id = sessionProviderID();
  return id ? providerIssueLabel(providerStates[id]) : undefined;
}

async function refreshProviders(): Promise<void> {
  if (!client) return;
  try {
    const providers = await client.providers();
    providerStates = Object.fromEntries(
      providers.map((provider) => [provider.id, provider.status]),
    );
    providerNames = Object.fromEntries(
      providers.map((provider) => [provider.id, provider.name]),
    );
    renderSessionFilter();
    if (state.screen === "chat") render();
  } catch {
    // Advisory only; a failed action still gets its own failure screen.
  }
}

function showProviderFailure(returnScreen: Screen = "chat"): void {
  const status = providerStates[sessionProviderID() ?? ""];
  if (status !== "offline" && status !== "auth-error") return;
  showFailure(
    { code: status === "auth-error" ? "provider_auth_error" : "provider_offline" },
    {
      returnScreen,
      retry: () => {
        void refreshProviders();
        void loadChat(false);
      },
    },
  );
}

interface TurnFailure {
  id: string;
  message: string;
}

function turnFailure(): TurnFailure | undefined {
  const last = [...state.chatMessages]
    .reverse()
    .find((message) => message.role === "assistant");
  if (!last || last.id === dismissedTurnID) return undefined;
  // A user message after the failed turn is the response to it. Keeping the
  // old error active would make every later tap reopen a failure the user
  // already moved past.
  const index = state.chatMessages.indexOf(last);
  if (
    index >= 0 &&
    state.chatMessages
      .slice(index + 1)
      .some((message) => message.role === "user")
  ) {
    return undefined;
  }
  const message = turnErrorText(last.metadata?.error);
  return message ? { id: last.id, message } : undefined;
}

/** Back from a failed turn acknowledges it so the chat tap returns to replies. */
function dismissTurnFailure(): void {
  const failure = turnFailure();
  if (failure) dismissedTurnID = failure.id;
  const target = state.turnFailureReturnScreen;
  state.turnFailureReturnScreen = "chat";
  state.screen = target;
  render();
}

function openTurnFailure(returnScreen: Screen = "chat"): void {
  if (!turnFailure()) return;
  state.turnFailureReturnScreen = returnScreen;
  state.screen = "turn-failed";
  render();
}

let turnRetrySequence = 0;

async function openTurnRetry(): Promise<void> {
  const failure = turnFailure();
  if (!client || !state.sessionRef || !failure) return;
  const ref = state.sessionRef;
  const token = ++turnRetrySequence;
  state.turnRetryPreview = undefined;
  state.turnRetryLoading = true;
  state.turnRetryError = undefined;
  state.screen = "turn-retry";
  render();
  try {
    const preview = await client.retryPreview(ref, failure.id);
    if (
      token !== turnRetrySequence ||
      state.screen !== "turn-retry" ||
      state.sessionRef !== ref
    ) {
      return;
    }
    state.turnRetryPreview = preview;
    state.turnRetryLoading = false;
    render();
  } catch (error) {
    if (
      token !== turnRetrySequence ||
      state.screen !== "turn-retry" ||
      state.sessionRef !== ref
    ) {
      return;
    }
    state.turnRetryLoading = false;
    state.turnRetryError = failureMessage(error);
    render();
  }
}

async function retryTurn(): Promise<void> {
  const failure = turnFailure();
  if (!client || !state.sessionRef || !failure) return;
  const ref = state.sessionRef;
  turnRetrySequence += 1;
  state.turnRetryPreview = undefined;
  state.turnRetryLoading = false;
  state.turnRetryError = undefined;
  state.turnFailureReturnScreen = "chat";
  state.screen = "chat";
  render();
  try {
    await client.retryMessage(ref, failure.id);
  } catch (error) {
    showFailure(error, { returnScreen: "chat", retry: () => retryTurn() });
    log(`Turn retry failed: ${failureMessage(error)}`);
    return;
  }
  await loadChat(false);
}

async function restoreConnection(): Promise<void> {
  const baseUrl = hubBaseURL();
  setConnection("Restoring…");

  const candidates: Array<{ hub: HubClient; viaToken: boolean }> = [
    ...(storedToken
      ? [
          {
            hub: new HubClient({ baseUrl, token: storedToken, retries: 2 }),
            viaToken: true,
          },
        ]
      : []),
    // A browser paired through /api/v1/auth/connect has an HttpOnly cookie.
    { hub: new HubClient({ baseUrl, retries: 2 }), viaToken: false },
  ];

  for (const candidate of candidates) {
    // Snapshot and the optional phone session picker are independent; start
    // both so a high-latency link pays one round trip, not two.
    const snapPromise = candidate.hub.snapshot();
    const sessionsPromise = candidate.hub
      .sessions({ limit: 25, scope: "root" })
      .catch(() => undefined);
    try {
      const snap = await snapPromise;
      await refreshStoredSession(
        candidate.hub,
        { auth: snap.auth },
        candidate.viaToken,
      );
      if (!candidate.viaToken) {
        storedToken = "";
        localStorage.removeItem(TOKEN_KEY);
      }
      await activateClient(candidate.hub, {
        snapshot: snap,
        sessions: sessionsPromise,
      });
      booted = true;
      await applyLanding();
      return;
    } catch {
      // Try the next credential.
      void sessionsPromise.catch(() => undefined);
    }
  }

  client = undefined;
  void loadReplySettings();
  setConnection(
    storedToken ? "Reconnect in phone" : "Not connected",
    Boolean(storedToken),
  );
  render();
}

const EVENT_SEQ_PREFIX = "oktoso-even-g2-seq";

function eventSeqKey(): string {
  return `${EVENT_SEQ_PREFIX}:${hubBaseURL() || "hub"}`;
}

/**
 * The hub keeps a bounded replay buffer. Reopening the app used to start at
 * sequence zero and process the whole buffer; resuming from the last seen
 * sequence turns that into nothing, or a single resync when the gap is old.
 */
function loadEventSeq(): number {
  try {
    const value = Number(localStorage.getItem(eventSeqKey()));
    return Number.isInteger(value) && value > 0 ? value : 0;
  } catch {
    return 0;
  }
}

function rememberEventSeq(seq: number): void {
  if (!Number.isInteger(seq) || seq <= lastEventSeq) return;
  lastEventSeq = seq;
  if (eventSeqTimer) return;
  eventSeqTimer = setTimeout(() => {
    eventSeqTimer = undefined;
    flushEventSeq();
  }, 5_000);
}

function flushEventSeq(): void {
  if (eventSeqTimer) {
    clearTimeout(eventSeqTimer);
    eventSeqTimer = undefined;
  }
  try {
    localStorage.setItem(eventSeqKey(), String(lastEventSeq));
  } catch {
    // A full or disabled localStorage must not break the stream.
  }
}

function startEventStream(): void {
  eventController?.abort();
  eventStreamOpen = false;
  if (!client || connectionPaused) return;
  lastEventSeq = loadEventSeq();
  const controller = new AbortController();
  eventController = controller;
  void client
    .startEvents({
      after: lastEventSeq,
      // A wearable does not need a 15 s liveness ping; 60 s cuts idle radio
      // wakeups by four with no effect on real event latency.
      heartbeatMs: 60_000,
      signal: controller.signal,
      onStatus: (status) => {
        if (controller !== eventController) return;
        eventStreamOpen = status === "open";
        setStreamStatus(
          status === "open"
            ? "live"
            : status === "reconnecting"
              ? "reconnecting"
              : status === "connecting"
                ? "connecting"
                : "polling",
        );
        log(`Hub events: ${status}`);
      },
      onEvent: (event) => {
        if (controller.signal.aborted) return;
        if (typeof event.seq === "number") rememberEventSeq(event.seq);
        if (event.type === "provider.status") {
          const provider = (
            event.data as {
              provider?: { id?: unknown; status?: unknown };
            }
          )?.provider;
          if (
            typeof provider?.id === "string" &&
            typeof provider.status === "string"
          ) {
            providerStates = {
              ...providerStates,
              [provider.id]: provider.status,
            };
            if (
              state.screen === "chat" &&
              provider.id === sessionProviderID()
            ) {
              render();
            }
          }
          return;
        }
        if (event.type === "resync") {
          void refreshInbox();
          void refreshProviders();
          void refreshQuestionSummaries();
          if (state.screen === "chat" && state.sessionRef) {
            // Cursor continuity was lost; reload the visible transcript page
            // instead of applying an incremental anchor that may have moved.
            void loadChat(false);
          }
          return;
        }
        if (
          event.type === "session.updated" &&
          (state.screen === "inbox" || state.screen === "home")
        ) {
          scheduleEventRefresh("inbox", () => refreshInbox());
          const sessionRef = event.sessionRef;
          if (sessionRef) {
            scheduleEventRefresh(`questions:${sessionRef}`, () =>
              refreshQuestionSummaries([sessionRef]),
            );
          }
        }
        if (
          (event.type === "message.created" || event.type === "message.updated") &&
          state.screen === "chat" &&
          event.sessionRef === state.sessionRef
        ) {
          const message = messageFromHubEvent(event);
          if (message) liveMessages.push(message.id, message);
          else scheduleEventRefresh("chat", () => loadChat(true));
          const sessionRef = event.sessionRef;
          if (message && sessionRef && hasPendingQuestionTool(message)) {
            scheduleQuestionRefresh(sessionRef);
          }
          if (sessionRef) {
            scheduleEventRefresh(`questions:${sessionRef}`, () =>
              refreshQuestionSummaries([sessionRef]),
            );
          }
        }
        if (
          event.type === "message.delta" &&
          state.screen === "chat" &&
          event.sessionRef === state.sessionRef
        ) {
          const delta = messageDeltaFromHubEvent(event);
          if (!delta) {
            scheduleEventRefresh("chat", () => loadChat(true));
          } else {
            const current = state.chatMessages.find(
              (message) => message.id === delta.messageID,
            );
            if (!current) {
              scheduleEventRefresh("chat", () => loadChat(true));
            } else {
              const next = applyMessageDelta(current, delta);
              state.chatMessages = state.chatMessages.map((message) =>
                message.id === next.id ? next : message,
              );
              liveMessages.push(next.id, next);
            }
          }
        }
        if (
          (event.type === "message.created" ||
            event.type === "message.updated") &&
          (state.screen === "home" ||
            state.screen === "inbox" ||
            state.screen === "sessions")
        ) {
          const sessionRef = event.sessionRef;
          if (sessionRef) {
            scheduleEventRefresh(`questions:${sessionRef}`, () =>
              refreshQuestionSummaries([sessionRef]),
            );
          }
        }
        if (
          event.type === "session.updated" &&
          state.screen === "chat" &&
          event.sessionRef === state.sessionRef
        ) {
          scheduleEventRefresh("chat", () => loadChat(true));
        }
        if (
          event.type === "attention.created" &&
          state.screen === "home" &&
          (event.data as { priority?: unknown } | undefined)?.priority ===
            "blocking"
        ) {
          const attentionID =
            event.attentionID ??
            (event.data as { id?: unknown } | undefined)?.id;
          // A replayed event can describe an item the boot snapshot already
          // showed; that is not a new arrival and must not steal Home.
          const known =
            typeof attentionID === "string" &&
            state.attention.some((item) => item.id === attentionID);
          if (!known) {
            // A blocking item arrived while the user was sitting on Home: show
            // it instead of waiting for them to check.
            state.screen = "inbox";
            render();
          }
        }
        if (
          event.type.startsWith("attention.") ||
          event.type === "automation.approval"
        ) {
          const sessionRef = event.sessionRef;
          if (sessionRef) {
            scheduleEventRefresh(`questions:${sessionRef}`, () =>
              refreshQuestionSummaries([sessionRef]),
            );
            if (state.sessionRef === sessionRef) {
              // A late provider form attaches attentionID without changing the
              // question revision; reload it so the glass routes to the Inbox
              // form instead of sending a chat answer that the provider queues.
              scheduleQuestionRefresh(sessionRef, { force: true });
            }
          }
          if (state.screen === "inbox" || state.screen === "home") {
            scheduleEventRefresh("inbox", () => refreshInbox());
          }
        }
        if (
          event.type === "handoff.created" ||
          event.type === "handoff.updated"
        ) {
          if (state.screen === "inbox" || state.screen === "home") {
            scheduleEventRefresh("inbox", () => refreshInbox());
          }
        }
      },
    })
    .catch((error) => {
      if (controller.signal.aborted) return;
      eventStreamOpen = false;
      const failure = classifyFailure(error);
      if (failure.kind === "auth") {
        const returnScreen =
          state.screen === "home" ||
          state.screen === "inbox" ||
          state.screen === "sessions" ||
          state.screen === "chat"
            ? state.screen
            : state.returnScreen;
        showFailure(error, {
          returnScreen,
          retry: () => startEventStream(),
        });
      } else {
        setStreamStatus("polling");
      }
      log(`Hub events stopped: ${failure.kind} · ${failure.title}`);
    });
}

const POLL_MS = 4_000;
const POLL_MAX_MS = 30_000;
const POLL_ASLEEP_MS = 30_000;

function stopPolling(): void {
  if (pollTimer) {
    clearTimeout(pollTimer);
    pollTimer = undefined;
  }
}

/**
 * The glasses bridge can keep this WebView alive in the background or while
 * the phone screen is off. Pause network activity only when the page is hidden
 * and the glasses are asleep; resume from the saved cursor as soon as either
 * becomes active.
 */
function syncConnectionActivity(): void {
  const paused = shouldPauseConnection(
    document.visibilityState === "visible",
    device,
  );
  if (paused === connectionPaused) return;
  connectionPaused = paused;
  if (paused) {
    flushEventSeq();
    stopPolling();
    const active = eventController;
    eventController = undefined;
    eventStreamOpen = false;
    active?.abort();
    return;
  }
  if (!client) return;
  pollDelay = POLL_MS;
  startEventStream();
}

/**
 * Polling is a fallback for a dropped event stream, not a background rhythm.
 * It stops when the stream is live, and slows down when the glasses are in the
 * case or off the head.
 */
function schedulePolling(delay = pollDelay): void {
  if (connectionPaused || pollTimer || !client) return;
  pollTimer = setTimeout(() => {
    pollTimer = undefined;
    void pollOnce();
  }, delay);
}

async function pollOnce(): Promise<void> {
  if (connectionPaused || !client || eventStreamOpen) return;
  const awake = deviceAwake(device, deviceKnown);
  if (awake) {
    if (state.screen === "inbox" || state.screen === "home") {
      await refreshInbox();
    } else if (state.screen === "chat" && state.sessionRef) {
      await loadChat(true);
    }
  }
  pollDelay = Math.min(POLL_MAX_MS, pollDelay * 2);
  schedulePolling(awake ? pollDelay : POLL_ASLEEP_MS);
}

function scheduleEventRefresh(
  key: string,
  action: () => void | Promise<void>,
): void {
  eventRefreshActions.set(key, action);
  // Keep the first timer armed so a steady event stream cannot postpone the
  // refresh until it stops.
  if (eventRefreshTimer) return;
  eventRefreshTimer = setTimeout(() => {
    eventRefreshTimer = undefined;
    const actions = [...eventRefreshActions.values()];
    eventRefreshActions.clear();
    void (async () => {
      for (const queued of actions) await queued();
    })();
  }, 500);
}

function showLoading(body: string): void {
  if (!bridge) return;
  const header = brandHeader();
  const footer = "Please wait · Back ×2";
  if (setPreview(header, body, footer)) {
    void showPage(textPage(body, footer, header));
  }
}

interface RecentBatch {
  sessions: Session[];
  next?: string;
  addedRefs: string[];
}

/**
 * Pull older session pages until a target number of visible rows is loaded,
 * the hub cursor runs out, or a bounded batch budget is spent. Hidden sections
 * never consume one of the five Recent slots.
 */
async function extendRecentSessions(
  hub: HubClient,
  sessions: Session[],
  cursor: string | undefined,
  targetVisible: number,
): Promise<RecentBatch> {
  let accumulated = [...sessions];
  let next = cursor;
  let batches = 0;
  const addedRefs: string[] = [];
  while (
    next &&
    batches < RECENT_MAX_BATCHES &&
    filterVisibleSessions(accumulated, hiddenSections).length < targetVisible
  ) {
    const current = next;
    const page = await hub.sessions({
      limit: RECENT_BATCH_SIZE,
      scope: "root",
      cursor: current,
    });
    const seen = new Set(accumulated.map((session) => session.ref));
    const added = page.data.filter((session) => !seen.has(session.ref));
    accumulated = [...accumulated, ...added];
    for (const session of added) addedRefs.push(session.ref);
    const following = page.cursor.next ?? undefined;
    batches += 1;
    if (following === current) {
      next = undefined;
      break;
    }
    next = following;
  }
  return { sessions: accumulated, next, addedRefs };
}

async function openSessions(): Promise<void> {
  if (!client) return;
  showLoading("Loading recent\nsessions…");
  try {
    const hub = client;
    const page = await hub.sessions({
      limit: RECENT_BATCH_SIZE,
      scope: "root",
    });
    const extended = await extendRecentSessions(
      hub,
      page.data,
      page.cursor.next ?? undefined,
      SESSIONS_PER_PAGE,
    );
    if (client !== hub) return;
    state.sessions = extended.sessions;
    state.sessionsNext = extended.next;
    state.sessionPage = 0;
    clearFailure();
    markRequestSuccess();
    state.screen = "sessions";
    render();
    renderSessionFilter();
    void refreshQuestionSummaries(
      extended.sessions.map((session) => session.ref),
    );
  } catch (error) {
    if (isAuthFailure(error)) {
      showFailure(error, { returnScreen: "home", retry: () => openSessions() });
      return;
    }
    const failure = classifyFailure(error);
    markStreamUnreachable(failure);
    state.failure = failure;
    state.screen = "sessions";
    render();
    log(`Session list failed: ${failure.kind} · ${failure.title}`);
  }
}

function sessionsView(): ReturnType<typeof sessionListPage> {
  const visible = visibleRecentSessions();
  const view = sessionListPage(
    visible,
    state.sessionPage,
    Boolean(state.sessionsNext),
  );
  return {
    ...view,
    hasMore:
      visible.length === 0 ? Boolean(state.sessionsNext) : view.hasMore,
  };
}

function sessionItems(view: ReturnType<typeof sessionsView>): string[] {
  const items = view.sessions.map((session) =>
    sessionRowLabel(session, Boolean(questionSummaryFor(session.ref))),
  );
  if (view.hasMore) items.push("More sessions →");
  if (state.failure) items.push(failureRowLabel());
  return items;
}

async function fillRecentWindow(): Promise<void> {
  if (!client || !state.sessionsNext) return;
  const hub = client;
  const view = sessionsView();
  const target = (view.page + 1) * SESSIONS_PER_PAGE;
  if (visibleRecentSessions().length >= target) return;
  try {
    const extended = await extendRecentSessions(
      hub,
      state.sessions,
      state.sessionsNext,
      target,
    );
    if (client !== hub) return;
    state.sessions = extended.sessions;
    state.sessionsNext = extended.next;
    renderSessionFilter();
    if (state.screen === "sessions") render();
    if (extended.addedRefs.length > 0) {
      void refreshQuestionSummaries(extended.addedRefs);
    }
  } catch (error) {
    log(`Sessions fill failed: ${errorMessage(error)}`);
  }
}

async function moreSessions(): Promise<void> {
  const view = sessionsView();
  if (view.page < view.pages - 1) {
    state.sessionPage = view.page + 1;
    render();
    return;
  }
  if (!client || !state.sessionsNext) return;
  const hub = client;
  const cursor = state.sessionsNext;
  state.sessionsNext = undefined;
  const target = (view.page + 2) * SESSIONS_PER_PAGE;
  try {
    const before = visibleRecentSessions().length;
    const extended = await extendRecentSessions(
      hub,
      state.sessions,
      cursor,
      target,
    );
    const after = filterVisibleSessions(
      extended.sessions,
      hiddenSections,
    ).length;
    state.sessions = extended.sessions;
    state.sessionsNext = extended.next;
    state.sessionPage = after > before ? view.page + 1 : view.page;
    state.failure = undefined;
    render();
    renderSessionFilter();
    if (extended.addedRefs.length > 0) {
      void refreshQuestionSummaries(extended.addedRefs);
    }
  } catch (error) {
    state.sessionsNext = cursor;
    state.failure = classifyFailure(error);
    render();
    log(`Sessions page failed: ${errorMessage(error)}`);
  }
}

interface ResumeTarget {
  ref: string;
  title: string;
  project?: string;
  status?: Session["status"];
  parentRef?: string;
}

/**
 * What an empty Inbox can still be useful for: the session you were in. It is
 * the one thing on the glass that turns "nothing needs you" into a way back to
 * the work instead of a dead end.
 */
function resumeTarget(): ResumeTarget | undefined {
  if (state.sessionRef && state.sessionTitle) {
    return {
      ref: state.sessionRef,
      title: state.sessionTitle,
      ...(state.sessionProject ? { project: state.sessionProject } : {}),
      ...(state.sessionStatus ? { status: state.sessionStatus } : {}),
      ...(state.sessionParentRef ? { parentRef: state.sessionParentRef } : {}),
    };
  }
  return visibleRecentSessions()[0];
}

function emptyInboxBody(): string {
  const target = resumeTarget();
  if (!target) return "No session open.";
  return `${sessionMarker(
    target.parentRef,
    Boolean(questionSummaryFor(target.ref)),
  )}${statusGlyph(target.status)} ${clampLine(target.title, 48)}`;
}

async function refreshInbox(): Promise<void> {
  if (!client) {
    render();
    return;
  }
  const previousScreen = state.screen;
  const previousSignature = attentionListSignature(state.attention);
  const previousTotal = state.attentionTotal;
  const previousFailure = state.failure;
  try {
    const snap = await client.snapshot();
    if (!snap.attention) {
      throw new Error("Snapshot is missing attention");
    }
    if (snap.providers) {
      providerStates = Object.fromEntries(
        snap.providers.map((provider) => [provider.id, provider.status]),
      );
      providerNames = Object.fromEntries(
        snap.providers.map((provider) => [provider.id, provider.name]),
      );
      renderSessionFilter();
    }
    state.attention = snapshotAttention(snap);
    state.attentionTotal = state.attention.length;
    // Dismissals are only meaningful while the item is still pending.
    syncPhoneNeeds();
    if (state.screen !== "failure") clearFailure();
    markRequestSuccess();
    if (state.screen === "pairing") state.screen = "home";
    const changed =
      previousScreen !== state.screen ||
      previousSignature !== attentionListSignature(state.attention) ||
      previousTotal !== state.attentionTotal ||
      previousFailure !== undefined;
    updatePhoneState();
    if (changed) render();
    void refreshQuestionSummaries(discoveryRefs());
  } catch (error) {
    if (isAuthFailure(error)) {
      showFailure(error, {
        returnScreen: state.screen === "inbox" ? "inbox" : "home",
        retry: () => refreshInbox(),
      });
      return;
    }
    const failure = classifyFailure(error);
    markStreamUnreachable(failure);
    state.failure = failure;
    if (state.screen === "chat") state.chatFailure = failure;
    if (state.screen === "pairing") state.screen = "home";
    const changed =
      previousScreen !== state.screen ||
      previousFailure?.kind !== failure.kind ||
      previousFailure?.message !== failure.message;
    if (changed) render();
    log(`Inbox refresh failed: ${failure.kind} · ${failure.title}`);
  }
}

function attentionListSignature(items: Attention[]): string {
  return items
    .map((item) => `${attentionRowLabel(item)}|${item.title}`)
    .join("\n");
}

async function openAttention(index: number): Promise<void> {
  const item = visibleAttention(state.attention, state.attentionExpanded)[index];
  if (!item) return;
  if (item.type === "question") {
    // A provider question row is already an answer prompt: skip the chooser
    // and land on the glass answer screen in one tap.
    clearFailure();
    await openChat(item.sessionRef, item.title, "inbox", { answer: true });
    return;
  }
  if (opensChatDirectly(item)) {
    // Opening marks the session read; a Mark read / Open chooser only adds a
    // tap to the one action that matters.
    clearFailure();
    await openChat(item.sessionRef, item.title, "inbox", {
      answer: Boolean(questionSummaryFor(item.sessionRef)),
    });
    return;
  }
  state.selectedAttention = item;
  clearFailure();
  state.screen = "attention";
  render();
}

function attentionActions(item: Attention): Array<{ id: string; label: string }> {
  return attentionActionsFor(
    item,
    !isRelayAttention(item) && Boolean(questionSummaryFor(item.sessionRef)),
  );
}

async function performAttention(index: number): Promise<void> {
  const item = state.selectedAttention;
  if (!item) return;
  const action = attentionActions(item)[index];
  if (!action) return;
  if (action.id === "open_chat") {
    await openChat(item.sessionRef, item.title, "inbox", {
      answer:
        !isRelayAttention(item) &&
        (item.type === "question" ||
          Boolean(questionSummaryFor(item.sessionRef))),
    });
    return;
  }
  if (isRelayAttention(item) && relayAction(action.id) === "read") {
    openReader(relayReaderHeader(item), relayReaderText(item), "attention");
    return;
  }
  if (!client) return;
  try {
    if (isRelayAttention(item)) {
      const handoffID = relayHandoffID(item);
      if (!handoffID) throw new Error("Relay proposal not found");
      if (relayAction(action.id) === "cancel") {
        await client.cancelHandoff(handoffID);
      } else {
        const result = await client.approveHandoff(handoffID);
        if (result.status !== "sent") {
          throw new Error(result.error ?? "The relay could not be sent.");
        }
      }
    } else if (isAutomationApproval(item)) {
      await client.actOnApproval(item.id, approvalAction(action.id));
    } else {
      await client.actOnAttention(item.id, action.id, {});
    }
    state.selectedAttention = undefined;
    await refreshInbox();
  } catch (error) {
    showFailure(error, {
      returnScreen: "attention",
      retry: () => performAttention(index),
    });
    log(`Attention action failed: ${failureMessage(error)}`);
  }
}

async function openChat(
  ref: string,
  title: string,
  origin: Screen = "inbox",
  options: { answer?: boolean } = {},
): Promise<void> {
  if (!client) return;
  const previousRef = state.sessionRef;
  chatLoadSequence += 1;
  if (replyPrefetchTimer) {
    clearTimeout(replyPrefetchTimer);
    replyPrefetchTimer = undefined;
  }
  replyPrefetchKey = "";
  suggestionCache.clear();
  suggestionInflight.clear();
  state.sessionRef = ref;
  state.sessionTitle = title;
  state.sessionProject = undefined;
  state.sessionParentRef = undefined;
  state.sessionStatus = undefined;
  state.sessionDirectory = undefined;
  state.sessionModel = undefined;
  state.turnRetryPreview = undefined;
  state.turnRetryLoading = false;
  state.turnRetryError = undefined;
  endChatImageOverlay();
  if (!phoneComposePinned) {
    phoneComposeRef = ref;
    phoneComposeTitle = title;
  }
  renderPhoneSessionSelect();
  persistCurrent();
  if (previousRef !== ref) {
    // A draft typed for the previous chat must never be sent to this one.
    phoneText.value = "";
    syncPhoneSession();
  }
  state.returnScreen = origin;
  state.chatMessages = [];
  state.chatLines = [];
  state.chatLineMessages = [];
  state.chatLineImages = [];
  state.chatImages = {};
  state.chatMessageCount = 0;
  state.chatOffset = 0;
  state.chatNewBelow = false;
  state.chatActivity = "";
  state.chatLoading = true;
  state.question = undefined;
  resetBatchAnswers();
  state.answerText = undefined;
  state.pendingAnswerText = undefined;
  state.answerError = undefined;
  state.answerBusy = false;
  state.answerMode = false;
  state.answerStale = undefined;
  state.answerKey = undefined;
  state.answerKeyText = undefined;
  state.messageKey = undefined;
  state.messageKeyText = undefined;
  state.messageBusy = false;
  state.pendingAnswerChoice = undefined;
  state.reviewChoice = undefined;
  state.reviewText = undefined;
  state.reviewSendText = undefined;
  state.reviewLabel = undefined;
  state.reviewFrom = "answer";
  state.readerHeader = undefined;
  state.readerText = undefined;
  state.readerOffset = 0;
  state.readerReturnScreen = "answer-review";
  state.suggestions = [];
  state.suggestionLoading = false;
  state.suggestionError = undefined;
  state.suggestionTarget = undefined;
  state.voiceReturnScreen = "chat";
  state.voicePurpose = "reply";
  state.voiceQuestionId = undefined;
  state.interruptReturnScreen = "chat";
  state.turnFailureReturnScreen = "chat";
  lastChatScrollAt = 0;
  chatScrollBurst = 0;
  chatFollowText = undefined;
  clearChatNotice(false);
  dismissedTurnID = undefined;
  state.screen = "chat";
  clearFailure();
  state.notice = undefined;
  updatePhoneState();
  updatePhoneQuestion();
  render();
  void client
    ?.session(ref)
    .then((session) => {
      if (state.sessionRef !== ref) return;
      state.sessionProject = session.project;
      state.sessionParentRef = session.parentRef;
      state.sessionStatus = session.status;
      state.sessionDirectory = session.directory;
      state.sessionModel = session.model;
      persistCurrent();
      if (
        state.screen === "chat" ||
        state.screen === "turn-failed" ||
        state.screen === "turn-retry"
      ) {
        render();
      }
    })
    .catch(() => undefined);
  const questionLoaded = loadQuestion(ref);
  void refreshAssistantAvailability();
  await Promise.all([loadChat(false), questionLoaded]);
  if (
    options.answer &&
    state.sessionRef === ref &&
    state.screen === "chat" &&
    state.question
  ) {
    openAnswer();
  }
  if (client) {
    void client
      .markRead(ref)
      .then(() => {
        markSessionReadLocally(ref);
        if (
          state.screen === "sessions" ||
          state.screen === "inbox" ||
          state.screen === "home"
        ) {
          render();
        }
      })
      .catch((error) => log(`Mark read failed: ${failureMessage(error)}`));
  }
}

function markSessionReadLocally(ref: string): void {
  const session = state.sessions.find((entry) => entry.ref === ref);
  const unreadItem = state.attention.find(
    (item) => item.type === "unread" && item.sessionRef === ref,
  );
  recentlyRead.set(ref, {
    readAt: Date.now(),
    updatedAt: session?.updatedAt ?? unreadItem?.createdAt ?? Date.now(),
  });
  let changed = false;
  state.sessions = state.sessions.map((entry) => {
    if (entry.ref !== ref || !entry.unread) return entry;
    changed = true;
    return { ...entry, unread: false };
  });
  const hadUnreadAttention = state.attention.some(
    (item) => item.type === "unread" && item.sessionRef === ref,
  );
  if (hadUnreadAttention) {
    state.attention = state.attention.filter(
      (item) => !(item.type === "unread" && item.sessionRef === ref),
    );
    state.attentionTotal = state.attention.length;
    syncPhoneNeeds();
    changed = true;
  }
  if (changed) updatePhoneState();
}

async function loadQuestion(ref: string): Promise<void> {
  if (!client) return;
  const sequence = ++questionLoadSequence;
  try {
    const question = await client.question(ref);
    // A slow answer for an old request must never overwrite a newer one.
    if (sequence !== questionLoadSequence || state.sessionRef !== ref) return;
    state.question = question ?? undefined;
    // An answer screen may hold a draft; refreshing behind it must not wipe it.
    if (!holdsQuestionDraft(state.screen)) {
      resetBatchAnswers();
      state.answerMode = false;
      state.answerError = undefined;
    }
    if (rememberQuestionSummary(ref, question ?? null) && state.screen !== "chat") {
      render();
    }
    updatePhoneQuestion();
    if (state.screen === "chat") render();
  } catch (error) {
    log(`Question load failed: ${errorMessage(error)}`);
  }
}

const QUESTION_REFRESH_MS = 600;

/**
 * The footer reads `state.question`, so it must learn about a question while
 * the chat is open. The summary refresh already runs on every message event;
 * the full prompt is a provider fetch, so refresh only when the revision
 * differs, at most once per debounce window, and never over a draft.
 */
function scheduleQuestionRefresh(
  ref: string,
  options: { force?: boolean } = {},
): void {
  if (!client || state.sessionRef !== ref) return;
  if (holdsQuestionDraft(state.screen)) return;
  questionRefreshRef = ref;
  questionRefreshForce = questionRefreshForce || options.force === true;
  if (questionRefreshTimer) clearTimeout(questionRefreshTimer);
  questionRefreshTimer = setTimeout(() => {
    questionRefreshTimer = undefined;
    const target = questionRefreshRef;
    const force = questionRefreshForce;
    questionRefreshRef = undefined;
    questionRefreshForce = false;
    if (!target || !client || state.sessionRef !== target) return;
    if (holdsQuestionDraft(state.screen)) return;
    const summary = state.questionSummaries[target];
    if (
      !force &&
      !shouldRefreshQuestion({
        ...(summary ? { summaryRevision: summary.revision } : {}),
        ...(state.question ? { currentRevision: state.question.revision } : {}),
      })
    ) {
      return;
    }
    void loadQuestion(target);
  }, QUESTION_REFRESH_MS);
}

/** A question usually becomes visible only when the turn stops working. */
function noteActivityChange(previous: string): void {
  if (!state.sessionRef) return;
  const wasWorking = /working|running/i.test(previous);
  const isWorking = /working|running/i.test(state.chatActivity);
  if (wasWorking && !isWorking) scheduleQuestionRefresh(state.sessionRef);
}

function openAnswer(): void {
  if (!state.question) {
    void openReply();
    return;
  }
  state.screen = "answer";
  state.answerError = undefined;
  state.answerStale = undefined;
  state.answerKey = undefined;
  state.answerKeyText = undefined;
  state.pendingAnswerText = undefined;
  state.pendingAnswerChoice = undefined;
  state.answerMode = false;
  void refreshAssistantAvailability();
  updatePhoneQuestion();
  render();
}

/**
 * Voice and suggested answers are optional rows. The hub owns the config, so
 * read it once per chat open (and again when the answer screen opens) instead
 * of guessing from the previous reply screen.
 */
async function refreshAssistantAvailability(): Promise<void> {
  if (!client) return;
  const ref = state.sessionRef;
  try {
    const settings = await client.assistantSettings();
    if (state.sessionRef !== ref) return;
    const voice = transcriptionConfigured(settings);
    const reply = replyModelConfigured(settings);
    const speech =
      speechConfigured(settings) && typeof Audio !== "undefined";
    if (
      voice === voiceAvailable &&
      reply === replyAvailable &&
      speech === speechAvailable
    ) {
      return;
    }
    voiceAvailable = voice;
    replyAvailable = reply;
    speechAvailable = speech;
    if (
      state.screen === "answer" ||
      state.screen === "reply" ||
      state.screen === "batch" ||
      state.screen === "chat"
    ) {
      render();
    }
  } catch {
    // Keep the last known capability: a failed settings read is not a reason
    // to remove a row the user can still use.
  }
}

/** Screens that own the answer flow and can therefore show SENT or stale. */
function inAnswerFlow(screen: Screen): boolean {
  return (
    screen === "answer" ||
    screen === "answer-confirm" ||
    screen === "answer-suggestions" ||
    screen === "answer-review" ||
    screen === "answer-review-text" ||
    screen === "answer-sent" ||
    screen === "answer-stale" ||
    screen === "batch" ||
    screen === "batch-review"
  );
}

async function sendAnswer(
  text: string,
  source: "glass" | "phone" = "glass",
  choice?: AnswerChoice,
): Promise<void> {
  if (!client || !state.sessionRef || state.answerBusy) return;
  const ref = state.sessionRef;
  const answer = answerMetadata(choice);
  state.answerBusy = true;
  state.answerText = text;
  state.answerError = undefined;
  updatePhoneQuestion();
  if (source === "phone") setPhoneStatus("Sending answer…");
  render();

  let idempotencyKey: string | undefined;
  try {
    idempotencyKey = answerKeyFor(text);
    const payload: SendInput = { text, ...(answer ? { answer } : {}) };
    trackPendingSend(payload, idempotencyKey);
    await client.sendMessage(ref, payload, {
      idempotencyKey,
      signal: sendSignal(),
    });
    clearPendingSend(idempotencyKey);
    state.answerBusy = false;
    if (state.sessionRef !== ref) return;
    // Keep the marker until the provider answers. The answer may resolve the
    // question, replace it, or fail to register at all; only a refresh knows.
    state.answerMode = false;
    state.answerStale = undefined;
    state.answerKey = undefined;
    state.answerKeyText = undefined;
    state.pendingAnswerText = undefined;
    state.pendingAnswerChoice = undefined;
    markRequestSuccess();
    // A phone send must not pull the glasses into the answer flow.
    if (inAnswerFlow(state.screen)) state.screen = "answer-sent";
    updatePhoneQuestion();
    scheduleQuestionRefresh(ref, { force: true });
    if (source === "phone") {
      phoneText.value = "";
      setPhoneStatus("Answer sent.");
    }
    render();
  } catch (error) {
    state.answerBusy = false;
    const status = (error as { status?: number }).status;
    const reason = (
      error as { details?: { reason?: string } }
    ).details?.reason;
    if (
      status === 409 &&
      (reason === "question_changed" || reason === "question_resolved")
    ) {
      state.answerStale =
        reason === "question_resolved" ? "resolved" : "changed";
      if (idempotencyKey) clearPendingSend(idempotencyKey);
      state.answerKey = undefined;
      state.answerKeyText = undefined;
      if (inAnswerFlow(state.screen)) state.screen = "answer-stale";
      if (source === "phone") {
        setPhoneStatus("Question changed. Review before answering.", true);
      }
      updatePhoneQuestion();
      render();
      log(`Answer rejected: ${reason}`);
      return;
    }

    const failure = classifyFailure(error);
    if (failure.kind === "auth") {
      showFailure(error, {
        returnScreen: "chat",
        retry: () => sendAnswer(text, source, choice),
      });
      return;
    }
    state.answerError = failure.short;
    if (inAnswerFlow(state.screen)) state.screen = "answer";
    if (source === "phone") setPhoneStatus(failure.short, true);
    render();
    log(`Answer send failed: ${failure.kind} · ${failure.title}`);
  }
}

function focusPhoneAnswer(): void {
  phoneText.focus();
  phoneText.scrollIntoView({ block: "center", behavior: "smooth" });
  setPhoneStatus("Type your answer, then send.");
}

/** The phone card's typing action is phone-local; it never moves the glasses. */
function focusPhoneAnswerMode(): void {
  if (!state.question || phoneTargetRef() !== state.sessionRef) return;
  state.answerMode = true;
  updatePhoneQuestion();
  focusPhoneAnswer();
  syncPhoneSession();
}

async function openAttentionByID(id: string | undefined): Promise<void> {
  if (!id) {
    state.screen = "inbox";
    render();
    return;
  }
  let item = state.attention.find((candidate) => candidate.id === id);
  if (!item) {
    await refreshInbox();
    item = state.attention.find((candidate) => candidate.id === id);
  }
  if (item) {
    if (item.type === "question") {
      clearFailure();
      await openChat(item.sessionRef, item.title, "inbox", { answer: true });
      return;
    }
    if (opensChatDirectly(item)) {
      clearFailure();
      await openChat(item.sessionRef, item.title, "inbox", {
        answer:
          !isRelayAttention(item) &&
          Boolean(questionSummaryFor(item.sessionRef)),
      });
      return;
    }
    state.selectedAttention = item;
    state.screen = "attention";
    render();
  } else {
    state.screen = "inbox";
    render();
  }
}

/**
 * A reply suggestion long enough to need the reader opens REVIEW first: one
 * tap reads it, the Send row sends it. Short suggestions keep the one-tap
 * send.
 */
function openReplyReview(option: ReplyOption): void {
  state.reviewChoice = undefined;
  state.reviewText = option.text;
  state.reviewSendText = option.text;
  state.reviewLabel = option.label;
  state.reviewFrom = "reply";
  state.reviewReplyOption = option;
  state.readerReturnScreen = "answer-review";
  state.screen = "answer-review";
  render();
}

function openReader(
  header: string,
  text: string,
  returnScreen: Screen,
): void {
  state.readerHeader = header;
  state.readerText = text;
  state.readerOffset = 0;
  state.readerReturnScreen = returnScreen;
  state.screen = "answer-review-text";
  render();
}

function readerView(): ReaderView {
  const view = buildReaderView(
    state.readerHeader ?? "READ",
    state.readerText ?? state.reviewText ?? "",
    state.readerOffset,
  );
  state.readerOffset = view.offset;
  return view;
}

function moveReaderLine(delta: number): void {
  if (state.screen !== "answer-review-text") return;
  const view = buildReaderView(
    state.readerHeader ?? "READ",
    state.readerText ?? state.reviewText ?? "",
    state.readerOffset + delta,
  );
  if (view.offset === state.readerOffset) return;
  state.readerOffset = view.offset;
  render();
}

function performAnswerReviewRow(index: number): void {
  const sendText = state.reviewSendText ?? state.reviewText ?? "";
  const rows = reviewRows();
  const row = rows[index];
  if (!row) return;
  if (row.kind === "action" && row.action === "send") {
    if (state.reviewFrom === "reply") {
      const option = state.reviewReplyOption;
      state.reviewReplyOption = undefined;
      if (option) void executeReply(option);
      return;
    }
    void sendAnswer(sendText, "glass", state.reviewChoice);
    return;
  }
  if (row.kind === "action" && row.action === "read") {
    openReader(
      `READ · ${clampLine(state.reviewLabel ?? "answer", 36)}`,
      state.reviewText ?? "",
      "answer-review",
    );
    return;
  }
  back();
}

function reviewRows(): AnswerRow[] {
  return buildReviewRows(state.reviewText ?? "");
}

async function performAnswerRow(index: number): Promise<void> {
  if (state.screen === "answer-review") {
    performAnswerReviewRow(index);
    return;
  }
  if (state.screen === "batch") {
    await performBatchRow(index);
    return;
  }
  if (state.screen === "batch-review") {
    performBatchReviewRow(index);
    return;
  }

  if (state.screen === "answer-stale") {
    if (state.answerStale === "changed" && index === 0 && state.sessionRef) {
      await loadQuestion(state.sessionRef);
      state.answerStale = undefined;
      state.screen = state.question ? "answer" : "chat";
      render();
      return;
    }
    const ref = state.sessionRef;
    state.answerStale = undefined;
    state.question = undefined;
    if (ref) rememberQuestionSummary(ref, null);
    state.screen = "chat";
    state.answerMode = false;
    updatePhoneQuestion();
    render();
    if (ref) void loadQuestion(ref);
    return;
  }

  if (state.screen === "answer-confirm") {
    if (index === 0) {
      const text = state.pendingAnswerText;
      if (text) await sendAnswer(text, "glass", state.pendingAnswerChoice);
    } else {
      state.pendingAnswerText = undefined;
      state.pendingAnswerChoice = undefined;
      state.screen = "answer";
      render();
    }
    return;
  }

  if (state.screen === "answer-suggestions") {
    await performSuggestion(index);
    return;
  }

  const row = answerRows()[index];
  if (!row) return;
  if (row.kind === "choice") {
    if (row.choice.requiresConfirmation) {
      state.pendingAnswerText = row.choice.text;
      state.pendingAnswerChoice = row.choice;
      state.screen = "answer-confirm";
      render();
    } else {
      // A normal choice sends in one tap; only destructive choices keep the
      // CONFIRM gate.
      await sendAnswer(row.choice.text, "glass", row.choice);
    }
    return;
  }

  if (row.kind !== "action") return;

  if (row.action === "question") {
    const question = activeQuestion();
    if (question) openReader("QUESTION", questionReaderText(question), "answer");
  } else if (row.action === "batch") {
    startBatch();
  } else if (row.action === "back") {
    back();
  } else if (row.action === "voice") {
    state.voiceReturnScreen = "answer";
    void startVoice();
  } else if (row.action === "suggested") {
    await openAnswerSuggestions();
  } else if (row.action === "failure") {
    openAnswerFailure();
  } else if (row.action === "stop") {
    openInterruptConfirm("answer");
  } else if (row.action === "read") {
    state.screen = "chat";
    state.answerMode = false;
    updatePhoneQuestion();
    render();
  } else if (row.action === "attention") {
    await openAttentionByID(state.question?.attentionID);
  }
}

function suggestionKey(target: SuggestionTarget): string | undefined {
  const ref = state.sessionRef;
  const revision = state.question?.revision;
  if (!ref || !revision) return undefined;
  return `${ref}\0${revision}\0${suggestionQuestionId(target) ?? "answer"}`;
}

/** One fetch per question revision; prefetch and the door share it. */
function fetchAnswerSuggestions(
  target: SuggestionTarget,
): Promise<ReplyOption[]> {
  const key = suggestionKey(target);
  const ref = state.sessionRef;
  if (!client || !key || !ref) return Promise.reject(new Error("No question"));
  const cached = suggestionCache.get(key);
  if (cached) return Promise.resolve(cached);
  const inflight = suggestionInflight.get(key);
  if (inflight) return inflight;
  const promise = client
    .replyOptions(ref, "answer", "g2", suggestionQuestionId(target))
    .then((options) => {
      const data = options.data.slice(0, 3);
      suggestionCache.delete(key);
      suggestionCache.set(key, data);
      while (suggestionCache.size > SUGGESTION_CACHE_MAX) {
        const oldest = suggestionCache.keys().next().value;
        if (oldest === undefined) break;
        suggestionCache.delete(oldest);
      }
      return data;
    })
    .finally(() => {
      suggestionInflight.delete(key);
    });
  suggestionInflight.set(key, promise);
  return promise;
}

/**
 * Fetch as soon as the marker lands on `Suggested answers`, so the next tap
 * does not wait. A second move back to the row reuses the cache.
 */
function prefetchAnswerSuggestions(target: SuggestionTarget): void {
  if (!replyAvailable) return;
  const key = suggestionKey(target);
  if (!key || suggestionCache.has(key) || suggestionInflight.has(key)) return;
  void fetchAnswerSuggestions(target).catch(() => undefined);
}

/** Candidate answers are model text: they send as ordinary free text, or fill
 * the open batch question when the suggestions screen was opened from one. */
async function openAnswerSuggestions(
  target: SuggestionTarget = { kind: "answer" },
): Promise<void> {
  if (!client || !state.sessionRef) return;
  const ref = state.sessionRef;
  const request = ++suggestionRequest;
  const key = suggestionKey(target);
  const cached = key ? suggestionCache.get(key) : undefined;
  state.suggestionTarget = target;
  state.suggestions = cached ?? [];
  state.suggestionLoading = !cached;
  state.suggestionError = undefined;
  state.screen = "answer-suggestions";
  render();
  if (cached) return;
  try {
    const suggestions = await fetchAnswerSuggestions(target);
    if (request !== suggestionRequest || state.sessionRef !== ref) return;
    state.suggestions = suggestions;
    state.suggestionLoading = false;
    markRequestSuccess();
    render();
  } catch (error) {
    if (request !== suggestionRequest) return;
    state.suggestionLoading = false;
    state.suggestionError = failureMessage(error);
    render();
    log(`Suggested answers failed: ${failureMessage(error)}`);
  }
}

async function performSuggestion(index: number): Promise<void> {
  const option = state.suggestions[index];
  const ref = state.sessionRef;
  const text = option?.text.trim() ?? "";
  if (!client || !ref || !text || state.messageBusy) return;
  const target = state.suggestionTarget;
  if (target?.kind === "batch") {
    const question = state.question?.questions.find(
      (item) => item.id === target.questionId,
    );
    if (!question) return;
    // A batch candidate is that question's answer, not a chat reply: store it
    // and move to the next question exactly like a choice or typed text.
    state.batchAnswers[target.questionId] = { text };
    state.suggestionTarget = undefined;
    state.suggestions = [];
    state.suggestionError = undefined;
    advanceBatch();
    return;
  }
  // A candidate is an answer value: send it directly like a choice.
  state.suggestionTarget = undefined;
  state.suggestions = [];
  state.suggestionError = undefined;
  state.screen = "answer";
  await sendAnswer(text, "glass");
}

/** Failures are an affordance on the answer screen, never the chat tap. */
function openAnswerFailure(): void {
  if (state.chatFailure) {
    state.failure = state.chatFailure;
    state.failureReturnScreen = "answer";
    failureRetry = () => loadChat(false);
    state.screen = "failure";
    updatePhoneState();
    render();
    return;
  }
  if (providerIssue()) {
    showProviderFailure("answer");
    return;
  }
  if (turnFailure()) openTurnFailure("answer");
}

function updatePhoneQuestion(): void {
  const question = activeQuestion();
  // The card belongs to the glasses' current session; the phone can answer it
  // wherever the glasses are. When the phone replies to another session, the
  // card is hidden rather than answering the wrong prompt.
  const visible =
    Boolean(question && state.sessionRef) &&
    phoneTargetRef() === state.sessionRef;
  phoneQuestionPanel.hidden = !visible;
  if (!question || !visible) {
    phoneQuestionKey = "";
    phoneQuestionChoices.replaceChildren();
    phoneBatchSend.hidden = true;
    phoneQuestionStatus.textContent = "";
    return;
  }

  const formal = Boolean(state.question?.attentionID);
  const batch = isBatchQuestion();
  const freeText =
    Boolean(question.allowsFreeText) ||
    question.choices.some(isFreeAnswerSentinel);
  phoneQuestionSession.textContent = clampLine(
    `${sessionMarker(state.sessionParentRef, false)}${state.sessionTitle ?? state.sessionRef ?? ""}`,
    48,
  );
  phoneQuestionText.textContent = formal
    ? "This question has a formal answer form in Inbox."
    : batch
      ? `${state.question?.questions.length ?? 0} questions. Answer each below.`
      : question.context
        ? `${question.text}\n${question.context}`
        : question.text;

  phoneBatchSend.hidden = !batch || formal;
  phoneQuestionType.hidden = formal || batch || !freeText;
  phoneQuestionType.disabled = state.answerBusy;

  if (batch && !formal) {
    renderBatchAnswers();
    updatePhoneBatchSendState();
  } else {
    phoneQuestionKey = "";
    phoneQuestionChoices.replaceChildren();
    const choices = question.choices
      .filter((choice) => !isFreeAnswerSentinel(choice))
      .slice(0, 6);
    for (const choice of formal ? [] : choices) {
      const button = document.createElement("button");
      button.type = "button";
      button.textContent = choice.text;
      if (choice.description) button.title = choice.description;
      button.disabled = state.answerBusy;
      button.addEventListener("click", () => {
        void sendAnswer(choice.text, "phone", choice);
      });
      phoneQuestionChoices.append(button);
    }
  }

  phoneQuestionStatus.textContent = state.answerBusy
    ? "Sending…"
    : state.answerError ?? "";
  phoneQuestionStatus.className = state.answerError
    ? "status error"
    : "status";
}

function renderBatchAnswers(): void {
  const prompt = state.question;
  if (!prompt) return;
  const key = `${prompt.revision}:${prompt.questions.length}`;
  if (phoneQuestionKey === key) {
    updateBatchButtonStates();
    return;
  }
  phoneQuestionKey = key;
  phoneQuestionChoices.replaceChildren();

  for (const [index, question] of prompt.questions.entries()) {
    const block = document.createElement("div");
    block.className = "batch-question";
    const title = document.createElement("h3");
    title.textContent = `${index + 1}. ${question.text}`;
    block.append(title);
    if (question.context) {
      const context = document.createElement("p");
      context.className = "hint";
      context.textContent = question.context;
      block.append(context);
    }

    const answerChoices = question.choices.filter(
      (choice) => !isFreeAnswerSentinel(choice),
    );
    if (answerChoices.length > 0) {
      const choices = document.createElement("div");
      choices.className = "question-choices";
      for (const choice of answerChoices) {
        const button = document.createElement("button");
        button.type = "button";
        button.textContent = choice.text;
        button.disabled = state.answerBusy;
        button.dataset.questionId = question.id;
        button.dataset.choiceId = choice.id;
        button.setAttribute("aria-pressed", "false");
        button.addEventListener("click", () => {
          state.batchAnswers[question.id] = {
            choice,
            text: state.batchAnswers[question.id]?.text ?? "",
          };
          phoneQuestionStatus.textContent = "";
          phoneQuestionStatus.className = "status";
          updateBatchButtonStates();
          updatePhoneBatchSendState();
        });
        choices.append(button);
      }
      block.append(choices);
    }

    if (question.allowsFreeText || answerChoices.length !== question.choices.length) {
      const textarea = document.createElement("textarea");
      textarea.rows = 2;
      textarea.placeholder =
        answerChoices.length > 0
          ? "Or type a different answer…"
          : "Type an answer…";
      textarea.value = state.batchAnswers[question.id]?.text ?? "";
      textarea.addEventListener("input", () => {
        const current = state.batchAnswers[question.id] ?? { text: "" };
        state.batchAnswers[question.id] = {
          text: textarea.value,
        };
        if (current.choice) {
          // A typed answer replaces a selected choice for this question.
          delete state.batchAnswers[question.id]!.choice;
        }
        phoneQuestionStatus.textContent = "";
        phoneQuestionStatus.className = "status";
        updateBatchButtonStates();
        updatePhoneBatchSendState();
      });
      block.append(textarea);
    }

    phoneQuestionChoices.append(block);
  }
  updateBatchButtonStates();
}

function updateBatchButtonStates(): void {
  for (const button of phoneQuestionChoices.querySelectorAll<HTMLButtonElement>(
    "button[data-question-id]",
  )) {
    const questionID = button.dataset.questionId;
    const choiceID = button.dataset.choiceId;
    const selected =
      Boolean(questionID && choiceID) &&
      state.batchAnswers[questionID!]?.choice?.id === choiceID;
    button.setAttribute("aria-pressed", selected ? "true" : "false");
    button.disabled = state.answerBusy;
  }
}

function batchDrafts(announce = false): BatchAnswerDraft[] | undefined {
  const prompt = state.question;
  if (!prompt) return undefined;
  const drafts: BatchAnswerDraft[] = [];
  for (const [index, question] of prompt.questions.entries()) {
    const entry = state.batchAnswers[question.id];
    const text = (entry?.choice?.text ?? entry?.text ?? "").trim();
    if (!text) {
      if (announce) setPhoneStatus(`Answer question ${index + 1} first.`, true);
      return undefined;
    }
    drafts.push({
      questionId: question.id,
      text,
      ...(entry?.choice ? { choice: entry.choice } : {}),
    });
  }
  return drafts;
}

function updatePhoneBatchSendState(): void {
  if (phoneBatchSend.hidden) return;
  const drafts = batchDrafts();
  phoneBatchSend.disabled =
    state.answerBusy ||
    !drafts ||
    drafts.length !== (state.question?.questions.length ?? 0);
}

async function sendBatchAnswers(): Promise<void> {
  const prompt = state.question;
  const ref = state.sessionRef;
  if (!client || !prompt || !ref || state.answerBusy) return;
  if (prompt.questions.length < 2) return;
  const drafts = batchDrafts(true);
  if (!drafts) return;
  const failureScreen: Screen =
    state.screen === "batch" || state.screen === "batch-review"
      ? "batch-review"
      : "answer";

  const text = composeBatchAnswer(drafts);
  const answers = buildBatchAnswerMetadata(prompt, drafts);
  state.answerBusy = true;
  state.answerText = text;
  state.answerError = undefined;
  phoneQuestionStatus.textContent = "Sending…";
  phoneQuestionStatus.className = "status";
  updateBatchButtonStates();
  updatePhoneBatchSendState();
  render();

  let idempotencyKey: string | undefined;
  try {
    idempotencyKey = answerKeyFor(text);
    const payload: SendInput = { text, answers };
    trackPendingSend(payload, idempotencyKey);
    await client.sendMessage(ref, payload, {
      idempotencyKey,
      signal: sendSignal(),
    });
    clearPendingSend(idempotencyKey);
    state.answerBusy = false;
    if (state.sessionRef !== ref) return;
    resetBatchAnswers();
    state.answerStale = undefined;
    state.answerKey = undefined;
    state.answerKeyText = undefined;
    markRequestSuccess();
    if (inAnswerFlow(state.screen)) state.screen = "answer-sent";
    setPhoneStatus("Answers sent.");
    updatePhoneQuestion();
    scheduleQuestionRefresh(ref, { force: true });
    render();
  } catch (error) {
    state.answerBusy = false;
    const status = (error as { status?: number }).status;
    const reason = (
      error as { details?: { reason?: string } }
    ).details?.reason;
    if (
      status === 409 &&
      (reason === "question_changed" ||
        reason === "question_resolved" ||
        reason === "question_incomplete")
    ) {
      state.answerStale =
        reason === "question_resolved" ? "resolved" : "changed";
      if (idempotencyKey) clearPendingSend(idempotencyKey);
      state.answerKey = undefined;
      state.answerKeyText = undefined;
      if (inAnswerFlow(state.screen)) state.screen = "answer-stale";
      setPhoneStatus("Question changed. Review before answering.", true);
      updatePhoneQuestion();
      render();
      log(`Batch answer rejected: ${reason}`);
      return;
    }

    const failure = classifyFailure(error);
    if (failure.kind === "auth") {
      showFailure(error, {
        returnScreen: "chat",
        retry: () => sendBatchAnswers(),
      });
      return;
    }
    state.answerError = failure.short;
    if (inAnswerFlow(state.screen)) state.screen = failureScreen;
    setPhoneStatus(failure.short, true);
    updatePhoneQuestion();
    render();
    log(`Batch answer send failed: ${failure.kind} · ${failure.title}`);
  }
}

/**
 * After a send, the provider may echo the message a moment later. Remember its
 * text so the chat can land on it as soon as it appears instead of staying on
 * the previous message.
 */
function normalizedMessageText(message: Message): string {
  return message.parts
    .map((part) => (part.type === "text" ? part.text : ""))
    .join(" ")
    .replace(/\s+/g, " ")
    .trim();
}

function followSentMessage(built: ChatBuild): void {
  if (!chatFollowText) return;
  const sent = [...state.chatMessages]
    .reverse()
    .find(
      (message) =>
        message.role === "user" &&
        normalizedMessageText(message) === chatFollowText,
    );
  if (!sent) return;
  const start = built.messageStarts[sent.id];
  if (start === undefined) return;
  state.chatOffset = Math.min(
    start,
    Math.max(0, built.lines.length - CHAT_VISIBLE_LINES),
  );
  state.chatNewBelow = false;
  chatFollowText = undefined;
}

async function loadChat(quiet: boolean): Promise<void> {
  if (!client || !state.sessionRef) return;
  // The fetch includes anything still queued; replaying it would double-apply.
  liveMessages.clear();
  const ref = state.sessionRef;
  const sequence = ++chatLoadSequence;
  try {
    const anchor = quiet
      ? [...state.chatMessages].reverse().find((message) => !message.id.startsWith("local:"))
      : undefined;
    const loaded = anchor
      ? await loadMessagesAfter(ref, anchor.id, anchor.streaming === true)
      : await loadReadableMessages(ref);
    const messages = compactChatMessages(loaded);
    if (sequence !== chatLoadSequence || state.sessionRef !== ref) return;
    const previousIDs = new Set(state.chatMessages.map((message) => message.id));
    const newMessageID = messages.findLast(
      (message) => !previousIDs.has(message.id),
    )?.id;
    const previousLines = state.chatLines;
    const previousOffset = state.chatOffset;
    const previousActivity = state.chatActivity;
    state.chatMessages = mergeChatMessages(state.chatMessages, messages);
    const built = buildChat(state.chatMessages);
    state.chatLines = built.lines;
    state.chatLineMessages = built.lineMessages;
    state.chatLineImages = built.lineImages;
    state.chatImages = built.images;
    state.chatMessageCount = built.messageCount;
    state.chatActivity = activityForMessages(state.chatMessages);
    noteActivityChange(previousActivity);
    const viewport = quiet
      ? nextViewport({
          previousOffset,
          previousLineCount: previousLines.length,
          newBelow: state.chatNewBelow,
          build: built,
          visibleLines: CHAT_VISIBLE_LINES,
          ...(newMessageID ? { newMessageID } : {}),
        })
      : initialViewport(built, CHAT_VISIBLE_LINES);
    state.chatOffset = viewport.offset;
    state.chatNewBelow = viewport.newBelow;
    if (chatFollowText) {
      followSentMessage(built);
      if (chatFollowText && !quiet) {
        // The provider has not echoed the send yet: wait at the end of the
        // transcript so the message can be followed into view when it lands.
        state.chatOffset = Math.max(
          0,
          state.chatLines.length - CHAT_VISIBLE_LINES,
        );
        state.chatNewBelow = false;
      }
    }
    state.chatFailure = undefined;
    state.chatLoading = false;
    markRequestSuccess();
    const changed =
      previousLines.length !== state.chatLines.length ||
      previousLines.some((line, index) => line !== state.chatLines[index]);
    if (quiet && bridge && state.screen === "chat") {
      if (
        changed ||
        previousOffset !== state.chatOffset ||
        previousActivity !== state.chatActivity ||
        paintedMenu !== menuSignature(menuEntries())
      ) {
        await updateChatView();
      }
      updatePhoneState();
      scheduleReplyPrefetch();
      return;
    }
    render();
    updatePhoneState();
    scheduleReplyPrefetch();
  } catch (error) {
    if (sequence !== chatLoadSequence || state.sessionRef !== ref) return;
    const failure = classifyFailure(error);
    markStreamUnreachable(failure);
    if (failure.kind === "not-found") {
      // A deleted session must not stay in Current, or Home loops back here.
      clearCurrentSession();
      showFailure(error, { returnScreen: "home" });
      return;
    }
    if (failure.kind === "auth" || state.chatMessages.length === 0) {
      showFailure(error, {
        returnScreen: state.returnScreen,
        retry: () =>
          openChat(
            ref,
            state.sessionTitle ?? "Session",
            state.returnScreen,
          ),
      });
      return;
    }
    state.chatFailure = failure;
    state.chatLoading = false;
    render();
    log(`Chat load failed: ${failure.kind} · ${failure.title}`);
  }
}

/**
 * Apply a burst of live updates as one state change and one paint. The batcher
 * guarantees this runs at most once per window, with the last update included.
 */
function applyLiveMessages(messages: Message[]): void {
  if (state.screen !== "chat") return;
  const relevant = compactChatMessages(
    messages.filter((message) => message.sessionRef === state.sessionRef),
  );
  if (relevant.length === 0) return;

  const previousIDs = new Set(state.chatMessages.map((message) => message.id));
  const newest = relevant.findLast((message) => !previousIDs.has(message.id));
  const newUserMessage = relevant.some(
    (message) => message.role === "user" && !previousIDs.has(message.id),
  );
  const previousLines = state.chatLines;
  const previousOffset = state.chatOffset;
  const previousActivity = state.chatActivity;
  state.chatMessages = mergeChatMessages(state.chatMessages, relevant);
  const built = buildChat(state.chatMessages);
  state.chatLines = built.lines;
  state.chatLineMessages = built.lineMessages;
  state.chatLineImages = built.lineImages;
  state.chatImages = built.images;
  state.chatMessageCount = built.messageCount;
  state.chatActivity = activityForMessages(state.chatMessages);
  noteActivityChange(previousActivity);
  const viewport = nextViewport({
    previousOffset,
    previousLineCount: previousLines.length,
    newBelow: state.chatNewBelow,
    build: built,
    visibleLines: CHAT_VISIBLE_LINES,
    ...(newest ? { newMessageID: newest.id } : {}),
  });
  state.chatOffset = viewport.offset;
  state.chatNewBelow = viewport.newBelow;
  if (newUserMessage) followSentMessage(built);
  const changed =
    previousLines.length !== state.chatLines.length ||
    previousLines.some((line, index) => line !== state.chatLines[index]);
  if (
    changed ||
    previousOffset !== state.chatOffset ||
    previousActivity !== state.chatActivity ||
    paintedMenu !== menuSignature(menuEntries())
  ) {
    void updateChatView();
  }
  updatePhoneState();
  scheduleReplyPrefetch();
}

function hasReadableContent(message: Message): boolean {
  return (
    readableChatText(message).length > 0 ||
    syntheticChatLines(message).length > 0 ||
    messageImageRefs(message).length > 0
  );
}

async function loadReadableMessages(ref: string): Promise<Message[]> {
  if (!client) return [];
  const collected: Message[] = [];
  let cursor: string | undefined;
  let latestAssistant: Message | undefined;
  for (
    let pageIndex = 0;
    pageIndex < READABLE_MAX_PAGES;
    pageIndex += 1
  ) {
    const page = await client.messages(ref, {
      limit: READABLE_PAGE_SIZE,
      order: "desc",
      ...(cursor ? { cursor } : {}),
    });
    let found = false;
    for (const message of page.data) {
      const display = hasReadableContent(message);
      if (display) found = true;
      if (!latestAssistant && message.role === "assistant") {
        latestAssistant = message;
      }
      // Keep display rows plus the newest assistant row for activity/error
      // state, but drop older tool-only rows so a long activity tail stays
      // small in memory.
      if (display || message === latestAssistant) collected.push(message);
    }
    if (found) break;
    if (!page.cursor.next) break;
    cursor = page.cursor.next;
  }
  return [...collected].reverse();
}

async function loadMessagesAfter(
  ref: string,
  after: string,
  includeLast: boolean,
): Promise<Message[]> {
  if (!client) return [];
  const page = await client.messages(ref, {
    limit: 50,
    order: "desc",
    after,
    ...(includeLast ? { includeLast: true } : {}),
  });
  return [...page.data].reverse();
}

function chatView(): {
  header: string;
  body: string;
  footer: string;
  image?: ChatImage;
} {
  const total = state.chatLines.length;
  const maxOffset = Math.max(0, total - CHAT_VISIBLE_LINES);
  const offset = Math.min(Math.max(0, state.chatOffset), maxOffset);
  state.chatOffset = offset;
  const visible = state.chatLines.slice(offset, offset + CHAT_VISIBLE_LINES);
  const first = total === 0 ? 0 : offset + 1;
  const last = Math.min(total, offset + CHAT_VISIBLE_LINES);
  const visibleLast = Math.min(total - 1, offset + CHAT_VISIBLE_LINES - 1);
  const firstMessage = state.chatLineMessages[offset];
  const lastMessage = state.chatLineMessages[visibleLast];
  const messageLabel =
    firstMessage === undefined || lastMessage === undefined || state.chatMessageCount === 0
      ? ""
      : firstMessage === lastMessage
        ? `M${firstMessage + 1}/${state.chatMessageCount}`
        : `M${firstMessage + 1}-${lastMessage + 1}/${state.chatMessageCount}`;
  const hint =
    total <= CHAT_VISIBLE_LINES
      ? "Swipe up/down · Back ×2"
      : offset >= maxOffset
        ? "Swipe up"
        : offset === 0
          ? "Swipe down"
          : "Swipe";
  const issue = providerIssue();
  const failedTurn = turnFailure();
  const hasFailure = Boolean(state.chatFailure || issue || failedTurn);
  // While a question is open the tap answers it. A failure is an affordance on
  // that screen (and a token here), never the tap destination.
  const actionHint =
    state.answerBusy || state.messageBusy
      ? "Sending…"
      : state.question
        ? "? Answer"
        : state.chatFailure || issue
          ? "Tap retry"
          : failedTurn
            ? "Tap for error"
            : "Tap reply";
  const stream = streamLabel();
  const base = [
    actionHint,
    `${first}-${last}/${total}`,
    messageLabel,
    state.chatActivity,
    speechState === "preparing"
      ? "Preparing audio"
      : speechState === "playing"
        ? `Reading ${speechPosition}/${speechTotal || "?"}`
        : "",
    state.question
      ? hasFailure
        ? "Failure ›"
        : ""
      : (issue ?? ""),
    state.question ? "" : (state.chatFailure?.short ?? ""),
    stream !== "Live" ? stream : "",
    state.chatNewBelow ? "New below" : "",
  ]
    .filter(Boolean)
    .join(" · ");
  // Keep the hint whole or drop it. A mid-word clamp reads as a broken UI.
  const withHint =
    base.length + 3 + hint.length <= 60 ? `${base} · ${hint}` : base;
  const footer = chatNotice
    ? clampLine(chatNotice, 60)
    : clampLine(withHint, 60);
  const image = chatOverlayImage(
    state.chatLines,
    state.chatLineImages,
    state.chatImages,
    offset,
    CHAT_VISIBLE_LINES,
  );
  return {
    header: sessionHeader({
      parentRef: state.sessionParentRef,
      project: state.sessionProject,
      title: state.sessionTitle ?? "Session",
    }),
    body: visible.join("\n"),
    footer,
    ...(image ? { image } : {}),
  };
}

async function fetchChatImage(image: ChatImage): Promise<Blob> {
  if (image.url.startsWith("data:image/")) {
    const response = await fetch(image.url);
    if (!response.ok) throw new Error("Image data could not be read.");
    return response.blob();
  }
  if (!client) throw new Error("Not connected.");
  if (image.url.startsWith("/api/v1/media/")) {
    return client.media(image.url);
  }
  if (/^https?:\/\//i.test(image.url)) {
    const providerID = sessionProviderID();
    if (providerID) return client.attachment(providerID, image.url);
    const response = await fetch(image.url);
    if (!response.ok) throw new Error(`Image returned HTTP ${response.status}.`);
    return response.blob();
  }
  if (state.sessionRef && state.sessionDirectory) {
    return client.sessionFile(state.sessionRef, image.url);
  }
  throw new Error("Image source unavailable.");
}

function transcriptImages(): ChatImage[] {
  return chatImageList(state.chatLineImages, state.chatImages);
}

function imageMessageNumber(image: ChatImage): number | undefined {
  const index = state.chatLineImages.indexOf(image.id);
  if (index < 0) return undefined;
  return (state.chatLineMessages[index] ?? 0) + 1;
}

function imageIdentity(image: ChatImage): string {
  const message = state.chatMessages.find(
    (entry) => entry.id === image.messageID,
  );
  const number = imageMessageNumber(image);
  const role = (image.role ?? message?.role ?? "assistant").toUpperCase();
  const time = image.createdAt ? timeLabel(image.createdAt) : "";
  const prefix = `${number !== undefined ? `M${number}` : "IMAGE"} · ${role} · `;
  const suffix = time ? ` · ${time}` : "";
  const name = clampMiddle(
    displayImageName(image.name),
    Math.max(4, 52 - prefix.length - suffix.length),
  );
  return `${prefix}${name}${suffix}`;
}

function imagePickerLabel(image: ChatImage): string {
  return imageIdentity(image);
}

/** One image opens straight away; several get a picker first. */
function openImages(from: "chat" | "reply"): void {
  const images = transcriptImages();
  if (images.length === 0) return;
  if (images.length === 1) {
    void openImage(images[0]!, from);
    return;
  }
  state.imagesReturnScreen = from;
  state.imagesCursor = 0;
  state.screen = "images";
  render();
}

function openImageAt(index: number): void {
  const image = transcriptImages()[index];
  if (!image) return;
  state.imagesCursor = index;
  void openImage(image, "images");
}

async function openImage(image: ChatImage, returnScreen: Screen): Promise<void> {
  state.screen = "image";
  state.imageCurrent = image;
  state.imageReturnScreen = returnScreen;
  state.imageTiles = [];
  state.imageLoading = true;
  state.imageError = undefined;
  state.imageFit = "fit";
  state.imagePan = 0;
  state.imageMaxPan = 0;
  state.imageHeight = 0;
  state.imageCanFitWidth = false;
  imageFitTiles = undefined;
  imagePlane = undefined;
  imageBlob = undefined;
  imageLayoutKey = "";
  imagePaintedVersion = -1;
  imageViewSequence += 1;
  const sequence = ++imageSequence;
  imagePaintVersion += 1;
  render();

  try {
    const blob = await fetchChatImage(image);
    if (sequence !== imageSequence) return;
    const analysis = await analyzePhoto(blob);
    if (
      sequence !== imageSequence ||
      state.screen !== "image" ||
      state.imageCurrent?.id !== image.id
    ) {
      return;
    }
    imageBlob = blob;
    imageFitTiles = analysis.tiles;
    state.imageTiles = analysis.tiles;
    state.imageHeight = analysis.fitWidth.height;
    state.imageMaxPan = analysis.fitWidth.maxPan;
    state.imageCanFitWidth = analysis.fitWidth.pannable;
    state.imageLoading = false;
    imagePaintVersion += 1;
    render();
  } catch (error) {
    if (sequence !== imageSequence) return;
    state.imageLoading = false;
    state.imageError = failureMessage(error);
    imagePaintVersion += 1;
    render();
    log(`Image failed: ${failureMessage(error)}`);
  }
}

function closeImage(): void {
  imageSequence += 1;
  imageViewSequence += 1;
  const target = state.imageReturnScreen;
  state.imageCurrent = undefined;
  state.imageTiles = [];
  state.imageLoading = false;
  state.imageError = undefined;
  state.imageFit = "fit";
  state.imagePan = 0;
  state.imageMaxPan = 0;
  state.imageHeight = 0;
  state.imageCanFitWidth = false;
  imageFitTiles = undefined;
  imagePlane = undefined;
  imageBlob = undefined;
  imageLayoutKey = "";
  imagePaintedVersion = -1;
  imagePaintVersion += 1;
  state.screen = target;
  render();
}

async function ensureImagePlane(image: ChatImage): Promise<FitWidthPlane> {
  if (imagePlane?.url === image.url) return imagePlane.plane;
  if (!imageBlob) throw new Error("The image is no longer open.");
  const plane = await photoFitWidthPlane(imageBlob);
  imagePlane = { url: image.url, plane };
  return plane;
}

function imageViewIsCurrent(
  image: ChatImage,
  request: number,
  fit: "fit" | "width",
  pan: number,
): boolean {
  return (
    request === imageViewSequence &&
    state.screen === "image" &&
    state.imageCurrent?.id === image.id &&
    !state.imageLoading &&
    !state.imageError &&
    state.imageFit === fit &&
    state.imagePan === pan
  );
}

function chooseImageView(image: ChatImage): void {
  if (state.screen !== "image" || state.imageLoading || state.imageError) return;
  const request = ++imageViewSequence;
  const fit = state.imageFit;
  const pan = state.imagePan;
  if (fit === "fit") {
    if (imageFitTiles) {
      state.imageTiles = imageFitTiles;
      imagePaintVersion += 1;
    }
    render();
    return;
  }
  const tileKey = `${image.url}:${pan}`;
  const cached = imageWidthTileCache.get(tileKey);
  if (cached) {
    state.imageTiles = cached;
    imagePaintVersion += 1;
    render();
    return;
  }
  render();
  void (async () => {
    try {
      const plane = await ensureImagePlane(image);
      const tiles = await fitWidthTiles(plane, pan);
      if (!imageViewIsCurrent(image, request, "width", pan)) return;
      if (imageWidthTileCache.size >= 12) {
        const oldest = imageWidthTileCache.keys().next().value;
        if (oldest) imageWidthTileCache.delete(oldest);
      }
      imageWidthTileCache.set(tileKey, tiles);
      state.imageTiles = tiles;
      imagePaintVersion += 1;
      render();
    } catch (error) {
      if (!imageViewIsCurrent(image, request, "width", pan)) return;
      state.imageFit = "fit";
      state.imagePan = 0;
      if (imageFitTiles) state.imageTiles = imageFitTiles;
      imagePaintVersion += 1;
      setPhoneStatus(`Could not fit width: ${failureMessage(error)}`, true);
      render();
      log(`Fit width failed: ${failureMessage(error)}`);
    }
  })();
}

function toggleImageFit(): void {
  const image = state.imageCurrent;
  if (
    !image ||
    state.screen !== "image" ||
    state.imageLoading ||
    state.imageError ||
    !state.imageCanFitWidth
  ) {
    return;
  }
  state.imageFit = state.imageFit === "fit" ? "width" : "fit";
  state.imagePan = 0;
  chooseImageView(image);
}

function panImage(direction: -1 | 1): void {
  const image = state.imageCurrent;
  if (
    !image ||
    state.screen !== "image" ||
    state.imageLoading ||
    state.imageError ||
    state.imageFit !== "width" ||
    !state.imageCanFitWidth
  ) {
    return;
  }
  const next = clampFitWidthPan(
    state.imagePan + direction * FIT_WIDTH_PAN_STEP,
    state.imageMaxPan,
  );
  if (next === state.imagePan) return;
  state.imagePan = next;
  chooseImageView(image);
}

function queueImageViewPaint(version: number): void {
  imageQueue = imageQueue
    .then(() => paintImageView(version))
    .catch((error) => log(`Image viewer paint failed: ${failureMessage(error)}`));
}

async function paintImageView(version: number): Promise<void> {
  if (!bridge || version !== imagePaintVersion) return;
  const image = state.imageCurrent;
  const tiles = state.imageTiles;
  if (
    state.screen !== "image" ||
    !image ||
    state.imageLoading ||
    state.imageError ||
    tiles.length === 0
  ) {
    return;
  }
  const layoutKey = `${image.id}|${menuSignature(menuEntries())}`;
  if (imageLayoutKey !== layoutKey) {
    await showPage(photoPage());
    if (version !== imagePaintVersion) return;
    if (
      state.screen !== "image" ||
      state.imageCurrent?.id !== image.id ||
      state.imageLoading ||
      state.imageError
    ) {
      return;
    }
    imageLayoutKey = layoutKey;
  }
  for (let index = 0; index < 4; index += 1) {
    if (
      version !== imagePaintVersion ||
      state.screen !== "image" ||
      state.imageCurrent?.id !== image.id ||
      state.imageLoading ||
      state.imageError
    ) {
      return;
    }
    const result = await bridge.updateImageRawData(
      new ImageRawDataUpdate({
        containerID: 2 + index,
        containerName: `tile-${index}`,
        imageData: tiles[index]!,
      }),
    );
    if (result !== ImageRawDataUpdateResult.success) {
      log(`Image tile ${index}: ${result}`);
    }
  }
  if (version === imagePaintVersion) imagePaintedVersion = version;
  syncPreviewImage();
}

function cacheChatImageTiles(image: ChatImage, tiles: Uint8Array[]): void {
  if (chatImageCache.size >= 8) {
    const oldest = chatImageCache.keys().next().value;
    if (oldest) chatImageCache.delete(oldest);
  }
  chatImageCache.set(image.url, tiles);
}

function releasePreviewImage(): void {
  for (const url of previewImageURLs) URL.revokeObjectURL(url);
  previewImageURLs = [];
  previewImageTiles = undefined;
}

function releasePreviewPhoto(): void {
  for (const url of previewPhotoURLs) URL.revokeObjectURL(url);
  previewPhotoURLs = [];
  previewPhotoTiles = undefined;
}

function syncPreviewImage(): void {
  const chatActive =
    state.screen === "chat" &&
    chatImageCurrent !== undefined &&
    chatImagePhase !== "none";
  if (!chatActive) {
    glassesPreviewImage.hidden = true;
    glassesPreviewImageTop.hidden = true;
    glassesPreviewImageBottom.hidden = true;
    releasePreviewImage();
  } else {
    glassesPreviewImage.hidden = false;
    if (chatImagePhase === "ready" && chatImageTiles) {
      if (previewImageTiles !== chatImageTiles) {
        releasePreviewImage();
        previewImageURLs = chatImageTiles.map((tile) =>
          URL.createObjectURL(
            new Blob([tile as unknown as BlobPart], { type: "image/png" }),
          ),
        );
        previewImageTiles = chatImageTiles;
      }
      glassesPreviewImageLabel.hidden = true;
      glassesPreviewImageTop.src = previewImageURLs[0] ?? "";
      glassesPreviewImageBottom.src = previewImageURLs[1] ?? "";
      glassesPreviewImageTop.hidden = false;
      glassesPreviewImageBottom.hidden = false;
    } else {
      glassesPreviewImageTop.hidden = true;
      glassesPreviewImageBottom.hidden = true;
      glassesPreviewImageLabel.hidden = false;
      glassesPreviewImageLabel.textContent =
        chatImagePhase === "error" ? "Image unavailable" : "Loading image…";
    }
  }

  const imageActive =
    state.screen === "image" &&
    state.imageCurrent !== undefined &&
    (state.imageLoading ||
      state.imageError !== undefined ||
      state.imageTiles.length === 4);
  if (!imageActive) {
    glassesPreviewPhoto.hidden = true;
    glassesPreviewPhotoLabel.hidden = true;
    glassesPreviewPhotoImgs.forEach((img) => {
      img.hidden = true;
      img.removeAttribute("src");
    });
    releasePreviewPhoto();
    return;
  }
  glassesPreviewPhoto.hidden = false;
  const ready =
    !state.imageLoading &&
    state.imageError === undefined &&
    state.imageTiles.length === 4;
  if (ready) {
    if (previewPhotoTiles !== state.imageTiles) {
      releasePreviewPhoto();
      previewPhotoURLs = state.imageTiles.map((tile) =>
        URL.createObjectURL(
          new Blob([tile as unknown as BlobPart], { type: "image/png" }),
        ),
      );
      previewPhotoTiles = state.imageTiles;
    }
    glassesPreviewPhotoLabel.hidden = true;
    glassesPreviewPhotoImgs.forEach((img, index) => {
      img.src = previewPhotoURLs[index] ?? "";
      img.hidden = false;
    });
  } else {
    glassesPreviewPhotoImgs.forEach((img) => {
      img.hidden = true;
      img.removeAttribute("src");
    });
    glassesPreviewPhotoLabel.hidden = false;
    glassesPreviewPhotoLabel.textContent = state.imageError
      ? "Image unavailable"
      : "Loading image…";
  }
}

function endChatImageOverlay(): void {
  chatImageSequence += 1;
  chatImageCurrent = undefined;
  chatImagePhase = "none";
  chatImageTiles = undefined;
}

async function pushChatImageTiles(
  tiles: Uint8Array[],
  sequence: number,
): Promise<void> {
  if (!bridge) return;
  const containers = [
    { id: CHAT_IMAGE_TOP_ID, name: "image-top" },
    { id: CHAT_IMAGE_BOTTOM_ID, name: "image-bottom" },
  ];
  for (let index = 0; index < tiles.length; index += 1) {
    if (
      sequence !== chatImageSequence ||
      state.screen !== "chat" ||
      !chatImageCurrent
    ) {
      return;
    }
    const container = containers[index];
    if (!container) return;
    const result = await bridge.updateImageRawData(
      new ImageRawDataUpdate({
        containerID: container.id,
        containerName: container.name,
        imageData: tiles[index]!,
      }),
    );
    if (result !== ImageRawDataUpdateResult.success) {
      log(`Chat image tile ${index}: ${result}`);
    }
  }
  syncPreviewImage();
}

function paintChatImagePage(
  view: ReturnType<typeof chatView>,
  image: ChatImage,
  sequence: number,
  status?: string,
): void {
  const page = chatImageOverlayPage({
    header: view.header,
    body: view.body,
    footer: view.footer,
    ...(status !== undefined ? { status } : {}),
  });
  setPreview(view.header, view.body, view.footer);
  syncPreviewImage();
  void showPage(page)
    .then(() => {
      if (
        status !== undefined ||
        sequence !== chatImageSequence ||
        state.screen !== "chat" ||
        chatImageCurrent?.id !== image.id ||
        !chatImageTiles
      ) {
        return;
      }
      return pushChatImageTiles(chatImageTiles, sequence);
    })
    .catch((error) => log(`Chat image paint failed: ${errorMessage(error)}`));
}

async function loadChatImage(
  image: ChatImage,
  sequence: number,
): Promise<void> {
  try {
    const blob = await fetchChatImage(image);
    const tiles = await photoOverlay(blob);
    if (
      sequence !== chatImageSequence ||
      state.screen !== "chat" ||
      chatImageCurrent?.id !== image.id
    ) {
      return;
    }
    cacheChatImageTiles(image, tiles);
    chatImageTiles = tiles;
    chatImagePhase = "ready";
    const view = chatView();
    if (view.image?.id === image.id) {
      paintChatImagePage(view, image, sequence);
    } else {
      render();
    }
  } catch (error) {
    if (
      sequence !== chatImageSequence ||
      state.screen !== "chat" ||
      chatImageCurrent?.id !== image.id
    ) {
      return;
    }
    chatImagePhase = "error";
    chatImageTiles = undefined;
    const view = chatView();
    paintChatImagePage(view, image, sequence, "Image unavailable");
    log(`Chat image failed: ${errorMessage(error)}`);
  }
}

function startChatImage(
  view: ReturnType<typeof chatView>,
  image: ChatImage,
): void {
  const sequence = ++chatImageSequence;
  chatImageCurrent = image;
  const cached = chatImageCache.get(image.url);
  if (cached) {
    chatImageTiles = cached;
    chatImagePhase = "ready";
    paintChatImagePage(view, image, sequence);
    return;
  }
  chatImageTiles = undefined;
  chatImagePhase = "loading";
  paintChatImagePage(view, image, sequence, "Loading image…");
  void loadChatImage(image, sequence);
}

async function updateChatView(): Promise<void> {
  if (!bridge) return;
  if (
    paintedScreen !== "chat" ||
    paintedMenu !== menuSignature(menuEntries())
  ) {
    // The glass holds another page, or the menu changed with the turn state
    // (Stop appears/leaves). Container upgrades cannot redeclare a menu.
    render();
    return;
  }
  if (chatUpdateInFlight) {
    chatUpdateQueued = true;
    return;
  }
  const nextImage = chatView().image;
  if ((nextImage?.id ?? undefined) !== chatImageCurrent?.id) {
    // The visible window crossed an image line: rebuilding swaps the layout.
    render();
    return;
  }
  chatUpdateInFlight = true;
  try {
    const view = chatView();
    const previewChanged = setPreview(view.header, view.body, view.footer);
    syncPreviewImage();
    if (!previewChanged) return;
    // Streaming changes the body far more often than the footer. Writing only
    // the container that changed halves the BLE traffic of a live turn.
    if (view.body !== lastChatBody) {
      await bridge.textContainerUpgrade(
        new TextContainerUpgrade({
          containerID: 2,
          containerName: "body",
          content: view.body,
        }),
      );
      lastChatBody = view.body;
    }
    if (view.footer !== lastChatFooter) {
      await bridge.textContainerUpgrade(
        new TextContainerUpgrade({
          containerID: 3,
          containerName: "footer",
          content: view.footer,
        }),
      );
      lastChatFooter = view.footer;
    }
  } catch (error) {
    log(`Chat view update failed: ${errorMessage(error)}`);
  } finally {
    chatUpdateInFlight = false;
    if (chatUpdateQueued) {
      chatUpdateQueued = false;
      void updateChatView();
    }
  }
}

function moveChatLine(delta: number): void {
  if (state.screen !== "chat") return;
  const maxOffset = Math.max(0, state.chatLines.length - CHAT_VISIBLE_LINES);
  const next = Math.min(maxOffset, Math.max(0, state.chatOffset + delta));
  if (next >= maxOffset) state.chatNewBelow = false;
  if (next === state.chatOffset) return;
  state.chatOffset = next;
  void updateChatView();
}

function scrollChat(direction: -1 | 1): void {
  const now = Date.now();
  chatScrollBurst =
    now - lastChatScrollAt <= CHAT_SCROLL_BURST_MS
      ? Math.min(chatScrollBurst + 1, 5)
      : 0;
  lastChatScrollAt = now;
  // Require several rapid swipes before accelerating. Deliberate reading
  // stays line-by-line; the fastest step is eight lines, not a full page.
  moveChatLine(direction * chatScrollStep(chatScrollBurst));
}

function scheduleReplyPrefetch(): void {
  if (!client || !state.sessionRef || state.screen !== "chat") return;
  // Nobody is looking at the glass: opening replies fetches fresh options.
  if (!deviceAwake(device, deviceKnown)) return;
  if (state.chatLoading || state.chatMessageCount === 0) return;
  if (/working|running/i.test(state.chatActivity)) return;
  const ref = state.sessionRef;
  const key = `${ref}:${state.chatMessageCount}:${state.chatMessages.at(-1)?.id ?? ""}`;
  if (replyPrefetchKey === key) return;
  if (replyPrefetchTimer) clearTimeout(replyPrefetchTimer);
  replyPrefetchTimer = setTimeout(() => {
    replyPrefetchTimer = undefined;
    if (!client || state.sessionRef !== ref || state.screen !== "chat") return;
    if (replyPrefetchKey === key) return;
    replyPrefetchKey = key;
    void client.replyOptions(ref, "reply", "g2").catch(() => undefined);
  }, 2_000);
}

async function openReply(): Promise<void> {
  if (!client || !state.sessionRef) return;
  if (replyPrefetchTimer) {
    clearTimeout(replyPrefetchTimer);
    replyPrefetchTimer = undefined;
  }
  const sessionRef = state.sessionRef;
  const request = ++replyRequest;
  state.replyReturnScreen = "chat";
  state.replyPage = 0;
  // Offer voice immediately, before the suggestions arrive: the endpoint state
  // is cached from the previous reply screen, so the first row never waits on
  // the hub.
  state.replyOptions = voiceAvailable ? [VOICE_REPLY_OPTION] : [];
  state.replyLoading = true;
  state.notice = undefined;
  state.screen = "reply";
  render();

  try {
    const [options, settings] = await Promise.all([
      client.replyOptions(sessionRef, "reply", "g2"),
      client.assistantSettings().catch(() => undefined),
    ]);
    if (request !== replyRequest) return;
    if (state.sessionRef !== sessionRef || state.screen !== "reply") {
      state.replyLoading = false;
      return;
    }
    voiceAvailable = transcriptionConfigured(settings);
    replyAvailable = replyModelConfigured(settings);
    speechAvailable =
      speechConfigured(settings) && typeof Audio !== "undefined";
    state.replyOptions = withVoiceOption(options.data, voiceAvailable);
    state.replyLoading = false;
    clearFailure();
    markRequestSuccess();
    // A running or finished turn still gets suggestions: the reply screen is
    // never replaced by a "no reply needed" notice.
    if (options.state === "wait" || options.state === "done") {
      state.sessionStatus = options.state === "wait" ? "running" : "idle";
    }
    state.notice = undefined;
    render();
  } catch (error) {
    if (request !== replyRequest || state.sessionRef !== sessionRef) return;
    state.replyLoading = false;
    if (state.screen === "reply") {
      showFailure(error, {
        returnScreen: state.replyReturnScreen,
        retry: () => openReply(),
      });
    }
    log(`Reply options failed: ${failureMessage(error)}`);
  }
}

function replyView(): {
  items: string[];
  options: ReplyOption[];
  page: number;
  pages: number;
  hasPrevious: boolean;
  hasNext: boolean;
  suggested: boolean;
} {
  const voice = state.replyOptions.find((option) => option.action === "voice");
  // Typing is always the phone surface; the reply list does not hand off to it.
  const ordered = orderReplyOptions(
    state.replyOptions.filter(
      (option) => option.action !== "voice" && option.action !== "phone",
    ),
  );
  const page = pageChoices(ordered, state.replyPage, 3);
  // Voice is a method, not a suggestion: first row of the first page, where
  // the shortcut matters. Later pages show their full set of suggestions.
  const options =
    voice && page.page === 0 ? [voice, ...page.items] : page.items;
  const items = options.map((option) => option.label);
  const hasPrevious = page.page > 0;
  const hasNext = page.page < page.pages - 1;
  if (hasPrevious) items.unshift("← Previous choices");
  if (hasNext) items.push("More choices →");
  return {
    items,
    options,
    page: page.page,
    pages: page.pages,
    hasPrevious,
    hasNext,
    suggested: page.items.some((option) => option.source === "model"),
  };
}

async function performReply(index: number): Promise<void> {
  const view = replyView();
  let optionIndex = index;
  if (view.hasPrevious) {
    if (index === 0) {
      state.replyPage = Math.max(0, view.page - 1);
      render();
      return;
    }
    optionIndex -= 1;
  }
  if (optionIndex >= view.options.length) {
    if (view.hasNext) {
      state.replyPage = view.page + 1;
      render();
    }
    return;
  }
  const option = view.options[optionIndex];
  if (!option) return;
  if (option.text.trim().length > 0 && textOverflows(option.text)) {
    openReplyReview(option);
    return;
  }
  await executeReply(option);
}

async function startVoice(): Promise<void> {
  if (!client || !bridge || voiceActive || voiceBusy) return;
  const origin = state.screen;
  // A retry from the VOICE failure screen keeps the original destination.
  if (origin !== "voice") {
    state.voiceReturnScreen =
      origin === "answer" || origin === "reply" || origin === "batch"
        ? origin
        : "chat";
    if (origin !== "batch") {
      state.voicePurpose = "reply";
      state.voiceQuestionId = undefined;
    }
  }
  voiceBusy = true;
  const settings = await client.assistantSettings().catch(() => undefined);
  if (!transcriptionConfigured(settings)) {
    voiceAvailable = false;
    voiceBusy = false;
    state.screen = state.voiceReturnScreen;
    state.voiceReturnScreen = "chat";
    state.voicePurpose = "reply";
    state.voiceQuestionId = undefined;
    setPhoneStatus("Voice transcription is not configured.", true);
    render();
    return;
  }
  voiceAvailable = true;

  // Paint the voice screen *before* opening the microphone. Opening audio and
  // then rebuilding the page container can tear the host capture session down
  // again, which leaves the screen saying "Listening" with no audio arriving.
  voiceActive = true;
  voiceBusy = true;
  voiceChunks = [];
  voiceBytes = 0;
  voiceFrames = 0;
  voiceStartedAt = performance.now();
  voicePhase = "listening";
  voiceCaption = "";
  voiceDetail = "";
  voiceHeard = "";
  state.screen = "voice";
  voiceTapGuardUntil = performance.now() + VOICE_TAP_GUARD_MS;
  setPhoneStatus("Listening… tap the glasses to stop.");
  const view = voiceView();
  if (setPreview(view.header, view.body, view.footer)) {
    // Await the paint: the host should own a settled page before capture opens.
    paintedScreen = "voice";
    await showPage(textPage(view.body, view.footer, view.header));
  }

  // Start the capture budget with the screen, so a host that never answers
  // audioControl still ends the session instead of hanging on "Listening".
  voiceTimer = setTimeout(() => void stopVoice(), MAX_VOICE_MS);

  try {
    const opened = await bridge.audioControl(true, AudioInputSource.Glasses);
    if (!opened) throw new Error("The glasses microphone is not available.");
  } catch (error) {
    if (voiceTimer) {
      clearTimeout(voiceTimer);
      voiceTimer = undefined;
    }
    voiceActive = false;
    voiceBusy = false;
    voicePhase = "failed";
    voiceDetail = captureSummary();
    voiceCaption = errorMessage(error);
    voiceTapGuardUntil = performance.now() + VOICE_TAP_GUARD_MS;
    setPhoneStatus(`Voice start failed: ${voiceCaption}`, true);
    log(`Voice start failed: ${voiceCaption}`);
    render();
  }
}

async function stopVoice(): Promise<void> {
  if (!voiceActive) return;
  voiceActive = false;
  if (voiceTimer) {
    clearTimeout(voiceTimer);
    voiceTimer = undefined;
  }
  const chunks = voiceChunks;
  const bytes = voiceBytes;
  const frames = voiceFrames;
  const captured = captureSummary();
  voiceChunks = [];
  voiceBytes = 0;
  voiceFrames = 0;

  // Show the hand-off before awaiting the host: closing the microphone can echo
  // a glass event, and the screen must not look idle while the hub works.
  voicePhase = "transcribing";
  voiceCaption = "Transcribing…";
  voiceDetail = "";
  setPhoneStatus("Transcribing…");
  render();

  try {
    await bridge?.audioControl(false);
  } catch {
    // The microphone may already be closed.
  }

  if (bytes === 0 || chunks.length === 0) {
    voiceBusy = false;
    voicePhase = "failed";
    voiceCaption = "No audio captured.";
    voiceDetail = "";
    voiceTapGuardUntil = performance.now() + VOICE_TAP_GUARD_MS;
    setPhoneStatus("No audio captured. Try again.", true);
    log(`Voice capture empty: ${frames} frames · ${captured}`);
    showVoiceOutcome();
    return;
  }

  try {
    const wav = pcmChunksToWav(chunks);
    const result = await client!.transcribe(
      new Blob([wav], { type: "audio/wav" }),
      { signal: AbortSignal.timeout(30_000) },
    );
    const text = result.text.trim();
    if (!text) {
      voiceBusy = false;
      voicePhase = "failed";
      voiceCaption = "No speech detected.";
      voiceDetail = "";
      voiceTapGuardUntil = performance.now() + VOICE_TAP_GUARD_MS;
      setPhoneStatus("No speech detected. Try again.", true);
      showVoiceOutcome();
      return;
    }
    const batchVoice = state.voicePurpose === "batch";
    if (!batchVoice) {
      phoneText.value = text;
      syncPhoneSession();
    }
    voicePhase = "done";
    voiceCaption = "Transcript ready.";
    voiceDetail = captured;
    voiceHeard = text;
    setPhoneStatus(
      batchVoice
        ? "Transcript ready. Save it as this answer on the glasses."
        : "Transcript ready. Send from the glasses or the phone.",
    );
  } catch (error) {
    voicePhase = "failed";
    voiceCaption = "Transcription failed.";
    voiceDetail = failureMessage(error);
    setPhoneStatus(failureMessage(error), true);
    log(`Voice transcription failed: ${failureMessage(error)}`);
  } finally {
    voiceBusy = false;
  }
  voiceTapGuardUntil = performance.now() + VOICE_TAP_GUARD_MS;
  showVoiceOutcome();
}

/** Reclaim the voice screen for the outcome, whatever moved the screen since. */
function showVoiceOutcome(): void {
  state.screen = "voice";
  render();
}

async function cancelVoice(): Promise<void> {
  if (!voiceActive) return;
  voiceActive = false;
  voiceBusy = false;
  if (voiceTimer) {
    clearTimeout(voiceTimer);
    voiceTimer = undefined;
  }
  voiceChunks = [];
  voiceBytes = 0;
  voiceFrames = 0;
  try {
    await bridge?.audioControl(false);
  } catch {
    // The microphone may already be closed.
  }
  closeVoice();
  setPhoneStatus("Voice cancelled.");
  render();
}

/** Capture size and duration, for the phone log rather than the glass. */
function captureSummary(): string {
  if (!voiceStartedAt) return "0.0 s";
  const seconds = (performance.now() - voiceStartedAt) / 1000;
  return `${voiceBytes >= 1024 ? `${Math.round(voiceBytes / 1024)} kB` : `${voiceBytes} B`} · ${seconds.toFixed(1)} s`;
}

function voiceView(): VoiceScreen {
  return voiceScreen({
    phase: voicePhase,
    detail: voiceDetail,
    caption: voiceCaption,
    heard: voiceHeard,
    batch: state.voicePurpose === "batch",
  });
}

/**
 * The result screen is a marker list: `Send`, plus `Back` for a batch. The
 * transcript is already in the phone composer, so editing happens there without
 * a glass handoff row. Selecting goes by the visible marker.
 */
function chooseVoiceRow(index: number): void {
  if (voicePhase !== "done" || voiceBusy) return;
  if (index <= 0) void sendVoiceTranscript();
  else if (state.voicePurpose === "batch") closeVoice();
}

function voiceInputHandler(input: GlassInput | undefined): void {
  // The tap that opened or closed the previous screen arrives a beat late and
  // must not act on this one.
  if (performance.now() < voiceTapGuardUntil) return;

  if (input?.type === "list-click") {
    chooseVoiceRow(input.index);
    return;
  }
  if (input?.type === "scroll" || input?.type === "list-scroll") {
    // Only the result is a marker list. Listening and transcribing are text
    // pages, so a swipe has nothing to select there.
    if (voicePhase !== "done" || voiceBusy) return;
    if (input.type === "list-scroll" && typeof input.index === "number") {
      setMirrorCursor(input.index);
    } else {
      moveMirror(input.direction);
    }
    return;
  }
  if (input?.type === "back") {
    if (voiceActive) void cancelVoice();
    else if (!voiceBusy) closeVoice();
    return;
  }
  if (input?.type !== "text-click") return;
  if (voiceActive) {
    void stopVoice();
    return;
  }
  if (voiceBusy) return;
  if (voicePhase === "failed") {
    void startVoice();
    return;
  }
  if (voicePhase === "done") {
    chooseVoiceRow(Math.min(Math.max(previewCursor, 0), 1));
    return;
  }
  closeVoice();
}

function closeVoice(): void {
  const target = state.voiceReturnScreen;
  state.voiceReturnScreen = "chat";
  state.voicePurpose = "reply";
  state.voiceQuestionId = undefined;
  state.screen = target;
  render();
}

async function sendVoiceTranscript(): Promise<void> {
  const text = voiceHeard.trim();
  if (!text || !client || !state.sessionRef || state.messageBusy) return;
  if (state.voicePurpose === "batch") {
    const id = state.voiceQuestionId ?? batchQuestion()?.id;
    if (!state.question || !id) return;
    // A batch transcript is one answer, not a reply to the session.
    state.batchAnswers[id] = { text };
    state.voicePurpose = "reply";
    state.voiceQuestionId = undefined;
    state.voiceReturnScreen = "chat";
    phoneText.value = "";
    syncPhoneSession();
    setPhoneStatus("Answer saved.");
    advanceBatch();
    return;
  }
  phoneText.value = "";
  syncPhoneSession();
  state.voiceReturnScreen = "chat";
  await executeReply({
    id: "voice-send",
    label: "Send",
    text,
    source: "canned",
    action: "send",
  });
}

async function executeReply(option: ReplyOption): Promise<void> {
  if (!client || !state.sessionRef) return;
  if (state.messageBusy) return;
  const ref = state.sessionRef;
  try {
    if (option.action === "interrupt") {
      await client.interrupt(ref);
      state.screen = "chat";
      render();
      await loadChat(false);
      return;
    }
    if (option.action === "choices") {
      const choices = await client.replyOptions(ref, "choices", "g2");
      if (choices.data.length === 0) {
        state.screen = "chat";
        state.notice = "No numbered choices found in the latest reply.";
        render();
        return;
      }
      state.choiceOptions = choices.data;
      state.choicePage = 0;
      state.screen = "choices";
      render();
      return;
    }
    if (option.action === "voice") {
      await startVoice();
      return;
    }
    if (option.text) {
      const text = option.text;
      state.messageBusy = true;
      render();
      try {
        const idempotencyKey = messageKeyFor(text);
        // While a question is pending, carry its revision so the hub can
        // validate the reply and map it onto a provider-native form instead of
        // queueing an undelivered prompt. Ordinary replies stay plain text.
        const pending =
          state.sessionRef === ref && state.question
            ? buildAnswerMetadata(state.question)
            : undefined;
        // A voice reply is a free-form answer when a question is pending.
        const answer =
          pending && option.id === "voice-send"
            ? { ...pending, source: "voice" as const }
            : pending;
        const payload: SendInput = {
          text,
          ...(answer ? { answer } : {}),
        };
        trackPendingSend(payload, idempotencyKey);
        await client.sendMessage(
          ref,
          payload,
          { idempotencyKey, signal: sendSignal() },
        );
        clearPendingSend(idempotencyKey);
        if (state.sessionRef !== ref) return;
        chatFollowText = text.replace(/\s+/g, " ").trim();
        // A plain reply may or may not settle the pending question. Keep the
        // marker until the provider says what happened; the refresh decides.
        state.screen = "chat";
        state.notice = "Reply sent.";
        scheduleQuestionRefresh(ref, { force: true });
        updatePhoneQuestion();
        // Paint the chat before awaiting the reload. A concurrent event refresh
        // can supersede loadChat, and the glass must not stay on the voice page.
        render();
        await loadChat(false);
        state.messageKey = undefined;
        state.messageKeyText = undefined;
      } catch (error) {
        showFailure(error, {
          returnScreen: state.replyReturnScreen,
          retry: () => executeReply(option),
        });
        log(`Reply failed: ${failureMessage(error)}`);
      } finally {
        state.messageBusy = false;
      }
    }
  } catch (error) {
    showFailure(error, {
      returnScreen: state.replyReturnScreen,
      retry: () => executeReply(option),
    });
    log(`Reply failed: ${failureMessage(error)}`);
  }
}

function choiceView(): {
  items: string[];
  options: ReplyOption[];
  hasPrevious: boolean;
  hasNext: boolean;
  suggested: boolean;
} {
  const page = pageChoices(state.choiceOptions, state.choicePage, 3);
  const items = page.items.map((option) => option.label);
  const hasPrevious = page.page > 0;
  const hasNext = page.page < page.pages - 1;
  if (hasPrevious) items.unshift("← Previous choices");
  if (hasNext) items.push("More choices →");
  return {
    items,
    options: page.items,
    hasPrevious,
    hasNext,
    suggested: page.items.some((option) => option.source === "model"),
  };
}

async function performChoice(index: number): Promise<void> {
  const view = choiceView();
  let optionIndex = index;
  if (view.hasPrevious) {
    if (index === 0) {
      state.choicePage = Math.max(0, state.choicePage - 1);
      render();
      return;
    }
    optionIndex -= 1;
  }
  if (optionIndex >= view.options.length) {
    if (view.hasNext) {
      state.choicePage += 1;
      render();
    }
    return;
  }
  const option = view.options[optionIndex];
  if (!option || !client || !state.sessionRef || state.messageBusy) return;
  const text = option.text;
  state.messageBusy = true;
  render();
  try {
    const idempotencyKey = messageKeyFor(text);
    const payload: SendInput = { text };
    trackPendingSend(payload, idempotencyKey);
    await client.sendMessage(
      state.sessionRef,
      payload,
      { idempotencyKey, signal: sendSignal() },
    );
    clearPendingSend(idempotencyKey);
    state.question = undefined;
    rememberQuestionSummary(state.sessionRef, null);
    updatePhoneQuestion();
    state.screen = "chat";
    state.notice = "Choice sent.";
    await loadChat(false);
    state.messageKey = undefined;
    state.messageKeyText = undefined;
  } catch (error) {
    showFailure(error, {
      returnScreen: "choices",
      retry: () => performChoice(index),
    });
    log(`Choice send failed: ${failureMessage(error)}`);
  } finally {
    state.messageBusy = false;
  }
}

function handleMenuAction(itemID: number): void {
  if (itemID === MENU_ID.stop) openInterruptConfirm();
  else if (itemID === MENU_ID.bottom) scrollChatToBottom();
  else if (itemID === MENU_ID.dismiss) void dismissCurrentError();
  else if (itemID === MENU_ID.images) {
    if (state.screen === "chat") openImages("chat");
    else if (state.screen === "reply") openImages("reply");
  } else if (itemID === MENU_ID.fitImage) {
    if (state.screen === "image") toggleImageFit();
  } else if (itemID === MENU_ID.read) {
    if (speechState === "idle") void startReading();
    else stopReading();
  } else if (itemID === MENU_ID.retry) {
    retryReading();
  } else if (itemID === MENU_ID.reload) {
    reloadApp();
  }
}

function currentErrorAttention(): Attention | undefined {
  if (!state.sessionRef) return undefined;
  return state.attention.find(
    (item) => item.type === "error" && item.sessionRef === state.sessionRef,
  );
}

async function dismissCurrentError(): Promise<void> {
  const item = currentErrorAttention();
  if (!client || !item) return;
  try {
    await client.actOnAttention(item.id, "dismiss", {});
    await refreshInbox();
    setPhoneStatus("Failure dismissed.");
  } catch (error) {
    showFailure(error, {
      returnScreen: state.screen,
      retry: () => dismissCurrentError(),
    });
    log(`Dismiss failed: ${failureMessage(error)}`);
  }
}

/**
 * The glasses have no speaker-output API. Read-aloud plays through the phone's
 * HTML audio element (and therefore its speaker or connected headset); the
 * glasses menu owns the Stop action.
 */
async function startReading(): Promise<void> {
  if (!client || !state.sessionRef || speechState !== "idle") return;
  if (typeof Audio === "undefined") {
    setPhoneStatus("Audio playback is not available.");
    showChatNotice("Audio playback is not available.");
    return;
  }
  const queue = speechQueueFromPosition(
    state.chatMessages,
    state.chatLineMessages,
    state.chatOffset,
    CHAT_VISIBLE_LINES,
  );
  if (queue.length === 0) {
    setPhoneStatus("No assistant reply in view.");
    showChatNotice("No assistant reply in view.");
    return;
  }
  clearChatNotice(false);
  const request = ++speechRequest;
  speechQueue = queue;
  speechLastID = undefined;
  speechActiveItem = undefined;
  speechFallbackItem = undefined;
  speechFallbackTotal = 0;
  speechRetrying = false;
  speechPosition = 0;
  speechTotal = state.chatMessageCount;
  speechState = "preparing";
  render();
  setPhoneStatus("Preparing read-aloud…");
  void playReadingQueue(request);
}

async function playReadingQueue(request: number): Promise<void> {
  if (!client || request !== speechRequest) return;
  if (speechQueue.length === 0) {
    const newer = newerSpeechAfter(state.chatMessages, speechLastID);
    if (newer.length > 0) speechQueue = newer;
  }
  if (speechQueue.length === 0) {
    stopReading("Read-aloud finished.");
    return;
  }

  const next = speechQueue.shift()!;
  speechLastID = next.id;
  speechActiveItem = next;
  speechPosition = next.index + 1;
  speechState = "preparing";
  render();
  setPhoneStatus("Preparing read-aloud…");
  void readAloud.start(client, {
    text: next.text,
    metadata: { readableIndex: next.index },
  });
}

function readingStatus(current: ReadAloudState): string {
  const part =
    current.partCount > 1
      ? ` · ${current.partIndex + 1}/${current.partCount}`
      : "";
  const loading = current.phase === "buffering" ? " · ···" : "";
  return `Reading aloud · ${speechPosition}/${speechTotal || "?"}${part}${loading}`;
}

readAloud.subscribe(() => {
  if (!client) return;
  const current = readAloud.getState();
  if (current.phase === "idle") {
    speechRetrying = false;
    return;
  }
  if (current.summaryFailed && speechActiveItem) {
    speechFallbackItem = speechActiveItem;
    speechFallbackTotal = speechTotal;
  } else if (
    current.phase !== "error" &&
    current.phase !== "finished" &&
    !current.summaryFailed
  ) {
    speechFallbackItem = undefined;
  }
  if (current.phase === "finished") {
    speechRetrying = false;
    if (speechState === "idle") return;
    void playReadingQueue(speechRequest);
    return;
  }
  if (current.phase === "error") {
    speechRetrying = false;
    if (speechState === "idle") return;
    stopReading(
      `Read-aloud failed: ${current.error ?? "Unable to read this reply."}`,
    );
    return;
  }
  if (current.phase === "buffering") {
    speechRetrying = false;
    speechState = "playing";
    setPhoneStatus(readingStatus(current));
    render();
    return;
  }
  if (current.phase === "playing") {
    speechRetrying = false;
    speechState = "playing";
    const readableIndex = (
      current.metadata as { readableIndex?: unknown } | undefined
    )?.readableIndex;
    if (typeof readableIndex === "number") {
      speechPosition = readableIndex + 1;
    }
    setPhoneStatus(readingStatus(current));
    render();
    return;
  }
  speechState = "preparing";
  setPhoneStatus(
    speechRetrying ? "Retrying formatting…" : "Preparing read-aloud…",
  );
  render();
});

function retryReading(): void {
  const fallback = speechFallbackItem;
  if (!fallback || !speechAvailable) return;
  speechPosition = fallback.index + 1;
  speechTotal = speechFallbackTotal || state.chatMessageCount;
  speechLastID = fallback.id;
  speechRetrying = true;
  if (speechState === "idle") speechState = "preparing";
  setPhoneStatus("Retrying formatting…");
  render();
  readAloud.retryFormatting();
}

function stopReading(message = "Read-aloud stopped."): void {
  speechRequest += 1;
  readAloud.stop();
  speechQueue = [];
  speechLastID = undefined;
  speechActiveItem = undefined;
  speechRetrying = false;
  speechPosition = 0;
  speechTotal = 0;
  speechState = "idle";
  setPhoneStatus(message);
  render();
}

function openInterruptConfirm(returnScreen: Screen = "chat"): void {
  if (!client || !state.sessionRef) return;
  state.interruptReturnScreen = returnScreen;
  state.screen = "interrupt-confirm";
  render();
}

async function confirmInterrupt(
  returnScreen: Screen = state.interruptReturnScreen,
): Promise<void> {
  if (!client || !state.sessionRef) return;
  const ref = state.sessionRef;
  state.interruptReturnScreen = "chat";
  // Paint the destination before the call: a slow or failed provider must not
  // leave the confirmation (or the menu) on the glass.
  state.screen = returnScreen;
  render();
  try {
    await client.interrupt(ref);
  } catch (error) {
    state.interruptReturnScreen = returnScreen;
    showFailure(error, {
      returnScreen,
      retry: () => confirmInterrupt(returnScreen),
    });
    log(`Interrupt failed: ${failureMessage(error)}`);
    return;
  }
  await loadChat(false);
  if (state.sessionRef === ref && state.screen === "chat") {
    state.screen = returnScreen;
    render();
  }
}

function scrollChatToBottom(): void {
  if (state.screen !== "chat") return;
  const maxOffset = Math.max(0, state.chatLines.length - CHAT_VISIBLE_LINES);
  if (state.chatOffset === maxOffset && !state.chatNewBelow) return;
  state.chatOffset = maxOffset;
  state.chatNewBelow = false;
  render();
}

function back(): void {
  if (state.screen === "image") {
    closeImage();
    return;
  }
  if (state.screen === "images") {
    state.screen = state.imagesReturnScreen;
    render();
    return;
  }
  if (state.screen === "voice") {
    voiceInputHandler({ type: "back" });
    return;
  }
  if (state.screen === "batch") {
    state.answerMode = false;
    state.answerError = undefined;
    if (state.batchIndex > 0) {
      state.batchIndex -= 1;
    } else {
      state.screen = "answer";
    }
    phoneQuestionKey = "";
    updatePhoneQuestion();
    render();
    return;
  }
  if (state.screen === "batch-review") {
    const total = state.question?.questions.length ?? 0;
    state.batchIndex = Math.max(0, total - 1);
    state.answerError = undefined;
    state.screen = "batch";
    phoneQuestionKey = "";
    updatePhoneQuestion();
    render();
    return;
  }
  if (state.screen === "failure") {
    const target = state.failureReturnScreen;
    state.failure = undefined;
    failureRetry = undefined;
    state.screen = target === "failure" ? "home" : target;
    render();
    return;
  }
  if (state.screen === "answer-review") {
    if (state.reviewFrom === "reply") {
      state.reviewReplyOption = undefined;
      state.screen = "reply";
    } else {
      state.screen =
        state.reviewFrom === "suggestions" ? "answer-suggestions" : "answer";
    }
    render();
    return;
  }
  if (state.screen === "answer-review-text") {
    state.screen = state.readerReturnScreen;
    render();
    return;
  }
  if (state.screen === "answer") {
    state.screen = "chat";
    state.answerMode = false;
    updatePhoneQuestion();
    render();
    // Reading happened while the answer was open; do not show a stale chat.
    if (state.sessionRef) {
      void loadChat(false);
      void loadQuestion(state.sessionRef);
    }
    return;
  }
  if (state.screen === "answer-suggestions") {
    suggestionRequest += 1;
    state.suggestionLoading = false;
    const target = state.suggestionTarget;
    state.suggestionTarget = undefined;
    if (target?.kind === "batch") {
      // The batch index never moved while the list was open, so the same
      // question is still on screen.
      state.screen = "batch";
      state.answerMode = false;
      phoneQuestionKey = "";
      updatePhoneQuestion();
    } else {
      state.screen = "answer";
    }
    render();
    return;
  }
  if (state.screen === "answer-sent") {
    state.screen = "chat";
    state.answerMode = false;
    updatePhoneQuestion();
    render();
    void loadChat(false);
    return;
  }
  if (state.screen === "answer-confirm") {
    state.pendingAnswerText = undefined;
    state.pendingAnswerChoice = undefined;
    state.screen = "answer";
    render();
    return;
  }
  if (state.screen === "answer-stale") {
    const ref = state.sessionRef;
    state.answerStale = undefined;
    state.question = undefined;
    if (ref) rememberQuestionSummary(ref, null);
    state.screen = "chat";
    state.answerMode = false;
    updatePhoneQuestion();
    render();
    void loadChat(false);
    if (ref) void loadQuestion(ref);
    return;
  }
  if (state.screen === "chat") {
    state.screen = state.returnScreen;
    state.selectedAttention = undefined;
    state.notice = undefined;
    state.answerMode = false;
    updatePhoneQuestion();
    render();
    void refreshInbox();
    return;
  }
  if (state.screen === "reply") {
    state.screen = state.replyReturnScreen;
    state.replyReturnScreen = "chat";
    state.replyLoading = false;
    state.notice = undefined;
    render();
    return;
  }
  if (state.screen === "choices") {
    state.screen = "reply";
    state.notice = undefined;
    render();
    return;
  }
  if (state.screen === "attention") {
    state.screen = "inbox";
    state.selectedAttention = undefined;
    state.notice = undefined;
    render();
    return;
  }
  if (state.screen === "sessions" && state.sessionPage > 0) {
    state.sessionPage -= 1;
    render();
    return;
  }
  if (state.screen === "inbox" || state.screen === "sessions") {
    state.screen = "home";
    state.selectedAttention = undefined;
    state.notice = undefined;
    render();
    return;
  }
  if (state.screen === "legend") {
    state.screen = "home";
    state.notice = undefined;
    render();
    return;
  }
  if (state.screen === "settings") {
    state.screen = "home";
    state.settingsNotice = undefined;
    render();
    return;
  }
  if (state.screen === "interrupt-confirm") {
    const target = state.interruptReturnScreen;
    state.interruptReturnScreen = "chat";
    state.screen = target;
    render();
    return;
  }
  if (state.screen === "turn-retry") {
    turnRetrySequence += 1;
    state.turnRetryPreview = undefined;
    state.turnRetryLoading = false;
    state.turnRetryError = undefined;
    state.screen = "turn-failed";
    render();
    return;
  }
  if (state.screen === "turn-failed") {
    dismissTurnFailure();
    return;
  }
  if (state.screen === "pending") {
    state.screen = "home";
    render();
    return;
  }
  if (state.screen === "home" || state.screen === "pairing") {
    leaveRoot();
  }
}

/**
 * Root Back: return to the Plugin Loader when it opened this page, otherwise
 * open the Even system exit confirmation required for a normal launch.
 */
function returnsToLoader(): boolean {
  return (
    rootBackAction({
      loaderActive: PLUGIN_LOADER.active,
      historyLength: window.history.length,
    }) === "loader"
  );
}

function leaveRoot(): void {
  const action = rootBackAction({
    loaderActive: PLUGIN_LOADER.active,
    historyLength: window.history.length,
  });
  if (action === "loader") {
    if (leavingToLoader) return;
    leavingToLoader = true;
    log("Back from root: returning to plugin loader");
    window.history.back();
    leaveTimer = setTimeout(() => {
      leaveTimer = undefined;
      if (document.visibilityState === "hidden") return;
      leavingToLoader = false;
      void bridge?.shutDownPageContainer(1);
    }, 800);
    return;
  }
  void bridge?.shutDownPageContainer(1);
}

function setupLoaderReturn(): void {
  if (!PLUGIN_LOADER.viaLoader || window.history.length <= 1) return;
  backToLoaderButton.hidden = false;
  backToLoaderButton.addEventListener("click", () => leaveRoot());
}

function resetPaintCaches(): void {
  lastGlassSignature = "";
  paintedScreen = undefined;
  paintedMenu = "";
  lastChatBody = "";
  lastChatFooter = "";
  lastMirrorBody = "";
  imageLayoutKey = "";
  imagePaintedVersion = -1;
  imagePaintVersion += 1;
  mirrorEpoch += 1;
}

function handleForegroundExit(): void {
  // The host may tear down the glasses page while another app is in front.
  // Treat the next paint as a fresh page, trying rebuild first and create if
  // the page is actually gone. A recording cannot continue in the background.
  pageReady = false;
  pageMayAlreadyExist = true;
  resetPaintCaches();
  if (voiceActive) void cancelVoice();
}

function handleForegroundEnter(): void {
  resetPaintCaches();
  render();
}

function handleInlineFailure(): void {
  const failure = state.failure;
  if (!failure) return;
  if (failure.action === "pair") {
    focusPairing();
    return;
  }
  if (failure.action === "back") {
    clearFailure();
    state.screen = "home";
    render();
    return;
  }
  clearFailure();
  if (state.screen === "sessions") void openSessions();
  else void refreshInbox();
}

/**
 * The Home list, built once for both paint and input. A second copy in the click
 * handler is how index drift starts: a conditional row added for the paint but
 * not for the handler shifts every row below it.
 */
type HomeRowKind =
  | "inbox"
  | "unsent"
  | "failure"
  | "recent"
  | "current"
  | "legend"
  | "settings";

function homeRows(): Array<{ kind: HomeRowKind; label: string }> {
  const rows: Array<{ kind: HomeRowKind; label: string }> = [
    { kind: "inbox", label: `Inbox · ${state.attentionTotal}` },
  ];
  if (pendingSends.length > 0) {
    rows.push({ kind: "unsent", label: `Unsent · ${pendingSends.length}` });
  }
  if (state.failure) {
    rows.push({ kind: "failure", label: failureRowLabel() });
  }
  rows.push({ kind: "recent", label: "Recent sessions" });
  if (state.sessionTitle) {
    rows.push({
      kind: "current",
      label: `Current · ${sessionMarker(
        state.sessionParentRef,
        Boolean(questionSummaryFor(state.sessionRef)),
      )}${clampLine(
        state.sessionProject
          ? `${state.sessionProject} · ${state.sessionTitle}`
          : state.sessionTitle,
        44,
      )}`,
    });
  }
  rows.push({ kind: "legend", label: "Symbols" });
  rows.push({ kind: "settings", label: "Settings" });
  return rows;
}

function handleListClick(index: number): void {
  switch (state.screen) {
    case "home": {
      const row = homeRows()[index];
      if (!row) break;
      if (row.kind === "inbox") {
        state.screen = "inbox";
        render();
        void refreshInbox();
      } else if (row.kind === "unsent") {
        state.screen = "pending";
        render();
      } else if (row.kind === "failure") {
        handleInlineFailure();
      } else if (row.kind === "recent") {
        void openSessions();
      } else if (row.kind === "current" && state.sessionRef) {
        void openChat(state.sessionRef, state.sessionTitle ?? "Session", "home");
      } else if (row.kind === "legend") {
        state.screen = "legend";
        render();
      } else if (row.kind === "settings") {
        state.screen = "settings";
        state.settingsNotice = undefined;
        render();
      }
      break;
    }
    case "interrupt-confirm": {
      if (index === 0) void confirmInterrupt();
      else {
        const target = state.interruptReturnScreen;
        state.interruptReturnScreen = "chat";
        state.screen = target;
        render();
      }
      break;
    }
    case "turn-failed": {
      if (index === 0) void openTurnRetry();
      else dismissTurnFailure();
      break;
    }
    case "turn-retry": {
      if (index === 0) back();
      else if (
        index === 1 &&
        state.turnRetryPreview &&
        !state.turnRetryPreview.blocked &&
        !state.turnRetryError
      ) {
        void retryTurn();
      }
      break;
    }
    case "settings": {
      if (index === 0) void refreshSettings();
      else if (index === 1) reloadApp();
      break;
    }
    case "sessions": {
      const view = sessionsView();
      const moreIndex = view.sessions.length;
      const session = view.sessions[index];
      if (session) {
        void openChat(session.ref, session.title, "sessions");
      } else if (view.hasMore && index === moreIndex) {
        void moreSessions();
      } else if (
        state.failure &&
        index === moreIndex + (view.hasMore ? 1 : 0)
      ) {
        handleInlineFailure();
      }
      break;
    }
    case "inbox": {
      const visible = visibleAttention(state.attention, state.attentionExpanded);
      const hasMore = visible.length < state.attention.length;
      if (index < visible.length) {
        void openAttention(index);
      } else if (hasMore && index === visible.length) {
        state.attentionExpanded = true;
        render();
      } else if (
        state.failure &&
        index === visible.length + (hasMore ? 1 : 0)
      ) {
        handleInlineFailure();
      }
      break;
    }
    case "attention":
      void performAttention(index);
      break;
    case "answer":
    case "answer-review":
    case "answer-confirm":
    case "answer-stale":
    case "answer-suggestions":
    case "batch":
    case "batch-review":
      void performAnswerRow(index);
      break;
    case "reply":
      void performReply(index);
      break;
    case "images":
      openImageAt(index);
      break;
    case "choices":
      void performChoice(index);
      break;
    case "pending":
      if (index === 0) void retryPendingSend();
      else if (index === 1) discardPendingSend();
      break;
    case "failure":
      performFailureAction(index);
      break;
    case "voice":
      // The phone preview selects rows directly; the glass routes through
      // voiceInputHandler, but both end on the same rows.
      chooseVoiceRow(index);
      break;
    case "legend":
      break;
    default:
      break;
  }
}

function handleTextClick(): void {
  if (state.screen === "voice") {
    voiceInputHandler({ type: "text-click" });
    return;
  }
  if (state.screen === "inbox" && state.attentionTotal === 0 && !state.failure) {
    // The empty Inbox offers the session you were in.
    const target = resumeTarget();
    if (target) void openChat(target.ref, target.title, "inbox");
    else back();
    return;
  }
  if (state.screen === "failure") {
    performFailureAction(0);
    return;
  }
  if (state.screen === "image") {
    if (state.imageLoading) return;
    if (state.imageError) {
      const image = state.imageCurrent;
      if (image) void openImage(image, state.imageReturnScreen);
      return;
    }
    toggleImageFit();
    return;
  }
  if (state.screen === "chat") {
    // A pending question is the reason the user is here. Failures stay
    // reachable from the answer screen once the question is settled.
    if (state.question) {
      openAnswer();
      return;
    }
    if (state.chatFailure) {
      void loadChat(false);
      return;
    }
    if (providerIssue()) {
      showProviderFailure();
      return;
    }
    if (turnFailure()) {
      openTurnFailure();
      return;
    }
    void openReply();
    return;
  }
  if (state.screen === "answer-review-text") {
    return;
  }
  if (state.screen === "answer-sent") {
    state.screen = "chat";
    state.answerMode = false;
    updatePhoneQuestion();
    render();
    void loadChat(false);
    return;
  }
  if (state.screen === "pairing") {
    pairingCodeInput.focus();
  }
}

function onEvenEvent(event: any): void {
  const menuItem = event?.menuItemClickEvent;
  if (menuItem && typeof menuItem.itemID === "number") {
    handleMenuAction(menuItem.itemID);
    return;
  }
  const audio = event?.audioEvent;
  if (!audio) {
    eventQueue.push(event);
    void processEvents();
    return;
  }
  // Audio frames are microphone data, never input. Normalise whatever shape
  // the host sent and drop the frame when the microphone is closed.
  const pcm = pcmBytes(audio.audioPcm);
  if (!voiceActive || !pcm) return;
  voiceFrames += 1;
  if (voiceBytes + pcm.byteLength <= MAX_VOICE_BYTES) {
    voiceChunks.push(pcm);
    voiceBytes += pcm.byteLength;
  }
}

async function processEvents(): Promise<void> {
  if (eventBusy || eventQueue.length === 0) return;
  eventBusy = true;
  const started = performance.now();
  const event = eventQueue.shift();
  try {
    const input = glassInput(event);
    if (input?.type === "foreground-exit") {
      handleForegroundExit();
      return;
    }
    if (input?.type === "foreground-enter") {
      handleForegroundEnter();
      return;
    }
    if (state.screen === "voice") {
      voiceInputHandler(input);
      return;
    }
    if (input?.type === "back") {
      back();
    } else if (input?.type === "scroll") {
      if (state.screen === "image") {
        panImage(input.direction);
      } else if (state.screen === "chat") {
        scrollChat(input.direction);
      } else if (state.screen === "answer-review-text") {
        moveReaderLine(input.direction);
      } else if (mirrorActive) {
        moveMirror(input.direction);
      }
    } else if (input?.type === "list-scroll") {
      if (state.screen === "image") {
        panImage(input.direction);
      } else if (mirrorActive) {
        if (typeof input.index === "number") setMirrorCursor(input.index);
        else moveMirror(input.direction);
      } else if (state.screen === "chat") {
        scrollChat(input.direction);
      } else if (state.screen === "answer-review-text") {
        moveReaderLine(input.direction);
      }
    } else if (input?.type === "list-click") {
      handleListClick(input.index);
    } else if (input?.type === "text-click") {
      if (mirrorActive && previewListItems && previewListItems.length > 0) {
        handleListClick(previewCursor);
      } else {
        handleTextClick();
      }
    }
  } finally {
    inputCount += 1;
    lastInputMs = Math.round(performance.now() - started);
    updateBridgeStats();
    eventBusy = false;
    void processEvents();
  }
}

function performFailureAction(index: number): void {
  const action = failureActions()[index];
  if (!action) return;
  if (action.id === "retry") retryFailure();
  else if (action.id === "pair") focusPairing();
  else back();
}

function renderImages(): void {
  const images = transcriptImages();
  if (images.length === 0) {
    state.screen = state.imagesReturnScreen;
    render();
    return;
  }
  const items = images.map(imagePickerLabel);
  const cursor = Math.min(state.imagesCursor, items.length - 1);
  const header = "IMAGES";
  const footer = `${items.length} images · Tap view · Back ×2`;
  const changed = setPreview(header, "", footer, items);
  if (changed || previewCursor !== cursor) {
    previewCursor = cursor;
    updatePreviewSelection();
  }
  if (changed) void showPage(listPage(header, items, footer));
}

function renderImageView(): void {
  const image = state.imageCurrent;
  if (!image) {
    state.screen = state.imageReturnScreen;
    render();
    return;
  }
  const number = imageMessageNumber(image);
  const identity = imageIdentity(image);
  const header =
    number !== undefined
      ? `IMAGE · M${number}`
      : `IMAGE · ${clampMiddle(displayImageName(image.name), 24)}`;
  if (state.imageLoading) {
    imageLayoutKey = "";
    const body = "Loading image…";
    const footer = "Please wait · Back ×2";
    if (setPreview(header, body, footer)) {
      void showPage(textPage(body, footer, header));
    }
    previewSelection.textContent = `${identity} · Loading…`;
    syncPreviewImage();
    return;
  }
  if (state.imageError) {
    imageLayoutKey = "";
    const body = `Could not show the image.\n${wrapText(
      state.imageError,
      54,
      3,
    ).join("\n")}`;
    const footer = "Tap to retry · Back ×2";
    if (setPreview(header, body, footer)) {
      void showPage(textPage(body, footer, header));
    }
    previewSelection.textContent = `${identity} · Image unavailable`;
    syncPreviewImage();
    return;
  }
  const fitWidth = state.imageFit === "width";
  const body = fitWidth
    ? `Fit width · ${state.imagePan + PHOTO_HEIGHT}/${state.imageHeight}`
    : "Fit whole";
  const footer = state.imageCanFitWidth
    ? fitWidth
      ? "Tap fit whole · Swipe pan · Back ×2"
      : "Tap fit width · Back ×2"
    : "Back ×2";
  setPreview(header, body, footer);
  previewSelection.textContent = fitWidth
    ? `${identity} · Fit width · pan ${state.imagePan}/${state.imageMaxPan}`
    : `${identity} · Fit whole${state.imageCanFitWidth ? " · tap to fit width" : ""}`;
  syncPreviewImage();
  const desiredLayout = `${image.id}|${menuSignature(menuEntries())}`;
  if (
    imagePaintedVersion !== imagePaintVersion ||
    imageLayoutKey !== desiredLayout
  ) {
    queueImageViewPaint(imagePaintVersion);
  }
}

function render(): void {
  if (!bridge) return;
  // A new screen gets a fresh paint even if its text matches the last frame:
  // text and list pages can share a header/body/footer but not a layout. The
  // same applies to the menu, which lives on the page but not in its text.
  if (paintedScreen !== state.screen) lastGlassSignature = "";
  if (menuSignature(menuEntries()) !== paintedMenu) {
    lastGlassSignature = "";
    if (state.screen === "image") imagePaintVersion += 1;
  }
  paintedScreen = state.screen;
  if (state.screen !== "chat") endChatImageOverlay();
  updatePhoneQuestion();
  updatePhoneState();
  if (!client) {
    const body =
      "Pair in phone\n\nScan the hub QR\nor paste its code.\nThen connect.";
    const header = brandHeader();
    const footer = returnsToLoader()
      ? "Phone setup · Back ×2 · Loader"
      : "Phone setup · Back ×2";
    if (setPreview(header, body, footer)) {
      void showPage(textPage(body, footer, header));
    }
    return;
  }
  if (state.screen === "failure") {
    const failure = state.failure;
    if (!failure) {
      state.screen = "home";
      render();
      return;
    }
    const actions = failureActions();
    const items = actions.map((action) => action.label);
    const body = wrapText(failure.message, 54, 2).join("\n");
    const footer =
      failure.action === "pair"
        ? "Pair again to continue"
        : "Tap choose · Back ×2";
    if (setPreview(failure.header, body, footer, items)) {
      void showPage(listPage(failure.header, items, footer, body));
    }
    return;
  }
  if (state.screen === "pending") {
    const item = pendingSends[0];
    if (!item) {
      state.screen = "home";
      render();
      return;
    }
    const header = `UNSENT · ${pendingSends.length}`;
    const body = `${clampLine(item.sessionTitle, 54)}\n${wrapText(
      item.payload.text,
      54,
      2,
    ).join("\n")}`;
    const items = ["Retry send", "Discard"];
    const footer = state.messageBusy ? "Sending…" : "Tap choose · Back ×2";
    if (setPreview(header, body, footer, items)) {
      void showPage(listPage(header, items, footer, body));
    }
    return;
  }
  if (state.screen === "voice") {
    const view = voiceView();
    const changed = view.items
      ? setPreview(view.header, view.body, view.footer, view.items)
      : setPreview(view.header, view.body, view.footer);
    if (changed) {
      void showPage(
        view.items
          ? listPage(view.header, view.items, view.footer, view.body)
          : textPage(view.body, view.footer, view.header),
      );
    }
    return;
  }
  if (state.screen === "home") {
    const items = homeRows().map((row) => row.label);
    const header = brandHeader();
    const footer = [
      "Tap open",
      "Swipe",
      returnsToLoader() ? "Back ×2 · Loader" : "Back ×2",
      streamLabel(),
    ].join("  ");
    if (setPreview(header, "", footer, items)) {
      void showPage(listPage(header, items, footer));
    }
    return;
  }
  if (state.screen === "settings") {
    const items = ["Refresh data", "Reload app"];
    const info = [
      `Connection · ${streamLabel()} · v${APP_VERSION}`,
      ...(state.lastRefreshAt
        ? [`Last refresh · ${timeLabel(state.lastRefreshAt)}`]
        : []),
      ...(hiddenSections.size > 0
        ? [`Hidden sections · ${hiddenSections.size}`]
        : []),
      glassesStatusLabel(device, deviceKnown),
    ]
      .filter(Boolean)
      .join("\n");
    const footer = state.settingsBusy
      ? "Refreshing…"
      : (state.settingsNotice ?? "Tap choose   Back ×2");
    if (setPreview("SETTINGS", info, footer, items)) {
      void showPage(listPage("SETTINGS", items, footer, info));
    }
    return;
  }
  if (state.screen === "legend") {
    const items = legendRows();
    const footer = "Swipe   Back ×2";
    if (setPreview("SYMBOLS", "", footer, items)) {
      void showPage(listPage("SYMBOLS", items, footer));
    }
    return;
  }
  if (state.screen === "sessions") {
    const view = sessionsView();
    const items = sessionItems(view);
    if (items.length === 0) {
      items.push(
        hiddenSections.size > 0 && state.sessions.length > 0
          ? "No sessions in shown sections"
          : "No recent sessions",
      );
    }
    const header =
      hiddenSections.size > 0
        ? `RECENT ${view.page + 1}/${view.pages} · ${hiddenSections.size} hidden`
        : `RECENT ${view.page + 1}/${view.pages}`;
    const footer = `Tap open   Swipe move   Back ×2 · ${streamLabel()}`;
    if (setPreview(header, "", footer, items)) {
      void showPage(listPage(header, items, footer));
    }
    return;
  }
  if (state.screen === "inbox") {
    if (state.attentionTotal === 0 && !state.failure) {
      const body = emptyInboxBody();
      if (setPreview("", body, "")) {
        void showPage(minimalPage(body));
      }
      return;
    }
    const visible = visibleAttention(state.attention, state.attentionExpanded);
    const hidden = state.attentionTotal - visible.length;
    const items = visible.length
      ? visible.map((item) => attentionRowLabel(item))
      : state.failure
        ? []
        : ["Nothing needs you"];
    if (hidden > 0) items.push(`More · ${hidden}`);
    if (state.failure) items.push(failureRowLabel());
    const header =
      hidden > 0
        ? `ATTENTION ${visible.length}/${state.attentionTotal}`
        : `ATTENTION ${state.attentionTotal}`;
    const footer = `Tap open   Swipe move   Back ×2 · ${streamLabel()}`;
    if (setPreview(header, "", footer, items)) {
      void showPage(listPage(header, items, footer));
    }
    return;
  }
  if (state.screen === "attention") {
    const item = state.selectedAttention;
    if (!item) {
      state.screen = "inbox";
      render();
      return;
    }
    const actions = attentionActions(item);
    const discovered =
      isAutomationApproval(item) || isRelayAttention(item)
        ? undefined
        : questionSummaryFor(item.sessionRef);
    const summaryText = discovered?.text ?? item.summary;
    const summary = wrapText(summaryText, 54, 2).join("\n");
    if (
      setPreview(
        attentionHeader(item),
        summary,
        "Tap choose   Back ×2",
        actions.map((action) => clampLine(action.label, 54)),
      )
    ) {
      void showPage(
        listPage(
          attentionHeader(item),
          actions.map((action) => clampLine(action.label, 54)),
          "Tap choose   Back ×2",
          summary,
        ),
      );
    }
    return;
  }
  if (state.screen === "batch") {
    const question = batchQuestion();
    if (!question) {
      state.screen = "answer";
      render();
      return;
    }
    const total = state.question?.questions.length ?? 0;
    const header = clampLine(
      `ANSWER · Q${state.batchIndex + 1}/${total}`,
      40,
    );
    const body = batchQuestionBody(question);
    const items = batchQuestionRows().map((row) => row.label);
    const footer = state.answerBusy
      ? "Saving…"
      : state.answerError
        ? clampLine(state.answerError, 60)
        : "Tap choose · Back ×2";
    if (setPreview(header, body, footer, items)) {
      void showPage(
        listPage(header, items.map(stripActionPrefix), footer, body),
      );
    }
    return;
  }
  if (state.screen === "batch-review") {
    const prompt = state.question;
    if (!prompt || prompt.questions.length < 2) {
      state.screen = "answer";
      render();
      return;
    }
    const header = clampLine(`REVIEW · ${prompt.questions.length} answers`, 40);
    const items = batchReviewRows().map((row) => row.label);
    const footer = state.answerBusy
      ? "Sending…"
      : state.answerError
        ? clampLine(state.answerError, 60)
        : "Tap edit · Send all";
    if (setPreview(header, "", footer, items)) {
      void showPage(listPage(header, items.map(stripActionPrefix), footer));
    }
    return;
  }
  if (state.screen === "answer-review") {
    const body = buildReviewSummary(state.reviewText ?? "");
    const header = clampLine(`REVIEW · ${state.reviewLabel ?? "answer"}`, 40);
    const items = reviewRows().map((row) => row.label);
    if (setPreview(header, body, "Tap send · Back ×2", items)) {
      void showPage(
        listPage(
          header,
          items.map(stripActionPrefix),
          "Tap send · Back ×2",
          body,
        ),
      );
    }
    return;
  }
  if (state.screen === "answer-review-text") {
    const view = readerView();
    if (setPreview(view.header, view.body, view.footer)) {
      void showPage(textPage(view.body, view.footer, view.header));
    }
    return;
  }
  if (
    state.screen === "answer" ||
    state.screen === "answer-confirm"
  ) {
    const question = activeQuestion();
    if (!question) {
      state.screen = "chat";
      render();
      return;
    }

    if (state.screen === "answer-confirm") {
      const header = answerHeader("CONFIRM");
      const text = state.pendingAnswerText ?? "";
      const body = wrapText(`Send this answer?\n“${text}”`, 54, 2).join("\n");
      const items = ["Send", "Cancel"];
      if (setPreview(header, body, "This cannot be undone.", items)) {
        void showPage(listPage(header, items, "This cannot be undone.", body));
      }
      return;
    }

    const header = answerHeader();
    const body = answerSummary();
    const rows = answerRows();
    if (rows.length === 0) {
      // Free-form with no glass method (no voice, no suggestions). Typing is a
      // phone surface, so the glass points at the phone instead of a dead list.
      const footer = "Answer on the phone · Back ×2";
      const phoneBody = `${body}\n\nAnswer on the phone.`;
      if (setPreview(header, phoneBody, footer)) {
        void showPage(textPage(phoneBody, footer, header));
      }
      return;
    }
    const items = rows.map((row) => row.label);
    const hasChoices = rows.some((row) => row.kind === "choice");
    const footer = state.answerBusy
      ? "Sending…"
      : state.answerError
        ? clampLine(`Couldn't send: ${state.answerError}`, 60)
        : hasChoices
          ? "Swipe choose · Tap to send · Back ×2"
          : "Tap choose · Back ×2";
    if (setPreview(header, body, footer, items)) {
      void showPage(
        listPage(header, items.map(stripActionPrefix), footer, body),
      );
    }
    return;
  }
  if (state.screen === "answer-suggestions") {
    const header = suggestionHeader();
    const body = suggestionSummary();
    const items = state.suggestionLoading
      ? ["Reading suggestions…"]
      : state.suggestions.length > 0
        ? state.suggestions.map((option) => clampLine(option.label, 46))
        : ["No suggestions"];
    const footer = state.messageBusy
      ? "Sending…"
      : state.suggestionError
        ? clampLine(state.suggestionError, 60)
        : state.suggestionTarget?.kind === "batch"
          ? "Tap choose · Back ×2"
          : "Tap send · Back ×2";
    if (setPreview(header, body, footer, items)) {
      void showPage(listPage(header, items, footer, body));
    }
    return;
  }
  if (state.screen === "answer-stale") {
    const header =
      state.answerStale === "resolved"
        ? "ANSWER · resolved"
        : "ANSWER · changed";
    const body =
      state.answerStale === "resolved"
        ? "Answered already.\nRead the latest chat."
        : "Question changed.\nReview before answering.";
    const items =
      state.answerStale === "resolved" ? ["Read chat"] : ["Review", "Read chat"];
    if (setPreview(header, body, "Tap choose · Back ×2", items)) {
      void showPage(listPage(header, items, "Tap choose · Back ×2", body));
    }
    return;
  }
  if (state.screen === "answer-sent") {
    const header = answerHeader("SENT");
    const text = state.answerText ?? "";
    const answerCount = text.split("\n").filter(Boolean).length;
    const body =
      answerCount > 1
        ? `Sent\n${answerCount} answers`
        : `Sent\n“${clampLine(text, 60)}”`;
    const footer = "Tap to return · Back ×2";
    if (setPreview(header, body, footer)) {
      void showPage(textPage(body, footer, header));
    }
    return;
  }
  if (state.screen === "images") {
    renderImages();
    return;
  }
  if (state.screen === "image") {
    renderImageView();
    return;
  }
  if (state.screen === "chat") {
    if (state.chatLoading) {
      const header = clampLine(state.sessionTitle ?? "Session", 40);
      const body = "Opening session…";
      const footer = "Please wait · Back ×2";
      if (setPreview(header, body, footer)) {
        void showPage(textPage(body, footer, header));
      }
      return;
    }
    const view = chatView();
    if (view.image) {
      if (chatImageCurrent?.id !== view.image.id || chatImagePhase === "none") {
        startChatImage(view, view.image);
      } else {
        const status =
          chatImagePhase === "ready"
            ? undefined
            : chatImagePhase === "error"
              ? "Image unavailable"
              : "Loading image…";
        paintChatImagePage(view, view.image, chatImageSequence, status);
      }
      return;
    }
    const hadOverlay =
      chatImageCurrent !== undefined || chatImagePhase !== "none";
    endChatImageOverlay();
    if (hadOverlay) {
      setPreview(view.header, view.body, view.footer);
      syncPreviewImage();
      void showPage(textPage(view.body, view.footer, view.header));
      return;
    }
    if (setPreview(view.header, view.body, view.footer)) {
      void showPage(textPage(view.body, view.footer, view.header));
    }
    syncPreviewImage();
    return;
  }
  if (state.screen === "interrupt-confirm") {
    const body = "Stop the agent's current turn?";
    const items = ["Stop", "Cancel"];
    const footer = "Tap choose   Back ×2";
    if (setPreview("STOP AGENT", body, footer, items)) {
      void showPage(listPage("STOP AGENT", items, footer, body));
    }
    return;
  }
  if (state.screen === "turn-retry") {
    if (!turnFailure()) {
      state.screen = "chat";
      render();
      return;
    }
    const model =
      state.turnRetryPreview?.model ?? state.sessionModel ?? "current model";
    let body: string;
    let items = ["Cancel"];
    if (state.turnRetryLoading) {
      body = `On ${clampLine(model, 40)}\nChecking what retry will do…`;
    } else if (state.turnRetryError) {
      body = wrapText(
        `Unable to check retry: ${state.turnRetryError}`,
        54,
        2,
      ).join("\n");
    } else if (!state.turnRetryPreview) {
      body = "Retry is unavailable.";
    } else if (state.turnRetryPreview.blocked) {
      body = wrapText(state.turnRetryPreview.blocked.message, 54, 2).join("\n");
    } else {
      body = `On ${clampLine(model, 40)}\n${
        state.turnRetryPreview.preservesHistory
          ? "Keeps old answer"
          : "Removes failed turn"
      }`;
      items = ["Cancel", "Retry"];
    }
    const footer = "Tap choose   Back ×2";
    if (setPreview("RETRY TURN", body, footer, items)) {
      void showPage(listPage("RETRY TURN", items, footer, body));
    }
    return;
  }
  if (state.screen === "turn-failed") {
    const failure = turnFailure();
    if (!failure) {
      state.screen = "chat";
      render();
      return;
    }
    const body = wrapText(failure.message, 54, 2).join("\n");
    const items = ["Retry…", "Back"];
    const footer = "Tap choose   Back ×2";
    if (setPreview("TURN FAILED", body, footer, items)) {
      void showPage(listPage("TURN FAILED", items, footer, body));
    }
    return;
  }
  if (state.screen === "reply" && state.replyLoading) {
    const view = replyView();
    if (view.options.length > 0) {
      const footer = "Tap choose   Back ×2";
      if (
        setPreview("REPLY", "Suggestions are loading…", footer, view.items)
      ) {
        void showPage(
          listPage("REPLY", view.items, footer, "Suggestions are loading…"),
        );
      }
      return;
    }
    const header = "REPLY";
    const body = "Reading suggestions…";
    const footer = "Back ×2";
    if (setPreview(header, body, footer)) {
      void showPage(listPage(header, [], footer, body));
    }
    return;
  }
  if (state.screen === "reply") {
    const view = replyView();
    const items = view.items.map((item) => clampLine(item, 54));
    const header = `REPLY ${view.page + 1}/${view.pages}${
      view.suggested ? " · Suggested" : ""
    }`;
    const footer = state.messageBusy ? "Sending…" : "Tap choose   Back ×2";
    if (setPreview(header, state.notice ?? "", footer, items)) {
      void showPage(
        listPage(
          header,
          items,
          footer,
          state.notice,
        ),
      );
    }
    return;
  }
  if (state.screen === "choices") {
    const view = choiceView();
    const items = view.items.map((item) => clampLine(item, 54));
    const header = `CHOOSE ${view.items.length}${
      view.suggested ? " · Suggested" : ""
    }`;
    const footer = state.messageBusy ? "Sending…" : "Tap choose   Back ×2";
    if (setPreview(header, "", footer, items)) {
      void showPage(
        listPage(
          header,
          items,
          footer,
        ),
      );
    }
  }
}

/**
 * Record the page the host is about to paint and the preview that mirrors it.
 *
 * `body` is the page's summary text, never the list rows: list rows live in
 * `listItems` only. A cursor move re-renders from this stored summary, so a
 * caller that passes the joined rows here paints one thing first and another
 * after the first swipe.
 */
function setPreview(
  header: string,
  body: string,
  footer: string,
  listItems?: string[],
): boolean {
  const signature = frameSignature(header, body, footer, listItems);
  if (signature === lastGlassSignature) return false;
  lastGlassSignature = signature;
  previewHeaderText = header;
  previewBodyText = body;
  previewFooterText = footer;
  glassesPreviewHeader.textContent = header;
  glassesPreviewBody.textContent = previewSummary(body, listItems);
  glassesPreviewFooter.textContent = footer;
  if (listItems && listItems.length > 0) {
    previewListItems = listItems;
    previewCursor = 0;
    phoneListStart = 0;
    glassesPreview.classList.add("has-list");
    glassesPreview.classList.remove("is-text");
    updatePreviewSelection();
  } else {
    previewListItems = undefined;
    glassesPreview.classList.remove("has-list");
    glassesPreview.classList.add("is-text");
    glassesPreviewList.replaceChildren();
    glassesPreviewList.hidden = true;
    previewSelection.textContent = "No list selection";
  }
  syncPreviewImage();
  return true;
}

/** Keep a real summary, but drop list rows that the caller repeated in body. */
function previewSummary(body: string, listItems?: string[]): string {
  if (!listItems || listItems.length === 0) return body;
  const listText = listItems.join("\n");
  if (body === listText) return "";
  if (body.endsWith(`\n${listText}`)) {
    return body.slice(0, -(listText.length + 1));
  }
  return body;
}

interface MirrorPage {
  page: RebuildPageContainer;
  body: string;
}

/**
 * Turn a host-owned list page into an app-owned marker list.
 *
 * The SDK has no setter for the native list selection, so the app cannot move
 * the host's border. Every list is therefore a text page: a swipe moves the
 * marker inside a fixed window instead of scrolling the view. The body stays
 * within the six-line container, so the host has nothing to scroll.
 */
function mirrorListPage(page: RebuildPageContainer): MirrorPage | undefined {
  const list = page.listObject?.[0];
  const items = list?.itemContainer?.itemName;
  if (!Array.isArray(items) || items.length === 0) return undefined;
  mirrorItems = items;
  const container = (name: string): string =>
    page.textObject?.find((text) => text.containerName === name)?.content ?? "";
  const summary = previewSummary(container("summary"), items);
  const view = phoneListBody(summary, items, previewCursor, phoneListStart);
  phoneListStart = view.start;
  if (!view.body) return undefined;
  return {
    page: markerPage(view.body, container("footer"), container("header")),
    body: view.body,
  };
}

function mirrorBody(): string | undefined {
  if (!previewListItems || previewListItems.length === 0) return undefined;
  const items = mirrorItems ?? previewListItems;
  const view = phoneListBody(
    previewSummary(previewBodyText, items),
    items,
    previewCursor,
    phoneListStart,
  );
  phoneListStart = view.start;
  return view.body || undefined;
}

/**
 * Move the marker without rebuilding the page.
 *
 * A rebuild redeclares every container and makes the glasses repaint. Updating
 * only the body keeps the page settled, which is what stops a swipe from
 * looking like a scroll.
 */
function refreshMirrorBody(): void {
  if (!bridge || !mirrorActive) return;
  const body = mirrorBody();
  if (!body || body === lastMirrorBody) return;
  lastMirrorBody = body;
  void bridge
    .textContainerUpgrade(
      new TextContainerUpgrade({
        containerID: 3,
        containerName: "body",
        content: body,
      }),
    )
    .catch((error) => {
      lastMirrorBody = "";
      log(`Display update failed: ${errorMessage(error)}`);
    });
}

function noteSuggestionCursor(): void {
  if (!state.question) return;
  if (state.screen !== "answer" && state.screen !== "batch") return;
  const rows = state.screen === "batch" ? batchQuestionRows() : answerRows();
  const row = rows[previewCursor];
  if (!row || row.kind !== "action" || row.action !== "suggested") return;
  if (state.screen === "batch") {
    const question = batchQuestion();
    if (question) {
      prefetchAnswerSuggestions({ kind: "batch", questionId: question.id });
    }
  } else {
    prefetchAnswerSuggestions({ kind: "answer" });
  }
}

function moveMirror(direction: -1 | 1): void {
  if (!previewListItems || previewListItems.length === 0) return;
  previewCursor = Math.min(
    Math.max(0, previewCursor + direction),
    previewListItems.length - 1,
  );
  mirrorEpoch += 1;
  updatePreviewSelection();
  refreshMirrorBody();
  noteSuggestionCursor();
}

function setMirrorCursor(index: number): void {
  if (!previewListItems || previewListItems.length === 0) return;
  previewCursor = Math.min(Math.max(0, index), previewListItems.length - 1);
  mirrorEpoch += 1;
  updatePreviewSelection();
  refreshMirrorBody();
  noteSuggestionCursor();
}

function renderPreviewList(): void {
  glassesPreviewList.replaceChildren();
  if (!previewListItems || previewListItems.length === 0) {
    glassesPreviewList.hidden = true;
    return;
  }
  glassesPreviewList.hidden = false;
  previewListItems.forEach((item, index) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = `glass-preview-item${index === previewCursor ? " selected" : ""}`;
    button.textContent = item;
    button.dataset.previewIndex = String(index);
    button.setAttribute("role", "option");
    button.setAttribute("aria-selected", index === previewCursor ? "true" : "false");
    glassesPreviewList.append(button);
  });
  const selected = glassesPreviewList.children[previewCursor];
  if (selected instanceof HTMLElement) {
    const top = selected.offsetTop;
    const bottom = top + selected.offsetHeight;
    if (top < glassesPreviewList.scrollTop) {
      glassesPreviewList.scrollTop = top;
    } else if (bottom > glassesPreviewList.scrollTop + glassesPreviewList.clientHeight) {
      glassesPreviewList.scrollTop = bottom - glassesPreviewList.clientHeight;
    }
  }
}

function handlePreviewClick(event: MouseEvent): void {
  if (Date.now() < suppressPreviewClickUntil) return;
  const target = event.target as HTMLElement;
  const row = target.closest(".glass-preview-item") as HTMLElement | null;
  const index = row ? Number(row.dataset.previewIndex) : -1;
  const now = Date.now();
  const double =
    now - lastPreviewTapAt < 280 &&
    Math.abs(event.clientX - lastPreviewTapX) < 18 &&
    Math.abs(event.clientY - lastPreviewTapY) < 18;
  if (double) {
    lastPreviewTapAt = 0;
    if (previewTapTimer) {
      window.clearTimeout(previewTapTimer);
      previewTapTimer = undefined;
    }
    simulate("double");
    return;
  }
  lastPreviewTapAt = now;
  lastPreviewTapX = event.clientX;
  lastPreviewTapY = event.clientY;
  if (previewTapTimer) window.clearTimeout(previewTapTimer);
  previewTapTimer = window.setTimeout(() => {
    previewTapTimer = undefined;
    lastPreviewTapAt = 0;
    if (index >= 0) {
      previewCursor = index;
      updatePreviewSelection();
      pulse(12);
      handleListClick(index);
    } else if (!previewListItems || previewListItems.length === 0) {
      simulate("click");
    }
  }, 260);
}

function beginPreviewGesture(event: PointerEvent): void {
  if (event.pointerType === "mouse" && event.button !== 0) return;
  suppressPreviewClickUntil = 0;
  previewGesture = {
    x: event.clientX,
    y: event.clientY,
    pointerId: event.pointerId,
  };
}

function endPreviewGesture(event: PointerEvent): void {
  if (!previewGesture || previewGesture.pointerId !== event.pointerId) return;
  const { x, y } = previewGesture;
  previewGesture = undefined;
  const dx = event.clientX - x;
  const dy = event.clientY - y;
  if (Math.abs(dx) < 12 && Math.abs(dy) < 12) return;
  suppressPreviewClickUntil = Date.now() + 450;
  if (previewTapTimer) {
    window.clearTimeout(previewTapTimer);
    previewTapTimer = undefined;
  }
  lastPreviewTapAt = 0;
  if (Math.abs(dy) >= 24 && Math.abs(dy) > Math.abs(dx)) {
    simulate(dy < 0 ? "down" : "up");
  }
}

function cancelPreviewGesture(): void {
  previewGesture = undefined;
}

function toggleGlassesExpanded(expand = !glassesExpanded): void {
  glassesExpanded = expand;
  glassesControlPanel.classList.toggle("is-expanded", expand);
  document.body.classList.toggle("glasses-expanded", expand);
  glassesExpand.textContent = expand ? "Close" : "Expand";
  glassesExpand.setAttribute(
    "aria-label",
    expand ? "Close expanded preview" : "Expand glasses preview",
  );
  glassesExpand.setAttribute("aria-expanded", String(expand));
  for (const element of Array.from(document.body.children)) {
    if (
      !(element instanceof HTMLElement) ||
      element === glassesControlPanel ||
      element.tagName === "SCRIPT"
    ) {
      continue;
    }
    element.inert = expand;
  }
  if (previewTapTimer) {
    window.clearTimeout(previewTapTimer);
    previewTapTimer = undefined;
  }
  lastPreviewTapAt = 0;
  requestAnimationFrame(() => glassesExpand.focus());
}

function updatePreviewSelection(): void {
  if (!previewListItems || previewListItems.length === 0) {
    previewSelection.textContent = "No list selection";
    return;
  }
  previewCursor = Math.min(
    Math.max(0, previewCursor),
    previewListItems.length - 1,
  );
  previewSelection.textContent = `Preview ${previewCursor + 1}/${previewListItems.length} · ${previewListItems[previewCursor]}`;
  renderPreviewList();
}

function pulse(ms = 10): void {
  try {
    navigator.vibrate?.(ms);
  } catch {
    // Haptics are optional.
  }
}

function simulate(action: "up" | "down" | "click" | "double"): void {
  if (previewTapTimer) {
    window.clearTimeout(previewTapTimer);
    previewTapTimer = undefined;
  }
  lastPreviewTapAt = 0;
  pulse(action === "double" ? 20 : action === "click" ? 12 : 8);
  if (action === "double") {
    back();
    return;
  }
  if (state.screen === "chat") {
    if (action === "up") moveChatLine(-1);
    else if (action === "down") moveChatLine(1);
    else handleTextClick();
    return;
  }
  if (state.screen === "image") {
    if (action === "up") panImage(-1);
    else if (action === "down") panImage(1);
    else handleTextClick();
    return;
  }
  if (state.screen === "answer-review-text") {
    if (action === "up") moveReaderLine(-1);
    else if (action === "down") moveReaderLine(1);
    return;
  }
  if (state.screen === "answer-sent") {
    if (action === "click") handleTextClick();
    return;
  }
  if (state.screen === "pairing") {
    pairingCodeInput.focus();
    return;
  }
  if (!mirrorActive || !previewListItems || previewListItems.length === 0) {
    return;
  }
  if (action === "up" || action === "down") {
    moveMirror(action === "up" ? -1 : 1);
    return;
  }
  handleListClick(previewCursor);
}

function menuEntries(): MenuEntry[] {
  return menuForScreen(state.screen, {
    speech: speechAvailable,
    reading: speechState !== "idle",
    retry: Boolean(speechFallbackItem && speechAvailable),
    dismissError: Boolean(currentErrorAttention()),
    images: transcriptImages().length,
    imageFit: state.imageFit,
    imageCanFitWidth:
      state.screen === "image" &&
      !state.imageLoading &&
      state.imageError === undefined &&
      state.imageCanFitWidth,
  });
}

function menuSignature(entries: MenuEntry[]): string {
  return entries.map((entry) => `${entry.id}:${entry.label}`).join("|");
}

function menuObjectForScreen(): MenuContainerProperty | undefined {
  const entries = menuEntries();
  if (entries.length === 0) return undefined;
  return new MenuContainerProperty({
    menuItems: entries.map(
      (entry) =>
        new MenuItemProperty({ itemName: entry.label, itemID: entry.id }),
    ),
  });
}

function showPage(page: RebuildPageContainer): Promise<void> {
  if (!bridge) return Promise.resolve();
  const mirrored = mirrorListPage(page);
  if (mirrored) {
    page = mirrored.page;
    mirrorActive = true;
    lastMirrorBody = mirrored.body;
  } else {
    mirrorActive = false;
    mirrorItems = undefined;
    lastMirrorBody = "";
  }
  // The menu is declared with the page: every rebuild must carry it forward or
  // the OS drops the app's items.
  const menu = menuObjectForScreen();
  if (menu) page.menuObject = menu;
  paintedMenu = menuSignature(menuEntries());
  const generation = ++paintGeneration;
  const epochAtPaint = mirrorEpoch;
  const paint = paintQueue.then(() =>
    rebuildPage(page, generation, epochAtPaint),
  );
  paintQueue = paint.catch(() => undefined);
  return paint;
}

function createPageFromRebuild(
  page: RebuildPageContainer,
): CreateStartUpPageContainer {
  return new CreateStartUpPageContainer({
    containerTotalNum: page.containerTotalNum,
    listObject: page.listObject,
    textObject: page.textObject,
    imageObject: page.imageObject,
    menuObject: page.menuObject,
  });
}

/**
 * Write a full page, choosing create vs rebuild from host session state.
 *
 * `createStartUpPageContainer` is only valid once per host plugin session. A
 * loader launch or a foreground return reuses that session, so try a full
 * replace first when the host may already have a page, and fall back to create
 * when the assumption was stale.
 */
async function sendPage(page: RebuildPageContainer): Promise<void> {
  if (!bridge) return;
  if (pageReady) {
    await bridge.rebuildPageContainer(page);
    return;
  }
  if (pageMayAlreadyExist) {
    pageMayAlreadyExist = false;
    try {
      if (await bridge.rebuildPageContainer(page)) {
        pageReady = true;
        return;
      }
    } catch (error) {
      log(`Initial rebuild failed, trying create: ${errorMessage(error)}`);
    }
  }
  const result = await bridge.createStartUpPageContainer(
    createPageFromRebuild(page),
  );
  if (result !== 0) {
    log(`Display create failed: ${result}`);
  }
  pageReady = true;
}

async function rebuildPage(
  page: RebuildPageContainer,
  generation: number,
  epochAtPaint: number,
): Promise<void> {
  if (!bridge) return;
  const started = performance.now();
  try {
    await sendPage(page);
    // A rebuild redeclares the containers; the next incremental update must
    // write both.
    lastChatBody = "";
    lastChatFooter = "";
    frameCount += 1;
    lastFrameMs = Math.round(performance.now() - started);
    updateBridgeStats();
    if (generation === paintGeneration) {
      // The painted body came from queue time. If the marker moved since then,
      // rewrite it now; otherwise just forget the cached body so the next move
      // writes it.
      lastMirrorBody = "";
      if (epochAtPaint !== mirrorEpoch) refreshMirrorBody();
    }
  } catch (error) {
    log(`Display update failed: ${errorMessage(error)}`);
  }
}

function byId<T extends HTMLElement>(id: string): T {
  const element = document.getElementById(id);
  if (!element) throw new Error(`Missing #${id}`);
  return element as T;
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

function setupPhone(): void {
  replySeparate.addEventListener("change", () => {
    if (replySeparate.checked && replySettingsView && !replySettingsView.g2Reply) {
      const config = replySettingsView.reply;
      replyEnabled.checked = config.enabled;
      replyDisableThinking.checked = config.disableThinking;
      replyBaseUrl.value = config.baseUrl;
      ensureReplyModelOption(config.model);
      replyTimeout.value = String(config.timeoutMs);
      replyApiKey.value = "";
    }
    syncReplySettingsFields();
    replyStatus.textContent = "";
    replyStatus.className = "status";
  });
  replyEnabled.addEventListener("change", () => {
    syncReplySettingsFields();
    replyStatus.textContent = "";
    replyStatus.className = "status";
  });
  replySaveButton.addEventListener("click", () => void saveReplySettings());
  replyModelsButton.addEventListener("click", () => void loadReplyModels());
  byId<HTMLSpanElement>("app-version").textContent = `v${APP_VERSION}`;
  byId<HTMLSpanElement>("hub-origin").textContent = hubBaseURL() || "same origin";
  pairingToggle.addEventListener("click", () => {
    pairingExpanded = true;
    setPairingCollapsed(false);
    pairingCodeInput.focus();
  });
  const token = byId<HTMLInputElement>("hub-token");
  if (storedToken) token.placeholder = "Saved token";
  const canScan = canScanPairingQr();
  pairScan.hidden = !canScan;
  pairScanNote.hidden = canScan;
  pairButton.addEventListener("click", () => {
    void pairWithCode(pairingCodeInput.value);
  });
  pairingCodeInput.addEventListener("keydown", (event) => {
    if (event.key !== "Enter") return;
    event.preventDefault();
    void pairWithCode(pairingCodeInput.value);
  });
  pairScan.addEventListener("click", () => {
    void togglePairScan();
  });
  byId<HTMLButtonElement>("connect").addEventListener("click", () => {
    void connect();
  });
  phoneText.addEventListener("input", syncPhoneSession);
  phoneSessionSelect.addEventListener("change", () =>
    selectPhoneCompose(phoneSessionSelect.value),
  );
  phoneSend.addEventListener("click", () => {
    void sendPhone();
  });
  phoneViewImage.addEventListener("click", () => {
    openImages(state.screen === "reply" ? "reply" : "chat");
  });
  byId<HTMLButtonElement>("phone-refresh").addEventListener("click", () => {
    void refreshCurrent();
  });
  phoneFormSubmit.addEventListener("click", () => void submitPhoneForm());
  phoneFormCancel.addEventListener("click", () => cancelPhoneForm());
  phoneRelaySend.addEventListener("click", () => void sendPhoneRelay());
  phoneRelayCancel.addEventListener("click", () => void cancelPhoneRelay());
  phoneRelayClose.addEventListener("click", () => closePhoneRelay());
  phoneBatchSend.addEventListener("click", () => void sendBatchAnswers());
  phoneQuestionType.addEventListener("click", () => focusPhoneAnswerMode());
  sessionFilterReset.addEventListener("click", () => resetHiddenSections());
  byId<HTMLButtonElement>("sim-up").addEventListener("click", () => simulate("up"));
  byId<HTMLButtonElement>("sim-down").addEventListener("click", () => simulate("down"));
  byId<HTMLButtonElement>("sim-click").addEventListener("click", () => simulate("click"));
  byId<HTMLButtonElement>("sim-double").addEventListener("click", () => simulate("double"));
  previewMenuButton.addEventListener("click", () => {
    previewMenuOpen = !previewMenuOpen;
    renderPreviewMenu();
    if (previewMenuOpen) {
      previewMenuItems.querySelector("button")?.focus();
    }
  });
  previewMenuClose.addEventListener("click", () => {
    previewMenuOpen = false;
    renderPreviewMenu();
    previewMenuButton.focus();
  });
  glassesPreview.addEventListener("click", handlePreviewClick);
  glassesPreview.addEventListener("pointerdown", beginPreviewGesture);
  glassesPreview.addEventListener("pointerup", endPreviewGesture);
  glassesPreview.addEventListener("pointercancel", cancelPreviewGesture);
  glassesExpand.addEventListener("click", () => toggleGlassesExpanded());
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && previewMenuOpen) {
      event.preventDefault();
      previewMenuOpen = false;
      renderPreviewMenu();
      previewMenuButton.focus();
      return;
    }
    if (event.key === "Escape" && glassesExpanded) {
      event.preventDefault();
      toggleGlassesExpanded(false);
    }
  });
  renderSessionFilter();
  syncPhoneSession();
}

async function sendPhone(): Promise<void> {
  const text = phoneText.value.trim();
  const target = phoneTargetRef();
  if (!text || !client || !target || state.messageBusy) return;
  const targetIsCurrent = target === state.sessionRef;
  phoneSend.disabled = true;

  if (state.answerMode && state.question && targetIsCurrent) {
    await sendAnswer(text, "phone");
    syncPhoneSession();
    return;
  }

  state.messageBusy = true;
  setPhoneStatus("Sending…");
  try {
    const idempotencyKey = messageKeyFor(text);
    const payload: SendInput = { text };
    trackPendingSend(payload, idempotencyKey, target, phoneTargetTitle(target));
    await client.sendMessage(target, payload, {
      idempotencyKey,
      signal: sendSignal(),
    });
    clearPendingSend(idempotencyKey);
    markRequestSuccess();
    setPhoneStatus(targetIsCurrent ? "Sent." : `Sent to ${phoneTargetTitle(target)}.`);
    phoneText.value = "";
    state.messageKey = undefined;
    state.messageKeyText = undefined;
    if (targetIsCurrent) {
      state.screen = "chat";
      await loadChat(false);
      await loadQuestion(target);
    }
  } catch (error) {
    if (isAuthFailure(error)) {
      showFailure(error, {
        returnScreen: "chat",
        retry: () => sendPhone(),
      });
      return;
    }
    setPhoneStatus(failureMessage(error), true);
  } finally {
    state.messageBusy = false;
    syncPhoneSession();
  }
}

function syncReplySettingsFields(): void {
  const separate = replySeparate.checked;
  const enabled = replyEnabled.checked;
  const view = replySettingsView;
  const effective = view?.g2Reply ?? view?.reply;
  replyEnabledRow.hidden = !separate;
  replyFields.hidden = !separate || !enabled;
  replyModelsButton.hidden = !separate || !enabled;
  replyInherited.hidden = separate;
  if (!separate && effective) {
    replyInherited.textContent = `Using the hub's web reply settings · ${effective.enabled ? "enabled" : "disabled"} · ${
      effective.model.trim() || "no model"
    }`;
  }
  if (effective) {
    const savedKey = separate
      ? Boolean(view?.g2Reply?.hasApiKey ?? view?.reply.hasApiKey)
      : Boolean(view?.reply.hasApiKey);
    replyKeyNote.textContent = savedKey
      ? "API key (saved; leave blank to keep)"
      : "API key (optional)";
    replyApiKey.placeholder = savedKey ? "••••••••" : "No key required";
  }
}

function ensureReplyModelOption(value: string): void {
  const model = value.trim();
  if (
    model &&
    ![...replyModel.options].some((option) => option.value === model)
  ) {
    replyModel.append(new Option(model, model));
  }
  if (
    !model &&
    ![...replyModel.options].some((option) => option.value === "")
  ) {
    replyModel.prepend(new Option("Select a model", ""));
  }
  replyModel.value = model;
}

function setReplyModelOptions(models: string[]): void {
  const current = replyModel.value.trim();
  const values =
    current && !models.includes(current) ? [current, ...models] : [...models];
  const placeholder = current ? [] : [new Option("Select a model", "")];
  replyModel.replaceChildren(
    ...placeholder,
    ...values.map((model) => new Option(model, model)),
  );
  replyModel.value = current;
}

function fillReplySettings(view: AssistantView): void {
  replySettingsView = view;
  const separate = Boolean(view.g2Reply);
  const config = view.g2Reply ?? view.reply;
  replySeparate.checked = separate;
  replyEnabled.checked = config.enabled;
  replyDisableThinking.checked = config.disableThinking;
  replyBaseUrl.value = config.baseUrl;
  ensureReplyModelOption(config.model);
  replyTimeout.value = String(config.timeoutMs);
  replyApiKey.value = "";
  syncReplySettingsFields();
}

async function loadReplySettings(): Promise<void> {
  if (!client) {
    replyStatus.textContent = "Connect this phone to configure reply suggestions.";
    replyStatus.className = "status";
    replySaveButton.disabled = true;
    replyFields.hidden = true;
    replyEnabledRow.hidden = true;
    replyModelsButton.hidden = true;
    replyInherited.hidden = false;
    replyInherited.textContent = "";
    return;
  }
  replyStatus.textContent = "Loading…";
  replyStatus.className = "status";
  replySaveButton.disabled = true;
  try {
    const view = await client.assistantSettings();
    fillReplySettings(view);
    replyStatus.textContent = "";
  } catch (error) {
    replyStatus.textContent = failureMessage(error);
    replyStatus.className = "status error";
  } finally {
    replySaveButton.disabled = false;
  }
}

async function saveReplySettings(): Promise<void> {
  if (!client || replySettingsBusy) return;
  replySettingsBusy = true;
  replySaveButton.disabled = true;
  replyStatus.textContent = "Saving…";
  replyStatus.className = "status";
  try {
    const timeout = Math.max(
      1_000,
      Math.min(60_000, Number(replyTimeout.value) || 8_000),
    );
    const input = replySeparate.checked
      ? {
          enabled: replyEnabled.checked,
          baseUrl: replyBaseUrl.value.trim(),
          model: replyModel.value.trim(),
          timeoutMs: timeout,
          disableThinking: replyDisableThinking.checked,
          ...(replyApiKey.value.trim()
            ? { apiKey: replyApiKey.value.trim() }
            : {}),
        }
      : null;
    const view = await client.saveG2ReplySettings(input);
    fillReplySettings(view);
    replyAvailable = replyModelConfigured(view);
    replyStatus.textContent = "Reply suggestions saved.";
  } catch (error) {
    replyStatus.textContent = failureMessage(error);
    replyStatus.className = "status error";
  } finally {
    replySettingsBusy = false;
    replySaveButton.disabled = false;
  }
}

async function loadReplyModels(): Promise<void> {
  if (!client || replySettingsBusy) return;
  replyStatus.textContent = "Loading models…";
  replyStatus.className = "status";
  try {
    const result = await client.assistantModels("reply-g2");
    setReplyModelOptions(result.data);
    replyStatus.textContent = `Loaded ${result.data.length} model${result.data.length === 1 ? "" : "s"}.`;
  } catch (error) {
    replyStatus.textContent = failureMessage(error);
    replyStatus.className = "status error";
  }
}

async function refreshCurrent(): Promise<void> {
  if (!client) return;
  void refreshPhoneSessions();
  if (state.screen === "chat" && state.sessionRef) {
    await loadChat(false);
    await loadQuestion(state.sessionRef);
  } else if (state.screen === "sessions") {
    await openSessions();
  } else if (state.screen === "settings") {
    await refreshSettings();
  } else {
    await refreshInbox();
    if (state.screen === "home") render();
  }
}

function reloadApp(): void {
  // A fresh query string forces the webview to fetch the document again
  // instead of reusing a cached HTML shell that still points at old assets.
  const url = new URL(window.location.href);
  url.searchParams.set("reload", String(Date.now()));
  window.location.replace(url.toString());
}

async function refreshSettings(): Promise<void> {
  if (!client || state.settingsBusy) return;
  state.settingsBusy = true;
  state.settingsNotice = "Refreshing…";
  render();
  try {
    await client.scanHandoffs().catch(() => undefined);
    await refreshInbox();
    if (state.failure) {
      state.settingsNotice = `Refresh failed · ${state.failure.short}`;
    } else {
      state.lastRefreshAt = Date.now();
      state.settingsNotice = "Refreshed just now.";
    }
  } catch (error) {
    state.settingsNotice = `Refresh failed · ${failureMessage(error)}`;
  } finally {
    state.settingsBusy = false;
    if (state.screen === "settings") render();
  }
}

async function init(): Promise<void> {
  setupPhone();
  setupLoaderReturn();
  try {
    const result = await Promise.race([
      waitForEvenAppBridge(),
      new Promise<undefined>((resolve) =>
        setTimeout(() => resolve(undefined), 2_500),
      ),
    ]);
    if (!result) {
      bridgeStatus.textContent =
        "No Even Hub bridge detected. Open the app through Even Hub or the simulator.";
      glassesControlStatus.textContent =
        "Glasses bridge unavailable. Open this page in Even Hub or the simulator.";
      log("Bridge not available");
      return;
    }
    bridge = result;
    bridgeStatus.textContent = "Connected to Even Hub bridge.";
    glassesControlStatus.textContent = "Glasses bridge connected.";
    log("Bridge ready");
    await sendPage(
      new RebuildPageContainer({
        containerTotalNum: 1,
        textObject: [
          new TextContainerProperty({
            xPosition: 0,
            yPosition: 0,
            width: 576,
            height: 288,
            borderWidth: 0,
            borderColor: 5,
            borderRadius: 0,
            paddingLength: 4,
            containerID: 1,
            containerName: "body",
            isEventCapture: 1,
            content: `Oktoso ${APP_VERSION}\nConnecting…`,
          }),
        ],
      }),
    );
    bridge.onEvenHubEvent(onEvenEvent);
    bridge.onLaunchSource((source) => {
      launchSource = source;
      void applyLanding();
    });
    bridge.onDeviceStatusChanged((status) => applyDeviceStatus(status));
    void bridge
      .getDeviceInfo()
      .then((info) => {
        if (info) applyDeviceStatus(info.status);
      })
      .catch(() => undefined);
    await restoreConnection();
  } catch (error) {
    bridgeStatus.textContent = `Bridge error: ${errorMessage(error)}`;
    glassesControlStatus.textContent = "Glasses bridge error.";
    log(`Bridge error: ${errorMessage(error)}`);
  }
}

document.addEventListener("visibilitychange", () => {
  syncConnectionActivity();
});

window.addEventListener("pagehide", () => {
  if (leaveTimer) {
    clearTimeout(leaveTimer);
    leaveTimer = undefined;
  }
  if (leavingToLoader) {
    try {
      sessionStorage.removeItem(LOADER_SESSION_FLAG);
    } catch {
      // Nothing else to clean up.
    }
  }
});

window.addEventListener("beforeunload", () => {
  stopPolling();
  flushEventSeq();
  eventController?.abort();
  if (voiceTimer) clearTimeout(voiceTimer);
  if (leaveTimer) clearTimeout(leaveTimer);
  if (voiceActive) void bridge?.audioControl(false);
  readAloud.stop();
});

void init();
