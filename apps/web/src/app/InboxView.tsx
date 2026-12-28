import { useEffect, useRef, useState } from "react";
import type {
  Attention,
  AutomationApproval,
  HubEvent,
  Message,
} from "@amoshydra/oktoso-contracts";
import type { HubClient } from "@amoshydra/oktoso-client";
import { automationReasonLabel } from "./automation-copy";
import { useRouteDataKey } from "./history";
import {
  RetryReviewPanel,
  useRetryReview,
  type RetryReviewConfig,
} from "./RetryReview";
import { type AnsweredQuestionPart } from "./question-answer";
import { readRouteCache, writeRouteCache } from "./route-cache";
import {
  approvalAttention,
  isRelayAttention,
  relayAttention,
  relayDetailText,
  relayHandoffID,
} from "./attention-preview";
import { useRevalidationIndicator } from "./revalidation";
import { draftSlotStatusText, useDraftSlot } from "./use-draft-slot";
import {
  ATTENTION_FILTERS,
  ATTENTION_LABELS,
  formatDateTime,
  formatTime,
  providerLabel,
  relativeTime,
} from "./app-helpers";

export function InboxView(props: {
  client: HubClient;
  events: HubEvent[];
  filter: string;
  onFilterChange: (filter: string) => void;
  onOpen: (ref: string) => void;
  onNewSession: () => void;
}) {
  const key = useRouteDataKey();
  const cachedItems = useRef(
    readRouteCache<Attention[]>(key, "inbox-items"),
  );
  const cachedApprovals = useRef(
    readRouteCache<AutomationApproval[]>(key, "inbox-approvals"),
  );
  const hydrated = cachedItems.current !== undefined;
  const [items, setItems] = useState<Attention[]>(cachedItems.current ?? []);
  const [approvals, setApprovals] = useState<AutomationApproval[]>(
    cachedApprovals.current ?? [],
  );
  const filter = ATTENTION_FILTERS.some(([value]) => value === props.filter)
    ? props.filter
    : "all";
  const [loading, setLoading] = useState(!hydrated);
  const [checking, setChecking] = useState(hydrated);
  const [busyID, setBusyID] = useState<string>();
  const [error, setError] = useState<string>();
  const [announcement, setAnnouncement] = useState("");
  const seenBlocking = useRef<Set<string> | null>(null);
  useRevalidationIndicator(checking);

  /**
   * Announce only blocking work that arrives after the first successful load.
   * The baseline is captured from the first page, so the initial render and
   * every ordinary refresh stay silent.
   */
  const announceNewBlocking = (
    nextItems: Attention[],
    nextApprovals: AutomationApproval[],
  ) => {
    const blocking = [
      ...nextItems
        .filter((item) => item.priority === "blocking")
        .map((item) => ({ key: `attention:${item.id}`, title: item.title })),
      ...nextApprovals.map((approval) => ({
        key: `approval:${approval.id}`,
        title: approval.title,
      })),
    ];
    const previous = seenBlocking.current;
    seenBlocking.current = new Set(blocking.map((item) => item.key));
    if (!previous) return;
    const fresh = blocking.filter((item) => !previous.has(item.key));
    if (fresh.length === 0) return;
    setAnnouncement(
      fresh.length === 1
        ? `New blocking request: ${fresh[0]!.title}`
        : `${fresh.length} new blocking requests: ${fresh
            .map((item) => item.title)
            .join("; ")}`,
    );
  };

  const load = async (
    mode: "initial" | "revalidate" | "silent" = "initial",
  ) => {
    if (mode === "initial") setLoading(true);
    if (mode === "revalidate") setChecking(true);
    if (mode !== "silent") setError(undefined);
    try {
      const [page, nextApprovals, pendingHandoffs] = await Promise.all([
        props.client.attention(),
        props.client.automationApprovals().catch(() => []),
        props.client.handoffs({ status: "pending" }).catch(() => []),
      ]);
      const nextItems = [
        ...page.data,
        ...pendingHandoffs.map(relayAttention),
      ];
      setItems(nextItems);
      setApprovals(nextApprovals);
      setError(undefined);
      announceNewBlocking(nextItems, nextApprovals);
    } catch (reason) {
      setError(
        reason instanceof Error ? reason.message : "Unable to load attention",
      );
    } finally {
      if (mode === "initial") setLoading(false);
      if (mode === "revalidate") setChecking(false);
    }
  };

  useEffect(() => {
    if (loading || checking || error) return;
    writeRouteCache(key, "inbox-items", items);
    writeRouteCache(key, "inbox-approvals", approvals);
  }, [approvals, checking, error, items, key, loading]);

  useEffect(() => {
    void load(hydrated ? "revalidate" : "initial");
    const timer = setInterval(() => {
      if (document.visibilityState === "visible") void load("silent");
    }, 60_000);
    return () => clearInterval(timer);
  }, [props.client]);

  const liveSeq =
    props.events.find(
      (event) =>
        event.type.startsWith("session.") ||
        event.type.startsWith("attention.") ||
        event.type === "automation.approval" ||
        event.type === "handoff.created" ||
        event.type === "handoff.updated" ||
        event.type === "resync",
    )?.seq ?? 0;
  useEffect(() => {
    if (!liveSeq) return;
    const timer = setTimeout(() => void load("silent"), 600);
    return () => clearTimeout(timer);
  }, [liveSeq]);

  const count = (value: string) => {
    if (value === "all") return items.length + approvals.length;
    if (value === "approval") {
      return (
        items.filter(
          (item) => item.type === "permission" || item.type === "approval",
        ).length + approvals.length
      );
    }
    return items.filter((item) => item.type === value).length;
  };

  const visibleApprovals =
    filter === "all" || filter === "approval" ? approvals : [];

  const visible = items.filter((item) => {
    if (filter === "all") return true;
    if (filter === "approval")
      return item.type === "permission" || item.type === "approval";
    return item.type === filter;
  });

  const groups = [
    ["Blocking", visible.filter((item) => item.priority === "blocking")],
    ["Unread", visible.filter((item) => item.type === "unread")],
    ["Errors", visible.filter((item) => item.type === "error")],
    [
      "Other",
      visible.filter(
        (item) =>
          item.priority !== "blocking" &&
          item.type !== "unread" &&
          item.type !== "error",
      ),
    ],
  ] as const;

  const act = async (item: Attention, action: string, input = {}) => {
    setBusyID(item.id);
    setError(undefined);
    try {
      if (isRelayAttention(item)) {
        const handoffID = relayHandoffID(item);
        if (!handoffID) throw new Error("Relay proposal not found");
        if (action === "cancel_relay") {
          await props.client.cancelHandoff(handoffID);
        } else {
          const result = await props.client.approveHandoff(handoffID);
          if (result.status !== "sent") {
            throw new Error(result.error ?? "The relay could not be sent.");
          }
        }
      } else {
        await props.client.actOnAttention(item.id, action, input);
      }
      setItems((current) =>
        current.filter((candidate) => candidate.id !== item.id),
      );
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Unable to complete the action",
      );
    } finally {
      setBusyID(undefined);
    }
  };

  const actOnApproval = async (
    approval: AutomationApproval,
    action: string,
  ) => {
    setBusyID(approval.id);
    setError(undefined);
    try {
      await props.client.actOnApproval(
        approval.id,
        action === "deny" ? "deny" : "approve",
      );
      setApprovals((current) =>
        current.filter((candidate) => candidate.id !== approval.id),
      );
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Unable to decide the approval",
      );
    } finally {
      setBusyID(undefined);
    }
  };

  return (
    <>
      <span className="sr-only" role="status" aria-live="polite">
        {announcement}
      </span>
      {error ? (
        <div className="alert" role="alert">
          {error}
          <button
            className="text-button"
            type="button"
            onClick={() => void load()}
          >
            Retry
          </button>
        </div>
      ) : null}

      <div className="page-toolbar inbox-toolbar">
        <div className="inbox-tabs">
          {ATTENTION_FILTERS.map(([value, label]) => {
            const total = count(value);
            return (
              <button
                className={`chip ${filter === value ? "active" : ""}`}
                type="button"
                key={value}
                aria-pressed={filter === value}
                aria-label={`${label}, ${total} ${total === 1 ? "item" : "items"}`}
                onClick={() => props.onFilterChange(value)}
              >
                {label} {total}
              </button>
            );
          })}
        </div>
        <div className="inbox-toolbar-actions">
          <button
            className="btn small"
            type="button"
            disabled={loading || checking}
            onClick={() =>
              void load(
                hydrated || items.length > 0 || approvals.length > 0
                  ? "revalidate"
                  : "initial",
              )
            }
          >
            {loading ? "Loading…" : "Refresh"}
          </button>
          <button
            className="btn small"
            type="button"
            onClick={props.onNewSession}
          >
            New session
          </button>
        </div>
      </div>

      {loading && items.length === 0 && approvals.length === 0 ? (
        <div className="empty">Loading attention…</div>
      ) : checking && items.length === 0 && approvals.length === 0 ? (
        <div className="empty">Checking for requests…</div>
      ) : visible.length === 0 && visibleApprovals.length === 0 ? (
        <div className="empty">Nothing needs you right now.</div>
      ) : (
        <>
          {visibleApprovals.length > 0 ? (
            <section className="inbox-group">
              <div className="inbox-group-head">
                <span>Automation</span>
                <span className="line" />
                <span>{visibleApprovals.length}</span>
              </div>
              {visibleApprovals.map((approval) => (
                <AttentionCard
                  client={props.client}
                  item={approvalAttention(approval)}
                  key={approval.id}
                  busy={busyID === approval.id}
                  detail={`${approval.watcherID} · ${automationReasonLabel(
                    approval.reason,
                  )}${approval.proposed ? ` · ${approval.proposed.text}` : ""}`}
                  onAction={(action) => void actOnApproval(approval, action)}
                  onOpen={() => props.onOpen(approval.sessionRef)}
                />
              ))}
            </section>
          ) : null}
          {groups
            .filter(([, groupItems]) => groupItems.length > 0)
            .map(([label, groupItems]) => (
              <section className="inbox-group" key={label}>
                <div className="inbox-group-head">
                  <span>{label}</span>
                  <span className="line" />
                  <span>{groupItems.length}</span>
                </div>
                {groupItems.map((item) => (
                  <AttentionCard
                    client={props.client}
                    item={item}
                    key={item.id}
                    busy={busyID === item.id}
                    detail={
                      isRelayAttention(item)
                        ? relayDetailText(item)
                        : attentionDetailText(item)
                    }
                    onAction={(action, input) => void act(item, action, input)}
                    onOpen={() => props.onOpen(item.sessionRef)}
                  />
                ))}
              </section>
            ))}
        </>
      )}
    </>
  );
}


