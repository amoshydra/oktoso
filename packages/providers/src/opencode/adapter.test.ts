import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, describe, expect, it } from "vitest";
import {
  OpenCodeAdapter,
  STALE_RUNNING_MS,
  openCodeSessionStatus,
  type OpenCodeSessionRaw,
} from "./adapter";

function session(
  time: Partial<OpenCodeSessionRaw["time"]>,
  outcome?: OpenCodeSessionRaw["outcome"],
  fork?: OpenCodeSessionRaw["fork"],
): OpenCodeSessionRaw {
  return {
    id: "ses_test",
    title: "Test session",
    time: { created: 1_000, updated: 1_000, ...time },
    ...(outcome ? { outcome } : {}),
    ...(fork ? { fork } : {}),
  };
}

interface RecordedCall {
  method: string;
  path: string;
  body: unknown;
}

function json(response: import("node:http").ServerResponse, status: number, body: unknown) {
  response.writeHead(status, { "content-type": "application/json" });
  response.end(JSON.stringify(body));
}

const servers: Server[] = [];

afterEach(async () => {
  await Promise.all(
    servers.splice(0).map(
      (server) =>
        new Promise<void>((resolve) => {
          server.close(() => resolve());
        }),
    ),
  );
});

async function retryServer(
  stageFiles: unknown[],
  diffFiles: unknown[] = [],
): Promise<{
  adapter: OpenCodeAdapter;
  calls: RecordedCall[];
}> {
  const calls: RecordedCall[] = [];
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://localhost");
    let raw = "";
    request.on("data", (chunk) => {
      raw += chunk;
    });
    request.on("end", () => {
      const body = raw ? JSON.parse(raw) : undefined;
      calls.push({ method: request.method ?? "GET", path: url.pathname, body });
      if (url.pathname.endsWith("/message")) {
        json(response, 200, {
          data: [
            {
              id: "msg_assistant",
              type: "assistant",
              time: { created: 2, completed: 3 },
              content: [],
              error: { type: "provider.quota" },
            },
            {
              id: "msg_user",
              type: "user",
              time: { created: 1 },
              text: "retry me",
            },
          ],
          cursor: { next: null, previous: null },
        });
        return;
      }
      if (url.pathname.endsWith("/diff")) {
        json(response, 200, { data: diffFiles });
        return;
      }
      if (url.pathname.endsWith("/revert/stage")) {
        json(response, 200, {
          data: { messageID: "msg_user", files: stageFiles },
        });
        return;
      }
      if (url.pathname.endsWith("/revert/commit")) {
        response.writeHead(204);
        response.end();
        return;
      }
      if (url.pathname.endsWith("/revert")) {
        response.writeHead(204);
        response.end();
        return;
      }
      if (url.pathname.endsWith("/prompt")) {
        json(response, 200, { data: { id: "msg_new" } });
        return;
      }
      response.writeHead(404);
      response.end();
    });
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address() as AddressInfo;
  return {
    adapter: new OpenCodeAdapter({
      id: "desktop-opencode",
      baseUrl: `http://127.0.0.1:${address.port}`,
      password: "test",
    }),
    calls,
  };
}

describe("OpenCodeAdapter.readFile and openFile", () => {
  it("names the path when a project file is missing", async () => {
    const server = createServer((_request, response) => {
      response.writeHead(404, { "content-type": "application/json" });
      response.end(JSON.stringify({ error: "not found" }));
    });
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address() as AddressInfo;

    const adapter = new OpenCodeAdapter({
      id: "desktop-opencode",
      baseUrl: `http://127.0.0.1:${address.port}`,
      password: "test",
    });

    await expect(
      adapter.readFile(
        {
          ref: "ses_test",
          directory: "/tmp/project",
          path: "docs/reports/missing.html",
        },
        AbortSignal.timeout(5_000),
      ),
    ).rejects.toThrow(
      "File not found in this session's working directory: docs/reports/missing.html",
    );
  });

  it("retries through the provider when a symlink target escapes the root scope", async () => {
    const requests: Array<{
      path: string;
      directory: string | null;
      range: string | undefined;
    }> = [];
    const server = createServer((request, response) => {
      const url = new URL(request.url ?? "/", "http://localhost");
      const directory = url.searchParams.get("location[directory]");
      requests.push({
        path: url.pathname,
        directory,
        range: request.headers.range,
      });
      if (directory !== "/") {
        response.writeHead(404, { "content-type": "application/json" });
        response.end(
          JSON.stringify({
            _tag: "FileNotFoundError",
            path: "references/alias.mp4",
            message: "File not found",
          }),
        );
        return;
      }
      response.writeHead(206, {
        "content-type": "video/mp4",
        "content-range": "bytes 0-3/100",
        "content-length": "4",
      });
      response.end("clip");
    });
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address() as AddressInfo;
    const adapter = new OpenCodeAdapter({
      id: "desktop-opencode",
      baseUrl: `http://127.0.0.1:${address.port}`,
      password: "test",
    });

    const opened = await adapter.openFile(
      {
        ref: "ses_test",
        directory: "/tmp/project",
        path: "references/alias.mp4",
        range: "bytes=0-3",
      },
      AbortSignal.timeout(5_000),
    );

    expect(requests).toEqual([
      {
        path: "/api/fs/read/references/alias.mp4",
        directory: "/tmp/project",
        range: "bytes=0-3",
      },
      {
        path: "/api/fs/read/tmp/project/references/alias.mp4",
        directory: "/",
        range: "bytes=0-3",
      },
    ]);
    expect(opened.status).toBe(206);
    if (opened.status === 416) throw new Error("unsatisfiable");
    expect(await new Response(opened.stream).text()).toBe("clip");
  });
});

describe("OpenCodeAdapter.findFiles", () => {
  it("caches and coalesces repeated searches for the same query", async () => {
    let requests = 0;
    const server = createServer((request, response) => {
      requests += 1;
      const url = new URL(request.url ?? "/", "http://localhost");
      response.writeHead(200, { "content-type": "application/json" });
      response.end(
        JSON.stringify({
          location: { directory: url.searchParams.get("location[directory]") },
          data: [{ path: "src/status.ts", type: "file" }],
        }),
      );
    });
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address() as AddressInfo;
    const adapter = new OpenCodeAdapter({
      id: "desktop-opencode",
      baseUrl: `http://127.0.0.1:${address.port}`,
      password: "test",
    });
    const input = {
      ref: "desktop-opencode:ses_test",
      directory: "/tmp/project",
      query: "status.ts",
      limit: 25,
    };
    const signal = AbortSignal.timeout(5_000);

    const [first, second] = await Promise.all([
      adapter.findFiles(input, signal),
      adapter.findFiles(input, signal),
    ]);
    const third = await adapter.findFiles(input, signal);

    expect(first).toEqual(["src/status.ts"]);
    expect(second).toEqual(["src/status.ts"]);
    expect(third).toEqual(["src/status.ts"]);
    expect(requests).toBe(1);
  });

  it("forwards the location, query, type, and limit and normalizes results", async () => {
    let seen: URL | undefined;
    const server = createServer((request, response) => {
      seen = new URL(request.url ?? "/", "http://localhost");
      json(response, 200, {
        location: { directory: "/tmp/project" },
        data: [
          { path: "src/status.ts", type: "file" },
          { path: "/tmp/project/tests/status.ts", type: "file" },
          { path: "../escape.ts", type: "file" },
          { path: "/outside/secret.ts", type: "file" },
        ],
      });
    });
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address() as AddressInfo;
    const adapter = new OpenCodeAdapter({
      id: "desktop-opencode",
      baseUrl: `http://127.0.0.1:${address.port}`,
      password: "test",
    });

    const paths = await adapter.findFiles(
      {
        ref: "desktop-opencode:ses_test",
        directory: "/tmp/project",
        query: "status.ts",
        limit: 25,
      },
      AbortSignal.timeout(5_000),
    );

    expect(paths).toEqual(["src/status.ts", "tests/status.ts"]);
    expect(seen?.pathname).toBe("/api/fs/find");
    expect(seen?.searchParams.get("location[directory]")).toBe("/tmp/project");
    expect(seen?.searchParams.get("query")).toBe("status.ts");
    expect(seen?.searchParams.get("type")).toBe("file");
    expect(seen?.searchParams.get("limit")).toBe("25");
  });
});

