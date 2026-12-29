import { createHash, randomUUID } from "node:crypto";
import {
  DEFAULT_HANDOFF_POLICY,
  type Handoff,
  type HandoffPolicy,
  type HandoffPolicyView,
  type HandoffStatus,
  type Message,
  type Session,
} from "@amoshydra/oktoso-contracts";
import type { StateStore } from "@amoshydra/oktoso-storage";
import { badRequest, conflict, notFound, notImplemented } from "../domain/errors";
import { extractInBandReply, withReplyFooter } from "../domain/handoff-text";
import { extractRelayProposal } from "../domain/relay-text";
import type { EventBus } from "./event-bus";
import type { SessionActions } from "./session-actions";
import type { SessionService } from "./session-service";

const MAX_PENDING_PER_SOURCE = 3;

/**
 * Session events that mean a turn finished. Older providers emit
 * `session.idle`; OpenCode 2.4.x emits `session.execution.*`.
 */
const TURN_COMPLETE_EVENTS = new Set([
  "session.idle",
  "session.execution.succeeded",
  "session.execution.failed",
  "session.execution.cancelled",
]);

export interface HandoffServiceOptions {
  store: StateStore;
  sessions: SessionService;
  actions: SessionActions;
  events: EventBus;
  now?: () => number;
  idFactory?: () => string;
}

export interface ProposeHandoffInput {
  sourceRef?: string;
  targetRef: string;
  message: string;
  reason?: string;
  /** Compact evidence reference: queue entry, log line, commit, or run. */
  evidence?: string;
  /** The calling agent's native session ID, when the transport knows it. */
  callerSessionId?: string;
  /** Provenance from the calling surface; defaults from the caller hint. */
  createdBy?: "agent" | "owner";
  /** The caller's resolved session ref, when known. */
  createdByRef?: string;
  /** Root handoff id for a threaded reply; defaults to the new id. */
  threadId?: string;
  /** The handoff this row replies to; absent on a root. */
  replyTo?: string;
  /** The owner opts this thread into automatic replies. */
  autoApproveReplies?: boolean;
  /** Set false for a status update that needs no answer. */
  expectsReply?: boolean;
}

export interface ReplyHandoffInput {
  /** Optional caller source; defaults to the original target. */
  sourceRef?: string;
  message: string;
  reason?: string;
  /** Compact evidence reference: queue entry, log line, commit, or run. */
  evidence?: string;
  /** The calling agent's native session ID, when the transport knows it. */
  callerSessionId?: string;
  /** Provenance from the calling surface; defaults from the caller hint. */
  createdBy?: "agent" | "owner";
  /** The caller's resolved session ref, when known. */
  createdByRef?: string;
  /** Set false when the answer closes the exchange. */
  expectsReply?: boolean;
}

function matchesSession(
  session: { ref: string; nativeID: string },
  value: string,
): boolean {
  return (
    session.ref === value ||
    session.nativeID === value ||
    session.ref.endsWith(`:${value}`)
  );
}

function shortLabel(value: string, max: number): string {
  return value.length <= max ? value : `${value.slice(0, max - 1)}…`;
}

function proposalFingerprint(text: string): string {
  return createHash("sha256")
    .update(text.replace(/\r\n?/g, "\n").trim())
    .digest("hex")
    .slice(0, 32);
}

/**
 * Build the provider-visible receipt that is queued for the source session.
 *
 * The model-visible text is deliberately compact: the source agent already
 * accepted the handoff and does not need the full instruction repeated in its
 * context. The full payload stays in metadata for audit and rehydration.
 */
function syntheticReceipt(handoff: Handoff, at: number) {
  const timestamp = new Date(at).toISOString();
  return {
    id: `msg_handoff_${createHash("sha256")
      .update(handoff.id)
      .digest("hex")
      .slice(0, 24)}`,
    description: shortLabel(`Handoff sent to ${handoff.targetTitle}`, 120),
    text: [
      `Handoff receipt: the owner sent a handoff from this session to "${handoff.targetTitle}" (${handoff.targetRef}) at ${timestamp}.`,
      "No action is required.",
      ...(handoff.evidence ? [`Evidence: ${handoff.evidence}`] : []),
    ].join("\n\n"),
    metadata: {
      handoffID: handoff.id,
      sourceRef: handoff.sourceRef,
      targetRef: handoff.targetRef,
      targetTitle: handoff.targetTitle,
      message: handoff.message,
      ...(handoff.reason ? { reason: handoff.reason } : {}),
      ...(handoff.evidence ? { evidence: handoff.evidence } : {}),
      ...(handoff.createdBy ? { createdBy: handoff.createdBy } : {}),
      ...(handoff.createdByRef ? { createdByRef: handoff.createdByRef } : {}),
      ...(handoff.threadId ? { threadId: handoff.threadId } : {}),
      ...(handoff.replyTo ? { replyTo: handoff.replyTo } : {}),
      sentAt: at,
    },
  };
}

/**
 * Cross-session work handoffs.
 *
 * An agent proposes; the hub stores a pending card in the source session. The
 * owner edits/approves in that chat, and only then does the hub call the normal
 * send path with an idempotency key. Proposal alone never messages the target.
 */
export class HandoffService {
  private readonly now: () => number;
  private readonly idFactory: () => string;
  private readonly capturedInBand = new Set<string>();
  private readonly capturedRelays = new Set<string>();
  private readonly captureWarnings = new Set<string>();
  private readonly scanInFlight = new Map<string, Promise<Handoff[]>>();
  private readonly recoveryTimers = new Map<
    string,
    ReturnType<typeof setTimeout>
  >();

