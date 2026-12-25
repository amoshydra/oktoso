import { describe, expect, it } from "vitest";
import type {
  AnswerChoice,
  AssistantView,
  PendingQuestion,
  QuestionPrompt,
} from "@amoshydra/oktoso-contracts";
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
  choiceReviewText,
  composeBatchAnswer,
  firstMissingBatchAnswer,
  isFreeAnswerSentinel,
  questionOverflows,
  questionReaderText,
  questionSummaryOverflows,
  textOverflows,
  replyModelConfigured,
  suggestionQuestionId,
} from "./answer-model";

function choice(
  id: string,
  text: string,
  kind: "choice" | "boolean" = "choice",
): AnswerChoice {
  return { id, label: text, text, kind, source: "explicit" };
}

function question(
  overrides: Partial<PendingQuestion> = {},
): PendingQuestion {
  return {
    id: "msg_1:q0",
    text: "Should I squash the commits?",
    kind: "boolean",
    choices: [choice("c0", "Yes", "boolean"), choice("c1", "No", "boolean")],
    allowsFreeText: true,
    allowsVoice: false,
    multiSelect: false,
    risk: "normal",
    confidence: "high",
    source: "heuristic",
    ...overrides,
  };
}

function prompt(
  overrides: Partial<QuestionPrompt> = {},
): QuestionPrompt {
  return {
    sessionRef: "provider:session",
    messageId: "msg_1",
    revision: "msg_1:abc123",
    askedAt: 1,
    questions: [question()],
    generatedAt: 2,
    ...overrides,
  };
}

function labels(rows: ReturnType<typeof buildAnswerRows>): string[] {
  return rows.map((row) => row.label);
}

