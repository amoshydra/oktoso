import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import { HermesAdapter } from "./adapter";
import { ProviderError } from "../errors";
import type { ProviderRunRecord } from "@amoshydra/oktoso-contracts";
import type { ProviderRunStore } from "../types";

interface RecordedCall {
  method: string;
  path: string;
  authorization?: string;
  body?: unknown;
}

const servers: Server[] = [];

afterEach(async () => {
  await Promise.all(
    servers.splice(0).map(
      (server) =>
        new Promise<void>((resolve) => {
          server.closeAllConnections();
          server.close(() => resolve());
        }),
    ),
  );
});

function json(response: import("node:http").ServerResponse, status: number, body: unknown) {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(JSON.stringify(body));
}

function sse(
  response: import("node:http").ServerResponse,
  event: string,
  data: unknown,
): void {
  response.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

function sseData(
  response: import("node:http").ServerResponse,
  data: Record<string, unknown>,
  id?: number,
): void {
  response.write(
    `${id !== undefined ? `id: ${id}\n` : ""}data: ${JSON.stringify(data)}\n\n`,
  );
}

function sseWithID(
  response: import("node:http").ServerResponse,
  id: number,
  event: string,
  data: unknown,
): void {
  response.write(`id: ${id}\nevent: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
}

async function waitFor(
  assertion: () => boolean,
  message = "condition",
  timeoutMs = 2_000,
): Promise<void> {
  const started = Date.now();
  while (Date.now() - started < timeoutMs) {
    if (assertion()) return;
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  throw new Error(`Timed out waiting for ${message}`);
}

interface FakeHandlerContext {
  method: string;
  path: string;
  search: URLSearchParams;
  body: Record<string, unknown>;
  lastEventId?: string;
  response: import("node:http").ServerResponse;
}

async function startServer(
  handler: (context: FakeHandlerContext) => void | Promise<void>,
  options: { runs?: ProviderRunStore } = {},
): Promise<{ adapter: HermesAdapter; calls: RecordedCall[] }> {
  const calls: RecordedCall[] = [];
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://localhost");
    let raw = "";
    request.on("data", (chunk) => {
      raw += chunk;
    });
    request.on("end", () => {
      const body = raw ? (JSON.parse(raw) as Record<string, unknown>) : {};
      calls.push({
        method: request.method ?? "GET",
        path: url.pathname,
        ...(request.headers.authorization
          ? { authorization: request.headers.authorization }
          : {}),
        ...(raw ? { body } : {}),
      });
      void Promise.resolve(
        handler({
          method: request.method ?? "GET",
          path: url.pathname,
          search: url.searchParams,
          body,
          ...(typeof request.headers["last-event-id"] === "string"
            ? { lastEventId: request.headers["last-event-id"] }
            : {}),
          response,
        }),
      ).catch((error) => {
        json(response, 500, { error: String(error) });
      });
    });
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  servers.push(server);
  const { port } = server.address() as AddressInfo;
  return {
    adapter: new HermesAdapter({
      id: "pi-hermes",
      baseUrl: `http://127.0.0.1:${port}`,
      token: "secret",
      ...(options.runs ? { runs: options.runs } : {}),
    }),
    calls,
  };
}

const SESSION_ROW = {
  id: "api-1",
  title: "Deploy the collector",
  source: "api_server",
  model: "hermes-local",
  started_at: 1_700_000_000.5,
  ended_at: null,
  end_reason: null,
  last_active: 1_700_000_600.25,
  preview: "Deploy the collector",
  parent_session_id: null,
  message_count: 3,
  input_tokens: 12_640,
  output_tokens: 9,
  estimated_cost_usd: 0.01,
  actual_cost_usd: null,
};

const MODEL_OPTIONS = {
  model: "deepseek/deepseek-v4.1-flash",
  provider: "commandcode",
  providers: [
    {
      slug: "commandcode",
      name: "CommandCode",
      authenticated: true,
      is_current: true,
      models: ["deepseek/deepseek-v4.1-flash", "claude-sonnet-5-5"],
    },
    {
      slug: "opencode-go",
      name: "OpenCode Go",
      authenticated: true,
      is_current: false,
      models: ["claude-sonnet-5-5", "deepseek-v4.1-flash"],
    },
    {
      slug: "nous",
      name: "Nous Portal",
      authenticated: false,
      is_current: false,
      models: [],
    },
  ],
};