describe("OpenCodeAdapter.openFile", () => {
  it("forwards a seek upstream and keeps the provider's content range", async () => {
    let seen: string | undefined;
    const server = createServer((request, response) => {
      seen = request.headers.range;
      response.writeHead(206, {
        "content-type": "video/mp4",
        "content-range": "bytes 2-3/10",
        "content-length": "2",
      });
      response.end("cd");
    });
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address() as AddressInfo;
    const adapter = new OpenCodeAdapter({
      id: "desktop-opencode",
      baseUrl: `http://127.0.0.1:${address.port}`,
      password: "test",
    });

    const opened = await adapter.openFile(
      {
        ref: "ses_test",
        directory: "/tmp/project",
        path: "clips/race.mp4",
        maxBytes: 256 * 1024 * 1024,
        range: "bytes=2-3",
      },
      AbortSignal.timeout(5_000),
    );

    expect(seen).toBe("bytes=2-3");
    expect(opened.status).toBe(206);
    if (opened.status === 416) throw new Error("unsatisfiable");
    expect(opened.contentRange).toBe("bytes 2-3/10");
    expect(opened.filename).toBe("race.mp4");
    expect(await new Response(opened.stream).text()).toBe("cd");
  });
});


describe("OpenCodeAdapter live compaction", () => {
  it("emits a running compaction before its summary, then updates it", async () => {
    const server = createServer((request, response) => {
      if (request.url !== "/api/event") {
        response.writeHead(404);
        response.end();
        return;
      }
      response.writeHead(200, { "content-type": "text/event-stream" });
      const base = {
        id: "msg_compaction",
        sessionID: "ses_test",
        role: "system",
        type: "compaction",
        reason: "auto",
        time: { created: 1_000 },
      };
      response.write(
        `data: ${JSON.stringify({
          type: "message.updated",
          properties: { info: { ...base, status: "running" } },
        })}\n\n`,
      );
      setTimeout(() => {
        response.write(
          `data: ${JSON.stringify({
            type: "message.updated",
            properties: {
              info: { ...base, status: "completed", summary: "compressed history" },
            },
          })}\n\n`,
        );
      }, 20);
    });
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address() as AddressInfo;
    const adapter = new OpenCodeAdapter({
      id: "desktop-opencode",
      baseUrl: `http://127.0.0.1:${address.port}`,
      password: "test",
    });

    type Part = { type: string; status?: string; summary?: string };
    const found: Part[] = [];
    const stop = await adapter.subscribe((event) => {
      if (event.type !== "message.updated" && event.type !== "message.created") return;
      const message = (event.data as { message?: { parts?: Part[] } }).message;
      const part = message?.parts?.find((entry) => entry.type === "compaction");
      if (part) found.push(part);
    }, AbortSignal.timeout(5_000));

    const started = Date.now();
    while (found.length < 2 && Date.now() - started < 3_000) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    stop();

    expect(found[0]).toMatchObject({
      type: "compaction",
      status: "running",
      summary: "",
    });
    expect(found[1]).toMatchObject({
      type: "compaction",
      status: "completed",
      summary: "compressed history",
    });
  });
});

describe("OpenCodeAdapter live part deltas", () => {
  it("appends message.part.delta to an existing live part and keeps full snapshots safe", async () => {
    const server = createServer((request, response) => {
      if (request.url !== "/api/event") {
        response.writeHead(404);
        response.end();
        return;
      }
      response.writeHead(200, { "content-type": "text/event-stream" });
      const send = (type: string, properties: unknown) => {
        response.write(`data: ${JSON.stringify({ type, properties })}\n\n`);
      };
      const base = {
        id: "msg_delta",
        sessionID: "ses_test",
        role: "assistant",
        time: { created: 1_000 },
      };
      send("message.updated", { info: base });
      send("message.part.updated", {
        part: {
          id: "prt_text",
          messageID: "msg_delta",
          sessionID: "ses_test",
          type: "text",
          text: "",
        },
      });
      send("message.part.delta", {
        sessionID: "ses_test",
        messageID: "msg_delta",
        partID: "prt_text",
        field: "text",
        delta: "Hel",
      });
      send("message.part.delta", {
        sessionID: "ses_test",
        messageID: "msg_delta",
        partID: "prt_text",
        field: "text",
        delta: "lo",
      });
      send("message.part.updated", {
        part: {
          id: "prt_text",
          messageID: "msg_delta",
          sessionID: "ses_test",
          type: "text",
          text: "Hello!",
        },
      });
      send("message.part.delta", {
        sessionID: "ses_test",
        messageID: "msg_delta",
        partID: "prt_missing",
        field: "text",
        delta: "orphan",
      });
    });
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address() as AddressInfo;
    const adapter = new OpenCodeAdapter({
      id: "desktop-opencode",
      baseUrl: `http://127.0.0.1:${address.port}`,
      password: "test",
    });

    const texts: string[] = [];
    let fallbackEvent: string | undefined;
    const stop = await adapter.subscribe((event) => {
      if (event.type === "message.created" || event.type === "message.updated") {
        const message = (event.data as {
          message?: { parts?: Array<{ type: string; text?: string }> };
        }).message;
        const text = message?.parts?.find((part) => part.type === "text")?.text;
        if (text) texts.push(text);
        return;
      }
      if (event.type === "session.updated") {
        fallbackEvent = (event.data as { eventType?: string }).eventType;
      }
    }, AbortSignal.timeout(5_000));

    const started = Date.now();
    while (
      fallbackEvent === undefined &&
      Date.now() - started < 3_000
    ) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    stop();

    expect(texts).toContain("Hel");
    expect(texts).toContain("Hello");
    expect(texts).toContain("Hello!");
    expect(texts.some((text) => text.includes("Hello!lo"))).toBe(false);
    expect(fallbackEvent).toBe("message.part.delta");
  });
});

describe("OpenCodeAdapter session stream events", () => {
  it("streams session reasoning and text events as live message snapshots", async () => {
    const server = createServer((request, response) => {
      if (request.url !== "/api/event") {
        response.writeHead(404);
        response.end();
        return;
      }
      response.writeHead(200, { "content-type": "text/event-stream" });
      const send = (type: string, data: Record<string, unknown>) => {
        response.write(
          `data: ${JSON.stringify({ id: `evt_${type}`, created: 1_500, type, data })}\n\n`,
        );
      };
      const base = {
        sessionID: "ses_test",
        assistantMessageID: "msg_stream",
      };
      send("session.step.started", {
        ...base,
        agent: "build",
        started: 1_000,
      });
      send("session.reasoning.started", { ...base, ordinal: 0 });
      send("session.reasoning.delta", {
        ...base,
        ordinal: 0,
        delta: "think",
      });
      send("session.reasoning.ended", {
        ...base,
        ordinal: 0,
        text: "think more",
      });
      send("session.text.started", { ...base, ordinal: 0 });
      send("session.text.delta", { ...base, ordinal: 0, delta: "Hel" });
      send("session.text.ended", { ...base, ordinal: 0, text: "Hello" });
      send("session.step.ended", {
        ...base,
        finish: "stop",
        tokens: { input: 1, output: 1 },
      });
      send("session.execution.succeeded", { sessionID: "ses_test" });
    });
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address() as AddressInfo;
    const adapter = new OpenCodeAdapter({
      id: "desktop-opencode",
      baseUrl: `http://127.0.0.1:${address.port}`,
      password: "test",
    });

    const snapshots: Array<{
      type: string;
      createdAt?: number;
      completedAt?: number;
      streaming?: boolean;
      parts?: Array<{ type: string; text?: string }>;
    }> = [];
    let updatedEvent: string | undefined;
    const stop = await adapter.subscribe((event) => {
      if (event.type === "message.created" || event.type === "message.updated") {
        const message = (event.data as {
          message?: {
            createdAt?: number;
            completedAt?: number;
            streaming?: boolean;
            parts?: Array<{ type: string; text?: string }>;
          };
        }).message;
        snapshots.push({
          type: event.type,
          createdAt: message?.createdAt,
          completedAt: message?.completedAt,
          streaming: message?.streaming,
          parts: message?.parts,
        });
        return;
      }
      if (event.type === "session.updated") {
        updatedEvent = (event.data as { eventType?: string }).eventType;
      }
    }, AbortSignal.timeout(5_000));

    const started = Date.now();
    while (updatedEvent === undefined && Date.now() - started < 3_000) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    stop();

    expect(snapshots[0]?.type).toBe("message.created");
    expect(snapshots[0]?.createdAt).toBe(1_000);
    expect(snapshots[0]?.streaming).toBe(true);
    expect(
      snapshots.map((snapshot) =>
        (snapshot.parts ?? [])
          .map((part) => `${part.type}:${part.text ?? ""}`)
          .join("|"),
      ),
    ).toEqual([
      "reasoning:",
      "reasoning:think",
      "reasoning:think more",
      "reasoning:think more|text:",
      "reasoning:think more|text:Hel",
      "reasoning:think more|text:Hello",
      "reasoning:think more|text:Hello",
    ]);
    expect(snapshots.at(-1)?.type).toBe("message.updated");
    expect(snapshots.at(-1)?.streaming).toBeUndefined();
    expect(snapshots.at(-1)?.completedAt).toBe(1_500);
    expect(updatedEvent).toBe("session.execution.succeeded");
  });
});