  constructor(private readonly options: HandoffServiceOptions) {
    this.now = options.now ?? Date.now;
    this.idFactory = options.idFactory ?? (() => `hnd_${randomUUID()}`);
    options.events.subscribe((event) => {
      if (
        event.type === "message.created" ||
        event.type === "message.updated"
      ) {
        const message = (event.data as { message?: Message } | undefined)
          ?.message;
        if (!message) return;
        const sessionRef = event.sessionRef ?? message.sessionRef;
        if (!sessionRef) return;
        if (message.role === "user") {
          // A new user message means the conversation moved on. Pending proposals
          // are stale; abort them instead of leaving an action at the bottom.
          // Updates to an older user message must not abort a newer proposal, so
          // an update only cancels proposals created at or before that message.
          void this.cancelPendingForSource(
            sessionRef,
            event.type === "message.updated"
              ? { createdBefore: message.createdAt }
              : {},
          ).catch(() => undefined);
          return;
        }
        if (message.role === "assistant" && !message.streaming) {
          void this.captureInBandReplyFromMessage(sessionRef, message).catch(
            () => undefined,
          );
          void this.captureRelayProposalFromMessage(sessionRef, message).catch(
            () => undefined,
          );
        }
        return;
      }
      if (event.type === "session.updated" && event.sessionRef) {
        const eventType = (
          event.data as { eventType?: unknown } | undefined
        )?.eventType;
        const sync = eventType === "session.sync";
        const complete =
          sync ||
          typeof eventType !== "string" ||
          TURN_COMPLETE_EVENTS.has(eventType);
        if (!complete && !this.hasUnansweredInbound(event.sessionRef)) return;
        this.scheduleSessionScan(event.sessionRef);
      }
    });
  }

  async propose(input: ProposeHandoffInput): Promise<Handoff> {
    const message = input.message.trim();
    if (!message) throw badRequest("A handoff message is required");
    const source = await this.resolveSource(
      input.sourceRef,
      input.callerSessionId,
    );
    const target = await this.options.sessions.get(input.targetRef);
    if (source.ref === target.ref) {
      throw badRequest("A session cannot hand off work to itself");
    }
    if (target.readOnly) {
      throw conflict("The relay target is read-only; choose a writable session.");
    }
    const expectsReply = source.readOnly ? false : input.expectsReply;

    const createdBy =
      input.createdBy ?? (input.callerSessionId ? "agent" : "owner");
    const createdByRef =
      input.createdByRef ?? (createdBy === "agent" ? source.ref : undefined);
    const id = this.idFactory();
    const handoff: Handoff = {
      id,
      sourceRef: source.ref,
      sourceTitle: source.title,
      targetRef: target.ref,
      targetTitle: target.title,
      targetProviderID: target.providerID,
      ...(target.project ? { targetProject: target.project } : {}),
      ...(source.project ? { sourceProject: source.project } : {}),
      message,
      ...(input.reason ? { reason: input.reason.trim() } : {}),
      ...(input.evidence ? { evidence: input.evidence.trim() } : {}),
      threadId: input.threadId ?? id,
      ...(input.replyTo ? { replyTo: input.replyTo } : {}),
      autoApproveReplies: input.autoApproveReplies === true,
      ...(expectsReply === false ? { expectsReply: false } : {}),
      status: "pending",
      createdAt: this.now(),
      updatedAt: this.now(),
      createdBy,
      ...(createdByRef ? { createdByRef } : {}),
    };

    await this.options.store.update((state) => {
      const pending = state.handoffs.filter(
        (entry) =>
          entry.sourceRef === handoff.sourceRef && entry.status === "pending",
      );
      if (pending.length >= MAX_PENDING_PER_SOURCE) {
        throw conflict(
          `This session already has ${MAX_PENDING_PER_SOURCE} pending handoffs`,
        );
      }
      state.handoffs.unshift(handoff);
      state.handoffs = state.handoffs.slice(0, 100);
    });
    await this.publish("handoff.created", handoff);
    return handoff;
  }

  list(
    query: {
      sourceRef?: string;
      targetRef?: string;
      status?: HandoffStatus;
      threadId?: string;
    } = {},
  ): Handoff[] {
    const state = this.options.store.getState();
    const rows = state.handoffs
      .filter(
        (handoff) =>
          (!query.sourceRef || handoff.sourceRef === query.sourceRef) &&
          (!query.targetRef || handoff.targetRef === query.targetRef) &&
          (!query.status || handoff.status === query.status) &&
          (!query.threadId ||
            (handoff.threadId ?? handoff.id) === query.threadId),
      )
      .sort((left, right) => right.createdAt - left.createdAt);
    return rows.map((handoff) => this.withReplyState(handoff, state.handoffs));
  }

  /** The parent card reports the state of its latest uncancelled reply. */
  private withReplyState(handoff: Handoff, handoffs: Handoff[]): Handoff {
    const latest = handoffs
      .filter(
        (entry) => entry.replyTo === handoff.id && entry.status !== "cancelled",
      )
      .sort((left, right) => right.createdAt - left.createdAt)[0];
    if (!latest) return handoff;
    const replyState =
      latest.status === "sent"
        ? "sent"
        : latest.status === "pending"
          ? "pending"
          : latest.status === "failed"
            ? "failed"
            : undefined;
    if (!replyState) return handoff;
    return {
      ...handoff,
      replyState,
      ...(replyState === "pending" && latest.autoApprovalReason
        ? { replyAutoApprovalReason: latest.autoApprovalReason }
        : {}),
      ...(replyState === "sent" && latest.autoApprovedAt
        ? { replyAutoApprovedAt: latest.autoApprovedAt }
        : {}),
    };
  }