export function attentionDetailText(item: Attention): string | undefined {
  if (item.type !== "question") return undefined;
  const payload = item.payload;
  if (!payload || typeof payload !== "object") return undefined;
  for (const key of ["description", "message", "question", "text"]) {
    const value = (payload as Record<string, unknown>)[key];
    if (typeof value === "string" && value.trim()) {
      const detail = value.trim();
      if (
        detail !== item.summary.trim() &&
        detail !== item.title.trim() &&
        !item.summary.includes(detail)
      ) {
        return detail;
      }
    }
  }
  return undefined;
}

export function latestQuestionText(messages: Message[]): string | undefined {
  for (let index = messages.length - 1; index >= 0; index -= 1) {
    const message = messages[index];
    if (!message || message.role !== "assistant") continue;
    const text = message.parts
      .filter((part) => part.type === "text")
      .map((part) => part.text)
      .join("\n")
      .trim();
    if (!text) continue;
    const paragraphs = text
      .split(/\n\s*\n/)
      .map((paragraph) => paragraph.trim())
      .filter(Boolean);
    for (
      let paragraph = paragraphs.length - 1;
      paragraph >= 0;
      paragraph -= 1
    ) {
      const lines = (paragraphs[paragraph] ?? "")
        .split("\n")
        .map((line) => line.trim())
        .filter(Boolean);
      for (let line = lines.length - 1; line >= 0; line -= 1) {
        const candidate = (lines[line] ?? "")
          .replace(/^[-*]\s+/, "")
          .replace(/^\d+[.)]\s+/, "")
          .trim();
        if (candidate.includes("?") && candidate.length <= 500) {
          return candidate;
        }
      }
    }
  }
  return undefined;
}