describe("OpenCodeAdapter live reasoning reads", () => {
  it("overlays live reasoning text on an in-flight stored message", async () => {
    const server = createServer((request, response) => {
      if (request.url === "/api/event") {
        response.writeHead(200, { "content-type": "text/event-stream" });
        const base = {
          sessionID: "ses_test",
          assistantMessageID: "msg_stream",
        };
        const send = (type: string, data: Record<string, unknown>) => {
          response.write(
            `data: ${JSON.stringify({ created: 1_000, type, data })}\n\n`,
          );
        };
        send("session.step.started", { ...base, started: 1_000 });
        send("session.reasoning.started", { ...base, ordinal: 0 });
        send("session.reasoning.delta", {
          ...base,
          ordinal: 0,
          delta: "live reasoning",
        });
        return;
      }
      if (request.url?.startsWith("/api/session/ses_test/message")) {
        json(response, 200, {
          data: [
            {
              id: "msg_stream",
              type: "assistant",
              time: { created: 1_000, firstToken: 1_001 },
              content: [
                { type: "reasoning", text: "", time: { started: 1_000 } },
                { type: "text", text: "", time: { started: 1_000 } },
              ],
            },
          ],
          cursor: { previous: null, next: null },
        });
        return;
      }
      json(response, 404, {});
    });
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address() as AddressInfo;
    const adapter = new OpenCodeAdapter({
      id: "desktop-opencode",
      baseUrl: `http://127.0.0.1:${address.port}`,
      password: "test",
    });

    let sawDelta = false;
    const stop = await adapter.subscribe((event) => {
      if (event.type !== "message.created" && event.type !== "message.updated") {
        return;
      }
      const message = (event.data as {
        message?: { parts?: Array<{ type: string; text?: string }> };
      }).message;
      if (
        message?.parts?.some(
          (part) => part.type === "reasoning" && part.text === "live reasoning",
        )
      ) {
        sawDelta = true;
      }
    }, AbortSignal.timeout(5_000));

    const started = Date.now();
    while (!sawDelta && Date.now() - started < 3_000) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    const page = await adapter.getMessages(
      "desktop-opencode:ses_test",
      { limit: 10 },
      AbortSignal.timeout(5_000),
    );
    stop();

    const assistant = page.data.find((message) => message.role === "assistant");
    expect(assistant?.streaming).toBe(true);
    expect(assistant?.parts).toContainEqual({
      type: "reasoning",
      text: "live reasoning",
    });
  });
});

describe("OpenCodeAdapter live shell records", () => {
  it("streams a top-level shell record as a system shell message", async () => {
    const server = createServer((request, response) => {
      if (request.url !== "/api/event") {
        response.writeHead(404);
        response.end();
        return;
      }
      response.writeHead(200, { "content-type": "text/event-stream" });
      const base = {
        id: "msg_shell",
        sessionID: "ses_test",
        role: "system",
        type: "shell",
        shellID: "sh_live",
        command: "pnpm dev",
        metadata: { background: true },
        time: { created: 1_000 },
      };
      response.write(
        `data: ${JSON.stringify({
          type: "message.created",
          properties: { info: { ...base, status: "running" } },
        })}\n\n`,
      );
      setTimeout(() => {
        response.write(
          `data: ${JSON.stringify({
            type: "message.updated",
            properties: {
              info: {
                ...base,
                status: "exited",
                exit: 0,
                time: { created: 1_000, completed: 2_000 },
                output: {
                  output: "ready in 1.2s",
                  cursor: 12,
                  size: 12,
                  truncated: false,
                },
              },
            },
          })}\n\n`,
        );
      }, 20);
    });
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address() as AddressInfo;
    const adapter = new OpenCodeAdapter({
      id: "desktop-opencode",
      baseUrl: `http://127.0.0.1:${address.port}`,
      password: "test",
    });

    type Part = {
      type: string;
      id?: string;
      command?: string;
      status?: string;
      background?: boolean;
      exit?: number;
      output?: string;
      completedAt?: number;
    };
    const found: Array<{ type: string; role?: string; parts?: Part[] }> = [];
    const stop = await adapter.subscribe((event) => {
      if (event.type !== "message.updated" && event.type !== "message.created") return;
      const message = (event.data as {
        message?: { role?: string; parts?: Part[] };
      }).message;
      if (message) found.push({ type: event.type, ...message });
    }, AbortSignal.timeout(5_000));

    const started = Date.now();
    while (found.length < 2 && Date.now() - started < 3_000) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    stop();

    expect(found).toHaveLength(2);
    expect(found[0]).toMatchObject({
      type: "message.created",
      role: "system",
      parts: [
        {
          type: "shell",
          id: "sh_live",
          command: "pnpm dev",
          status: "running",
          background: true,
        },
      ],
    });
    expect(found[1]).toMatchObject({
      type: "message.updated",
      role: "system",
      parts: [
        {
          type: "shell",
          id: "sh_live",
          status: "exited",
          exit: 0,
          output: "ready in 1.2s",
          completedAt: 2_000,
        },
      ],
    });
  });
});

describe("OpenCodeAdapter background shell results", () => {
  const userText =
    'Run the build.\n\n<background-result kind="shell" id="sh_bg" state="completed" command="cd /home/me/project && echo ">out.txt" && sh -c "pnpm build"">\nbuilt in 1.4s\n';

  it("splits an injected result into the prompt and a system shell message", async () => {
    const server = createServer((request, response) => {
      if (request.url?.startsWith("/api/session/ses_test/message")) {
        json(response, 200, {
          data: [
            {
              id: "msg_user",
              type: "user",
              time: { created: 1_000 },
              text: userText,
              files: [],
            },
          ],
          cursor: { next: null, previous: null },
        });
        return;
      }
      response.writeHead(404);
      response.end();
    });
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address() as AddressInfo;
    const adapter = new OpenCodeAdapter({
      id: "desktop-opencode",
      baseUrl: `http://127.0.0.1:${address.port}`,
      password: "test",
    });

    const page = await adapter.getMessages(
      "desktop-opencode:ses_test",
      { limit: 50, order: "asc" },
      AbortSignal.timeout(5_000),
    );

    expect(page.data).toHaveLength(2);
    expect(page.data[0]).toMatchObject({
      id: "msg_user",
      role: "user",
      parts: [{ type: "text", text: "Run the build." }],
    });
    expect(page.data[1]).toMatchObject({
      id: "msg_user:background:0",
      role: "system",
      createdAt: 1_000,
      parts: [
        {
          type: "shell",
          id: "sh_bg",
          command: 'cd /home/me/project && echo ">out.txt" && sh -c "pnpm build"',
          status: "completed",
          background: true,
          output: "built in 1.4s\n",
        },
      ],
    });
  });

  it("emits a live background result as its own system message", async () => {
    const server = createServer((request, response) => {
      if (request.url !== "/api/event") {
        response.writeHead(404);
        response.end();
        return;
      }
      response.writeHead(200, { "content-type": "text/event-stream" });
      response.write(
        `data: ${JSON.stringify({
          type: "message.created",
          properties: {
            info: {
              id: "msg_user",
              sessionID: "ses_test",
              role: "user",
              type: "user",
              text: userText,
              time: { created: 1_000 },
            },
          },
        })}\n\n`,
      );
    });
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address() as AddressInfo;
    const adapter = new OpenCodeAdapter({
      id: "desktop-opencode",
      baseUrl: `http://127.0.0.1:${address.port}`,
      password: "test",
    });

    type Message = {
      id?: string;
      role?: string;
      parts?: Array<Record<string, unknown>>;
    };
    const found: Message[] = [];
    const stop = await adapter.subscribe((event) => {
      if (event.type !== "message.updated" && event.type !== "message.created") return;
      const message = (event.data as { message?: Message }).message;
      if (message) found.push(message);
    }, AbortSignal.timeout(5_000));

    const started = Date.now();
    while (found.length < 2 && Date.now() - started < 3_000) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    stop();

    expect(found).toHaveLength(2);
    expect(found[0]).toMatchObject({
      id: "msg_user",
      role: "user",
      parts: [{ type: "text", text: "Run the build." }],
    });
    expect(found[1]).toMatchObject({
      id: "msg_user:background:0",
      role: "system",
      parts: [
        {
          type: "shell",
          id: "sh_bg",
          command: 'cd /home/me/project && echo ">out.txt" && sh -c "pnpm build"',
          status: "completed",
          background: true,
          output: "built in 1.4s\n",
        },
      ],
    });
  });
});