  /** Exact ID, or a unique 12-character relay code. */
  private resolveHandoff(id: string): Handoff | undefined {
    const exact = this.get(id);
    if (exact) return exact;
    if (!id.startsWith("hnd_") || id.length < 12) return undefined;
    const prefix = id.slice(0, 12);
    const matches = this.options.store
      .getState()
      .handoffs.filter(
        (handoff) => handoff.status === "sent" && handoff.id.startsWith(prefix),
      );
    return matches.length === 1 ? matches[0] : undefined;
  }

  get(id: string): Handoff | undefined {
    const state = this.options.store.getState();
    const handoff = state.handoffs.find((entry) => entry.id === id);
    return handoff ? this.withReplyState(handoff, state.handoffs) : undefined;
  }

  /**
   * Reply in the original handoff's thread. The reply is a new pending
   * handoff from the original target back to the original source; the owner
   * still approves it before anything is sent.
   */
  async reply(parentId: string, input: ReplyHandoffInput): Promise<Handoff> {
    const parent = this.resolveHandoff(parentId);
    if (!parent) throw notFound("Handoff not found");
    if (parent.status !== "sent") {
      throw conflict("Only a sent handoff can be replied to");
    }
    if (await this.isSessionReadOnly(parent.sourceRef)) {
      throw conflict(
        "The source session is read-only; a reply cannot be delivered there.",
      );
    }
    if (input.sourceRef || input.callerSessionId) {
      const source = await this.resolveSource(
        input.sourceRef,
        input.callerSessionId,
      );
      if (source.ref !== parent.targetRef) {
        throw badRequest("Only the target session can reply to this handoff");
      }
    }
    const reply = await this.propose({
      sourceRef: parent.targetRef,
      targetRef: parent.sourceRef,
      message: input.message,
      ...(input.reason ? { reason: input.reason } : {}),
      ...(input.evidence ? { evidence: input.evidence } : {}),
      ...(input.callerSessionId
        ? { callerSessionId: input.callerSessionId }
        : {}),
      ...(input.createdBy ? { createdBy: input.createdBy } : {}),
      ...(input.createdByRef ? { createdByRef: input.createdByRef } : {}),
      ...(input.expectsReply === false ? { expectsReply: false } : {}),
      threadId: parent.threadId ?? parent.id,
      replyTo: parent.id,
    });
    const result = await this.autoApproveReply(reply, parent);
    await this.publishThreadRoot(parent);
    return result;
  }

  /**
   * Capture an in-band Handoff-Reply block from a completed assistant message
   * when the target session does not have oktoso-mcp installed.
   */
  private hasProposalFingerprint(ref: string, fingerprint: string): boolean {
    return (this.options.store.getState().handoffScans ?? []).some(
      (entry) => entry.ref === ref && entry.fingerprint === fingerprint,
    );
  }

  async captureInBandReplyFromMessage(
    sessionRef: string,
    message: Message,
  ): Promise<Handoff | undefined> {
    if (message.role !== "assistant" || message.streaming) return undefined;
    const text = message.parts
      .flatMap((part) => (part.type === "text" ? [part.text] : []))
      .join("\n\n")
      .trim();
    if (!text) {
      return this.captureInBandReplyOnIdle(sessionRef);
    }
    const extracted = extractInBandReply(text);
    if (!extracted) return undefined;

    const parent = this.resolveHandoff(extracted.handoffId);
    if (!parent || parent.status !== "sent" || parent.targetRef !== sessionRef) {
      await this.publishCaptureFailure(
        sessionRef,
        extracted.handoffId,
        parent?.targetRef !== undefined && parent.targetRef !== sessionRef
          ? "This reply block came from a session that is not the relay target."
          : "No sent relay matches this reply code.",
        message.id,
      );
      return undefined;
    }
    if (await this.isSessionReadOnly(parent.sourceRef)) {
      await this.publishCaptureFailure(
        sessionRef,
        extracted.handoffId,
        "The source session is read-only; reply there directly instead.",
        message.id,
      );
      return undefined;
    }
    const replyFingerprint = `reply:${parent.id}:${proposalFingerprint(extracted.message)}`;
    if (this.hasProposalFingerprint(sessionRef, replyFingerprint)) {
      return undefined;
    }
    // A fast local model can finish its turn in the same millisecond the hub
    // records sentAt, so the provider timestamp may be a few ms earlier.
    // Allow a small clock/ordering tolerance; the relay id still has to match.
    const notBefore = (parent.sentAt ?? parent.createdAt) - 5_000;
    if (message.createdAt > 0 && message.createdAt < notBefore) {
      return undefined;
    }

    const key = `${parent.id}:${message.id}`;
    if (this.capturedInBand.has(key)) return undefined;
    const replies = this.list({
      threadId: parent.threadId ?? parent.id,
    }).filter((entry) => entry.replyTo === parent.id);
    // A cancelled reply with the same text is a decision, not an invitation to
    // recapture the old assistant block on a later scan or after a restart.
    const alreadyReplied = replies.some(
      (entry) =>
        entry.status !== "cancelled" || entry.message === extracted.message,
    );
    if (alreadyReplied) {
      await this.rememberProposalFingerprint(sessionRef, replyFingerprint);
      return undefined;
    }

    this.capturedInBand.add(key);
    if (this.capturedInBand.size > 1_000) {
      const oldest = this.capturedInBand.values().next().value;
      if (oldest) this.capturedInBand.delete(oldest);
    }

    const captured = await this.reply(parent.id, {
      sourceRef: sessionRef,
      message: extracted.message,
      createdBy: "agent",
      createdByRef: sessionRef,
    });
    await this.rememberProposalFingerprint(sessionRef, replyFingerprint);
    return captured;
  }

  private async publishThreadRoot(parent: Handoff): Promise<void> {
    const root = this.get(parent.threadId ?? parent.id);
    if (!root) return;
    await this.options.events
      .publish("handoff.updated", { handoff: root }, { sessionRef: root.sourceRef })
      .catch(() => undefined);
  }

