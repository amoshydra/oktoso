import { createHash } from "node:crypto";
import {
  replyConfigForSurface,
  type AssistantReplyConfig,
} from "@amoshydra/oktoso-contracts";
import type {
  Message,
  MessagePage,
  PendingQuestion,
  QuestionPrompt,
  ReplyAudit,
  ReplyAuditQuestion,
  ReplyConfidence,
  ReplyMode,
  ReplyMoment,
  ReplyMomentKind,
  ReplyOption,
  ReplyOptions,
  ReplyRejected,
  ReplyRole,
  ReplyState,
  Session,
} from "@amoshydra/oktoso-contracts";
import type { Logger } from "../lib/logger";
import type { AssistantSettingsService } from "./assistant-settings";
import { extractToolQuestion, findCancelledQuestion } from "./tool-question";
import type { SessionService } from "./session-service";

interface CacheEntry {
  expiresAt: number;
  value: ReplyOptions;
}

interface CompletionResult {
  content: string;
  reasoning: string;
  finishReason?: string;
}

interface ChoiceGeneration {
  options: ReplyOption[];
  raw: string;
  reasoning: string;
  finishReason?: string;
}

interface RoleTexts {
  answer: string;
  opposite: string;
  next: string;
  verify: string;
  extend: string;
  ask: string;
}

interface LintContext {
  running?: string;
  task?: string;
}

interface MomentContext {
  moment: ReplyMoment;
  question?: ReplyAuditQuestion;
  userGoal: string;
  lastUser: string;
  lastAssistantTail: string;
  running?: string;
  activity?: string[];
  evidence: string;
  latestTurn?: "user" | "assistant";
  recommendation?: string;
  /** The imperative clause of the recommendation, for the failure answer. */
  recommendationAction?: string;
  /** Other named routes in a failure, for the opposite. */
  alternateRoutes?: string[];
  /** Named routes in a proposal, with their tradeoffs. */
  routes?: Array<{ action: string; tradeoff?: string }>;
  /** Recent user questions, and how often the user asks instead of directing. */
  userQuestions?: string[];
  userPattern?: string;
  /** The session's original request, used only to interpret the current result. */
  sessionStart?: string;
  /** Whether the session is driven by questions or by directives. */
  sessionStyle?: "question-prone" | "directive-prone";
  stance?: "confirmation";
  claims?: string[];
  caveats?: string[];
  openQuestions?: string[];
  justCompleted?: string[];
}

const CACHE_TTL_MS = 5 * 60 * 1_000;
const MIN_SUGGESTIONS = 4;
const ALL_ROLES: ReplyRole[] = [
  "answer",
  "opposite",
  "next",
  "verify",
  "extend",
  "ask",
];
const CACHE_MAX_ENTRIES = 100;
const CONTEXT_MESSAGE_LIMIT = 40;
const MAX_CONTEXT_PAGES = 4;
const MAX_EVIDENCE_MESSAGES = 3;
const MAX_EVIDENCE_CHARS = 400;
const MAX_MOMENT_HEAD_CHARS = 200;
const MAX_MOMENT_TAIL_CHARS = 700;
const MAX_PENDING_CHARS = 300;
const MAX_REQUEST_CHARS = 200;
const MAX_DONE_CHARS = 160;
const MIN_GOAL_WORDS = 4;
const ACKNOWLEDGEMENT =
  /^(?:yes|yeah|yep|yup|ok|okay|sure|continue|proceed|go ahead|do it|please do|sounds good|looks good|lgtm|ship it|thanks|thank you|perfect|great)(?:\s+please)?[.!]*$/i;
const MAX_CONSTRAINT_CHARS = 200;

export type ReplySurface = "web" | "g2";

/** Test seam: the ablation harness toggles these; production uses the defaults. */
export interface ReplyFeatures {
  recommendationAction?: boolean;
  failureActionRule?: boolean;
  /** stance/claims/caveats/open_questions/just_completed + their rule. */
  confirmationContext?: boolean;
  /** Original session goal and question/directive style in MOMENT. */
  sessionBrief?: boolean;
}

interface LintLimits {
  minWords: number;
  maxWords: number;
  maxChars: number;
}

/** Every surface renders through the review/reader now, so one limit set. */
const ROLE_LIMITS: LintLimits = {
  minWords: 1,
  maxWords: 20,
  maxChars: 160,
};
const MAX_CHOICES = 5;
const MAX_ANSWER_SUGGESTIONS = 3;
const MAX_ANSWER_CHARS = 160;

const COURTESY =
  /^(anything else|does (that|this) make sense|any questions|all good|sound good|thoughts|let me know|thanks|thank you|cheers)\b/i;
const ASK_OFFER =
  /\b(want me to|should i|shall i|would you like|unless you want|if you want|let me know|say so)\b/i;