describe("OpenCodeAdapter failed compaction", () => {

  it("keeps a failed compaction with its error and retryability", async () => {
    const server = createServer((request, response) => {
      if (request.url !== "/api/event") {
        response.writeHead(404);
        response.end();
        return;
      }
      response.writeHead(200, { "content-type": "text/event-stream" });
      const base = {
        sessionID: "ses_test",
        role: "system",
        type: "compaction",
        reason: "manual",
        time: { created: 1_000 },
      };
      const frames = [
        {
          id: "msg_unavailable",
          status: "failed",
          error: { type: "compaction.unavailable", message: "Nothing to compact yet" },
        },
        {
          id: "msg_failed",
          status: "failed",
          error: { type: "provider_error", message: "The model timed out" },
        },
      ];
      for (const frame of frames) {
        response.write(
          `data: ${JSON.stringify({
            type: "message.updated",
            properties: { info: { ...base, ...frame } },
          })}\n\n`,
        );
      }
    });
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address() as AddressInfo;
    const adapter = new OpenCodeAdapter({
      id: "desktop-opencode",
      baseUrl: `http://127.0.0.1:${address.port}`,
      password: "test",
    });

    type Part = { type: string; status?: string; error?: string; retryable?: boolean };
    const found: Part[] = [];
    const stop = await adapter.subscribe((event) => {
      if (event.type !== "message.updated" && event.type !== "message.created") return;
      const message = (event.data as { message?: { parts?: Part[] } }).message;
      const part = message?.parts?.find((entry) => entry.type === "compaction");
      if (part) found.push(part);
    }, AbortSignal.timeout(5_000));

    const started = Date.now();
    while (found.length < 2 && Date.now() - started < 3_000) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    stop();

    expect(found[0]).toMatchObject({
      type: "compaction",
      status: "failed",
      error: "Nothing to compact yet",
      retryable: false,
    });
    expect(found[1]).toMatchObject({
      type: "compaction",
      status: "failed",
      error: "The model timed out",
      retryable: true,
    });
  });
});

describe("OpenCodeAdapter form attention", () => {
  it("keeps option descriptions, the custom answer, and required fields", async () => {
    const server = createServer((request, response) => {
      if (request.url?.startsWith("/api/permission/request")) {
        json(response, 200, { data: [] });
        return;
      }
      if (request.url?.startsWith("/api/form")) {
        json(response, 200, {
          data: [
            {
              id: "frm_1",
              sessionID: "ses_test",
              title: "Questions",
              fields: [
                {
                  key: "q0",
                  title: "TUI dependencies",
                  description: "How should the TUI handle terminal input?",
                  type: "string",
                  options: [
                    {
                      value: "x/term",
                      label: "golang.org/x/term only",
                      description: "Adds two modules and keeps cross-compiles.",
                    },
                  ],
                  custom: true,
                },
              ],
            },
          ],
        });
        return;
      }
      response.writeHead(404);
      response.end();
    });
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address() as AddressInfo;
    const adapter = new OpenCodeAdapter({
      id: "desktop-opencode",
      baseUrl: `http://127.0.0.1:${address.port}`,
      password: "test",
    });

    const attention = await adapter.listAttention(
      [],
      AbortSignal.timeout(5_000),
    );
    const form = attention.find((item) => item.type === "question");
    expect(form?.summary).toBe("1 field needs an answer");
    expect(form?.fields?.[0]).toMatchObject({
      id: "q0",
      description: "How should the TUI handle terminal input?",
      required: true,
      custom: true,
      options: [
        {
          value: "x/term",
          label: "golang.org/x/term only",
          description: "Adds two modules and keeps cross-compiles.",
        },
      ],
    });
  });
});

describe("OpenCodeAdapter.retryMessage", () => {
  it("reverts the failed user turn and replays its text", async () => {
    const { adapter, calls } = await retryServer([]);
    const result = await adapter.retryMessage(
      "desktop-opencode:ses_test",
      "msg_assistant",
      AbortSignal.timeout(5_000),
    );

    expect(result).toEqual({ accepted: true, messageID: "msg_new" });
    expect(calls.map((call) => `${call.method} ${call.path}`)).toEqual([
      "GET /api/session/ses_test/message",
      "POST /api/session/ses_test/revert/stage",
      "POST /api/session/ses_test/revert/commit",
      "POST /api/session/ses_test/prompt",
    ]);
    expect(calls[1]?.body).toEqual({ messageID: "msg_user" });
    expect(calls[3]?.body).toEqual({ text: "retry me", delivery: "steer" });
  });

  it("refuses to retry a turn that changed files", async () => {
    const { adapter, calls } = await retryServer([{ path: "src/app.ts" }]);
    await expect(
      adapter.retryMessage(
        "desktop-opencode:ses_test",
        "msg_assistant",
        AbortSignal.timeout(5_000),
      ),
    ).rejects.toThrow(/changed file/);
    expect(calls.map((call) => `${call.method} ${call.path}`)).toEqual([
      "GET /api/session/ses_test/message",
      "POST /api/session/ses_test/revert/stage",
      "DELETE /api/session/ses_test/revert",
    ]);
  });

  it("previews a rewrite with no changed files without mutating", async () => {
    const { adapter, calls } = await retryServer([], []);
    const preview = await adapter.retryPreview(
      "desktop-opencode:ses_test",
      "msg_assistant",
      AbortSignal.timeout(5_000),
    );
    expect(preview).toEqual({ preservesHistory: false });
    expect(calls.map((call) => `${call.method} ${call.path}`)).toEqual([
      "GET /api/session/ses_test/message",
      "GET /api/session/ses_test/diff",
    ]);
  });

  it("blocks a retry in the preview when the turn changed files", async () => {
    const files = [
      {
        file: "src/app.ts",
        status: "modified",
        additions: 1,
        deletions: 0,
      },
    ];
    const { adapter, calls } = await retryServer([], files);
    const preview = await adapter.retryPreview(
      "desktop-opencode:ses_test",
      "msg_assistant",
      AbortSignal.timeout(5_000),
    );
    expect(preview).toEqual({
      preservesHistory: false,
      blocked: {
        message:
          "Retry would restore 1 changed file. Use Continue or Edit & fork.",
        files: [
          {
            path: "src/app.ts",
            status: "modified",
            additions: 1,
            deletions: 0,
          },
        ],
      },
    });
    expect(
      calls.some((call) => call.path.includes("/revert")),
    ).toBe(false);
  });
});

async function historyServer(
  turns: Array<{ id: string; text: string }> = [
    { id: "msg_user", text: "undo me" },
  ],
): Promise<{
  adapter: OpenCodeAdapter;
  calls: RecordedCall[];
}> {
  const calls: RecordedCall[] = [];
  let revert: { messageID: string; files: unknown[] } | undefined;
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://localhost");
    let raw = "";
    request.on("data", (chunk) => {
      raw += chunk;
    });
    request.on("end", () => {
      const body = raw ? JSON.parse(raw) : undefined;
      calls.push({ method: request.method ?? "GET", path: url.pathname, body });
      if (url.pathname === "/api/session/ses_test") {
        json(response, 200, {
          data: {
            id: "ses_test",
            title: "Test session",
            time: { created: 1, updated: 2 },
            ...(revert ? { revert } : {}),
          },
        });
        return;
      }
      if (url.pathname.endsWith("/message")) {
        json(response, 200, {
          data: [...turns].reverse().map((turn, index) => ({
            id: turn.id,
            type: "user",
            time: { created: turns.length - index },
            text: turn.text,
            ...(turn.id === "msg_user"
              ? {
                  files: [
                    {
                      name: "notes.md",
                      mime: "text/markdown",
                      url: "file:///notes.md",
                    },
                  ],
                }
              : {}),
          })),
          cursor: { next: null, previous: null },
        });
        return;
      }
      if (url.pathname.endsWith("/diff")) {
        json(response, 200, {
          data: [
            {
              file: "src/api.ts",
              status: "modified",
              additions: 2,
              deletions: 1,
            },
          ],
        });
        return;
      }
      if (url.pathname.endsWith("/revert/stage")) {
        const applyFiles = (body as { files?: unknown })?.files === true;
        revert = {
          messageID: String((body as { messageID?: unknown })?.messageID),
          files: applyFiles
            ? [
                {
                  file: "src/api.ts",
                  status: "modified",
                  additions: 2,
                  deletions: 1,
                },
              ]
            : [],
        };
        json(response, 200, { data: revert });
        return;
      }
      if (url.pathname.endsWith("/revert/commit")) {
        revert = undefined;
        response.writeHead(204);
        response.end();
        return;
      }
      if (url.pathname.endsWith("/revert")) {
        revert = undefined;
        response.writeHead(204);
        response.end();
        return;
      }
      response.writeHead(404);
      response.end();
    });
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address() as AddressInfo;
  return {
    adapter: new OpenCodeAdapter({
      id: "desktop-opencode",
      baseUrl: `http://127.0.0.1:${address.port}`,
      password: "test",
    }),
    calls,
  };
}