describe("HermesAdapter", () => {
  it("reports health from /v1/capabilities", async () => {
    const { adapter, calls } = await startServer(({ path, response }) => {
      if (path === "/v1/capabilities") {
        json(response, 200, {
          object: "hermes.api_server.capabilities",
          version: "0.23.2",
          auth: { type: "bearer", required: true },
        });
        return;
      }
      json(response, 404, { error: "not_found" });
    });

    await expect(adapter.health(AbortSignal.timeout(1_000))).resolves.toEqual({
      status: "online",
      version: "0.23.2",
    });
    expect(calls[0]?.authorization).toBe("Bearer secret");
  });

  it("maps the wrapped session list and float timestamps", async () => {
    const { adapter } = await startServer(({ path, response }) => {
      if (path === "/api/sessions") {
        json(response, 200, {
          object: "list",
          data: [
            SESSION_ROW,
            {
              ...SESSION_ROW,
              id: "api-2",
              title: "Child run",
              parent_session_id: "api-1",
            },
          ],
          limit: 200,
          offset: 0,
          has_more: false,
        });
        return;
      }
      json(response, 404, { error: "not_found" });
    });

    const page = await adapter.listSessions(
      { limit: 10 },
      AbortSignal.timeout(1_000),
    );

    expect(page.data).toHaveLength(2);
    expect(page.data[0]).toMatchObject({
      ref: "pi-hermes:api-1",
      nativeID: "api-1",
      title: "Deploy the collector",
      status: "idle",
      unread: false,
      model: "hermes-local",
      createdAt: 1_700_000_000_500,
      updatedAt: 1_700_000_600_250,
      cost: 0.01,
      tokens: { input: 12_640, output: 9 },
    });
    expect(page.data[0]?.parentRef).toBeUndefined();
    expect(page.data[1]?.parentRef).toBe("pi-hermes:api-1");
  });

  it("marks foreign-owned sessions read-only", async () => {
    const { adapter } = await startServer(({ path, response }) => {
      if (path === "/api/sessions") {
        json(response, 200, {
          object: "list",
          data: [
            SESSION_ROW,
            {
              ...SESSION_ROW,
              id: "tg_1",
              title: "Telegram chat",
              source: "telegram",
            },
          ],
          has_more: false,
        });
        return;
      }
      json(response, 404, { error: "not_found" });
    });

    const page = await adapter.listSessions(
      { limit: 10 },
      AbortSignal.timeout(1_000),
    );

    expect(page.data[0]).toMatchObject({
      nativeID: "api-1",
      origin: "api_server",
    });
    expect(page.data[0]?.readOnly).toBeUndefined();
    expect(page.data[1]).toMatchObject({
      nativeID: "tg_1",
      origin: "telegram",
      readOnly: true,
    });
  });

  it("filters the search needle when the server ignores title", async () => {
    const { adapter } = await startServer(({ path, response }) => {
      if (path === "/api/sessions") {
        json(response, 200, {
          object: "list",
          data: [
            SESSION_ROW,
            { ...SESSION_ROW, id: "api-2", title: "Review the release notes", preview: "Review the release notes" },
          ],
          has_more: false,
        });
        return;
      }
      json(response, 404, { error: "not_found" });
    });

    const page = await adapter.listSessions(
      { q: "collector", limit: 10 },
      AbortSignal.timeout(1_000),
    );
    expect(page.data.map((session) => session.nativeID)).toEqual(["api-1"]);

    const empty = await adapter.listSessions(
      { q: "no-such-query", limit: 10 },
      AbortSignal.timeout(1_000),
    );
    expect(empty.data).toEqual([]);
  });

  it("unwraps session detail", async () => {
    const { adapter } = await startServer(({ path, response }) => {
      if (path === "/api/sessions/api-1") {
        json(response, 200, { object: "hermes.session", session: SESSION_ROW });
        return;
      }
      json(response, 404, { error: "not_found" });
    });

    await expect(
      adapter.getSession("pi-hermes:api-1", AbortSignal.timeout(1_000)),
    ).resolves.toMatchObject({ title: "Deploy the collector", status: "idle" });
  });

  it("maps authenticated model options and the current default", async () => {
    const { adapter, calls } = await startServer(({ path, response }) => {
      if (path === "/api/model/options") {
        json(response, 200, MODEL_OPTIONS);
        return;
      }
      json(response, 404, { error: "not_found" });
    });

    const options = await adapter.getOptions(AbortSignal.timeout(1_000));

    expect(adapter.capabilities.options).toBe(true);
    expect(options).toEqual({
      agents: [],
      directories: [],
      models: [
        {
          id: "commandcode/deepseek/deepseek-v4.1-flash",
          label: "deepseek/deepseek-v4.1-flash",
          provider: "commandcode",
        },
        {
          id: "commandcode/claude-sonnet-5-5",
          label: "claude-sonnet-5-5",
          provider: "commandcode",
        },
        {
          id: "opencode-go/claude-sonnet-5-5",
          label: "claude-sonnet-5-5",
          provider: "opencode-go",
        },
        {
          id: "opencode-go/deepseek-v4.1-flash",
          label: "deepseek-v4.1-flash",
          provider: "opencode-go",
        },
      ],
      defaults: { model: "commandcode/deepseek/deepseek-v4.1-flash" },
    });
    expect(calls[0]?.path).toBe("/api/model/options");
    expect(calls[0]?.authorization).toBe("Bearer secret");
  });

  it("qualifies a raw session model with its provider", async () => {
    const { adapter } = await startServer(({ path, response }) => {
      if (path === "/api/model/options") {
        json(response, 200, MODEL_OPTIONS);
        return;
      }
      if (path === "/api/sessions/api-1") {
        json(response, 200, {
          object: "hermes.session",
          session: { ...SESSION_ROW, model: "deepseek/deepseek-v4.1-flash" },
        });
        return;
      }
      json(response, 404, { error: "not_found" });
    });

    await expect(
      adapter.getSession("pi-hermes:api-1", AbortSignal.timeout(1_000)),
    ).resolves.toMatchObject({
      model: "commandcode/deepseek/deepseek-v4.1-flash",
    });
  });

  it("locks a chosen model and sends it with the next run", async () => {
    const { adapter, calls } = await startServer(({ path, method, response }) => {
      if (path === "/api/model/options") {
        json(response, 200, MODEL_OPTIONS);
        return;
      }
      if (path === "/api/sessions/api-1/model" && method === "POST") {
        json(response, 200, {
          object: "hermes.session.model_lock",
          session_id: "api-1",
        });
        return;
      }
      if (path === "/api/sessions/api-1" && method === "GET") {
        json(response, 200, {
          object: "hermes.session",
          session: { ...SESSION_ROW, model: "claude-sonnet-5-5" },
        });
        return;
      }
      if (path === "/v1/runs" && method === "POST") {
        json(response, 202, { run_id: "run_model", status: "queued" });
        return;
      }
      if (path === "/v1/runs/run_model/events") {
        response.writeHead(200, { "content-type": "text/event-stream" });
        sseData(response, { event: "done" }, 1);
        response.end();
        return;
      }
      json(response, 404, { error: "not_found" });
    });

    await adapter.setSessionOptions(
      "pi-hermes:api-1",
      { model: "opencode-go/claude-sonnet-5-5" },
      AbortSignal.timeout(1_000),
    );
    await adapter.sendMessage(
      "pi-hermes:api-1",
      { text: "Continue", model: "opencode-go/claude-sonnet-5-5" },
      AbortSignal.timeout(1_000),
    );

    expect(
      calls.find((call) => call.path === "/api/sessions/api-1/model")?.body,
    ).toEqual({ provider: "opencode-go", model: "claude-sonnet-5-5" });
    expect(calls.find((call) => call.path === "/v1/runs")?.body).toEqual({
      input: "Continue",
      session_id: "api-1",
      model: "claude-sonnet-5-5",
      provider: "opencode-go",
    });
    // The raw row model is ambiguous across providers; the in-process
    // selection keeps the provider the user chose.
    await expect(
      adapter.getSession("pi-hermes:api-1", AbortSignal.timeout(1_000)),
    ).resolves.toMatchObject({ model: "opencode-go/claude-sonnet-5-5" });
  });

  it("resolves a raw model containing a slash before sending", async () => {
    const { adapter, calls } = await startServer(({ path, method, response }) => {
      if (path === "/api/model/options") {
        json(response, 200, MODEL_OPTIONS);
        return;
      }
      if (path === "/v1/runs" && method === "POST") {
        json(response, 202, { run_id: "run_raw", status: "queued" });
        return;
      }
      if (path === "/v1/runs/run_raw/events") {
        response.writeHead(200, { "content-type": "text/event-stream" });
        sseData(response, { event: "done" }, 1);
        response.end();
        return;
      }
      json(response, 404, { error: "not_found" });
    });

    await adapter.sendMessage(
      "pi-hermes:api-1",
      { text: "Raw", model: "deepseek/deepseek-v4.1-flash" },
      AbortSignal.timeout(1_000),
    );

    expect(calls.find((call) => call.path === "/v1/runs")?.body).toEqual({
      input: "Raw",
      session_id: "api-1",
      model: "deepseek/deepseek-v4.1-flash",
      provider: "commandcode",
    });
  });

  it("maps numeric message ids, filters session_meta, and pages by offset", async () => {
    let order = "";
    let offset = "";
    const { adapter } = await startServer(({ path, search, response }) => {
      if (path === "/api/sessions/api-1/messages") {
        order = search.get("order") ?? "";
        offset = search.get("offset") ?? "";
        json(response, 200, {
          object: "list",
          session_id: "api-1",
          data: [
            {
              id: 4189,
              session_id: "api-1",
              role: "assistant",
              content: "Running the deploy",
              timestamp: 1_700_000_010.5,
              finish_reason: "stop",
              reasoning_content: "checking the service",
              tool_calls: [
                { id: "t1", name: "terminal", status: "completed", arguments: { command: "ls" }, output: "ok" },
              ],
              tool_name: null,
              tool_call_id: null,
              display_kind: null,
            },
          ],
          pagination: { limit: 1, offset: 0, order: "oldest", returned: 1 },
        });
        return;
      }
      json(response, 404, { error: "not_found" });
    });

    const page = await adapter.getMessages(
      "pi-hermes:api-1",
      { limit: 1, order: "asc" },
      AbortSignal.timeout(1_000),
    );

    expect(order).toBe("oldest");
    expect(offset).toBe("0");
    expect(page.data[0]).toMatchObject({
      id: "4189",
      role: "assistant",
      createdAt: 1_700_000_010_500,
      parts: [
        { type: "text", text: "Running the deploy" },
        { type: "reasoning", text: "checking the service" },
        {
          type: "tool",
          id: "t1",
          name: "terminal",
          status: "completed",
          input: { command: "ls" },
          output: "ok",
        },
      ],
    });
    expect(page.cursor.next).toBeTruthy();

    await adapter.getMessages(
      "pi-hermes:api-1",
      { limit: 1, order: "desc", cursor: page.cursor.next ?? undefined },
      AbortSignal.timeout(1_000),
    );
    expect(order).toBe("latest");
    expect(offset).toBe("1");
  });

  it("returns a desc page newest-first", async () => {
    const { adapter } = await startServer(({ path, response }) => {
      if (path === "/api/sessions/api-1/messages") {
        json(response, 200, {
          object: "list",
          session_id: "api-1",
          data: [
            { id: 1, role: "user", content: "one", timestamp: 1_700_000_001, finish_reason: "stop" },
            { id: 2, role: "assistant", content: "two", timestamp: 1_700_000_002, finish_reason: "stop" },
            { id: 3, role: "user", content: "three", timestamp: 1_700_000_003, finish_reason: "stop" },
          ],
          pagination: { limit: 3, offset: 0, order: "oldest", returned: 3 },
        });
        return;
      }
      json(response, 404, { error: "not_found" });
    });

    const desc = await adapter.getMessages(
      "pi-hermes:api-1",
      { limit: 3, order: "desc" },
      AbortSignal.timeout(1_000),
    );
    expect(desc.data.map((message) => message.id)).toEqual(["3", "2", "1"]);

    const asc = await adapter.getMessages(
      "pi-hermes:api-1",
      { limit: 3, order: "asc" },
      AbortSignal.timeout(1_000),
    );
    expect(asc.data.map((message) => message.id)).toEqual(["1", "2", "3"]);
  });

  it("creates a run, streams the events, and resolves before completion", async () => {
    const events: Array<{ type: string; message?: { parts: unknown[]; streaming?: boolean } }> = [];
    let runCreated = false;
    const { adapter, calls } = await startServer(({ path, method, response }) => {
      if (path === "/v1/runs" && method === "POST") {
        runCreated = true;
        json(response, 202, { object: "hermes.run", run_id: "run_1", status: "queued" });
        return;
      }
      if (path === "/v1/runs/run_1/events") {
        response.writeHead(200, { "content-type": "text/event-stream" });
        // Real run-event frames carry the name in the payload and no
        // `event:` line.
        sseData(
          response,
          {
            event: "run.started",
            user_message: { role: "user", content: "Say hello" },
            runtime: {},
          },
          1,
        );
        sseData(
          response,
          {
            event: "message.started",
            message: { id: "msg_1", role: "assistant" },
          },
          2,
        );
        sseData(
          response,
          { event: "assistant.delta", message_id: "msg_1", delta: "Hello" },
          3,
        );
        sseData(
          response,
          { event: "assistant.delta", message_id: "msg_1", delta: " there" },
          4,
        );
        sseData(
          response,
          {
            event: "assistant.completed",
            session_id: "api-1",
            message_id: "msg_1",
            content: "Hello there",
            completed: true,
          },
          5,
        );
        sseData(
          response,
          { event: "run.completed", session_id: "api-1", message_id: "msg_1" },
          6,
        );
        sseData(response, { event: "done" }, 7);
        response.end();
        return;
      }
      json(response, 404, { error: "not_found" });
    });
    await adapter.subscribe((event) => {
      events.push({
        type: event.type,
        ...(event.type.startsWith("message")
          ? { message: (event.data as { message: { parts: unknown[]; streaming?: boolean } }).message }
          : {}),
      });
    }, new AbortController().signal);

    const result = await adapter.sendMessage(
      "pi-hermes:api-1",
      { text: "Say hello" },
      AbortSignal.timeout(2_000),
    );

    expect(result).toEqual({ accepted: true });
    expect(runCreated).toBe(true);
    expect(calls[0]).toMatchObject({
      method: "POST",
      path: "/v1/runs",
      body: { input: "Say hello", session_id: "api-1" },
    });

    await waitFor(
      () => events.some((event) => event.message?.streaming === undefined && event.type === "message.updated"),
      "the completed message",
    );
    const latest = events.at(-1)?.message;
    expect(latest?.parts).toEqual([{ type: "text", text: "Hello there" }]);
    expect(latest?.streaming).toBeUndefined();
  });

  it("resumes a dropped run stream from the last event id", async () => {
    const lastEventIds: Array<string | undefined> = [];
    const lastSeqs: Array<string | undefined> = [];
    const events: Array<{ message?: { parts: unknown[]; streaming?: boolean } }> = [];
    let runCreated = 0;
    let attempts = 0;
    const { adapter } = await startServer(
      ({ path, method, response, lastEventId, search }) => {
        if (path === "/v1/runs" && method === "POST") {
          runCreated += 1;
          json(response, 202, { run_id: "run_7", status: "queued" });
          return;
        }
        if (path === "/v1/runs/run_7/events") {
          attempts += 1;
          lastEventIds.push(lastEventId);
          lastSeqs.push(search.get("last_seq") ?? undefined);
          response.writeHead(200, { "content-type": "text/event-stream" });
          if (attempts === 1) {
            sseWithID(response, 1, "run.started", { seq: 1, runtime: {} });
            sseWithID(response, 2, "message.started", {
              seq: 2,
              message: { id: "msg_7", role: "assistant" },
            });
            sseWithID(response, 3, "assistant.delta", {
              seq: 3,
              message_id: "msg_7",
              delta: "Hello",
            });
            // Connection drops before the run ends.
            response.end();
            return;
          }
          sseWithID(response, 4, "assistant.delta", {
            seq: 4,
            message_id: "msg_7",
            delta: " there",
          });
          sseWithID(response, 5, "assistant.completed", {
            seq: 5,
            session_id: "api-1",
            message_id: "msg_7",
            content: "Hello there",
            completed: true,
          });
          sseWithID(response, 6, "run.completed", { seq: 6, message_id: "msg_7" });
          sseWithID(response, 7, "done", { seq: 7 });
          response.end();
          return;
        }
        json(response, 404, { error: "not_found" });
      },
    );
    await adapter.subscribe((event) => {
      if (event.type.startsWith("message")) {
        events.push({
          message: (event.data as { message: { parts: unknown[]; streaming?: boolean } })
            .message,
        });
      }
    }, new AbortController().signal);

    await adapter.sendMessage(
      "pi-hermes:api-1",
      { text: "Say hello" },
      AbortSignal.timeout(2_000),
    );

    await waitFor(() => attempts >= 2, "the resumed stream");
    await waitFor(
      () => events.some((event) => event.message?.parts.length === 1 && event.message.streaming === undefined),
      "the completed message",
    );
    expect(runCreated).toBe(1);
    expect(lastEventIds).toEqual([undefined, "3"]);
    expect(lastSeqs).toEqual([undefined, "3"]);
    const latest = events.at(-1)?.message;
    expect(latest?.parts).toEqual([{ type: "text", text: "Hello there" }]);
    expect(latest?.streaming).toBeUndefined();
  });

  it("turns an approval.request into attention and answers it with a choice", async () => {
    let held: import("node:http").ServerResponse | undefined;
    let settled = false;
    const { adapter, calls } = await startServer(({ path, method, response }) => {
      if (path === "/v1/runs" && method === "POST") {
        json(response, 202, { run_id: "run_9", status: "queued" });
        return;
      }
      if (path === "/v1/runs/run_9/events") {
        response.writeHead(200, { "content-type": "text/event-stream" });
        held = response;
        sse(response, "message.started", { message: { id: "msg_9", role: "assistant" } });
        sse(response, "approval.request", {
          event: "approval.request",
          run_id: "run_9",
          timestamp: 1_700_000_000,
          message_id: "msg_9",
          request_id: "req_9",
          tool_name: "terminal",
          description: "Restart the collector service",
          choices: ["once", "session", "deny"],
        });
        return;
      }
      if (path === "/v1/runs/run_9" && method === "GET") {
        json(response, 200, {
          object: "hermes.run",
          run_id: "run_9",
          status: settled ? "completed" : "waiting_for_approval",
          pending_controls: settled
            ? []
            : [
                {
                  kind: "approval",
                  prompt_id: "req_9",
                  execution_generation: 1,
                  question: "Restart the collector service",
                  choices: ["once", "session", "deny"],
                  multi_select: false,
                },
              ],
          ...(settled
            ? {}
            : { approval: { request_id: "req_9", choices: ["once", "session", "deny"] } }),
        });
        return;
      }
      if (path === "/v1/runs/run_9/approval" && method === "POST") {
        settled = true;
        if (held) {
          sse(held, "assistant.completed", {
            session_id: "api-1",
            message_id: "msg_9",
            content: "Approved. The run continues.",
            completed: true,
          });
          sse(held, "run.completed", { session_id: "api-1", message_id: "msg_9" });
          sse(held, "done", {});
          held.end();
          held = undefined;
        }
        json(response, 200, { run_id: "run_9", status: "completed", pending_controls: [] });
        return;
      }
      json(response, 404, { error: "not_found" });
    });

    await adapter.sendMessage(
      "pi-hermes:api-1",
      { text: "restart the service" },
      AbortSignal.timeout(2_000),
    );

    const items = await (async () => {
      for (let attempt = 0; attempt < 100; attempt += 1) {
        const next = await adapter.listAttention([], AbortSignal.timeout(1_000));
        if (next.length > 0) return next;
        await new Promise((resolve) => setTimeout(resolve, 5));
      }
      return [];
    })();
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      id: "approval:run_9:req_9",
      sessionRef: "pi-hermes:api-1",
      type: "approval",
      priority: "blocking",
      title: "Approve terminal",
      summary: "Restart the collector service",
      actions: [
        { id: "once", label: "Approve", style: "primary" },
        { id: "session", label: "Allow for session" },
        { id: "deny", label: "Deny", style: "danger" },
      ],
    });

    await adapter.actOnAttention(
      "approval:run_9:req_9",
      "session",
      undefined,
      AbortSignal.timeout(1_000),
    );

    expect(calls).toContainEqual(
      expect.objectContaining({
        method: "POST",
        path: "/v1/runs/run_9/approval",
        body: { choice: "session", request_id: "req_9" },
      }),
    );
    await expect(
      adapter.listAttention([], AbortSignal.timeout(1_000)),
    ).resolves.toEqual([]);
  });

  it("discovers an approval from pending controls alone", async () => {
    let settled = false;
    const { adapter, calls } = await startServer(({ path, method, response }) => {
      if (path === "/v1/runs" && method === "POST") {
        json(response, 202, { run_id: "run_10", status: "queued" });
        return;
      }
      if (path === "/v1/runs/run_10/events") {
        response.writeHead(200, { "content-type": "text/event-stream" });
        sseData(response, {
          event: "message.started",
          message: { id: "msg_10", role: "assistant" },
        });
        response.end();
        return;
      }
      if (path === "/v1/runs/run_10" && method === "GET") {
        json(response, 200, {
          object: "hermes.run",
          run_id: "run_10",
          status: settled ? "completed" : "waiting_for_approval",
          pending_controls: settled
            ? []
            : [
                {
                  kind: "approval",
                  prompt_id: "req_10",
                  execution_generation: 2,
                  question: "Restart the collector",
                  choices: ["once", "deny"],
                  multi_select: false,
                },
              ],
        });
        return;
      }
      if (path === "/v1/runs/run_10/approval" && method === "POST") {
        settled = true;
        json(response, 200, {
          run_id: "run_10",
          status: "completed",
          pending_controls: [],
        });
        return;
      }
      json(response, 404, { error: "not_found" });
    });

    await adapter.sendMessage(
      "pi-hermes:api-1",
      { text: "restart" },
      AbortSignal.timeout(2_000),
    );

    let items: Awaited<ReturnType<typeof adapter.listAttention>> = [];
    for (let attempt = 0; attempt < 100; attempt += 1) {
      items = await adapter.listAttention([], AbortSignal.timeout(1_000));
      if (items.length > 0) break;
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      id: "approval:run_10:req_10",
      type: "approval",
      summary: "Restart the collector",
      actions: [
        { id: "once", label: "Approve", style: "primary" },
        { id: "deny", label: "Deny", style: "danger" },
      ],
    });

    await adapter.actOnAttention(
      "approval:run_10:req_10",
      "once",
      undefined,
      AbortSignal.timeout(1_000),
    );
    expect(calls).toContainEqual(
      expect.objectContaining({
        method: "POST",
        path: "/v1/runs/run_10/approval",
        body: {
          request_id: "req_10",
          execution_generation: 2,
          choice: "once",
        },
      }),
    );
  });

  it("discovers a clarify prompt from pending controls and answers it", async () => {
    let held: import("node:http").ServerResponse | undefined;
    let answered = false;
    const { adapter, calls } = await startServer(({ path, method, response }) => {
      if (path === "/v1/runs" && method === "POST") {
        json(response, 202, { run_id: "run_8", status: "queued" });
        return;
      }
      if (path === "/v1/runs/run_8/events") {
        response.writeHead(200, { "content-type": "text/event-stream" });
        held = response;
        sse(response, "message.started", { message: { id: "msg_8", role: "assistant" } });
        return;
      }
      if (path === "/v1/runs/run_8" && method === "GET") {
        json(response, 200, {
          object: "hermes.run",
          run_id: "run_8",
          status: answered ? "completed" : "running",
          pending_controls: answered
            ? []
            : [
                {
                  kind: "clarify",
                  prompt_id: "prompt_8",
                  execution_generation: 3,
                  question: "Which target should Hermes use?",
                  choices: ["pi-1", "pi-2"],
                  multi_select: false,
                  timeout_s: 300,
                },
              ],
        });
        return;
      }
      if (path === "/v1/runs/run_8/clarify" && method === "POST") {
        answered = true;
        if (held) {
          sse(held, "assistant.completed", {
            session_id: "api-1",
            message_id: "msg_8",
            content: "Using pi-1.",
            completed: true,
          });
          sse(held, "run.completed", { session_id: "api-1", message_id: "msg_8" });
          sse(held, "done", {});
          held.end();
          held = undefined;
        }
        json(response, 200, {
          run_id: "run_8",
          status: "completed",
          pending_controls: [],
        });
        return;
      }
      json(response, 404, { error: "not_found" });
    });

    await adapter.sendMessage(
      "pi-hermes:api-1",
      { text: "which target" },
      AbortSignal.timeout(2_000),
    );

    let items: Awaited<ReturnType<typeof adapter.listAttention>> = [];
    for (let attempt = 0; attempt < 100; attempt += 1) {
      items = await adapter.listAttention([], AbortSignal.timeout(1_000));
      if (items.length > 0) break;
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({
      id: "clarify:run_8:prompt_8",
      type: "question",
      priority: "blocking",
      summary: "Which target should Hermes use?",
      actions: [{ id: "answer", label: "Answer", style: "primary" }],
      fields: [
        {
          id: "answer",
          label: "Answer",
          type: "select",
          required: true,
          options: [
            { value: "pi-1", label: "pi-1" },
            { value: "pi-2", label: "pi-2" },
          ],
          custom: true,
        },
      ],
    });

    await adapter.actOnAttention(
      "clarify:run_8:prompt_8",
      "answer",
      { fields: { answer: "pi-1" } },
      AbortSignal.timeout(1_000),
    );

    expect(calls).toContainEqual(
      expect.objectContaining({
        method: "POST",
        path: "/v1/runs/run_8/clarify",
        body: {
          request_id: "prompt_8",
          execution_generation: 3,
          answer: "pi-1",
        },
      }),
    );
  });

  it("stops the run it created", async () => {
    const { adapter, calls } = await startServer(({ path, method, response }) => {
      if (path === "/v1/runs" && method === "POST") {
        json(response, 202, { run_id: "run_4", status: "queued" });
        return;
      }
      if (path === "/v1/runs/run_4/events") {
        response.writeHead(200, { "content-type": "text/event-stream" });
        sse(response, "run.started", { user_message: { role: "user", content: "go" }, runtime: {} });
        return;
      }
      if (path === "/v1/runs/run_4/stop" && method === "POST") {
        json(response, 200, { run_id: "run_4", status: "cancelled" });
        return;
      }
      json(response, 404, { error: "not_found" });
    });

    await adapter.sendMessage(
      "pi-hermes:api-1",
      { text: "long task" },
      AbortSignal.timeout(2_000),
    );
    await adapter.interrupt("pi-hermes:api-1", AbortSignal.timeout(1_000));

    expect(calls).toContainEqual(
      expect.objectContaining({ method: "POST", path: "/v1/runs/run_4/stop" }),
    );
    await expect(
      adapter.interrupt("pi-hermes:api-1", AbortSignal.timeout(1_000)),
    ).rejects.toMatchObject({ code: "not_found" });
  });

  it("steers an active run", async () => {
    const { adapter, calls } = await startServer(({ path, method, response }) => {
      if (path === "/v1/runs" && method === "POST") {
        json(response, 202, { run_id: "run_6", status: "queued" });
        return;
      }
      if (path === "/v1/runs/run_6/events") {
        response.writeHead(200, { "content-type": "text/event-stream" });
        sse(response, "run.started", { user_message: { role: "user", content: "go" }, runtime: {} });
        return;
      }
      if (path === "/v1/runs/run_6/steer" && method === "POST") {
        json(response, 200, { run_id: "run_6", accepted: true });
        return;
      }
      json(response, 404, { error: "not_found" });
    });

    await adapter.sendMessage(
      "pi-hermes:api-1",
      { text: "start" },
      AbortSignal.timeout(2_000),
    );
    await expect(
      adapter.sendMessage(
        "pi-hermes:api-1",
        { text: "focus on the logs", delivery: "steer" },
        AbortSignal.timeout(1_000),
      ),
    ).resolves.toEqual({ accepted: true, delivery: "steer" });
    expect(calls.at(-1)).toMatchObject({
      method: "POST",
      path: "/v1/runs/run_6/steer",
      body: { message: "focus on the logs" },
    });
  });

  it("creates a session and unwraps the response", async () => {
    const { adapter, calls } = await startServer(({ path, response }) => {
      if (path === "/api/sessions") {
        json(response, 201, {
          object: "hermes.session",
          session: { ...SESSION_ROW, id: "api-new", title: "New run" },
        });
        return;
      }
      json(response, 404, { error: "not_found" });
    });

    await expect(
      adapter.createSession(
        { providerID: "pi-hermes", title: "New run" },
        AbortSignal.timeout(1_000),
      ),
    ).resolves.toMatchObject({
      ref: "pi-hermes:api-new",
      title: "New run",
      unread: false,
    });
    expect(calls[0]).toMatchObject({
      method: "POST",
      path: "/api/sessions",
      body: { title: "New run" },
    });
  });

  it("creates a session and locks the chosen model", async () => {
    const { adapter, calls } = await startServer(({ path, method, response }) => {
      if (path === "/api/model/options") {
        json(response, 200, MODEL_OPTIONS);
        return;
      }
      if (path === "/api/sessions" && method === "POST") {
        json(response, 201, {
          object: "hermes.session",
          session: { ...SESSION_ROW, id: "api-locked", title: "New run" },
        });
        return;
      }
      if (path === "/api/sessions/api-locked/model" && method === "POST") {
        json(response, 200, {
          object: "hermes.session.model_lock",
          session_id: "api-locked",
        });
        return;
      }
      json(response, 404, { error: "not_found" });
    });

    await expect(
      adapter.createSession(
        {
          providerID: "pi-hermes",
          title: "New run",
          model: "commandcode/claude-sonnet-5-5",
        },
        AbortSignal.timeout(1_000),
      ),
    ).resolves.toMatchObject({
      ref: "pi-hermes:api-locked",
      model: "commandcode/claude-sonnet-5-5",
    });
    expect(
      calls.find((call) => call.path === "/api/sessions/api-locked/model")?.body,
    ).toEqual({ provider: "commandcode", model: "claude-sonnet-5-5" });
  });

  it("surfaces a structured provider error message", async () => {
    const { adapter } = await startServer(({ response }) => {
      json(response, 400, {
        error: {
          message: "Missing 'input' field",
          type: "invalid_request_error",
        },
      });
    });

    await expect(
      adapter.listSessions({ limit: 1 }, AbortSignal.timeout(1_000)),
    ).rejects.toMatchObject({
      code: "invalid_request",
      message: expect.stringContaining("Missing 'input' field"),
    });
  });

  it("maps provider errors", async () => {

    const { adapter } = await startServer(({ response }) => {
      json(response, 401, { error: "unauthorized" });
    });

    await expect(
      adapter.listSessions({ limit: 1 }, AbortSignal.timeout(1_000)),
    ).rejects.toBeInstanceOf(ProviderError);
    await expect(
      adapter.listSessions({ limit: 1 }, AbortSignal.timeout(1_000)),
    ).rejects.toMatchObject({ code: "provider_auth_error", retryable: false });
    await expect(
      adapter.health(AbortSignal.timeout(1_000)),
    ).resolves.toMatchObject({ status: "auth-error" });
  });
});

