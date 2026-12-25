import { createHash } from "node:crypto";
import type {
  Attention,
  SendInput,
  SendResult,
} from "@amoshydra/oktoso-contracts";
import { badRequest, conflict } from "../domain/errors";
import { parseRelayCommand, relayRequestPrompt } from "../domain/relay-text";
import type { AttentionService } from "./attention-service";
import {
  formFieldsForSend,
  pickPendingAnswerForm,
} from "./form-answer";
import type { IdempotencyService } from "./idempotency";
import type { QuestionService } from "./question-service";
import type { SessionService } from "./session-service";

function requestHash(input: SendInput): string {
  return createHash("sha256")
    .update(
      JSON.stringify({
        text: input.text,
        attachments: input.attachments ?? [],
        answer: input.answer ?? null,
        answers: input.answers ?? null,
        delivery: input.delivery ?? null,
      }),
    )
    .digest("hex");
}

/**
 * Shared send path for the REST route and the MCP surface. It owns answer
 * validation and idempotency so both transports behave the same.
 */
export class SessionActions {
  constructor(
    private readonly sessions: SessionService,
    private readonly questions: QuestionService,
    private readonly idempotency: IdempotencyService,
    private readonly attention?: AttentionService,
  ) {}

  private async pendingAnswerForm(
    ref: string,
    forceRefresh: boolean,
  ): Promise<Attention | undefined> {
    if (!this.attention) return undefined;
    let page = await this.attention.list({ sessionRef: ref, type: "question" });
    let item = pickPendingAnswerForm(page.data, ref);
    if (item || !forceRefresh) return item;
    this.attention.invalidate();
    await this.attention.refresh();
    page = await this.attention.list({ sessionRef: ref, type: "question" });
    return pickPendingAnswerForm(page.data, ref);
  }

  private async expandRelay(ref: string, input: SendInput): Promise<SendInput> {
    const command = parseRelayCommand(input.text);
    if (!command) return input;
    if (input.answer || input.answers) {
      throw badRequest("A relay command cannot be combined with an answer");
    }
    if (input.attachments && input.attachments.length > 0) {
      throw badRequest("A relay command cannot include attachments");
    }
    let target;
    try {
      target = await this.sessions.get(command.targetRef);
    } catch {
      throw badRequest(`Relay target not found: ${command.targetRef}`);
    }
    if (target.readOnly) {
      throw badRequest("The relay target is read-only; choose a writable session");
    }
    const source = await this.sessions.get(ref);
    if (source.ref === target.ref) {
      throw badRequest("A session cannot relay to itself");
    }
    return {
      ...input,
      text: relayRequestPrompt(source, target, command.body),
    };
  }

  async send(
    ref: string,
    input: SendInput,
    idempotencyKey?: string,
    signal?: AbortSignal,
  ): Promise<SendResult> {
    const effectiveInput = await this.expandRelay(ref, input);
    if (typeof this.sessions.ensureWritable === "function") {
      await this.sessions.ensureWritable(ref);
    }
    const cacheKey = idempotencyKey ? `${ref}:${idempotencyKey}` : undefined;
    const hash = requestHash(effectiveInput);
    if (cacheKey) {
      const cached = await this.idempotency.get(cacheKey, hash);
      if (cached !== undefined) return cached as SendResult;
    }

    const answer = input.answer;
    const answers = input.answers;
    if (answer && answers) {
      throw badRequest("Use either answer or answers, not both");
    }
    if (answers) {
      const current = await this.questions.get(ref);
      if (!current) {
        throw conflict("This question is no longer pending", {
          reason: "question_resolved",
        });
      }
      if (
        answers.some(
          (item) =>
            item.messageId !== current.messageId ||
            item.revision !== current.revision,
        )
      ) {
        throw conflict("Question changed", {
          reason: "question_changed",
          current,
        });
      }
      const known = new Set(current.questions.map((question) => question.id));
      const seen = new Set<string>();
      for (const item of answers) {
        if (!known.has(item.questionId)) {
          throw conflict("Question changed", {
            reason: "question_changed",
            current,
          });
        }
        if (seen.has(item.questionId)) {
          throw badRequest("Duplicate question in answer batch");
        }
        seen.add(item.questionId);
      }
      const missing = current.questions.filter(
        (question) => !seen.has(question.id),
      );
      if (missing.length > 0) {
        throw conflict("Answer every question in this batch", {
          reason: "question_incomplete",
          current,
        });
      }
    } else if (answer) {
      const current = await this.questions.get(ref);
      if (!current) {
        throw conflict("This question is no longer pending", {
          reason: "question_resolved",
        });
      }
      const match = current.questions.find(
        (question) => question.id === answer.questionId,
      );
      if (
        !match ||
        current.messageId !== answer.messageId ||
        current.revision !== answer.revision
      ) {
        throw conflict("Question changed", {
          reason: "question_changed",
          current,
        });
      }
    }

    // A pending provider form only accepts its own reply action. Sending a
    // plain prompt while the form is open leaves it queued in the provider's
    // inbox and the form still pending, so an answer would silently disappear.
    const form =
      effectiveInput.delivery === "queue"
        ? undefined
        : await this.pendingAnswerForm(ref, Boolean(answer || answers));
    const fields =
      form && effectiveInput.delivery !== "queue"
        ? formFieldsForSend(form, effectiveInput)
        : undefined;

    // `answer` is hub-only metadata; ordinary providers receive the plain
    // message. A pending provider form receives its provider-native reply,
    // with the text mapped as the free-form answer when needed.
    const send = async (): Promise<SendResult> => {
      if (form && fields && this.attention) {
        await this.attention.act(form.id, "answer", { fields });
        return { accepted: true };
      }
      return this.sessions.sendMessage(
        ref,
        {
          text: effectiveInput.text,
          ...(effectiveInput.attachments
            ? { attachments: effectiveInput.attachments }
            : {}),
          ...(effectiveInput.delivery
            ? { delivery: effectiveInput.delivery }
            : {}),
        },
        signal,
      );
    };
    const result = cacheKey
      ? await this.idempotency.run(cacheKey, hash, send)
      : await send();
    this.questions.invalidate(ref);
    return result;
  }
}
