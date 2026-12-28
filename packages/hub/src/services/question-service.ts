import { createHash } from "node:crypto";
import type {
  AnswerChoice,
  AttentionPage,
  AttentionType,
  Message,
  PendingQuestionSummary,
  QuestionPrompt,
} from "@amoshydra/oktoso-contracts";
import type { SessionService } from "./session-service";
import { attentionQuestionPrompt } from "./native-question";
import { isDestructiveText, isSensitiveText } from "../lib/destructive";
import { findToolQuestions, type ToolQuestion } from "./tool-question";

export interface QuestionAttentionSource {
  list(query: {
    type?: AttentionType;
    sessionRef?: string;
  }): Promise<AttentionPage>;
}

export interface QuestionServiceOptions {
  ttlMs?: number;
  summaryTtlMs?: number;
  now?: () => number;
  /** Provider-native question forms; prose text is never parsed as a question. */
  attention?: QuestionAttentionSource;
}

interface CacheEntry {
  expiresAt: number;
  value: QuestionPrompt | null;
}

interface SummaryCacheEntry {
  expiresAt: number;
  value: PendingQuestionSummary | null;
}

const MAX_SUMMARY_REFS = 10;

function toolQuestionPrompt(
  latest: Message,
  tools: ToolQuestion[],
  sessionRef: string,
  now: number,
): QuestionPrompt {
  const revision = createHash("sha256")
    .update(
      `${latest.id}:${tools
        .map(
          (tool) =>
            `${tool.text}:${tool.choices
              .map((choice) => `${choice.label}:${choice.description ?? ""}`)
              .join("|")}`,
        )
        .join("~")}`,
    )
    .digest("hex")
    .slice(0, 12);
  return {
    sessionRef,
    messageId: latest.id,
    revision,
    askedAt: latest.createdAt,
    // One tool call can carry a batch; keep every question so the batch
    // screen can step through them instead of silently dropping the rest.
    questions: tools.map((tool, questionIndex) => {
      const risks = tool.choices.map((choice) => ({
        destructive: isDestructiveText(choice.label),
        sensitive: isSensitiveText(choice.label),
      }));
      const anyDestructive = risks.some((risk) => risk.destructive);
      const anySensitive = risks.some((risk) => risk.sensitive);
      const choices: AnswerChoice[] = tool.choices.map((choice, index) => ({
        id: `${latest.id}:tool:${questionIndex}:${index}`,
        label:
          choice.label.length > 80
            ? `${choice.label.slice(0, 79)}…`
            : choice.label,
        text: choice.label,
        ...(choice.description ? { description: choice.description } : {}),
        kind: "choice",
        source: "explicit",
        ...(risks[index]?.destructive
          ? { destructive: true, requiresConfirmation: true }
          : {}),
        ...(risks[index]?.sensitive ? { sensitive: true } : {}),
      }));
      return {
        id: `${latest.id}:tool:${questionIndex}`,
        text: tool.text,
        ...(tool.header && tool.header !== tool.text
          ? { context: tool.header }
          : {}),
        kind: choices.length > 0 ? "choice" : "freeform",
        choices,
        allowsFreeText: true,
        allowsVoice: false,
        multiSelect: false,
        risk: anyDestructive
          ? "destructive"
          : anySensitive
            ? "sensitive"
            : "normal",
        confidence: "high" as const,
        source: "explicit" as const,
      };
    }),
    generatedAt: now,
  };
}