  private async publishCaptureFailure(
    sessionRef: string,
    handoffId: string,
    reason: string,
    messageID: string,
  ): Promise<void> {
    const key = `${messageID}:${handoffId}`;
    if (this.captureWarnings.has(key)) return;
    this.captureWarnings.add(key);
    if (this.captureWarnings.size > 1_000) {
      const oldest = this.captureWarnings.values().next().value;
      if (oldest) this.captureWarnings.delete(oldest);
    }
    await this.options.events
      .publish(
        "handoff.capture_failed",
        { handoffId, reason },
        { sessionRef },
      )
      .catch(() => undefined);
  }

  /** True when this session has a sent relay that has not been answered. */
  private hasUnansweredInbound(sessionRef: string): boolean {
    return this.list({ targetRef: sessionRef, status: "sent" }).some(
      (parent) =>
        !this.list({ threadId: parent.threadId ?? parent.id }).some(
          (entry) =>
            entry.replyTo === parent.id && entry.status !== "cancelled",
        ),
    );
  }

  /**
   * Providers do not all emit message events; some only stream text and emit
   * a session-level completion. Debounce a transcript re-read on every
   * turn-complete event, for every session, so both replies to inbound relays
   * and outbound relay proposals are captured. A session with an unanswered
   * inbound relay still scans on any update, for providers that never emit a
   * completion event.
   */
  private scheduleSessionScan(sessionRef: string): void {
    if (this.recoveryTimers.has(sessionRef)) return;
    const timer = setTimeout(() => {
      this.recoveryTimers.delete(sessionRef);
      void this.scanSession(sessionRef).catch(() => undefined);
    }, 300);
    this.recoveryTimers.set(sessionRef, timer);
  }

  /** One-shot startup backfill for replies that arrived before an event. */
  async recoverInBandReplies(): Promise<number> {
    const cutoff = this.now() - 24 * 60 * 60 * 1_000;
    const targets = new Set(
      this.list({ status: "sent" })
        .filter((parent) => (parent.sentAt ?? parent.createdAt) >= cutoff)
        .filter(
          (parent) =>
            !this.list({ threadId: parent.threadId ?? parent.id }).some(
              (entry) =>
                entry.replyTo === parent.id && entry.status !== "cancelled",
            ),
        )
        .map((parent) => parent.targetRef),
    );
    let recovered = 0;
    for (const ref of targets) {
      const reply = await this.captureInBandReplyOnIdle(ref).catch(
        () => undefined,
      );
      if (reply) recovered += 1;
    }
    return recovered;
  }

  /**
   * Transcript fallback for providers that only stream text. Reads the recent
   * assistant turns and captures both a reply to an inbound relay and an
   * outbound relay proposal.
   */
  async captureInBandReplyOnIdle(
    sessionRef: string,
  ): Promise<Handoff | undefined> {
    if (typeof this.options.sessions.messages !== "function") return undefined;

    const page = await this.options.sessions.messages(
      sessionRef,
      { limit: 5, order: "desc" },
      { recordTranscript: false },
    );
    for (const message of page.data) {
      if (message.role !== "assistant" || message.streaming) continue;
      const text = message.parts
        .flatMap((part) => (part.type === "text" ? [part.text] : []))
        .join("\n\n")
        .trim();
      if (!text) continue;
      const captured = await this.captureInBandReplyFromMessage(
        sessionRef,
        message,
      );
      if (captured) return captured;
      await this.captureRelayProposalFromMessage(sessionRef, message);
    }
    return undefined;
  }

  /**
   * Reconcile one session's recent transcript with the capture state. Sync
   * events for foreign-origin providers, chat refresh, and the manual scan
   * route all funnel here, with one in-flight scan per session.
   */
  async scanSession(sessionRef: string): Promise<Handoff[]> {
    const existing = this.scanInFlight.get(sessionRef);
    if (existing) return existing;
    const run = this.reconcileSession(sessionRef).finally(() => {
      if (this.scanInFlight.get(sessionRef) === run) {
        this.scanInFlight.delete(sessionRef);
      }
    });
    this.scanInFlight.set(sessionRef, run);
    return run;
  }

  /**
   * Scan read-only source sessions (or one explicit source) for proposals
   * missed by provider event streams. This is a POST-only manual sync, never a
   * side effect of GET snapshot or handoff listing.
   */
  async scan(sourceRef?: string): Promise<Handoff[]> {
    if (sourceRef) return this.scanSession(sourceRef);
    const cached =
      typeof this.options.sessions.cached === "function"
        ? this.options.sessions.cached()
        : [];
    const targets = cached
      .filter((session) => session.readOnly)
      .sort((left, right) => right.updatedAt - left.updatedAt)
      .slice(0, 25);
    const captured: Handoff[] = [];
    for (const session of targets) {
      captured.push(
        ...(await this.scanSession(session.ref).catch(() => [])),
      );
    }
    return captured;
  }

