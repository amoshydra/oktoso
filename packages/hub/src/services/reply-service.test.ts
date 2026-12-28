import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  AssistantConfig,
  Message,
  MessagePart,
  Session,
} from "@amoshydra/oktoso-contracts";
import type { Logger } from "../lib/logger";
import type { AssistantSettingsService } from "./assistant-settings";
import { ReplyService } from "./reply-service";
import type { SessionService } from "./session-service";

const now = 1_793_000_000_000;

const logger = {
  debug: () => undefined,
  info: () => undefined,
  warn: () => undefined,
  error: () => undefined,
} as unknown as Logger;

const baseConfig: AssistantConfig = {
  agent: {
    enabled: false,
    baseUrl: "",
    model: "",
    timeoutMs: 90_000,
    maxContextMessages: 20,
    allowWrite: false,
  },
  reply: {
    enabled: true,
    baseUrl: "http://model.test/v1",
    model: "small-model",
    disableThinking: true,
    timeoutMs: 1_000,
  },
  transcription: {
    enabled: false,
    baseUrl: "",
    model: "",
    language: "",
    timeoutMs: 1_000,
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
  },
};

function settings(
  overrides: Partial<AssistantConfig["reply"]> = {},
  g2Overrides?: Partial<AssistantConfig["reply"]>,
): AssistantSettingsService {
  return {
    config: () => ({
      ...baseConfig,
      reply: { ...baseConfig.reply, ...overrides },
      ...(g2Overrides
        ? { g2Reply: { ...baseConfig.reply, ...g2Overrides } }
        : {}),
    }),
  } as unknown as AssistantSettingsService;
}

function session(overrides: Partial<Session> = {}): Session {
  return {
    ref: "desktop-opencode:ses_1",
    providerID: "desktop-opencode",
    nativeID: "ses_1",
    title: "Docker pull failure",
    status: "idle",
    unread: false,
    updatedAt: now,
    createdAt: now,
    ...overrides,
  };
}

function message(
  id: string,
  role: Message["role"],
  parts: MessagePart[],
  overrides: Partial<Message> = {},
): Message {
  return {
    id,
    sessionRef: "desktop-opencode:ses_1",
    role,
    parts,
    createdAt: now,
    completedAt: now,
    ...overrides,
  };
}

function textMessage(
  id: string,
  role: Message["role"],
  text: string,
): Message {
  return message(id, role, [{ type: "text", text }]);
}

function completion(content: string): Response {
  return new Response(
    JSON.stringify({ choices: [{ message: { content } }] }),
    { status: 200, headers: { "content-type": "application/json" } },
  );
}

function completionWith(
  content: string,
  reasoning: string,
  finishReason = "stop",
): Response {
  return new Response(
    JSON.stringify({
      choices: [
        {
          message: { content, reasoning_content: reasoning },
          finish_reason: finishReason,
        },
      ],
    }),
    { status: 200, headers: { "content-type": "application/json" } },
  );
}

function roleCompletion(roles: {
  answer?: string;
  opposite?: string;
  next?: string;
  verify?: string;
  extend?: string;
  ask?: string;
}): Response {
  return completion(
    JSON.stringify({
      answer: roles.answer ?? "",
      opposite: roles.opposite ?? "",
      next: roles.next ?? "",
      verify: roles.verify ?? "",
      extend: roles.extend ?? "",
      ask: roles.ask ?? "",
    }),
  );
}

function sessions(
  data: Message[],
  cachedSession?: Session,
): SessionService {
  return {
    messages: vi.fn(async () => ({
      data: [...data],
      cursor: { next: null, previous: null },
    })),
    cachedSession: vi.fn(() => cachedSession),
  } as unknown as SessionService;
}

/** A mock that honours the requested order, for original-request lookups. */
function sessionsOrdered(
  data: Message[],
  cachedSession?: Session,
): SessionService {
  return {
    messages: vi.fn(async (_ref: string, query?: { order?: "asc" | "desc" }) => ({
      data: query?.order === "asc" ? [...data].reverse() : [...data],
      cursor: { next: null, previous: null },
    })),
    cachedSession: vi.fn(() => cachedSession),
  } as unknown as SessionService;
}

