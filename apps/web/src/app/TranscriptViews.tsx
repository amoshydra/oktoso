import {
  memo,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import type {
  BranchPoint,
  Handoff,
  Message,
  MessagePart,
  ModelOption,
  Provider,
  Session,
  SessionLineage,
  SessionLineageNode,
} from "@amoshydra/oktoso-contracts";
import type { HubClient } from "@amoshydra/oktoso-client";
import { ActivityDiff } from "./ActivityDiff";
import { formatContextReading, type ContextReading } from "./context-usage";
import { originLabel } from "./session-context";
import { removeSessionCache } from "./offline-cache";
import { removeTranscriptCache } from "./transcript-cache";
import { removePersistedTranscript } from "./persisted-transcript";
import { selectShellOutput } from "./shell-output";
import { ActivityTiles as ActivityGrid } from "./ActivityTiles";
import { loadProxyImageSource } from "./image-loading";
import { useNow } from "./use-now";
import { useThrottledStreamText } from "./use-throttled-stream-text";
import {
  flattenActivity,
  itemsFromChatSteps,
} from "./activity-model";
import {
  pauseSpeech,
  playSpeech,
  resumeSpeech,
  stopSpeech,
  useSpeechPlayback,
} from "./speech";
import {
  compactionPart,
  liveActivityStep,
  messageSegments,
  shellPart,
  syntheticPart,
  stepsFromMessages,
  stepsFromParts,
  subagentRef,
  type ActivityStep,
  type StepStatus,
} from "./activity";
import { messageCopyText } from "./chat-actions";
import { copyTextToClipboard } from "./clipboard";
import { downloadAttachment, saveBlob } from "./download";
import { Icon, type IconName } from "./Icon";
import { buildLineageTree, type LineageKind, type LineageTreeNode } from "./lineage-tree";
import { QuestionAnswerCard } from "./InboxView";
import { Markdown } from "./Markdown";
import {
  RetryReviewPanel,
  retryPartialOutput,
  useRetryReview,
} from "./RetryReview";
import { formatBytes, formatChars, formatDuration } from "./metrics";
import { optimisticSend } from "./optimistic";
import { answeredQuestions } from "./question-answer";
import { TicketMedia } from "./TicketMedia";
import { INLINE_LIMIT, lineCount, READER_LIMIT } from "./payload";
import { openPayload } from "./payload-store";
import { openViewer } from "./viewer-store";
import {
  collectToolImages,
  sanitizeToolOutput,
  toolOutputText,
} from "./tool-images";
import {
  resolveSessionResource,
  sessionFileTarget,
  type ResourceContext,
  type SessionFileTarget,
} from "./urls";
import {
  dateLabel,
  Detail,
  formatDateTime,
  formatJson,
  formatTime,
  formatTokenSummary,
  providerErrorMessage,
  providerLabel,
  safeExternalURL,
  statusLabel,
} from "./app-helpers";
import { activityTimeLabel } from "./assistant-meta";

export type TranscriptItem =
  | { kind: "message"; message: Message }
  | {
      kind: "activity";
      messages: Message[];
      key: string;
    }
  | { kind: "compaction"; message: Message; key: string }
  | { kind: "shell"; message: Message; key: string }
  | { kind: "synthetic"; message: Message; key: string }
  | { kind: "handoff"; handoff: Handoff; key: string }
  | { kind: "date"; at: number; key: string };

export type HandoffAutoStatus =
  | "loading"
  | "unavailable"
  | "off"
  | "paused"
  | "on";

export function HandoffCard(props: {
  handoff: Handoff;
  draft: string;
  busy: boolean;
  onChange: (value: string) => void;
  onSend: () => void;
  onCancel: () => void;
}) {
  const { handoff } = props;
  const [expanded, setExpanded] = useState(false);
  const failed = handoff.status === "failed";
  const sent = handoff.status === "sent";
  const sending = handoff.status === "sending";
  const longMessage = sent && handoff.message.length > 800;
  return (
    <section
      className="handoff-card"
      data-status={handoff.status}
      aria-label={
        sent
          ? `Handoff to ${handoff.targetTitle}, sent`
          : `Handoff to ${handoff.targetTitle}`
      }
    >
      <div className="attention-top">
        <span className="type-badge handoff">Handoff</span>
        <span className="attention-provider">From this session</span>
        <span className={`handoff-status ${handoff.status}`}>
          {sent ? "Sent" : failed ? "Failed" : sending ? "Sending" : "Pending"}
        </span>
      </div>
      <div className="handoff-target-title">To {handoff.targetTitle}</div>
      <p className="handoff-meta">
        {handoff.targetProject ?? handoff.targetProviderID} ·{" "}
        {handoff.targetRef}
      </p>
      {sent ? (
        <>
          <p
            className={`handoff-message-read${longMessage && !expanded ? " clamped" : ""}`}
          >
            {handoff.message}
          </p>
          {longMessage ? (
            <button
              className="text-button handoff-message-toggle"
              type="button"
              aria-expanded={expanded}
              onClick={() => setExpanded((value) => !value)}
            >
              {expanded ? "Show less" : "Show full message"}
            </button>
          ) : null}
        </>
      ) : (
        <textarea
          className="handoff-message"
          value={props.draft}
          rows={3}
          aria-label={`Handoff message to ${handoff.targetTitle}`}
          disabled={sending}
          onChange={(event) => props.onChange(event.currentTarget.value)}
        />
      )}
      {handoff.reason ? (
        <p className="handoff-reason">Why: {handoff.reason}</p>
      ) : null}
      {handoff.autoApprovalReason ? (
        <p className="handoff-reason">{handoff.autoApprovalReason}</p>
      ) : null}
      {handoff.evidence ? (
        <p className="handoff-evidence">Evidence: {handoff.evidence}</p>
      ) : null}
      {failed && handoff.error ? (
        <p className="handoff-error" role="alert">
          {handoff.error}
        </p>
      ) : null}
      {sent ? (
        <>
          <p className="handoff-sent-time">
            Sent {formatDateTime(handoff.sentAt ?? handoff.updatedAt)}
          </p>
          {handoff.receiptQueuedAt ? (
            <p className="handoff-receipt-note">
              Session receipt queued for its next turn.
            </p>
          ) : null}
        </>
      ) : (
        <div className="handoff-actions">
          <button
            className="btn primary small"
            type="button"
            disabled={
              props.busy || sending || props.draft.trim().length === 0
            }
            onClick={props.onSend}
          >
            {props.busy || sending
              ? "Sending…"
              : failed
                ? "Retry handoff"
                : "Send handoff"}
          </button>
          <button
            className="btn small"
            type="button"
            disabled={props.busy || sending}
            onClick={props.onCancel}
          >
            Cancel
          </button>
        </div>
      )}
    </section>
  );
}

/**
 * A sent handoff as an ordinary transcript row.
 *
 * The pending card owns approval; once sent, the receipt is a hub-owned
 * message after the latest turn, not a card with actions.
 */
export function HandoffMessage({
  handoff,
  autoBusy,
  autoStatus = "loading",
  onAutoChange,
  onOpenAutoSettings,
}: {
  handoff: Handoff;
  autoBusy?: boolean;
  autoStatus?: HandoffAutoStatus;
  onAutoChange?: (value: boolean) => void;
  onOpenAutoSettings?: () => void;
}) {
  const [expanded, setExpanded] = useState(false);
  const longMessage = handoff.message.length > 800;
  const at = handoff.sentAt ?? handoff.updatedAt ?? handoff.createdAt;
  const autoActive = autoStatus === "on";
  const autoGloballyOff = autoStatus === "off" || autoStatus === "paused";
  const autoNote =
    autoStatus === "on"
      ? "The global limits still apply."
      : autoStatus === "off"
        ? handoff.autoApproveReplies === true
          ? "This thread is opted in, but automatic replies are off."
          : "Automatic replies are off. Enable them to opt this thread in."
        : autoStatus === "paused"
          ? handoff.autoApproveReplies === true
            ? "This thread is opted in, but automatic replies are paused."
            : "Automatic replies are paused."
          : autoStatus === "unavailable"
            ? "Automatic reply settings are unavailable."
            : "Checking automatic reply settings…";
  return (
    <article
      className="chat-message handoff"
      data-status="sent"
      aria-label={`Handoff to ${handoff.targetTitle}, sent`}
    >
      <div className="chat-message-role">
        <span>Handoff</span>
        <time dateTime={new Date(at).toISOString()}>{formatTime(at)}</time>
        {handoff.autoApprovedAt ? (
          <span className="handoff-auto-badge">Auto</span>
        ) : null}
      </div>
      <div className="chat-message-parts">
        <div className="handoff-message-context">
          <span className="handoff-message-target">
            To {handoff.targetTitle}
          </span>
          <span className="handoff-message-route">
            {handoff.targetProject ?? handoff.targetProviderID} ·{" "}
            {handoff.targetRef}
          </span>
        </div>
        <p
          className={`handoff-message-read${longMessage && !expanded ? " clamped" : ""}`}
        >
          {handoff.message}
        </p>
        {longMessage ? (
          <button
            className="text-button handoff-message-toggle"
            type="button"
            aria-expanded={expanded}
            onClick={() => setExpanded((value) => !value)}
          >
            {expanded ? "Show less" : "Show full message"}
          </button>
        ) : null}
        {handoff.reason ? (
          <p className="handoff-reason">Why: {handoff.reason}</p>
        ) : null}
        {handoff.evidence ? (
          <p className="handoff-evidence">Evidence: {handoff.evidence}</p>
        ) : null}
        <p className="handoff-sent-time">
          Sent {formatDateTime(at)}
          {handoff.receiptQueuedAt
            ? " · Session receipt queued for its next turn."
            : ""}
        </p>
        {handoff.replyState ? (
          <>
            <p className="handoff-reply-state">
              {handoff.replyState === "pending"
                ? `Reply waiting in ${handoff.targetTitle}`
                : handoff.replyState === "sent"
                  ? handoff.replyAutoApprovedAt
                    ? "Replied automatically"
                    : "Replied"
                  : "Reply failed"}
            </p>
            {handoff.replyState === "pending" &&
            handoff.replyAutoApprovalReason ? (
              <p className="handoff-reply-reason">
                {handoff.replyAutoApprovalReason}
              </p>
            ) : null}
          </>
        ) : null}
        {!handoff.replyTo && onAutoChange ? (
          <div className="handoff-thread-control">
            <label className="check-field handoff-auto-check">
              <input
                type="checkbox"
                checked={handoff.autoApproveReplies === true}
                disabled={autoBusy || !autoActive}
                onChange={(event) =>
                  onAutoChange(
                    (event.currentTarget as HTMLInputElement).checked,
                  )
                }
              />
              <span>
                Auto-send replies in this thread
                <span className="form-note">{autoNote}</span>
              </span>
            </label>
            {autoGloballyOff && onOpenAutoSettings ? (
              <button
                className="text-button handoff-reply-action"
                type="button"
                onClick={onOpenAutoSettings}
              >
                Open automatic reply settings
              </button>
            ) : null}
          </div>
        ) : null}
      </div>
    </article>
  );
}

export function transcriptItemAt(item: TranscriptItem): number {
  switch (item.kind) {
    case "date":
      return item.at;
    case "message":
      return item.message.createdAt;
    case "activity":
      return item.messages[0]?.createdAt ?? 0;
    case "compaction":
    case "shell":
    case "synthetic":
      return item.message.createdAt;
    case "handoff":
      return (
        item.handoff.sentAt ??
        item.handoff.updatedAt ??
        item.handoff.createdAt
      );
  }
}

/**
 * Merge sent handoff receipts into the transcript at their sent time.
 *
 * The provider transcript stays authoritative; a hub-owned receipt is a
 * message-like row, not an action card, and each receipt sorts individually
 * with the messages around it. Pending and failed handoffs are not merged:
 * they stay in the action area. Date separators are rebuilt so a receipt on a
 * day with no provider message still gets one.
 */
/** Merge pending inbox rows into the transcript by time, skipping delivered ids. */
export function mergePendingMessages(
  messages: readonly Message[],
  pending: readonly Message[],
): Message[] {
  if (pending.length === 0) return [...messages];
  const known = new Set(messages.map((message) => message.id));
  const fresh: Message[] = [];
  for (const entry of pending) {
    if (known.has(entry.id)) continue;
    known.add(entry.id);
    fresh.push(entry);
  }
  if (fresh.length === 0) return [...messages];
  return [...messages, ...fresh].sort(
    (left, right) => left.createdAt - right.createdAt,
  );
}

/** Merge pending synthetic inbox notices into the transcript by time. */
export function mergeQueuedNotices(
  messages: readonly Message[],
  notices: readonly Message[],
): Message[] {
  return mergePendingMessages(messages, notices);
}

export function mergeHandoffs(
  items: TranscriptItem[],
  handoffs: Handoff[],
): TranscriptItem[] {
  if (handoffs.length === 0) return items;
  const entries: Array<{ at: number; item: TranscriptItem; order: number }> =
    [];
  items.forEach((item, index) => {
    if (item.kind === "date") return;
    entries.push({ at: transcriptItemAt(item), item, order: index });
  });
  handoffs.forEach((handoff, index) => {
    entries.push({
      at: handoff.sentAt ?? handoff.updatedAt ?? handoff.createdAt,
      item: { kind: "handoff", handoff, key: `handoff:${handoff.id}` },
      order: items.length + index,
    });
  });
  entries.sort((left, right) => left.at - right.at || left.order - right.order);
  const merged: TranscriptItem[] = [];
  let lastDay = "";
  for (const entry of entries) {
    const day = new Date(entry.at).toDateString();
    if (day !== lastDay) {
      merged.push({ kind: "date", at: entry.at, key: `date:${day}` });
      lastDay = day;
    }
    merged.push(entry.item);
  }
  return merged;
}

export function groupTranscript(messages: Message[]): TranscriptItem[] {
  const items: TranscriptItem[] = [];
  let activity: Message[] = [];
  let lastDay = "";
  const push = (item: TranscriptItem, at: number) => {

    const day = new Date(at).toDateString();
    if (day !== lastDay) {
      items.push({ kind: "date", at, key: `date:${day}` });
      lastDay = day;
    }
    items.push(item);
  };
  const flush = () => {
    if (activity.length === 0) return;
    push(
      {
        kind: "activity",
        messages: activity,
        // Keep the disclosure mounted while new activity appends to the group.
        // Including the last message ID remounts and collapses it on every update.
        key: `activity:${activity[0]!.id}`,
      },
      activity[0]!.createdAt,
    );
    activity = [];
  };
  for (const message of messages) {
    if (compactionPart(message)) {
      flush();
      push(
        {
          kind: "compaction",
          message,
          key: `compaction:${message.id}`,
        },
        message.createdAt,
      );
    } else if (shellPart(message)) {
      flush();
      push(
        { kind: "shell", message, key: `shell:${message.id}` },
        message.createdAt,
      );
    } else if (syntheticPart(message)) {
      flush();
      push(
        { kind: "synthetic", message, key: `synthetic:${message.id}` },
        message.createdAt,
      );
    } else if (isActivityMessage(message)) {
      activity.push(message);
    } else {
      flush();
      push({ kind: "message", message }, message.createdAt);
    }
  }
  flush();
  return items;
}

const activityStepsCache = new WeakMap<
  Extract<TranscriptItem, { kind: "activity" }>,
  ActivityStep[]
>();

/**
 * Derive an activity group's steps only when its row mounts.
 *
 * `groupTranscript` still builds the full top-level row index for layout and
 * windowing, but older loaded pages must not pay for step/preview parsing until
 * the window actually renders one of their activity rows.
 */
export function activityStepsFor(
  item: Extract<TranscriptItem, { kind: "activity" }>,
): ActivityStep[] {
  let steps = activityStepsCache.get(item);
  if (!steps) {
    steps = stepsFromMessages(item.messages);
    activityStepsCache.set(item, steps);
  }
  return steps;
}

export function isActivityMessage(message: Message): boolean {
  return (
    message.role === "assistant" &&
    !message.metadata?.error &&
    message.parts.length > 0 &&
    message.parts.every((part) => {
      if (part.type === "tool" && answeredQuestions(part)) return false;
      return (
        part.type === "reasoning" ||
        part.type === "tool" ||
        part.type === "unknown"
      );
    })
  );
}

export function CopyMessageButton(props: { text: string }) {
  const [state, setState] = useState<"idle" | "copied" | "error">("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  const reset = () => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => setState("idle"), 2_000);
  };

  const copy = async () => {
    const copied = await copyTextToClipboard(props.text);
    setState(copied ? "copied" : "error");
    reset();
  };

  return (
    <>
      <button
        className="message-action"
        type="button"
        data-copied={state === "copied" ? "true" : undefined}
        onClick={() => void copy()}
      >
        {state === "copied"
          ? "Copied"
          : state === "error"
            ? "Copy failed"
            : "Copy"}
      </button>
      <span className="sr-only" role="status" aria-live="polite">
        {state === "copied"
          ? "Copied to clipboard"
          : state === "error"
            ? "Copy failed"
            : ""}
      </span>
    </>
  );
}

export function SpeechButton(props: {
  client: HubClient;
  sessionRef: string;
  sessionTitle: string;
  messageId: string;
  text: string;
}) {
  const playback = useSpeechPlayback();
  const active = playback?.messageId === props.messageId;
  const phase = active ? playback.phase : undefined;
  const preparing =
    phase === "preparing" ||
    phase === "synthesizing" ||
    phase === "buffering" ||
    phase === "starting";
  const label = preparing
    ? "Preparing…"
    : phase === "playing"
      ? "Pause"
      : phase === "paused"
        ? "Resume"
        : phase === "finished"
          ? "Replay"
          : phase === "error"
            ? "Retry"
            : "Listen";

  const press = () => {
    if (preparing) {
      stopSpeech();
      return;
    }
    if (phase === "playing") {
      pauseSpeech();
      return;
    }
    if (phase === "paused" || phase === "finished") {
      resumeSpeech();
      return;
    }
    void playSpeech(props.client, {
      messageId: props.messageId,
      sessionRef: props.sessionRef,
      sessionTitle: props.sessionTitle,
      text: props.text,
    });
  };

  return (
    <button
      className="message-action"
      type="button"
      aria-label={
        preparing
          ? "Cancel read-aloud"
          : phase === "playing"
            ? "Pause read-aloud"
            : phase === "paused"
              ? "Resume read-aloud"
              : phase === "finished"
                ? "Replay read-aloud"
                : phase === "error"
                  ? "Retry read-aloud"
                  : "Listen to reply"
      }
      onClick={press}
    >
      {label}
    </button>
  );
}

export function BranchPicker(props: {
  point: BranchPoint;
  busy: boolean;
  onSwitch: (siblingId: string) => void;
}) {
  const { point } = props;
  const noun = point.role === "user" ? "Message" : "Response";
  const nounLower = noun.toLowerCase();
  return (
    <div
      className="message-branch"
      role="group"
      aria-label={`${noun} ${point.index + 1} of ${point.count}`}
    >
      <button
        className="message-branch-button"
        type="button"
        aria-label={`Previous ${nounLower}`}
        disabled={props.busy || point.index <= 0}
        onClick={() => {
          const sibling = point.siblingIds[point.index - 1];
          if (sibling) props.onSwitch(sibling);
        }}
      >
        <Icon name="chevron-left" size={16} />
      </button>
      <span className="message-branch-count" aria-hidden="true">
        {point.index + 1} / {point.count}
      </span>
      <span className="sr-only">
        {noun} {point.index + 1} of {point.count}
      </span>
      <button
        className="message-branch-button"
        type="button"
        aria-label={`Next ${nounLower}`}
        disabled={props.busy || point.index >= point.count - 1}
        onClick={() => {
          const sibling = point.siblingIds[point.index + 1];
          if (sibling) props.onSwitch(sibling);
        }}
      >
        <Icon name="chevron-right" size={16} />
      </button>
    </div>
  );
}

function TranscriptMessageImpl(props: {
  message: Message;
  focused?: boolean;
  client: HubClient;
  sessionRef: string;
  sessionTitle: string;
  resource: ResourceContext;
  branchPoint?: BranchPoint;
  branchBusy?: boolean;
  onSwitchBranch?: (point: BranchPoint, siblingId: string) => void;
  canRetry?: boolean;
  retryBusy?: boolean;
  onRetry?: (messageId: string) => void | Promise<void>;
  retryPrompt?: Message;
  retryModels?: ModelOption[];
  retryModelValue?: string;
  retryModelLabel?: string;
  retryModelBusy?: boolean;
  retryModelError?: string;
  onRetryModelChange?: (model: string) => void;
  onRetryOptimistic?: (message: Message) => void;
  onDiscardOptimistic?: (message: Message) => void;
  canContinue?: boolean;
  continueBusy?: boolean;
  onContinue?: (messageId: string) => void;
  canEdit?: boolean;
  editMode?: "branch" | "fork";
  onEdit?: (message: Message) => void;
  editing?: boolean;
  editText?: string;
  editBusy?: boolean;
  editError?: string;
  editDraftStatus?: string;
  onEditTextChange?: (value: string) => void;
  onSaveEdit?: () => void;
  onCancelEdit?: () => void;
  suppressError?: boolean;
  onPreviewFile?: (path: string) => void;
  onOpenSession?: (ref: string) => void;
  onStepOpenChange?: (ownerID: string, open: boolean) => void;
  subagentStatus?: Record<string, Session["status"] | "unknown">;
  speechEnabled?: boolean;
  focusPartId?: string;
  focusToken?: number;
}) {
  const message = props.message;
  // Keep the provider's part order. A final answer is normally emitted after
  // its reasoning and tools, so moving every step to the bottom put the
  // reasoning below the answer it produced.
  const segments = useMemo(
    () => messageSegments(message.parts),
    [message.parts],
  );
  const send = optimisticSend(message);
  const branchEdit = props.editMode === "branch";
  const copyText =
    message.role === "assistant" && !message.streaming
      ? messageCopyText(message)
      : "";
  const editCopy = message.role === "user" ? messageCopyText(message) : "";
  const showEdit = Boolean(
    props.canEdit && editCopy && !send && !props.editing,
  );
  const sourceText = message.role === "assistant" ? copyText : editCopy;
  const largeSource = Boolean(
    sourceText && sourceText.length > INLINE_LIMIT && sourceText.length <= READER_LIMIT,
  );
  const [showSource, setShowSource] = useState(false);
  const reviewId = `retry-review-${message.id}`;
  const isErrorMessage = Boolean(message.metadata?.error);
  const review = useRetryReview({
    client: props.client,
    sessionRef: props.sessionRef,
    messageId: message.id,
    enabled: Boolean(props.canRetry && props.onRetry),
    onRetry: props.onRetry ?? (() => undefined),
  });
  const reviewConfig = {
    messageId: message.id,
    prompt: props.retryPrompt,
    failedModel: message.usage?.model,
    partial: retryPartialOutput(message),
    isError: isErrorMessage,
    model: {
      value: props.retryModelValue ?? "",
      label: props.retryModelLabel ?? props.retryModelValue ?? "",
      choices: props.retryModels ?? [],
      busy: props.retryModelBusy,
      error: props.retryModelError,
      onChange: (model: string) => props.onRetryModelChange?.(model),
    },
    canEdit: Boolean(props.canEdit && props.onEdit),
    onEdit: props.onEdit,
    onContinue:
      isErrorMessage && props.canContinue && props.onContinue
        ? () => props.onContinue?.(message.id)
        : undefined,
    continueBusy: props.continueBusy,
  };
  const showRegenerate = Boolean(
    props.canRetry &&
      props.onRetry &&
      copyText &&
      !isErrorMessage &&
      !review.open,
  );
  return (
    <article
      id={`message-${message.id}`}
      className={`chat-message ${message.role}${props.focused ? " is-focused" : ""}`}
    >
      <div className="chat-message-role">
        <span>{message.role === "user" ? "You" : "Agent"}</span>
        <time dateTime={new Date(message.createdAt).toISOString()}>
          {formatDateTime(message.createdAt)}
        </time>
        {message.streaming ? (
          <span className="streaming-label">streaming</span>
        ) : null}
      </div>
      <div className="chat-message-parts">
        {props.editing ? (
          <div className="message-edit">
            <textarea
              aria-label="Edit message"
              value={props.editText ?? ""}
              onChange={(event) =>
                props.onEditTextChange?.(event.currentTarget.value)
              }
              rows={4}
              autoFocus
              disabled={props.editBusy}
            />
            <p className="message-edit-note">
              {branchEdit
                ? "Saves an edited message in this chat and regenerates the answer. Attachments stay with the message."
                : "Saves to a new forked session. Attachments are not carried over."}
            </p>
            {props.editDraftStatus ? (
              <p className="form-note" role="status">
                {props.editDraftStatus}
              </p>
            ) : null}
            {props.editError ? (
              <div className="form-error" role="alert">
                {props.editError}
              </div>
            ) : null}
            <div className="message-edit-actions">
              <button
                className="btn small"
                type="button"
                disabled={props.editBusy}
                onClick={props.onCancelEdit}
              >
                Cancel
              </button>
              <button
                className="btn primary small"
                type="button"
                disabled={props.editBusy || !props.editText?.trim()}
                onClick={props.onSaveEdit}
              >
                {props.editBusy
                  ? branchEdit
                    ? "Saving…"
                    : "Forking…"
                  : branchEdit
                    ? "Save & resend"
                    : "Save & fork"}
              </button>
            </div>
          </div>
        ) : showSource && sourceText ? (
          <div className="message-source">
            <div className="message-source-head">Raw source</div>
            <pre>{sourceText}</pre>
          </div>
        ) : (
          <>
            {message.metadata?.error && !props.suppressError ? (
              <>
                <div className="message-error" role="alert">
                  <span className="message-error-label">Provider error</span>
                  <p>{providerErrorMessage(message.metadata.error)}</p>
                  {!review.open ? (
                    <div className="message-error-actions">
                      {props.canRetry ? (
                        <button
                          className="btn small"
                          type="button"
                          ref={review.triggerRef}
                          aria-expanded={review.open}
                          aria-controls={reviewId}
                          disabled={Boolean(props.retryBusy)}
                          onClick={review.start}
                        >
                          {props.retryBusy ? "Retrying…" : "Retry turn"}
                        </button>
                      ) : null}
                      {props.canContinue ? (
                        <button
                          className="btn small secondary"
                          type="button"
                          disabled={props.continueBusy}
                          onClick={() => props.onContinue?.(message.id)}
                        >
                          {props.continueBusy ? "Sending…" : "Continue"}
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                </div>
                {review.open ? (
                  <RetryReviewPanel
                    id={reviewId}
                    title="Retry turn"
                    review={review}
                    config={reviewConfig}
                  />
                ) : null}
              </>
            ) : null}
            {message.parts.length === 0 && !message.metadata?.error ? (
              <div className="message-empty">No content</div>
            ) : message.parts.length === 0 && props.suppressError ? (
              <div className="message-empty">
                Provider error reported below.
              </div>
            ) : (
              <>
                {segments.map((segment, segmentIndex) =>
                  segment.kind === "content" ? (
                    segment.parts.map((part, index) => (
                      <MessagePartView
                        part={part}
                        key={`content:${segmentIndex}:${index}`}
                        client={props.client}
                        resource={props.resource}
                        onPreviewFile={props.onPreviewFile}
                        streaming={message.streaming === true}
                      />
                    ))
                  ) : (
                    <ActivityTiles
                      key={`steps:${segment.start}`}
                      steps={stepsFromParts(
                        segment.parts,
                        `${message.id}:${segment.start}:`,
                      )}
                      client={props.client}
                      resource={props.resource}
                      onPreviewFile={props.onPreviewFile}
                      onOpenSession={props.onOpenSession}
                      onStepOpenChange={props.onStepOpenChange}
                      subagentStatus={props.subagentStatus}
                      streaming={message.streaming === true}
                      {...(props.focusPartId !== undefined
                        ? { focusPartId: props.focusPartId }
                        : {})}
                      {...(props.focusToken !== undefined
                        ? { focusToken: props.focusToken }
                        : {})}
                      header={{
                        label: "Agent activity",
                        at: message.createdAt,
                        endAt: message.completedAt,
                      }}
                    />
                  ),
                )}
              </>
            )}
          </>
        )}
      </div>
      {!isErrorMessage && review.open ? (
        <RetryReviewPanel
          id={reviewId}
          title="Regenerate answer"
          review={review}
          config={reviewConfig}
        />
      ) : null}
      {send?.status === "queued" ? (
        <div className="message-send-state queued" role="status">
          <span>Queued. Sends when the hub is reachable.</span>
          <div className="message-send-actions">
            <button
              className="message-action"
              type="button"
              onClick={() => props.onDiscardOptimistic?.(message)}
            >
              Discard
            </button>
          </div>
        </div>
      ) : null}
      {send?.status === "steering" ? (
        <div className="message-send-state steering" role="status">
          <span>Steer pending. Waits for the current step to finish.</span>
        </div>
      ) : null}
      {send?.status === "sending" ? (
        <div className="message-send-state" role="status">
          <span>Sending…</span>
        </div>
      ) : null}
      {send?.status === "failed" ? (
        <div className="message-send-state error" role="alert">
          <span>Not sent. {send.error}</span>
          <div className="message-send-actions">
            <button
              className="message-action"
              type="button"
              onClick={() => props.onRetryOptimistic?.(message)}
            >
              Retry
            </button>
            <button
              className="message-action"
              type="button"
              onClick={() => props.onDiscardOptimistic?.(message)}
            >
              Discard
            </button>
          </div>
        </div>
      ) : null}
      {!props.editing &&
      (copyText ||
        props.branchPoint ||
        showRegenerate ||
        showEdit ||
        sourceText) ? (
        <div className="chat-message-actions">
          <div className="chat-message-actions-left">
            {props.branchPoint && props.onSwitchBranch ? (
              <BranchPicker
                point={props.branchPoint}
                busy={Boolean(props.branchBusy)}
                onSwitch={(siblingId) =>
                  props.onSwitchBranch?.(props.branchPoint!, siblingId)
                }
              />
            ) : null}
          </div>
          <div className="chat-message-actions-right">
            {showEdit ? (
              <button
                className="message-action"
                type="button"
                aria-label={
                  branchEdit
                    ? "Edit message"
                    : "Edit message and fork the session"
                }
                onClick={() => props.onEdit?.(message)}
              >
                {branchEdit ? "Edit" : "Edit & fork"}
              </button>
            ) : null}
            {showRegenerate ? (
              <button
                className="message-action"
                type="button"
                ref={review.triggerRef}
                aria-expanded={review.open}
                aria-controls={reviewId}
                disabled={Boolean(props.retryBusy)}
                onClick={review.start}
              >
                {props.retryBusy ? "Retrying…" : "Regenerate"}
              </button>
            ) : null}
            {copyText && props.speechEnabled ? (
              <SpeechButton
                client={props.client}
                sessionRef={props.sessionRef}
                sessionTitle={props.sessionTitle}
                messageId={message.id}
                text={copyText}
              />
            ) : null}
            {sourceText && sourceText.length <= READER_LIMIT ? (
              <button
                className="message-action"
                type="button"
                aria-pressed={largeSource ? undefined : showSource}
                onClick={() => {
                  if (sourceText.length > INLINE_LIMIT) {
                    openPayload({
                      title:
                        message.role === "assistant"
                          ? "Raw message source"
                          : "Raw prompt source",
                      meta: `${formatBytes(sourceText.length)} · ${lineCount(
                        sourceText,
                      ).toLocaleString()} lines`,
                      text: sourceText,
                    });
                    return;
                  }
                  setShowSource((value) => !value);
                }}
              >
                {largeSource
                  ? "View source"
                  : showSource
                    ? "View rendered"
                    : "View source"}
              </button>
            ) : null}
            {copyText ? <CopyMessageButton text={copyText} /> : null}
          </div>
        </div>
      ) : null}
    </article>
  );
}

export const TranscriptMessage = memo(TranscriptMessageImpl);

function stepStatusLabel(status: StepStatus): string {
  return status === "error"
    ? "error"
    : status === "running"
      ? "running"
      : "completed";
}

function inputText(input: unknown, keys: string[]): string | undefined {
  if (!input || typeof input !== "object") return undefined;
  const record = input as Record<string, unknown>;
  for (const key of keys) {
    const value = record[key];
    if (typeof value === "string") return value;
  }
  return undefined;
}

function stepSubtitle(step: ActivityStep): string {
  const part = step.part;
  if (part.type === "reasoning") {
    return `${part.text.length.toLocaleString()} characters`;
  }
  const metadata = part.metadata ?? {};
  switch (step.kind) {
    case "shell":
      return inputText(part.input, ["command"]) ?? "";
    case "execute":
      return inputText(part.input, ["language"]) ?? "code";
    case "read":
    case "write":
    case "edit":
      return inputText(part.input, ["filePath", "path"]) ?? "";
    case "search":
      return inputText(part.input, ["pattern", "query"]) ?? "";
    case "fetch":
      return inputText(part.input, ["url"]) ?? "";
    case "subagent": {
      const agent = inputText(part.input, ["agent", "description"]) ?? "";
      const sessionID =
        typeof metadata.sessionID === "string" ? metadata.sessionID : "";
      return [agent, sessionID].filter(Boolean).join(" · ");
    }
    case "image":
      return inputText(part.input, ["filePath", "path"]) ?? "";
    default:
      return step.metric ?? "";
  }
}

interface ActivityGalleryImage {
  /** Stable across live metric ticks so loaded sources stay cached. */
  key: string;
  stepKey: string;
  imageIndex: number;
  name: string;
  /** Already-resolved URL/form expected by AttachmentImage. */
  url: string;
  viaProxy: boolean;
  providerID?: string;
}

/**
 * The chat's adapter for the shared activity grid.
 *
 * Provider parts are resolved here - subagent status comes from the session
 * list - and then handed to the one renderer as the common view model.
 */
function ActivityTilesImpl(props: {
  steps: ActivityStep[];
  client: HubClient;
  resource: ResourceContext;
  onPreviewFile?: (path: string) => void;
  onOpenSession?: (ref: string) => void;
  onStepOpenChange?: (ownerID: string, open: boolean) => void;
  subagentStatus?: Record<string, Session["status"] | "unknown">;
  header?: { label: string; at?: number; endAt?: number };
  streaming?: boolean;
  focusPartId?: string;
  focusToken?: number;
}) {
  const hasLiveMetric = props.steps.some((step) => step.liveMetric === true);
  const now = useNow(hasLiveMetric);
  const resolved = useMemo(
    () =>
      props.steps.map((step) => {
        const live = liveActivityStep(step, now);
        if (live.kind !== "subagent" || live.part.type !== "tool") return live;
        const ref = subagentRef(live.part, props.resource.providerID);
        const status = ref ? props.subagentStatus?.[ref] : undefined;
        return {
          ...live,
          status:
            status === "running"
              ? ("running" as const)
              : status === "error"
                ? ("error" as const)
                : ("completed" as const),
        };
      }),
    [props.steps, props.subagentStatus, props.resource.providerID, now],
  );
  const items = useMemo(() => itemsFromChatSteps(resolved), [resolved]);
  const gallery = useMemo<ActivityGalleryImage[]>(() => {
    const entries: ActivityGalleryImage[] = [];
    for (const { item } of flattenActivity(items)) {
      const step = item.data;
      if (!step || step.part.type !== "tool") continue;
      collectToolImages(step.part.output).forEach((image, imageIndex) => {
        const resolvedImage = resolveSessionResource(
          image.url,
          props.resource,
          "image",
        );
        entries.push({
          key: `${step.key}:${imageIndex}`,
          stepKey: step.key,
          imageIndex,
          name: image.name,
          url: resolvedImage.url ?? image.url,
          viaProxy: resolvedImage.attachment,
          ...(props.resource.providerID
            ? { providerID: props.resource.providerID }
            : {}),
        });
      });
    }
    return entries;
  }, [items, props.resource]);

  return (
    <ActivityGrid
      items={items}
      label={props.header?.label ?? "Steps"}
      client={props.client}
      resource={props.resource}
      {...(props.header?.at !== undefined
        ? {
            time: activityTimeLabel(props.header.at, props.header.endAt),
          }
        : {})}
      {...(props.onStepOpenChange
        ? { onStepOpenChange: props.onStepOpenChange }
        : {})}
      {...(props.focusPartId !== undefined
        ? { focusPartId: props.focusPartId }
        : {})}
      {...(props.focusToken !== undefined
        ? { focusToken: props.focusToken }
        : {})}
      renderDetail={({ item, index, total, onClose, onPrev, onNext }) => (
        <StepPanel
          step={item.data!}
          index={index}
          total={total}
          client={props.client}
          resource={props.resource}
          gallery={gallery}
          streaming={props.streaming === true}
          {...(props.onPreviewFile
            ? { onPreviewFile: props.onPreviewFile }
            : {})}
          {...(props.onOpenSession
            ? { onOpenSession: props.onOpenSession }
            : {})}
          onClose={onClose}
          onPrev={() => onPrev?.()}
          onNext={() => onNext?.()}
        />
      )}
    />
  );
}

export const ActivityTiles = memo(ActivityTilesImpl);

function StepPanel(props: {
  step: ActivityStep;
  index: number;
  total: number;
  client: HubClient;
  resource: ResourceContext;
  gallery?: ActivityGalleryImage[];
  streaming?: boolean;
  onPreviewFile?: (path: string) => void;
  onOpenSession?: (ref: string) => void;
  onClose: () => void;
  onPrev: () => void;
  onNext: () => void;
}) {
  const ref = useRef<HTMLElement | null>(null);
  const gallery = props.gallery ?? [];
  const galleryRef = useRef(gallery);
  galleryRef.current = gallery;
  const gallerySources = useRef(new Map<string, string>());
  const galleryPending = useRef(new Map<string, Promise<string>>());
  const galleryOpenToken = useRef(0);

  function loadGallerySource(entry: ActivityGalleryImage): Promise<string> {
    const cached = gallerySources.current.get(entry.key);
    if (cached) return Promise.resolve(cached);
    if (!entry.viaProxy) {
      gallerySources.current.set(entry.key, entry.url);
      return Promise.resolve(entry.url);
    }
    const pending = galleryPending.current.get(entry.key);
    if (pending) return pending;
    const request = loadProxyImageSource(
      entry.url,
      props.client,
      entry.providerID,
    )
      .then((source) => {
        gallerySources.current.set(entry.key, source);
        return source;
      })
      .finally(() => {
        galleryPending.current.delete(entry.key);
      });
    galleryPending.current.set(entry.key, request);
    void request.catch(() => undefined);
    return request;
  }

  function prefetchGalleryImage(index: number) {
    const entry = galleryRef.current[index];
    if (entry) void loadGallerySource(entry).catch(() => undefined);
  }

  function showGalleryImage(index: number, source: string) {
    const entries = galleryRef.current;
    const entry = entries[index];
    if (!entry) return;
    gallerySources.current.set(entry.key, source);
    prefetchGalleryImage(index - 1);
    prefetchGalleryImage(index + 1);
    const navigation =
      entries.length > 1
        ? {
            index,
            total: entries.length,
            ...(index > 0
              ? { onPrev: () => navigateGallery(index - 1) }
              : {}),
            ...(index < entries.length - 1
              ? { onNext: () => navigateGallery(index + 1) }
              : {}),
          }
        : undefined;
    openViewer({
      kind: "image",
      title: entry.name,
      src: source,
      alt: entry.name,
      ...(navigation ? { navigation } : {}),
    });
  }

  function navigateGallery(index: number) {
    const entries = galleryRef.current;
    const entry = entries[index];
    if (!entry) return;
    const token = ++galleryOpenToken.current;
    const known = gallerySources.current.get(entry.key);
    if (known) {
      showGalleryImage(index, known);
      return;
    }
    if (!entry.viaProxy) {
      showGalleryImage(index, entry.url);
      return;
    }
    void loadGallerySource(entry)
      .then((source) => {
        if (token !== galleryOpenToken.current) return;
        showGalleryImage(index, source);
      })
      .catch(() => undefined);
  }

  function openGalleryImage(
    stepKey: string,
    imageIndex: number,
    name: string,
    source: string,
  ) {
    galleryOpenToken.current += 1;
    const index = galleryRef.current.findIndex(
      (entry) => entry.stepKey === stepKey && entry.imageIndex === imageIndex,
    );
    if (index < 0) {
      openViewer({ kind: "image", title: name, src: source, alt: name });
      return;
    }
    showGalleryImage(index, source);
  }

  useEffect(() => {
    // Let the transcript finish its own anchoring pass, then bring the step
    // fully into view. Scroll only the transcript panel: scrollIntoView would
    // also scroll overflow-hidden ancestors such as .chat-transcript, shifting
    // the panel inside its frame and leaving a blank gap above the composer.
    const timer = window.setTimeout(() => {
      const target = ref.current;
      const scroller = target?.closest<HTMLElement>(".chat-panel");
      if (!target || !scroller) return;
      const scrollerRect = scroller.getBoundingClientRect();
      const targetRect = target.getBoundingClientRect();
      const centered =
        scroller.scrollTop +
        targetRect.top -
        scrollerRect.top -
        (scroller.clientHeight - targetRect.height) / 2;
      const max = Math.max(0, scroller.scrollHeight - scroller.clientHeight);
      scroller.scrollTo({
        top: Math.max(0, Math.min(max, centered)),
        behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches
          ? "auto"
          : "smooth",
      });
    }, 60);
    return () => window.clearTimeout(timer);
  }, [props.step.key]);

  return (
    <section
      className="activity-step"
      aria-label={`${props.step.label} step`}
      ref={ref}
    >
      <header className="activity-step-head">
        <span className={`tool-status ${props.step.status}`}>
          {stepStatusLabel(props.step.status)}
        </span>
        <span className="activity-step-title">{props.step.label}</span>
        <span className="activity-step-subtitle">
          {stepSubtitle(props.step)}
        </span>
        {props.step.startedAt !== undefined ? (
          <time
            className="activity-step-time"
            dateTime={new Date(props.step.startedAt).toISOString()}
          >
            {formatTime(props.step.startedAt)}
          </time>
        ) : null}
        <button
          className="icon-btn activity-step-close"
          type="button"
          aria-label="Close step"
          onClick={props.onClose}
        >
          <Icon name="x" size={14} />
        </button>
      </header>
      <div className="activity-step-body">
        <StepBody
          step={props.step}
          client={props.client}
          resource={props.resource}
          streaming={props.streaming === true}
          onPreviewFile={props.onPreviewFile}
          onOpenSession={props.onOpenSession}
          onOpenGalleryImage={openGalleryImage}
        />
      </div>
      <footer className="activity-step-foot">
        <span className="activity-step-hint">
          Arrow keys move between tiles · Esc closes
        </span>
        <span className="activity-step-nav">
          <button
            className="btn small"
            type="button"
            disabled={props.index === 0}
            onClick={props.onPrev}
          >
            Previous
          </button>
          <button
            className="btn small"
            type="button"
            disabled={props.index === props.total - 1}
            onClick={props.onNext}
          >
            Next
          </button>
        </span>
      </footer>
    </section>
  );
}

function StepBlock(props: {
  label: string;
  aside?: string;
  children: ReactNode;
}) {
  return (
    <div className="activity-block">
      <span className="activity-block-label">
        {props.label}
        {props.aside ? (
          <span className="activity-block-aside">{props.aside}</span>
        ) : null}
      </span>
      {props.children}
    </div>
  );
}

function StepOutputImages(props: {
  output: unknown;
  client: HubClient;
  resource: ResourceContext;
  onOpenImage?: (index: number, name: string, source: string) => void;
}) {
  const images = collectToolImages(props.output);
  if (images.length === 0) return null;
  return (
    <div className="activity-step-images">
      {images.map((image, index) => {
        const resolved = resolveSessionResource(
          image.url,
          props.resource,
          "image",
        );
        return (
          <figure
            className="message-attachment"
            key={`${image.url.slice(0, 48)}-${index}`}
          >
            <AttachmentImage
              client={props.client}
              providerID={props.resource.providerID}
              url={resolved.url ?? image.url}
              viaProxy={resolved.attachment}
              name={image.name}
              {...(props.onOpenImage
                ? {
                    onOpen: (source: string) =>
                      props.onOpenImage?.(index, image.name, source),
                  }
                : {})}
            />
            <figcaption>
              <span className="message-file-name">{image.name}</span>
            </figcaption>
          </figure>
        );
      })}
    </div>
  );
}

function StepBody(props: {
  step: ActivityStep;
  client: HubClient;
  resource: ResourceContext;
  streaming?: boolean;
  onPreviewFile?: (path: string) => void;
  onOpenSession?: (ref: string) => void;
  onOpenGalleryImage?: (
    stepKey: string,
    imageIndex: number,
    name: string,
    source: string,
  ) => void;
}) {
  const { step } = props;
  const part = step.part;
  const reasoningText = useThrottledStreamText(
    part.type === "reasoning" ? part.text : "",
    part.type === "reasoning" && props.streaming === true,
  );

  if (part.type === "reasoning") {
    return (
      <div className="activity-step-markdown">
        <Markdown
          text={reasoningText}
          client={props.client}
          resource={props.resource}
          headingOffset={1}
          onPreviewFile={props.onPreviewFile}
        />
      </div>
    );
  }

  const metadata = part.metadata ?? {};
  const outputText = toolOutputText(part.output);

  switch (step.kind) {
    case "shell": {
      const command = inputText(part.input, ["command"]);
      const exit =
        typeof metadata.exit === "number" ? metadata.exit : undefined;
      return (
        <>
          {command ? (
            <StepBlock label="Command">
              <pre className="activity-code">{`$ ${command}`}</pre>
            </StepBlock>
          ) : null}
          {outputText ? (
            <StepBlock
              label="Output"
              aside={exit !== undefined ? `exit ${exit}` : undefined}
            >
              <pre className="activity-code">{outputText}</pre>
            </StepBlock>
          ) : null}
        </>
      );
    }
    case "execute": {
      const code = inputText(part.input, ["code"]);
      const language = inputText(part.input, ["language"]);
      return (
        <>
          {code ? (
            <StepBlock label="Code" aside={language}>
              <pre className="activity-code">{code}</pre>
            </StepBlock>
          ) : null}
          {outputText ? (
            <StepBlock label="Output">
              <pre className="activity-code">{outputText}</pre>
            </StepBlock>
          ) : null}
        </>
      );
    }
    case "edit": {
      const path = inputText(part.input, ["filePath", "path", "file"]);
      const oldText = inputText(part.input, ["oldString"]);
      const newText = inputText(part.input, ["newString"]);
      if (oldText !== undefined && newText !== undefined) {
        return (
          <ActivityDiff
            path={path}
            oldText={oldText}
            newText={newText}
          />
        );
      }
      break;
    }
    case "write": {
      const path = inputText(part.input, ["filePath", "path", "file"]);
      const content = inputText(part.input, ["content", "text", "body"]);
      if (!path || content === undefined) break;
      const name = path.split(/[\\/]/).filter(Boolean).at(-1) ?? path;
      const bytes = new TextEncoder().encode(content).byteLength;
      const markdown = /\.(?:md|markdown|mdx)$/i.test(path);
      return (
        <>
          <div className="activity-file-head">
            <span className="activity-file-name">{name}</span>
            <span className="activity-file-size">{formatBytes(bytes)}</span>
          </div>
          {path === name ? null : (
            <span className="activity-file-path">{path}</span>
          )}
          {markdown ? (
            <div className="activity-step-markdown">
              <Markdown
                text={content}
                client={props.client}
                resource={props.resource}
                headingOffset={1}
                onPreviewFile={props.onPreviewFile}
              />
            </div>
          ) : (
            <pre className="activity-code">{content}</pre>
          )}
        </>
      );
    }
    case "read": {
      const path = inputText(part.input, ["filePath", "path", "file"]);
      return (
        <>
          {path ? (
            <StepBlock label="File">
              <pre className="activity-code">{path}</pre>
            </StepBlock>
          ) : null}
          {/* A read of an image returns the bytes in the tool output, even when
              the path sits outside the session directory. Show them here; the
              path preview would be jailed and fail. */}
          <StepOutputImages
            output={part.output}
            client={props.client}
            resource={props.resource}
            onOpenImage={
              props.onOpenGalleryImage
                ? (imageIndex, name, source) =>
                    props.onOpenGalleryImage?.(
                      props.step.key,
                      imageIndex,
                      name,
                      source,
                    )
                : undefined
            }
          />
          {outputText ? (
            <StepBlock label="Content">
              <pre className="activity-code">{outputText}</pre>
            </StepBlock>
          ) : null}
        </>
      );
    }
    case "search": {
      const query = inputText(part.input, ["pattern", "query"]);
      return (
        <>
          {query ? (
            <StepBlock label="Query">
              <pre className="activity-code">{query}</pre>
            </StepBlock>
          ) : null}
          {outputText ? (
            <StepBlock label="Result">
              <pre className="activity-code">{outputText}</pre>
            </StepBlock>
          ) : null}
        </>
      );
    }
    case "fetch": {
      const url = inputText(part.input, ["url", "query"]);
      return (
        <>
          {url ? (
            <StepBlock label="Request">
              <pre className="activity-code">{url}</pre>
            </StepBlock>
          ) : null}
          {outputText ? (
            <StepBlock label="Response">
              <pre className="activity-code">{outputText}</pre>
            </StepBlock>
          ) : null}
        </>
      );
    }
    case "subagent": {
      const agent = inputText(part.input, ["agent"]);
      const description = inputText(part.input, ["description"]);
      const prompt = inputText(part.input, ["prompt"]);
      const background =
        part.input && typeof part.input === "object"
          ? Boolean((part.input as Record<string, unknown>).background)
          : false;
      const sessionID =
        typeof metadata.sessionID === "string" ? metadata.sessionID : undefined;
      const childRef =
        sessionID && props.resource.providerID
          ? `${props.resource.providerID}:${sessionID}`
          : undefined;
      return (
        <>
          <StepBlock
            label="Agent"
            aside={background ? "background" : undefined}
          >
            <pre className="activity-code">{agent ?? "subagent"}</pre>
          </StepBlock>
          {description ? (
            <StepBlock label="Task">
              <div className="activity-step-markdown">
                <Markdown
                  text={description}
                  client={props.client}
                  resource={props.resource}
                  headingOffset={1}
                />
              </div>
            </StepBlock>
          ) : null}
          {prompt ? (
            <StepBlock label="Prompt">
              <pre className="activity-code">{prompt}</pre>
            </StepBlock>
          ) : null}
          {sessionID ? (
            <StepBlock label="Child session">
              <pre className="activity-code">{sessionID}</pre>
            </StepBlock>
          ) : null}
          {childRef && props.onOpenSession ? (
            <button
              className="btn small activity-step-open"
              type="button"
              onClick={() => props.onOpenSession?.(childRef)}
            >
              Open session
            </button>
          ) : null}
        </>
      );
    }
    default:
      break;
  }

  return (
    <>
      {part.input !== undefined ? (
        <StepBlock label="Input">
          <pre className="activity-code">{formatJson(part.input)}</pre>
        </StepBlock>
      ) : null}
      <StepOutputImages
        output={part.output}
        client={props.client}
        resource={props.resource}
        onOpenImage={
          props.onOpenGalleryImage
            ? (imageIndex, name, source) =>
                props.onOpenGalleryImage?.(
                  props.step.key,
                  imageIndex,
                  name,
                  source,
                )
            : undefined
        }
      />
      {part.output !== undefined ? (
        <StepBlock label="Output">
          <pre className="activity-code">
            {outputText ?? formatJson(sanitizeToolOutput(part.output))}
          </pre>
        </StepBlock>
      ) : null}
    </>
  );
}

function CompactionRowImpl(props: {
  message: Message;
  client: HubClient;
  resource: ResourceContext;
}) {
  const part = compactionPart(props.message);
  const [open, setOpen] = useState(false);
  const [working, setWorking] = useState(false);
  const [retryError, setRetryError] = useState<string | undefined>(undefined);
  if (!part) return null;

  const tokensIn = part.tokens?.input;
  const running =
    part.status === "running" ||
    part.status === "pending" ||
    part.status === "streaming";
  const failed = part.status === "failed" || part.error !== undefined;
  const retryable = failed && part.retryable === true;
  const meta = running
    ? `${part.reason} · in progress`
    : failed
      ? `${part.reason} · ${part.error ?? "Compaction failed"}`
      : [
          part.reason,
          tokensIn !== undefined
            ? `${tokensIn.toLocaleString()} tokens in`
            : undefined,
          `${formatChars(part.summary.length)} summary`,
        ]
          .filter(Boolean)
          .join(" · ");

  const retry = async () => {
    setWorking(true);
    setRetryError(undefined);
    try {
      await props.client.compactSession(props.message.sessionRef);
    } catch (error) {
      setRetryError(
        error instanceof Error ? error.message : "Unable to retry compaction",
      );
    } finally {
      setWorking(false);
    }
  };

  return (
    <section
      className={`chat-compaction${running ? " running" : ""}${
        failed ? " failed" : ""
      }`}
      {...(running || failed ? { "aria-live": "polite" } : {})}
    >
      <div className="chat-compaction-row">
        <span className="chat-compaction-icon" aria-hidden="true">
          <Icon name="layers" size={16} />
        </span>
        <span className="chat-compaction-title">
          {running
            ? "Compacting context…"
            : failed
              ? retryable
                ? "Compaction failed"
                : "Nothing to compact"
              : "Context compacted"}
        </span>
        <span className="chat-compaction-meta">{meta}</span>
        {retryable ? (
          <button
            className="text-button chat-compaction-action"
            type="button"
            disabled={working}
            onClick={() => void retry()}
          >
            {working ? "Retrying…" : "Retry"}
          </button>
        ) : null}
        {!running && !failed ? (
          <button
            className="text-button chat-compaction-action"
            type="button"
            aria-expanded={open}
            onClick={() => setOpen((value) => !value)}
          >
            {open ? "Hide summary" : "Show summary"}
          </button>
        ) : null}
      </div>
      {retryError ? (
        <p className="chat-compaction-error" role="alert">
          {retryError}
        </p>
      ) : null}
      {!running && !failed && open ? (
        <div className="chat-compaction-body">
          <Markdown
            text={part.summary}
            client={props.client}
            resource={props.resource}
            headingOffset={1}
          />
        </div>
      ) : null}
    </section>
  );
}

export const CompactionRow = memo(CompactionRowImpl);

function ShellRowImpl(props: {
  message: Message;
  client?: HubClient;
  providerID?: string;
  sessionRef?: string;
  directory?: string;
}) {
  const part = shellPart(props.message);
  const [open, setOpen] = useState(false);
  // A fetched page is only preferred while the live part has not moved on.
  const [fetched, setFetched] = useState<{
    output: string;
    liveOutput: string | undefined;
  }>();
  const [fetching, setFetching] = useState(false);
  const [fetchError, setFetchError] = useState<string>();
  const now = useNow(
    part?.status === "running" && part.startedAt !== undefined,
  );
  if (!part) return null;

  const running = part.status === "running";
  const exit = part.exit;
  const failed = !running && exit !== undefined && exit !== 0;
  const status = running
    ? "running"
    : exit !== undefined
      ? `exit ${exit}`
      : part.status;
  const duration =
    part.startedAt !== undefined
      ? formatDuration(
          (part.completedAt ?? (running ? now : part.startedAt)) -
            part.startedAt,
        )
      : undefined;
  const output = selectShellOutput(part.output, fetched);
  const canFetch = Boolean(props.client && props.providerID && part.id);

  const loadOutput = async () => {
    if (!canFetch || fetching) return;
    setFetching(true);
    setFetchError(undefined);
    try {
      const page = await props.client!.shellOutput(
        `${props.providerID}:${part.id}`,
        {
          ...(props.sessionRef ? { sessionRef: props.sessionRef } : {}),
          limit: 1_048_576,
        },
      );
      setFetched({ output: page.output, liveOutput: part.output });
    } catch (reason) {
      setFetchError(
        reason instanceof Error ? reason.message : "Unable to load output",
      );
    } finally {
      setFetching(false);
    }
  };

  const toggleOutput = () => {
    const next = !open;
    setOpen(next);
    if (next && !output && canFetch) void loadOutput();
  };

  return (
    <section className="shell-run">
      <div className="shell-run-row">
        <span className="shell-run-icon" aria-hidden="true">
          <Icon name="terminal" size={16} />
        </span>
        <span className="shell-run-title">
          {part.background ? "Background shell" : "Shell"}
        </span>
        <code className="shell-run-command">{part.command}</code>
        <span
          className={`shell-run-status ${running ? "running" : failed ? "error" : ""}`}
        >
          {status}
        </span>
        {duration ? <span className="shell-run-time">{duration}</span> : null}
        {output || running ? (
          <button
            className="text-button shell-run-toggle"
            type="button"
            aria-expanded={open}
            onClick={toggleOutput}
          >
            {open ? "Hide output" : "Show output"}
          </button>
        ) : null}
      </div>
      {open ? (
        <>
          {output ? (
            <pre className="shell-run-output">{output}</pre>
          ) : fetching ? (
            <p className="form-note">Loading output…</p>
          ) : (
            <p className="form-note">No output yet.</p>
          )}
          {fetchError ? (
            <p className="form-note" role="alert">
              {fetchError}
            </p>
          ) : null}
          {running && canFetch ? (
            <button
              className="text-button shell-run-toggle"
              type="button"
              disabled={fetching}
              onClick={() => void loadOutput()}
            >
              {fetching ? "Refreshing…" : "Refresh output"}
            </button>
          ) : null}
        </>
      ) : null}
    </section>
  );
}

export const ShellRow = memo(ShellRowImpl);

function syntheticNoticeKind(part: MessagePart): {
  icon: IconName;
  label: string;
} {
  const metadata =
    part.type === "synthetic" && part.metadata ? part.metadata : {};
  if (metadata.handoffID !== undefined) {
    return { icon: "message", label: "Relay notice" };
  }
  if (metadata.source === "shell") {
    return { icon: "terminal", label: "Shell notice" };
  }
  if (metadata.source === "subagent") {
    return { icon: "subagent", label: "Subagent notice" };
  }
  if (metadata.notice === "fork") {
    return { icon: "fork", label: "Fork notice" };
  }
  if (metadata.notice !== undefined || metadata.instruction !== undefined) {
    return { icon: "message", label: "Session notice" };
  }
  return { icon: "message", label: "Synthetic notice" };
}

function syntheticNoticeStatus(part: MessagePart): string | undefined {
  if (part.type !== "synthetic") return undefined;
  const metadata = part.metadata ?? {};
  if (typeof metadata.exit === "number") return `exit ${metadata.exit}`;
  if (typeof metadata.state === "string" && metadata.state.trim()) {
    return metadata.state;
  }
  if (metadata.autoApproved === true) return "auto";
  return undefined;
}

function SyntheticRowImpl(props: {
  message: Message;
  client: HubClient;
  resource: ResourceContext;
}) {
  const part = syntheticPart(props.message);
  const [open, setOpen] = useState(false);
  if (!part) return null;
  const kind = syntheticNoticeKind(part);
  const queued = part.metadata?.queued === true;
  const status = queued ? "Queued · next run" : syntheticNoticeStatus(part);
  const description = part.description?.trim() ?? "";
  const hasText = part.text.trim().length > 0;
  const hasDescription = description.length > 0;
  const expandable = hasText || hasDescription;
  const showFullDescription =
    description.length > 80 || description.includes("\n");
  const isShell = part.metadata?.source === "shell";
  const meta = description || (hasText ? formatChars(part.text.length) : "");
  return (
    <section className="chat-synthetic" aria-label={kind.label}>
      <div className="chat-synthetic-row">
        <span className="chat-synthetic-icon" aria-hidden="true">
          <Icon name={kind.icon} size={16} />
        </span>
        <span className="chat-synthetic-title">{kind.label}</span>
        {status ? (
          <span
            className={`chat-synthetic-status${queued ? " queued" : ""}`}
          >
            {status}
          </span>
        ) : null}
        {meta ? (
          <span className="chat-synthetic-meta" title={description || meta}>
            {meta}
          </span>
        ) : null}
        {expandable ? (
          <button
            className="text-button chat-synthetic-toggle"
            type="button"
            aria-expanded={open}
            onClick={() => setOpen((value) => !value)}
          >
            {open ? "Hide message" : "Show message"}
          </button>
        ) : null}
      </div>
      {open && expandable ? (
        <div className="chat-synthetic-body">
          {showFullDescription && description ? (
            <pre className="chat-synthetic-description">{description}</pre>
          ) : null}
          {hasText && isShell ? (
            <pre className="chat-synthetic-log">{part.text}</pre>
          ) : hasText ? (
            <Markdown
              text={part.text}
              client={props.client}
              resource={props.resource}
              headingOffset={1}
            />
          ) : null}
        </div>
      ) : null}
    </section>
  );
}

export const SyntheticRow = memo(SyntheticRowImpl);

/** Decorative placeholders while the first transcript page loads. */
export function TranscriptSkeleton() {
  return (
    <div className="transcript-skeleton" aria-hidden="true">
      {[0, 1, 2].map((row) => (
        <div className="skeleton-row" key={row}>
          <span className="skeleton-role" />
          <span
            className="skeleton-line"
            style={{ width: `${row === 1 ? 62 : 78}%` }}
          />
          <span
            className="skeleton-line"
            style={{ width: `${row === 2 ? 44 : 58}%` }}
          />
        </div>
      ))}
    </div>
  );
}

function DateSeparatorImpl(props: { at: number }) {
  return (
    <div className="chat-date-separator">
      <time dateTime={new Date(props.at).toISOString()}>
        {dateLabel(props.at)}
      </time>
    </div>
  );
}

export const DateSeparator = memo(DateSeparatorImpl);

function LineageRow(props: {
  node: SessionLineageNode;
  kind: LineageKind;
  current: boolean;
  onOpenSession: (ref: string) => void;
}) {
  const { node, kind, current, onOpenSession } = props;
  const label =
    kind === "root" ? "Root session" : kind === "fork" ? "Fork" : "Subagent";
  const ariaLabel = `${label}: ${node.title}`;
  const content =
    kind === "root" ? (
      <span className="lineage-copy">
        <span className="lineage-title">{node.title}</span>
        <span className="lineage-meta">
          root{node.project ? ` · ${node.project}` : ""}
        </span>
      </span>
    ) : (
      <>
        <Icon
          name={kind === "fork" ? "fork" : "subagent"}
          size={kind === "fork" ? 14 : 12}
          className={`lineage-type-icon ${kind}`}
        />
        <span className="lineage-copy">
          <span className="lineage-title">{node.title}</span>
        </span>
      </>
    );
  const className = `lineage-node lineage-${kind}${current ? " current" : ""}`;

  return current ? (
    <div
      className={className}
      aria-current="true"
      aria-label={ariaLabel}
      title={node.ref}
    >
      {content}
    </div>
  ) : (
    <button
      className={className}
      type="button"
      aria-label={ariaLabel}
      title={node.ref}
      onClick={() => onOpenSession(node.ref)}
    >
      {content}
    </button>
  );
}

function LineageSubagentGroup(props: {
  children: LineageTreeNode[];
  parentTitle: string;
  currentRef: string;
  onOpenSession: (ref: string) => void;
}) {
  const { children, parentTitle, currentRef, onOpenSession } = props;
  const bodyID = useId();
  const containsCurrent = children.some(
    (child) => child.node.ref === currentRef,
  );
  const [expanded, setExpanded] = useState(containsCurrent);
  useEffect(() => {
    if (containsCurrent) setExpanded(true);
  }, [containsCurrent]);

  const singular = children.length === 1;
  const label = singular ? "Subagent" : "Subagents";
  const noun = singular ? "subagent" : "subagents";

  return (
    <li className="lineage-item lineage-group">
      <button
        className="lineage-group-header"
        type="button"
        aria-expanded={expanded}
        aria-controls={bodyID}
        aria-label={`${expanded ? "Hide" : "Show"} ${children.length} ${noun} of ${parentTitle}`}
        onClick={() => setExpanded((value) => !value)}
      >
        <span className="lineage-group-label">{label}</span>
        <span className="lineage-group-count">{children.length}</span>
        <Icon
          name={expanded ? "chevron-down" : "chevron-right"}
          size={12}
          className="lineage-group-chevron"
        />
      </button>
      <div
        className="lineage-subagent-body"
        id={bodyID}
        role="group"
        aria-label={`${label} of ${parentTitle}`}
        hidden={!expanded}
      >
        {children.map((child) => (
          <LineageRow
            key={child.node.ref}
            node={child.node}
            kind="subagent"
            current={child.node.ref === currentRef}
            onOpenSession={onOpenSession}
          />
        ))}
      </div>
    </li>
  );
}

function LineageTreeItem(props: {
  node: LineageTreeNode;
  currentRef: string;
  onOpenSession: (ref: string) => void;
}) {
  const { node, currentRef, onOpenSession } = props;
  const current = node.node.ref === currentRef;
  const subagents = node.children.filter((child) => child.kind === "subagent");
  const forks = node.children.filter((child) => child.kind !== "subagent");

  return (
    <li className={`lineage-item lineage-item-${node.kind}`}>
      <LineageRow
        node={node.node}
        kind={node.kind}
        current={current}
        onOpenSession={onOpenSession}
      />
      {subagents.length > 0 || forks.length > 0 ? (
        <ul className="lineage-children">
          {subagents.length > 0 ? (
            <LineageSubagentGroup
              children={subagents}
              parentTitle={node.node.title}
              currentRef={currentRef}
              onOpenSession={onOpenSession}
            />
          ) : null}
          {forks.map((child) => (
            <LineageTreeItem
              key={child.node.ref}
              node={child}
              currentRef={currentRef}
              onOpenSession={onOpenSession}
            />
          ))}
        </ul>
      ) : null}
    </li>
  );
}

/**
 * The session details panel is a large subtree that only depends on the
 * session, its provider, and a handful of callbacks. Memoizing it keeps a
 * keystroke in the composer from rebuilding it.
 */
export const SessionDetails = memo(function SessionDetails(props: {
  client: HubClient;
  session: Session;
  provider: Provider | undefined;
  markingRead: boolean;
  interrupting: boolean;
  /** Prompt tokens of the newest turn, when the provider reported them. */
  context?: ContextReading;
  onMarkRead: () => void;
  onInterrupt: () => void;
  onSessionUpdated: (session: Session) => void;
  onSessionDeleted?: () => void;
  onMoveSession?: () => void;
  onNewSession?: () => void;
  onOpenSession: (ref: string) => void;
}) {
  const { session, provider } = props;
  const workspaceMissing = session.workspace?.state === "missing";
  const workspaceArchived = session.workspace?.state === "archived";
  const sessionTitle =
    typeof session.title === "string" ? session.title : "";
  const displayTitle = sessionTitle.trim() || "Untitled session";
  const parentRef = session.parentRef ?? session.forkRef;
  const [copied, setCopied] = useState(false);
  const [notice, setNotice] = useState<string>();
  const [compactError, setCompactError] = useState<string>();
  const [compacting, setCompacting] = useState(false);
  const [forking, setForking] = useState(false);
  const [forkError, setForkError] = useState<string>();
  const [lineage, setLineage] = useState<SessionLineage>();
  const lineageRoot = useMemo(
    () => (lineage ? buildLineageTree(lineage) : undefined),
    [lineage],
  );
  const [exporting, setExporting] = useState<"md" | "json">();
  const [exportError, setExportError] = useState<string>();
  const [renaming, setRenaming] = useState(false);
  const [titleDraft, setTitleDraft] = useState(sessionTitle);
  const [renameBusy, setRenameBusy] = useState(false);
  const [renameError, setRenameError] = useState<string>();
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const [deleteError, setDeleteError] = useState<string>();
  const [archiveBusy, setArchiveBusy] = useState(false);
  const [archiveError, setArchiveError] = useState<string>();
  const [moving, setMoving] = useState(false);
  const [moveDirectory, setMoveDirectory] = useState(session.directory ?? "");
  const [moveDirectories, setMoveDirectories] = useState<string[]>([]);
  const [moveBusy, setMoveBusy] = useState(false);
  const [moveError, setMoveError] = useState<string>();
  const renameButtonRef = useRef<HTMLButtonElement | null>(null);
  const moveButtonRef = useRef<HTMLButtonElement | null>(null);
  const providerUrl =
    safeExternalURL(session.nativeUrl) ?? safeExternalURL(provider?.baseUrl);
  const tokens = session.tokens;
  const totalTokens =
    tokens?.total ??
    (tokens?.input !== undefined || tokens?.output !== undefined
      ? (tokens.input ?? 0) + (tokens.output ?? 0)
      : undefined);

  useEffect(() => {
    let cancelled = false;
    setLineage(undefined);
    props.client
      .lineage(session.ref)
      .then((next) => {
        if (!cancelled) setLineage(next);
      })
      .catch(() => {
        // Lineage is optional context; the rest of the panel stays usable.
      });
    return () => {
      cancelled = true;
    };
  }, [props.client, session.ref]);

  useEffect(() => {
    setRenaming(false);
    setTitleDraft(sessionTitle);
    setRenameError(undefined);
    setCompacting(false);
    setCompactError(undefined);
    setMoving(false);
    setMoveDirectory(session.directory ?? "");
    setMoveError(undefined);
    setDeleteOpen(false);
    setDeleteBusy(false);
    setDeleteError(undefined);
    setArchiveBusy(false);
    setArchiveError(undefined);
  }, [session.ref, sessionTitle, session.directory]);

  useEffect(() => {
    if (!moving || !provider?.capabilities.options) return;
    let cancelled = false;
    props.client
      .options(session.providerID)
      .then((next) => {
        if (!cancelled) setMoveDirectories(next.directories);
      })
      .catch(() => {
        // The manual path remains usable when the catalog is unavailable.
        if (!cancelled) setMoveDirectories([]);
      });
    return () => {
      cancelled = true;
    };
  }, [moving, props.client, provider?.capabilities.options, session.providerID]);

  const copyReference = async () => {
    setNotice(undefined);
    const copied = await copyTextToClipboard(session.ref);
    if (!copied) {
      setNotice("Could not copy the session reference.");
      return;
    }
    setCopied(true);
    setNotice("Session reference copied.");
    window.setTimeout(() => {
      setCopied(false);
      setNotice((current) =>
        current === "Session reference copied." ? undefined : current,
      );
    }, 1500);
  };

  const startMove = () => {
    setMoveDirectory(session.directory ?? "");
    setMoveError(undefined);
    setNotice(undefined);
    setMoving(true);
  };

  const cancelMove = () => {
    if (moveBusy) return;
    setMoving(false);
    setMoveDirectory(session.directory ?? "");
    setMoveError(undefined);
    window.requestAnimationFrame(() => moveButtonRef.current?.focus());
  };

  const saveMove = async () => {
    if (moveBusy) return;
    const directory = moveDirectory.trim();
    if (!directory) {
      setMoveError("Enter a directory.");
      return;
    }
    if (!directory.startsWith("/")) {
      setMoveError("Use an absolute directory path.");
      return;
    }
    if (directory === session.directory) {
      setMoveError("The session is already in that directory.");
      return;
    }
    setMoveBusy(true);
    setMoveError(undefined);
    setNotice(undefined);
    try {
      const updated = await props.client.moveSession(session.ref, directory);
      props.onSessionUpdated(updated);
      setMoveDirectory(updated.directory ?? directory);
      setMoving(false);
      setNotice("Session moved.");
      window.requestAnimationFrame(() => moveButtonRef.current?.focus());
    } catch (reason) {
      setMoveError(
        reason instanceof Error
          ? reason.message
          : "Unable to move the session.",
      );
    } finally {
      setMoveBusy(false);
    }
  };

  const downloadExport = async (format: "md" | "json") => {
    if (exporting) return;
    setExporting(format);
    setExportError(undefined);
    try {
      const { text, filename } = await props.client.exportSession(
        session.ref,
        format,
      );
      const blob = new Blob([text], {
        type: format === "json" ? "application/json" : "text/markdown",
      });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = filename;
      document.body.append(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 0);
    } catch (reason) {
      setExportError(
        reason instanceof Error
          ? reason.message
          : "Unable to export the session",
      );
    } finally {
      setExporting(undefined);
    }
  };

  const forkSession = async () => {
    if (forking) return;
    setForking(true);
    setForkError(undefined);
    try {
      const forked = await props.client.forkSession(session.ref);
      props.onOpenSession(forked.ref);
    } catch (reason) {
      setForkError(
        reason instanceof Error
          ? reason.message
          : "Unable to fork the session.",
      );
    } finally {
      setForking(false);
    }
  };

  const compactSession = async () => {
    if (compacting) return;
    setCompacting(true);
    setCompactError(undefined);
    setNotice(undefined);
    try {
      await props.client.compactSession(session.ref);
      setNotice("Compaction queued.");
    } catch (reason) {
      setCompactError(
        reason instanceof Error
          ? reason.message
          : "Unable to compact the session.",
      );
    } finally {
      setCompacting(false);
    }
  };

  const startRename = () => {
    setTitleDraft(sessionTitle);
    setRenameError(undefined);
    setNotice(undefined);
    setRenaming(true);
  };

  const cancelRename = () => {
    setRenaming(false);
    setTitleDraft(sessionTitle);
    setRenameError(undefined);
    setNotice(undefined);
    window.requestAnimationFrame(() => renameButtonRef.current?.focus());
  };

  const saveRename = async () => {
    const title = (titleDraft ?? "").trim();
    if (!title || title === sessionTitle || renameBusy) return;
    setRenameBusy(true);
    setRenameError(undefined);
    setNotice(undefined);
    try {
      const updated = await props.client.renameSession(session.ref, title);
      props.onSessionUpdated(updated);
      setTitleDraft(updated.title ?? "");
      setRenaming(false);
      setNotice("Session renamed.");
      window.requestAnimationFrame(() => renameButtonRef.current?.focus());
    } catch (reason) {
      setRenameError(
        reason instanceof Error
          ? reason.message
          : "Unable to rename the session.",
      );
    } finally {
      setRenameBusy(false);
    }
  };

  const setArchived = async (archived: boolean) => {
    if (archiveBusy) return;
    setArchiveBusy(true);
    setArchiveError(undefined);
    try {
      const updated = await props.client.setSessionArchived(session.ref, archived);
      props.onSessionUpdated(updated);
    } catch (reason) {
      setArchiveError(
        reason instanceof Error
          ? reason.message
          : archived
            ? "Unable to archive the session."
            : "Unable to unarchive the session.",
      );
    } finally {
      setArchiveBusy(false);
    }
  };

  const deleteSession = async () => {
    if (deleteBusy) return;
    setDeleteBusy(true);
    setDeleteError(undefined);
    try {
      await props.client.deleteSession(session.ref);
      removeTranscriptCache(session.ref);
      void removePersistedTranscript(session.ref);
      removeSessionCache(session.ref);
      props.onSessionDeleted?.();
    } catch (reason) {
      setDeleteError(
        reason instanceof Error
          ? reason.message
          : "Unable to delete the session.",
      );
      setDeleteBusy(false);
    }
  };

  return (
    <>
      <div className="chat-details-body">
        {provider?.capabilities.rename ? (
          <section className="chat-details-section">
            <div className="chat-details-label">Name</div>
            {renaming ? (
              <form
                className="session-rename-form"
                onSubmit={(event) => {
                  event.preventDefault();
                  void saveRename();
                }}
                onKeyDownCapture={(event) => {
                  if (event.key !== "Escape") return;
                  event.preventDefault();
                  event.stopPropagation();
                  cancelRename();
                }}
              >
                <label className="sr-only" htmlFor="session-rename-input">
                  Session title
                </label>
                <input
                  id="session-rename-input"
                  className="session-rename-input"
                  value={titleDraft ?? ""}
                  maxLength={200}
                  autoFocus
                  disabled={renameBusy}
                  onChange={(event) => setTitleDraft(event.currentTarget.value)}
                />
                <div className="session-rename-actions">
                  <button
                    className="btn small primary"
                    type="submit"
                    disabled={
                      renameBusy ||
                      !(titleDraft ?? "").trim() ||
                      (titleDraft ?? "").trim() === sessionTitle
                    }
                  >
                    {renameBusy ? "Saving…" : "Save"}
                  </button>
                  <button
                    className="btn ghost small"
                    type="button"
                    disabled={renameBusy}
                    onClick={cancelRename}
                  >
                    Cancel
                  </button>
                </div>
                {renameError ? (
                  <span className="form-error" role="alert">
                    {renameError}
                  </span>
                ) : null}
              </form>
            ) : (
              <div className="session-rename-row">
                <strong>{displayTitle}</strong>
                <button
                  className="text-button"
                  type="button"
                  ref={renameButtonRef}
                  onClick={startRename}
                >
                  Rename
                </button>
              </div>
            )}
          </section>
        ) : null}

        <section className="chat-details-section">
          <div className="chat-details-label">Connection</div>
          <Detail
            label="Provider"
            value={providerLabel(session.providerID)}
            mono={false}
          />
          {session.origin ? (
            <Detail
              label="Origin"
              value={originLabel(session.origin) ?? session.origin}
              mono={false}
            />
          ) : null}
          {session.readOnly ? (
            <Detail
              label="Access"
              value="Read-only · reply in the source surface"
              mono={false}
            />
          ) : null}
          {provider?.baseUrl ? (
            <Detail label="Endpoint" value={provider.baseUrl} />
          ) : null}
          <div className="detail">
            <span>Session reference</span>
            <div className="detail-value-row">
              <strong className="mono">{session.ref}</strong>
              <button
                className={`icon-btn detail-copy ${copied ? "copied" : ""}`}
                type="button"
                aria-label={
                  copied
                    ? "Session reference copied"
                    : "Copy session reference"
                }
                title={copied ? "Copied" : "Copy session reference"}
                onClick={() => void copyReference()}
              >
                <Icon name={copied ? "check" : "copy"} size={16} />
              </button>
            </div>
          </div>
          <Detail label="Native ID" value={session.nativeID} />
        </section>

        <section className="chat-details-section">
          <div className="chat-details-label">Working context</div>
          {session.project ? (
            <Detail label="Project" value={session.project} mono={false} />
          ) : null}
          {session.directory || provider?.capabilities.move ? (
            <div className="detail">
              <span>{moving ? "Move session" : "Directory"}</span>
              {workspaceMissing || workspaceArchived ? (
                <>
                  <strong className="mono">
                    {session.directory ?? "Not set"}
                  </strong>
                  <span
                    className={
                      workspaceArchived
                        ? "workspace-archived-badge"
                        : "workspace-missing-badge"
                    }
                  >
                    {workspaceArchived ? "Archived" : "Missing"}
                  </span>
                  <p className="session-move-note">
                    {workspaceArchived
                      ? "The transcript is read-only. Move the session to restore sending."
                      : "Reading, search, and export stay available. Sending is paused until the session is moved."}
                  </p>
                  {(provider?.capabilities.move && props.onMoveSession) ||
                  (provider?.capabilities.create && props.onNewSession) ? (
                    <div className="detail-action-row">
                      {provider?.capabilities.move && props.onMoveSession ? (
                        <button
                          className="text-button detail-move"
                          type="button"
                          onClick={props.onMoveSession}
                        >
                          Move session
                        </button>
                      ) : null}
                      {provider?.capabilities.create && props.onNewSession ? (
                        <button
                          className="text-button detail-move"
                          type="button"
                          title="Start a fresh chat with this provider, project, agent, and model"
                          onClick={props.onNewSession}
                        >
                          New session
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                </>
              ) : moving ? (
                <form
                  id="session-move-form"
                  className="session-move-form"
                  onSubmit={(event) => {
                    event.preventDefault();
                    void saveMove();
                  }}
                  onKeyDownCapture={(event) => {
                    if (event.key !== "Escape") return;
                    event.preventDefault();
                    event.stopPropagation();
                    cancelMove();
                  }}
                >
                  <label className="sr-only" htmlFor="session-move-input">
                    New project directory
                  </label>
                  <input
                    id="session-move-input"
                    className="session-move-input"
                    list="session-move-directories"
                    value={moveDirectory}
                    autoFocus
                    disabled={moveBusy}
                    placeholder="/home/me/project"
                    onChange={(event) =>
                      setMoveDirectory(event.currentTarget.value)
                    }
                  />
                  <datalist id="session-move-directories">
                    {moveDirectories.map((directory) => (
                      <option value={directory} key={directory} />
                    ))}
                  </datalist>
                  <p className="session-move-note">
                    The transcript stays. Future turns and file previews use
                    this directory.
                  </p>
                  <div className="session-rename-actions">
                    <button
                      className="btn small primary"
                      type="submit"
                      disabled={
                        moveBusy ||
                        !moveDirectory.trim() ||
                        moveDirectory.trim() === session.directory
                      }
                    >
                      {moveBusy ? "Moving…" : "Move"}
                    </button>
                    <button
                      className="btn ghost small"
                      type="button"
                      disabled={moveBusy}
                      onClick={cancelMove}
                    >
                      Cancel
                    </button>
                  </div>
                  {moveError ? (
                    <span className="form-error" role="alert">
                      {moveError}
                    </span>
                  ) : null}
                </form>
              ) : (
                <>
                  <strong className="mono">
                    {session.directory ?? "Not set"}
                  </strong>
                  {provider?.capabilities.move ||
                  (provider?.capabilities.create && props.onNewSession) ? (
                    <div className="detail-action-row">
                      {provider?.capabilities.move ? (
                        <button
                          className="text-button detail-move"
                          type="button"
                          ref={moveButtonRef}
                          aria-controls="session-move-form"
                          disabled={session.status === "running"}
                          title={
                            session.status === "running"
                              ? "Move waits for the current run to finish"
                              : "Move this session to another project directory"
                          }
                          onClick={startMove}
                        >
                          Move session
                        </button>
                      ) : null}
                      {provider?.capabilities.create && props.onNewSession ? (
                        <button
                          className="text-button detail-move"
                          type="button"
                          title="Start a fresh chat with this provider, project, agent, and model"
                          onClick={props.onNewSession}
                        >
                          New session
                        </button>
                      ) : null}
                    </div>
                  ) : null}
                </>
              )}
            </div>
          ) : null}
          {session.agent ? (
            <Detail label="Agent" value={session.agent} mono={false} />
          ) : null}
          {session.model ? (
            <Detail label="Model" value={session.model} />
          ) : null}
          {parentRef ? (
            <Detail
              label={session.parentRef ? "Parent session" : "Forked from"}
              value={parentRef}
            />
          ) : null}
        </section>

        <section className="chat-details-section">
          <div className="chat-details-label">Data</div>
          <div className="details-links">
            <button
              className="text-button"
              type="button"
              disabled={exporting !== undefined}
              onClick={() => void downloadExport("md")}
            >
              {exporting === "md" ? "Exporting…" : "Export Markdown"}
            </button>
            <button
              className="text-button"
              type="button"
              disabled={exporting !== undefined}
              onClick={() => void downloadExport("json")}
            >
              {exporting === "json" ? "Exporting…" : "Export JSON"}
            </button>
          </div>
          <p className="form-note">
            Transcript and session facts. Attachment files are listed, not
            embedded.
          </p>
        </section>

        {lineage && lineage.nodes.length > 1 && lineageRoot ? (
          <section className="chat-details-section">
            <div className="chat-details-label">
              Lineage
              <span className="chat-details-count">
                {lineage.nodes.length} session
                {lineage.nodes.length === 1 ? "" : "s"}
                {lineage.truncated ? " · partial" : ""}
              </span>
            </div>
            <ul className="lineage-tree">
              <LineageTreeItem
                node={lineageRoot}
                currentRef={lineage.current}
                onOpenSession={props.onOpenSession}
              />
            </ul>
          </section>
        ) : null}

        <section className="chat-details-section">
          <div className="chat-details-label">State</div>
          <div className="detail">
            <span>Status</span>
            <span className={`status-chip detail-chip ${session.status}`}>
              <i />
              {statusLabel(session.status)}
            </span>
          </div>
          <Detail
            label="Created"
            value={formatDateTime(session.createdAt)}
            mono={false}
          />
          <Detail
            label="Updated"
            value={formatDateTime(session.updatedAt)}
            mono={false}
          />
        </section>

        {session.cost !== undefined || tokens || props.context ? (
          <section className="chat-details-section">
            <div className="chat-details-label">Usage</div>
            {session.cost !== undefined ? (
              <Detail
                label="Cost"
                value={`$${session.cost.toFixed(2)}`}
                mono={false}
              />
            ) : null}
            {totalTokens !== undefined ? (
              <Detail
                label="Tokens"
                value={formatTokenSummary(tokens, totalTokens)}
                mono={false}
              />
            ) : null}
            {props.context ? (
              <Detail
                label="Context"
                value={formatContextReading(props.context)}
                mono={false}
              />
            ) : null}
          </section>
        ) : null}

        <section className="chat-details-section">
          <div className="chat-details-label">Lifecycle</div>
          <div className="session-rename-row">
            <span className="form-note">
              {session.archived
                ? "Hidden from session lists. The provider session and transcript are intact."
                : "Hide this session from lists. The provider session and transcript stay intact."}
            </span>
            <button
              className="text-button detail-move"
              type="button"
              disabled={archiveBusy}
              onClick={() => void setArchived(!session.archived)}
            >
              {archiveBusy
                ? "Saving…"
                : session.archived
                  ? "Unarchive"
                  : "Archive"}
            </button>
          </div>
          {archiveError ? (
            <span className="form-error" role="alert">
              {archiveError}
            </span>
          ) : null}
        </section>

        {provider?.capabilities.delete && !session.readOnly ? (
          <section className="chat-details-section">
            <div className="chat-details-label">Danger</div>
            {deleteOpen ? (
              <div className="session-delete-confirm" role="alertdialog">
                <p className="form-note">
                  Delete this session and its child sessions? This cannot be
                  undone.
                </p>
                <div className="session-rename-actions">
                  <button
                    className="btn small danger"
                    type="button"
                    disabled={deleteBusy || session.status === "running"}
                    title={
                      session.status === "running"
                        ? "Delete waits for the current run to finish"
                        : undefined
                    }
                    onClick={() => void deleteSession()}
                  >
                    {deleteBusy ? "Deleting…" : "Delete session"}
                  </button>
                  <button
                    className="btn ghost small"
                    type="button"
                    disabled={deleteBusy}
                    onClick={() => {
                      setDeleteOpen(false);
                      setDeleteError(undefined);
                    }}
                  >
                    Cancel
                  </button>
                </div>
                {session.status === "running" ? (
                  <span className="form-note">
                    Delete waits for the current run to finish.
                  </span>
                ) : null}
                {deleteError ? (
                  <span className="form-error" role="alert">
                    {deleteError}
                  </span>
                ) : null}
              </div>
            ) : (
              <div className="session-rename-row">
                <span className="form-note">
                  Removes the transcript and its child sessions at the provider.
                </span>
                <button
                  className="text-button detail-move"
                  type="button"
                  disabled={session.status === "running"}
                  title={
                    session.status === "running"
                      ? "Delete waits for the current run to finish"
                      : "Delete this session"
                  }
                  onClick={() => {
                    setDeleteOpen(true);
                    setDeleteError(undefined);
                  }}
                >
                  Delete…
                </button>
              </div>
            )}
          </section>
        ) : null}
      </div>

      <div className="chat-details-actions">
        {providerUrl ? (
          <a
            className="btn small"
            href={providerUrl}
            target="_blank"
            rel="noreferrer"
          >
            Open in provider
          </a>
        ) : null}
        {parentRef ? (
          <button
            className="btn small"
            type="button"
            onClick={() => props.onOpenSession(parentRef)}
          >
            Open parent
          </button>
        ) : null}
        {provider?.capabilities.fork ? (
          <button
            className="btn small"
            type="button"
            disabled={forking}
            onClick={() => void forkSession()}
          >
            {forking ? "Forking…" : "Fork session"}
          </button>
        ) : null}
        {provider?.capabilities.compact ? (
          <button
            className="btn small"
            type="button"
            disabled={compacting || session.status === "running"}
            title={
              session.status === "running"
                ? "Compact waits for the current run to finish"
                : "Compact this session's context"
            }
            onClick={() => void compactSession()}
          >
            {compacting ? "Compacting…" : "Compact context"}
          </button>
        ) : null}
        <button
          className="btn small"
          type="button"
          disabled={props.markingRead}
          onClick={props.onMarkRead}
        >
          {props.markingRead ? "Marking…" : "Mark read"}
        </button>
        {session.status === "running" ? (
          <button
            className="btn small danger"
            type="button"
            disabled={props.interrupting}
            onClick={props.onInterrupt}
          >
            {props.interrupting ? "Interrupting…" : "Interrupt"}
          </button>
        ) : null}
        <span className="chat-details-notice" aria-live="polite">
          {compactError ?? exportError ?? forkError ?? notice ?? ""}
        </span>
      </div>
    </>
  );
});

function MessagePartViewImpl(props: {
  part: MessagePart;
  client: HubClient;
  resource: ResourceContext;
  onPreviewFile?: (path: string) => void;
  streaming?: boolean;
}) {
  const part = props.part;
  const streamText = useThrottledStreamText(
    part.type === "text" ? part.text : "",
    props.streaming === true,
  );
  if (part.type === "tool") {
    const answered = answeredQuestions(part);
    return answered ? <QuestionAnswerCard answered={answered} /> : null;
  }
  if (
    part.type === "reasoning" ||
    part.type === "compaction" ||
    part.type === "shell" ||
    part.type === "synthetic"
  ) {
    return null;
  }
  if (part.type === "text") {
    return (
      <Markdown
        text={streamText}
        client={props.client}
        resource={props.resource}
        headingOffset={1}
        onPreviewFile={props.onPreviewFile}
      />
    );
  }
  if (part.type === "file") {
    const image = resolveSessionResource(part.url, props.resource, "image");
    const link = resolveSessionResource(part.url, props.resource, "link");
    const dataUrl = part.url?.startsWith("data:") ? part.url : undefined;
    const isImage =
      Boolean(part.mimeType?.startsWith("image/")) ||
      (!part.mimeType &&
        /\.(?:png|jpe?g|gif|webp|avif)(?:[?#]|$)/i.test(part.url ?? ""));
    const isVideo =
      Boolean(part.mimeType?.startsWith("video/")) ||
      /\.(?:mp4|m4v|webm|mov|ogv)(?:[?#]|$)/i.test(part.url ?? "");
    const isAudio =
      Boolean(part.mimeType?.startsWith("audio/")) ||
      /\.(?:mp3|m4a|wav|ogg|flac)(?:[?#]|$)/i.test(part.url ?? "");

    // A file inside the session directory can stream from a preview ticket:
    // seeking asks the provider for a slice, and a 100 MB clip never becomes a
    // hub-side buffer. The element also never needs the bearer token.
    const sessionFile = sessionFileTarget(part.url, props.resource);

    if ((isVideo || isAudio) && (dataUrl || link.url || sessionFile)) {
      return (
        <figure className="message-attachment">
          <MediaPlayer
            client={props.client}
            providerID={props.resource.providerID}
            url={link.url}
            dataUrl={dataUrl}
            viaProxy={link.attachment}
            kind={isVideo ? "video" : "audio"}
            {...(sessionFile ? { sessionFile } : {})}
          />
          <figcaption>
            <span className="message-file-name">{part.name}</span>
            {part.mimeType ? (
              <span className="message-file-meta">{part.mimeType}</span>
            ) : null}
            {dataUrl ? (
              <DataAttachmentButton url={dataUrl} name={part.name} />
            ) : (
              <AttachmentButton
                client={props.client}
                providerID={props.resource.providerID}
                url={link.url}
                viaProxy={link.attachment}
                name={part.name}
              />
            )}
          </figcaption>
        </figure>
      );
    }

    if (isImage && image.url) {
      return (
        <figure className="message-attachment">
          <AttachmentImage
            client={props.client}
            providerID={props.resource.providerID}
            url={image.url}
            viaProxy={image.attachment}
            name={part.name}
          />
          <figcaption>
            <span className="message-file-name">{part.name}</span>
            {part.mimeType ? (
              <span className="message-file-meta">{part.mimeType}</span>
            ) : null}
            {dataUrl ? (
              <DataAttachmentButton url={dataUrl} name={part.name} />
            ) : (
              <AttachmentButton
                client={props.client}
                providerID={props.resource.providerID}
                url={link.url ?? image.url}
                viaProxy={link.attachment || image.attachment}
                name={part.name}
              />
            )}
          </figcaption>
        </figure>
      );
    }

    return (
      <div className="message-file">
        <span className="message-file-name">{part.name}</span>
        {part.mimeType ? (
          <span className="message-file-meta">{part.mimeType}</span>
        ) : null}
        {dataUrl ? (
          <DataAttachmentButton url={dataUrl} name={part.name} />
        ) : (
          <AttachmentButton
            client={props.client}
            providerID={props.resource.providerID}
            url={link.url}
            viaProxy={link.attachment}
            name={part.name}
          />
        )}
      </div>
    );
  }
  return (
    <details className="message-aux message-unknown">
      <summary>
        <span className="message-aux-label">Unsupported content</span>
        <span className="message-aux-chevron" aria-hidden="true">
          <Icon name="chevron-right" size={14} />
        </span>
      </summary>
      <div className="message-aux-body">
        <pre>{formatJson(part.raw)}</pre>
      </div>
    </details>
  );
}

export const MessagePartView = memo(MessagePartViewImpl);

async function downloadDataUrl(url: string, name: string): Promise<void> {
  const response = await fetch(url);
  if (!response.ok) throw new Error("Unable to read the attachment");
  saveBlob(await response.blob(), name);
}

/**
 * A video or audio file part.
 *
 * A session file plays through a preview ticket (see `TicketMedia`), so a
 * 100 MB clip is streamed instead of fetched as a blob. Data URLs need no round
 * trip, and any other provider file keeps the authenticated blob path.
 */
function MediaPlayer(props: {
  client: HubClient;
  providerID?: string;
  url?: string;
  dataUrl?: string;
  viaProxy: boolean;
  kind: "video" | "audio";
  sessionFile?: SessionFileTarget;
}) {
  const [src, setSrc] = useState<string | undefined>(props.dataUrl);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (props.sessionFile) return;
    if (props.dataUrl) {
      setSrc(props.dataUrl);
      setFailed(false);
      return;
    }
    if (!props.url) {
      setSrc(undefined);
      return;
    }
    if (!props.viaProxy) {
      setSrc(props.url);
      setFailed(false);
      return;
    }
    if (!props.providerID && !props.url.startsWith("/api/v1/media/")) {
      setFailed(true);
      return;
    }

    let cancelled = false;
    let objectURL: string | undefined;
    setSrc(undefined);
    setFailed(false);
    const request = props.url.startsWith("/api/v1/media/")
      ? props.client.media(props.url)
      : props.client.attachment(props.providerID!, props.url);
    void request
      .then((blob) => {
        if (cancelled) return;
        objectURL = URL.createObjectURL(blob);
        setSrc(objectURL);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });

    return () => {
      cancelled = true;
      if (objectURL) URL.revokeObjectURL(objectURL);
    };
  }, [
    props.client,
    props.dataUrl,
    props.providerID,
    props.url,
    props.viaProxy,
    props.sessionFile,
  ]);

  if (props.sessionFile) {
    return (
      <TicketMedia
        client={props.client}
        sessionRef={props.sessionFile.ref}
        path={props.sessionFile.path}
        kind={props.kind}
        className={`message-attachment-${props.kind}`}
      />
    );
  }

  if (failed) {
    return (
      <div className="message-file-meta" role="alert">
        This media could not be loaded.
      </div>
    );
  }
  if (!src) {
    return <div className="message-file-meta">Loading media…</div>;
  }

  return props.kind === "video" ? (
    <video
      className="message-attachment-video"
      src={src}
      controls
      playsInline
      preload="metadata"
    />
  ) : (
    <audio
      className="message-attachment-audio"
      src={src}
      controls
      preload="metadata"
    />
  );
}

export function AttachmentImage(props: {
  client: HubClient;
  providerID?: string;
  url: string;
  viaProxy: boolean;
  name: string;
  onOpen?: (source: string) => void;
}) {
  const [source, setSource] = useState<string | undefined>(
    props.viaProxy ? undefined : props.url,
  );
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    if (!props.viaProxy) {
      setSource(props.url);
      setFailed(false);
      return;
    }
    if (!props.providerID && !props.url.startsWith("/api/v1/media/")) {
      setFailed(true);
      return;
    }

    let cancelled = false;
    let objectURL: string | undefined;
    setSource(undefined);
    setFailed(false);

    const request = props.url.startsWith("/api/v1/media/")
      ? props.client.media(props.url)
      : props.client.attachment(props.providerID!, props.url);
    void request
      .then((blob) => {
        if (cancelled) return;
        objectURL = URL.createObjectURL(blob);
        setSource(objectURL);
      })
      .catch(() => {
        if (!cancelled) setFailed(true);
      });

    return () => {
      cancelled = true;
      if (objectURL) URL.revokeObjectURL(objectURL);
    };
  }, [props.client, props.providerID, props.url, props.viaProxy]);

  if (failed) {
    return <span className="message-image-missing">{props.name}</span>;
  }
  if (!source) {
    return (
      <span className="message-image-loading" role="status" aria-busy="true">
        <Icon name="image" size={18} />
        <span>Loading image…</span>
      </span>
    );
  }
  const open = () => {
    if (props.onOpen) {
      props.onOpen(source);
      return;
    }
    openViewer({
      kind: "image",
      title: props.name,
      src: source,
      alt: props.name,
    });
  };

  return (
    <img
      className="media-openable"
      src={source}
      alt={props.name}
      loading="lazy"
      decoding="async"
      tabIndex={0}
      role="button"
      aria-label={`Open ${props.name} full screen`}
      onClick={open}
      onKeyDown={(event) => {
        if (event.key !== "Enter" && event.key !== " ") return;
        event.preventDefault();
        open();
      }}
      onError={() => setFailed(true)}
    />
  );
}

function DataAttachmentButton(props: { url: string; name: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();

  const open = async () => {
    setBusy(true);
    setError(undefined);
    try {
      await downloadDataUrl(props.url, props.name);
    } catch {
      setError("Unable to open the attachment");
    } finally {
      setBusy(false);
    }
  };

  return (
    <span className="message-file-action">
      <button
        className="message-file-open"
        type="button"
        disabled={busy}
        aria-label={`Open ${props.name}`}
        onClick={() => void open()}
      >
        {busy ? "Opening…" : "Open"}
      </button>
      {error ? <span className="message-file-error">{error}</span> : null}
    </span>
  );
}

function AttachmentButton(props: {
  client: HubClient;
  providerID?: string;
  url?: string;
  viaProxy: boolean;
  name: string;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string>();
  const url = props.url;
  const providerID = props.providerID;

  if (!url) return null;

  const open = async () => {
    if (!props.viaProxy) {
      window.open(url, "_blank", "noopener,noreferrer");
      return;
    }
    if (!providerID && !url.startsWith("/api/v1/media/")) {
      setError("This provider cannot open the attachment");
      return;
    }

    setBusy(true);
    setError(undefined);
    try {
      await downloadAttachment(props.client, providerID, url, props.name);
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Unable to open the attachment",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <span className="message-file-action">
      <button
        className="message-file-open"
        type="button"
        disabled={busy}
        aria-label={`Open ${props.name}`}
        onClick={() => void open()}
      >
        {busy ? "Opening…" : "Open"}
      </button>
      {error ? <span className="message-file-error">{error}</span> : null}
    </span>
  );
}
