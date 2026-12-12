/**
 * Client for Hermes' TUI gateway (`hermes-gateway-v1`).
 *
 * The gateway is JSON-RPC 2.0, one JSON object per line, over a WebSocket at
 * `/api/ws`. A connection is authorized by a single-use ticket; the operator
 * mints one with `hermes gateway attach --json` (or keeps a
 * `hermes gateway tickets --serve --json` channel open) and hands the hub the
 * `{ url, protocols }` pair.
 *
 * The client owns the wire, not the session model: `HermesGatewaySessions`
 * maps `session.*` and `prompt.*` results into the hub contract.
 */

export interface GatewayAttach {
  url: string;
  protocols?: string[];
}

/** Minimal socket seam so the protocol is testable without a server. */
export interface GatewaySocket {
  send(payload: string): void;
  close(): void;
  onOpen(handler: () => void): void;
  onMessage(handler: (payload: string) => void): void;
  onClose(handler: () => void): void;
  onError(handler: (error: unknown) => void): void;
}

export type GatewaySocketFactory = (attach: GatewayAttach) => GatewaySocket;

export interface GatewayEvent {
  method: string;
  params: Record<string, unknown>;
}

export interface GatewayServerRequest {
  id: string;
  method: string;
  params: Record<string, unknown>;
}

export type GatewayRespond = (result: unknown) => void;

export interface GatewayClientOptions {
  /** Mints a fresh single-use ticket. Called on every connect and reconnect. */
  attach: () => Promise<GatewayAttach>;
  socket?: GatewaySocketFactory;
  onEvent?: (event: GatewayEvent) => void;
  onServerRequest?: (
    request: GatewayServerRequest,
    respond: GatewayRespond,
  ) => void;
  onReady?: (params: Record<string, unknown>) => void;
  requestTimeoutMs?: number;
  openTimeoutMs?: number;
  reconnect?: boolean;
  reconnectBaseMs?: number;
  reconnectMaxMs?: number;
}

export class GatewayRpcError extends Error {
  constructor(
    readonly code: number,
    message: string,
    readonly data?: unknown,
  ) {
    super(message);
    this.name = "GatewayRpcError";
  }
}

interface PendingRequest {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer: ReturnType<typeof setTimeout>;
}

const CLIENT_NAME = "oktoso";
const CLIENT_VERSION = "0.3.4";

/** Default transport: the WebSocket implementation built into Node 24+. */
export function webSocketGatewaySocket(attach: GatewayAttach): GatewaySocket {
  const socket = new WebSocket(attach.url, attach.protocols ?? []);
  return {
    send: (payload) => socket.send(payload),
    close: () => socket.close(),
    onOpen: (handler) => socket.addEventListener("open", () => handler()),
    onMessage: (handler) =>
      socket.addEventListener("message", (event) =>
        handler(typeof event.data === "string" ? event.data : ""),
      ),
    onClose: (handler) => socket.addEventListener("close", () => handler()),
    onError: (handler) =>
      socket.addEventListener("error", (event) => handler(event)),
  };
}

export class GatewayClient {
  private socket?: GatewaySocket;
  private readonly socketFactory: GatewaySocketFactory;
  private readonly requestTimeoutMs: number;
  private readonly openTimeoutMs: number;
  private pending = new Map<string, PendingRequest>();
  private sequence = 0;
  private buffer = "";
  private stopped = false;
  private attempt = 0;
  private connecting?: Promise<void>;
  private ready = false;
  private reconnectTimer?: ReturnType<typeof setTimeout>;

  constructor(private readonly options: GatewayClientOptions) {
    this.socketFactory = options.socket ?? webSocketGatewaySocket;
    this.requestTimeoutMs = options.requestTimeoutMs ?? 20_000;
    this.openTimeoutMs = options.openTimeoutMs ?? 10_000;
  }

  get connected(): boolean {
    return this.ready;
  }

  async start(): Promise<void> {
    this.stopped = false;
    await this.connect();
  }

  async stop(): Promise<void> {
    this.stopped = true;
    if (this.reconnectTimer) clearTimeout(this.reconnectTimer);
    this.reconnectTimer = undefined;
    this.failPending(new Error("Hermes gateway client stopped"));
    this.socket?.close();
    this.socket = undefined;
    this.ready = false;
  }