type AttentionDraftPayload = {
  v: 1;
  values: Record<string, unknown>;
};

function attentionInitialValues(
  fields: NonNullable<Attention["fields"]>,
): Record<string, unknown> {
  return Object.fromEntries(
    fields.map((field) => [
      field.id,
      field.defaultValue ??
        (field.type === "boolean"
          ? false
          : field.type === "multiselect"
            ? []
            : ""),
    ]),
  );
}

function encodeAttentionDraft(values: Record<string, unknown>): string {
  return JSON.stringify({ v: 1, values } satisfies AttentionDraftPayload);
}

function decodeAttentionDraft(
  text: string,
  fields: NonNullable<Attention["fields"]>,
): Record<string, unknown> | undefined {
  if (!text) return undefined;
  try {
    const parsed = JSON.parse(text) as unknown;
    if (!parsed || typeof parsed !== "object") return undefined;
    const payload = parsed as Partial<AttentionDraftPayload>;
    if (
      payload.v !== 1 ||
      !payload.values ||
      typeof payload.values !== "object"
    ) {
      return undefined;
    }
    const allowed = new Set(fields.map((field) => field.id));
    return Object.fromEntries(
      Object.entries(payload.values).filter(([id]) => allowed.has(id)),
    );
  } catch {
    return undefined;
  }
}