  private async reconcileSession(sessionRef: string): Promise<Handoff[]> {
    if (typeof this.options.sessions.messages !== "function") return [];
    const page = await this.options.sessions.messages(
      sessionRef,
      { limit: 10, order: "desc" },
      { recordTranscript: false },
    );
    if (page.data.length === 0) return [];
    const messages = [...page.data].sort(
      (left, right) =>
        left.createdAt - right.createdAt || left.id.localeCompare(right.id),
    );
    let newestUser: Message | undefined;
    for (const message of messages) {
      if (message.role === "user") newestUser = message;
    }
    if (newestUser) {
      // Foreign-origin sessions emit no user-message event; cancel proposals
      // older than the newest user turn while we are reconciling.
      await this.cancelPendingForSource(sessionRef, {
        createdBefore: newestUser.createdAt,
      }).catch(() => undefined);
    }
    const floor = newestUser?.createdAt ?? 0;
    const captured: Handoff[] = [];
    for (const message of messages) {
      if (message.role !== "assistant" || message.streaming) continue;
      if (message.completedAt === undefined) continue;
      if (message.createdAt < floor) continue;
      const text = message.parts
        .flatMap((part) => (part.type === "text" ? [part.text] : []))
        .join("\n\n")
        .trim();
      if (!text) continue;
      const reply = await this.captureInBandReplyFromMessage(
        sessionRef,
        message,
      ).catch(() => undefined);
      if (reply) {
        captured.push(reply);
        continue;
      }
      const proposal = await this.captureRelayProposalFromMessage(
        sessionRef,
        message,
      ).catch(() => undefined);
      if (proposal) captured.push(proposal);
    }
    return captured;
  }

  private async isSessionReadOnly(ref: string): Promise<boolean> {
    const sessions = this.options.sessions as SessionService & {
      cachedSession?: (ref: string) => Session | undefined;
    };
    const cached =
      typeof sessions.cachedSession === "function"
        ? sessions.cachedSession(ref)
        : undefined;
    if (cached) return cached.readOnly === true;
    try {
      return (await this.options.sessions.get(ref)).readOnly === true;
    } catch {
      return false;
    }
  }

  private async rememberProposalFingerprint(
    ref: string,
    fingerprint: string,
  ): Promise<void> {
    await this.options.store.update((state) => {
      const scans = state.handoffScans ?? [];
      if (
        scans.some(
          (entry) => entry.ref === ref && entry.fingerprint === fingerprint,
        )
      ) {
        return;
      }
      scans.push({ ref, fingerprint, at: this.now() });
      state.handoffScans = scans.slice(-2_000);
    });
  }

  /**
   * Capture a `<oktoso-relay to="…">` block from a source assistant turn and
   * create the ordinary pending relay card for owner approval.
   */
  async captureRelayProposalFromMessage(
    sessionRef: string,
    message: Message,
  ): Promise<Handoff | undefined> {
    if (message.role !== "assistant" || message.streaming) return undefined;
    const text = message.parts
      .flatMap((part) => (part.type === "text" ? [part.text] : []))
      .join("\n\n")
      .trim();
    if (!text) return undefined;
    // A provider may echo the expanded request. That is not a proposal; the
    // source agent must produce its own block after the prompt.
    if (
      text.includes("[Oktoso Hub — Draft a Peer Relay]") ||
      text.includes("<user-relay-request>")
    ) {
      return undefined;
    }
    const proposal = extractRelayProposal(text);
    if (!proposal) return undefined;

    const fingerprint = proposalFingerprint(text);
    if (this.hasProposalFingerprint(sessionRef, fingerprint)) {
      return undefined;
    }

    let target;
    try {
      target = await this.options.sessions.get(proposal.targetRef);
    } catch {
      return undefined;
    }
    if (target.ref === sessionRef) return undefined;
    if (target.readOnly) {
      await this.publishCaptureFailure(
        sessionRef,
        target.ref,
        "The relay target is read-only; choose a writable session.",
        message.id,
      );
      await this.rememberProposalFingerprint(sessionRef, fingerprint);
      return undefined;
    }
    const duplicates = this.list({
      sourceRef: sessionRef,
      targetRef: target.ref,
    }).filter(
      (entry) =>
        entry.message === proposal.message && entry.status !== "sending",
    );
    const duplicate = duplicates.some(
      (entry) =>
        entry.status === "pending" ||
        entry.status === "failed" ||
        entry.createdAt >= message.createdAt - 5_000,
    );
    if (duplicate) {
      await this.rememberProposalFingerprint(sessionRef, fingerprint);
      return undefined;
    }

    const key = `${sessionRef}:${message.id}:${target.ref}`;
    if (this.capturedRelays.has(key)) return undefined;
    this.capturedRelays.add(key);
    if (this.capturedRelays.size > 1_000) {
      const oldest = this.capturedRelays.values().next().value;
      if (oldest) this.capturedRelays.delete(oldest);
    }

    const created = await this.propose({
      sourceRef: sessionRef,
      targetRef: target.ref,
      message: proposal.message,
      createdBy: "agent",
      createdByRef: sessionRef,
      ...(proposal.expectsReply === false
        ? { expectsReply: false }
        : {}),
    });
    await this.rememberProposalFingerprint(sessionRef, fingerprint);
    return created;
  }

  policy(): HandoffPolicy {
    return (
      this.options.store.getState().handoffPolicy ?? DEFAULT_HANDOFF_POLICY
    );
  }

  async updatePolicy(input: HandoffPolicy): Promise<HandoffPolicy> {
    await this.options.store.update((state) => {
      state.handoffPolicy = input;
    });
    return input;
  }

  policyView(): HandoffPolicyView {
    const now = this.now();
    const hour = now - 60 * 60 * 1_000;
    const day = now - 24 * 60 * 60 * 1_000;
    const state = this.options.store.getState();
    const byID = new Map(state.handoffs.map((entry) => [entry.id, entry]));
    const recent = state.handoffAutoSends
      .slice()
      .sort((left, right) => right.at - left.at)
      .map((entry) => byID.get(entry.handoffID))
      .filter((entry): entry is Handoff => entry !== undefined)
      .slice(0, 10);
    return {
      policy: this.policy(),
      usage: {
        hour: state.handoffAutoSends.filter((entry) => entry.at >= hour)
          .length,
        day: state.handoffAutoSends.filter((entry) => entry.at >= day).length,
        recent,
      },
    };
  }

