import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  Message,
  ModelOption,
  RetryPreview,
} from "@amoshydra/oktoso-contracts";
import type { HubClient } from "@amoshydra/oktoso-client";

export interface RetryModelControls {
  value: string;
  label: string;
  choices: ModelOption[];
  busy?: boolean;
  error?: string;
  onChange: (model: string) => void;
}

export interface RetryReviewConfig {
  messageId: string;
  prompt?: Message;
  failedModel?: string;
  partial?: boolean;
  isError: boolean;
  model?: RetryModelControls;
  canEdit?: boolean;
  onEdit?: (message: Message) => void;
  onContinue?: () => void;
  continueBusy?: boolean;
}

export interface RetryPromptSummary {
  text: string;
  attachments: string[];
}

/** The prompt a retry resends, read from the preceding user message. */
export function retryPromptSummary(message: Message | undefined): RetryPromptSummary {
  if (!message) return { text: "", attachments: [] };
  const text = message.parts
    .filter((part): part is Extract<typeof part, { type: "text" }> => part.type === "text")
    .map((part) => part.text)
    .join("\n")
    .trim();
  const attachments = message.parts
    .filter((part): part is Extract<typeof part, { type: "file" }> => part.type === "file")
    .map((part) => part.name);
  return { text, attachments };
}

/** True when the failed assistant message already produced anything visible. */
export function retryPartialOutput(message: Message | undefined): boolean {
  if (!message || message.role !== "assistant") return false;
  return message.parts.some((part) => {
    if (part.type === "text" || part.type === "reasoning") {
      return part.text.trim().length > 0;
    }
    if (part.type === "unknown") return false;
    return true;
  });
}

/** The nearest user message before an assistant message in a transcript list. */
export function previousUserMessage(
  messages: Message[],
  messageId: string,
): Message | undefined {
  const index = messages.findIndex((message) => message.id === messageId);
  if (index < 0) return undefined;
  for (let cursor = index - 1; cursor >= 0; cursor -= 1) {
    const candidate = messages[cursor];
    if (candidate?.role === "user") return candidate;
  }
  return undefined;
}

