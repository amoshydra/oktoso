import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { ResourceUpdatedNotificationSchema } from "@modelcontextprotocol/sdk/types.js";
import { afterEach, describe, expect, it, vi } from "vitest";
import type {
  Attention,
  AttentionPage,
  AutomationApproval,
  AutomationView,
  Handoff,
  HubEvent,
  MessagePage,
  Provider,
  QuestionPrompt,
  SendInput,
  Session,
  SessionPage,
} from "@amoshydra/oktoso-contracts";
import {
  createOktosoMcpServer,
  type McpHubApi,
  type OktosoMcpOptions,
} from "./server";

const provider: Provider = {
  id: "opencode",
  type: "opencode",
  name: "opencode",
  baseUrl: "http://127.0.0.1:4096",
  enabled: true,
  status: "online",
  capabilities: {
    list: true,
    read: true,
    send: true,
    steer: false,
    queue: false,
    create: true,
    stream: true,
    interrupt: true,
    compact: true,
    permissions: true,
    forms: true,
    attachments: false,
    attach: true,
    files: false,
    branches: false,
    fork: true,
    retry: false,
    undo: false,
    redo: false,
    branchEdit: false,
    move: true,
    restoreFiles: false,
    shells: true,
    search: false,
    options: true,
    directory: true,
    markRead: true,
    rename: true,
    delete: true,
  },
};

const session: Session = {
  ref: "opencode:ses_abc",
  providerID: "opencode",
  nativeID: "ses_abc",
  title: "Fix the auth race",
  status: "idle",
  unread: false,
  updatedAt: 1,
  createdAt: 1,
};

const attention: Attention = {
  id: "attention-1",
  sessionRef: "opencode:ses_abc",
  type: "permission",
  priority: "blocking",
  title: "Run shell command",
  summary: "git push --force origin main",
  createdAt: 1,
  actions: [{ id: "allow_once", label: "Allow once" }],
};

const automationView: AutomationView = {
  enabled: true,
  paused: false,
  dryRun: true,
  templates: [],
  watchers: [],
  pausedWatchers: [],
  runs: [],
  approvals: [],
  allowedShapes: [],
};

function fakeApi(overrides: Partial<McpHubApi> = {}): McpHubApi {
  const api: McpHubApi = {
    providers: vi.fn(async () => [provider]),
    checkProvider: vi.fn(async () => ({
      status: "online" as const,
      latencyMs: 12,
    })),
    sessions: vi.fn(
      async (): Promise<SessionPage> => ({
        data: [session],
        cursor: { next: null, previous: null },
      }),
    ),
    session: vi.fn(async () => session),
    messages: vi.fn(
      async (): Promise<MessagePage> => ({
        data: [],
        cursor: { next: null, previous: null },
      }),
    ),
    proposeHandoff: vi.fn(async () => {
      throw new Error("not implemented");
    }),
    replyHandoff: vi.fn(async () => {
      throw new Error("not implemented");
    }),
    handoffs: vi.fn(async () => []),
    question: vi.fn(async (): Promise<QuestionPrompt | null> => null),
    attention: vi.fn(
      async (): Promise<AttentionPage> => ({ data: [attention] }),
    ),
    sendMessage: vi.fn(async () => ({ accepted: true })),
    createSession: vi.fn(async () => session),
    interrupt: vi.fn(async () => undefined),
    markRead: vi.fn(async () => undefined),
    actOnAttention: vi.fn(async () => undefined),
    automation: vi.fn(async () => automationView),
    automationRuns: vi.fn(async () => []),
    approvals: vi.fn(async () => []),
    setAutomation: vi.fn(async () => automationView),
    setWatcherPaused: vi.fn(async () => automationView),
    actOnApproval: vi.fn(async () => undefined),
    ...overrides,
  };
  return api;
}

async function connect(
  api: McpHubApi,
  allowWrite = false,
  options: Partial<OktosoMcpOptions> = {},
) {
  const [clientTransport, serverTransport] =
    InMemoryTransport.createLinkedPair();
  const server = createOktosoMcpServer({
    api,
    version: "test",
    allowWrite,
    ...options,
  });
  await server.connect(serverTransport);

  const client = new Client({ name: "test", version: "1.0.0" });
  await client.connect(clientTransport);

  return {
    client,
    server,
    close: async () => {
      await client.close();
      await server.close();
    },
  };
}