  /**
   * Record an automatic send in the bounded sliding-window ledger.
   *
   * The ledger is separate from the 100-row handoff history so pruning old
   * rows can never widen a budget. Records older than the 24-hour window are
   * dropped on write; the store also caps the array.
   */
  private async recordAutoSend(handoff: Handoff, at: number): Promise<void> {
    await this.options.store.update((state) => {
      if (
        state.handoffAutoSends.some(
          (entry) => entry.handoffID === handoff.id,
        )
      ) {
        return;
      }
      state.handoffAutoSends.push({
        handoffID: handoff.id,
        threadID: handoff.threadId ?? handoff.id,
        sourceRef: handoff.sourceRef,
        targetRef: handoff.targetRef,
        at,
        tokens: Math.ceil(handoff.message.length / 4),
      });
      const cutoff = at - 24 * 60 * 60 * 1_000;
      state.handoffAutoSends = state.handoffAutoSends.filter(
        (entry) => entry.at >= cutoff,
      );
    });
  }

  async setThreadAuto(id: string, value: boolean): Promise<Handoff> {
    const handoff = this.get(id);
    if (!handoff) throw notFound("Handoff not found");
    const rootID = handoff.threadId ?? handoff.id;
    const root = this.get(rootID) ?? handoff;
    const updated = await this.mutate(root.id, (entry) => {
      entry.autoApproveReplies = value;
      entry.updatedAt = this.now();
    });
    await this.publish("handoff.updated", updated);
    return updated;
  }

  private autoReplyReason(
    policy: HandoffPolicy,
    handoff: Handoff,
    root: Handoff,
  ): string | undefined {
    const now = this.now();
    const state = this.options.store.getState();
    if (!policy.enabled) return "Automatic replies are off.";
    if (policy.paused) return "All automatic replies are paused.";
    if (root.autoApproveReplies !== true) {
      return "This thread is not set to auto-approve.";
    }
    if (now - root.createdAt > policy.threadTtlHours * 60 * 60 * 1_000) {
      return "This handoff thread expired.";
    }
    if (handoff.message.length > policy.maxChars) {
      return `Reply is longer than ${policy.maxChars.toLocaleString()} characters.`;
    }
    const estimatedTokens = Math.ceil(handoff.message.length / 4);
    if (
      policy.scope === "same-project" &&
      (!handoff.sourceProject ||
        !handoff.targetProject ||
        handoff.sourceProject !== handoff.targetProject)
    ) {
      return "Automatic replies are limited to the same project.";
    }
    const ledger = state.handoffAutoSends.filter(
      (entry) => entry.handoffID !== handoff.id,
    );
    const thread = root.threadId ?? root.id;
    const threadAutos = ledger.filter((entry) => entry.threadID === thread);
    if (threadAutos.length >= policy.maxThreadReplies) {
      return `Thread limit reached: ${threadAutos.length} of ${policy.maxThreadReplies} automatic replies.`;
    }
    const threadTokens = threadAutos.reduce(
      (total, entry) => total + entry.tokens,
      0,
    );
    if (threadTokens + estimatedTokens > policy.maxThreadTokens) {
      return `Token budget reached: this thread has used about ${threadTokens.toLocaleString()} of ${policy.maxThreadTokens.toLocaleString()} tokens.`;
    }
    const last = threadAutos
      .map((entry) => entry.at)
      .sort((left, right) => right - left)[0];
    if (last && now - last < policy.cooldownSeconds * 1_000) {
      return `Cooldown: wait ${policy.cooldownSeconds}s before this thread can auto-reply again.`;
    }
    const source = handoff.sourceRef;
    const target = handoff.targetRef;
    const pair = ledger.filter(
      (entry) =>
        (entry.sourceRef === source && entry.targetRef === target) ||
        (entry.sourceRef === target && entry.targetRef === source),
    );
    const pairHour = pair.filter(
      (entry) => entry.at >= now - 60 * 60 * 1_000,
    ).length;
    if (pairHour >= policy.maxPairHour) {
      return `Limit reached: this pair has used ${pairHour} of ${policy.maxPairHour} automatic replies this hour.`;
    }
    const pairDay = pair.filter(
      (entry) => entry.at >= now - 24 * 60 * 60 * 1_000,
    ).length;
    if (pairDay >= policy.maxPairDay) {
      return `Daily limit reached: this pair has used ${pairDay} of ${policy.maxPairDay} automatic replies today.`;
    }
    const targetHour = ledger.filter(
      (entry) =>
        entry.targetRef === target && entry.at >= now - 60 * 60 * 1_000,
    ).length;
    if (targetHour >= policy.maxTargetHour) {
      return `Limit reached: this session has received ${targetHour} of ${policy.maxTargetHour} automatic replies this hour.`;
    }
    const targetDay = ledger.filter(
      (entry) =>
        entry.targetRef === target && entry.at >= now - 24 * 60 * 60 * 1_000,
    ).length;
    if (targetDay >= policy.maxTargetDay) {
      return `Daily limit reached: this session has received ${targetDay} of ${policy.maxTargetDay} automatic replies today.`;
    }
    const sourceDay = ledger.filter(
      (entry) =>
        entry.sourceRef === source && entry.at >= now - 24 * 60 * 60 * 1_000,
    ).length;
    if (sourceDay >= policy.maxSourceDay) {
      return `Source daily limit reached: this session has used ${sourceDay} of ${policy.maxSourceDay} automatic replies today.`;
    }
    const targets = new Set(
      ledger
        .filter(
          (entry) =>
            entry.sourceRef === source &&
            entry.at >= now - 60 * 60 * 1_000,
        )
        .map((entry) => entry.targetRef),
    );
    if (!targets.has(target) && targets.size >= policy.maxDistinctTargetsHour) {
      return `Distinct target limit reached: this source has replied to ${targets.size} targets this hour.`;
    }
    return undefined;
  }