describe("HermesAdapter restored runs", () => {
  function memoryRuns(initial: ProviderRunRecord[]) {
    let records = [...initial];
    const writes: ProviderRunRecord[][] = [];
    const store: ProviderRunStore = {
      list: () => records,
      replace: async (_providerID, next) => {
        records = next;
        writes.push(next);
      },
    };
    return { store, records: () => records, writes };
  }

  function approvalDetail(status: string) {
    return {
      object: "hermes.run",
      run_id: "run_restored",
      session_id: "api-1",
      status,
      pending_controls:
        status === "waiting_for_approval"
          ? [
              {
                kind: "approval",
                request_id: "req_1",
                choices: ["once", "deny"],
              },
            ]
          : [],
    };
  }

  it("restores a pending approval and can interrupt the run", async () => {
    let status = "waiting_for_approval";
    const runs = memoryRuns([
      {
        runID: "run_restored",
        sessionRef: "pi-hermes:api-1",
        status: "running",
        updatedAt: Date.now(),
      },
    ]);
    const { adapter, calls } = await startServer(
      ({ path, method, response, search }) => {
        if (path === "/api/sessions") {
          json(response, 200, { object: "list", data: [SESSION_ROW], has_more: false });
          return;
        }
        if (path === "/v1/runs/run_restored" && method === "GET") {
          json(response, 200, approvalDetail(status));
          return;
        }
        if (path === "/v1/runs/run_restored/stop" && method === "POST") {
          status = "cancelled";
          json(response, 200, { stopped: true });
          return;
        }
        if (path === "/v1/runs/run_restored/events") {
          response.writeHead(404, { "content-type": "application/json" });
          response.end("{}");
          return;
        }
        json(response, 404, { error: "not_found" });
        void search;
      },
      { runs: runs.store },
    );

    const page = await adapter.listSessions({}, AbortSignal.timeout(1_000));
    expect(page.data.find((session) => session.nativeID === "api-1")?.status).toBe(
      "running",
    );

    const items = await adapter.listAttention([], AbortSignal.timeout(1_000));
    expect(items).toEqual([
      expect.objectContaining({
        id: "approval:run_restored:req_1",
        type: "approval",
        sessionRef: "pi-hermes:api-1",
      }),
    ]);

    await adapter.interrupt("pi-hermes:api-1", AbortSignal.timeout(1_000));
    expect(calls.some((call) => call.path === "/v1/runs/run_restored/stop")).toBe(
      true,
    );
    expect(runs.records()).toEqual([]);
    const after = await adapter.listSessions({}, AbortSignal.timeout(1_000));
    expect(after.data.find((session) => session.nativeID === "api-1")?.status).toBe(
      "idle",
    );
  });

  it("drops a restored run the provider reports terminal", async () => {
    const runs = memoryRuns([
      {
        runID: "run_restored",
        sessionRef: "pi-hermes:api-1",
        status: "running",
        updatedAt: Date.now(),
      },
    ]);
    const { adapter } = await startServer(
      ({ path, method, response }) => {
        if (path === "/api/sessions") {
          json(response, 200, { object: "list", data: [SESSION_ROW], has_more: false });
          return;
        }
        if (path === "/v1/runs/run_restored" && method === "GET") {
          json(response, 200, approvalDetail("completed"));
          return;
        }
        if (path === "/v1/runs/run_restored/events") {
          response.writeHead(404).end();
          return;
        }
        json(response, 404, { error: "not_found" });
      },
      { runs: runs.store },
    );

    await expect(
      adapter.listAttention([], AbortSignal.timeout(1_000)),
    ).resolves.toEqual([]);
    expect(runs.records()).toEqual([]);
    const page = await adapter.listSessions({}, AbortSignal.timeout(1_000));
    expect(page.data.find((session) => session.nativeID === "api-1")?.status).toBe(
      "idle",
    );
  });

  it("keeps a run active when its event stream drops", async () => {
    const runs = memoryRuns([
      {
        runID: "run_restored",
        sessionRef: "pi-hermes:api-1",
        status: "running",
        updatedAt: Date.now(),
      },
    ]);
    const { adapter, calls } = await startServer(
      ({ path, method, response }) => {
        if (path === "/api/sessions") {
          json(response, 200, { object: "list", data: [SESSION_ROW], has_more: false });
          return;
        }
        if (path === "/v1/runs/run_restored" && method === "GET") {
          json(response, 200, approvalDetail("running"));
          return;
        }
        if (path === "/v1/runs/run_restored/events") {
          response.writeHead(200, { "content-type": "text/event-stream" });
          response.end();
          return;
        }
        json(response, 404, { error: "not_found" });
      },
      { runs: runs.store },
    );

    const unsubscribe = await adapter.subscribe(() => undefined, new AbortController().signal);
    await waitFor(
      () => calls.some((call) => call.path === "/v1/runs/run_restored/events"),
      "resumed stream",
    );
    // The stream closed without a terminal event. The run stays addressable.
    const page = await adapter.listSessions({}, AbortSignal.timeout(1_000));
    expect(page.data.find((session) => session.nativeID === "api-1")?.status).toBe(
      "running",
    );
    unsubscribe();
  });
});