describe("OpenCodeAdapter history", () => {
  it("reports the latest turn as undoable", async () => {
    const { adapter } = await historyServer();
    const history = await adapter.history(
      "desktop-opencode:ses_test",
      AbortSignal.timeout(5_000),
    );
    expect(history).toEqual({
      mode: "revert",
      canUndo: true,
      canRedo: false,
    });
  });

  it("stages a conversation-only undo and returns the prompt", async () => {
    const { adapter, calls } = await historyServer();
    const undone = await adapter.undoLastTurn(
      "desktop-opencode:ses_test",
      AbortSignal.timeout(5_000),
    );

    expect(undone).toEqual({
      mode: "revert",
      canUndo: false,
      canRedo: true,
      staged: {
        messageId: "msg_user",
        files: [
          {
            path: "src/api.ts",
            status: "modified",
            additions: 2,
            deletions: 1,
          },
        ],
        filesRestored: false,
      },
      prompt: { text: "undo me", attachments: ["notes.md"] },
    });
    expect(
      calls.find((call) => call.path.endsWith("/revert/stage"))?.body,
    ).toEqual({ messageID: "msg_user", files: false });
    expect(
      calls.some((call) => call.path.endsWith("/revert/commit")),
    ).toBe(false);
  });

  it("steps the boundary across turns for multi-undo and multi-redo", async () => {
    const { adapter } = await historyServer([
      { id: "msg_user_1", text: "first turn" },
      { id: "msg_user_2", text: "second turn" },
    ]);
    const signal = AbortSignal.timeout(5_000);

    const first = await adapter.undoLastTurn(
      "desktop-opencode:ses_test",
      signal,
    );
    expect(first.staged?.messageId).toBe("msg_user_2");
    expect(first.canUndo).toBe(true);
    expect(first.canRedo).toBe(true);
    expect(first.prompt?.text).toBe("second turn");

    const second = await adapter.undoLastTurn(
      "desktop-opencode:ses_test",
      signal,
    );
    expect(second.staged?.messageId).toBe("msg_user_1");
    expect(second.canUndo).toBe(false);
    expect(second.prompt?.text).toBe("first turn");

    // Nothing earlier is available; the state does not move.
    const blocked = await adapter.undoLastTurn(
      "desktop-opencode:ses_test",
      signal,
    );
    expect(blocked.staged?.messageId).toBe("msg_user_1");

    const redoOne = await adapter.redoLastTurn(
      "desktop-opencode:ses_test",
      signal,
    );
    expect(redoOne.staged?.messageId).toBe("msg_user_2");
    expect(redoOne.canUndo).toBe(true);
    expect(redoOne.canRedo).toBe(true);

    const redoTwo = await adapter.redoLastTurn(
      "desktop-opencode:ses_test",
      signal,
    );
    expect(redoTwo.staged).toBeUndefined();
    expect(redoTwo.canUndo).toBe(true);
    expect(redoTwo.canRedo).toBe(false);
  });

  it("keeps a staged undo visible and clears it on redo", async () => {
    const { adapter, calls } = await historyServer();
    await adapter.undoLastTurn(
      "desktop-opencode:ses_test",
      AbortSignal.timeout(5_000),
    );
    const staged = await adapter.history(
      "desktop-opencode:ses_test",
      AbortSignal.timeout(5_000),
    );
    expect(staged.canUndo).toBe(false);
    expect(staged.canRedo).toBe(true);
    expect(staged.staged?.files).toHaveLength(1);
    expect(staged.staged?.filesRestored).toBe(false);
    expect(staged.prompt).toEqual({
      text: "undo me",
      attachments: ["notes.md"],
    });

    const restored = await adapter.redoLastTurn(
      "desktop-opencode:ses_test",
      AbortSignal.timeout(5_000),
    );
    expect(restored.canUndo).toBe(true);
    expect(restored.canRedo).toBe(false);
    expect(
      calls.some(
        (call) =>
          call.method === "DELETE" && call.path.endsWith("/revert"),
      ),
    ).toBe(true);
  });

  it("restores the undone files on request and reports them applied", async () => {
    const { adapter, calls } = await historyServer();
    await adapter.undoLastTurn(
      "desktop-opencode:ses_test",
      AbortSignal.timeout(5_000),
    );

    const restored = await adapter.restoreHistoryFiles(
      "desktop-opencode:ses_test",
      AbortSignal.timeout(5_000),
    );

    expect(restored.staged?.filesRestored).toBe(true);
    expect(restored.staged?.files).toEqual([
      {
        path: "src/api.ts",
        status: "modified",
        additions: 2,
        deletions: 1,
      },
    ]);
    const stageCalls = calls.filter((call) =>
      call.path.endsWith("/revert/stage"),
    );
    expect(stageCalls.at(-1)?.body).toEqual({
      messageID: "msg_user",
      files: true,
    });
  });

  it("refuses to restore files without a staged undo", async () => {
    const { adapter } = await historyServer();
    await expect(
      adapter.restoreHistoryFiles(
        "desktop-opencode:ses_test",
        AbortSignal.timeout(5_000),
      ),
    ).rejects.toThrow(/Undo a turn/);
  });
});

async function projectRootsServer(directory: string): Promise<{
  adapter: OpenCodeAdapter;
  calls: RecordedCall[];
}> {
  const calls: RecordedCall[] = [];
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://localhost");
    calls.push({ method: request.method ?? "GET", path: url.pathname, body: undefined });
    if (url.pathname === "/api/session/ses_test") {
      json(response, 200, {
        data: {
          id: "ses_test",
          title: "Test session",
          projectID: "proj_1",
          location: { directory },
          time: { created: 1, updated: 2 },
        },
      });
      return;
    }
    if (url.pathname === "/api/project") {
      json(response, 200, [
        {
          id: "proj_1",
          canonical: "/home/me/project",
          sandboxes: ["/home/me/sandbox"],
        },
      ]);
      return;
    }
    if (url.pathname === "/api/worktree") {
      json(response, 200, [
        { directory: "/home/me/worktrees/one" },
        { directory: "/home/me/worktrees/two" },
      ]);
      return;
    }
    if (url.pathname === "/api/worktree/refresh") {
      response.writeHead(204);
      response.end();
      return;
    }
    response.writeHead(404);
    response.end();
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address() as AddressInfo;
  return {
    adapter: new OpenCodeAdapter({
      id: "desktop-opencode",
      baseUrl: `http://127.0.0.1:${address.port}`,
      password: "test",
    }),
    calls,
  };
}

describe("OpenCodeAdapter file roots", () => {
  it("includes the project canonical, sandboxes, and worktrees", async () => {
    const { adapter } = await projectRootsServer("/home/me/project");
    const roots = await adapter.fileRoots(
      "desktop-opencode:ses_test",
      AbortSignal.timeout(5_000),
    );
    expect(roots.sort()).toEqual([
      "/home/me/project",
      "/home/me/sandbox",
      "/home/me/worktrees/one",
      "/home/me/worktrees/two",
    ]);
  });

  it("does not add a session directory outside the project roots", async () => {
    const { adapter, calls } = await projectRootsServer("/etc");
    const roots = await adapter.fileRoots(
      "desktop-opencode:ses_test",
      AbortSignal.timeout(5_000),
    );
    expect(roots).not.toContain("/etc");
    expect(
      calls.some((call) => call.path === "/api/worktree/refresh"),
    ).toBe(true);
  });
});

async function promptServer(): Promise<{
  adapter: OpenCodeAdapter;
  calls: RecordedCall[];
}> {
  const calls: RecordedCall[] = [];
  const server = createServer((request, response) => {
    const url = new URL(request.url ?? "/", "http://localhost");
    let raw = "";
    request.on("data", (chunk) => {
      raw += chunk;
    });
    request.on("end", () => {
      const body = raw ? JSON.parse(raw) : undefined;
      calls.push({ method: request.method ?? "GET", path: url.pathname, body });
      if (url.pathname.endsWith("/prompt")) {
        json(response, 200, { data: { id: "msg_new" } });
        return;
      }
      if (url.pathname.endsWith("/synthetic")) {
        json(response, 200, {
          data: {
            id: (body as { id?: string } | undefined)?.id ?? "msg_synthetic",
          },
        });
        return;
      }
      if (url.pathname.endsWith("/inbox")) {
        if (request.method === "GET") {
          json(response, 200, {
            data: [
              {
                id: "inb_1",
                type: "user",
                delivery: "queue",
                time: { created: 1_500 },
                payload: { text: "queued note" },
              },
              {
                id: "inb_synthetic",
                type: "synthetic",
                delivery: "steer",
                time: { created: 1_600 },
                payload: {
                  text: "Queued synthetic notice",
                  description: "Handoff reply from other",
                  metadata: { handoffID: "hnd_test", autoApproved: true },
                },
              },
            ],
          });
          return;
        }
      }
      if (url.pathname.includes("/inbox/")) {
        response.writeHead(204);
        response.end();
        return;
      }
      response.writeHead(404);
      response.end();
    });
  });
  servers.push(server);
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  const address = server.address() as AddressInfo;
  return {
    adapter: new OpenCodeAdapter({
      id: "desktop-opencode",
      baseUrl: `http://127.0.0.1:${address.port}`,
      password: "test",
    }),
    calls,
  };
}