  async call(
    method: string,
    params: Record<string, unknown> = {},
    timeoutMs = this.requestTimeoutMs,
  ): Promise<unknown> {
    if (!this.socket || !this.ready) {
      throw new Error("Hermes gateway is not connected");
    }
    const id = `r${++this.sequence}`;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(
          new GatewayRpcError(-32000, `Hermes gateway ${method} timed out`),
        );
      }, timeoutMs);
      this.pending.set(id, { resolve, reject, timer });
      this.send({
        jsonrpc: "2.0",
        id,
        method,
        params,
      });
    });
  }

  /** Answer a server→client request that was handed to `onServerRequest`. */
  respond(id: string, result: unknown): void {
    this.send({ jsonrpc: "2.0", id, result });
  }

  reject(id: string, code: number, message: string): void {
    this.send({ jsonrpc: "2.0", id, error: { code, message } });
  }

  private connect(): Promise<void> {
    if (this.connecting) return this.connecting;
    this.connecting = (async () => {
      try {
        const attach = await this.options.attach();
        await this.open(attach);
      } finally {
        this.connecting = undefined;
      }
    })();
    return this.connecting;
  }

  private async open(attach: GatewayAttach): Promise<void> {
    const socket = this.socketFactory(attach);
    this.socket = socket;
    this.buffer = "";
    socket.onOpen(() => undefined);
    socket.onMessage((payload) => this.receive(payload));
    socket.onClose(() => this.handleClose());
    socket.onError(() => this.handleClose());

    await new Promise<void>((resolve, reject) => {
      let settled = false;
      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        socket.close();
        reject(
          new Error(
            `Hermes gateway did not open within ${this.openTimeoutMs}ms`,
          ),
        );
      }, this.openTimeoutMs);
      socket.onOpen(() => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        resolve();
      });
    });
  }

  private handleClose(): void {
    if (this.stopped) return;
    this.ready = false;
    this.socket = undefined;
    this.failPending(new Error("Hermes gateway connection closed"));
    this.scheduleReconnect();
  }

  private scheduleReconnect(): void {
    if (this.stopped || this.options.reconnect === false) return;
    if (this.reconnectTimer) return;
    const base = this.options.reconnectBaseMs ?? 500;
    const max = this.options.reconnectMaxMs ?? 10_000;
    const delay = Math.min(max, base * 2 ** Math.min(this.attempt, 5));
    this.attempt += 1;
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = undefined;
      void this.connect().catch(() => this.scheduleReconnect());
    }, delay);
    this.reconnectTimer.unref?.();
  }

  private receive(payload: string): void {
    this.buffer += payload.replace(/\r\n/g, "\n");
    let newline = this.buffer.indexOf("\n");
    while (newline !== -1) {
      const line = this.buffer.slice(0, newline).trim();
      this.buffer = this.buffer.slice(newline + 1);
      if (line) this.handleLine(line);
      newline = this.buffer.indexOf("\n");
    }
  }

  private handleLine(line: string): void {
    let frame: Record<string, unknown>;
    try {
      frame = JSON.parse(line) as Record<string, unknown>;
    } catch {
      return;
    }

    if (typeof frame.id === "string" && !("method" in frame)) {
      const pending = this.pending.get(frame.id);
      if (!pending) return;
      this.pending.delete(frame.id);
      clearTimeout(pending.timer);
      if (frame.error && typeof frame.error === "object") {
        const error = frame.error as {
          code?: unknown;
          message?: unknown;
          data?: unknown;
        };
        pending.reject(
          new GatewayRpcError(
            typeof error.code === "number" ? error.code : -32000,
            typeof error.message === "string"
              ? error.message
              : "Hermes gateway error",
            error.data,
          ),
        );
      } else {
        pending.resolve(frame.result);
      }
      return;
    }

    const method = typeof frame.method === "string" ? frame.method : "";
    if (!method) return;
    const params =
      frame.params && typeof frame.params === "object"
        ? (frame.params as Record<string, unknown>)
        : {};

    const frameId =
      typeof frame.id === "string"
        ? frame.id
        : typeof frame.id === "number"
          ? String(frame.id)
          : undefined;
    if (frameId) {
      // Server→client request: approvals, clarify, sudo, secret, and friends.
      const respond: GatewayRespond = (result) => this.respond(frameId, result);
      if (this.options.onServerRequest) {
        this.options.onServerRequest(
          { id: frameId, method, params },
          respond,
        );
      } else {
        this.reject(frameId, -32601, `${method} is not supported`);
      }
      return;
    }

    if (method === "gateway.ready") {
      this.ready = true;
      this.attempt = 0;
      this.announceCapabilities();
      this.options.onReady?.(params);
      this.options.onEvent?.({ method, params });
      return;
    }

    if (method === "event") {
      // Gateway events are JSON-RPC notifications with method `event`; the
      // concrete type is inside the params.
      const type =
        typeof params.type === "string"
          ? params.type
          : typeof params.event === "string"
            ? params.event
            : "event";
      if (type === "gateway.ready") {
        this.ready = true;
        this.attempt = 0;
        this.announceCapabilities();
        this.options.onReady?.(params);
      }
      this.options.onEvent?.({ method: type, params });
      return;
    }

    this.options.onEvent?.({ method, params });
  }

  private announceCapabilities(): void {
    // Without this call the gateway refuses every server→client request for
    // this connection. Failure is expected on older owners; ignore it.
    void this.call("client.capabilities", { server_requests: true }).catch(
      () => undefined,
    );
    void this.call("client.capabilities", {
      client: { name: CLIENT_NAME, version: CLIENT_VERSION, kind: "webapp" },
    }).catch(() => undefined);
  }

  private send(frame: Record<string, unknown>): void {
    this.socket?.send(`${JSON.stringify(frame)}\n`);
  }

  private failPending(error: Error): void {
    for (const [id, pending] of this.pending) {
      clearTimeout(pending.timer);
      pending.reject(error);
      this.pending.delete(id);
    }
  }
}