describe("HermesAdapter message identity", () => {
  it("emits the stored completion under the live id and keeps it on refetch", async () => {
    const events: Array<{
      type: string;
      message?: { id: string; parts: unknown[]; createdAt: number };
    }> = [];
    const { adapter } = await startServer(({ path, method, response }) => {
      if (path === "/v1/runs" && method === "POST") {
        json(response, 202, { run_id: "run_live" });
        return;
      }
      if (path === "/v1/runs/run_live/events") {
        response.writeHead(200, { "content-type": "text/event-stream" });
        sseData(
          response,
          { event: "message.started", message: { id: "msg_live", role: "assistant" } },
          1,
        );
        sseData(
          response,
          { event: "assistant.delta", message_id: "msg_live", delta: "Hello" },
          2,
        );
        sseData(
          response,
          {
            event: "assistant.completed",
            message_id: "msg_live",
            content: "Hello there",
          },
          3,
        );
        sseData(response, { event: "run.completed" }, 4);
        sseData(response, { event: "done" }, 5);
        response.end();
        return;
      }
      if (path === "/api/sessions/api-1/messages") {
        json(response, 200, {
          object: "list",
          data: [
            {
              id: 42,
              session_id: "api-1",
              role: "assistant",
              content: "Hello there",
              timestamp: 1_700_000_500,
              finish_reason: "stop",
            },
          ],
          pagination: { limit: 5, offset: 0, order: "latest", returned: 1 },
        });
        return;
      }
      json(response, 404, { error: "not_found" });
    });

    await adapter.subscribe((event) => {
      if (event.type === "message.updated") {
        events.push({
          type: event.type,
          message: (event.data as { message: { id: string; parts: unknown[]; createdAt: number } })
            .message,
        });
      }
    }, new AbortController().signal);

    await adapter.sendMessage(
      "pi-hermes:api-1",
      { text: "Say hello" },
      AbortSignal.timeout(2_000),
    );

    // The stored row has a different native id; the event must keep the live
    // identity and the stored timestamp.
    await waitFor(
      () =>
        events.some(
          (event) =>
            event.message?.id === "msg_live" &&
            event.message.createdAt === 1_700_000_500_000,
        ),
      "the projected completion",
    );
    const projected = events.find(
      (event) => event.message?.createdAt === 1_700_000_500_000,
    )?.message;
    expect(projected?.parts).toEqual([{ type: "text", text: "Hello there" }]);

    const page = await adapter.getMessages(
      "pi-hermes:api-1",
      { limit: 5, order: "desc" },
      AbortSignal.timeout(1_000),
    );
    expect(page.data[0]?.id).toBe("msg_live");
  });
});

