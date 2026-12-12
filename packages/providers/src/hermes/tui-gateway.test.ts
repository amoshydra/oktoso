import { afterEach, describe, expect, it, vi } from "vitest";
import {
  GatewayClient,
  GatewayRpcError,
  type GatewayAttach,
  type GatewayRespond,
  type GatewayServerRequest,
  type GatewaySocket,
} from "./tui-gateway";

interface SentFrame {
  jsonrpc?: string;
  id?: string | number;
  method?: string;
  params?: Record<string, unknown>;
  result?: unknown;
  error?: { code: number; message: string };
}

class MemorySocket implements GatewaySocket {
  private openHandler?: () => void;
  private messageHandler?: (payload: string) => void;
  private closeHandler?: () => void;
  private errorHandler?: (error: unknown) => void;
  closed = false;

  constructor(private readonly server: FakeGateway) {
    queueMicrotask(() => this.openHandler?.());
  }

  send(payload: string): void {
    for (const line of payload.split("\n")) {
      if (!line.trim()) continue;
      this.server.receive(JSON.parse(line) as SentFrame);
    }
  }

  close(): void {
    this.closed = true;
  }

  onOpen(handler: () => void): void {
    this.openHandler = handler;
  }

  onMessage(handler: (payload: string) => void): void {
    this.messageHandler = handler;
  }

  onClose(handler: () => void): void {
    this.closeHandler = handler;
  }

  onError(handler: (error: unknown) => void): void {
    this.errorHandler = handler;
  }

  emitOpen(): void {
    this.openHandler?.();
  }

  emit(frame: SentFrame): void {
    this.messageHandler?.(`${JSON.stringify(frame)}\n`);
  }

  drop(): void {
    this.closed = true;
    this.closeHandler?.();
  }

  fail(error: unknown): void {
    this.errorHandler?.(error);
  }
}

class FakeGateway {
  attaches: GatewayAttach[] = [];
  sockets: MemorySocket[] = [];
  requests: SentFrame[] = [];
  respond?: (method: string, params: Record<string, unknown>) => unknown;

  factory = (attach: GatewayAttach): GatewaySocket => {
    this.attaches.push(attach);
    const socket = new MemorySocket(this);
    this.sockets.push(socket);
    return socket;
  };

  receive(frame: SentFrame): void {
    this.requests.push(frame);
    if (!frame.method) return;
    const params = frame.params ?? {};
    const result = this.respond?.(frame.method, params);
    if (result === undefined) return;
    this.sockets.at(-1)?.emit({
      jsonrpc: "2.0",
      id: frame.id,
      result,
    });
  }
}

const attach = async (): Promise<GatewayAttach> => ({
  url: "ws://127.0.0.1:9000/api/ws",
  protocols: ["hermes-gateway-v1", "hermes-gateway-ticket.ticket"],
});

async function tick(times = 1): Promise<void> {
  for (let index = 0; index < times; index += 1) {
    await new Promise((resolve) => setTimeout(resolve, 0));
  }
}

async function readyClient(
  server: FakeGateway,
  options: Partial<ConstructorParameters<typeof GatewayClient>[0]> = {},
): Promise<GatewayClient> {
  const client = new GatewayClient({
    attach,
    socket: server.factory,
    reconnect: false,
    ...options,
  });
  await client.start();
  server.sockets[0]?.emit({
    jsonrpc: "2.0",
    method: "event",
    params: { type: "gateway.ready" },
  });
  await tick(2);
  return client;
}

const clients: GatewayClient[] = [];

afterEach(async () => {
  await Promise.all(clients.splice(0).map((client) => client.stop()));
  vi.useRealTimers();
});