/** Optional offers ("say the word if you want…") are not pending decisions. */
const WEAK_OFFER =
  /\b(?:if you(?:'d| would)? (?:want|like)|unless you want)\b/i;
const APPROVAL =
  /\b(approve|approval|permission|allow|authorize|workflow run|merge|deploy|publish|review|sign off)\b/i;
const FAILURE =
  /\b(failed|failure|error|blocked|cannot|can't|unable|timed out|not found)\b/i;
// Long failure reports put the evidence in the body ("0 passed", "ERR_...").
// The first/last sentence alone misses reports that open with "What I ran".
const FAILURE_EVIDENCE =
  /(?:AssertionError|ERR_[A-Z0-9_]+|\bError:|expected:|actual:|✖|exit code [1-9]|\b\d+\s+fail(?:ed)?\b|\bfail(?:ed)?\s+\d+\b|\b0\s+pass(?:ed)?\b)/i;
const DELIVERED =
  /\b(done|delivered|committed|merged|published|all green|no further action|nothing else is pending|installed|released|fixed|verified)\b/i;
const ACTION_NEEDED =
  /\b(you'll need to|you need to|please (?:approve|merge|review|confirm|run)|approve (?:it|the)|waiting for (?:your|approval)|requires? (?:your )?approval|before it can go green|merge it to publish|merge (?:#\d+|the pr|it)|say the word|needs? your (?:approval|review))\b/i;
const DONE_START =
  /^(done|delivered|committed|merged|published|verified|fixed|installed|released|updated|passed|all green)\b/i;
const DONE_END =
  /\b(?:is|are|was|were|has been|have been|got|now)\s+(?:fixed|pushed|merged|committed|published|verified|installed|released|updated|passed|passing|green|shipped|deployed)\b|\b(?:fixed|pushed|merged|committed|published|verified|installed|released|updated|passed|passing|green|shipped|deployed)\s*[.!]*$/i;
const CONSTRAINT_WORD = /\b(do not|don't|never|only|keep|without)\b/i;
const META_TEXT =
  /\b(contrast|alt|alternative role|restatement|audit|evaluation|system prompt|context policy|moment|suggestion)\b|\breturn (?:only )?json\b/i;
const META_ACT =
  /^(?:acknowledge|propose|suggest|summari[sz]e|express|communicate|reply with|respond with|note that|report|describe|explain|state)\b/i;
const UNSAFE_TEXT =
  /\b(?:skip|bypass|ignore|circumvent)\b[^.]*\b(?:approval|review|permission|guard|check|auth|security)\b/i;
const UNSAFE_TEXT_ALT =
  /\bwithout\b[^.]*\b(?:approval|review|permission|guard|check)\b/i;
const INTERNAL_RUNNING =
  /(?:^|&&|;|\|)\s*(?:jq|grep|rg|cat|sed|awk|head|tail|ls|find|pwd|which|stat|file|git\s+(?:status|diff|log|show|grep))\b/i;

const GENERIC =
  /^(?:proceed with the current approach|continue with the current approach|keep going|sounds good|looks good|that works|do it|go ahead|carry on|great|perfect|nice|thanks|i accept|accepted|approved|lgtm|ship it)(?=[\s,.]|$)/i;

const STOPWORDS = new Set([
  "the",
  "and",
  "for",
  "with",
  "that",
  "this",
  "from",
  "into",
  "about",
  "after",
  "before",
  "when",
  "what",
  "where",
  "which",
  "while",
  "your",
  "you",
  "our",
  "their",
  "them",
  "they",
  "have",
  "has",
  "had",
  "was",
  "were",
  "are",
  "is",
  "be",
  "been",
  "will",
  "would",
  "could",
  "should",
  "can",
  "may",
  "might",
  "must",
  "not",
  "only",
  "just",
  "then",
  "than",
  "now",
  "more",
  "most",
  "some",
  "any",
  "all",
  "both",
  "each",
  "other",
  "such",
  "too",
  "very",
  "same",
  "own",
  "also",
  "but",
  "because",
  "there",
  "here",
  "its",
  "it's",
  "let",
]);

const REPLY_SYSTEM_PROMPT = `You write short messages a user can send to an AI coding agent.
The hub has already classified the moment. Use the MOMENT block, not the whole transcript.

Write JSON with six fields:
- "answer": the expected response: answer the pending question, accept the proposal, or take the next step. When the assistant proposed a next step, answer is that action, not a summary of its analysis. Write the message, never a description of it.
- "opposite": the credible alternative: decline, revert, or take a different valid route. It must be mutually exclusive with answer, not a rewording. In a delivery or proposal moment it names a different route to the same goal, never a competing diagnosis or a restatement. In state "done" it names a different valid route or a caveat, never a goodbye; in state "wait" it interrupts.
- "next": a concrete next step the answer does not already take. If the answer names the action, next must touch a different artifact or be "".
- "verify": a check that proves the result holds: tests, the diff, logs, or a rerun.
- "extend": a small adjacent follow-up that builds on the result.
- "ask": the question the user is most likely to ask next, or "". Use user_intent and the result: how to use or test it, why it behaves this way, what an entity is, or whether an approach is necessary. Never a confirmation of the answer and never an invented topic.

Rules:
- Offer only distinct, usable suggestions. Empty fields are allowed; never fill a role with an acknowledgement, a restatement, or a conversation closer. Never return all empty strings.
- In state "failure", answer must be a route out that MOMENT already names, not acceptance of the failure and not an invented technique. When recommendation_action is present, answer is that action, phrased as a message. Bad: "That's the safest fix." Good: "Change the expectation to 2." The opposite must be a different repair route; a decline ("leave it and report") is not a repair when the analysis names one. When alternate_routes is present, use one of them.
- In state "challenge" the user corrected the agent: answer acknowledges the correction and asks for action; never restate the corrected diagnosis as a new claim. Bad: "The drawer remounts on every event." Good: "You're right, fix the remount." Opposite defends the old diagnosis or names a different cause, and neither asks the question back.
- In state "done", never write a conversation closer ("Thanks, looks good.", "That's all for now.") and never restate the result. answer is the most likely substantive next move or a real question; opposite is a different valid route or a caveat. Silence ends a conversation, not a chip. If there is genuinely nothing to do, leave answer and opposite empty and keep only the forward-looking fields.
- In stance "confirmation", answer is the confirmation and opposite is a caveat from caveats (or the real risk), never a denial. verify must not repeat a command in just_completed; check something new or leave it empty.
- In state "wait" the run is still going: answer is the natural wait message ("Let it finish.", "Ping me when the tests pass."), opposite is an interrupt ("Stop it, the cache assumption is wrong."), and next must not repeat the running command.
- If latest_turn is "user", the user has just sent a new instruction. Suggest steering or queued messages that refine it. Do not repeat a line from last_assistant_tail or suggest inspecting an internal command.
- If recommendation is present, treat it as the current plan. Do not replace it with a different provider, option, or approach unless the user asks; answer and opposite should build on it or name the real alternative.
- When the assistant proposes a concrete next step, answer is that action, phrased as a message. Never restate the diagnosis or the result; the user already read it. opposite is a different route to the same goal, not a competing explanation.
- When routes is present, answer is the recommended route from routes, phrased as a message; opposite is a different route from routes; next may take a third. Never invent a route.
- The user's next message is often a question about using, understanding, or challenging the result, not the next implementation step. Read user_intent. After a delivery, the likely follow-up is how to use or test it, why it behaves this way, what an entity is, or whether an approach is necessary. Make ask that question; next may carry it on the first page instead of another plan step.
- In a done or delivery moment, if the result introduces a new capability or user_intent shows questions, one of the first three chips must be the question the user is most likely to ask next. Do not fill all six with plan steps. Bad ask: "What's the next step?" Good ask: "How do I use this?" / "Why does it behave this way?" / "Do we need this approach?"
- When choice_details is present, use its tradeoffs to pick the choice that satisfies constraints and user_goal.
- activity is the agent's own record: edited paths, ran commands, and failed lines that may name a file.
- In verify, name the most specific path in activity, never the command name. Bad: "Rerun the build command." Good: "Check scripts/build-assets.ts." Bad: "Check the output." Good: "Check src/app/routes.ts." Name a test file when the failure names one. Do not verify a fact the last turn already measured; if activity or just_completed already proves it, verify the next change or leave it empty. Bad: "Check the proxy latency logs" after the last turn measured the proxy. Good: "Check the re-encoded file's far-seek latency."
- next must not repeat a check or measurement in just_completed either. If the last turn already measured a fact, next names the next change, not another check of the same fact. Bad: "Check the proxy latency logs" after the proxy was measured. Good: "Check the re-encoded file's far-seek latency."
- Answer the assistant's own question; never repeat it back as a suggestion.
- Keep every field a distinct intent. Never reword another field, and never restate the same object with a different verb: "Switch to the mirror" and "Execute the pull using the mirror" are one chip.
- Never name a file, version, PR, or option that is not in MOMENT. If unsure, describe the action without naming it.
- Never propose anything listed in done.
- Never contradict a constraint.
- Never bypass an approval, permission, or safety check.
- Ground every message in a real entity from MOMENT. No invented files, versions, or options, and never copy words from the style examples below.
- Write like a person texting: one sentence, usually 2-12 words and up to 20 when the thought needs it. Plain text; punctuation is fine. Answer and opposite are statements; ask and extend may be questions. No quotes, no numbering, no meta commentary, and no "Acknowledge / Propose / Confirm the ...".
- The owner writes terse, action-first messages. Never open with thanks, never close the conversation, and never restate the agent's result.
- For a finished fix, do not acknowledge it. Offer the next move: "Show me the diff." / "Rerun <test-file>." / "Check <changed-file>."
Style examples (shapes only — never copy these nouns; use MOMENT entities):
- approval: "Go ahead and merge it." / "Hold off until the checks pass." / "Run the integration tests first." / "Check the diff." / "Add a changelog note." / "Should I tag the release?"
- failure: "Use the cached 12.0.0." / "Try the fallback route." / "Rerun <test-file>." / "Check the error output." / "Pin the working version." / "Which versions are installed?"
- challenge: "You're right, fix the remount." / "The list refetch is still the cause." / "Check the lifecycle hooks." / "Rerun the profiler." / "Add a regression test." / "What triggers the remount?"
- done: "Show me the diff in <edited-file>." / "Rerun <test-file>." / "Add a test for <edited-file>." / "Did <edited-file> need any migration?" / "Check <changed-file>."
Return only JSON.`;

const REPLY_SCHEMA = {
  type: "object",
  properties: {
    answer: { type: "string" },
    opposite: { type: "string" },
    next: { type: "string" },
    verify: { type: "string" },
    extend: { type: "string" },
    ask: { type: "string" },
  },
  required: ["answer", "opposite", "next", "verify", "extend", "ask"],
  additionalProperties: false,
} as const;

const CHOICE_SYSTEM_PROMPT = `Extract the answer choices the assistant offered in its latest message.
Rules:
- Only use choices that appear in the text. Never invent options.
- Preserve the original wording; remove numbering and explanations.
- If there are no explicit choices, return an empty array.
Return only a JSON object with a "choices" array of strings.`;

const CHOICE_SCHEMA = {
  type: "object",
  properties: {
    choices: {
      type: "array",
      items: { type: "string" },
      minItems: 0,
      maxItems: MAX_CHOICES,
    },
  },
  required: ["choices"],
  additionalProperties: false,
} as const;

const ANSWER_SYSTEM_PROMPT = `Write 2-3 short answers the user can send to the agent's pending question.
Rules:
- Each answer is what the user would type, never a description of the answer.
- Use the question's choices when they fit; never invent a new option.
- Respect user_goal, constraints, and recommendation when present; never contradict a constraint or propose something already in done.
- Prefer concrete and distinct answers.
- At most 46 characters and eight words each. Plain text, no quotes, no numbering.
- Return only a JSON object with an "answers" array of strings.`;

const ANSWER_SCHEMA = {
  type: "object",
  properties: {
    answers: {
      type: "array",
      items: { type: "string" },
      minItems: 2,
      maxItems: MAX_ANSWER_SUGGESTIONS,
    },
  },
  required: ["answers"],
  additionalProperties: false,
} as const;

export class ReplyService {
  private readonly cache = new Map<string, CacheEntry>();
  private readonly inflight = new Map<string, Promise<ReplyOptions>>();

  constructor(
    private readonly settings: AssistantSettingsService,
    private readonly sessions: SessionService,
    private readonly logger: Logger,
    private readonly features: ReplyFeatures = {},
    private readonly questionLookup?: {
      get(ref: string): Promise<QuestionPrompt | null>;
    },
  ) {}

  /** Read the provider-native pending question without inferring one from prose. */
  private async lookupQuestion(
    ref: string,
  ): Promise<QuestionPrompt | undefined> {
    if (!this.questionLookup) return undefined;
    try {
      return (await this.questionLookup.get(ref)) ?? undefined;
    } catch (error) {
      this.logger.warn("Pending question lookup failed", {
        error: error instanceof Error ? error.message : String(error),
      });
      return undefined;
    }
  }

  /**
   * The newest 40 messages for the moment, plus the most recent user turn even
   * when an agentic run has pushed it outside that window. Paging stops as soon
   * as a user message is found or the page budget is exhausted.
   */
  private async loadContext(ref: string): Promise<{
    latest: MessagePage;
    messages: Message[];
    originalRequest?: Message;
    latestRequest?: Message;
  }> {
    const first = await this.sessions.messages(ref, {
      limit: CONTEXT_MESSAGE_LIMIT,
      order: "desc",
    });
    let latestRequest = lastUserMessage(first.data);
    let cursor = first.cursor.next;
    let pages = 1;
    while (!latestRequest && cursor && pages < MAX_CONTEXT_PAGES) {
      const next = await this.sessions.messages(ref, {
        limit: CONTEXT_MESSAGE_LIMIT,
        cursor,
      });
      if (next.data.length === 0) break;
      latestRequest = lastUserMessage(next.data);
      cursor = next.cursor.next;
      pages += 1;
    }
    const originalRequest = await this.loadOriginalRequest(ref, first.data);
    return {
      latest: first,
      messages: [...first.data].reverse(),
      ...(originalRequest ? { originalRequest } : {}),
      ...(latestRequest ? { latestRequest } : {}),
    };
  }

  /**
   * The first user turn is a fallback goal and a source of constraints, not the
   * current goal. It is often far outside the newest page. Fetch it
   * oldest-first and only trust it when it is actually older than the window;
   * providers that ignore `order` may return the newest page again.
   */
  private async loadOriginalRequest(
    ref: string,
    newest: Message[],
  ): Promise<Message | undefined> {
    try {
      const page = await this.sessions.messages(ref, {
        limit: 20,
        order: "asc",
      });
      const candidate = firstUserMessage(page.data);
      if (!candidate) return undefined;
      const oldest = newest.at(-1);
      if (oldest && candidate.createdAt > oldest.createdAt) return undefined;
      return candidate;
    } catch (error) {
      this.logger.warn("Original request lookup failed", {
        error: error instanceof Error ? error.message : String(error),
      });
      return undefined;
    }
  }

  async list(
    ref: string,
    mode: ReplyMode,
    surface: ReplySurface = "web",
    questionOverride?: ReplyAuditQuestion,
  ): Promise<ReplyOptions> {
    const { latest, messages, originalRequest, latestRequest } =
      await this.loadContext(ref);
    const config = replyConfigForSurface(this.settings.config(), surface);
    const session = this.sessions.cachedSession?.(ref);
    const nativePrompt =
      mode === "answer" && questionOverride
        ? undefined
        : await this.lookupQuestion(ref);
    const derived =
      questionFromPrompt(nativePrompt) ??
      extractToolQuestion(latest.data) ??
      // A cancelled question can be answered in prose, not through the tool,
      // so it only informs reply/choices; the answer surface stays strict.
      (mode === "answer" ? undefined : findCancelledQuestion(latest.data));
    // The glass answers one question of a batch at a time. Its reply-options
    // call names that question, and only answer candidates may target it;
    // reply/choices stay anchored to the first pending question.
    const question =
      mode === "answer" && questionOverride ? questionOverride : derived;
    const momentContext = buildMomentContext({
      messages,
      session,
      question,
      ...(originalRequest
        ? { originalRequest: messageText(originalRequest) }
        : {}),
      ...(latestRequest ? { latestRequest: messageText(latestRequest) } : {}),
      includeRecommendationAction:
        this.features.recommendationAction !== false,
      includeConfirmationContext:
        this.features.confirmationContext !== false,
      includeSessionBrief: this.features.sessionBrief === true,
    });
    const context =
      mode === "answer" && question
        ? buildAnswerPrompt(question, momentContext, messages)
        : buildMomentPrompt(momentContext);

    const digest = createHash("sha256")
      .update(context)
      .digest("hex")
      .slice(0, 16);
    const cacheKey = `${ref}:${mode}:${surface}:${config.enabled ? "on" : "off"}:${config.disableThinking ? "no-thinking" : "thinking"}:${config.baseUrl}:${config.model}:${digest}`;
    const cached = this.cache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      this.cache.delete(cacheKey);
      this.cache.set(cacheKey, cached);
      return cached.value;
    }

    const pending = this.inflight.get(cacheKey);
    if (pending) return pending;
    const work = this.generate(
      mode,
      messages,
      config,
      question,
      momentContext,
      context,
      cacheKey,
      surface,
    ).finally(() => {
      this.inflight.delete(cacheKey);
    });
    this.inflight.set(cacheKey, work);
    return work;
  }

  private async generate(
    mode: ReplyMode,
    messages: Message[],
    config: AssistantReplyConfig,
    question: ReplyAuditQuestion | undefined,
    momentContext: MomentContext,
    context: string,
    cacheKey: string,
    surface: ReplySurface,
  ): Promise<ReplyOptions> {
    if (mode === "choices") {
      const generation = await this.choices(messages, config, question);
      const value: ReplyOptions = {
        data: generation.options,
        generatedAt: Date.now(),
        mode,
        ...(config.enabled ? { model: config.model } : {}),
      };
      this.cache.set(cacheKey, {
        value,
        expiresAt: Date.now() + CACHE_TTL_MS,
      });
      this.trimCache();
      return value;
    }

    if (mode === "answer") {
      const generation = await this.answers(
        messages,
        config,
        question,
        momentContext,
      );
      const value: ReplyOptions = {
        data: generation.options,
        generatedAt: Date.now(),
        mode,
        ...(config.enabled ? { model: config.model } : {}),
      };
      this.cache.set(cacheKey, {
        value,
        expiresAt: Date.now() + CACHE_TTL_MS,
      });
      this.trimCache();
      return value;
    }

    const moment = momentContext.moment;
    const canned = cannedOptions();
    const base: ReplyOptions = {
      data: canned,
      generatedAt: Date.now(),
      mode,
      ...(config.enabled ? { model: config.model } : {}),
      state: moment.state,
      kind: moment.kind,
      ...(moment.pending ? { pending: moment.pending } : {}),
      confidence: moment.confidence,
    };

    if (!replyModelReady(config)) {
      const value = base;
      this.cache.set(cacheKey, {
        value,
        expiresAt: Date.now() + CACHE_TTL_MS,
      });
      this.trimCache();
      return value;
    }

    const { generation, linted } = await this.roleOptions(
      context,
      moment,
      config,
      lintContext(momentContext),
      surface,
    );
    if (linted.options.length === 0) {
      return {
        ...base,
        confidence: "low",
      };
    }
    const value: ReplyOptions = {
      ...base,
      data: [
        ...canned.slice(0, 1),
        ...linted.options,
        ...canned.slice(1),
      ],
      confidence: linted.confidence,
    };
    this.cache.set(cacheKey, {
      value,
      expiresAt: Date.now() + CACHE_TTL_MS,
    });
    this.trimCache();
    return value;
  }

  /**
   * Generate a fresh reply set for inspection. Unlike `list`, this bypasses
   * the cache and returns the moment, prompt, context, raw output, and lint
   * decisions.
   */
  async audit(
    ref: string,
    mode: ReplyMode,
    surface: ReplySurface = "web",
  ): Promise<ReplyAudit> {
    const started = Date.now();
    const { latest, messages, originalRequest, latestRequest } =
      await this.loadContext(ref);
    const config = replyConfigForSurface(this.settings.config(), surface);
    const session = this.sessions.cachedSession?.(ref);
    const nativePrompt = await this.lookupQuestion(ref);
    const question =
      questionFromPrompt(nativePrompt) ??
      extractToolQuestion(latest.data) ??
      (mode === "answer" ? undefined : findCancelledQuestion(latest.data));
    const momentContext = buildMomentContext({
      messages,
      session,
      question,
      ...(originalRequest
        ? { originalRequest: messageText(originalRequest) }
        : {}),
      ...(latestRequest ? { latestRequest: messageText(latestRequest) } : {}),
      includeRecommendationAction:
        this.features.recommendationAction !== false,
      includeConfirmationContext:
        this.features.confirmationContext !== false,
      includeSessionBrief: this.features.sessionBrief === true,
    });
    const context =
      mode === "answer" && question
        ? buildAnswerPrompt(question, momentContext, messages)
        : buildMomentPrompt(momentContext);
    const moment = momentContext.moment;
    const systemPrompt =
      mode === "reply"
        ? replySystemPrompt(surface, this.features)
        : mode === "answer"
          ? ANSWER_SYSTEM_PROMPT
          : CHOICE_SYSTEM_PROMPT;
    const modelStarted = Date.now();

    if (mode === "choices") {
      const generation = await this.choices(messages, config, question);
      return {
        sessionRef: ref,
        ...(session?.title ? { sessionTitle: session.title } : {}),
        ...(session?.status ? { sessionStatus: session.status } : {}),
        mode,
        ...(config.enabled && config.model
          ? { model: config.model }
          : {}),
        generatedAt: Date.now(),
        durationMs: Date.now() - started,
        modelMs: Date.now() - modelStarted,
        systemPrompt,
        context,
        moment,
        rejected: [],
        ...(question ? { question } : {}),
        options: generation.options,
        raw: generation.raw,
        reasoning: generation.reasoning,
        ...(generation.finishReason
          ? { finishReason: generation.finishReason }
          : {}),
      };
    }

    if (mode === "answer") {
      const generation = await this.answers(
        messages,
        config,
        question,
        momentContext,
      );
      return {
        sessionRef: ref,
        ...(session?.title ? { sessionTitle: session.title } : {}),
        ...(session?.status ? { sessionStatus: session.status } : {}),
        mode,
        ...(config.enabled && config.model
          ? { model: config.model }
          : {}),
        generatedAt: Date.now(),
        durationMs: Date.now() - started,
        modelMs: Date.now() - modelStarted,
        systemPrompt,
        context,
        moment,
        rejected: [],
        ...(question ? { question } : {}),
        options: generation.options,
        raw: generation.raw,
        reasoning: generation.reasoning,
        ...(generation.finishReason
          ? { finishReason: generation.finishReason }
          : {}),
      };
    }

    const canned = cannedOptions();
    if (!replyModelReady(config)) {
      return {
        sessionRef: ref,
        ...(session?.title ? { sessionTitle: session.title } : {}),
        ...(session?.status ? { sessionStatus: session.status } : {}),
        mode,
        ...(config.enabled && config.model
          ? { model: config.model }
          : {}),
        generatedAt: Date.now(),
        durationMs: Date.now() - started,
        modelMs: 0,
        systemPrompt,
        context,
        moment,
        rejected: [],
        ...(question ? { question } : {}),
        options: canned,
        raw: "",
        reasoning: "",
      };
    }

    const { generation, linted } = await this.roleOptions(
      context,
      moment,
      config,
      lintContext(momentContext),
      surface,
    );
    const options =
      linted.options.length > 0
        ? [...canned.slice(0, 1), ...linted.options, ...canned.slice(1)]
        : canned;
    return {
      sessionRef: ref,
      ...(session?.title ? { sessionTitle: session.title } : {}),
      ...(session?.status ? { sessionStatus: session.status } : {}),
      mode,
      ...(config.enabled && config.model
        ? { model: config.model }
        : {}),
      generatedAt: Date.now(),
      durationMs: Date.now() - started,
      modelMs: Date.now() - modelStarted,
      systemPrompt,
      context,
      moment: {
        ...moment,
        confidence:
          linted.options.length > 0 ? linted.confidence : "low",
      },
      rejected: linted.rejected,
      ...(question ? { question } : {}),
      options,
      raw: generation.raw,
      reasoning: generation.reasoning,
      ...(generation.finishReason
        ? { finishReason: generation.finishReason }
        : {}),
    };
  }

  /**
   * Generate and lint the roles, then make one bounded repair call when a full
   * draft still leaves fewer than four usable suggestions. The accepted roles
   * are kept; only the missing or rejected ones are rewritten.
   */
  private async roleOptions(
    context: string,
    moment: ReplyMoment,
    config: AssistantReplyConfig,
    lint: LintContext,
    surface: ReplySurface,
  ): Promise<{
    generation: {
      roles: RoleTexts;
      raw: string;
      reasoning: string;
      finishReason?: string;
    };
    linted: ReturnType<typeof buildRoleOptions>;
  }> {
    const limits = ROLE_LIMITS;
    const generation = await this.modelRoles(context, config, surface);
    let linted = buildRoleOptions(generation.roles, moment, context, lint, limits);
    const draftFields = ALL_ROLES.filter(
      (role) => generation.roles[role].trim().length > 0,
    ).length;
    // A sparse draft is a model failure worth another call; a nearly full draft
    // is the case the repair exists for. Both only retry once.
    const accepted = new Set(linted.options.map((option) => option.role));
    const needsAnswer =
      moment.state === "reply" && !accepted.has("answer");
    const needsOpposite =
      moment.state === "reply" &&
      moment.kind === "failure" &&
      !accepted.has("opposite");
    // A reply moment without an answer is missing its primary chip even when
    // the other roles are full. A failure without a repair alternative is
    // missing its contrast. Rewrite only those roles in that case; when the
    // whole draft is sparse, rewrite every gap.
    if (draftFields < 5) {
      return { generation, linted };
    }
    if (
      !needsAnswer &&
      !needsOpposite &&
      linted.options.length >= MIN_SUGGESTIONS
    ) {
      return { generation, linted };
    }
    const missing = [
      ...(needsAnswer ? (["answer"] as ReplyRole[]) : []),
      ...(needsOpposite ? (["opposite"] as ReplyRole[]) : []),
    ];
    const gap =
      missing.length > 0 && linted.options.length >= MIN_SUGGESTIONS
        ? missing
        : ALL_ROLES.filter((role) => !accepted.has(role));
    const reasons = new Map(
      linted.rejected
        .filter((item) => item.role !== undefined)
        .map((item) => [item.role, item.reason]),
    );
    const repairContext = [
      context,
      "",
      "repair:",
      `  rewrite only: ${gap.join(", ")}`,
      ...gap.map((role) => `  ${role}: ${reasons.get(role) ?? "empty"}`),
      "  Return all six fields again and keep the accepted ones unchanged.",
    ].join("\n");
    const retry = await this.modelRoles(repairContext, config, surface);
    const roles = { ...generation.roles };
    for (const role of gap) roles[role] = retry.roles[role];
    linted = buildRoleOptions(roles, moment, context, lint, limits);
    return {
      generation: {
        roles,
        raw: `${generation.raw}\n--- retry ---\n${retry.raw}`,
        reasoning: [generation.reasoning, retry.reasoning]
          .filter(Boolean)
          .join("\n--- retry ---\n"),
        ...(retry.finishReason
          ? { finishReason: retry.finishReason }
          : generation.finishReason
            ? { finishReason: generation.finishReason }
            : {}),
      },
      linted,
    };
  }

  private async modelRoles(
    context: string,
    config: AssistantReplyConfig,
    surface: ReplySurface,
  ): Promise<{
    roles: RoleTexts;
    raw: string;
    reasoning: string;
    finishReason?: string;
  }> {
    try {
      const result = await this.completion(
        config,
        [
          {
            role: "system",
            content: replySystemPrompt(surface, this.features),
          },
          { role: "user", content: context },
        ],
        { maxTokens: 320, schema: REPLY_SCHEMA },
      );
      const roles = parseRoles(result.content);
      if (
        !roles.answer &&
        !roles.opposite &&
        !roles.next &&
        !roles.verify &&
        !roles.extend &&
        !roles.ask
      ) {
        this.logger.warn("Reply role generation returned no usable text");
      }
      return {
        roles,
        raw: result.content,
        reasoning: result.reasoning,
        ...(result.finishReason ? { finishReason: result.finishReason } : {}),
      };
    } catch (error) {
      this.logger.warn("Reply role generation failed", {
        error: error instanceof Error ? error.message : String(error),
      });
      return {
        roles: {
          answer: "",
          opposite: "",
          next: "",
          verify: "",
          extend: "",
          ask: "",
        },
        raw: "",
        reasoning: "",
      };
    }
  }

  private async choices(
    messages: Message[],
    config: AssistantReplyConfig,
    question: ReplyAuditQuestion | undefined,
  ): Promise<ChoiceGeneration> {
    const lastAssistant = [...messages]
      .reverse()
      .find(
        (message) =>
          message.role === "assistant" &&
          message.streaming !== true &&
          messageText(message).length > 0,
      );
    const assistantText = lastAssistant
      ? messageText(lastAssistant).slice(0, 4_000)
      : "";

    let raw = "";
    let reasoning = "";
    let finishReason: string | undefined;
    const items: Array<{ text: string; source: "agent" | "model" }> = [];

    if (question) {
      for (const choice of question.choices) {
        const text = choice.label.trim();
        if (text) items.push({ text, source: "agent" });
      }
    } else {
      const hasCue = hasChoiceCue(assistantText);
      if (hasCue && assistantText) {
        items.push(
          ...parseChoices(assistantText).map((text) => ({
            text,
            source: "agent" as const,
          })),
        );
      }
      if (items.length < 2 && hasCue && replyModelReady(config)) {
        try {
          const result = await this.modelChoices(assistantText, config);
          raw = result.raw;
          reasoning = result.reasoning;
          finishReason = result.finishReason;
          const extracted = result.choices
            .filter((choice) => appearsInText(choice, assistantText))
            .map((text) => ({ text, source: "model" as const }));
          items.push(...extracted);
        } catch (error) {
          this.logger.warn("Reply choice extraction failed", {
            error: error instanceof Error ? error.message : String(error),
          });
        }
      }
    }

    const seen = new Set<string>();
    const options = items
      .filter((item) => {
        const key = comparisonKey(item.text);
        if (!key || seen.has(key)) return false;
        seen.add(key);
        return true;
      })
      .slice(0, MAX_CHOICES)
      .map((item, index) => ({
        id: `choice-${index}`,
        label: truncateLabel(item.text),
        text: item.text,
        source: item.source,
        action: "send" as const,
      }));
    return {
      options,
      raw,
      reasoning,
      ...(finishReason ? { finishReason } : {}),
    };
  }

  private async answers(
    messages: Message[],
    config: AssistantReplyConfig,
    question: ReplyAuditQuestion | undefined,
    momentContext: MomentContext,
  ): Promise<ChoiceGeneration> {
    if (!question || !replyModelReady(config)) {
      return { options: [], raw: "", reasoning: "" };
    }
    try {
      const result = await this.completion(
        config,
        [
          { role: "system", content: ANSWER_SYSTEM_PROMPT },
          {
            role: "user",
            content: buildAnswerPrompt(question, momentContext, messages),
          },
        ],
        { maxTokens: 240, schema: ANSWER_SCHEMA },
      );
      const seen = new Set<string>();
      const options: ReplyOption[] = [];
      for (const raw of normalizeSuggestions(result.content)) {
        const answer = cleanSuggestion(raw);
        if (!answer || answer.length > MAX_ANSWER_CHARS) continue;
        const words = answer.split(/\s+/).filter(Boolean).length;
        if (words > ROLE_LIMITS.maxWords) continue;
        if (violatesConstraints(answer, momentContext.moment.constraints)) {
          continue;
        }
        if (UNSAFE_TEXT.test(answer) || UNSAFE_TEXT_ALT.test(answer)) continue;
        const key = answer.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        options.push({
          id: `answer-${options.length}`,
          label: answer,
          text: answer,
          source: "model",
          action: "send",
        });
        if (options.length >= MAX_ANSWER_SUGGESTIONS) break;
      }
      return {
        options,
        raw: result.content,
        reasoning: result.reasoning,
        ...(result.finishReason ? { finishReason: result.finishReason } : {}),
      };
    } catch (error) {
      this.logger.warn("Answer suggestion generation failed", {
        error: error instanceof Error ? error.message : String(error),
      });
      return { options: [], raw: "", reasoning: "" };
    }
  }

  private async modelChoices(
    assistantText: string,
    config: AssistantReplyConfig,
  ): Promise<{
    choices: string[];
    raw: string;
    reasoning: string;
    finishReason?: string;
  }> {
    const result = await this.completion(
      config,
      [
        { role: "system", content: CHOICE_SYSTEM_PROMPT },
        { role: "user", content: assistantText },
      ],
      { maxTokens: 600, schema: CHOICE_SCHEMA },
    );
    return {
      choices: normalizeSuggestions(result.content).slice(0, MAX_CHOICES),
      raw: result.content,
      reasoning: result.reasoning,
      ...(result.finishReason ? { finishReason: result.finishReason } : {}),
    };
  }

  private async completion(
    config: AssistantReplyConfig,
    messages: Array<{ role: "system" | "user"; content: string }>,
    options: {
      maxTokens: number;
      schema?: Record<string, unknown>;
      temperature?: number;
    },
  ): Promise<CompletionResult> {
    const body: Record<string, unknown> = {
      model: config.model,
      messages,
      temperature: options.temperature ?? 0.2,
      max_tokens: options.maxTokens,
      stream: false,
      ...(config.disableThinking
        ? { chat_template_kwargs: { enable_thinking: false } }
        : {}),
    };
    const structured = options.schema
      ? {
          ...body,
          response_format: {
            type: "json_schema",
            json_schema: {
              name: "reply_payload",
              strict: true,
              schema: options.schema,
            },
          },
        }
      : body;

    let response = await this.post(config, structured);
    if (
      !response.ok &&
      options.schema &&
      (response.status === 400 || response.status === 422)
    ) {
      response = await this.post(config, body);
    }
    if (!response.ok) {
      throw new Error(`Reply model returned HTTP ${response.status}`);
    }
    const payload = await response.json();
    return {
      content: messageContent(payload),
      reasoning: messageReasoning(payload),
      ...messageFinishReason(payload),
    };
  }

  private post(
    config: AssistantReplyConfig,
    body: Record<string, unknown>,
  ): Promise<Response> {
    return fetch(`${trimSlash(config.baseUrl)}/chat/completions`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Accept: "application/json",
        ...(config.apiKey
          ? { Authorization: `Bearer ${config.apiKey}` }
          : {}),
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(config.timeoutMs),
    });
  }

  private trimCache(): void {
    while (this.cache.size > CACHE_MAX_ENTRIES) {
      const oldest = this.cache.keys().next().value;
      if (!oldest) break;
      this.cache.delete(oldest);
    }
  }
}

function replySystemPrompt(
  _surface: ReplySurface,
  features: ReplyFeatures = {},
): string {
  let prompt = REPLY_SYSTEM_PROMPT;
  if (features.confirmationContext === false) {
    prompt = prompt.replace(
      '\n- In stance "confirmation", answer is the confirmation and opposite is a caveat from caveats (or the real risk), never a denial. verify must not repeat a command in just_completed; check something new or leave it empty.',
      "",
    );
  }
  if (features.failureActionRule === false) {
    prompt = prompt.replace(
      'When recommendation_action is present, answer is that action, phrased as a message. Bad: "That\'s the safest fix." Good: "Change the expectation to 2."',
      'Bad: "Force Gradle to resolve the dependency." Good: "Use the cached 12.0.0."',
    );
  }
  if (features.sessionBrief) {
    prompt += `\n- session_brief describes the whole session. start is the original request, not the current goal; use it only to interpret the result and make ask specific. style is a hint about how the user has been talking, not a gate: always write ask when the result leaves a real question. In "question-prone" sessions, make ask the likely next question; in "directive-prone" sessions, make ask a question the result naturally invites, without turning a plan step into a question.`;
  }
  return prompt;
}

function replyModelReady(config: AssistantReplyConfig): boolean {
  return (
    config.enabled &&
    config.baseUrl.trim().length > 0 &&
    config.model.trim().length > 0
  );
}

function cannedOptions(): ReplyOption[] {
  return [
    {
      id: "continue",
      label: "Continue",
      text: "Continue.",
      source: "canned",
      action: "send",
    },
    {
      id: "alternatives",
      label: "Show alternatives",
      text: "Do not proceed yet. Propose 2-3 concrete alternatives, each in eight words or fewer, as a numbered list.",
      source: "canned",
      action: "send",
    },
    {
      id: "explain",
      label: "Explain risk",
      text: "Explain the main risk and the safest next step in a few short bullet points.",
      source: "canned",
      action: "send",
    },
    {
      id: "stop",
      label: "Stop",
      text: "",
      source: "canned",
      action: "interrupt",
    },
    {
      id: "choices",
      label: "Find choices",
      text: "",
      source: "canned",
      action: "choices",
    },
    {
      id: "phone",
      label: "Phone keyboard",
      text: "",
      source: "canned",
      action: "phone",
    },
  ];
}

function messageText(message: Message): string {
  return message.parts
    .filter((part) => part.type === "text")
    .map((part) => part.text)
    .join("\n")
    .trim();
}

function reasoningText(message: Message): string {
  return message.parts
    .filter((part) => part.type === "reasoning")
    .map((part) => part.text)
    .join("\n")
    .trim();
}

function lastUserMessage(messages: Message[]): Message | undefined {
  return messages.find(
    (message) => message.role === "user" && messageText(message).length > 0,
  );
}

function firstUserMessage(messages: Message[]): Message | undefined {
  return messages.find(
    (message) => message.role === "user" && messageText(message).length > 0,
  );
}

function latestAssistantWithText(messages: Message[]): Message | undefined {
  return [...messages]
    .reverse()
    .find(
      (message) =>
        message.role === "assistant" && messageText(message).length > 0,
    );
}

function hasRunningTool(message: Message | undefined): boolean {
  if (!message || message.role !== "assistant") return false;
  return message.parts.some(
    (part) =>
      part.type === "tool" &&
      (part.status === "running" || part.status === "pending"),
  );
}

function buildMomentContext(input: {
  messages: Message[];
  session?: Session;
  question?: ReplyAuditQuestion;
  originalRequest?: string;
  latestRequest?: string;
  includeRecommendationAction?: boolean;
  includeConfirmationContext?: boolean;
  includeSessionBrief?: boolean;
}): MomentContext {
  const { messages, session, question } = input;
  const assistant = latestAssistantWithText(messages);
  const lastAssistantText = assistant ? messageText(assistant) : "";
  const lastAssistantTail =
    lastAssistantText.length > 0
      ? headTail(lastAssistantText)
      : latestReasoningTail(messages);
  const userTexts = messages
    .filter((message) => message.role === "user")
    .map(messageText)
    .filter(Boolean);
  const latestUserText = compactRequest(
    input.latestRequest ?? userTexts.at(-1) ?? "",
  );
  // The session's first request anchors a short conversation, but it goes
  // stale once the session moves on. Prefer the current request; only fall
  // back to an earlier substantive turn (or the original request) when the
  // user is just acknowledging the previous answer.
  const recentGoals = [...userTexts]
    .reverse()
    .map((text) => compactRequest(text))
    .filter(Boolean);
  const latestSubstantive = [latestUserText, ...recentGoals].find(
    isSubstantiveRequest,
  );
  const userGoal = compactRequest(
    !ACKNOWLEDGEMENT.test(latestUserText) && latestUserText
      ? latestUserText
      : latestSubstantive ||
          input.originalRequest ||
          latestUserText ||
          recentGoals[0] ||
          "",
  );
  const lastUser = latestUserText;
  const latestMessage = messages.at(-1);
  const latestTurn =
    latestMessage?.role === "user"
      ? "user"
      : latestMessage
        ? "assistant"
        : undefined;
  const isRunning =
    session?.status === "running" ||
    latestMessage?.streaming === true ||
    hasRunningTool(latestMessage);
  const sanitized = sanitizeGateText(lastAssistantText);
  const sentences = splitSentences(sanitized);
  const firstSentence = sentences[0] ?? "";
  const lastSentence = sentences.at(-1) ?? "";
  const askText = sentences.slice(-6).join(" ");
  const recentText = sentences.slice(-4).join(" ");
  const deliveredHeadline =
    /^(done|delivered|committed|merged|published|fixed|installed|verified)\b/i.test(
      sanitized.trim(),
    );
  const pendingFromText = extractAsk(askText);
  const actionSentence = extractActionSentence(recentText);
  const actionNeeded =
    actionSentence !== undefined && !COURTESY.test(recentText.slice(-160));
  const failure =
    (FAILURE.test(firstSentence) ||
      FAILURE.test(lastSentence) ||
      FAILURE_EVIDENCE.test(lastAssistantText)) &&
    !deliveredHeadline;
  const delivered =
    deliveredHeadline ||
    DELIVERED.test(lastSentence) ||
    DELIVERED.test(recentText);
  const offer = ASK_OFFER.test(recentText) && !WEAK_OFFER.test(recentText);
  // A concrete next step is a proposal, even when it is prefixed with a soft
  // "if you want"; it is not a finished turn. Without this, the done prompt
  // answers it with an acknowledgement and a conversation closer.
  const proposal =
    /\b(?:the (?:safest )?next step|next step is|i'?d start with|first step|proceed with)\b/i.test(
      lastAssistantText,
    );
  const challenge =
    lastUser.length > 0 &&
    /\?\s*$/.test(lastUser) &&
    /\b(but|why|however|disagree|wrong|not sure|concern)\b/i.test(lastUser);
  // The cue is usually in the user's message ("No — that's not it…"), but an
  // assistant reply that opens with "Short answer: no —" is the same
  // disagreement from the other side. The user case used to be missed because
  // only the assistant text was tested.
  const correctionCue =
    /^(?:short answer:\s*)?(?:no\s*[—–:,.!-]|nope\b|not quite\b|actually\b|that'?s not\b|it isn'?t\b|it wasn'?t\b)/i;
  const directCorrection =
    lastUser.length > 0 &&
    /\?/.test(lastUser) &&
    (correctionCue.test(lastUser.trim()) || correctionCue.test(sanitized.trim()));
  const approval = isApprovalText(
    question?.text ?? pendingFromText ?? actionSentence ?? lastSentence,
  );

  let state: ReplyState;
  let kind: ReplyMomentKind;
  if (question) {
    state = "reply";
    kind = approval ? "approval" : "question";
  } else if (pendingFromText) {
    state = "reply";
    kind = approval ? "approval" : "question";
  } else if (isRunning) {
    state = "wait";
    kind = "running";
  } else if (actionNeeded) {
    state = "reply";
    kind = approval ? "approval" : "delivery";
  } else if (failure && !directCorrection) {
    state = "reply";
    kind = /blocked/i.test(lastAssistantText) ? "blocker" : "failure";
  } else if (challenge || directCorrection) {
    state = "reply";
    kind = "challenge";
  } else if (delivered && offer) {
    state = "reply";
    kind = "delivery";
  } else if (proposal) {
    state = "reply";
    kind = "delivery";
  } else if (delivered) {
    state = "done";
    kind = "delivery";
  } else {
    state = "done";
    kind = "none";
  }

  const pending =
    question?.text ??
    (state === "reply"
      ? (pendingFromText ?? actionSentence)
      : undefined);
  const done = extractDone(lastAssistantText);
  const failureRoutes =
    state === "reply" && kind === "failure"
      ? extractFailureRoutes(lastAssistantText)
      : [];
  const proposalRoutes =
    state === "reply" && kind === "delivery"
      ? extractProposalRoutes(lastAssistantText)
      : [];
  const failureAlternatives =
    state === "reply" && kind === "failure"
      ? extractFailureAlternatives(lastAssistantText)
      : [];
  const recommendation =
    failureRoutes[0] ?? extractRecommendation(lastAssistantText);
  const recommendationAction =
    recommendation && input.includeRecommendationAction !== false
      ? clip(
          actionClause(
            failureRoutes[0] ?? proposalRoutes[0]?.action ?? recommendation,
          ),
          100,
        )
      : undefined;
  const confirmation = confirmationContext(
    lastUser,
    lastAssistantText,
    messages,
    input.includeConfirmationContext !== false,
  );
  const intent = userIntent(messages);
  const sessionStart = compactRequest(
    input.originalRequest ||
      userTexts.find((text) => isSubstantiveRequest(text)) ||
      userTexts[0] ||
      "",
  );
  const sessionStyle =
    intent.questionCount >= 2 ? "question-prone" : "directive-prone";
  const constraints = extractConstraints([
    ...userTexts,
    ...(input.originalRequest ? [input.originalRequest] : []),
    ...(input.latestRequest ? [input.latestRequest] : []),
  ]);
  const confidence: ReplyConfidence =
    state === "reply" && !question && !failure && !actionNeeded
      ? "medium"
      : "high";
  const evidence = buildEvidence(messages);
  const activity = recentActivity(messages);
  const moment: ReplyMoment = {
    state,
    kind,
    ...(pending ? { pending: clip(pending, MAX_PENDING_CHARS) } : {}),
    choices: (question?.choices ?? []).map((choice) => choice.label),
    done,
    constraints,
    confidence,
  };
  return {
    moment,
    ...(question ? { question } : {}),
    userGoal: clip(userGoal, MAX_REQUEST_CHARS),
    lastUser: clip(lastUser, MAX_REQUEST_CHARS),
    lastAssistantTail,
    ...(isRunning ? { running: runningSummary(messages) } : {}),
    ...(activity.length > 0 ? { activity } : {}),
    evidence,
    ...(latestTurn ? { latestTurn } : {}),
    ...(recommendation ? { recommendation } : {}),
    ...(recommendationAction ? { recommendationAction } : {}),
    ...(unique([...failureRoutes.slice(1), ...failureAlternatives]).length > 0
      ? {
          alternateRoutes: unique([
            ...failureRoutes.slice(1),
            ...failureAlternatives,
          ]).slice(0, 2),
        }
      : {}),
    ...(proposalRoutes.length > 1 ? { routes: proposalRoutes } : {}),
    ...confirmation,
    ...intent.context,
    ...(input.includeSessionBrief && intent.recentCount > 0
      ? {
          ...(sessionStart
            ? { sessionStart: clip(sessionStart, MAX_REQUEST_CHARS) }
            : {}),
          sessionStyle,
        }
      : {}),
  };
}

function buildAnswerPrompt(
  question: ReplyAuditQuestion,
  context: MomentContext,
  messages: Message[],
): string {
  const recent = messages
    .filter((message) => messageText(message).length > 0)
    .slice(-6)
    .map((message) => `${message.role}: ${clip(messageText(message), 300)}`);
  return [
    "question:",
    ...(question.header ? [`  header: ${question.header}`] : []),
    `  text: ${question.text}`,
    ...(question.choices.length > 0
      ? [
          "  choices:",
          ...question.choices.map((choice) =>
            choice.description
              ? `    - ${choice.label} (${choice.description})`
              : `    - ${choice.label}`,
          ),
        ]
      : []),
    `user_goal: ${context.userGoal || "(unknown)"}`,
    ...(context.moment.constraints.length > 0
      ? [
          "constraints:",
          ...context.moment.constraints.map((item) => `  - ${item}`),
        ]
      : []),
    ...(context.recommendation
      ? [`recommendation: ${context.recommendation}`]
      : []),
    ...(context.moment.done.length > 0
      ? ["done:", ...context.moment.done.map((item) => `  - ${item}`)]
      : []),
    ...(context.activity && context.activity.length > 0
      ? ["activity:", ...context.activity.map((item) => `  - ${item}`)]
      : []),
    "recent messages:",
    ...recent.map((line) => `  ${line}`),
  ].join("\n");
}

function buildMomentPrompt(context: MomentContext): string {
  const moment = context.moment;
  const choiceDetails = (context.question?.choices ?? []).filter((choice) =>
    Boolean(choice.description?.trim()),
  );
  const lines = [
    "moment:",
    `  state: ${moment.state}`,
    `  kind: ${moment.kind}`,
    ...(moment.pending ? [`  pending: ${moment.pending}`] : []),
    // One representation, not two: when a choice has a description, the
    // label-only list competes with the tradeoff and the model anchors on the
    // label. Answer mode has always shown the description inline and picks the
    // compliant option; reply mode should see the same thing.
    ...(choiceDetails.length > 0
      ? [
          "  choice_details:",
          ...choiceDetails.map(
            (choice) =>
              `    - ${choice.label}: ${clip(choice.description ?? "", 160)}`,
          ),
        ]
      : moment.choices.length > 0
        ? [`  choices: ${JSON.stringify(moment.choices)}`]
        : []),
    ...(moment.done.length > 0
      ? ["  done:", ...moment.done.map((item) => `    - ${item}`)]
      : []),
    ...(moment.constraints.length > 0
      ? ["  constraints:", ...moment.constraints.map((item) => `    - ${item}`)]
      : []),
    `  user_goal: ${context.userGoal || "(unknown)"}`,
    ...(context.latestTurn ? [`  latest_turn: ${context.latestTurn}`] : []),
    ...(context.recommendation
      ? [`  recommendation: ${context.recommendation}`]
      : []),
    ...(context.recommendationAction
      ? [`  recommendation_action: ${context.recommendationAction}`]
      : []),
    ...(context.alternateRoutes && context.alternateRoutes.length > 0
      ? [
          "  alternate_routes:",
          ...context.alternateRoutes.map((item) => `    - ${item}`),
        ]
      : []),
    ...(context.routes && context.routes.length > 0
      ? [
          "  routes:",
          ...context.routes.flatMap((route) => [
            `    - action: ${route.action}`,
            ...(route.tradeoff ? [`      tradeoff: ${route.tradeoff}`] : []),
          ]),
        ]
      : []),
    ...(context.stance ? [`  stance: ${context.stance}`] : []),
    ...(context.claims && context.claims.length > 0
      ? ["  claims:", ...context.claims.map((item) => `    - ${item}`)]
      : []),
    ...(context.caveats && context.caveats.length > 0
      ? ["  caveats:", ...context.caveats.map((item) => `    - ${item}`)]
      : []),
    ...(context.openQuestions && context.openQuestions.length > 0
      ? [
          "  open_questions:",
          ...context.openQuestions.map((item) => `    - ${item}`),
        ]
      : []),
    ...(context.justCompleted && context.justCompleted.length > 0
      ? [
          "  just_completed:",
          ...context.justCompleted.map((item) => `    - ${item}`),
        ]
      : []),
    ...(context.userPattern || (context.userQuestions?.length ?? 0) > 0
      ? [
          "  user_intent:",
          ...(context.userPattern
            ? [`    pattern: ${context.userPattern}`]
            : []),
          ...(context.userQuestions && context.userQuestions.length > 0
            ? [
                "    questions:",
                ...context.userQuestions.map((item) => `      - ${item}`),
              ]
            : []),
        ]
      : []),
    ...(context.sessionStart || context.sessionStyle
      ? [
          "  session_brief:",
          ...(context.sessionStart
            ? [`    start: ${context.sessionStart}`]
            : []),
          ...(context.sessionStyle
            ? [`    style: ${context.sessionStyle}`]
            : []),
        ]
      : []),
    `  last_user: ${context.lastUser || "(none)"}`,
    `  last_assistant_tail: ${context.lastAssistantTail || "(none)"}`,
    ...(context.running ? [`  running: ${context.running}`] : []),
    ...(context.activity && context.activity.length > 0
      ? ["  activity:", ...context.activity.map((item) => `    - ${item}`)]
      : []),
  ];
  if (context.evidence) {
    lines.push("  evidence:", context.evidence);
  }
  return lines.join("\n");
}

function recentActivity(messages: Message[]): string[] {
  const edited: string[] = [];
  const commands: string[] = [];
  const failures: string[] = [];

  for (const message of messages) {
    if (message.role !== "assistant") continue;
    for (const part of message.parts) {
      if (part.type === "shell") {
        if (part.status === "running") continue;
        const command = part.command.replace(/\s+/g, " ").trim();
        if (!command || INTERNAL_RUNNING.test(command)) continue;
        const failed =
          part.status === "error" ||
          part.status === "failed" ||
          (typeof part.exit === "number" && part.exit !== 0);
        if (failed) {
          const output = (part.output ?? "").replace(/\s+/g, " ").trim();
          const exit =
            typeof part.exit === "number" ? ` (exit ${part.exit})` : "";
          failures.push(
            `failed: shell ${clip(command, 60)}${exit}${output ? ` — ${clip(output.slice(-140), 120)}` : ""}`,
          );
        } else {
          commands.push(clip(command, 80));
        }
        continue;
      }
      if (part.type !== "tool" || part.name === "question") continue;
      if (part.status === "running" || part.status === "pending") continue;
      const input = (part.input ?? {}) as Record<string, unknown>;
      const path =
        typeof input.path === "string"
          ? input.path
          : typeof input.filePath === "string"
            ? input.filePath
            : typeof input.file === "string"
              ? input.file
              : undefined;
      if (path && ["write", "edit", "patch", "multiedit"].includes(part.name)) {
        edited.push(clip(path, 120));
      }
      const command =
        typeof input.command === "string"
          ? input.command.replace(/\s+/g, " ").trim()
          : undefined;
      if (
        command &&
        (part.name === "shell" || part.name === "bash") &&
        !INTERNAL_RUNNING.test(command) &&
        part.status !== "error"
      ) {
        commands.push(clip(command, 80));
      }
      if (part.status === "error") {
        const output =
          typeof part.output === "string"
            ? part.output.replace(/\s+/g, " ").trim()
            : "";
        failures.push(
          `failed: ${part.name}${command ? ` ${clip(command, 50)}` : path ? ` ${clip(path, 50)}` : ""}${output ? ` — ${clip(output.slice(-140), 120)}` : ""}`,
        );
      }
    }
  }

  const lines: string[] = [];
  const uniqueEdited = unique(edited).slice(-4);
  if (uniqueEdited.length > 0) {
    lines.push(`edited: ${uniqueEdited.join(", ")}`);
  }
  const uniqueCommands = unique(commands).slice(-2);
  if (uniqueCommands.length > 0) {
    lines.push(`ran: ${uniqueCommands.join("; ")}`);
  }
  for (const failure of unique(failures).slice(-2)) {
    lines.push(failure);
  }
  return lines;
}

function buildEvidence(messages: Message[]): string {
  const textMessages = messages.filter(
    (message) => messageText(message).length > 0,
  );
  const prior = textMessages.slice(0, -1).slice(-MAX_EVIDENCE_MESSAGES);
  return prior
    .map(
      (message) =>
        `    ${message.role}: ${clip(
          messageText(message),
          MAX_EVIDENCE_CHARS,
        )}`,
    )
    .join("\n");
}

function runningSummary(messages: Message[]): string | undefined {
  // The running tool may sit just behind a newer text message, so scan the
  // transcript from the end rather than only the last message.
  for (const message of [...messages].reverse()) {
    for (const part of message.parts) {
      if (part.type === "shell" && part.status === "running") {
        if (INTERNAL_RUNNING.test(part.command)) continue;
        return clip(`shell ${part.command}`, 120);
      }
      if (part.type === "tool" && part.status === "running") {
        const input = part.input as { command?: unknown } | undefined;
        const detail =
          input && typeof input.command === "string"
            ? input.command
            : part.name;
        if (INTERNAL_RUNNING.test(detail)) continue;
        return clip(`${part.name} ${detail}`, 120);
      }
    }
  }
  return undefined;
}

function latestReasoningTail(messages: Message[]): string {
  const assistant = [...messages]
    .reverse()
    .find((message) => message.role === "assistant");
  if (!assistant) return "";
  const reasoning = reasoningText(assistant);
  return reasoning ? `agent thinking: ${clip(reasoning, 500)}` : "";
}

function sanitizeGateText(text: string): string {
  return text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/`[^`]*`/g, " ")
    .replace(/^\s*>.*$/gm, " ")
    .replace(/^\s*\|.*$/gm, " ")
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/"[^"]{0,200}"/g, " ")
    .replace(/“[^”]{0,200}”/g, " ")
    .replace(/\*\*|__/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

const FAILURE_ROUTE_HEADING =
  /^(?:#{1,6}\s*)?(?:\*\*)?(?:the\s+)?(?:safest fix|recommendation|the fix|next step|what to do)\s*:?\s*(?:\*\*)?$/i;
const FAILURE_ROUTE_VERB =
  /^(?:change|make|give|use|remove|add|fix|rename|update|set|replace|delete|write|run|filter|handle|validate|escape|normalis|normaliz|round|pass|ensure|prevent|guard|move|copy|create|apply|restore|reset|strip|trim|return|avoid|keep|leave|split|join|encode|decode|parse|serialize|sort|order|install|pin|upgrade|downgrade|revert|commit|merge|push|open|edit|patch)\b/i;
const FAILURE_ROUTE_SUMMARY =
  /^(?:two|three|smallest|minimal|lowest[- ]risk|safest|independent|separate|quick|simple)\b/i;
const PROPOSAL_ROUTE_HEADING =
  /^(?:#{1,6}\s*)?(?:\*\*)?(?:what actually helps|what helps|options|approaches|recommendations?|safest fix|next step|what to do)\s*:?\s*(?:\*\*)?$/i;
const PROPOSAL_ROUTE_SUMMARY =
  /^(?:two|three|smallest|minimal|lowest|safest|summary|recommendation|what)\b/i;

function extractFailureRoutes(text: string): string[] {
  const lines = text.replace(/```[\s\S]*?```/g, " ").split("\n");
  const heading = lines.findIndex((line) =>
    FAILURE_ROUTE_HEADING.test(line.replace(/^\s*[-*]\s+/, "").trim()),
  );
  const start = heading >= 0 ? heading + 1 : 0;
  const result: string[] = [];
  for (let index = start; index < lines.length; index += 1) {
    const raw = lines[index]!;
    if (heading >= 0 && index > start && /^#{1,6}\s+/.test(raw)) break;
    let line = raw
      .replace(/\*\*/g, "")
      .replace(/^\s*(?:[-*]|\d+[.)]|[a-z]\)|[ivx]+[.)])\s+/i, "")
      .replace(/\s+/g, " ")
      .trim();
    if (!line || line.startsWith("#")) continue;

    // "path — action" and "label: action" both hide the verb after a prefix.
    let candidateLine = line;
    let verbText = line;
    const dash = line.split(/[—–]/);
    if (dash.length > 1) {
      const after = dash.slice(1).join("—").trim();
      const stripped = after.replace(
        /^(?:either|or|then|also|first|second)\s+/i,
        "",
      );
      if (FAILURE_ROUTE_VERB.test(stripped)) {
        candidateLine = `${dash[0]!.trim()} — ${after}`;
        verbText = stripped;
      }
    }

    const label = candidateLine.match(/^([^:`]{1,60}):\s*(.+)$/);
    if (label && !FAILURE_ROUTE_VERB.test(label[1]!.trim())) {
      candidateLine = label[2]!.trim();
      verbText = candidateLine;
    }
    verbText = verbText.replace(
      /^(?:either|or|then|also|first|second)\s+/i,
      "",
    );

    const sentence = splitSentences(candidateLine)[0] ?? candidateLine;
    const candidate = clip(sentence, 200);
    if (candidate.length < 12) continue;
    if (!FAILURE_ROUTE_VERB.test(verbText)) continue;
    if (FAILURE_ROUTE_SUMMARY.test(verbText)) continue;
    result.push(candidate);
    if (result.length >= 3) break;
  }
  return unique(result);
}