describe("OpenCodeAdapter delivery and inbox", () => {
  it("sends queued prompts with delivery queue", async () => {
    const { adapter, calls } = await promptServer();
    const result = await adapter.sendMessage(
      "desktop-opencode:ses_test",
      { text: "later", delivery: "queue" },
      AbortSignal.timeout(5_000),
    );

    expect(result).toEqual({
      accepted: true,
      messageID: "msg_new",
      delivery: "queue",
    });
    expect(calls[0]?.body).toEqual({ text: "later", delivery: "queue" });
  });

  it("defaults delivery to steer", async () => {
    const { adapter } = await promptServer();
    const result = await adapter.sendMessage(
      "desktop-opencode:ses_test",
      { text: "now" },
      AbortSignal.timeout(5_000),
    );
    expect(result.delivery).toBe("steer");
  });

  it("queues a synthetic notice without resuming", async () => {
    const { adapter, calls } = await promptServer();
    const result = await adapter.queueSynthetic(
      "desktop-opencode:ses_test",
      {
        id: "msg_handoff_test",
        text: "Handoff receipt",
        description: "Handoff sent to a target",
        metadata: { handoffID: "hnd_test" },
      },
      AbortSignal.timeout(5_000),
    );
    expect(result.id).toBe("msg_handoff_test");
    expect(calls).toEqual([
      {
        method: "POST",
        path: "/api/session/ses_test/synthetic",
        body: {
          id: "msg_handoff_test",
          text: "Handoff receipt",
          description: "Handoff sent to a target",
          metadata: { handoffID: "hnd_test" },
          resume: false,
        },
      },
    ]);
  });

  it("lists queued inbox items", async () => {
    const { adapter, calls } = await promptServer();
    const items = await adapter.listInbox(
      "desktop-opencode:ses_test",
      AbortSignal.timeout(5_000),
    );

    expect(items).toEqual([
      {
        id: "inb_1",
        type: "user",
        delivery: "queue",
        text: "queued note",
        createdAt: 1_500,
      },
      {
        id: "inb_synthetic",
        type: "synthetic",
        delivery: "steer",
        text: "Queued synthetic notice",
        description: "Handoff reply from other",
        metadata: { handoffID: "hnd_test", autoApproved: true },
        createdAt: 1_600,
      },
    ]);
    expect(calls.map((call) => `${call.method} ${call.path}`)).toEqual([
      "GET /api/session/ses_test/inbox",
    ]);
  });

  it("promotes and removes inbox items", async () => {
    const { adapter, calls } = await promptServer();
    await adapter.updateInbox(
      "desktop-opencode:ses_test",
      "inb_1",
      "steer",
      AbortSignal.timeout(5_000),
    );
    await adapter.deleteInbox(
      "desktop-opencode:ses_test",
      "inb_1",
      AbortSignal.timeout(5_000),
    );

    expect(calls.map((call) => `${call.method} ${call.path}`)).toEqual([
      "PATCH /api/session/ses_test/inbox/inb_1",
      "DELETE /api/session/ses_test/inbox/inb_1",
    ]);
    expect(calls[0]?.body).toEqual({ delivery: "steer" });
  });
});

describe("OpenCodeAdapter.renameSession", () => {
  it("patches the session title and returns the updated session", async () => {
    let patched: unknown;
    let title = "Test session";
    const server = createServer((request, response) => {
      const url = new URL(request.url ?? "/", "http://localhost");
      let raw = "";
      request.on("data", (chunk) => {
        raw += chunk;
      });
      request.on("end", () => {
        if (url.pathname === "/api/session/ses_test" && request.method === "PATCH") {
          const body = raw ? (JSON.parse(raw) as { title?: string }) : {};
          patched = body;
          title = body.title ?? title;
          response.writeHead(204);
          response.end();
          return;
        }
        if (url.pathname === "/api/session/ses_test") {
          json(response, 200, {
            data: { ...session({ updated: 2000 }), title },
          });
          return;
        }
        json(response, 404, { _tag: "SessionNotFoundError" });
      });
    });
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = (server.address() as AddressInfo).port;
    const adapter = new OpenCodeAdapter({
      id: "opencode",
      baseUrl: `http://127.0.0.1:${port}`,
      username: "opencode",
      password: "secret",
    });

    const updated = await adapter.renameSession(
      "opencode:ses_test",
      "Renamed session",
      AbortSignal.timeout(5_000),
    );

    expect(patched).toEqual({ title: "Renamed session" });
    expect(updated.ref).toBe("opencode:ses_test");
    expect(updated.title).toBe("Renamed session");
  });
});

describe("OpenCodeAdapter.moveSession", () => {
  it("posts the target directory and returns the moved session", async () => {
    let moved: unknown;
    let directory = "/home/me/oktoso";
    const server = createServer((request, response) => {
      const url = new URL(request.url ?? "/", "http://localhost");
      let raw = "";
      request.on("data", (chunk) => {
        raw += chunk;
      });
      request.on("end", () => {
        if (
          url.pathname === "/api/session/ses_test/move" &&
          request.method === "POST"
        ) {
          const body = raw ? (JSON.parse(raw) as { directory?: string }) : {};
          moved = body;
          directory = body.directory ?? directory;
          response.writeHead(204);
          response.end();
          return;
        }
        if (url.pathname === "/api/session/ses_test") {
          json(response, 200, {
            data: {
              ...session({ updated: 2000 }),
              location: { directory },
            },
          });
          return;
        }
        json(response, 404, { _tag: "SessionNotFoundError" });
      });
    });
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const port = (server.address() as AddressInfo).port;
    const adapter = new OpenCodeAdapter({
      id: "opencode",
      baseUrl: `http://127.0.0.1:${port}`,
      username: "opencode",
      password: "secret",
    });

    const updated = await adapter.moveSession(
      "opencode:ses_test",
      { directory: "/home/me/other" },
      AbortSignal.timeout(5_000),
    );

    expect(moved).toEqual({ directory: "/home/me/other" });
    expect(updated.directory).toBe("/home/me/other");
  });
});

describe("openCodeSessionStatus", () => {
  it("stays idle after a completed run", () => {
    expect(
      openCodeSessionStatus(
        session({ updated: 2_000, busy: 1_500, idle: 2_000 }, "succeeded"),
      ),
    ).toBe("idle");
  });

  it("is running while a new run is busy after a previous idle", () => {
    expect(
      openCodeSessionStatus(
        session({ updated: 3_000, busy: 3_000, idle: 2_000 }, "succeeded"),
        3_000,
      ),
    ).toBe("running");
  });

  it("is running for the first execution", () => {
    expect(
      openCodeSessionStatus(session({ updated: 2_000, busy: 1_500 }), 2_000),
    ).toBe("running");
  });

  it("is idle before the first execution", () => {
    expect(openCodeSessionStatus(session({ updated: 1_000 }))).toBe("idle");
  });

  it("reports a failed completed run as error", () => {
    expect(
      openCodeSessionStatus(
        session({ updated: 2_000, busy: 1_500, idle: 2_000 }, "failed"),
      ),
    ).toBe("error");
  });

  it("prefers running over the previous failed outcome", () => {
    expect(
      openCodeSessionStatus(
        session({ updated: 3_000, busy: 3_000, idle: 2_000 }, "failed"),
        3_000,
      ),
    ).toBe("running");
  });

  it("treats an interrupted run as idle", () => {
    expect(
      openCodeSessionStatus(
        session({ updated: 2_000, idle: 2_000 }, "interrupted"),
      ),
    ).toBe("idle");
  });

  it("uses idle when an older provider omits busy", () => {
    expect(
      openCodeSessionStatus(
        session({ updated: 3_000, idle: 2_000 }, "succeeded"),
      ),
    ).toBe("idle");
  });

  it("treats a session without a busy marker as idle", () => {
    expect(openCodeSessionStatus(session({ updated: 2_000 }))).toBe("idle");
  });

  it("keeps a metadata update idle when no run is busy", () => {
    expect(
      openCodeSessionStatus(session({ updated: 3_000, created: 1_000 })),
    ).toBe("idle");
  });

  it("treats a fork with no busy or idle as idle", () => {
    expect(
      openCodeSessionStatus(
        session({ updated: 2_000 }, undefined, { sessionID: "ses_parent" }),
      ),
    ).toBe("idle");
  });

  it("treats a stale busy run as idle", () => {
    expect(
      openCodeSessionStatus(
        session({ updated: 2_000, busy: 1_500 }),
        2_000 + STALE_RUNNING_MS + 1,
      ),
    ).toBe("idle");
  });

  it("treats a stale busy run after a previous idle as idle", () => {
    expect(
      openCodeSessionStatus(
        session({ updated: 2_000, busy: 3_000, idle: 1_500 }),
        2_000 + STALE_RUNNING_MS + 1,
      ),
    ).toBe("idle");
  });

  it("keeps a recent busy run running", () => {
    expect(
      openCodeSessionStatus(
        session({ updated: 2_000, busy: 1_500 }),
        2_000 + 60_000,
      ),
    ).toBe("running");
  });
});