export function AttentionCard(props: {
  client: HubClient;
  item: Attention;
  busy: boolean;
  inline?: boolean;
  detail?: string;
  onAction: (action: string, input?: Record<string, unknown>) => void;
  onOpen?: () => void;
  onRetry?: () => void | Promise<void>;
  retryBusy?: boolean;
  retryReview?: Omit<
    RetryReviewConfig,
    "isError" | "onContinue" | "continueBusy"
  >;
  onContinue?: () => void;
  continueBusy?: boolean;
}) {
  const item = props.item;
  const reviewId = `retry-review-attention-${item.id}`;
  const review = useRetryReview({
    client: props.client,
    sessionRef: item.sessionRef,
    messageId: props.retryReview?.messageId ?? "",
    enabled: Boolean(props.retryReview && props.onRetry),
    onRetry: () => props.onRetry?.(),
  });
  const reviewConfig: RetryReviewConfig | undefined = props.retryReview
    ? {
        ...props.retryReview,
        isError: true,
        ...(props.onContinue ? { onContinue: props.onContinue } : {}),
        ...(props.continueBusy !== undefined
          ? { continueBusy: props.continueBusy }
          : {}),
      }
    : undefined;
  const fields = item.fields ?? [];
  const hasFields = fields.length > 0;
  const [values, setValues] = useState<Record<string, unknown>>(() =>
    attentionInitialValues(fields),
  );
  const touched = useRef(false);
  const submitted = useRef(false);
  const draft = useDraftSlot({
    client: props.client,
    key: hasFields ? `draft:attention:${item.id}` : undefined,
    enabled: hasFields,
    onLoad: (text) => {
      const saved = decodeAttentionDraft(text, fields);
      if (!saved) return;
      setValues((current) => ({
        ...attentionInitialValues(fields),
        ...current,
        ...saved,
      }));
    },
  });
  const draftStatus = draftSlotStatusText(draft.status);
  useEffect(() => {
    if (!draft.loaded || !hasFields || !touched.current) return;
    draft.save(encodeAttentionDraft(values));
  }, [draft.loaded, draft.save, hasFields, values]);
  useEffect(() => {
    return () => {
      if (submitted.current) void draft.clear();
    };
  }, [draft.clear]);
  const answerAction = item.actions.find((action) => action.id === "answer");
  const missingRequired = fields.filter((field) => {
    if (!field.required) return false;
    const value = values[field.id];
    return (
      value === undefined ||
      value === "" ||
      (Array.isArray(value) && value.length === 0)
    );
  });
  const actionInput = () => (hasFields ? { fields: values } : {});
  const setFieldValue = (id: string, value: unknown) => {
    touched.current = true;
    setValues((current) => ({ ...current, [id]: value }));
  };

  return (
    <article
      className={`attention-card ${item.priority === "blocking" ? "blocking" : ""}`}
    >
      <div className="attention-top">
        <span
          className={`type-badge ${isRelayAttention(item) ? "handoff" : item.type}`}
        >
          {isRelayAttention(item) ? "Relay" : ATTENTION_LABELS[item.type]}
        </span>
        <span className="attention-provider">
          {providerLabel(item.sessionRef.split(":")[0] ?? "")}
        </span>
        <time
          className="attention-age"
          dateTime={new Date(item.createdAt).toISOString()}
          title={formatDateTime(item.createdAt)}
        >
          {relativeTime(item.createdAt)}
        </time>
      </div>
      <div className="attention-title">{item.title}</div>
      <div className="attention-summary">{item.summary}</div>
      {props.detail ? (
        <div className="attention-detail">{props.detail}</div>
      ) : null}

      {hasFields ? (
        <div className="attention-fields">
          {fields.map((field) => (
            <AttentionFieldInput
              field={field}
              key={field.id}
              attentionID={item.id}
              value={values[field.id]}
              onValue={(value) => setFieldValue(field.id, value)}
            />
          ))}
          {draftStatus ? (
            <span className="attention-help" role="status">
              {draftStatus}
            </span>
          ) : null}
        </div>
      ) : null}

      <div className="attention-actions">
        {item.actions
          .filter((action) => action.id !== "answer")
          .map((action) => (
            <button
              className={`btn small ${action.style === "primary" ? "primary" : action.style === "danger" ? "danger" : ""}`}
              type="button"
              key={action.id}
              disabled={props.busy}
              onClick={() => props.onAction(action.id)}
            >
              {action.label}
            </button>
          ))}
        {props.onRetry && reviewConfig && !review.open ? (
          <button
            className="btn small"
            type="button"
            ref={review.triggerRef}
            aria-expanded={review.open}
            aria-controls={reviewId}
            disabled={props.busy || props.retryBusy}
            onClick={review.start}
          >
            {props.retryBusy ? "Retrying…" : "Retry turn"}
          </button>
        ) : props.onRetry && !reviewConfig ? (
          <button
            className="btn small"
            type="button"
            disabled={props.busy || props.retryBusy}
            onClick={() => void props.onRetry?.()}
          >
            {props.retryBusy ? "Retrying…" : "Retry turn"}
          </button>
        ) : null}
        {props.onContinue && !(reviewConfig && review.open) ? (
          <button
            className="btn small secondary"
            type="button"
            disabled={props.busy || props.continueBusy}
            onClick={props.onContinue}
          >
            {props.continueBusy ? "Sending…" : "Continue"}
          </button>
        ) : null}
        {answerAction ? (
          <button
            className="btn primary small"
            type="button"
            disabled={props.busy || missingRequired.length > 0}
            aria-describedby={
              missingRequired.length > 0
                ? `attention-required-${item.id}`
                : undefined
            }
            onClick={() => {
              submitted.current = true;
              props.onAction("answer", actionInput());
            }}
          >
            {answerAction.label}
          </button>
        ) : null}
        {answerAction && missingRequired.length > 0 ? (
          <span
            className="attention-required"
            id={`attention-required-${item.id}`}
            aria-live="polite"
          >
            Complete {missingRequired.map((field) => field.label).join(", ")}
          </span>
        ) : null}
        {!props.inline && props.onOpen ? (
          <button
            className="attention-open"
            type="button"
            onClick={props.onOpen}
          >
            Open session
          </button>
        ) : null}
      </div>
      {reviewConfig && review.open ? (
        <RetryReviewPanel
          id={reviewId}
          title="Retry turn"
          review={review}
          config={reviewConfig}
        />
      ) : null}
    </article>
  );
}

