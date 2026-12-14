import { afterEach, describe, expect, it, vi } from "vitest";
import { createLogger } from "../lib/logger";
import { ProviderRegistry } from "./provider-registry";

const logger = createLogger({ level: "silent" });
const config = {
  id: "pi-hermes",
  type: "hermes",
  baseUrl: "http://192.0.2.10:8642",
  enabled: true,
  timeoutMs: 20_000,
};

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("ProviderRegistry health checks", () => {
  it("backs off after failures and resets after a success", async () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-01-01T00:00:00Z"));
    const fetchMock = vi.fn(async (): Promise<Response> => {
      throw new Error("ECONNREFUSED");
    });
    vi.stubGlobal("fetch", fetchMock);
    const registry = new ProviderRegistry([config], logger);

    expect((await registry.check(config.id)).status).toBe("offline");
    expect(fetchMock).toHaveBeenCalledTimes(1);

    await registry.checkDue();
    expect(fetchMock).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(5_000);
    expect((await registry.checkDue())[0]?.status).toBe("offline");
    expect(fetchMock).toHaveBeenCalledTimes(2);

    vi.advanceTimersByTime(10_000);
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ version: "1.2.3" }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
    const online = await registry.checkDue();
    expect(online[0]).toMatchObject({ status: "online", version: "1.2.3" });

    await registry.checkDue();
    expect(fetchMock).toHaveBeenCalledTimes(4);
  });

  it("deduplicates checks that are already in flight", async () => {
    let resolve!: (response: Response) => void;
    const pending = new Promise<Response>((done) => {
      resolve = done;
    });
    const fetchMock = vi.fn(async () => pending);
    vi.stubGlobal("fetch", fetchMock);
    const registry = new ProviderRegistry([config], logger);

    const first = registry.check(config.id);
    const second = registry.check(config.id);
    expect(first).toBe(second);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    resolve(new Response("{}", { status: 200 }));
    await expect(first).resolves.toMatchObject({ status: "online" });
  });

  it("notifies only when the provider status changes", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("{}", { status: 200 })),
    );
    const changes: Array<{ id: string; status: string }> = [];
    const registry = new ProviderRegistry([config], logger, (provider) => {
      changes.push({ id: provider.id, status: provider.status });
    });

    await registry.check(config.id);
    await registry.check(config.id);

    expect(changes).toEqual([{ id: config.id, status: "online" }]);
  });

  it("exposes the configured timeout with a safe default", () => {
    const registry = new ProviderRegistry([config], logger);
    expect(registry.timeoutMs(config.id)).toBe(20_000);
    expect(registry.timeoutMs("missing")).toBe(20_000);
  });

  it("never probes a disabled provider", async () => {
    const fetchMock = vi.fn(async () => new Response("{}", { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const registry = new ProviderRegistry(
      [{ ...config, enabled: false }],
      logger,
    );

    expect(await registry.checkAll()).toEqual([]);
    expect(await registry.checkDue()).toEqual([]);

    const health = await registry.check(config.id);
    expect(health).toMatchObject({
      status: "unknown",
      message: "Provider is disabled",
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("clears the health result when a provider is disabled", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response("{}", { status: 200 })),
    );
    const registry = new ProviderRegistry([config], logger);
    await registry.check(config.id);
    expect(registry.get(config.id)?.status).toBe("online");

    registry.replace({ ...config, enabled: false });
    expect(registry.get(config.id)).toMatchObject({
      enabled: false,
      status: "unknown",
    });

    registry.replace({ ...config, enabled: true });
    expect(registry.get(config.id)).toMatchObject({
      enabled: true,
      status: "unknown",
    });
  });

  it("only lists enabled adapters for sync and event subscriptions", () => {    const base = {
      type: "opencode" as const,
      baseUrl: "http://127.0.0.1:4096",
      auth: { kind: "basic" as const, username: "opencode", password: "secret" },
      timeoutMs: 20_000,
    };
    const registry = new ProviderRegistry(
      [
        { ...base, id: "enabled", enabled: true },
        { ...base, id: "disabled", enabled: false },
      ],
      logger,
    );

    expect(registry.adapters().map((adapter) => adapter.id)).toEqual([
      "enabled",
    ]);
    expect(registry.adapter("disabled")?.id).toBe("disabled");
  });
});

describe("ProviderRegistry adapter replacement", () => {
  it("keeps the adapter for a cosmetic edit", () => {
    const registry = new ProviderRegistry([config], logger);
    const before = registry.adapters()[0];

    registry.replace({ ...config, name: "Renamed" });

    expect(registry.adapters()[0]).toBe(before);
  });

  it("rebuilds the adapter and clears runs when the endpoint changes", () => {
    const runs = {
      list: () => [],
      replace: vi.fn(async () => undefined),
    };
    const registry = new ProviderRegistry([config], logger, undefined, runs);
    const before = registry.adapters()[0];

    registry.replace({ ...config, baseUrl: "http://192.0.2.11:8642" });

    expect(registry.adapters()[0]).not.toBe(before);
    expect(runs.replace).toHaveBeenCalledWith("pi-hermes", []);
  });

  it("keeps the run index for a credential change on the same host", () => {
    const runs = {
      list: () => [],
      replace: vi.fn(async () => undefined),
    };
    const registry = new ProviderRegistry([config], logger, undefined, runs);
    const before = registry.adapters()[0];

    registry.replace({
      ...config,
      auth: { kind: "bearer", token: "rotated" },
    });

    expect(registry.adapters()[0]).not.toBe(before);
    expect(runs.replace).not.toHaveBeenCalledWith("pi-hermes", []);
  });
});

describe("ProviderRegistry durable runs", () => {
  it("hands the persisted run index to a restarted Hermes adapter", async () => {
    const { createServer } = await import("node:http");
    const server = createServer((request, response) => {
      if (request.url === "/v1/runs/run_1") {
        response.writeHead(200, { "content-type": "application/json" });
        response.end(
          JSON.stringify({
            run_id: "run_1",
            session_id: "api-1",
            status: "waiting_for_approval",
            pending_controls: [
              {
                kind: "approval",
                request_id: "req_1",
                execution_choices: ["once", "deny"],
                choices: ["once", "deny"],
              },
            ],
          }),
        );
        return;
      }
      response.writeHead(404, { "content-type": "application/json" });
      response.end(JSON.stringify({ error: "not_found" }));
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    const address = server.address();
    const port = typeof address === "object" && address ? address.port : 0;
    const records = [
      {
        runID: "run_1",
        sessionRef: "pi-hermes:api-1",
        status: "running" as const,
        updatedAt: Date.now(),
      },
    ];
    const runs = {
      list: () => records,
      replace: async () => undefined,
    };
    const hermes = {
      id: "pi-hermes",
      type: "hermes",
      baseUrl: `http://127.0.0.1:${port}`,
      enabled: true,
      timeoutMs: 20_000,
    };

    try {
      for (const attempt of [1, 2]) {
        const registry = new ProviderRegistry([hermes], logger, undefined, runs);
        const items = await registry.adapters()[0]!.listAttention!(
          [],
          AbortSignal.timeout(2_000),
        );
        expect(items, `restart ${attempt}`).toEqual([
          expect.objectContaining({
            id: "approval:run_1:req_1",
            type: "approval",
            sessionRef: "pi-hermes:api-1",
          }),
        ]);
      }
    } finally {
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });
});