describe("OpenCodeAdapter session titles", () => {
  it("uses a readable fallback when the provider omits the title", async () => {
    const server = createServer((request, response) => {
      const url = new URL(request.url ?? "/", "http://localhost");
      if (url.pathname === "/api/session/ses_untitled") {
        json(response, 200, {
          data: {
            id: "ses_untitled",
            time: { created: 1_000, updated: 1_000 },
          },
        });
        return;
      }
      response.writeHead(404);
      response.end();
    });
    servers.push(server);
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve),
    );
    const address = server.address() as AddressInfo;
    const adapter = new OpenCodeAdapter({
      id: "desktop-opencode",
      baseUrl: `http://127.0.0.1:${address.port}`,
      password: "test",
    });

    const session = await adapter.getSession(
      "desktop-opencode:ses_untitled",
      AbortSignal.timeout(5_000),
    );
    expect(session.title).toBe("Untitled session");
  });
});

describe("OpenCodeAdapter shells", () => {
  it("lists running shells with a bounded output preview and links", async () => {
    const seen: string[] = [];
    const server = createServer((request, response) => {
      const url = new URL(request.url ?? "/", "http://localhost");
      seen.push(url.pathname);
      if (url.pathname === "/api/shell") {
        json(response, 200, {
          location: { directory: "/home/me/project" },
          data: [
            {
              id: "sh_1",
              status: "running",
              command: "pnpm dev",
              cwd: "/home/me/project",
              shell: "/bin/zsh",
              file: "/tmp/sh_1.log",
              pid: 4321,
              metadata: { sessionID: "ses_1", background: true },
              time: { started: 1_000 },
            },
          ],
        });
        return;
      }
      if (url.pathname === "/api/shell/sh_1/output") {
        const output =
          "VITE ready\n\n  Local:   http://localhost:5173/\nListening on port 3000\n";
        json(response, 200, {
          location: { directory: "/home/me/project" },
          data: {
            output,
            cursor: output.length,
            size: output.length,
            truncated: false,
          },
        });
        return;
      }
      response.writeHead(404);
      response.end();
    });
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address() as AddressInfo;
    const adapter = new OpenCodeAdapter({
      id: "desktop-opencode",
      baseUrl: `http://127.0.0.1:${address.port}`,
      password: "test",
    });

    const shells = await adapter.listShells(
      { directories: ["/home/me/project"] },
      AbortSignal.timeout(5_000),
    );

    expect(shells).toHaveLength(1);
    expect(shells[0]).toMatchObject({
      id: "desktop-opencode:sh_1",
      nativeID: "sh_1",
      providerID: "desktop-opencode",
      sessionRef: "desktop-opencode:ses_1",
      command: "pnpm dev",
      directory: "/home/me/project",
      cwd: "/home/me/project",
      status: "running",
      pid: 4321,
      background: true,
      startedAt: 1_000,
    });
    expect(shells[0]?.output).toContain("http://localhost:5173/");
    expect(shells[0]?.urls).toContain("http://localhost:5173/");
    expect(shells[0]?.ports).toEqual([3000, 5173]);
    expect(seen).toContain("/api/shell");
  });

  it("pages captured output by absolute cursor", async () => {
    const server = createServer((request, response) => {
      const url = new URL(request.url ?? "/", "http://localhost");
      if (url.pathname === "/api/shell/sh_1/output") {
        json(response, 200, {
          location: { directory: "/home/me/project" },
          data: {
            output: "cdef",
            cursor: 6,
            size: 10,
            truncated: false,
          },
        });
        return;
      }
      response.writeHead(404);
      response.end();
    });
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address() as AddressInfo;
    const adapter = new OpenCodeAdapter({
      id: "desktop-opencode",
      baseUrl: `http://127.0.0.1:${address.port}`,
      password: "test",
    });

    const page = await adapter.shellOutput(
      "sh_1",
      { directory: "/home/me/project", cursor: 2, limit: 4 },
      AbortSignal.timeout(5_000),
    );

    expect(page).toMatchObject({
      output: "cdef",
      cursor: 6,
      size: 10,
      truncated: false,
    });
  });

  it("maps session shell events and location shells into provider events", async () => {
    const server = createServer((request, response) => {
      if (request.url !== "/api/event") {
        response.writeHead(404);
        response.end();
        return;
      }
      response.writeHead(200, { "content-type": "text/event-stream" });
      const shell = {
        id: "sh_1",
        command: "pnpm dev",
        cwd: "/home/me/project",
        shell: "/bin/zsh",
        file: "/tmp/sh_1.log",
        metadata: { sessionID: "ses_1", background: true },
        time: { started: 1_000 },
      };
      response.write(
        `data: ${JSON.stringify({
          type: "session.shell.started",
          properties: { sessionID: "ses_1", shell: { ...shell, status: "running" } },
        })}\n\n`,
      );
      response.write(
        `data: ${JSON.stringify({
          type: "session.shell.ended",
          properties: {
            sessionID: "ses_1",
            shell: {
              ...shell,
              status: "exited",
              exit: 0,
              time: { started: 1_000, completed: 2_000 },
            },
            output: {
              output: "Local: http://localhost:5173/\n",
              cursor: 29,
              size: 29,
              truncated: false,
            },
          },
        })}\n\n`,
      );
      response.write(
        `data: ${JSON.stringify({
          type: "shell.created",
          location: { directory: "/home/me/project" },
          properties: {
            info: {
              ...shell,
              id: "sh_2",
              command: "sleep 5",
              metadata: { background: true },
              status: "running",
            },
          },
        })}\n\n`,
      );
    });
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address() as AddressInfo;
    const adapter = new OpenCodeAdapter({
      id: "desktop-opencode",
      baseUrl: `http://127.0.0.1:${address.port}`,
      password: "test",
    });

    type Event = {
      type: string;
      shellRef?: string;
      sessionRef?: string;
      data?: { shell?: { output?: string; status?: string } };
    };
    const events: Event[] = [];
    const stop = await adapter.subscribe((event) => {
      if (!event.type.startsWith("shell.")) return;
      events.push(event as Event);
    }, AbortSignal.timeout(5_000));

    const started = Date.now();
    while (events.length < 3 && Date.now() - started < 3_000) {
      await new Promise((resolve) => setTimeout(resolve, 10));
    }
    stop();

    expect(events[0]).toMatchObject({
      type: "shell.created",
      shellRef: "desktop-opencode:sh_1",
      sessionRef: "desktop-opencode:ses_1",
      data: { shell: { status: "running" } },
    });
    expect(events[1]).toMatchObject({
      type: "shell.updated",
      shellRef: "desktop-opencode:sh_1",
      sessionRef: "desktop-opencode:ses_1",
      data: { shell: { status: "exited" } },
    });
    expect(events[1]?.data?.shell?.output).toContain("http://localhost:5173/");
    expect(events[2]).toMatchObject({
      type: "shell.created",
      shellRef: "desktop-opencode:sh_2",
    });
    expect(events[2]?.sessionRef).toBeUndefined();
  });
});