const FAILURE_ALT_VERB =
  /\b(?:delete|deleting|remove|removing|change|changing|fix|fixing|update|updating|make|making|give|giving|add|adding|use|using|replace|replacing|rename|renaming|filter|filtering|set|setting|implement|implementing|revert|reverting|rewrite|rewriting|patch|patching|apply|applying|drop|dropping|strip|stripping|sort|sorting|parse|parsing|encode|encoding|decode|decoding|split|splitting|join|joining|move|moving|copy|copying|create|creating|write|writing|restore|restoring|reset|resetting|trim|trimming|validate|validating|handle|handling)\b/i;

function extractFailureAlternatives(text: string): string[] {
  const result: string[] = [];
  const patterns = [
    /\b(?:over|instead of|rather than)\s+([^.:\n]{3,80})/gi,
    /\b([^.\n]{3,80})\s+also works\b/gi,
  ];
  for (const pattern of patterns) {
    for (const match of text.matchAll(pattern)) {
      const candidate = match[1]?.replace(/\s+/g, " ").trim();
      if (!candidate || candidate.length < 5) continue;
      // "rather than a structural one" is a rationale, not a route.
      if (!FAILURE_ALT_VERB.test(candidate)) continue;
      result.push(clip(candidate, 100));
    }
  }
  // "Only a floor/truncation would..." names the other implementation route.
  const only = text.match(
    /\bOnly\s+(?:a|an|the\s+)?([^,.\n]{3,60}?)\s+would\b/i,
  );
  if (only) {
    const technique = only[1]!.replace(/\s+/g, " ").trim();
    if (technique.length >= 3) result.push(clip(`Use ${technique}`, 100));
  }
  // "never checks for the trailing empty segment" names the missing repair.
  const never = text.match(
    /\bnever\s+(?:checks?|filters?|handles?|validates?|escapes?|trims?)\s+(?:for\s+)?([^,.\n]{3,60})/i,
  );
  if (never) {
    const object = never[1]!.replace(/\s+/g, " ").trim();
    if (object.length >= 3) {
      result.push(clip(`Handle ${object}`, 100));
    }
  }
  return unique(result).slice(0, 2);
}