describe("HermesAdapter delta-only runs", () => {
  it("streams a run-scoped message.delta and projects it on completion", async () => {
    const events: Array<{
      type: string;
      message?: { id: string; parts: unknown[]; createdAt: number };
    }> = [];
    const { adapter } = await startServer(({ path, method, response }) => {
      if (path === "/v1/runs" && method === "POST") {
        json(response, 202, { run_id: "run_delta" });
        return;
      }
      if (path === "/v1/runs/run_delta/events") {
        response.writeHead(200, { "content-type": "text/event-stream" });
        sseData(response, { event: "message.delta", run_id: "run_delta", delta: "Hello" }, 1);
        sseData(response, { event: "message.delta", run_id: "run_delta", delta: " there" }, 2);
        sseData(response, { event: "run.completed", run_id: "run_delta" }, 3);
        sseData(response, { event: "done" }, 4);
        response.end();
        return;
      }
      if (path === "/api/sessions/api-1/messages") {
        json(response, 200, {
          object: "list",
          data: [
            {
              id: 42,
              session_id: "api-1",
              role: "assistant",
              content: "Hello there",
              timestamp: 1_700_000_600,
              finish_reason: "stop",
            },
          ],
          pagination: { limit: 5, offset: 0, order: "latest", returned: 1 },
        });
        return;
      }
      json(response, 404, { error: "not_found" });
    });

    await adapter.subscribe((event) => {
      if (event.type === "message.created" || event.type === "message.updated") {
        events.push({
          type: event.type,
          message: (event.data as { message: { id: string; parts: unknown[]; createdAt: number } })
            .message,
        });
      }
    }, new AbortController().signal);

    await adapter.sendMessage(
      "pi-hermes:api-1",
      { text: "Say hello" },
      AbortSignal.timeout(2_000),
    );

    await waitFor(
      () =>
        events.some(
          (event) =>
            event.message?.id === "run_delta:assistant" &&
            event.message.createdAt === 1_700_000_600_000,
        ),
      "the projected delta run",
    );
    const streamed = events
      .filter(
        (event) =>
          event.message?.id === "run_delta:assistant" &&
          event.message.createdAt !== 1_700_000_600_000,
      )
      .at(-1)?.message;
    expect(streamed?.parts).toEqual([{ type: "text", text: "Hello there" }]);

    const page = await adapter.getMessages(
      "pi-hermes:api-1",
      { limit: 5, order: "desc" },
      AbortSignal.timeout(1_000),
    );
    expect(page.data[0]?.id).toBe("run_delta:assistant");
  });
});

describe("HermesAdapter delete", () => {
  it("deletes a session at the provider", async () => {
    const { adapter, calls } = await startServer(({ path, method, response }) => {
      if (path === "/api/sessions/api-1" && method === "DELETE") {
        json(response, 200, { deleted: true });
        return;
      }
      json(response, 404, { error: "not_found" });
    });

    await adapter.deleteSession("pi-hermes:api-1", AbortSignal.timeout(1_000));

    expect(
      calls.some(
        (call) => call.method === "DELETE" && call.path === "/api/sessions/api-1",
      ),
    ).toBe(true);
  });
});