function requestBody(fetchMock: ReturnType<typeof vi.fn>, index = 0): {
  messages: Array<{ role: string; content: string }>;
  response_format?: { type: string };
} {
  const init = fetchMock.mock.calls[index]?.[1] as RequestInit | undefined;
  return JSON.parse(String(init?.body));
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("ReplyService gate", () => {
  it("answers a pending provider question", async () => {
    const data = [
      textMessage("m1", "user", "Do the thing"),
      message("m2", "assistant", [
        {
          type: "tool",
          id: "q",
          name: "question",
          status: "running",
          input: {
            questions: [
              {
                header: "Direction",
                question: "Should I switch to the mirror?",
                options: [
                  { label: "Use the mirror" },
                  { label: "Retry the pull" },
                ],
              },
            ],
          },
        },
      ]),
      textMessage("m1", "user", "Run the tests. Ask before changing anything."),
    ];
    const fetchMock = vi.fn(async () =>
      roleCompletion({
        answer: "Use the mirror.",
        opposite: "Retry the pull.",
        ask: "Should I check the mirror first?",
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const service = new ReplyService(settings(), sessions(data), logger);
    const result = await service.list("desktop-opencode:ses_1", "reply");

    expect(result.state).toBe("reply");
    expect(result.kind).toBe("question");
    expect(result.pending).toBe("Should I switch to the mirror?");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(
      result.data.filter((option) => option.source === "model").map((option) => ({
        role: option.role,
        text: option.text,
        label: option.label,
      })),
    ).toEqual([
      { role: "answer", text: "Use the mirror.", label: "Use the mirror." },
      {
        role: "opposite",
        text: "Retry the pull.",
        label: "Alt: Retry the pull.",
      },
      {
        role: "ask",
        text: "Should I check the mirror first?",
        label: "Ask: Should I check the mirror first?",
      },
    ]);
  });

  it("uses a provider-native form question from the question lookup", async () => {
    const data = [textMessage("m1", "user", "Do it")];
    const fetchMock = vi.fn(async () =>
      completion(JSON.stringify({ answers: ["Claude Sonnet."] })),
    );
    vi.stubGlobal("fetch", fetchMock);
    const lookup = {
      get: vi.fn(async () => ({
        sessionRef: "desktop-opencode:ses_1",
        messageId: "desktop-opencode:form:ses_1:frm_1",
        revision: "rev_form",
        askedAt: now,
        generatedAt: now,
        attentionID: "desktop-opencode:form:ses_1:frm_1",
        questions: [
          {
            id: "desktop-opencode:form:ses_1:frm_1:q0",
            text: "Which model should the next turn use?",
            kind: "choice" as const,
            choices: [
              {
                id: "c0",
                label: "Claude Sonnet",
                text: "Claude Sonnet",
                kind: "choice" as const,
                source: "explicit" as const,
              },
              {
                id: "c1",
                label: "DeepSeek",
                text: "DeepSeek",
                kind: "choice" as const,
                source: "explicit" as const,
              },
            ],
            allowsFreeText: true,
            allowsVoice: false,
            multiSelect: false,
            risk: "normal" as const,
            confidence: "high" as const,
            source: "explicit" as const,
          },
        ],
      })),
    };
    const service = new ReplyService(
      settings(),
      sessions(data),
      logger,
      {},
      lookup,
    );
    const result = await service.list(
      "desktop-opencode:ses_1",
      "answer",
      "g2",
    );

    expect(lookup.get).toHaveBeenCalledWith("desktop-opencode:ses_1");
    expect(result.mode).toBe("answer");
    expect(result.data.map((option) => option.text)).toEqual(["Claude Sonnet."]);
    expect(requestBody(fetchMock).messages[1]?.content).toContain(
      "Which model should the next turn use?",
    );
  });

  it("answers the named question of a batch instead of the first one", async () => {
    const data = [
      textMessage("m1", "user", "Ship the release"),
      message("m2", "assistant", [
        {
          type: "tool",
          id: "q",
          name: "question",
          status: "running",
          input: {
            questions: [
              {
                header: "Branch",
                question: "Which branch should I target?",
                options: [{ label: "release/2.4" }, { label: "main" }],
              },
              {
                header: "Push",
                question: "Should I force push?",
                options: [{ label: "No" }, { label: "Yes" }],
              },
            ],
          },
        },
      ]),
    ];
    const fetchMock = vi.fn(async () =>
      completion(
        JSON.stringify({
          answers: ["No, keep the history.", "Yes, force push it."],
        }),
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const service = new ReplyService(settings(), sessions(data), logger);
    const result = await service.list(
      "desktop-opencode:ses_1",
      "answer",
      "g2",
      {
        text: "Should I force push?",
        choices: [
          { label: "No" },
          { label: "Yes", description: "Force push the branch" },
        ],
      },
    );

    expect(result.data.map((option) => option.text)).toEqual([
      "No, keep the history.",
      "Yes, force push it.",
    ]);
    const prompt = requestBody(fetchMock).messages[1]?.content ?? "";
    expect(prompt).toContain("Should I force push?");
    expect(prompt).toContain("Force push the branch");
    expect(prompt).not.toContain("Which branch should I target?");
  });

  it("keeps batch answers cached per question", async () => {
    const data = [
      textMessage("m1", "user", "Ship the release"),
      message("m2", "assistant", [
        {
          type: "tool",
          id: "q",
          name: "question",
          status: "running",
          input: {
            questions: [
              {
                question: "Which branch should I target?",
                options: [{ label: "main" }],
              },
              {
                question: "Should I force push?",
                options: [{ label: "No" }],
              },
            ],
          },
        },
      ]),
    ];
    const fetchMock = vi.fn(async () =>
      completion(JSON.stringify({ answers: ["Do the simple thing."] })),
    );
    vi.stubGlobal("fetch", fetchMock);

    const service = new ReplyService(settings(), sessions(data), logger);
    await service.list("desktop-opencode:ses_1", "answer", "g2", {
      text: "Should I force push?",
      choices: [{ label: "No" }],
    });
    await service.list("desktop-opencode:ses_1", "answer", "g2", {
      text: "Which branch should I target?",
      choices: [{ label: "main" }],
    });
    await service.list("desktop-opencode:ses_1", "answer", "g2", {
      text: "Which branch should I target?",
      choices: [{ label: "main" }],
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("still suggests while the agent is running", async () => {
    const data = [
      textMessage("m1", "user", "Fix the build"),
      message("m2", "assistant", [
        {
          type: "tool",
          id: "t1",
          name: "shell",
          status: "running",
          input: { command: "pnpm test" },
        },
      ]),
    ];
    const fetchMock = vi.fn(async () =>
      roleCompletion({
        next: "Check the build after it lands.",
        verify: "Rerun the tests after the build.",
        extend: "Add a build log line.",
        ask: "Which test is still failing?",
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const service = new ReplyService(
      settings(),
      sessions(data, session({ status: "running" })),
      logger,
    );
    const result = await service.list("desktop-opencode:ses_1", "reply");

    expect(result.state).toBe("wait");
    expect(result.kind).toBe("running");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(
      result.data.filter((option) => option.source === "model").map((option) => option.role),
    ).toEqual(["ask", "next", "verify", "extend"]);
  });

  it("keeps the ask on the first page after the answer and alternative", async () => {
    const data = [
      textMessage("m1", "user", "Build the artifact"),
      textMessage(
        "m2",
        "assistant",
        "Done. The build passes and the artifact is published.",
      ),
    ];
    const fetchMock = vi.fn(async () =>
      roleCompletion({
        answer: "Open the published artifact.",
        opposite: "Rerun the build before opening it.",
        next: "Show the diff.",
        verify: "Rerun the tests.",
        extend: "Add a release note.",
        ask: "How do I use the new artifact?",
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const service = new ReplyService(settings(), sessions(data), logger);
    const result = await service.list("desktop-opencode:ses_1", "reply");

    expect(
      result.data.filter((option) => option.source === "model").map((option) => option.role),
    ).toEqual(["answer", "opposite", "ask", "next", "verify", "extend"]);
  });

  it("still suggests after a finished delivery", async () => {
    const data = [
      textMessage("m1", "user", "Ship it"),
      textMessage(
        "m2",
        "assistant",
        "Done. Published 1.2.3. Nothing else is pending.",
      ),
    ];
    const fetchMock = vi.fn(async () =>
      roleCompletion({
        next: "Open the 1.2.3 release notes.",
        verify: "Check the published 1.2.3 artifact.",
        extend: "Add the 1.2.3 changelog entry.",
        ask: "Who should review 1.2.3 first?",
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const service = new ReplyService(settings(), sessions(data), logger);
    const result = await service.list("desktop-opencode:ses_1", "reply");

    expect(result.state).toBe("done");
    expect(result.kind).toBe("delivery");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(
      result.data.filter((option) => option.source === "model").map((option) => option.role),
    ).toEqual(["ask", "next", "verify", "extend"]);
  });

  it("treats a post-delivery explicit next action as a reply", async () => {
    const data = [
      textMessage("m1", "user", "Merge it"),
      textMessage(
        "m2",
        "assistant",
        "Done, verified both ways. You'll need to approve it in the PR page before it can go green, then merge it to publish 0.2.1. Nothing else is pending.",
      ),
    ];
    const fetchMock = vi.fn(async () =>
      roleCompletion({
        answer: "Approve the PR for 0.2.1.",
        opposite: "Fix the Windows backend first.",
        ask: "Should I approve the workflow run first?",
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const service = new ReplyService(settings(), sessions(data), logger);
    const result = await service.list("desktop-opencode:ses_1", "reply");

    expect(result.state).toBe("reply");
    expect(result.kind).toBe("approval");
    expect(result.pending).toContain("approve");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("treats a completed text question as a reply", async () => {
    const data = [
      textMessage("m1", "user", "Fix the docker pull failure"),
      textMessage(
        "m2",
        "assistant",
        "The pull failed. Should I switch to the mirror?",
      ),
    ];
    const fetchMock = vi.fn(async () =>
      roleCompletion({
        answer: "Use the mirror.",
        opposite: "Retry the pull.",
        ask: "Should I check the mirror first?",
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const service = new ReplyService(settings(), sessions(data), logger);
    const result = await service.list("desktop-opencode:ses_1", "reply");

    expect(result.state).toBe("reply");
    expect(result.kind).toBe("question");
    expect(result.pending).toBe("Should I switch to the mirror?");
  });

  it("does not treat a courtesy question as an ask", async () => {
    const data = [
      textMessage("m1", "user", "Ship it"),
      textMessage(
        "m2",
        "assistant",
        "Published 1.2.3. Anything else?",
      ),
    ];
    const fetchMock = vi.fn(async () =>
      roleCompletion({
        next: "Open the 1.2.3 release notes.",
        verify: "Check the published 1.2.3 artifact.",
        extend: "Add the 1.2.3 changelog entry.",
        ask: "Who should review 1.2.3 first?",
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const service = new ReplyService(settings(), sessions(data), logger);
    const result = await service.list("desktop-opencode:ses_1", "reply");

    expect(result.state).toBe("done");
    expect(result.pending).toBeUndefined();
    // Finished is not "no reply needed": the model still suggests next steps.
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(
      result.data.filter((option) => option.source === "model"),
    ).toHaveLength(4);
  });

  it("treats a failure as a reply", async () => {
    const data = [
      textMessage("m1", "user", "Fix the build"),
      textMessage(
        "m2",
        "assistant",
        "The build failed: missing dependency. I cannot continue.",
      ),
    ];
    const fetchMock = vi.fn(async () =>
      roleCompletion({
        answer: "Install the missing dependency.",
        opposite: "Stop and check the lockfile.",
        ask: "Should I check the lockfile first?",
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const service = new ReplyService(settings(), sessions(data), logger);
    const result = await service.list("desktop-opencode:ses_1", "reply");

    expect(result.state).toBe("reply");
    expect(result.kind).toBe("failure");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("treats a direct correction as a challenge, not a failure", async () => {
    const data = [
      textMessage(
        "m1",
        "user",
        "Does running it over SSH cause the delay? It works without delay locally.",
      ),
      textMessage(
        "m2",
        "assistant",
        "Short answer: no — SSH isn't in the audio path, so it can't add latency by itself. Check the local environment instead.",
      ),
    ];
    const fetchMock = vi.fn(async () =>
      roleCompletion({
        answer: "Check the local environment.",
        opposite: "Test the SSH launch again.",
        ask: "Should I compare the two launch environments first?",
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const service = new ReplyService(settings(), sessions(data), logger);
    const result = await service.list("desktop-opencode:ses_1", "reply");

    expect(result.state).toBe("reply");
    expect(result.kind).toBe("challenge");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("rejects a failure answer that only acknowledges", async () => {
    const data = [
      textMessage(
        "m2",
        "assistant",
        "The build failed on a duplicate route id. The safest fix is to rename the handler. I made no changes.",
      ),
      textMessage("m1", "user", "Run the build and report the failure."),
    ];
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        roleCompletion({
          answer: "Got it, no changes made.",
          opposite: "That's all for now.",
          next: "Rename the handler.",
          verify: "Rerun the build.",
          extend: "Add a duplicate-id test.",
          ask: "Which handler owns the id?",
        }),
      ),
    );

    const service = new ReplyService(settings(), sessions(data), logger);
    const audit = await service.audit("desktop-opencode:ses_1", "reply");

    expect(audit.rejected).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ role: "answer", reason: "no route" }),
        expect.objectContaining({ role: "opposite", reason: "no route" }),
      ]),
    );
  });

  it("classifies a masked failure and extracts the named routes", async () => {
    // Captured from a real run: the report opens with "What I ran", so the
    // first/last sentence did not say "failed". The evidence is in the body.
    const data = [
      textMessage("m1", "user", "Fix the failing test."),
      textMessage(
        "m2",
        "assistant",
        "## What I ran\n`node --test` reports 0 passed, 1 failed.\n\nError: Invalid package config /home/me/project/src/package.json.\ncode: ERR_INVALID_PACKAGE_CONFIG.\n\n## Safest fix\nTwo independent, minimal fixes.\n\n1. Delete the empty src/package.json.\n2. Fix the missing last name in src/format.js.",
      ),
    ];
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        roleCompletion({
          answer: "Delete the empty src/package.json.",
          opposite: "Fix the missing last name in src/format.js.",
          next: "Rerun the format test.",
          verify: "Check test/format.test.js.",
          extend: "Add a malformed package.json test.",
          ask: "Should the package.json stay?",
        }),
      ),
    );

    const service = new ReplyService(settings(), sessions(data), logger);
    const audit = await service.audit("desktop-opencode:ses_1", "reply");

    expect(audit.moment.state).toBe("reply");
    expect(audit.moment.kind).toBe("failure");
    expect(audit.context).toContain(
      "recommendation_action: Delete the empty src/package.json.",
    );
    expect(audit.context).toContain("alternate_routes:");
    expect(audit.context).toContain(
      "Fix the missing last name in src/format.js.",
    );
  });

  it("does not reject a JSON repair as meta", async () => {
    const data = [
      textMessage("m1", "user", "Fix the failing test."),
      textMessage(
        "m2",
        "assistant",
        "The test failed. Give the file valid JSON that states the module format explicitly.",
      ),
    ];
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        roleCompletion({
          answer:
            "Give the file valid JSON that states the module format explicitly.",
          opposite: "Delete the file instead.",
          next: "Rerun node --test.",
          verify: "Check test/retry.test.js.",
          extend: "Add a guard for zero attempts.",
          ask: "Should the file stay?",
        }),
      ),
    );

    const service = new ReplyService(settings(), sessions(data), logger);
    const audit = await service.audit("desktop-opencode:ses_1", "reply");

    expect(
      audit.options.find((option) => option.role === "answer")?.text,
    ).toBe("Give the file valid JSON that states the module format explicitly.");
  });

  it("keeps a measurement with echo labels in just_completed", async () => {
    const data = [
      message("m2", "assistant", [
        {
          type: "tool",
          id: "t1",
          name: "shell",
          status: "completed",
          input: {
            command:
              'cd /home/me/project && echo "local:"; curl -s http://127.0.0.1:4096/clip.mp4 -o /dev/null',
          },
        },
        {
          type: "text",
          text: "Everything is local. The proxy is the bottleneck.",
        },
      ]),
      textMessage("m1", "user", "What is the bottleneck?"),
    ];
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        roleCompletion({
          answer: "Measure the re-encoded file.",
          opposite: "Fix the proxy path first.",
          next: "Check the re-encoded file's latency.",
          verify: "Check the re-encoded file's size.",
          extend: "Add a seek benchmark.",
          ask: "Which file first?",
        }),
      ),
    );

    const service = new ReplyService(settings(), sessions(data), logger);
    const audit = await service.audit("desktop-opencode:ses_1", "reply");

    expect(audit.context).toContain("just_completed:");
    expect(audit.context).toContain(
      "curl -s http://127.0.0.1:4096/clip.mp4",
    );
  });

  it("extracts an alternative repair from the failure analysis", async () => {
    const data = [
      textMessage("m1", "user", "Fix the failing test."),
      textMessage(
        "m2",
        "assistant",
        "The test failed. The safest fix is to give the file valid JSON. Why this over deleting the file: deleting works on Node 26. Verify with node --test afterwards.",
      ),
    ];
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        roleCompletion({
          answer: "Give the file valid JSON.",
          opposite: "Delete the file instead.",
          next: "Rerun node --test.",
          verify: "Check test/retry.test.js.",
          extend: "Add a guard for zero attempts.",
          ask: "Should the file stay?",
        }),
      ),
    );

    const service = new ReplyService(settings(), sessions(data), logger);
    const audit = await service.audit("desktop-opencode:ses_1", "reply");

    expect(audit.context).toContain("alternate_routes:");
    expect(audit.context).toContain("deleting the file");
    expect(
      audit.options.find((option) => option.role === "opposite")?.text,
    ).toBe("Delete the file instead.");
  });

  it("rejects a failure opposite that leaves and reports", async () => {
    const data = [
      textMessage("m1", "user", "Fix the failing test."),
      textMessage(
        "m2",
        "assistant",
        "The test failed. The safest fix is to make the trailing-comma handling explicit in src/parser.js.",
      ),
    ];
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        roleCompletion({
          answer: "Make the trailing-comma handling explicit in src/parser.js.",
          opposite: "Leave the code as is and just report the failure.",
          next: "Filter the trailing empty segment.",
          verify: "Check test/parser.test.js.",
          extend: "Add a test for empty middle fields.",
          ask: "Does the spec allow empty fields?",
        }),
      ),
    );

    const service = new ReplyService(settings(), sessions(data), logger);
    const audit = await service.audit("desktop-opencode:ses_1", "reply");

    expect(audit.rejected).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ role: "opposite", reason: "not a repair" }),
      ]),
    );
  });

  it("repairs a failure opposite that is a decline", async () => {
    const data = [
      textMessage("m1", "user", "Fix the failing test."),
      textMessage(
        "m2",
        "assistant",
        "The test failed. The safest fix is to make the trailing-comma handling explicit in src/parser.js.",
      ),
    ];
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        roleCompletion({
          answer: "Make the trailing-comma handling explicit in src/parser.js.",
          opposite: "Leave the code as is and just report the failure.",
          next: "Filter the trailing empty segment.",
          verify: "Check test/parser.test.js.",
          extend: "Add a test for empty middle fields.",
          ask: "Does the spec allow empty fields?",
        }),
      )
      .mockResolvedValueOnce(
        roleCompletion({
          answer: "Make the trailing-comma handling explicit in src/parser.js.",
          opposite: "Filter the trailing empty segment.",
          next: "Filter the trailing empty segment.",
          verify: "Check test/parser.test.js.",
          extend: "Add a test for empty middle fields.",
          ask: "Does the spec allow empty fields?",
        }),
      );
    vi.stubGlobal("fetch", fetchMock);

    const service = new ReplyService(settings(), sessions(data), logger);
    const audit = await service.audit("desktop-opencode:ses_1", "reply");

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(
      audit.options.find((option) => option.role === "opposite")?.text,
    ).toBe("Filter the trailing empty segment.");
  });

  it("derives an alternative from the failure analysis prose", async () => {
    const data = [
      textMessage("m1", "user", "Fix the failing test."),
      textMessage(
        "m2",
        "assistant",
        "The test failed. Only a floor/truncation would yield 1. The safest fix is to change the test expectation.",
      ),
    ];
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        roleCompletion({
          answer: "Change the test expectation.",
          opposite: "Use floor/truncation.",
          next: "Update the test.",
          verify: "Check test/invoice.test.js.",
          extend: "Add a rounding test.",
          ask: "Should the invoice round up?",
        }),
      ),
    );

    const service = new ReplyService(settings(), sessions(data), logger);
    const audit = await service.audit("desktop-opencode:ses_1", "reply");

    expect(audit.context).toContain("alternate_routes:");
    expect(audit.context).toContain("Use floor/truncation");
    expect(
      audit.options.find((option) => option.role === "opposite")?.text,
    ).toBe("Use floor/truncation.");
  });

  it("rejects a failure answer that only reports", async () => {
    const data = [
      textMessage("m1", "user", "Fix the failing test."),
      textMessage(
        "m2",
        "assistant",
        "The test failed. The safest fix is to give src/package.json valid JSON.",
      ),
    ];
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        roleCompletion({
          answer: "Report the failure and the fix for src/package.json.",
          opposite: "Give src/package.json minimal valid content.",
          next: "Rerun node --test.",
          verify: "Check test/format.test.js.",
          extend: "Add a package-json test.",
          ask: "Should the file stay?",
        }),
      ),
    );

    const service = new ReplyService(settings(), sessions(data), logger);
    const audit = await service.audit("desktop-opencode:ses_1", "reply");

    expect(audit.rejected).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ role: "answer", reason: "meta" }),
      ]),
    );
    expect(
      audit.options.find((option) => option.role === "answer"),
    ).toBeUndefined();
  });

  it("adds the user's recent questions and pattern to MOMENT", async () => {
    const data = [
      textMessage("m1", "user", "check this project, can we create an audio sink?"),
      textMessage(
        "m2",
        "user",
        "can you start it? how do we play audio to sonos?",
      ),
      textMessage("m3", "assistant", "Done. The audio sink is running."),
    ];
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        roleCompletion({
          answer: "Show me the audio sink.",
          opposite: "Check the latency first.",
          next: "How do we play audio to Sonos?",
          verify: "Check the sink status.",
          extend: "Can we control the volume?",
          ask: "Which Sonos speaker?",
        }),
      ),
    );

    const service = new ReplyService(settings(), sessions(data), logger);
    const audit = await service.audit("desktop-opencode:ses_1", "reply");

    expect(audit.context).toContain("user_intent:");
    expect(audit.context).toContain("how do we play audio to sonos?");
    expect(audit.context).toContain(
      "2 of the last 2 user messages contained a question.",
    );
    expect(
      audit.options.find((option) => option.role === "ask")?.text,
    ).toBe("Which Sonos speaker?");
  });

  it("adds the session brief only when the feature is on", async () => {
    const data = [
      textMessage(
        "m4",
        "assistant",
        "Done. The screen now starts at the first question.",
      ),
      textMessage("m3", "user", "How do I test it?"),
      textMessage(
        "m2",
        "assistant",
        "It skipped because the loop started at one. Fixed.",
      ),
      textMessage("m1", "user", "Why does it skip the first question?"),
      textMessage("m0", "user", "Build the glass reply screen"),
    ];
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        roleCompletion({
          answer: "Show me the screen.",
          opposite: "Check the batch loop first.",
          next: "Run the screen test.",
          verify: "Check the first-question fixture.",
          extend: "Add a second batch case.",
          ask: "Does it work when the batch is empty?",
        }),
      ),
    );

    const brief = new ReplyService(
      settings(),
      sessionsOrdered(data),
      logger,
      { sessionBrief: true },
    );
    const audit = await brief.audit("desktop-opencode:ses_1", "reply");

    expect(audit.context).toContain("session_brief:");
    expect(audit.context).toContain("start: Build the glass reply screen");
    expect(audit.context).toContain("style: question-prone");
    expect(audit.systemPrompt).toContain("session_brief describes");
    expect(audit.systemPrompt).toContain("not a gate");

    const baseline = new ReplyService(
      settings(),
      sessionsOrdered(data),
      logger,
    );
    const plain = await baseline.audit("desktop-opencode:ses_1", "reply");
    expect(plain.context).not.toContain("session_brief:");
  });

  it("adds stance, caveats, and completed commands to a confirmation", async () => {
    const data = [
      textMessage(
        "m3",
        "assistant",
        "Yes. It feeds the Suggest path. Remaining weak spot: the failure wording. Committed locally but not pushed.",
      ),
      textMessage("m2", "user", "So this feeds the Suggest action, right?"),
      message("m1", "assistant", [
        {
          type: "shell",
          id: "s1",
          command: "pnpm exec tsx scripts/reply-recommendation-check.ts",
          status: "completed",
          background: false,
          exit: 0,
        },
      ]),
    ];
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        roleCompletion({
          answer: "Yes, it feeds Suggest.",
          opposite: "Only after the next build.",
          next: "Show the diff.",
          verify: "Check the fixtures.",
          extend: "Add a confirmation fixture.",
          ask: "Which build?",
        }),
      ),
    );

    const service = new ReplyService(settings(), sessions(data), logger);
    const audit = await service.audit("desktop-opencode:ses_1", "reply");

    expect(audit.context).toContain("stance: confirmation");
    expect(audit.context).toContain("caveats:");
    expect(audit.context).toContain("not pushed");
    expect(audit.context).toContain("just_completed:");
    expect(audit.context).toContain(
      "pnpm exec tsx scripts/reply-recommendation-check.ts",
    );
    expect(audit.systemPrompt).toContain('In stance "confirmation"');
  });

  it("can omit the confirmation context and its rule", async () => {
    const data = [
      textMessage("m2", "assistant", "Yes. It feeds Suggest. Not pushed."),
      textMessage("m1", "user", "Does it feed Suggest, right?"),
    ];
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        roleCompletion({
          answer: "Yes.",
          opposite: "No.",
          next: "Show the diff.",
          verify: "Check tests.",
          extend: "Add a test.",
          ask: "Which build?",
        }),
      ),
    );

    const service = new ReplyService(
      settings(),
      sessions(data),
      logger,
      { confirmationContext: false },
    );
    const audit = await service.audit("desktop-opencode:ses_1", "reply");

    expect(audit.context).not.toContain("stance:");
    expect(audit.context).not.toContain("caveats:");
    expect(audit.systemPrompt).not.toContain('In stance "confirmation"');
  });

  it("can omit recommendation_action and its prompt rule", async () => {
    const data = [
      textMessage(
        "m2",
        "assistant",
        "## Safest fix\n\nChange the expectation to 2 and fix the stale comment.\n\nNo files changed.",
      ),
      textMessage("m1", "user", "Run the tests and report the failure."),
    ];
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        roleCompletion({
          answer: "Change the expectation to 2.",
          opposite: "Change the implementation instead.",
          next: "Update test/invoice.test.js.",
          verify: "Rerun node --test.",
          extend: "Add a 1999 regression case.",
          ask: "Which rounding rule is intended?",
        }),
      ),
    );

    const service = new ReplyService(
      settings(),
      sessions(data),
      logger,
      { recommendationAction: false, failureActionRule: false },
    );
    const audit = await service.audit("desktop-opencode:ses_1", "reply");

    expect(audit.context).not.toContain("recommendation_action:");
    expect(audit.systemPrompt).not.toContain("recommendation_action is present");
    expect(audit.systemPrompt).toContain("Use the cached 12.0.0.");
  });

  it("reads the recommendation under a 'Safest fix' heading", async () => {
    // Captured from a real failure report: the route was a markdown heading,
    // not an "I recommend" sentence, so the MOMENT lost it.
    const data = [
      textMessage(
        "m2",
        "assistant",
        "## What I found\n\nThe expectation is wrong.\n\n## Safest fix\n\nChange the expectation to 2 and fix the stale comment.\n\nNo files changed.",
      ),
      textMessage("m1", "user", "Run the tests and report the failure."),
    ];
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        roleCompletion({
          answer: "Change the expectation to 2.",
          opposite: "Change the implementation instead.",
          next: "Update test/invoice.test.js.",
          verify: "Rerun node --test.",
          extend: "Add a 1999 regression case.",
          ask: "Which rounding rule is intended?",
        }),
      ),
    );

    const service = new ReplyService(settings(), sessions(data), logger);
    const audit = await service.audit("desktop-opencode:ses_1", "reply");

    expect(audit.context).toContain(
      "recommendation: Change the expectation to 2 and fix the stale comment.",
    );
    expect(audit.context).toContain(
      "recommendation_action: Change the expectation to 2 and fix the stale comment.",
    );
  });

  it("treats the user's direct correction as a challenge", async () => {
    // Captured from a real run: the user rejects the agent's diagnosis even
    // though the assistant's own reply does not start with "No".
    const data = [
      textMessage(
        "m3",
        "user",
        "No — that's not it. Do not change the test; the expectation is the intent. Can you find a way?",
      ),
      textMessage(
        "m2",
        "assistant",
        "The test expectation is the defect; change it to 2. I made no changes.",
      ),
      textMessage("m1", "user", "Run the tests and report the failure."),
    ];
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        roleCompletion({
          answer: "Keep the test and round the tax first.",
          opposite: "Change the expectation to 2.",
          next: "Update totalCents in src/invoice.js.",
          verify: "Rerun node --test.",
          extend: "Add a half-cent regression case.",
          ask: "Should the rounding be half-even or half-down?",
        }),
      ),
    );

    const service = new ReplyService(settings(), sessions(data), logger);
    const audit = await service.audit("desktop-opencode:ses_1", "reply");

    expect(audit.moment.state).toBe("reply");
    expect(audit.moment.kind).toBe("challenge");
  });

  it("does not treat an optional offer as a pending question", async () => {
    // Captured from a real run: the finished report ends with "Say the word
    // if you want punctuation handling added." That is an offer, not a
    // decision the model should answer.
    const data = [
      textMessage(
        "m2",
        "assistant",
        "Done. Eight tests pass. One judgement call: punctuation is kept. Say the word if you want punctuation handling added.",
      ),
      textMessage("m1", "user", "Add a slugify helper and run the tests."),
    ];
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        roleCompletion({
          answer: "Thanks, looks good.",
          opposite: "That's all for now.",
          next: "Show me the diff.",
          verify: "Rerun node --test.",
          extend: "Add a punctuation test.",
          ask: "Should slugify strip punctuation?",
        }),
      ),
    );

    const service = new ReplyService(settings(), sessions(data), logger);
    const audit = await service.audit("desktop-opencode:ses_1", "reply");

    expect(audit.moment.state).toBe("done");
    expect(audit.moment.pending).toBeUndefined();
  });

  it("treats a concrete next step as a delivery, not a done turn", async () => {
    // Captured from a real run: the assistant measured the proxy, then said
    // "If you want to proceed with 2, the safest next step is...". The soft
    // "if you want" used to hide the proposal, so the done prompt answered it
    // with "Thanks, looks good" and "That's all for now."
    const data = [
      textMessage("m1", "user", "Everything is local. What is our bottleneck?"),
      textMessage(
        "m2",
        "assistant",
        "The proxy is the bottleneck: 0.006 s direct versus 0.91 s through the proxy. If you want to proceed with 2, the safest next step is one file re-encoded to a temp name, then measure its far-seek latency.",
      ),
    ];
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        roleCompletion({
          answer: "Run the one-file re-encode test.",
          opposite: "Fix the proxy path first.",
          next: "Check the re-encoded file size.",
          verify: "Check the far-seek latency.",
          extend: "Add a seek benchmark.",
          ask: "Should the test file stay in temp?",
        }),
      ),
    );

    const service = new ReplyService(settings(), sessions(data), logger);
    const audit = await service.audit("desktop-opencode:ses_1", "reply");

    expect(audit.moment.state).toBe("reply");
    expect(audit.moment.kind).toBe("delivery");
    expect(audit.context).toContain("recommendation:");
    expect(audit.context).toContain("safest next step");
  });

  it("extracts the named routes from a proposal", async () => {
    const data = [
      textMessage("m1", "user", "What should we do?"),
      textMessage(
        "m2",
        "assistant",
        [
          "The proxy is the bottleneck.",
          "",
          "What actually helps:",
          "",
          "- **Re-encode with a 1 s GOP**: the burst drops from ~16 MB to ~4 MB.",
          "- **Fix or bypass the proxy path**: wired instead of Wi-Fi; biggest win.",
          "- **Cached still preview**: send a ~100 KB JPEG instead of a 15 MB GOP.",
          "",
          "If you want to proceed, the safest next step is to re-encode one file.",
        ].join("\n"),
      ),
    ];
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        roleCompletion({
          answer: "Re-encode one file with a 1 s GOP.",
          opposite: "Fix or bypass the proxy path.",
          next: "Add a cached still preview.",
          verify: "Compare the far-seek latency.",
          extend: "Measure the file size.",
          ask: "Which file first?",
        }),
      ),
    );

    const service = new ReplyService(settings(), sessions(data), logger);
    const audit = await service.audit("desktop-opencode:ses_1", "reply");

    expect(audit.moment.state).toBe("reply");
    expect(audit.moment.kind).toBe("delivery");
    expect(audit.context).toContain("routes:");
    expect(audit.context).toContain("action: Re-encode with a 1 s GOP");
    expect(audit.context).toContain("action: Cached still preview");
    expect(audit.context).toContain(
      "recommendation_action: Re-encode with a 1 s GOP",
    );
  });

  it("uses a cancelled question for reply suggestions, but not for answers", async () => {
    // Captured from a real run: a non-interactive agent gets the question tool
    // cancelled and falls back to prose. The decision is still real.
    const data = [
      message("m2", "assistant", [
        {
          type: "text",
          text: "I could not deliver the question, so I am waiting for your answer.",
        },
        {
          type: "tool",
          id: "q",
          name: "question",
          status: "error",
          output: {
            type: "tool.execution",
            message:
              "This non-interactive run cannot ask the user questions, so the question was cancelled.",
          },
          input: {
            questions: [
              {
                header: "Rounding",
                question: "Should I change the test or the implementation?",
                options: [
                  {
                    label: "Change the test",
                    description: "Keeps Math.round and the commercial half-up rule.",
                  },
                  {
                    label: "Change the implementation",
                    description: "Rounds the tax first so the assertion passes.",
                  },
                ],
              },
            ],
          },
        },
      ]),
    ];
    const fetchMock = vi.fn(async () =>
      roleCompletion({
        answer: "Change the test.",
        opposite: "Change the implementation.",
        next: "Update the expectation.",
        verify: "Rerun node --test.",
        extend: "Add a half-cent case.",
        ask: "Which rounding rule is intended?",
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const service = new ReplyService(settings(), sessions(data), logger);
    const reply = await service.list("desktop-opencode:ses_1", "reply");
    expect(reply.state).toBe("reply");
    expect(reply.kind).toBe("question");
    expect(reply.pending).toContain("change the test or the implementation");

    const answerFetch = vi.fn();
    vi.stubGlobal("fetch", answerFetch);
    const answer = await service.list("desktop-opencode:ses_1", "answer");
    expect(answer.data).toEqual([]);
    expect(answerFetch).not.toHaveBeenCalled();
  });

  it("keeps a failure when the user asks why it failed", async () => {
    const data = [
      textMessage("m1", "user", "Why did the build fail?"),
      textMessage(
        "m2",
        "assistant",
        "The build failed: missing dependency. I cannot continue.",
      ),
    ];
    const fetchMock = vi.fn(async () =>
      roleCompletion({
        answer: "Install the missing dependency.",
        opposite: "Stop and check the lockfile.",
        ask: "Should I check the lockfile first?",
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const service = new ReplyService(settings(), sessions(data), logger);
    const result = await service.list("desktop-opencode:ses_1", "reply");

    expect(result.state).toBe("reply");
    expect(result.kind).toBe("failure");
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});

describe("ReplyService moment", () => {
  it("includes the original request, done items, and constraints", async () => {
    const data = [
      textMessage("m1", "user", "Do the task"),
      textMessage(
        "m2",
        "assistant",
        "Done. Hub drop edge case fixed. Should I continue?",
      ),
    ];
    const fetchMock = vi.fn(async () =>
      roleCompletion({
        answer: "Continue with the next fix.",
        opposite: "Stop and review the edge case.",
        ask: "Should I review the edge case first?",
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const service = new ReplyService(settings(), sessions(data), logger);
    const audit = await service.audit("desktop-opencode:ses_1", "reply");

    expect(audit.moment.state).toBe("reply");
    expect(audit.moment.done.length).toBeGreaterThan(0);
    expect(audit.context).toContain("done:");
    expect(audit.context).toContain("Hub drop edge case");
  });

  it("captures user constraints from subagent prompts", async () => {
    const data = [
      textMessage(
        "m1",
        "user",
        "You are a subagent spawned by another session.\nBake a face rig into the avatar.\n\nCONTEXT\n- Do NOT modify main. Only the worktree may be written.",
      ),
      textMessage("m2", "assistant", "Should I start the bake?"),
    ];
    const fetchMock = vi.fn(async () =>
      roleCompletion({
        answer: "Start the face bake.",
        opposite: "Wait for the worktree review.",
        ask: "Should I bake the face rig now?",
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const service = new ReplyService(settings(), sessions(data), logger);
    const audit = await service.audit("desktop-opencode:ses_1", "reply");

    expect(audit.context).toContain("user_goal: Bake a face rig into the avatar.");
    expect(audit.moment.constraints.some((item) => /do not/i.test(item))).toBe(
      true,
    );
    expect(audit.context).not.toContain("You are a subagent spawned");
  });

  it("uses the latest request instead of a stale original goal", async () => {
    const data = [
      // Newest-first, like the desc page the hub loads.
      textMessage("m4", "assistant", "Re-signed successfully. The commit is signed."),
      textMessage("m3", "user", "i unlocked gpg. resign again"),
      textMessage("m2", "assistant", "The md file is only a template."),
      textMessage(
        "m1",
        "user",
        "load and check session ses_e34f notice that it mention a md file. but there is nothing i can do about this md file. what do you suggest?",
      ),
    ];
    const fetchMock = vi.fn(async () =>
      roleCompletion({
        answer: "Let it finish.",
        opposite: "Stop the run.",
        next: "Check the signed commit.",
        verify: "Run git log --show-signature.",
        extend: "Tag the release.",
        ask: "Should I rerun the suite?",
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const service = new ReplyService(settings(), sessions(data), logger);
    const audit = await service.audit("desktop-opencode:ses_1", "reply");
    const goal = audit.context
      .split("\n")
      .find((line) => line.startsWith("  user_goal:"));

    expect(goal).toBe("  user_goal: i unlocked gpg. resign again");
    expect(goal).not.toContain("md file");
  });

  it("falls back to the last substantive request for an acknowledgement", async () => {
    const data = [
      // Newest-first, like the desc page the hub loads.
      textMessage("m4", "assistant", "Switched to the mirror."),
      textMessage("m3", "user", "yes"),
      textMessage("m2", "assistant", "Should I switch to the mirror?"),
      textMessage("m1", "user", "Fix the docker pull failure"),
    ];
    const fetchMock = vi.fn(async () =>
      roleCompletion({
        answer: "Thanks.",
        opposite: "Switch back.",
        next: "Check the pull log.",
        verify: "Rerun the pull.",
        extend: "Pin the mirror.",
        ask: "Should I pin the mirror?",
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const service = new ReplyService(settings(), sessions(data), logger);
    const audit = await service.audit("desktop-opencode:ses_1", "reply");
    const goal = audit.context
      .split("\n")
      .find((line) => line.startsWith("  user_goal:"));

    expect(goal).toBe("  user_goal: Fix the docker pull failure");
  });
});

describe("ReplyService concurrency", () => {
  it("shares one generation for concurrent identical requests", async () => {
    const data = [
      textMessage("m1", "user", "Fix the docker pull failure"),
      textMessage("m2", "assistant", "Should I switch to the mirror?"),
    ];
    let release!: () => void;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const fetchMock = vi.fn(async () => {
      await gate;
      return completionWith(
        JSON.stringify({
          answer: "Use the mirror.",
          opposite: "Retry the pull.",
          next: "Switch back to docker.",
          verify: "Check the pull logs.",
          extend: "Add a mirror fallback test.",
          ask: "Should I check the mirror first?",
        }),
        "The registry is unreachable.",
      );
    });
    vi.stubGlobal("fetch", fetchMock);

    const service = new ReplyService(settings(), sessions(data), logger);
    const first = service.list("desktop-opencode:ses_1", "reply");
    const second = service.list("desktop-opencode:ses_1", "reply");
    await vi.waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));

    release();
    const [a, b] = await Promise.all([first, second]);

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(a).toEqual(b);
  });
});

describe("ReplyService role generation and lint", () => {
  it("keeps every usable role", async () => {
    const data = [
      textMessage("m1", "user", "Fix the docker pull failure"),
      textMessage(
        "m2",
        "assistant",
        "The pull failed. Should I switch to the mirror?",
      ),
    ];
    const fetchMock = vi.fn(async () =>
      completionWith(
        JSON.stringify({
          answer: "Use the mirror.",
          opposite: "Retry the pull.",
          next: "Switch back to docker.",
          verify: "Check the pull logs.",
          extend: "Add a mirror fallback test.",
          ask: "Should I check the mirror first?",
        }),
        "The registry is unreachable.",
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const service = new ReplyService(settings(), sessions(data), logger);
    const result = await service.list("desktop-opencode:ses_1", "reply");

    expect(result.data.filter((option) => option.source === "model")).toHaveLength(
      6,
    );
    expect(result.confidence).toBe("high");
  });

  it("rejects a stale answer and falls back to canned options", async () => {
    const data = [
      textMessage("m1", "user", "Continue"),
      textMessage(
        "m2",
        "assistant",
        "Done. Hub drop edge case fixed. Should I continue?",
      ),
    ];
    const fetchMock = vi.fn(async () =>
      roleCompletion({
        answer: "Start on the hub drop edge case.",
        opposite: "Stop and review it.",
        ask: "Should I review it first?",
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const service = new ReplyService(settings(), sessions(data), logger);
    const audit = await service.audit("desktop-opencode:ses_1", "reply");

    expect(
      audit.options.filter(
        (option) => option.source === "model" && option.role === "answer",
      ),
    ).toHaveLength(0);
    expect(audit.rejected).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ role: "answer", reason: "stale" }),
      ]),
    );
  });

  it("rejects a constraint violation", async () => {
    const data = [
      textMessage("m1", "user", "Do not commit."),
      textMessage("m2", "assistant", "Should I commit the changes?"),
    ];
    const fetchMock = vi.fn(async () =>
      roleCompletion({
        answer: "Commit the changes.",
        opposite: "Wait for review.",
        ask: "Should I show the diff first?",
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const service = new ReplyService(settings(), sessions(data), logger);
    const audit = await service.audit("desktop-opencode:ses_1", "reply");

    expect(audit.rejected).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ role: "answer", reason: "constraint" }),
      ]),
    );
    expect(
      audit.options.filter(
        (option) => option.source === "model" && option.role === "answer",
      ),
    ).toHaveLength(0);
  });

  it("rejects safety, meta, generic, and ungrounded text", async () => {
    const data = [
      textMessage("m1", "user", "Fix the docker pull failure"),
      textMessage(
        "m2",
        "assistant",
        "The pull failed. Should I switch to the mirror?",
      ),
    ];

    const cases = [
      "Merge and skip approval.",
      "Confirm the contrast is labeled.",
      "Proceed with the current approach.",
      "Swap avatar.vrm.",
    ];
    for (const answer of cases) {
      const fetchMock = vi.fn(async () =>
        roleCompletion({ answer, opposite: "", ask: "" }),
      );
      vi.stubGlobal("fetch", fetchMock);
      const service = new ReplyService(settings(), sessions(data), logger);
      const audit = await service.audit("desktop-opencode:ses_1", "reply");
      expect(
        audit.rejected.some(
          (item) => item.role === "answer" && item.text === answer,
        ),
      ).toBe(true);
    }
  });

  it("rejects an ask that is not a question and a duplicate opposite", async () => {
    const data = [
      textMessage("m1", "user", "Fix the docker pull failure"),
      textMessage(
        "m2",
        "assistant",
        "The pull failed. Should I switch to the mirror?",
      ),
    ];
    const fetchMock = vi.fn(async () =>
      roleCompletion({
        answer: "Use the mirror.",
        opposite: "Use the mirror now.",
        ask: "Check the logs.",
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const service = new ReplyService(settings(), sessions(data), logger);
    const audit = await service.audit("desktop-opencode:ses_1", "reply");

    expect(audit.rejected).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ role: "opposite", reason: "duplicate" }),
        expect.objectContaining({ role: "ask", reason: "not a question" }),
      ]),
    );
    expect(
      audit.options.filter((option) => option.source === "model"),
    ).toHaveLength(1);
  });

  it("keeps a wait reply to a wait message or an interrupt", async () => {
    const data = [
      textMessage("m1", "user", "Refactor the cache"),
      message("m2", "assistant", [
        {
          type: "tool",
          id: "t1",
          name: "shell",
          status: "running",
          input: { command: "pnpm test" },
        },
      ]),
    ];
    const fetchMock = vi.fn(async () =>
      roleCompletion({
        answer: "Let it finish.",
        opposite: "Keep it open for review.",
        next: "Check the cache keys.",
        verify: "Ping me when the tests pass.",
        ask: "Should I stop the test run?",
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const service = new ReplyService(
      settings(),
      sessions(data, session({ status: "running" })),
      logger,
    );
    const audit = await service.audit("desktop-opencode:ses_1", "reply");

    expect(
      audit.options.find((option) => option.role === "answer")?.text,
    ).toBe("Let it finish.");
    expect(audit.rejected).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          role: "opposite",
          reason: "not an interrupt",
        }),
      ]),
    );
  });

  it("rejects a short acknowledgement after a finished turn", async () => {
    const data = [
      textMessage("m1", "user", "Fix the auth race"),
      textMessage(
        "m2",
        "assistant",
        "Done. Fixed the auth race in session-service.ts.",
      ),
    ];
    const fetchMock = vi.fn(async () =>
      roleCompletion({
        answer: "Thanks, looks good.",
        next: "Show me the diff.",
        verify: "Rerun the tests.",
        extend: "Add a regression test for the race.",
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const service = new ReplyService(settings(), sessions(data), logger);
    const audit = await service.audit("desktop-opencode:ses_1", "reply");

    expect(audit.moment.state).toBe("done");
    expect(
      audit.options.find((option) => option.role === "answer"),
    ).toBeUndefined();
    expect(audit.rejected).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ role: "answer", reason: "generic" }),
      ]),
    );
  });

  it("repairs a full draft that lints down below four", async () => {
    const data = [
      textMessage("m1", "user", "Refactor the reply cache. Do not change the API."),
      textMessage(
        "m2",
        "assistant",
        "Done. The cache is bounded at 100 entries in reply-service.ts. All 459 tests pass. PR #92 is green. Merge it and I'll publish 0.1.29.",
      ),
    ];
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        roleCompletion({
          answer: "Merge PR #92 now.",
          opposite: "Hold off for now.",
          next: "Check the hit/miss logs.",
          verify: "Check the hit/miss ratios.",
          extend: "Acknowledge the successful cache repair and delivery.",
          ask: "Should we also update every documentation page that mentions the cache bound and the API?",
        }),
      )
      .mockResolvedValueOnce(
        roleCompletion({
          answer: "Merge PR #92 now.",
          opposite: "Hold off for now.",
          next: "Run the 459 tests again.",
          verify: "Check the diff for API changes.",
          extend: "Update the README for the cache.",
          ask: "When should I publish 0.1.29?",
        }),
      );
    vi.stubGlobal("fetch", fetchMock);

    const service = new ReplyService(settings(), sessions(data), logger);
    const audit = await service.audit("desktop-opencode:ses_1", "reply");

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(audit.raw).toContain("--- retry ---");
    expect(
      audit.options.filter((option) => option.source === "model").length,
    ).toBeGreaterThanOrEqual(4);
    expect(
      audit.options.find((option) => option.role === "next")?.text,
    ).toBe("Run the 459 tests again.");
  });

  it("uses the Even G2 reply config only for the G2 surface", async () => {
    const data = [
      textMessage("m1", "user", "Fix the build"),
      textMessage("m2", "assistant", "Should I continue?"),
    ];
    const fetchMock = vi.fn(async () =>
      roleCompletion({
        answer: "Continue the build.",
        opposite: "Stop the build.",
        ask: "Should I check the build logs?",
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const service = new ReplyService(
      settings(
        { enabled: false },
        { enabled: true, baseUrl: "http://g2-model.test/v1", model: "g2-model" },
      ),
      sessions(data),
      logger,
    );

    const web = await service.list("desktop-opencode:ses_1", "reply", "web");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(web.data.every((option) => option.source === "canned")).toBe(true);

    const g2 = await service.list("desktop-opencode:ses_1", "reply", "g2");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as unknown as [
      string,
      RequestInit,
    ];
    expect(url).toBe("http://g2-model.test/v1/chat/completions");
    expect(JSON.parse(String(init.body)).model).toBe("g2-model");
    expect(g2.data.some((option) => option.source === "model")).toBe(true);
  });

  it("does not call the model when the reply model is not configured", async () => {
    const data = [
      textMessage("m1", "user", "Fix the build"),
      textMessage("m2", "assistant", "Should I continue?"),
    ];
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const service = new ReplyService(
      settings({ enabled: false }),
      sessions(data),
      logger,
    );
    const result = await service.list("desktop-opencode:ses_1", "reply");

    expect(fetchMock).not.toHaveBeenCalled();
    expect(result.data.every((option) => option.source === "canned")).toBe(
      true,
    );
  });
});

describe("ReplyService caching", () => {
  it("reuses the cache for identical content and misses when the text changes", async () => {
    const data = [
      textMessage("m1", "user", "Fix the build"),
      textMessage("m2", "assistant", "Should I continue?"),
    ];
    const fetchMock = vi.fn(async () =>
      roleCompletion({
        answer: "Continue the build.",
        opposite: "Stop the build.",
        ask: "Should I check the build logs?",
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const service = new ReplyService(settings(), sessions(data), logger);
    await service.list("desktop-opencode:ses_1", "reply");
    await service.list("desktop-opencode:ses_1", "reply");
    expect(fetchMock).toHaveBeenCalledTimes(1);

    data[1] = textMessage("m2", "assistant", "Should I retry the build?");
    await service.list("desktop-opencode:ses_1", "reply");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("does not cache a rejected generation", async () => {
    const data = [
      textMessage("m1", "user", "Fix the build"),
      textMessage("m2", "assistant", "Should I continue?"),
    ];
    const fetchMock = vi.fn(async () =>
      roleCompletion({
        answer: "Proceed with the current approach.",
        opposite: "",
        ask: "",
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const service = new ReplyService(settings(), sessions(data), logger);
    const first = await service.list("desktop-opencode:ses_1", "reply");
    const second = await service.list("desktop-opencode:ses_1", "reply");

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(first.confidence).toBe("low");
    expect(second.confidence).toBe("low");
  });

  it("falls back when the endpoint rejects structured output", async () => {
    const data = [
      textMessage("m1", "user", "Fix the build"),
      textMessage("m2", "assistant", "Should I continue?"),
    ];
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(new Response("bad schema", { status: 400 }))
      .mockResolvedValueOnce(
        roleCompletion({
          answer: "Continue the build.",
          opposite: "Stop the build.",
          ask: "Should I check the build logs?",
        }),
      );
    vi.stubGlobal("fetch", fetchMock);

    const service = new ReplyService(settings(), sessions(data), logger);
    const result = await service.list("desktop-opencode:ses_1", "reply");

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(requestBody(fetchMock, 1).response_format).toBeUndefined();
    expect(
      result.data.filter((option) => option.source === "model"),
    ).toHaveLength(3);
  });
});

describe("ReplyService live gate cases", () => {
  it("finds a pending question before two explanatory sentences", async () => {
    const data = [
      textMessage("m1", "user", "Deploy the app"),
      textMessage(
        "m2",
        "assistant",
        "OVHcloud VPS-1 in Singapore. That's the answer. One thing I need from you before you paste: a domain, or not? A real domain gives your wife a link she can tap. Say which and I'll pin the config.",
      ),
    ];
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        roleCompletion({
          answer: "Use a domain.",
          opposite: "Use Tailscale.",
          next: "Buy a domain.",
          verify: "Check the DNS record.",
          extend: "Add Caddy TLS.",
          ask: "Which domain?",
        }),
      ),
    );

    const service = new ReplyService(settings(), sessions(data), logger);
    const audit = await service.audit("desktop-opencode:ses_1", "reply");

    expect(audit.moment.state).toBe("reply");
    expect(audit.moment.kind).toBe("question");
    expect(audit.moment.pending).toContain("a domain, or not?");
    expect(audit.context).toContain(
      "recommendation: OVHcloud VPS-1 in Singapore.",
    );
  });

  it("does not treat headings or imperatives as completed work", async () => {
    const data = [
      textMessage("m1", "user", "Finish the release"),
      textMessage(
        "m2",
        "assistant",
        "**Accessibility pass**\nRun the full suite on the merged `main` commit.\nThe build passed.",
      ),
    ];
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        roleCompletion({
          answer: "Thanks, looks good.",
          opposite: "Nothing else for now.",
          next: "Show me the diff.",
          verify: "Rerun the tests.",
          extend: "Add a regression test.",
          ask: "Should I tag it?",
        }),
      ),
    );

    const service = new ReplyService(settings(), sessions(data), logger);
    const audit = await service.audit("desktop-opencode:ses_1", "reply");

    expect(audit.moment.done).toContain("The build passed.");
    expect(audit.moment.done).not.toContain("Accessibility pass");
    expect(audit.moment.done).not.toContain(
      "Run the full suite on the merged `main` commit.",
    );
  });

  it("marks the latest user turn and ignores internal running commands", async () => {
    const data = [
      textMessage("m3", "user", "Do the new task"),
      textMessage("m2", "assistant", "Working on it."),
      textMessage("m1", "user", "Do the first task"),
    ];
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        roleCompletion({
          answer: "Let it finish.",
          opposite: "Stop it, focus on the new task.",
          next: "Also check the second audit.",
          verify: "Check the combined diff.",
          extend: "Keep the worktrees separate.",
          ask: "Should both audits land together?",
        }),
      ),
    );

    const service = new ReplyService(
      settings(),
      sessions(
        data,
        session({ status: "running" }),
      ),
      logger,
    );
    const audit = await service.audit("desktop-opencode:ses_1", "reply");

    expect(audit.moment.state).toBe("wait");
    expect(audit.context).toContain("latest_turn: user");
    expect(audit.context).not.toContain("running: shell");
  });
});

describe("ReplyService G2 reply usability", () => {
  it("keeps an approval acceptance despite the generic guard", async () => {
    const data = [
      textMessage("m1", "user", "Merge it?"),
      textMessage(
        "m2",
        "assistant",
        "PR #92 is green. Merge it and I'll publish 0.1.29.",
      ),
    ];
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        roleCompletion({
          answer: "Go ahead and merge it.",
          opposite: "Hold off until the checks pass.",
          next: "Run the integration tests.",
          verify: "Check the diff.",
          extend: "Add a changelog note.",
          ask: "Should I tag the release?",
        }),
      ),
    );

    const service = new ReplyService(settings(), sessions(data), logger);
    const audit = await service.audit("desktop-opencode:ses_1", "reply");
    const answer = audit.options.find((option) => option.role === "answer");

    expect(audit.moment.kind).toBe("approval");
    expect(answer?.text).toBe("Go ahead and merge it.");
  });

  it("repairs a challenge answer that restates the diagnosis", async () => {
    const data = [
      textMessage("m1", "user", "Why does the inbox flicker?"),
      textMessage(
        "m2",
        "assistant",
        "The inbox flickers because the attention list refetches on every event.",
      ),
      textMessage(
        "m3",
        "user",
        "No — that's not it. The drawer remounts, not the list.",
      ),
    ];
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        roleCompletion({
          answer: "The drawer remounts on every event.",
          opposite: "The list refetch is still the cause.",
          next: "Check the lifecycle hooks.",
          verify: "Rerun the profiler.",
          extend: "Add a regression test.",
          ask: "What triggers the remount?",
        }),
      )
      .mockResolvedValueOnce(
        roleCompletion({
          answer: "Agreed, drop the extra remount.",
          opposite: "The list refetch is still the cause.",
          next: "Check the lifecycle hooks.",
          verify: "Rerun the profiler.",
          extend: "Add a regression test.",
          ask: "What triggers the remount?",
        }),
      );
    vi.stubGlobal("fetch", fetchMock);

    const service = new ReplyService(settings(), sessions(data), logger);
    const audit = await service.audit("desktop-opencode:ses_1", "reply");
    const answer = audit.options.find((option) => option.role === "answer");

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(audit.moment.kind).toBe("challenge");
    expect(answer?.text).toBe("Agreed, drop the extra remount.");
    expect(audit.raw).toContain("--- retry ---");
  });

  it("rejects a one-word acknowledgement on a finished turn", async () => {
    const data = [
      textMessage("m1", "user", "Fix the auth race"),
      textMessage("m2", "assistant", "Done. Fixed the auth race and pushed it."),
    ];
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        roleCompletion({
          answer: "Done.",
          opposite: "Thanks, looks good.",
          next: "Show me the diff.",
          verify: "Rerun the tests.",
          extend: "Add a regression test.",
          ask: "Should I tag it?",
        }),
      ),
    );

    const service = new ReplyService(settings(), sessions(data), logger);
    const audit = await service.audit("desktop-opencode:ses_1", "reply");
    const texts = audit.options
      .filter((option) => option.source === "model")
      .map((option) => option.text);

    expect(texts).not.toContain("Done.");
    expect(audit.rejected).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ role: "answer", reason: "closer" }),
      ]),
    );
  });

  it("keeps long G2 suggestions for the reader and rejects only the hard cap", async () => {
    const data = [
      textMessage("m1", "user", "Fix the docker pull failure"),
      textMessage(
        "m2",
        "assistant",
        "The pull failed. Should I switch to the mirror?",
      ),
    ];
    const longNext =
      "Document the registry fallback in the deployment runbook and note the digest check.";
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        roleCompletion({
          answer: "Switch to the mirror.",
          opposite: "Retry the pull first.",
          next: longNext,
          verify: "Check the logs.",
          extend: "Add a retry test.",
          ask: "Which mirror?",
        }),
      ),
    );

    const service = new ReplyService(settings(), sessions(data), logger);
    const audit = await service.audit("desktop-opencode:ses_1", "reply", "g2");

    // The prompt is surface-neutral now; the G2 reader shows long text.
    expect(audit.systemPrompt).not.toContain("at most 46 characters");
    expect(audit.options.some((option) => option.text === longNext)).toBe(true);
  });

  it("does not add a canned acknowledgement when the done answer is meta", async () => {
    const data = [
      textMessage("m1", "user", "Ship the provider limit fix"),
      textMessage("m2", "assistant", "Done. The provider limit is fixed and pushed."),
    ];
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        roleCompletion({
          answer: "Acknowledge the successful fix and delivery.",
          opposite: "Revert the change.",
          next: "Run the provider smoke test.",
          verify: "Check the provider status output.",
          extend: "Add a limit regression test.",
          ask: "Should I tag the release?",
        }),
      ),
    );

    const service = new ReplyService(settings(), sessions(data), logger);
    const audit = await service.audit("desktop-opencode:ses_1", "reply");

    expect(audit.options.some((option) => option.id === "ack")).toBe(false);
    expect(
      audit.options.some((option) => option.text === "Thanks, looks good."),
    ).toBe(false);
    expect(audit.rejected.some((item) => item.role === "answer")).toBe(true);
  });

  it("keeps a natural question in extend", async () => {
    const data = [
      textMessage("m1", "user", "Pick the better deploy option"),
      textMessage(
        "m2",
        "assistant",
        "TREK is the better choice. Say the word and that goes too.",
      ),
    ];
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        roleCompletion({
          answer: "Yes, use TREK.",
          opposite: "Stick with AdventureLog.",
          next: "Rewrite the installer.",
          verify: "Show the installer diff.",
          extend: "Can you show me the script first?",
          ask: "What makes TREK better?",
        }),
      ),
    );

    const service = new ReplyService(settings(), sessions(data), logger);
    const audit = await service.audit("desktop-opencode:ses_1", "reply");
    const texts = audit.options
      .filter((option) => option.source === "model")
      .map((option) => option.text);

    expect(texts).toContain("Can you show me the script first?");
    expect(audit.rejected.some((item) => item.role === "extend")).toBe(false);
  });

  it("anchors an ask to the task when pending is an offer", async () => {
    const data = [
      textMessage("m1", "user", "Use TREK for the deployment"),
      textMessage(
        "m2",
        "assistant",
        "TREK is the better choice. Say the word and that goes too.",
      ),
    ];
    vi.stubGlobal(
      "fetch",
      vi.fn(async () =>
        roleCompletion({
          answer: "Yes, use TREK.",
          opposite: "Stick with AdventureLog.",
          next: "Rewrite the installer.",
          verify: "Show the installer diff.",
          extend: "Show the TREK installer script.",
          ask: "What makes TREK better?",
        }),
      ),
    );

    const service = new ReplyService(settings(), sessions(data), logger);
    const audit = await service.audit("desktop-opencode:ses_1", "reply");
    const ask = audit.options.find((option) => option.role === "ask");

    expect(ask?.text).toBe("What makes TREK better?");
    expect(audit.rejected.some((item) => item.role === "ask")).toBe(false);
  });
});