export function QuestionAnswerCard(props: { answered: AnsweredQuestionPart }) {
  const { answered } = props;
  const multiple = answered.questions.length > 1;
  return (
    <section
      className="question-answer"
      aria-label={multiple ? "Answered questions" : "Answered question"}
    >
      <div className="question-answer-top">
        <span className="type-badge question">Question</span>
        <span className="question-answer-state">Answered</span>
        {answered.completedAt !== undefined ? (
          <time
            dateTime={new Date(answered.completedAt).toISOString()}
            title={formatDateTime(answered.completedAt)}
          >
            {formatTime(answered.completedAt)}
          </time>
        ) : null}
      </div>
      <div className="question-answer-items">
        {answered.questions.map((question, index) => (
          <div
            className="question-answer-item"
            key={`${question.question}:${index}`}
          >
            {question.header && question.header !== question.question ? (
              <div className="question-answer-header">{question.header}</div>
            ) : null}
            <p className="question-answer-prompt">{question.question}</p>
            <div className="question-answer-response">
              <span className="question-answer-label">
                {question.answers.length > 1 ? "Selected" : "Answer"}
              </span>
              {question.answers.length === 0 ? (
                <p className="question-answer-value empty">
                  No answer recorded
                </p>
              ) : question.answers.length === 1 ? (
                <p className="question-answer-value">{question.answers[0]}</p>
              ) : (
                <ul className="question-answer-values">
                  {question.answers.map((answer, answerIndex) => (
                    <li key={`${answer}:${answerIndex}`}>{answer}</li>
                  ))}
                </ul>
              )}
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}

function AttentionFieldInput(props: {
  field: NonNullable<Attention["fields"]>[number];
  attentionID: string;
  value: unknown;
  onValue: (value: unknown) => void;
}) {
  const { field } = props;
  if (field.type === "boolean") {
    return (
      <label className="attention-check">
        <input
          type="checkbox"
          checked={Boolean(props.value)}
          aria-required={field.required || undefined}
          onChange={(event) =>
            props.onValue((event.currentTarget as HTMLInputElement).checked)
          }
        />
        <span>{field.label}</span>
        {field.description ? (
          <small className="attention-help">{field.description}</small>
        ) : null}
      </label>
    );
  }
  if (field.type === "select" || field.type === "multiselect") {
    return (
      <AttentionChoiceField
        field={field}
        attentionID={props.attentionID}
        value={props.value}
        onValue={props.onValue}
      />
    );
  }
  if (field.type === "textarea") {
    return (
      <label className="attention-field attention-field-wide">
        <span className="attention-field-title">{field.label}</span>
        {field.description ? (
          <p className="attention-question">{field.description}</p>
        ) : null}
        <textarea
          rows={3}
          value={typeof props.value === "string" ? props.value : ""}
          placeholder={field.placeholder}
          aria-required={field.required || undefined}
          onChange={(event) =>
            props.onValue((event.currentTarget as HTMLTextAreaElement).value)
          }
        />
      </label>
    );
  }
  return (
    <label
      className={`attention-field ${field.type === "number" ? "" : "attention-field-wide"}`}
    >
      <span className="attention-field-title">{field.label}</span>
      {field.description ? (
        <p className="attention-question">{field.description}</p>
      ) : null}
      <input
        type={field.type === "number" ? "number" : "text"}
        value={
          typeof props.value === "string" || typeof props.value === "number"
            ? props.value
            : ""
        }
        placeholder={field.placeholder}
        aria-required={field.required || undefined}
        onChange={(event) => {
          const value = (event.currentTarget as HTMLInputElement).value;
          props.onValue(
            field.type === "number"
              ? value === ""
                ? ""
                : Number(value)
              : value,
          );
        }}
      />
    </label>
  );
}

function AttentionChoiceField(props: {
  field: NonNullable<Attention["fields"]>[number];
  attentionID: string;
  value: unknown;
  onValue: (value: unknown) => void;
}) {
  const { field } = props;
  const multiple = field.type === "multiselect";
  const options = field.options ?? [];
  const optionValues = new Set(options.map((option) => option.value));
  const selectedValues = Array.isArray(props.value)
    ? props.value.filter((item): item is string => typeof item === "string")
    : [];
  const selected = typeof props.value === "string" ? props.value : "";
  const customValue = multiple
    ? (selectedValues.find((value) => !optionValues.has(value)) ?? "")
    : selected !== "" && !optionValues.has(selected)
      ? selected
      : "";
  const selectedOptions = multiple
    ? selectedValues.filter((value) => optionValues.has(value))
    : [];
  const [customMode, setCustomMode] = useState(Boolean(customValue));

  useEffect(() => {
    if (customValue) setCustomMode(true);
  }, [customValue]);

  const setCustomModeValue = (enabled: boolean) => {
    setCustomMode(enabled);
    if (multiple) {
      props.onValue(
        enabled
          ? [...selectedOptions, ...(customValue ? [customValue] : [])]
          : selectedOptions,
      );
      return;
    }
    if (enabled) {
      if (options.some((option) => option.value === selected)) {
        props.onValue("");
      }
    } else {
      props.onValue("");
    }
  };

  const toggleOption = (optionValue: string, checked: boolean) => {
    if (multiple) {
      const next = checked
        ? [...new Set([...selectedOptions, optionValue])]
        : selectedOptions.filter((value) => value !== optionValue);
      props.onValue(
        customMode && customValue ? [...next, customValue] : next,
      );
      return;
    }
    setCustomMode(false);
    props.onValue(optionValue);
  };

  const setCustomValue = (value: string) => {
    if (multiple) {
      props.onValue([...selectedOptions, ...(value ? [value] : [])]);
      return;
    }
    props.onValue(value);
  };

  const name = `attention-${props.attentionID}-${field.id}`;
  return (
    <fieldset className="attention-field attention-field-wide attention-choice-field">
      <legend className="attention-field-title">{field.label}</legend>
      {field.description ? (
        <p className="attention-question">{field.description}</p>
      ) : null}
      <span className="attention-help">
        {multiple ? "Select one or more answers" : "Select one answer"}
      </span>
      <div className="attention-choices">
        {options.map((option, index) => {
          const checked = multiple
            ? selectedOptions.includes(option.value)
            : !customMode && selected === option.value;
          return (
            <label
              className={`attention-choice ${checked ? "selected" : ""}`}
              key={option.value}
            >
              <input
                type={multiple ? "checkbox" : "radio"}
                name={multiple ? undefined : name}
                checked={checked}
                aria-required={field.required || undefined}
                onChange={(event) =>
                  toggleOption(option.value, event.currentTarget.checked)
                }
              />
              <span className="attention-choice-copy">
                <span className="attention-choice-label">{option.label}</span>
                {option.description ? (
                  <span className="attention-choice-desc">
                    {option.description}
                  </span>
                ) : null}
              </span>
              <span className="attention-choice-index" aria-hidden="true">
                {index + 1}
              </span>
            </label>
          );
        })}
        {field.custom ? (
          <label
            className={`attention-choice ${customMode ? "selected" : ""}`}
          >
            <input
              type={multiple ? "checkbox" : "radio"}
              name={multiple ? undefined : name}
              checked={customMode}
              aria-required={field.required || undefined}
              onChange={(event) =>
                setCustomModeValue(event.currentTarget.checked)
              }
            />
            <span className="attention-choice-copy">
              <span className="attention-choice-label">
                Type your own answer…
              </span>
              {customMode ? (
                <input
                  className="attention-choice-input"
                  type="text"
                  value={customValue}
                  placeholder="Type your answer"
                  aria-label={`Your answer for ${field.label}`}
                  onChange={(event) => setCustomValue(event.currentTarget.value)}
                />
              ) : null}
            </span>
            <span className="attention-choice-index" aria-hidden="true">
              {options.length + 1}
            </span>
          </label>
        ) : null}
      </div>
    </fieldset>
  );
}