function summarize(prompt: QuestionPrompt): PendingQuestionSummary {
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

export class QuestionService {
  private readonly cache = new Map<string, CacheEntry>();
  private readonly summaryCache = new Map<string, SummaryCacheEntry>();
  private readonly ttlMs: number;
  private readonly summaryTtlMs: number;
  private readonly now: () => number;
  private readonly attention?: QuestionAttentionSource;

  constructor(
    private readonly sessions: SessionService,
    options: QuestionServiceOptions = {},
  ) {
    this.ttlMs = options.ttlMs ?? 30_000;
    this.summaryTtlMs = options.summaryTtlMs ?? 15_000;
    this.now = options.now ?? Date.now;
    this.attention = options.attention;
  }

  async get(ref: string): Promise<QuestionPrompt | null> {
    // A provider-native question form is authoritative and needs no
    // transcript scan: its fields, choices, and attention id are explicit.
    if (this.attention) {
      const attentionPage = await this.attention.list({
        sessionRef: ref,
        type: "question",
      });
      for (const item of attentionPage.data) {
        const prompt = attentionQuestionPrompt(item, this.now());
        if (!prompt) continue;
        const key = `${ref}:attention:${prompt.messageId}:${prompt.revision}`;
        const cached = this.cache.get(key);
        if (cached && cached.expiresAt > this.now()) {
          this.rememberSummary(ref, cached.value);
          return cached.value;
        }
        this.cache.set(key, {
          value: prompt,
          expiresAt: this.now() + this.ttlMs,
        });
        this.trimCache();
        this.rememberSummary(ref, prompt);
        return prompt;
      }
    }

    const page = await this.sessions.messages(ref, {
      limit: 6,
      order: "desc",
    });
    const latest = page.data[0];
    if (!latest) {
      this.rememberSummary(ref, null);
      return null;
    }

    const match = findToolQuestions(page.data);
    if (!match) {
      this.rememberSummary(ref, null);
      return null;
    }
    const toolValue = toolQuestionPrompt(
      match.message,
      match.questions,
      ref,
      this.now(),
    );
    const key = `${ref}:tool:${toolValue.messageId}:${toolValue.revision}`;
    const cached = this.cache.get(key);
    if (cached && cached.expiresAt > this.now()) {
      this.rememberSummary(ref, cached.value);
      return cached.value;
    }
    this.cache.set(key, {
      value: toolValue,
      expiresAt: this.now() + this.ttlMs,
    });
    this.trimCache();
    this.rememberSummary(ref, toolValue);
    return toolValue;
  }

  private trimCache(): void {
    if (this.cache.size > 100) {
      const oldest = this.cache.keys().next().value;
      if (oldest) this.cache.delete(oldest);
    }
  }

  /**
   * Cheap discovery for the glass home and inbox. Results are cached briefly
   * and provider failures are reported separately so callers do not treat an
   * outage as a resolved question.
   */
  async summaries(refs: string[]): Promise<{
    data: PendingQuestionSummary[];
    failed: string[];
  }> {
    const unique = [...new Set(refs.map((ref) => ref.trim()).filter(Boolean))];
    const limited = unique.slice(0, MAX_SUMMARY_REFS);
    const failed: string[] = [];
    const results = await Promise.all(
      limited.map(async (ref) => {
        const cached = this.summaryCache.get(ref);
        if (cached && cached.expiresAt > this.now()) return cached.value;
        try {
          const prompt = await this.get(ref);
          return prompt ? summarize(prompt) : null;
        } catch {
          failed.push(ref);
          return null;
        }
      }),
    );
    return {
      data: results.filter(
        (item): item is PendingQuestionSummary => item !== null,
      ),
      failed,
    };
  }

  clear(): void {
    this.cache.clear();
    this.summaryCache.clear();
  }

  invalidate(ref?: string): void {
    if (ref) {
      this.summaryCache.delete(ref);
      return;
    }
    this.summaryCache.clear();
  }

  private rememberSummary(
    ref: string,
    prompt: QuestionPrompt | null,
  ): void {
    this.summaryCache.set(ref, {
      value: prompt ? summarize(prompt) : null,
      expiresAt: this.now() + this.summaryTtlMs,
    });
    if (this.summaryCache.size > 100) {
      const oldest = this.summaryCache.keys().next().value;
      if (oldest) this.summaryCache.delete(oldest);
    }
  }
}