function toolText(result: unknown): string {
  const content = (result as { content?: Array<{ text?: string }> }).content;
  return content?.[0]?.text ?? "";
}

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("Oktoso MCP server", () => {
  it("exposes read tools and hides writes by default", async () => {
    const { client, close } = await connect(fakeApi());
    try {
      const { tools } = await client.listTools();
      const names = tools.map((tool) => tool.name);
      expect(names).toContain("providers_list");
      expect(names).toContain("providers_check");
      expect(names).toContain("sessions_messages");
      expect(names).toContain("attention_list");
      expect(names).toContain("handoff_reply");
      expect(names).toContain("handoffs_inbox");
      expect(names).not.toContain("sessions_send");
      expect(names).not.toContain("attention_act");
    } finally {
      await close();
    }
  });

  it("passes session filters through to the hub", async () => {
    const api = fakeApi();
    const { client, close } = await connect(api);
    try {
      const result = await client.callTool({
        name: "sessions_list",
        arguments: { provider: "opencode", limit: 5 },
      });
      expect(api.sessions).toHaveBeenCalledWith({
        provider: "opencode",
        limit: 5,
      });
      expect(toolText(result)).toContain("Fix the auth race");
    } finally {
      await close();
    }
  });

  it("infers the handoff source from the OpenCode session env", async () => {
    vi.stubEnv("OPENCODE_SESSION_ID", "ses_abc");
    const api = fakeApi({
      proposeHandoff: vi.fn(async () => ({ id: "hnd_1" }) as Handoff),
    });
    const { client, close } = await connect(api);
    try {
      const result = await client.callTool({
        name: "handoff_propose",
        arguments: {
          targetRef: "opencode:ses_target",
          message: "Confirm the lease was released.",
        },
      });
      expect(result.isError).toBeUndefined();
      expect(api.proposeHandoff).toHaveBeenCalledWith(
        expect.objectContaining({
          sourceRef: "opencode:ses_abc",
          createdByRef: "opencode:ses_abc",
        }),
      );
    } finally {
      await close();
    }
  });

  it("accepts a full caller ref from the environment", async () => {
    vi.stubEnv("OPENCODE_SESSION_ID", "");
    vi.stubEnv("OKTOSO_SESSION_REF", "opencode:ses_abc");
    const api = fakeApi({
      proposeHandoff: vi.fn(async () => ({ id: "hnd_1" }) as Handoff),
    });
    const { client, close } = await connect(api);
    try {
      const result = await client.callTool({
        name: "handoff_propose",
        arguments: {
          targetRef: "opencode:ses_target",
          message: "Confirm the lease was released.",
        },
      });
      expect(result.isError).toBeUndefined();
      expect(api.proposeHandoff).toHaveBeenCalledWith(
        expect.objectContaining({ sourceRef: "opencode:ses_abc" }),
      );
    } finally {
      await close();
    }
  });

  it("replies to a handoff with the calling source", async () => {
    vi.stubEnv("OPENCODE_SESSION_ID", "ses_abc");
    const api = fakeApi({
      replyHandoff: vi.fn(async () => ({ id: "hnd_reply" }) as Handoff),
    });
    const { client, close } = await connect(api);
    try {
      const result = await client.callTool({
        name: "handoff_reply",
        arguments: {
          handoffId: "hnd_parent",
          message: "The lease was released.",
          evidence: "lease ae0e52fd",
        },
      });
      expect(result.isError).toBeUndefined();
      expect(api.replyHandoff).toHaveBeenCalledWith(
        expect.objectContaining({
          handoffId: "hnd_parent",
          sourceRef: "opencode:ses_abc",
          createdBy: "agent",
          createdByRef: "opencode:ses_abc",
          message: "The lease was released.",
          evidence: "lease ae0e52fd",
        }),
      );
    } finally {
      await close();
    }
  });

  it("lists inbound handoffs for the calling session", async () => {
    vi.stubEnv("OPENCODE_SESSION_ID", "ses_abc");
    const api = fakeApi({
      handoffs: vi.fn(async () => [
        {
          id: "hnd_parent",
          sourceRef: "opencode:ses_target",
          sourceTitle: "GPU Orchestrator",
          targetRef: "opencode:ses_abc",
          targetTitle: "3D Kitchen",
          targetProviderID: "opencode",
          message: "Did the lease release?",
          status: "sent" as const,
          createdAt: 1,
          updatedAt: 1,
          sentAt: 1,
        },
      ]),
    });
    const { client, close } = await connect(api);
    try {
      const result = await client.callTool({
        name: "handoffs_inbox",
        arguments: {},
      });
      expect(result.isError).toBeUndefined();
      expect(api.handoffs).toHaveBeenCalledWith({
        targetRef: "opencode:ses_abc",
        status: "sent",
      });
      expect(toolText(result)).toContain("Did the lease release?");
    } finally {
      await close();
    }
  });

  it("explains the sourceRef fallback when no caller is available", async () => {
    vi.stubEnv("OPENCODE_SESSION_ID", "");
    vi.stubEnv("OKTOSO_SESSION_REF", "");
    const api = fakeApi();
    const { client, close } = await connect(api);
    try {
      const result = await client.callTool({
        name: "handoff_propose",
        arguments: {
          targetRef: "opencode:ses_target",
          message: "Confirm the lease was released.",
        },
      });
      expect(result.isError).toBe(true);
      expect(toolText(result)).toContain("Pass sourceRef");
    } finally {
      await close();
    }
  });

  it("proposes a handoff with agent provenance and evidence", async () => {
    const api = fakeApi({
      proposeHandoff: vi.fn(async () => ({ id: "hnd_1" }) as Handoff),
    });
    const { client, close } = await connect(api);
    try {
      const result = await client.callTool({
        name: "handoff_propose",
        arguments: {
          sourceRef: "opencode:ses_abc",
          targetRef: "opencode:ses_target",
          message: "Fix the queue leak",
          reason: "It blocks every later request",
          evidence: "queue entry 90",
        },
      });
      expect(result.isError).toBeUndefined();
      expect(api.proposeHandoff).toHaveBeenCalledWith(
        expect.objectContaining({
          sourceRef: "opencode:ses_abc",
          targetRef: "opencode:ses_target",
          message: "Fix the queue leak",
          reason: "It blocks every later request",
          evidence: "queue entry 90",
          createdBy: "agent",
          createdByRef: "opencode:ses_abc",
        }),
      );
    } finally {
      await close();
    }
  });

  it("enables write tools and defaults answer source to choice", async () => {
    const api = fakeApi();
    const { client, close } = await connect(api, true);
    try {
      const { tools } = await client.listTools();
      expect(tools.map((tool) => tool.name)).toContain("sessions_send");

      const result = await client.callTool({
        name: "sessions_send",
        arguments: {
          ref: "opencode:ses_abc",
          text: "Use option A",
          idempotencyKey: "key-1",
          answer: {
            questionId: "q1",
            messageId: "m1",
            revision: "r1",
            choiceId: "a",
          },
        },
      });

      expect(result.isError).toBeUndefined();
      expect(api.sendMessage).toHaveBeenCalledWith(
        "opencode:ses_abc",
        {
          text: "Use option A",
          answer: {
            questionId: "q1",
            messageId: "m1",
            revision: "r1",
            choiceId: "a",
            source: "choice",
          },
        },
        { idempotencyKey: "key-1" },
      );

      await client.callTool({
        name: "sessions_send",
        arguments: {
          ref: "opencode:ses_abc",
          text: "Ship it",
          answer: {
            questionId: "q1",
            messageId: "m1",
            revision: "r1",
          },
        },
      });
      expect(api.sendMessage).toHaveBeenLastCalledWith(
        "opencode:ses_abc",
        {
          text: "Ship it",
          answer: {
            questionId: "q1",
            messageId: "m1",
            revision: "r1",
            source: "text",
          },
        },
        { idempotencyKey: undefined },
      );
    } finally {
      await close();
    }
  });

  it("requires confirmation before approving attention", async () => {
    const api = fakeApi();
    const { client, close } = await connect(api, true);
    try {
      const denied = await client.callTool({
        name: "attention_act",
        arguments: { attentionId: "attention-1", action: "allow_once" },
      });
      expect(denied.isError).toBe(true);
      expect(toolText(denied)).toContain("Confirmation required");
      expect(api.actOnAttention).not.toHaveBeenCalled();

      const allowed = await client.callTool({
        name: "attention_act",
        arguments: {
          attentionId: "attention-1",
          action: "allow_once",
          confirm: true,
        },
      });
      expect(allowed.isError).toBeUndefined();
      expect(api.actOnAttention).toHaveBeenCalledWith(
        "attention-1",
        "allow_once",
        {},
      );
    } finally {
      await close();
    }
  });

  it("refuses to act on the calling OpenCode session", async () => {
    const api = fakeApi();
    const { client, close } = await connect(api, true);
    try {
      const result = await client.callTool({
        name: "sessions_send",
        arguments: { ref: "opencode:ses_caller", text: "hello" },
        _meta: { "ai.opencode/sessionID": "ses_caller" },
      });
      expect(result.isError).toBe(true);
      expect(toolText(result)).toContain("Refusing to act");
      expect(api.sendMessage).not.toHaveBeenCalled();
    } finally {
      await close();
    }
  });

  it("returns tool errors instead of throwing", async () => {
    const api = fakeApi({
      sessions: vi.fn(async () => {
        throw new Error("hub is offline");
      }),
    });
    const { client, close } = await connect(api);
    try {
      const result = await client.callTool({
        name: "sessions_list",
        arguments: {},
      });
      expect(result.isError).toBe(true);
      expect(toolText(result)).toContain("hub is offline");
    } finally {
      await close();
    }
  });

  it("serves resources and notifies subscribers", async () => {
    const listeners = new Set<(event: HubEvent) => void>();
    const events = {
      subscribe(listener: (event: HubEvent) => void) {
        listeners.add(listener);
        return () => {
          listeners.delete(listener);
        };
      },
    };
    const { client, close } = await connect(fakeApi(), false, { events });
    try {
      const listed = await client.listResources();
      expect(listed.resources.map((resource) => resource.uri)).toEqual(
        expect.arrayContaining([
          "oktoso://attention",
          "oktoso://sessions",
          "oktoso://automation",
        ]),
      );

      const attention = await client.readResource({
        uri: "oktoso://attention",
      });
      const payload = JSON.parse(
        (attention.contents[0] as { text: string }).text,
      );
      expect(payload.data[0].id).toBe("attention-1");

      const automation = await client.readResource({
        uri: "oktoso://automation",
      });
      const automationPayload = JSON.parse(
        (automation.contents[0] as { text: string }).text,
      );
      expect(automationPayload.data).toMatchObject({
        enabled: true,
        dryRun: true,
        watchers: [],
      });

      const updates: string[] = [];
      client.setNotificationHandler(
        ResourceUpdatedNotificationSchema,
        (notification) => {
          updates.push(notification.params.uri);
        },
      );
      await client.subscribeResource({ uri: "oktoso://attention" });
      for (const listener of listeners) {
        listener({
          seq: 1,
          type: "attention.updated",
          data: {},
          at: 1,
        });
      }
      await client.subscribeResource({ uri: "oktoso://automation" });
      for (const listener of listeners) {
        listener({
          seq: 2,
          type: "automation.approval",
          data: {},
          at: 2,
        });
      }
      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(updates).toEqual([
        "oktoso://attention",
        "oktoso://automation",
      ]);
    } finally {
      await close();
    }
  });

  it("hides resources that the tool allowlist excludes", async () => {
    const { client, close } = await connect(fakeApi(), false, {
      tools: ["providers_list"],
    });
    try {
      const listed = await client.listResources();
      expect(listed.resources).toEqual([]);
    } finally {
      await close();
    }
  });
});