describe("OpenCodeAdapter workspace status", () => {
  function workspaceServer(options: {
    directory: string;
    location: "attached" | "missing" | "unknown";
    parentDirectory?: string;
    canonical?: string;
  }): Server {
    const seen: string[] = [];
    const server = createServer((request, response) => {
      const url = new URL(request.url ?? "/", "http://localhost");
      seen.push(url.pathname);
      if (url.pathname === "/api/session/ses_test") {
        json(response, 200, {
          data: {
            id: "ses_test",
            title: "Missing checkout",
            time: { created: 1_000, updated: 2_000 },
            projectID: "project-1",
            location: { directory: options.directory },
            ...(options.parentDirectory ? { parentID: "ses_parent" } : {}),
          },
        });
        return;
      }
      if (url.pathname === "/api/session/ses_parent") {
        json(response, 200, {
          data: {
            id: "ses_parent",
            title: "Parent",
            time: { created: 1_000, updated: 2_000 },
            projectID: "project-1",
            location: { directory: options.parentDirectory },
          },
        });
        return;
      }
      if (url.pathname === "/api/location") {
        expect(url.searchParams.get("location[directory]")).toBe(
          options.directory,
        );
        if (options.location === "attached") {
          json(response, 200, { directory: options.directory });
          return;
        }
        json(
          response,
          404,
          options.location === "missing"
            ? { _tag: "LocationNotFoundError", location: { directory: options.directory } }
            : { error: "not found" },
        );
        return;
      }
      if (url.pathname === "/api/project") {
        json(response, 200, [
          { id: "project-1", canonical: options.canonical ?? "/home/me/project" },
        ]);
        return;
      }
      if (url.pathname === "/api/worktree") {
        json(response, 200, []);
        return;
      }
      response.writeHead(404);
      response.end();
    });
    servers.push(server);
    return server;
  }

  async function adapterFor(server: Server): Promise<OpenCodeAdapter> {
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address() as AddressInfo;
    return new OpenCodeAdapter({
      id: "desktop-opencode",
      baseUrl: `http://127.0.0.1:${address.port}`,
      password: "test",
    });
  }

  it("reports a missing checkout with the project root recommended", async () => {
    const adapter = await adapterFor(
      workspaceServer({
        directory: "/home/me/worktrees/removed",
        location: "missing",
      }),
    );

    const workspace = await adapter.workspaceStatus(
      "desktop-opencode:ses_test",
      AbortSignal.timeout(5_000),
    );

    expect(workspace).toEqual({
      state: "missing",
      directories: ["/home/me/project"],
    });
  });

  it("prefers the parent session's directory for a subagent", async () => {
    const adapter = await adapterFor(
      workspaceServer({
        directory: "/home/me/worktrees/removed",
        location: "missing",
        parentDirectory: "/home/me/parent",
        canonical: "/home/me/project",
      }),
    );

    const workspace = await adapter.workspaceStatus(
      "desktop-opencode:ses_test",
      AbortSignal.timeout(5_000),
    );

    expect(workspace).toEqual({
      state: "missing",
      directories: ["/home/me/parent", "/home/me/project"],
    });
  });

  it("reports an attached checkout without destinations", async () => {
    const adapter = await adapterFor(
      workspaceServer({
        directory: "/home/me/project",
        location: "attached",
      }),
    );

    const workspace = await adapter.workspaceStatus(
      "desktop-opencode:ses_test",
      AbortSignal.timeout(5_000),
    );

    expect(workspace).toEqual({ state: "attached" });
  });

  it("stays unknown when the provider has no location probe", async () => {
    const adapter = await adapterFor(
      workspaceServer({
        directory: "/home/me/project",
        location: "unknown",
      }),
    );

    const workspace = await adapter.workspaceStatus(
      "desktop-opencode:ses_test",
      AbortSignal.timeout(5_000),
    );

    expect(workspace).toBeUndefined();
  });
});

describe("OpenCodeAdapter shell stop", () => {
  it("terminates a shell in its provider location", async () => {
    const calls: Array<{ method: string; path: string; location: string | null }> = [];
    const server = createServer((request, response) => {
      const url = new URL(request.url ?? "/", "http://localhost");
      calls.push({
        method: request.method ?? "GET",
        path: url.pathname,
        location: url.searchParams.get("location[directory]"),
      });
      if (url.pathname === "/api/shell/sh_1" && request.method === "DELETE") {
        response.writeHead(204);
        response.end();
        return;
      }
      response.writeHead(404);
      response.end();
    });
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address() as AddressInfo;
    const adapter = new OpenCodeAdapter({
      id: "desktop-opencode",
      baseUrl: `http://127.0.0.1:${address.port}`,
      password: "test",
    });

    await adapter.removeShell(
      "sh_1",
      { directory: "/home/me/project" },
      AbortSignal.timeout(5_000),
    );

    expect(calls).toEqual([
      {
        method: "DELETE",
        path: "/api/shell/sh_1",
        location: "/home/me/project",
      },
    ]);
  });
});

describe("usage and window", () => {
  async function usageServer(): Promise<{
    adapter: OpenCodeAdapter;
    calls: string[];
  }> {
    const calls: string[] = [];
    const server = createServer((request, response) => {
      const url = new URL(request.url ?? "/", "http://127.0.0.1");
      calls.push(url.pathname);
      if (url.pathname === "/api/model") {
        json(response, 200, {
          data: [
            {
              id: "model_1",
              modelID: "deepseek-v4.1-flash",
              providerID: "commandcode",
              name: "Flash",
              limit: { context: 1_000_000, output: 8_192 },
            },
            {
              id: "model_2",
              modelID: "no-window",
              providerID: "commandcode",
              name: "No window",
            },
          ],
        });
        return;
      }
      if (url.pathname === "/api/agent") {
        json(response, 200, { data: [] });
        return;
      }
      if (url.pathname.endsWith("/message")) {
        json(response, 200, {
          data: [
            {
              id: "msg_assistant",
              type: "assistant",
              time: { created: 1_000, completed: 2_000 },
              model: { id: "deepseek-v4.1-flash", providerID: "commandcode" },
              tokens: {
                input: 1_910,
                output: 87,
                reasoning: 20,
                cache: { read: 575_744, write: 0 },
              },
              content: [{ type: "text", text: "done" }],
            },
            {
              id: "msg_user",
              type: "user",
              time: { created: 900 },
              text: "go",
            },
          ],
          cursor: {},
        });
        return;
      }
      json(response, 404, {});
    });
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address() as AddressInfo;
    return {
      adapter: new OpenCodeAdapter({
        id: "desktop-opencode",
        baseUrl: `http://127.0.0.1:${address.port}`,
        password: "test",
      }),
      calls,
    };
  }

  it("keeps the per-turn tokens the session total hides", async () => {
    const { adapter } = await usageServer();
    const page = await adapter.getMessages(
      "desktop-opencode:ses_test",
      { limit: 10 },
      AbortSignal.timeout(5_000),
    );
    const assistant = page.data.find((message) => message.role === "assistant");
    expect(assistant?.usage).toEqual({
      input: 1_910,
      output: 87,
      reasoning: 20,
      cacheRead: 575_744,
      cacheWrite: 0,
      model: "commandcode/deepseek-v4.1-flash",
    });
    const user = page.data.find((message) => message.role === "user");
    expect(user?.usage).toBeUndefined();
  });

  it("carries the model's window only when the provider publishes one", async () => {
    const { adapter } = await usageServer();
    const options = await adapter.getOptions(AbortSignal.timeout(5_000));
    const byID = new Map(options.models.map((model) => [model.id, model]));
    expect(byID.get("commandcode/deepseek-v4.1-flash")?.limit).toBe(1_000_000);
    expect(byID.get("commandcode/no-window")?.limit).toBeUndefined();
  });
});

describe("OpenCodeAdapter synthetic messages", () => {
  it("maps stored synthetic notices into system messages", async () => {
    const server = createServer((request, response) => {
      if (request.url?.startsWith("/api/session/ses_test/message")) {
        json(response, 200, {
          data: [
            {
              id: "msg_synthetic",
              type: "synthetic",
              time: { created: 1_000 },
              text: "Done from the other session.",
              description: "Handoff reply from other",
              metadata: { handoffID: "hnd_test", autoApproved: true },
            },
          ],
          cursor: { previous: null, next: null },
        });
        return;
      }
      json(response, 404, {});
    });
    servers.push(server);
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address() as AddressInfo;
    const adapter = new OpenCodeAdapter({
      id: "desktop-opencode",
      baseUrl: `http://127.0.0.1:${address.port}`,
      password: "test",
    });

    const page = await adapter.getMessages(
      "desktop-opencode:ses_test",
      { limit: 10 },
      AbortSignal.timeout(5_000),
    );
    expect(page.data).toEqual([
      {
        id: "msg_synthetic",
        sessionRef: "desktop-opencode:ses_test",
        role: "system",
        createdAt: 1_000,
        parts: [
          {
            type: "synthetic",
            text: "Done from the other session.",
            description: "Handoff reply from other",
            metadata: { handoffID: "hnd_test", autoApproved: true },
          },
        ],
      },
    ]);
  });
});