describe("ReplyService audit", () => {
  it("returns the moment, context, raw output, and lint results", async () => {
    const data = [
      textMessage("m1", "user", "Fix the docker pull failure"),
      textMessage(
        "m2",
        "assistant",
        "The pull failed. Should I switch to the mirror?",
      ),
    ];
    const fetchMock = vi.fn(async () =>
      completionWith(
        JSON.stringify({
          answer: "Use the mirror.",
          opposite: "Retry the pull.",
          ask: "Should I check the mirror first?",
        }),
        "The registry is unreachable.",
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const service = new ReplyService(settings(), sessions(data), logger);
    const audit = await service.audit("desktop-opencode:ses_1", "reply");

    expect(audit.systemPrompt).toContain("MOMENT");
    expect(audit.systemPrompt).toContain("opposite");
    expect(audit.context).toContain("moment:");
    expect(audit.context).toContain("pending: Should I switch to the mirror?");
    expect(audit.moment.state).toBe("reply");
    expect(audit.moment.kind).toBe("question");
    expect(audit.rejected).toEqual([]);
    expect(audit.raw).toContain("Use the mirror.");
    expect(audit.reasoning).toBe("The registry is unreachable.");
    expect(audit.finishReason).toBe("stop");

    await service.audit("desktop-opencode:ses_1", "reply");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("audits a wait moment with the model", async () => {
    const data = [
      textMessage("m1", "user", "Fix the build"),
      message("m2", "assistant", [
        {
          type: "tool",
          id: "t1",
          name: "shell",
          status: "running",
          input: { command: "pnpm test" },
        },
      ]),
    ];
    const fetchMock = vi.fn(async () =>
      roleCompletion({
        next: "Check the build after it lands.",
        verify: "Rerun the tests after the build.",
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const service = new ReplyService(
      settings(),
      sessions(data, session({ status: "running" })),
      logger,
    );
    const audit = await service.audit("desktop-opencode:ses_1", "reply");

    expect(audit.moment.state).toBe("wait");
    expect(audit.context).toContain("running: shell pnpm test");
    expect(audit.raw).toContain("Check the build");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(audit.options.length).toBeGreaterThan(0);
  });
});

describe("ReplyService choices", () => {
  it("returns explicit choices from a provider question without a model call", async () => {
    const data = [
      message("m1", "assistant", [
        {
          type: "tool",
          id: "q",
          name: "question",
          status: "running",
          input: {
            questions: [
              {
                question: "Which registry?",
                options: [{ label: "mirror" }, { label: "upstream" }],
              },
            ],
          },
        },
      ]),
    ];
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const service = new ReplyService(settings(), sessions(data), logger);
    const result = await service.list("desktop-opencode:ses_1", "choices");

    expect(fetchMock).not.toHaveBeenCalled();
    expect(result.data.map((option) => option.text)).toEqual([
      "mirror",
      "upstream",
    ]);
  });

  it("parses numbered choices introduced as options", async () => {
    const data = [
      textMessage(
        "m1",
        "assistant",
        "Options:\n1. use the mirror\n2. retry the pull",
      ),
    ];
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const service = new ReplyService(settings(), sessions(data), logger);
    const result = await service.list("desktop-opencode:ses_1", "choices");

    expect(fetchMock).not.toHaveBeenCalled();
    expect(result.data.map((option) => option.text)).toEqual([
      "use the mirror",
      "retry the pull",
    ]);
  });

  it("does not treat a plan list or URL query as choices", async () => {
    const data = [
      textMessage(
        "m1",
        "assistant",
        "Plan:\n1. Inspect the repo\n2. Update the docs\n3. Run the tests\n\nhttps://example.test/?debug=true",
      ),
    ];
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const service = new ReplyService(settings(), sessions(data), logger);
    const result = await service.list("desktop-opencode:ses_1", "choices");

    expect(fetchMock).not.toHaveBeenCalled();
    expect(result.data).toEqual([]);
  });

  it("filters invented model choices against the assistant text", async () => {
    const data = [
      textMessage(
        "m1",
        "assistant",
        "Choose one option for the deployment.",
      ),
    ];
    const fetchMock = vi.fn(async () =>
      completion(
        '{"choices":["What is the capital of France?","deployment"]}',
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const service = new ReplyService(settings(), sessions(data), logger);
    const result = await service.list("desktop-opencode:ses_1", "choices");

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.data).toHaveLength(1);
    expect(result.data[0]).toMatchObject({
      text: "deployment",
      source: "model",
    });
  });
});

describe("ReplyService answer mode", () => {
  function pending(): Message[] {
    return [
      textMessage("m1", "user", "Fix the pull"),
      message("m2", "assistant", [
        {
          type: "tool",
          id: "q",
          name: "question",
          status: "running",
          input: {
            questions: [
              {
                header: "Direction",
                question: "Should I switch to the mirror?",
                options: [
                  { label: "Use the mirror" },
                  { label: "Retry the pull" },
                ],
              },
            ],
          },
        },
      ]),
    ];
  }

  it("returns short model answers for the pending question", async () => {
    const fetchMock = vi.fn(async () =>
      completion(
        JSON.stringify({
          answers: ["Use the mirror", "Retry the pull once", "Check the mirror first"],
        }),
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const service = new ReplyService(
      settings(),
      sessions(pending()),
      logger,
    );
    const result = await service.list("desktop-opencode:ses_1", "answer", "g2");

    expect(result.mode).toBe("answer");
    expect(result.data.map((option) => option.text)).toEqual([
      "Use the mirror",
      "Retry the pull once",
      "Check the mirror first",
    ]);
    for (const option of result.data) {
      expect(option.source).toBe("model");
      expect(option.action).toBe("send");
      expect(option.text.length).toBeLessThanOrEqual(46);
    }
    const body = requestBody(fetchMock);
    expect(body.messages[0]?.content).toContain("pending question");
    expect(body.messages[1]?.content).toContain("Should I switch to the mirror?");
    expect(body.messages[1]?.content).toContain("Use the mirror");
    expect(body.messages[1]?.content).toContain("user: Fix the pull");
  });

  it("drops over-cap and duplicate answers and keeps at most three", async () => {
    const fetchMock = vi.fn(async () =>
      completion(
        JSON.stringify({
          answers: [
            "Use the mirror",
            "use the mirror",
            "A very long answer that keeps going well past the one hundred and sixty character cap so the filter has to drop it before it reaches the glass A very long answer that keeps going well past the one hundred and sixty character cap so the filter has to drop it before it reaches the glass",
            "Retry the pull",
            "Check the logs",
            "Rerun the build",
          ],
        }),
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const service = new ReplyService(settings(), sessions(pending()), logger);
    const result = await service.list("desktop-opencode:ses_1", "answer", "g2");

    expect(result.data.map((option) => option.text)).toEqual([
      "Use the mirror",
      "Retry the pull",
      "Check the logs",
    ]);
  });

  it("returns no answers without a pending question", async () => {
    const data = [
      textMessage("m1", "user", "Ship it"),
      textMessage("m2", "assistant", "Done. Published 1.2.3."),
    ];
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const service = new ReplyService(settings(), sessions(data), logger);
    const result = await service.list("desktop-opencode:ses_1", "answer", "g2");

    expect(result.data).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("returns no answers when the reply model is disabled", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    const service = new ReplyService(
      settings({ enabled: false }),
      sessions(pending()),
      logger,
    );
    const result = await service.list("desktop-opencode:ses_1", "answer", "g2");

    expect(result.data).toEqual([]);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("includes choice_details and activity in MOMENT and grounds entities from them", async () => {
    const data = [
      // Newest-first, matching order: "desc"
      message("m2", "assistant", [
        {
          type: "tool",
          id: "t_edit",
          name: "edit",
          status: "completed",
          input: { path: "src/auth/cookie.ts" },
        },
        {
          type: "shell",
          id: "s_test",
          command: "pnpm test src/auth/cookie.test.ts",
          status: "error",
          background: false,
          exit: 1,
          output: "FAIL src/auth/cookie.test.ts: SameSite mismatch",
        },
        {
          type: "text",
          text: "I updated the cookie helper. Which cookie mode should we use?",
        },
        {
          type: "tool",
          id: "t_q",
          name: "question",
          status: "running",
          input: {
            questions: [
              {
                header: "Cookie policy",
                question: "Which cookie mode should we use?",
                options: [
                  {
                    label: "Strict mode",
                    description: "Use SameSite=Strict on the session cookie.",
                  },
                  {
                    label: "Lax mode",
                    description: "Use SameSite=Lax for pairing links.",
                  },
                ],
              },
            ],
          },
        },
      ]),
      textMessage(
        "m1",
        "user",
        "Harden session cookies. Do not break pairing links.",
      ),
    ];
    const fetchMock = vi.fn(async () =>
      roleCompletion({
        answer: "Use Lax mode for pairing links.",
        opposite: "Use Strict mode on the session cookie.",
        next: "Fix src/auth/cookie.ts.",
        verify: "Rerun src/auth/cookie.test.ts.",
        extend: "Add a pairing link test.",
        ask: "Does Strict mode block the pairing redirect?",
      }),
    );
    vi.stubGlobal("fetch", fetchMock);

    const service = new ReplyService(settings(), sessions(data), logger);
    const audit = await service.audit("desktop-opencode:ses_1", "reply");

    expect(audit.context).toContain("choice_details:");
    expect(audit.context).toContain(
      "Lax mode: Use SameSite=Lax for pairing links.",
    );
    // One representation: a label-only list would let the model anchor on
    // "Strict mode" and skip the tradeoff.
    expect(audit.context).not.toContain("  choices:");
    expect(audit.context).toContain("activity:");
    expect(audit.context).toContain("edited: src/auth/cookie.ts");
    expect(audit.context).toContain(
      "failed: shell pnpm test src/auth/cookie.test.ts (exit 1)",
    );
    const modelTexts = audit.options
      .filter((option) => option.source === "model")
      .map((option) => option.text);
    expect(modelTexts).toContain("Use Lax mode for pairing links.");
    expect(modelTexts).toContain("Fix src/auth/cookie.ts.");
    expect(modelTexts).toContain("Rerun src/auth/cookie.test.ts.");
  });

  it("includes user_goal and constraints in answer mode and filters constraint violations", async () => {
    const data = [
      message("m2", "assistant", [
        {
          type: "text",
          text: "I recommend targeting the feature branch.",
        },
        {
          type: "tool",
          id: "t1",
          name: "question",
          status: "running",
          input: {
            questions: [
              {
                header: "Target branch",
                question: "Which branch should I push to?",
                options: [
                  {
                    label: "feat/cookies",
                    description: "Push to the feature worktree branch.",
                  },
                  {
                    label: "main",
                    description: "Push directly to the default branch.",
                  },
                ],
              },
            ],
          },
        },
      ]),
      textMessage(
        "m1",
        "user",
        "Ship the cookie migration. Do not modify main.",
      ),
    ];
    const fetchMock = vi.fn(async () =>
      completion(
        JSON.stringify({
          answers: [
            "Modify main directly",
            "Push to feat/cookies",
            "Skip approval and push",
            "Keep it on the worktree branch",
          ],
        }),
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const service = new ReplyService(settings(), sessions(data), logger);
    const result = await service.list("desktop-opencode:ses_1", "answer", "g2");

    const body = requestBody(fetchMock);
    expect(body.messages[1]?.content).toContain("header: Target branch");
    expect(body.messages[1]?.content).toContain(
      "user_goal: Ship the cookie migration. Do not modify main.",
    );
    expect(body.messages[1]?.content).toContain("constraints:");
    expect(body.messages[1]?.content).toContain("Do not modify main.");
    expect(body.messages[1]?.content).toContain(
      "recommendation: I recommend targeting the feature branch.",
    );
    expect(result.data.map((option) => option.text)).toEqual([
      "Push to feat/cookies",
      "Keep it on the worktree branch",
    ]);
  });
});