describe("G2 answer model", () => {
  it("renders choices without a glass Type row", () => {
    expect(labels(buildAnswerRows(question(), prompt()))).toEqual([
      "1 Yes",
      "2 No",
    ]);
  });

  it("never renders a Type row, whether or not free text is allowed", () => {
    for (const allowsFreeText of [true, false]) {
      const rows = buildAnswerRows(
        question({ allowsFreeText }),
        prompt(),
      );
      expect(labels(rows).some((label) => /Type/.test(label))).toBe(false);
    }
  });

  it("keeps the normal glass answer rows for a provider-native form", () => {
    expect(
      labels(buildAnswerRows(question(), prompt({ attentionID: "attention-1" }))),
    ).toEqual(["1 Yes", "2 No"]);
  });

  it("offers the glass batch path", () => {
    const promptWithTwo = prompt({
      questions: [question(), question({ id: "msg_1:q1" })],
    });
    expect(
      labels(
        buildAnswerRows(promptWithTwo.questions[0]!, promptWithTwo),
      ),
    ).toEqual(["› Answer 2 questions"]);
    expect(buildAnswerSummary(promptWithTwo.questions[0]!, promptWithTwo)).toContain(
      "+1 more",
    );
  });

  it("detects free-answer sentinel choices regardless of case", () => {
    for (const label of [
      "Other",
      "other",
      "Type your own",
      "Something else",
      "Custom",
      "Other…",
    ]) {
      expect(isFreeAnswerSentinel(choice("c", label))).toBe(true);
    }
    for (const label of [
      "Yes",
      "Another branch",
      "Others welcome",
      "Customize",
      "Other database",
    ]) {
      expect(isFreeAnswerSentinel(choice("c", label))).toBe(false);
    }
  });

  it("maps a sentinel away from the glass without a literal choice", () => {
    const rows = buildAnswerRows(
      question({
        kind: "choice",
        choices: [choice("c0", "Use the mirror"), choice("c1", "Other")],
      }),
      prompt(),
    );
    expect(labels(rows)).toEqual(["1 Use the mirror"]);
    expect(
      rows.some((row) => row.kind === "choice" && row.choice.id === "c1"),
    ).toBe(false);
    expect(
      rows.some((row) => row.label.toLowerCase() === "other"),
    ).toBe(false);
  });

  it("treats a sentinel-only question as free-form", () => {
    const rows = buildAnswerRows(
      question({
        kind: "freeform",
        choices: [choice("c0", "Other")],
      }),
      prompt(),
      { voice: true, suggested: true },
    );
    // No real choice sits under the first tap, so voice may lead.
    expect(labels(rows)).toEqual([
      "› Speak answer",
      "› Suggested answers",
    ]);
  });

  it("never puts voice before a real choice", () => {
    const rows = buildAnswerRows(question(), prompt(), {
      voice: true,
      suggested: true,
      failure: true,
    });
    expect(labels(rows)).toEqual([
      "1 Yes",
      "2 No",
      "› Speak answer",
      "› Suggested answers",
      "› Failure",
    ]);
    expect(rows[0]?.kind).toBe("choice");
  });

  it("places voice and suggestions in the free-form order", () => {
    const rows = buildAnswerRows(
      question({ kind: "freeform", choices: [] }),
      prompt(),
      { voice: true, suggested: true },
    );
    expect(labels(rows)).toEqual([
      "› Speak answer",
      "› Suggested answers",
    ]);
  });

  it("keeps the batch failure reachable", () => {
    const promptWithTwo = prompt({
      questions: [question(), question({ id: "msg_1:q1" })],
    });
    expect(
      labels(
        buildAnswerRows(promptWithTwo.questions[0]!, promptWithTwo, {
          failure: true,
        }),
      ),
    ).toEqual([
      "› Answer 2 questions",
      "› Failure",
    ]);
  });

  it("builds one batch question with numbered choices and escapes", () => {
    const rows = buildBatchQuestionRows(question(), { voice: true });
    expect(labels(rows)).toEqual([
      "1 Yes",
      "2 No",
      "› Speak answer",
      "› Back",
    ]);
    expect(rows[0]?.kind).toBe("choice");
    expect(rows.filter((row) => row.kind === "action").map((row) => row.action)).toEqual([
      "voice",
      "back",
    ]);
  });

  it("drops a batch sentinel and leaves typing to the phone", () => {
    const rows = buildBatchQuestionRows(
      question({
        kind: "choice",
        allowsFreeText: false,
        choices: [choice("c0", "Use the mirror"), choice("c1", "Other")],
      }),
    );
    expect(labels(rows)).toEqual(["1 Use the mirror", "› Back"]);
    expect(
      rows.some((row) => row.kind === "choice" && row.choice.id === "c1"),
    ).toBe(false);
  });

  it("keeps only Back when no glass batch method applies", () => {
    expect(
      labels(
        buildBatchQuestionRows(question({ allowsFreeText: false })),
      ),
    ).toEqual(["1 Yes", "2 No", "› Back"]);
  });

  it("adds Suggested answers before Back", () => {
    const rows = buildBatchQuestionRows(question(), {
      voice: true,
      suggested: true,
    });
    expect(labels(rows)).toEqual([
      "1 Yes",
      "2 No",
      "› Speak answer",
      "› Suggested answers",
      "› Back",
    ]);
    expect(
      rows
        .filter((row) => row.kind === "action")
        .map((row) => row.action),
    ).toEqual(["voice", "suggested", "back"]);
  });

  it("targets no question for a single answer and the id for a batch", () => {
    expect(suggestionQuestionId(undefined)).toBeUndefined();
    expect(suggestionQuestionId({ kind: "answer" })).toBeUndefined();
    expect(
      suggestionQuestionId({ kind: "batch", questionId: "msg_1:q1" }),
    ).toBe("msg_1:q1");
  });

  it("numbers a batch review and offers Send all and Back", () => {
    const rows = buildBatchReviewRows([
      { text: "Yes" },
      { text: "Postgres" },
    ]);
    expect(labels(rows)).toEqual([
      "1 Yes",
      "2 Postgres",
      "› Send all",
      "› Back",
    ]);
    expect(rows[1]).toEqual({
      kind: "answer",
      label: "2 Postgres",
      questionIndex: 1,
    });
  });

  it("shows an unanswered batch review row instead of an empty row", () => {
    expect(labels(buildBatchReviewRows([{ text: " " }]))[0]).toBe(
      "1 No answer yet",
    );
  });

  it("advances a batch and lands on review after the last question", () => {
    expect(batchStepAfter(0, 3)).toEqual({ screen: "batch", index: 1 });
    expect(batchStepAfter(1, 3)).toEqual({ screen: "batch", index: 2 });
    expect(batchStepAfter(2, 3)).toEqual({ screen: "batch-review" });
    expect(batchStepAfter(0, 1)).toEqual({ screen: "batch-review" });
  });

  it("finds the first unanswered batch question", () => {
    expect(
      firstMissingBatchAnswer([
        { text: "Yes", choice: choice("c0", "Yes", "boolean") },
        { text: "" },
        { text: "Postgres" },
      ]),
    ).toBe(1);
    expect(
      firstMissingBatchAnswer([{ text: "Yes" }, { text: "Postgres" }]),
    ).toBeUndefined();
    expect(firstMissingBatchAnswer([])).toBeUndefined();
  });

  it("builds batch metadata and a numbered message", () => {
    const promptWithTwo = prompt({
      questions: [
        question(),
        question({
          id: "msg_1:q1",
          text: "Which database?",
          kind: "freeform",
          choices: [],
        }),
      ],
    });
    const drafts = [
      {
        questionId: "msg_1:q0",
        text: "Yes",
        choice: choice("c0", "Yes", "boolean"),
      },
      { questionId: "msg_1:q1", text: "Postgres" },
    ];
    expect(composeBatchAnswer(drafts)).toBe("1. Yes\n2. Postgres");
    expect(buildBatchAnswerMetadata(promptWithTwo, drafts)).toEqual([
      {
        questionId: "msg_1:q0",
        messageId: "msg_1",
        revision: "msg_1:abc123",
        choiceId: "c0",
        source: "boolean",
      },
      {
        questionId: "msg_1:q1",
        messageId: "msg_1",
        revision: "msg_1:abc123",
        source: "text",
      },
    ]);
  });

  it("keeps the question and context within two lines", () => {
    const summary = buildAnswerSummary(
      question({
        text: "Which branch should I target for the release?",
        context: "The migration will drop legacy_users.",
      }),
    );
    expect(summary.split("\n")).toHaveLength(2);
    expect(summary).toContain("Which branch");
    expect(summary).toContain("migration");
  });

  it("treats a long reply suggestion as review-worthy", () => {
    expect(textOverflows("Wait one more day.")).toBe(false);
    expect(
      textOverflows(
        "Roll the migration out to the cookie path in staging, confirm the pairing redirect still works, then promote it to production after the checks pass and the digest is verified.",
      ),
    ).toBe(true);
    expect(textOverflows("")).toBe(false);
  });

  it("builds answer metadata for a choice", () => {
    expect(
      buildAnswerMetadata(prompt(), choice("c0", "Yes", "boolean")),
    ).toEqual({
      questionId: "msg_1:q0",
      messageId: "msg_1",
      revision: "msg_1:abc123",
      choiceId: "c0",
      source: "boolean",
    });
  });

  it("marks a free-form answer as text", () => {
    expect(buildAnswerMetadata(prompt())?.source).toBe("text");
  });

  it("hides suggestions when the reply model is unavailable", () => {
    const replyView = (
      overrides: Partial<AssistantView["reply"]> = {},
    ) => ({
      enabled: true,
      baseUrl: "http://model.test/v1",
      model: "small",
      timeoutMs: 1_000,
      hasApiKey: false,
      disableThinking: true,
      ...overrides,
    });
    const view = (
      overrides: Partial<AssistantView["reply"]> = {},
      g2Overrides?: Partial<AssistantView["reply"]>,
    ) =>
      ({
        reply: replyView(overrides),
        ...(g2Overrides ? { g2Reply: replyView(g2Overrides) } : {}),
        transcription: {
          enabled: false,
          baseUrl: "",
          model: "",
          language: "",
          timeoutMs: 1_000,
          hasApiKey: false,
        },
        speech: {
          enabled: false,
          baseUrl: "",
          model: "kokoro",
          voice: "af_heart",
          provider: "kokoro-stream",
          format: "mp3",
          speed: 1,
          timeoutMs: 90_000,
          summarize: true,
          alwaysSummarize: false,
          instruct: "",
          languageVoices: { zh: "", ja: "" },
          capabilities: {
            voiceInstruct: false,
            voiceGender: false,
            languageVoices: false,
            streaming: false,
          },
          hasApiKey: false,
          formatter: {
            enabled: true,
            baseUrl: "http://model.test/v1",
            model: "small",
            timeoutMs: 1_000,
            hasApiKey: false,
            disableThinking: true,
          },
        },
      }) satisfies AssistantView;

    expect(replyModelConfigured(view())).toBe(true);
    expect(replyModelConfigured(view({ enabled: false }))).toBe(false);
    expect(replyModelConfigured(view({ baseUrl: " " }))).toBe(false);
    expect(replyModelConfigured(view({ model: "" }))).toBe(false);
    expect(replyModelConfigured(undefined)).toBe(false);
    // The glasses use their own config when split, even if web is off.
    expect(
      replyModelConfigured(
        view({ enabled: false }, { enabled: true, model: "glass" }),
      ),
    ).toBe(true);
    // A disabled G2 split hides glasses suggestions even when web is on.
    expect(
      replyModelConfigured(view({ enabled: true }, { enabled: false })),
    ).toBe(false);
    expect(
      replyModelConfigured(
        view({ enabled: true }, { enabled: true, baseUrl: " " }),
      ),
    ).toBe(false);
  });

  it("adds Read question… when a question wraps past two lines", () => {
    const longQuestion = question({
      text: "Which migration strategy should we use for the session index, given that the table is large and the deploy cannot take a write lock for more than a few seconds?",
    });
    expect(questionOverflows(longQuestion.text)).toBe(true);
    expect(labels(buildAnswerRows(longQuestion, prompt({ questions: [longQuestion] })))).toEqual([
      "› Read question…",
      "1 Yes",
      "2 No",
    ]);
    expect(labels(buildBatchQuestionRows(longQuestion))[0]).toBe(
      "› Read question…",
    );
  });

  it("shows Read question when only the prefixed summary overflows", () => {
    // Two raw lines, but the `Q ` prefix pushes the summary to three.
    const text = `${"a".repeat(53)} ${"b".repeat(52)}`;
    const longQuestion = question({ text });
    expect(questionOverflows(text)).toBe(false);
    expect(questionSummaryOverflows(longQuestion, "Q  ")).toBe(true);
    expect(
      labels(buildAnswerRows(longQuestion, prompt({ questions: [longQuestion] }))),
    ).toContain("› Read question…");
  });

  it("shows the reader for a clipped context line and includes the context", () => {
    const context =
      "The backfill held a write lock for eleven minutes, and the rollback path was never tested before the deploy.";
    const withContext = question({ text: "Ship it?", context });
    expect(questionSummaryOverflows(withContext, "Q  ")).toBe(true);
    expect(questionReaderText(withContext)).toBe(`Ship it?\n\n${context}`);
  });

  it("prefers choice description for review and falls back to full text", () => {
    const withDescription: AnswerChoice = {
      ...choice("c0", "MetaHuman spike"),
      description:
        "Best visual quality, but three days of setup and a heavier build.",
    };
    expect(choiceReviewText(withDescription)).toBe(
      "Best visual quality, but three days of setup and a heavier build.",
    );
    const withoutDescription: AnswerChoice = {
      ...choice("c1", "Yes, continue with the double-refresh case."),
      label: "Yes, continue",
    };
    expect(choiceReviewText(withoutDescription)).toBe(
      "Yes, continue with the double-refresh case.",
    );
  });

  it("offers Read full text… on review only when the text overflows two lines", () => {
    const shortText = "Yes, continue with the double-refresh case.";
    expect(labels(buildReviewRows(shortText))).toEqual(["› Send", "› Back"]);
    expect(buildReviewSummary(shortText)).toBe(shortText);

    const longText =
      "Yes, take the MetaHuman spike. Best visual quality, but three days of setup, a heavier build, and a dependency on the Epic toolchain the team has not used before.";
    expect(labels(buildReviewRows(longText))).toEqual([
      "› Send",
      "› Read full text…",
      "› Back",
    ]);
    const summaryLines = buildReviewSummary(longText).split("\n");
    expect(summaryLines).toHaveLength(2);
    expect(summaryLines[1]?.endsWith("…")).toBe(true);
  });

  it("builds a seven-line scrollable reader view with a line counter", () => {
    const longText = [
      "Yes, take the MetaHuman spike. Best visual quality, but three days of setup,",
      "a heavier build, and a dependency on the Epic toolchain the team has not used before.",
      "It also needs a Windows machine for the first bake, a separate CI runner with a GPU,",
      "and a licensing review that has to happen before any code lands.",
      "The team has no prior experience with it, so the first week is a training week.",
      "The renderer also changes how we author materials, which ripples into the art pipeline",
      "and the review process across every target platform.",
    ].join(" ");

    const top = buildReaderView("READ · MetaHuman spike", longText, 0);
    expect(top.header).toBe("READ · MetaHuman spike");
    expect(top.body.split("\n")).toHaveLength(7);
    expect(top.total).toBeGreaterThan(7);
    expect(top.footer).toBe(`Swipe read · Back ×2 · 1-7/${top.total}`);

    const scrolled = buildReaderView("READ · MetaHuman spike", longText, 2);
    expect(scrolled.offset).toBe(2);
    expect(scrolled.footer).toBe(`Swipe read · Back ×2 · 3-9/${top.total}`);

    const clamped = buildReaderView("READ · MetaHuman spike", longText, 999);
    expect(clamped.offset).toBe(top.total - 7);
    expect(clamped.footer).toBe(
      `Swipe read · Back ×2 · ${top.total - 6}-${top.total}/${top.total}`,
    );
  });
});
