import type {
  Session,
  Shell,
  ShellListQuery,
  ShellOutput,
  ShellOutputQuery,
  ShellPage,
  ShellWarning,
} from "@amoshydra/oktoso-contracts";
import type { ProviderAdapter } from "@amoshydra/oktoso-providers";
import { badRequest, notFound, notImplemented } from "../domain/errors";
import type { Logger } from "../lib/logger";
import type { ProviderRegistry } from "./provider-registry";
import type { SessionService } from "./session-service";
import {
  operationSignal,
  providerUnavailableReason,
  syncSignal,
} from "./provider-sync";

export interface ShellServiceOptions {
  /** Ceiling for one provider's shell list. */
  listTimeoutMs?: number;
}

/** A provider that advertises shells also implements both methods. */
type ShellAdapter = ProviderAdapter &
  Required<Pick<ProviderAdapter, "listShells" | "shellOutput">>;

function supportsShells(adapter: ProviderAdapter): adapter is ShellAdapter {
  return Boolean(
    adapter.capabilities.shells && adapter.listShells && adapter.shellOutput,
  );
}

/**
 * Provider shells are read-side data: the hub asks every online provider for
 * the commands running in the directories its sessions use. Nothing is cached
 * beyond the session directory map, because a shell can start or exit between
 * any two requests and the provider owns the truth.
 */
export class ShellService {
  private readonly listTimeoutMs: number;

  constructor(
    private readonly registry: ProviderRegistry,
    private readonly sessions: SessionService,
    private readonly logger: Logger,
    options: ShellServiceOptions = {},
  ) {
    this.listTimeoutMs = options.listTimeoutMs ?? 4_000;
  }

  async list(query: ShellListQuery = {}): Promise<ShellPage> {
    // The directory is what scopes an OpenCode shell. Warm the session cache
    // first so a shell started in a project the hub has seen is not missed.
    await this.sessions.list({ limit: 200 }).catch((error: unknown) => {
      this.logger.warn("Shell directory sync failed", {
        error: error instanceof Error ? error.message : String(error),
      });
    });
    const cached = this.sessions.cached();
    const target = query.sessionRef
      ? cached.find((session) => session.ref === query.sessionRef)
      : undefined;
    const directories = new Map<string, string[]>();
    for (const session of cached) {
      if (!session.directory) continue;
      const list = directories.get(session.providerID) ?? [];
      if (!list.includes(session.directory)) list.push(session.directory);
      directories.set(session.providerID, list);
    }

    const adapters = this.registry
      .adapters()
      .filter(supportsShells)
      .filter((adapter) => !query.provider || adapter.id === query.provider)
      .filter((adapter) => !target || adapter.id === target.providerID)
      .filter(
        (adapter) => !providerUnavailableReason(this.registry, adapter.id),
      );

    const results = await Promise.allSettled(
      adapters.map(async (adapter) => {
        const scoped =
          target?.directory && target.providerID === adapter.id
            ? [target.directory]
            : directories.get(adapter.id) ?? [];
        const shells = await adapter.listShells(
          { directories: scoped },
          syncSignal(this.registry, adapter.id, this.listTimeoutMs),
        );
        return shells
          .filter((shell) => !target || shell.sessionRef === target.ref)
          .map((shell) => enrich(shell, cached));
      }),
    );

    const data: Shell[] = [];
    const warnings: ShellWarning[] = [];
    results.forEach((result, index) => {
      const adapter = adapters[index];
      if (!adapter) return;
      if (result.status === "rejected") {
        this.logger.warn("Provider shell list failed", {
          providerID: adapter.id,
          error:
            result.reason instanceof Error
              ? result.reason.message
              : String(result.reason),
        });
        warnings.push({
          providerID: adapter.id,
          message: "Provider did not answer",
        });
        return;
      }
      data.push(...result.value);
    });

    const filtered = (query.status ?? "running") === "all"
      ? data
      : data.filter((shell) => shell.status === "running");
    filtered.sort(
      (left, right) =>
        (right.startedAt ?? 0) - (left.startedAt ?? 0) ||
        left.id.localeCompare(right.id),
    );

    return {
      data: filtered,
      ...(warnings.length > 0 ? { warnings } : {}),
    };
  }

  async output(
    ref: string,
    query: ShellOutputQuery = {},
  ): Promise<ShellOutput> {
    const separator = ref.indexOf(":");
    if (separator <= 0 || separator === ref.length - 1) {
      throw badRequest("Shell ref must be providerID:nativeID");
    }
    const providerID = ref.slice(0, separator);
    const nativeID = ref.slice(separator + 1);
    const adapter = this.registry.adapter(providerID);
    if (!adapter || !supportsShells(adapter)) {
      throw notFound(`Shell ${ref} not found`);
    }
    const directory = await this.directoryFor(query.sessionRef);
    return adapter.shellOutput(
      nativeID,
      {
        ...(directory ? { directory } : {}),
        ...(query.cursor !== undefined ? { cursor: query.cursor } : {}),
        ...(query.limit !== undefined ? { limit: query.limit } : {}),
      },
      operationSignal(this.registry, providerID, this.listTimeoutMs),
    );
  }

  async stop(ref: string, sessionRef?: string): Promise<void> {
    const separator = ref.indexOf(":");
    if (separator <= 0 || separator === ref.length - 1) {
      throw badRequest("Shell ref must be providerID:nativeID");
    }
    const providerID = ref.slice(0, separator);
    const nativeID = ref.slice(separator + 1);
    const adapter = this.registry.adapter(providerID);
    if (!adapter || !adapter.removeShell) {
      throw notImplemented("This provider cannot stop shell commands");
    }
    const directory = await this.directoryFor(sessionRef);
    await adapter.removeShell(
      nativeID,
      { ...(directory ? { directory } : {}) },
      operationSignal(this.registry, providerID, this.listTimeoutMs),
    );
  }

  private async directoryFor(sessionRef?: string): Promise<string | undefined> {
    if (!sessionRef) return undefined;
    const cached = this.sessions
      .cached()
      .find((session) => session.ref === sessionRef);
    if (cached?.directory) return cached.directory;
    try {
      const session = await this.sessions.get(sessionRef);
      return session.directory;
    } catch {
      // The shell may still carry its own cwd on the provider side.
      return undefined;
    }
  }
}

function enrich(shell: Shell, sessions: Session[]): Shell {
  if (!shell.sessionRef) return shell;
  const session = sessions.find((entry) => entry.ref === shell.sessionRef);
  if (!session) return shell;
  return {
    ...shell,
    ...(session.title ? { sessionTitle: session.title } : {}),
    ...(session.project ? { project: session.project } : {}),
  };
}
