import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, describe, expect, it } from "vitest";
import {
  emptyCapabilities,
  HermesAdapter,
  OpenCodeAdapter,
  OpenWebUIAdapter,
  type ProviderAdapter,
} from "@amoshydra/oktoso-providers";
import {
  assertProviderConformance,
  checkAdapterShape,
} from "@amoshydra/oktoso-providers/sdk";
import {
  createFakeProviderServer,
  type FakeProviderServer,
} from "./fake-providers";

const servers: Array<FakeProviderServer | Server> = [];

afterAll(() => {
  // Stop listening and drop sockets; the close event can lag under undici, so
  // the hook does not wait for it.
  for (const server of servers.splice(0)) {
    server.close(() => undefined);
    server.closeAllConnections();
  }
});

async function authRejectingServer(): Promise<string> {
  const server = createServer((_request, response) => {
    response.writeHead(401, { "content-type": "application/json" });
    response.end(JSON.stringify({ error: "unauthorized" }));
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  servers.push(server);
  const { port } = server.address() as AddressInfo;
  return `http://127.0.0.1:${port}`;
}

describe("provider conformance", () => {
  it("OpenCode normalizes sessions, messages, pagination, and errors", async () => {
    const server = await createFakeProviderServer({ kind: "opencode", port: 0 });
    servers.push(server);
    const adapter = new OpenCodeAdapter({
      id: "conformance-opencode",
      baseUrl: server.url,
      password: "conformance",
    });
    const rejected = new OpenCodeAdapter({
      id: "conformance-opencode",
      baseUrl: await authRejectingServer(),
      password: "wrong",
    });
    await assertProviderConformance({ adapter, authError: rejected });
  });

  it("Open WebUI normalizes sessions, messages, pagination, and errors", async () => {
    const server = await createFakeProviderServer({ kind: "openwebui", port: 0 });
    servers.push(server);
    const adapter = new OpenWebUIAdapter({
      id: "conformance-openwebui",
      baseUrl: server.url,
      token: "conformance",
    });
    const rejected = new OpenWebUIAdapter({
      id: "conformance-openwebui",
      baseUrl: await authRejectingServer(),
      token: "wrong",
    });
    await assertProviderConformance({ adapter, authError: rejected });
  });

  it("Hermes normalizes sessions, messages, pagination, and errors", async () => {
    const server = await createFakeProviderServer({ kind: "hermes", port: 0 });
    servers.push(server);
    const adapter = new HermesAdapter({
      id: "conformance-hermes",
      baseUrl: server.url,
      token: "conformance",
    });
    const rejected = new HermesAdapter({
      id: "conformance-hermes",
      baseUrl: await authRejectingServer(),
      token: "wrong",
    });
    await assertProviderConformance({ adapter, authError: rejected });
  });

  it("reports a capability flag without its method", () => {
    const adapter = {
      id: "incomplete",
      type: "incomplete",
      capabilities: { ...emptyCapabilities, interrupt: true },
    } as unknown as ProviderAdapter;
    expect(checkAdapterShape(adapter)).toContain(
      "capabilities.interrupt is true but interrupt is not implemented",
    );
  });
});