describe("automation tools", () => {
  const approval: AutomationApproval = {
    id: "approval_1",
    watcherID: "w1",
    attentionID: "att_1",
    sessionRef: "opencode:ses_abc",
    title: "Answer the question",
    summary: "Proceed?",
    action: { kind: "escalate" },
    reason: "not_low_risk",
    status: "pending",
    createdAt: 1,
    expiresAt: 2,
    actionable: false,
    allowShape: false,
  };

  it("reads automation and approvals", async () => {
    const api = fakeApi({ approvals: vi.fn(async () => [approval]) });
    const { client, close } = await connect(api);
    try {
      const automation = await client.callTool({
        name: "automation_list",
        arguments: {},
      });
      expect(toolText(automation)).toContain('"dryRun": true');

      const approvals = await client.callTool({
        name: "approvals_list",
        arguments: {},
      });
      expect(toolText(approvals)).toContain("approval_1");
    } finally {
      await close();
    }
  });

  it("limits runs and approvals and wraps the view", async () => {
    const rich: AutomationView = {
      ...automationView,
      runs: [
        {
          id: "run_1",
          watcherID: "w1",
          trigger: "attention:question",
          decision: "acted",
          reason: "answered",
          sessionRef: "opencode:ses_abc",
          at: 1,
        },
        {
          id: "run_2",
          watcherID: "w1",
          trigger: "attention:question",
          decision: "skipped",
          reason: "budget",
          sessionRef: "opencode:ses_abc",
          at: 2,
        },
      ],
      approvals: [approval, { ...approval, id: "approval_2", attentionID: "att_2" }],
      allowedShapes: [
        {
          id: "shape_1",
          watcherID: "w1",
          kind: "boolean",
          choices: ["No", "Yes"],
          choice: "yes",
          label: "Yes",
          createdAt: 1,
          uses: 0,
        },
        {
          id: "shape_2",
          watcherID: "w1",
          kind: "choice",
          choices: ["A", "B"],
          choice: "a",
          label: "A",
          createdAt: 2,
          uses: 1,
        },
      ],
    };
    const api = fakeApi({
      automation: vi.fn(async () => rich),
      approvals: vi.fn(async () => rich.approvals),
    });
    const { client, close } = await connect(api);
    try {
      const result = await client.callTool({
        name: "automation_list",
        arguments: { runs: 1, approvals: 1, shapes: 1 },
      });
      const body = JSON.parse(toolText(result)) as {
        data: { runs: Array<{ id: string }>; approvals: Array<{ id: string }> };
      };
      expect(body.data.runs).toHaveLength(1);
      expect(body.data.runs[0]?.id).toBe("run_1");
      expect(body.data.approvals).toHaveLength(1);
      expect(body.data.approvals[0]?.id).toBe("approval_1");
      expect(
        (body.data as unknown as { allowedShapes: Array<{ id: string }> })
          .allowedShapes,
      ).toHaveLength(1);

      const list = await client.callTool({
        name: "approvals_list",
        arguments: { limit: 1 },
      });
      const listBody = JSON.parse(toolText(list)) as {
        data: Array<{ id: string }>;
      };
      expect(listBody.data).toHaveLength(1);
    } finally {
      await close();
    }
  });

  it("returns an empty automation view", async () => {
    const { client, close } = await connect(fakeApi());
    try {
      const result = await client.callTool({
        name: "automation_list",
        arguments: {},
      });
      const body = JSON.parse(toolText(result)) as {
        data: { watchers: unknown[]; runs: unknown[]; approvals: unknown[] };
      };
      expect(body.data.watchers).toEqual([]);
      expect(body.data.runs).toEqual([]);
      expect(body.data.approvals).toEqual([]);
    } finally {
      await close();
    }
  });

  it("hides automation writes without write access", async () => {
    const { client, close } = await connect(fakeApi());
    try {
      const { tools } = await client.listTools();
      const names = tools.map((tool) => tool.name);
      expect(names).toContain("automation_list");
      expect(names).toContain("approvals_list");
      expect(names).not.toContain("automation_pause");
      expect(names).not.toContain("approvals_act");
    } finally {
      await close();
    }
  });

  it("pauses a watcher and decides an approval with write access", async () => {
    const api = fakeApi({ approvals: vi.fn(async () => [approval]) });
    const { client, close } = await connect(api, true);
    try {
      const pause = await client.callTool({
        name: "automation_pause",
        arguments: { paused: true },
      });
      expect(pause.isError).toBeUndefined();
      expect(api.setAutomation).toHaveBeenCalledWith({ paused: true });

      const watcher = await client.callTool({
        name: "automation_pause",
        arguments: { paused: true, watcher: "w1" },
      });
      expect(watcher.isError).toBeUndefined();
      expect(api.setWatcherPaused).toHaveBeenCalledWith("w1", true);

      const act = await client.callTool({
        name: "approvals_act",
        arguments: { id: "approval_1", action: "deny" },
      });
      expect(act.isError).toBeUndefined();
      expect(api.actOnApproval).toHaveBeenCalledWith("approval_1", "deny");
    } finally {
      await close();
    }
  });

  it("exposes only the automation resource with an automation-only allowlist", async () => {
    const { client, close } = await connect(fakeApi(), false, {
      tools: ["automation_list"],
    });
    try {
      const listed = await client.listResources();
      expect(listed.resources.map((resource) => resource.uri)).toEqual([
        "oktoso://automation",
      ]);
    } finally {
      await close();
    }
  });

  it("registers only the allowlisted automation tools", async () => {
    const { client, close } = await connect(fakeApi(), false, {
      tools: ["automation_list"],
    });
    try {
      const { tools } = await client.listTools();
      expect(tools.map((tool) => tool.name)).toEqual(["automation_list"]);
    } finally {
      await close();
    }
  });
});