export function useRetryReview(options: {
  client: HubClient;
  sessionRef: string;
  messageId: string;
  enabled: boolean;
  onRetry: (messageId: string) => void | Promise<void>;
}) {
  const { client, sessionRef, messageId, enabled, onRetry } = options;
  const [open, setOpen] = useState(false);
  const [preview, setPreview] = useState<RetryPreview>();
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string>();
  const [retrying, setRetrying] = useState(false);
  const [actionError, setActionError] = useState<string>();
  const [reloadKey, setReloadKey] = useState(0);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    setOpen(false);
    setPreview(undefined);
    setPreviewLoading(false);
    setPreviewError(undefined);
    setActionError(undefined);
  }, [messageId, sessionRef]);

  useEffect(() => {
    if (enabled) return;
    setOpen(false);
    setPreview(undefined);
    setPreviewLoading(false);
    setPreviewError(undefined);
    setActionError(undefined);
  }, [enabled]);

  useEffect(() => {
    if (!open || !enabled) return;
    let cancelled = false;
    setPreviewLoading(true);
    setPreviewError(undefined);
    setActionError(undefined);
    setPreview(undefined);
    client
      .retryPreview(sessionRef, messageId)
      .then((next) => {
        if (!cancelled) setPreview(next);
      })
      .catch((reason) => {
        if (!cancelled) {
          setPreviewError(
            reason instanceof Error
              ? reason.message
              : "Unable to check what retry will do.",
          );
        }
      })
      .finally(() => {
        if (!cancelled) setPreviewLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [client, sessionRef, messageId, open, enabled, reloadKey]);

  const start = useCallback(() => {
    if (!enabled) return;
    setActionError(undefined);
    setOpen(true);
  }, [enabled]);

  const close = useCallback(() => {
    if (retrying) return;
    setOpen(false);
    setActionError(undefined);
    requestAnimationFrame(() => triggerRef.current?.focus());
  }, [retrying]);

  const reload = useCallback(() => {
    setReloadKey((value) => value + 1);
  }, []);

  const confirm = useCallback(async () => {
    if (
      retrying ||
      previewLoading ||
      previewError ||
      !preview ||
      preview.blocked
    ) {
      return;
    }
    setRetrying(true);
    setActionError(undefined);
    try {
      await onRetry(messageId);
      setOpen(false);
    } catch (reason) {
      setActionError(
        reason instanceof Error ? reason.message : "Unable to retry the turn.",
      );
    } finally {
      setRetrying(false);
    }
  }, [
    retrying,
    previewLoading,
    previewError,
    preview,
    onRetry,
    messageId,
  ]);

  return {
    open,
    start,
    close,
    confirm,
    reload,
    preview,
    previewLoading,
    previewError,
    retrying,
    actionError,
    triggerRef,
  };
}

function promptIsLong(text: string): boolean {
  return text.length > 140 || text.split("\n").length > 2;
}

export function RetryReviewPanel(props: {
  id: string;
  title: string;
  review: ReturnType<typeof useRetryReview>;
  config: RetryReviewConfig;
}) {
  const { review, config } = props;
  const [showFullPrompt, setShowFullPrompt] = useState(false);
  useEffect(() => {
    setShowFullPrompt(false);
  }, [config.messageId]);

  const summary = retryPromptSummary(config.prompt);
  const longPrompt = promptIsLong(summary.text);
  const preview = review.preview;
  const modelName =
    config.model?.label?.trim() ||
    config.model?.value?.trim() ||
    preview?.model ||
    "the current model";
  const currentModel = config.model?.value || preview?.model;
  const failedModel =
    config.failedModel && config.failedModel !== currentModel
      ? config.failedModel
      : undefined;
  const choices = useMemo(() => {
    const list = config.model?.choices ?? [];
    const value = config.model?.value;
    if (!value || list.some((choice) => choice.id === value)) return list;
    return [
      ...list,
      { id: value, label: config.model?.label?.trim() || value },
    ];
  }, [config.model?.choices, config.model?.value, config.model?.label]);
  const rewrites = Boolean(preview && !preview.preservesHistory && !preview.blocked);
  const partialRewrite = Boolean(
    config.isError && config.partial && rewrites,
  );
  const showContinue = Boolean(config.isError && config.onContinue);
  const continuePrimary = Boolean(
    showContinue &&
      (preview?.blocked ||
        review.previewLoading ||
        review.previewError ||
        !preview ||
        partialRewrite),
  );
  const retryDisabled =
    review.retrying ||
    review.previewLoading ||
    Boolean(review.previewError) ||
    Boolean(config.model?.busy) ||
    !preview ||
    Boolean(preview.blocked);
  const retryClass = preview && !preview.blocked
    ? preview.preservesHistory
      ? "btn small primary"
      : "btn small danger"
    : "btn small";
  const baseRetryLabel = config.isError ? "Retry" : "Regenerate";
  const retryLabel = review.retrying
    ? "Retrying…"
    : modelName === "the current model"
      ? config.isError
        ? "Retry turn"
        : "Regenerate"
      : `${baseRetryLabel} on ${modelName}`;
  const editAvailable = Boolean(
    preview?.blocked && config.canEdit && config.onEdit && config.prompt,
  );

  return (
    <div
      className={`retry-review${rewrites ? " rewrites" : ""}`}
      id={props.id}
      role="group"
      aria-label={props.title}
      onKeyDown={(event) => {
        if (event.key === "Escape") {
          event.preventDefault();
          event.stopPropagation();
          review.close();
        }
      }}
    >
      <div className="retry-review-head">
        <span className="retry-review-title">{props.title}</span>
        <div className="retry-review-model">
          <span className="retry-review-model-prefix">On</span>
          {config.model && choices.length > 1 ? (
            <select
              aria-label="Retry model"
              value={config.model.value}
              disabled={review.retrying || config.model.busy}
              onChange={(event) =>
                config.model?.onChange(event.currentTarget.value)
              }
            >
              {choices.map((choice) => (
                <option value={choice.id} key={choice.id}>
                  {choice.label}
                </option>
              ))}
            </select>
          ) : (
            <span className="retry-review-model-value">{modelName}</span>
          )}
          {config.model?.busy ? (
            <span className="retry-review-model-note" role="status">
              Saving…
            </span>
          ) : null}
        </div>
      </div>
      {failedModel ? (
        <p className="retry-review-model-note">Failed on {failedModel}</p>
      ) : null}
      {config.model?.error ? (
        <div className="retry-review-error" role="alert">
          {config.model.error}
        </div>
      ) : null}

      {config.prompt ? (
        <div className="retry-review-prompt">
          <span className="retry-review-label">Prompt</span>
          {summary.text ? (
            <>
              <p className={longPrompt && !showFullPrompt ? "clamped" : undefined}>
                {summary.text}
              </p>
              {longPrompt ? (
                <button
                  className="text-button"
                  type="button"
                  aria-expanded={showFullPrompt}
                  onClick={() => setShowFullPrompt((value) => !value)}
                >
                  {showFullPrompt ? "Show less" : "Show full prompt"}
                </button>
              ) : null}
            </>
          ) : (
            <p className="retry-review-empty">No text prompt to resend.</p>
          )}
          {summary.attachments.length > 0 ? (
            <p className="retry-review-attachments">
              Attachments: {summary.attachments.join(", ")}
            </p>
          ) : null}
        </div>
      ) : null}

      {review.previewLoading ? (
        <p className="retry-review-effect muted" role="status">
          Checking what retry will do…
        </p>
      ) : null}
      {review.previewError ? (
        <div className="retry-review-error" role="alert">
          <p>Unable to check retry: {review.previewError}</p>
          <button
            className="text-button"
            type="button"
            onClick={review.reload}
          >
            Check again
          </button>
        </div>
      ) : null}
      {preview && !preview.blocked ? (
        <p
          className={`retry-review-effect${rewrites ? " danger" : ""}`}
          role="status"
        >
          {preview.preservesHistory
            ? "Adds a new answer. The current answer stays in the branch history."
            : partialRewrite
              ? "Removes the partial output from this turn."
              : config.isError
                ? "Replaces the failed attempt. Your message and this error are removed, then resent."
                : "Replaces the current answer. It is removed from the transcript, then regenerated."}
        </p>
      ) : null}
      {preview?.blocked ? (
        <div className="retry-review-blocked" role="alert">
          <p>{preview.blocked.message}</p>
          {preview.blocked.files && preview.blocked.files.length > 0 ? (
            <ul className="retry-review-files">
              {preview.blocked.files.map((file) => (
                <li key={file.path}>
                  <span>{file.path}</span>
                  <span>{file.status}</span>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
      {partialRewrite && showContinue ? (
        <p className="retry-review-hint">Continue keeps the partial work.</p>
      ) : null}
      {review.actionError ? (
        <div className="retry-review-error" role="alert">
          {review.actionError}
        </div>
      ) : null}

      <div className="retry-review-actions">
        <button
          className="btn small"
          type="button"
          autoFocus
          disabled={review.retrying}
          onClick={review.close}
        >
          Cancel
        </button>
        {showContinue ? (
          <button
            className={`btn small${continuePrimary ? " primary" : " secondary"}`}
            type="button"
            disabled={review.retrying || config.continueBusy}
            onClick={() => {
              review.close();
              config.onContinue?.();
            }}
          >
            {config.continueBusy ? "Sending…" : "Continue"}
          </button>
        ) : null}
        {editAvailable ? (
          <button
            className="btn small"
            type="button"
            disabled={review.retrying}
            onClick={() => {
              const message = config.prompt;
              review.close();
              if (message) config.onEdit?.(message);
            }}
          >
            Edit & fork
          </button>
        ) : null}
        <button
          className={retryClass}
          type="button"
          disabled={retryDisabled}
          onClick={() => void review.confirm()}
        >
          {retryLabel}
        </button>
      </div>
    </div>
  );
}