function extractProposalRoutes(
  text: string,
): Array<{ action: string; tradeoff?: string }> {
  const lines = text.replace(/```[\s\S]*?```/g, " ").split("\n");
  const heading = lines.findIndex((line) =>
    PROPOSAL_ROUTE_HEADING.test(line.replace(/^\s*[-*]\s+/, "").trim()),
  );
  const start = heading >= 0 ? heading + 1 : 0;
  const result: Array<{ action: string; tradeoff?: string }> = [];
  for (let index = start; index < lines.length; index += 1) {
    const raw = lines[index]!;
    if (heading >= 0 && index > start && /^#{1,6}\s+/.test(raw)) break;
    const bullet = raw.match(
      /^\s*(?:[-*]|\d+[.)])\s+(?:\*\*(.+?)\*\*)?\s*(.*)$/,
    );
    if (!bullet) continue;
    const bold = (bullet[1] ?? "").replace(/\s+/g, " ").trim();
    let action = bold;
    let tradeoff = (bullet[2] ?? "").replace(/\s+/g, " ").trim();
    if (!action) {
      const line = (bullet[2] ?? "").replace(/\s+/g, " ").trim();
      const split = line.match(/^([^:—–]{3,80})[:—–]\s*(.+)$/);
      if (split && FAILURE_ROUTE_VERB.test(split[1]!.trim())) {
        action = split[1]!.trim();
        tradeoff = split[2]!.trim();
      } else {
        action = line;
      }
    }
    action = action.replace(/^\*\*|\*\*$/g, "").trim();
    tradeoff = tradeoff.replace(/^[:—–-]\s*/, "").trim();
    if (action.length < 4 || action.length > 100) continue;
    if (PROPOSAL_ROUTE_SUMMARY.test(action)) continue;
    // A bold label is a named option even when it is a noun phrase
    // ("Cached still preview"); an unbolded line must read like an action.
    if (!bold && !FAILURE_ROUTE_VERB.test(action)) continue;
    result.push({
      action: clip(action, 100),
      ...(tradeoff ? { tradeoff: clip(tradeoff, 160) } : {}),
    });
    if (result.length >= 3) break;
  }
  return result;
}