  private readonly autoInFlight = new Set<string>();

  /**
   * Serialize automatic sends so pair, target, and source counters are read
   * after the previous send has recorded its ledger entry.
   *
   * The per-thread guard stays separate: a second reply in the same thread is
   * returned to the owner immediately instead of queueing behind the first.
   */
  private autoChain: Promise<unknown> = Promise.resolve();

  private async autoApproveReply(
    handoff: Handoff,
    parent: Handoff,
  ): Promise<Handoff> {
    const root = this.get(parent.threadId ?? parent.id) ?? parent;
    const thread = root.threadId ?? root.id;
    if (this.autoInFlight.has(thread)) {
      return this.markAutoBlocked(
        handoff,
        "Another automatic reply is already running for this thread.",
      );
    }
    this.autoInFlight.add(thread);
    const run = this.autoChain.then(() =>
      this.tryAutoApprove(handoff, parent),
    );
    this.autoChain = run.then(
      () => undefined,
      () => undefined,
    );
    try {
      return await run;
    } finally {
      this.autoInFlight.delete(thread);
    }
  }

  private async tryAutoApprove(
    handoff: Handoff,
    parent: Handoff,
  ): Promise<Handoff> {
    const root = this.get(parent.threadId ?? parent.id) ?? parent;
    const policy = this.policy();
    if (await this.isSessionReadOnly(handoff.targetRef)) {
      return this.markAutoBlocked(
        handoff,
        "The source session is read-only; replies cannot be delivered there.",
      );
    }
    const reason = this.autoReplyReason(policy, handoff, root);
    if (reason) return this.markAutoBlocked(handoff, reason);
    // A status-only thread can wait for the source session's next run. A
    // thread that expects an answer needs a visible turn; queueing a synthetic
    // notice would leave its requester idle and the reply invisible.
    const expectsReply =
      root.expectsReply !== false && handoff.expectsReply !== false;
    if (policy.delivery === "synthetic" && !expectsReply) {
      const queued = await this.queueSyntheticReply(
        handoff,
        expectsReply,
      ).catch(() => false);
      if (queued) return this.finishAutoSent(handoff.id);
      return this.markAutoBlocked(
        handoff,
        "This session cannot receive a reply without starting a turn. Approve it to send.",
      );
    }
    return this.approve(handoff.id, undefined, { automatic: true });
  }

  private async markAutoBlocked(
    handoff: Handoff,
    reason: string,
  ): Promise<Handoff> {
    const pending = await this.mutate(handoff.id, (entry) => {
      entry.autoApprovalReason = reason;
      entry.updatedAt = this.now();
    });
    await this.publish("handoff.updated", pending);
    return pending;
  }

  private async queueSyntheticReply(
    handoff: Handoff,
    expectsReply: boolean,
  ): Promise<boolean> {
    return this.options.sessions.queueSynthetic(handoff.targetRef, {
      id: `msg_handoff_reply_${createHash("sha256")
        .update(handoff.id)
        .digest("hex")
        .slice(0, 24)}`,
      description: shortLabel(`Handoff reply from ${handoff.sourceTitle}`, 120),
      text: withReplyFooter(handoff.message, handoff, {
        automatic: true,
        expectsReply,
      }),
      metadata: {
        handoffID: handoff.id,
        threadId: handoff.threadId ?? handoff.id,
        sourceRef: handoff.sourceRef,
        targetRef: handoff.targetRef,
        autoApproved: true,
      },
    });
  }

  private async finishAutoSent(id: string): Promise<Handoff> {
    const now = this.now();
    const handoff = await this.mutate(id, (entry) => {
      entry.status = "sent";
      entry.sentAt = now;
      entry.autoApprovedAt = now;
      entry.updatedAt = now;
      entry.autoApprovalReason = undefined;
    });
    await this.recordAutoSend(handoff, now);
    await this.publish("handoff.updated", handoff);
    return handoff;
  }

  async update(id: string, message: string): Promise<Handoff> {
    const trimmed = message.trim();
    if (!trimmed) throw badRequest("A handoff message is required");
    const handoff = await this.mutate(id, (entry) => {
      if (
        entry.status !== "pending" &&
        entry.status !== "failed" &&
        entry.status !== "sent"
      ) {
        throw conflict("Only a pending, failed, or sent handoff can be edited");
      }
      entry.message = trimmed;
      entry.error = undefined;
      entry.updatedAt = this.now();
    });
    await this.publish("handoff.updated", handoff);
    return handoff;
  }

  async cancel(
    id: string,
    reason: "manual" | "session-advanced" = "manual",
  ): Promise<Handoff> {
    const handoff = await this.mutate(id, (entry) => {
      if (entry.status === "sent" || entry.status === "cancelled") {
        throw conflict("This handoff is already closed");
      }
      entry.status = "cancelled";
      entry.cancelReason = reason;
      entry.updatedAt = this.now();
    });
    await this.publish("handoff.updated", handoff);
    if (handoff.replyTo) await this.publishThreadRoot(handoff);
    return handoff;
  }

  /**
   * Abort open proposals for a source session.
   *
   * Called when the session receives a new user message: the conversation has
   * moved on, so a pending card must not remain as a stale action. Failed
   * handoffs are left alone because they are already a record with an explicit
   * Retry path; sending is never in flight here.
   */
  async cancelPendingForSource(
    sourceRef: string,
    options: { createdBefore?: number } = {},
  ): Promise<Handoff[]> {
    const pending = this.list({ sourceRef, status: "pending" }).filter(
      (handoff) =>
        options.createdBefore === undefined ||
        handoff.createdAt <= options.createdBefore,
    );
    const cancelled: Handoff[] = [];
    for (const handoff of pending) {
      try {
        cancelled.push(await this.cancel(handoff.id, "session-advanced"));
      } catch {
        // A concurrent decision may have moved it; leave that outcome alone.
      }
    }
    return cancelled;
  }

