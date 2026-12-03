import { describe, expect, it, vi } from "vitest";
import type { Session, Shell, ShellOutput } from "@amoshydra/oktoso-contracts";
import type { ProviderAdapter } from "@amoshydra/oktoso-providers";
import { createLogger } from "../lib/logger";
import type { ProviderRegistry } from "./provider-registry";
import type { SessionService } from "./session-service";
import { ShellService } from "./shell-service";

const logger = createLogger({ level: "silent" });

function session(): Session {
  return {
    ref: "opencode:ses_1",
    providerID: "opencode",
    nativeID: "ses_1",
    title: "Refactor session index",
    project: "demo",
    directory: "/home/me/project",
    status: "running",
    unread: false,
    createdAt: 1,
    updatedAt: 2,
  };
}

function shell(): Shell {
  return {
    id: "opencode:sh_1",
    nativeID: "sh_1",
    providerID: "opencode",
    sessionRef: "opencode:ses_1",
    command: "pnpm dev",
    directory: "/home/me/project",
    status: "running",
    startedAt: 1,
  };
}

function setup() {
  const listShells = vi.fn(async () => [shell()]);
  const shellOutput = vi.fn(
    async (): Promise<ShellOutput> => ({
      output: "ready",
      cursor: 5,
      size: 5,
      truncated: false,
    }),
  );
  const removeShell = vi.fn(async () => undefined);
  const adapter = {
    id: "opencode",
    capabilities: { shells: true },
    listShells,
    shellOutput,
    removeShell,
  } as unknown as ProviderAdapter;
  const registry = {
    adapters: () => [adapter],
    adapter: (id: string) => (id === "opencode" ? adapter : undefined),
    get: (id: string) => ({
      id,
      enabled: true,
      status: "online",
    }),
    timeoutMs: () => 1_000,
  } as unknown as ProviderRegistry;
  const sessions = {
    list: vi.fn(async () => ({
      data: [session()],
      cursor: { next: null },
    })),
    cached: () => [session()],
    get: vi.fn(async () => session()),
  } as unknown as SessionService;
  const service = new ShellService(registry, sessions, logger, {
    listTimeoutMs: 100,
  });
  return { service, adapter, registry, sessions, listShells, shellOutput, removeShell };
}

describe("ShellService", () => {
  it("scopes providers to the directories their sessions use and enriches titles", async () => {
    const { service, listShells } = setup();

    const page = await service.list();

    expect(listShells).toHaveBeenCalledWith(
      { directories: ["/home/me/project"] },
      expect.anything(),
    );
    expect(page.data).toHaveLength(1);
    expect(page.data[0]).toMatchObject({
      id: "opencode:sh_1",
      sessionTitle: "Refactor session index",
      project: "demo",
    });
  });

  it("filters to running shells unless all statuses are requested", async () => {
    const { service, listShells } = setup();
    const exited: Shell = {
      ...shell(),
      id: "opencode:sh_2",
      nativeID: "sh_2",
      status: "exited",
      startedAt: 2,
    };
    listShells.mockResolvedValue([shell(), exited]);

    const running = await service.list();
    const all = await service.list({ status: "all" });

    expect(running.data.map((entry) => entry.id)).toEqual(["opencode:sh_1"]);
    expect(all.data.map((entry) => entry.id)).toEqual([
      "opencode:sh_2",
      "opencode:sh_1",
    ]);
  });

  it("scopes a session query to that session's directory and id", async () => {
    const { service, listShells } = setup();
    listShells.mockResolvedValue([
      shell(),
      {
        ...shell(),
        id: "opencode:sh_2",
        nativeID: "sh_2",
        sessionRef: "opencode:ses_2",
      },
    ]);

    const page = await service.list({ sessionRef: "opencode:ses_1" });

    expect(listShells).toHaveBeenCalledWith(
      { directories: ["/home/me/project"] },
      expect.anything(),
    );
    expect(page.data.map((entry) => entry.id)).toEqual(["opencode:sh_1"]);
  });

  it("stops a shell in its session directory", async () => {
    const { service, removeShell } = setup();

    await service.stop("opencode:sh_1", "opencode:ses_1");

    expect(removeShell).toHaveBeenCalledWith(
      "sh_1",
      { directory: "/home/me/project" },
      expect.anything(),
    );
  });

  it("resolves a session directory when reading output", async () => {
    const { service, shellOutput } = setup();

    const page = await service.output("opencode:sh_1", {
      sessionRef: "opencode:ses_1",
    });

    expect(page.output).toBe("ready");
    expect(shellOutput).toHaveBeenCalledWith(
      "sh_1",
      { directory: "/home/me/project" },
      expect.anything(),
    );
  });

  it("rejects an unqualified shell ref", async () => {
    const { service } = setup();
    await expect(service.output("sh_1")).rejects.toMatchObject({
      code: "invalid_request",
    });
  });
});