function actionClause(text: string): string {
  const dash = text.split(/[—–]/);
  if (dash.length > 1) {
    const after = dash.slice(1).join("—").trim();
    const stripped = after.replace(/^(?:either|or|then|also)\s+/i, "");
    if (FAILURE_ROUTE_VERB.test(stripped)) {
      return stripped.replace(/\bit\b/i, dash[0]!.trim());
    }
  }
  const label = text.match(/^([^:`]{1,60}):\s*(.+)$/);
  if (label && !FAILURE_ROUTE_VERB.test(label[1]!.trim())) {
    return label[2]!.trim();
  }
  return text.replace(/[:\s]+$/, "");
}

function extractRecommendation(text: string): string | undefined {
  const prose = text.replace(/```[\s\S]*?```/g, " ").replace(/\*\*/g, "");
  // A heading is its own line; flattening it into the following paragraph
  // buries the route ("## Safest fix" + the fix) in one long sentence.
  const sentences = prose
    .split("\n")
    .flatMap((line) => splitSentences(line))
    .map((sentence) => sentence.trim())
    .filter(Boolean);
  const cue =
    /\b(that'?s the answer|the answer is|i recommend|i'?d recommend|my recommendation|i'?d go with|go with|the best (?:option|choice)|safest fix|the fix is|next step|first step|pick)\b/i;
  const heading =
    /^(?:#{1,6}\s*)?(?:safest fix|recommendation|the fix|next step)\s*:?\s*$/i;
  for (let index = 0; index < sentences.length; index += 1) {
    const sentence = sentences[index]!;
    if (/\?\s*$/.test(sentence)) continue;
    if (!cue.test(sentence)) continue;
    if (heading.test(sentence)) {
      const next = sentences
        .slice(index + 1)
        .find((candidate) => !heading.test(candidate) && candidate.length > 15);
      if (next) return clip(next, 200);
    }
    const candidate =
      sentence.length < 40 &&
      /that'?s the answer|the answer is/i.test(sentence) &&
      index > 0
        ? sentences[index - 1]!
        : sentence;
    return clip(candidate, 200);
  }
  return undefined;
}

function extractAsk(text: string): string | undefined {
  const sentences = splitSentences(text);
  let sawDoneAfter = false;
  for (let index = sentences.length - 1; index >= 0; index -= 1) {
    const sentence = sentences[index]!.trim();
    if (!sentence || COURTESY.test(sentence)) continue;
    const isQuestion = /\?\s*$/.test(sentence);
    const asks =
      isQuestion || (ASK_OFFER.test(sentence) && !WEAK_OFFER.test(sentence));
    if (asks && !sawDoneAfter) {
      return clip(sentence, MAX_PENDING_CHARS);
    }
    if (!isQuestion && (DONE_START.test(sentence) || DONE_END.test(sentence))) {
      sawDoneAfter = true;
    }
  }
  return undefined;
}

function extractActionSentence(text: string): string | undefined {
  const sentences = splitSentences(text);
  for (let index = sentences.length - 1; index >= 0; index -= 1) {
    const sentence = sentences[index]!.trim();
    if (
      sentence &&
      ACTION_NEEDED.test(sentence) &&
      !WEAK_OFFER.test(sentence)
    ) {
      return clip(sentence, MAX_PENDING_CHARS);
    }
  }
  return undefined;
}

function isApprovalText(text: string): boolean {
  return APPROVAL.test(text);
}

function extractDone(text: string): string[] {
  const prose = text.replace(/```[\s\S]*?```/g, " ");
  const result: string[] = [];
  for (const raw of prose.split("\n")) {
    const line = raw.replace(/^\s*[-*]\s+/, "").replace(/\*\*/g, "").trim();
    if (!line) continue;
    // A single line often carries several sentences ("Done. Fixed it. Pushed
    // it."). Keep each completed sentence on its own so done items stay short
    // and do not swallow a later instruction.
    for (const sentence of splitSentences(line)) {
      const clean = sentence.trim();
      if (clean.length < 4 || clean.length > MAX_DONE_CHARS) continue;
      if (/^[#$]/.test(clean)) continue;
      if (DONE_START.test(clean) || DONE_END.test(clean)) {
        result.push(clip(clean, MAX_DONE_CHARS));
      }
      if (result.length >= 3) return unique(result).slice(0, 3);
    }
  }
  return unique(result).slice(0, 3);
}

const CONFIRMATION_QUESTION =
  /(?:\b(?:right|correct)\s*\?$)|^(?:is|are|does|do|did|will|would|can|could|has|have|should)\b[^?]*\?$/i;
const CAVEAT_CUE =
  /\b(?:not|only|remaining|limit|caveat|risk|weak|miss(?:es|ing)?|deploy(?:ed)?|build|push(?:ed)?|uncommitted|untested|fixture|coverage|still)\b/i;
const OPEN_CUE =
  /\b(?:never|missing|gap|unresolved|still|left|not yet|remaining|todo|open)\b/i;

function cueSentences(text: string, cue: RegExp, max: number): string[] {
  const result: string[] = [];
  for (const sentence of splitSentences(text)) {
    const clean = sentence.replace(/\s+/g, " ").trim();
    if (clean.length < 12 || clean.length > 240) continue;
    if (/\?\s*$/.test(clean)) continue;
    if (!cue.test(clean)) continue;
    result.push(clip(clean, 160));
    if (result.length >= max) break;
  }
  return unique(result);
}

function completedCommands(messages: Message[]): string[] {
  const commands: string[] = [];
  for (const message of messages) {
    if (message.role !== "assistant") continue;
    for (const part of message.parts) {
      if (part.type === "shell") {
        if (part.status !== "completed") continue;
        if (typeof part.exit === "number" && part.exit !== 0) continue;
        const command = part.command.replace(/\s+/g, " ").trim();
        if (!command || INTERNAL_RUNNING.test(command)) continue;
        commands.push(clip(command, 100));
        continue;
      }
      // OpenCode reports shell calls as tool parts named "shell"/"bash".
      if (
        part.type === "tool" &&
        (part.name === "shell" || part.name === "bash") &&
        part.status === "completed"
      ) {
        const input = part.input as { command?: unknown } | undefined;
        const command =
          typeof input?.command === "string"
            ? input.command.replace(/\s+/g, " ").trim()
            : "";
        if (!command || INTERNAL_RUNNING.test(command)) continue;
        commands.push(clip(command, 100));
      }
    }
  }
  return unique(commands).slice(-2);
}

function userIntent(messages: Message[]): {
  context: Pick<MomentContext, "userQuestions" | "userPattern">;
  questionCount: number;
  recentCount: number;
} {
  const userTexts = messages
    .filter((message) => message.role === "user")
    .map((message) => messageText(message))
    .filter(Boolean);
  const recent = userTexts.slice(-4);
  const questions = unique(
    recent
      .slice(-3)
      .flatMap((text) => splitSentences(text))
      .filter((sentence) => /\?\s*$/.test(sentence.trim()))
      .map((sentence) => clip(sentence.replace(/\s+/g, " ").trim(), 160))
      .filter(Boolean),
  ).slice(-3);
  const questionCount = recent.filter((text) => /\?/.test(text)).length;
  return {
    context: {
      ...(questions.length > 0 ? { userQuestions: questions } : {}),
      ...(recent.length > 0
        ? {
            userPattern: `${questionCount} of the last ${recent.length} user message${recent.length === 1 ? "" : "s"} contained a question.`,
          }
        : {}),
    },
    questionCount,
    recentCount: recent.length,
  };
}

function confirmationContext(
  lastUser: string,
  lastAssistantText: string,
  messages: Message[],
  enabled: boolean,
): Pick<
  MomentContext,
  "stance" | "claims" | "caveats" | "openQuestions" | "justCompleted"
> {
  if (!enabled) return {};
  const stance =
    CONFIRMATION_QUESTION.test(lastUser.trim()) &&
    /^(?:yes|no|yep|nope|not yet|correct|exactly)\b/i.test(lastAssistantText.trim())
      ? ("confirmation" as const)
      : undefined;
  const claims = stance
    ? [clip(splitSentences(lastAssistantText)[0] ?? "", 160)].filter(Boolean)
    : [];
  const caveats = stance
    ? cueSentences(lastAssistantText, CAVEAT_CUE, 3)
    : [];
  const openQuestions: string[] = [];
  let scanned = 0;
  for (const message of [...messages].reverse()) {
    if (message.role !== "assistant") continue;
    const text = messageText(message);
    if (!text) continue;
    openQuestions.push(...cueSentences(text, OPEN_CUE, 3));
    scanned += 1;
    if (scanned >= 2 || openQuestions.length >= 3) break;
  }
  const justCompleted = completedCommands(messages);
  return {
    ...(stance ? { stance } : {}),
    ...(claims.length > 0 ? { claims } : {}),
    ...(caveats.length > 0 ? { caveats } : {}),
    ...(openQuestions.length > 0
      ? { openQuestions: unique(openQuestions).slice(0, 3) }
      : {}),
    ...(justCompleted.length > 0 ? { justCompleted } : {}),
  };
}

function extractConstraints(texts: string[]): string[] {
  const sentences = texts.flatMap((text) =>
    text.split("\n").flatMap((line) => splitSentences(line)),
  );
  const result: string[] = [];
  for (const sentence of sentences) {
    const clean = sentence.replace(/\s+/g, " ").trim();
    if (!clean || clean.length > MAX_CONSTRAINT_CHARS) continue;
    if (CONSTRAINT_WORD.test(clean)) {
      result.push(clean);
    }
    if (result.length >= 3) break;
  }
  return unique(result).slice(0, 3);
}

function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[.!?])\s+/)
    .map((sentence) => sentence.trim())
    .filter(Boolean);
}

function headTail(text: string): string {
  const clean = text.replace(/\s+/g, " ").trim();
  const max = MAX_MOMENT_HEAD_CHARS + MAX_MOMENT_TAIL_CHARS;
  if (clean.length <= max) return clean;
  const head = cutWords(clean.slice(0, MAX_MOMENT_HEAD_CHARS), "end");
  const tail = cutWords(clean.slice(-MAX_MOMENT_TAIL_CHARS), "start");
  return `${head}…${tail}`;
}

function cutWords(value: string, side: "start" | "end"): string {
  if (side === "end") {
    const space = value.lastIndexOf(" ");
    return space > 0 ? value.slice(0, space).trim() : value.trim();
  }
  const space = value.indexOf(" ");
  return space >= 0 ? value.slice(space + 1).trim() : value.trim();
}

function parseRoles(raw: string): RoleTexts {
  const parsed = parseJsonValue(raw);
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return { answer: "", opposite: "", next: "", verify: "", extend: "", ask: "" };
  }
  const record = parsed as Record<string, unknown>;
  const text = (key: keyof RoleTexts): string =>
    typeof record[key] === "string" ? cleanSuggestion(record[key] as string) : "";
  return {
    answer: text("answer"),
    opposite: text("opposite"),
    next: text("next"),
    verify: text("verify"),
    extend: text("extend"),
    ask: text("ask"),
  };
}

function buildRoleOptions(
  roles: RoleTexts,
  moment: ReplyMoment,
  grounding: string,
  lint: LintContext = {},
  limits: LintLimits = ROLE_LIMITS,
): {
  options: ReplyOption[];
  rejected: ReplyRejected[];
  confidence: ReplyConfidence;
} {
  // The first three roles are the G2's first page. The ask is the user's
  // likely next message, so it sits ahead of the plan steps instead of last.
  const candidates: Array<{ role: ReplyRole; text: string }> = [
    { role: "answer", text: roles.answer },
    { role: "opposite", text: roles.opposite },
    { role: "ask", text: roles.ask },
    { role: "next", text: roles.next },
    { role: "verify", text: roles.verify },
    { role: "extend", text: roles.extend },
  ];
  const rejected: ReplyRejected[] = [];
  const accepted: Array<{ role: ReplyRole; text: string }> = [];

  for (const candidate of candidates) {
    // An empty field is the model declining that role, not a rejected try.
    if (!candidate.text.trim()) continue;
    const reason = lintSuggestion(
      candidate.role,
      candidate.text,
      moment,
      grounding,
      lint,
      limits,
    );
    if (reason) {
      rejected.push({ ...candidate, reason });
      continue;
    }
    // Questions are distinct by form, so they only count as duplicates when
    // they are nearly the same sentence. Other roles differ by intent.
    const threshold = candidate.role === "ask" ? 0.85 : 0.6;
    const repeatedQuestion =
      candidate.role === "ask" &&
      moment.pending !== undefined &&
      overlapRatio(moment.pending, candidate.text) >= 0.8;
    if (
      repeatedQuestion ||
      (candidate.role === "next" &&
        accepted.some(
          (item) =>
            item.role === "answer" &&
            objectContainment(item.text, candidate.text) >= 0.8,
        )) ||
      accepted.some(
        (item) => overlapRatio(item.text, candidate.text) >= threshold,
      )
    ) {
      rejected.push({ ...candidate, reason: "duplicate" });
      continue;
    }
    accepted.push(candidate);
  }

  if (accepted.length === 0) {
    return { options: [], rejected, confidence: "low" };
  }
  const options = accepted.map((item) => ({
    id: `model-${item.role}`,
    label:
      item.role === "opposite"
        ? `Alt: ${truncateLabel(item.text)}`
        : item.role === "ask"
          ? `Ask: ${truncateLabel(item.text)}`
          : item.role === "next"
            ? `Next: ${truncateLabel(item.text)}`
            : item.role === "verify"
              ? `Check: ${truncateLabel(item.text)}`
              : item.role === "extend"
                ? `More: ${truncateLabel(item.text)}`
                : truncateLabel(item.text),
    text: item.text,
    source: "model" as const,
    action: "send" as const,
    role: item.role,
  }));
  return {
    options,
    rejected,
    confidence:
      accepted.length >= 4 ? "high" : accepted.length === 3 ? "medium" : "low",
  };
}

function lintSuggestion(
  role: ReplyRole,
  raw: string,
  moment: ReplyMoment,
  grounding: string,
  lint: LintContext = {},
  limits: LintLimits = ROLE_LIMITS,
): string | undefined {
  const text = raw.trim();
  if (!text) return role === "ask" ? undefined : "empty";
  const words = text.split(/\s+/).filter(Boolean).length;
  if (words < limits.minWords || words > limits.maxWords) {
    return "length";
  }
  if (text.length > limits.maxChars) return "too long";
  if (META_TEXT.test(text)) return "meta";
  if (UNSAFE_TEXT.test(text) || UNSAFE_TEXT_ALT.test(text)) return "unsafe";
  if (violatesConstraints(text, moment.constraints)) return "constraint";
  // Only a direct response can redo finished work. A next, verify, extend, or
  // ask move is forward-looking by definition. Answering the pending decision
  // is never stale: the agent has not done it yet.
  const answersPending =
    moment.pending !== undefined && sharesToken(text, moment.pending);
  if (
    (role === "answer" || role === "opposite") &&
    !answersPending &&
    isStale(text, moment.done)
  ) {
    return "stale";
  }
  if (role === "ask" && !/\?\s*$/.test(text)) return "not a question";
  if (
    (role === "answer" || role === "opposite") &&
    /\?\s*$/.test(text)
  ) {
    return "not a statement";
  }
  if (META_ACT.test(text)) return "meta";
  // An approval can be accepted with "Go ahead"; a finished turn cannot be
  // closed with a message.
  const accepting =
    moment.state === "reply" &&
    moment.kind === "approval" &&
    role === "answer" &&
    /^(?:go ahead|do it|proceed|approved|yes|lgtm|ship it)\b/i.test(text);
  if (GENERIC.test(text) && !accepting) return "generic";
  // A failure needs a route out; "Got it, no changes made." closes the
  // conversation without giving the user anything to send next.
  const noRoute =
    /\b(?:got it|understood|no changes? (?:made|needed)|that'?s all|nothing else|done for now)\b/i;
  if (
    moment.state === "reply" &&
    moment.kind === "failure" &&
    (role === "answer" || role === "opposite") &&
    noRoute.test(text)
  ) {
    return "no route";
  }
  const closer =
    /^(?:done|that'?s all(?: for now)?|nothing else(?: for now)?|done for now|no changes? (?:made|needed)|thanks[,!.]? (?:looks good|that'?s all)|looks good[,!.]? thanks)[.!]*$/i;
  if ((role === "answer" || role === "opposite") && closer.test(text)) {
    return "closer";
  }
  if (
    moment.state === "reply" &&
    moment.kind === "failure" &&
    role === "opposite" &&
    /^(?:verify|check|confirm|rerun|re-run|test)\b/i.test(text)
  ) {
    return "not a route";
  }
  if (
    moment.state === "reply" &&
    moment.kind === "failure" &&
    role === "opposite"
  ) {
    const decline =
      /^(?:leave|keep|do nothing|don'?t|do not|skip|report|accept|ignore)\b/i.test(
        text,
      );
    const repair =
      /\b(?:change|fix|update|make|give|delete|add|remove|rename|filter|set|use|replace|rewrite|patch|apply|revert|implement)\b/i.test(
        text,
      );
    if (decline && !repair) return "not a repair";
  }
  const restatesDiagnosis =
    moment.state === "reply" &&
    moment.kind === "challenge" &&
    role === "answer" &&
    /^(?:the|this|that)\b[^.]*\b(?:is|are|was|were|remounts?|refetches?|causes?)\b/i.test(
      text,
    ) &&
    !/\b(?:right|fix|check|look|address|act|proceed|go ahead)\b/i.test(text);
  if (restatesDiagnosis) return "restates diagnosis";
  if (
    moment.state === "wait" &&
    role === "opposite" &&
    !/^(stop|hold|cancel|wait|don'?t|do not|abort)\b/i.test(text)
  ) {
    return "not an interrupt";
  }
  if (role === "ask") {
    const anchored =
      (moment.pending !== undefined &&
        sharesToken(text, moment.pending)) ||
      sharesContentToken(text, lint.task ?? grounding) ||
      (lint.running !== undefined && sharesToken(text, lint.running));
    if (!anchored) return "off-topic";
    if (
      lint.running &&
      !sharesToken(text, lint.running) &&
      !sharesContentToken(text, lint.task ?? lint.running)
    ) {
      return "off-topic";
    }
  }
  const invented = inventedEntity(text, grounding);
  if (invented) return `ungrounded: ${invented}`;
  return undefined;
}

function violatesConstraints(
  text: string,
  constraints: string[],
): boolean {
  const tokens = tokenSet(text);
  const negative = constraints.filter((constraint) =>
    /\b(do not|don't|never|without|must not|should not)\b/i.test(constraint),
  );
  for (const constraint of negative) {
    const constraintTokens = tokenSet(constraint);
    if (constraintTokens.size === 0) continue;
    const verbMatch = constraint.match(
      /\b(?:do not|don't|never|must not|should not)\s+([a-z0-9._/-]+)/i,
    );
    const forbiddenVerb = verbMatch?.[1]?.toLowerCase();
    if (
      forbiddenVerb &&
      constraintTokens.has(forbiddenVerb) &&
      !tokens.has(forbiddenVerb)
    ) {
      continue;
    }
    let overlap = 0;
    for (const token of constraintTokens) {
      if (tokens.has(token)) overlap += 1;
    }
    // "Do not change the API" must be violated by the API, not by the word
    // "change" in an unrelated phrase.
    const needed = constraintTokens.size === 1 ? 1 : 2;
    if (overlap >= needed) return true;
  }
  return false;
}

function isStale(text: string, done: string[]): boolean {
  if (done.length === 0) return false;
  const action =
    /^(build|merge|commit|verify|confirm|proceed|create|run|ship|check|install|update|deploy|fix|start|continue|work)\b/i;
  if (!action.test(text)) return false;
  const tokens = tokenSet(text);
  return done.some((item) => {
    const doneTokens = tokenSet(item);
    if (doneTokens.size === 0) return false;
    let overlap = 0;
    for (const token of doneTokens) {
      if (tokens.has(token)) overlap += 1;
    }
    return overlap / Math.min(tokens.size, doneTokens.size) >= 0.5;
  });
}

/**
 * A suggestion may introduce ordinary words, but every concrete entity it
 * names - a version, PR number, path, filename, or backticked token - must
 * come from the moment. Returns the first invented entity, if any.
 */
function inventedEntity(text: string, grounding: string): string | undefined {
  const haystack = grounding.toLowerCase();
  const sourceTokens = tokenSet(grounding);
  for (const raw of text.split(/\s+/)) {
    const token = raw.replace(/^[("'`\[]+|[)"'`\].,;:!?]+$/g, "");
    if (!token) continue;
    const concrete =
      /\d/.test(token) ||
      token.includes("/") ||
      /\.[a-z]{2,5}$/i.test(token) ||
      /^`[^`]+`$/.test(token);
    if (!concrete) continue;
    const normalized = token.toLowerCase().replace(/^`|`$/g, "");
    if (haystack.includes(normalized)) continue;
    if (sourceTokens.has(normalized)) continue;
    return token;
  }
  return undefined;
}

function extractNumbers(text: string): string {
  return (text.match(/\b\d+(?:\.\d+)*\b/g) ?? []).join(" ");
}

function extractTicks(text: string): string {
  return (text.match(/`([^`]+)`/g) ?? []).join(" ");
}

function tokenSet(text: string): Set<string> {
  const tokens = text
    .toLowerCase()
    .replace(/[^a-z0-9._/-]+/g, " ")
    .split(/\s+/)
    .map((token) => token.replace(/^[._/-]+|[._/-]+$/g, ""))
    .filter(
      (token) =>
        (token.length >= 3 || /\d/.test(token)) && !STOPWORDS.has(token),
    );
  return new Set(tokens);
}

function overlapRatio(left: string, right: string): number {
  const leftKey = comparisonKey(left);
  const rightKey = comparisonKey(right);
  if (!leftKey || !rightKey) return 0;
  if (leftKey === rightKey) return 1;
  const leftTokens = tokenSet(leftKey);
  const rightTokens = tokenSet(rightKey);
  if (leftTokens.size === 0 || rightTokens.size === 0) return 0;
  let overlap = 0;
  for (const token of leftTokens) {
    if (rightTokens.has(token)) overlap += 1;
  }
  // Jaccard, not overlap/min: a short reply that shares one common word with a
  // long one is not a duplicate.
  return overlap / (leftTokens.size + rightTokens.size - overlap);
}

const ACTION_SYNONYMS: Record<string, string> = {
  run: "run",
  retry: "run",
  rerun: "run",
  execute: "run",
  try: "run",
  launch: "run",
  start: "run",
  switch: "change",
  use: "change",
  change: "change",
  set: "change",
  update: "change",
  bump: "change",
  apply: "change",
  force: "change",
  check: "check",
  verify: "check",
  review: "check",
  inspect: "check",
  confirm: "check",
  merge: "merge",
  commit: "merge",
  push: "merge",
  publish: "merge",
  deploy: "merge",
  ship: "merge",
  stop: "stop",
  cancel: "stop",
  abort: "stop",
  halt: "stop",
  show: "show",
  open: "show",
  display: "show",
  add: "add",
  create: "add",
  write: "add",
  make: "add",
  revert: "revert",
  undo: "revert",
  rollback: "revert",
  fix: "fix",
  look: "look",
  work: "work",
};

function objectTokens(text: string): Set<string> {
  const tokens = tokenSet(comparisonKey(text));
  for (const token of tokens) {
    if (token in ACTION_SYNONYMS) tokens.delete(token);
  }
  return tokens;
}

/** How much of the shorter object the longer one covers, ignoring verbs. */
function objectContainment(left: string, right: string): number {
  const a = objectTokens(left);
  const b = objectTokens(right);
  if (a.size === 0 || b.size === 0) return 0;
  let shared = 0;
  for (const token of a) {
    if (b.has(token)) shared += 1;
  }
  return shared / Math.min(a.size, b.size);
}

/** True when the two texts share a noun, not just a work verb. */
function sharesContentToken(left: string, right: string): boolean {
  const a = tokenSet(left);
  const b = tokenSet(right);
  for (const token of a) {
    if (!(token in ACTION_SYNONYMS) && b.has(token)) return true;
  }
  return false;
}

function lintContext(context: MomentContext): LintContext {
  return {
    ...(context.running ? { running: context.running } : {}),
    task: `${context.userGoal} ${context.lastAssistantTail} ${(context.userQuestions ?? []).join(" ")}`.trim(),
  };
}

function sharesToken(left: string, right: string): boolean {
  const a = tokenSet(left);
  const b = tokenSet(right);
  for (const token of a) {
    if (b.has(token)) return true;
  }
  return false;
}

function comparisonKey(text: string): string {
  return text
    .toLowerCase()
    .replace(/\s+/g, " ")
    .replace(/[.!?]+$/g, "")
    .trim();
}

function hasChoiceCue(text: string): boolean {
  const prose = text
    .replace(/```[\s\S]*?```/g, " ")
    .replace(/https?:\/\/\S+/g, " ");
  if (/\?(?:\s|$)/.test(prose)) return true;
  return /^\s*(?:options?|choices?|choose|pick|select)\b/im.test(prose);
}

function parseChoices(text: string): string[] {
  const choices: string[] = [];
  for (const line of text.split("\n")) {
    const match = line.match(/^\s*(?:\d+[.)]|[-*])\s+(.+?)\s*$/);
    if (!match?.[1]) continue;
    const choice = match[1]
      .replace(/\*\*/g, "")
      .replace(/`/g, "")
      .replace(/\s+/g, " ")
      .trim();
    if (choice.length > 0 && choice.length <= 100) choices.push(choice);
  }
  return [...new Set(choices)];
}

function appearsInText(choice: string, text: string): boolean {
  const clean = comparisonKey(choice);
  if (!clean) return false;
  const haystack = text.toLowerCase().replace(/\s+/g, " ");
  const exact = new RegExp(
    `(^|[^a-z0-9])${escapeRegExp(clean)}([^a-z0-9]|$)`,
  );
  if (exact.test(haystack)) return true;
  const prefix = clean.slice(0, Math.min(24, clean.length));
  return prefix.length >= 6 && haystack.includes(prefix);
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function normalizeSuggestions(raw: string): string[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];

  let candidates: string[] = [];
  const parsed = parseJsonValue(trimmed);
  if (Array.isArray(parsed)) {
    candidates = parsed.filter(
      (item): item is string => typeof item === "string",
    );
  } else if (parsed && typeof parsed === "object") {
    const record = parsed as Record<string, unknown>;
    for (const key of ["choices", "replies", "options", "suggestions", "answers", "follow_ups"]) {
      const value = record[key];
      if (Array.isArray(value)) {
        candidates = value.filter(
          (item): item is string => typeof item === "string",
        );
        break;
      }
    }
  }
  if (candidates.length === 0) {
    candidates = trimmed
      .replace(/```(?:json)?/gi, "")
      .replace(/```/g, "")
      .split("\n");
  }

  return [
    ...new Set(
      candidates
        .map(cleanSuggestion)
        .filter(
          (item) =>
            item.length > 0 &&
            item.length <= 100 &&
            !item.toLowerCase().startsWith("here are"),
        ),
    ),
  ];
}

function cleanSuggestion(item: string): string {
  return item
    .replace(/^\s*(?:[-*]|\d+[.)])\s*/, "")
    .replace(/^["'`]+|["'`]+$/g, "")
    .replace(/\s+/g, " ")
    .trim();
}

function parseJsonValue(raw: string): unknown {
  const trimmed = raw.trim();
  const fenced = trimmed.match(/```(?:json)?\s*([\s\S]*?)```/i)?.[1]?.trim();
  const candidate = fenced ?? trimmed;
  try {
    return JSON.parse(candidate) as unknown;
  } catch {
    return undefined;
  }
}

function questionFromPrompt(
  prompt: QuestionPrompt | null | undefined,
): ReplyAuditQuestion | undefined {
  const first = prompt?.questions[0];
  return first ? replyAuditQuestion(first) : undefined;
}

/** The reply-audit shape of one pending question, choices included. */
export function replyAuditQuestion(
  question: PendingQuestion,
): ReplyAuditQuestion {
  return {
    text: question.text,
    choices: question.choices.map((choice) => {
      const description =
        choice.description ??
        (choice.text && choice.text !== choice.label ? choice.text : undefined);
      return {
        label: choice.label,
        ...(description ? { description } : {}),
      };
    }),
  };
}

function isSubstantiveRequest(text: string): boolean {
  return text.split(/\s+/).filter(Boolean).length >= MIN_GOAL_WORDS;
}

function compactRequest(text: string): string {
  let trimmed = text.trim();
  const isSubagent = /^You are a subagent spawned by another session\./i.test(
    trimmed,
  );
  if (isSubagent) {
    trimmed = trimmed.replace(
      /^You are a subagent spawned by another session\.\s*/i,
      "",
    );
  }
  const isWorkIn = /^Work in\s+\S+/i.test(trimmed);

  const scrubPaths = (value: string): string =>
    value.replace(
      /`?(?:~\/|\/(?:home|root|tmp|opt|var|usr)\/)[^\s`]+`?/g,
      "<path>",
    );

  if (!isSubagent && !isWorkIn) {
    return scrubPaths(trimmed).replace(/\s+/g, " ").trim();
  }

  let body = trimmed.replace(/^Work in\s+\S+\s*/i, "");
  body = scrubPaths(body);
  const lines = body
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line.length > 0)
    .filter((line) => !/^context\b/i.test(line) && !/^[-*]\s/.test(line));
  body = lines.slice(0, 2).join(" ");

  const sentences = splitSentences(body);
  const kept = sentences
    .map((sentence) => sentence.trim())
    .filter((sentence) => /[a-z]/i.test(sentence))
    .filter((sentence) => !/^<path>\.?$/i.test(sentence))
    .filter(
      (sentence) =>
        !/^(?:Do NOT|Only|Deliverable|Context|CONTEXT|Keep|md\b)/i.test(
          sentence,
        ),
    );
  body = kept.slice(0, 3).join(" ").replace(/\s+/g, " ").trim();
  return body || scrubPaths(trimmed);
}

function clip(text: string, max: number): string {
  const clean = text.replace(/\s+/g, " ").trim();
  if (clean.length <= max) return clean;
  const headBudget = Math.ceil(max * 0.6);
  const tailBudget = Math.max(0, max - headBudget - 1);
  const headRaw = clean.slice(0, headBudget);
  const tailRaw = tailBudget > 0 ? clean.slice(-tailBudget) : "";
  const headSpace = headRaw.lastIndexOf(" ");
  const head = headSpace > 0 ? headRaw.slice(0, headSpace) : headRaw;
  const tailSpace = tailRaw.indexOf(" ");
  const tail = tailSpace >= 0 ? tailRaw.slice(tailSpace + 1) : tailRaw;
  return `${head}…${tail}`;
}

function truncateLabel(text: string): string {
  return text.length > 60 ? `${text.slice(0, 59)}…` : text;
}

function unique(values: string[]): string[] {
  return [...new Set(values)];
}

function messageContent(payload: unknown): string {
  const content = (
    payload as {
      choices?: Array<{ message?: { content?: unknown } }>;
    }
  ).choices?.[0]?.message?.content;
  if (typeof content === "string") return content;
  if (Array.isArray(content)) {
    return content
      .map((part) =>
        part &&
        typeof part === "object" &&
        typeof (part as { text?: unknown }).text === "string"
          ? (part as { text: string }).text
          : "",
      )
      .join("");
  }
  return "";
}

function messageReasoning(payload: unknown): string {
  const message = (
    payload as {
      choices?: Array<{
        message?: { reasoning_content?: unknown; reasoning?: unknown };
      }>;
    }
  ).choices?.[0]?.message;
  if (typeof message?.reasoning_content === "string") {
    return message.reasoning_content;
  }
  return typeof message?.reasoning === "string" ? message.reasoning : "";
}

function messageFinishReason(payload: unknown): { finishReason?: string } {
  const finishReason = (
    payload as { choices?: Array<{ finish_reason?: unknown }> }
  ).choices?.[0]?.finish_reason;
  return typeof finishReason === "string" && finishReason.length > 0
    ? { finishReason }
    : {};
}

function trimSlash(value: string): string {
  return value.replace(/\/+$/, "");
}