describe("GatewayClient", () => {
  it("waits for gateway.ready, then advertises server request support", async () => {
    const server = new FakeGateway();
    server.respond = (method) =>
      method === "client.capabilities" ? { server_requests: true } : undefined;
    const client = new GatewayClient({
      attach,
      socket: server.factory,
      reconnect: false,
    });
    clients.push(client);

    await client.start();
    expect(server.requests).toEqual([]);
    expect(client.connected).toBe(false);

    server.sockets[0]?.emit({
      jsonrpc: "2.0",
      method: "event",
      params: { type: "gateway.ready" },
    });
    await tick(2);

    expect(client.connected).toBe(true);
    const capabilities = server.requests
      .filter((frame) => frame.method === "client.capabilities")
      .map((frame) => frame.params);
    expect(capabilities).toContainEqual({ server_requests: true });
    expect(server.attaches).toHaveLength(1);
    expect(server.attaches[0]?.protocols).toEqual([
      "hermes-gateway-v1",
      "hermes-gateway-ticket.ticket",
    ]);
  });

  it("calls a method and resolves its result", async () => {
    const server = new FakeGateway();
    server.respond = (method) =>
      method === "session.list"
        ? { sessions: [{ session_id: "s1", title: "Existing" }] }
        : method === "client.capabilities"
          ? {}
          : undefined;
    const client = await readyClient(server);
    clients.push(client);

    await expect(
      client.call("session.list", { scope: "stored", limit: 5 }),
    ).resolves.toEqual({
      sessions: [{ session_id: "s1", title: "Existing" }],
    });
    expect(server.requests.at(-1)).toMatchObject({
      method: "session.list",
      params: { scope: "stored", limit: 5 },
    });
  });

  it("dispatches events to the listener", async () => {
    const server = new FakeGateway();
    server.respond = () => ({});
    const events: string[] = [];
    const client = await readyClient(server, {
      onEvent: (event) => events.push(event.method),
    });
    clients.push(client);

    server.sockets[0]?.emit({
      jsonrpc: "2.0",
      method: "event",
      params: { type: "message.delta", session_id: "s1", text: "Hel" },
    });
    server.sockets[0]?.emit({
      jsonrpc: "2.0",
      method: "event",
      params: { type: "message.complete", session_id: "s1" },
    });

    expect(events).toEqual(["gateway.ready", "message.delta", "message.complete"]);
  });

  it("surfaces a server request and answers with the matching id", async () => {
    const server = new FakeGateway();
    server.respond = () => ({});
    let captured: GatewayServerRequest | undefined;
    let respond: GatewayRespond | undefined;
    const client = await readyClient(server, {
      onServerRequest: (request, answer) => {
        captured = request;
        respond = answer;
      },
    });
    clients.push(client);

    server.sockets[0]?.emit({
      jsonrpc: "2.0",
      id: "srq-7",
      method: "approval",
      params: {
        session_id: "s1",
        request_id: "req-1",
        command: "rm -rf build",
      },
    });

    expect(captured).toMatchObject({
      id: "srq-7",
      method: "approval",
      params: { session_id: "s1", request_id: "req-1" },
    });

    respond?.({ choice: "once" });
    expect(server.requests).toContainEqual(
      expect.objectContaining({ id: "srq-7", result: { choice: "once" } }),
    );
  });

  it("rejects a server request when no handler is installed", async () => {
    const server = new FakeGateway();
    server.respond = () => ({});
    const client = await readyClient(server);
    clients.push(client);

    server.sockets[0]?.emit({
      jsonrpc: "2.0",
      id: "srq-8",
      method: "sudo",
      params: {},
    });

    expect(server.requests).toContainEqual(
      expect.objectContaining({
        id: "srq-8",
        error: { code: -32601, message: "sudo is not supported" },
      }),
    );
  });

  it("reconnects with a fresh attach after the socket drops", async () => {
    const server = new FakeGateway();
    server.respond = (method) =>
      method === "client.capabilities" ? {} : undefined;
    const client = new GatewayClient({
      attach,
      socket: server.factory,
      reconnectBaseMs: 1,
      reconnectMaxMs: 5,
    });
    clients.push(client);

    await client.start();
    server.sockets[0]?.emit({
      jsonrpc: "2.0",
      method: "event",
      params: { type: "gateway.ready" },
    });
    await tick(2);
    expect(server.attaches).toHaveLength(1);

    server.sockets[0]?.drop();

    for (let attempt = 0; attempt < 50 && server.attaches.length < 2; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 5));
    }
    expect(server.attaches).toHaveLength(2);
    expect(server.attaches[1]).toEqual(server.attaches[0]);
  });

  it("rejects JSON-RPC errors with their code", async () => {
    const server = new FakeGateway();
    server.respond = (method) => {
      if (method === "client.capabilities") return {};
      return undefined;
    };
    const client = await readyClient(server);
    clients.push(client);

    const call = client.call("session.resume", { session_id: "missing" });
    await tick(1);
    const request = server.requests.at(-1);
    server.sockets[0]?.emit({
      jsonrpc: "2.0",
      id: request?.id,
      error: { code: 4018, message: "unknown session" },
    });

    await expect(call).rejects.toBeInstanceOf(GatewayRpcError);
    await expect(call).rejects.toMatchObject({ code: 4018 });
  });

  it("times out a request that gets no reply", async () => {
    const server = new FakeGateway();
    server.respond = (method) =>
      method === "client.capabilities" ? {} : undefined;
    const client = await readyClient(server, { requestTimeoutMs: 10 });
    clients.push(client);

    await expect(client.call("session.list", {})).rejects.toMatchObject({
      code: -32000,
    });
  });

  it("fails pending calls when stopped", async () => {
    const server = new FakeGateway();
    server.respond = (method) =>
      method === "client.capabilities" ? {} : undefined;
    const client = await readyClient(server);
    clients.push(client);

    const call = client.call("session.list", {});
    await client.stop();
    await expect(call).rejects.toThrow("stopped");
  });
});