  async approve(
    id: string,
    message?: string,
    options: { automatic?: boolean } = {},
  ): Promise<Handoff> {
    const existing = this.get(id);
    if (!existing) throw notFound("Handoff not found");
    if (existing.status === "sent") return existing;
    if (existing.status === "cancelled") {
      throw conflict("This handoff was cancelled");
    }
    if (existing.status === "sending") {
      throw conflict("This handoff is already being sent");
    }

    const text = (message ?? existing.message).trim();
    if (!text) throw badRequest("A handoff message is required");
    const sending = await this.mutate(id, (entry) => {
      entry.message = text;
      entry.status = "sending";
      entry.error = undefined;
      entry.updatedAt = this.now();
    });
    await this.publish("handoff.updated", sending);

    try {
      const result = await this.options.actions.send(
        sending.targetRef,
        {
          text: withReplyFooter(sending.message, sending, {
            automatic: options.automatic === true,
            expectsReply: sending.expectsReply !== false,
          }),
        },
        `handoff:${sending.id}`,
      );
      if (!result.accepted) {
        throw new Error("The target session did not accept the handoff");
      }
      const sentAt = this.now();
      // Best effort: the handoff is already sent. A provider without synthetic
      // notices, a read-only source, or a transient failure must not turn the
      // send into a failure.
      const receiptQueued = (await this.isSessionReadOnly(sending.sourceRef))
        ? false
        : await this.queueSyntheticReceipt(sending, sentAt).catch(
            () => false,
          );
      return await this.mutate(id, (entry) => {
        entry.status = "sent";
        entry.sentAt = sentAt;
        entry.updatedAt = sentAt;
        entry.autoApprovalReason = undefined;
        if (options.automatic) entry.autoApprovedAt = sentAt;
        if (result.messageID) entry.sentMessageID = result.messageID;
        if (receiptQueued) entry.receiptQueuedAt = sentAt;
      }).then(async (handoff) => {
        if (options.automatic) await this.recordAutoSend(handoff, sentAt);
        await this.publish("handoff.updated", handoff);
        if (sending.replyTo) await this.publishThreadRoot(sending);
        return handoff;
      });
    } catch (reason) {
      const failed = await this.mutate(id, (entry) => {
        entry.status = "failed";
        entry.error =
          reason instanceof Error ? reason.message : String(reason);
        entry.updatedAt = this.now();
      });
      await this.publish("handoff.updated", failed);
      if (sending.replyTo) await this.publishThreadRoot(sending);
      return failed;
    }
  }

  /**
   * Queue the provider-visible receipt for an already-sent handoff.
   *
   * Sending does this best-effort; this method also backs the manual/backfill
   * endpoint. The synthetic message ID is deterministic, so a retry does not
   * add a second notice.
   */
  async queueReceipt(id: string): Promise<Handoff> {
    const existing = this.get(id);
    if (!existing) throw notFound("Handoff not found");
    if (existing.status !== "sent") {
      throw conflict("Only a sent handoff can queue a receipt");
    }
    if (await this.isSessionReadOnly(existing.sourceRef)) {
      throw conflict(
        "The source session is read-only; no receipt can be queued there.",
      );
    }
    if (existing.receiptQueuedAt) return existing;
    const queued = await this.queueSyntheticReceipt(
      existing,
      existing.sentAt ?? this.now(),
    );
    if (!queued) {
      throw notImplemented("This provider does not expose synthetic notices");
    }
    const handoff = await this.mutate(id, (entry) => {
      entry.receiptQueuedAt = this.now();
      entry.updatedAt = this.now();
    });
    await this.publish("handoff.updated", handoff);
    return handoff;
  }

  private async queueSyntheticReceipt(
    handoff: Handoff,
    at: number,
  ): Promise<boolean> {
    if (await this.isSessionReadOnly(handoff.sourceRef)) return false;
    return this.options.sessions.queueSynthetic(
      handoff.sourceRef,
      syntheticReceipt(handoff, at),
    );
  }

  private async resolveSource(
    sourceRef?: string,
    callerSessionId?: string,
  ) {
    const candidates = [sourceRef, callerSessionId].filter(
      (value): value is string => Boolean(value),
    );
    if (candidates.length === 0) {
      throw badRequest("A source session is required");
    }
    for (const candidate of candidates) {
      try {
        return await this.options.sessions.get(candidate);
      } catch {
        // Fall through to the session search by native ID.
      }
      const page = await this.options.sessions.list({
        q: candidate,
        limit: 50,
      });
      const found = page.data.find((session) =>
        matchesSession(session, candidate),
      );
      if (found) return found;
    }
    throw notFound("Source session not found");
  }

  private async mutate(
    id: string,
    mutator: (handoff: Handoff) => void,
  ): Promise<Handoff> {
    let result: Handoff | undefined;
    await this.options.store.update((state) => {
      const handoff = state.handoffs.find((entry) => entry.id === id);
      if (!handoff) return;
      mutator(handoff);
      result = { ...handoff };
    });
    if (!result) throw notFound("Handoff not found");
    // Return the same shape a read returns, including the thread's reply state.
    return this.get(id) ?? result;
  }

  private async publish(type: "handoff.created" | "handoff.updated", handoff: Handoff) {
    await this.options.events
      .publish(type, { handoff }, { sessionRef: handoff.sourceRef })
      .catch(() => undefined);
  }
}
