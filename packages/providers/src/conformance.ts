import {
  zMessagePage,
  zProviderHealth,
  zSession,
  zSessionPage,
  type ProviderCapabilities,
} from "@amoshydra/oktoso-contracts";
import type { ProviderAdapter } from "./types";
import { ProviderError } from "./errors";

export interface ProviderConformanceOptions {
  adapter: ProviderAdapter;
  /**
   * An adapter pointed at a target that rejects credentials. When supplied,
   * the suite checks that health reports auth-error and reads map to
   * `provider_auth_error`.
   */
  authError?: ProviderAdapter;
  /** Total deadline for the suite. Defaults to 15 seconds. */
  timeoutMs?: number;
}

/**
 * Structural checks every adapter must satisfy.
 *
 * A capability flag is a promise: if it is true, the matching optional method
 * must exist. The reverse is allowed (a provider may expose a method the hub
 * does not advertise yet).
 */
export function checkAdapterShape(adapter: ProviderAdapter): string[] {
  const problems: string[] = [];
  for (const [flag, method] of GATED_METHODS) {
    if (!adapter.capabilities[flag]) continue;
    if (typeof adapter[method] !== "function") {
      problems.push(
        `capabilities.${flag} is true but ${method} is not implemented`,
      );
    }
  }
  if (
    adapter.capabilities.permissions &&
    (typeof adapter.listAttention !== "function" ||
      typeof adapter.actOnAttention !== "function")
  ) {
    problems.push(
      "capabilities.permissions is true but attention actions are not implemented",
    );
  }
  if (
    adapter.capabilities.forms &&
    typeof adapter.actOnAttention !== "function"
  ) {
    problems.push(
      "capabilities.forms is true but actOnAttention is not implemented",
    );
  }
  if (
    adapter.capabilities.retry &&
    typeof adapter.retryPreview !== "function"
  ) {
    problems.push(
      "capabilities.retry is true but retryPreview is not implemented",
    );
  }
  return problems;
}

/**
 * Run the adapter against a reachable target and throw on the first violation.
 *
 * The suite is intentionally limited to invariants the hub relies on:
 * normalized session and message shapes, ref identity, cursor shape, and
 * cancellation. It does not judge a provider's feature capabilities; those are
 * the adapter author's declaration.
 */
export async function assertProviderConformance(
  options: ProviderConformanceOptions,
): Promise<void> {
  const { adapter } = options;
  const signal = AbortSignal.timeout(options.timeoutMs ?? 15_000);

  const problems = checkAdapterShape(adapter);
  if (problems.length > 0) {
    throw new Error(`${adapter.id}: ${problems.join("; ")}`);
  }

  const health = await guard(`${adapter.id}: health`, () =>
    adapter.health(signal),
  );
  zProviderHealth.parse(health);
  if (health.status !== "online") {
    throw new Error(
      `${adapter.id}: health is ${health.status}, expected online`,
    );
  }

  const page = zSessionPage.parse(
    await guard(`${adapter.id}: listSessions`, () =>
      adapter.listSessions({ limit: 5 }, signal),
    ),
  );
  for (const session of page.data) {
    if (session.providerID !== adapter.id) {
      throw new Error(
        `${adapter.id}: session ${session.ref} reports providerID ${session.providerID}`,
      );
    }
    if (session.ref !== `${adapter.id}:${session.nativeID}`) {
      throw new Error(
        `${adapter.id}: session ref ${session.ref} does not match ${adapter.id}:${session.nativeID}`,
      );
    }
  }

  const first = page.data[0];
  if (first) {
    const detail = zSession.parse(
      await guard(`${adapter.id}: getSession`, () =>
        adapter.getSession(first.ref, signal),
      ),
    );
    if (detail.ref !== first.ref) {
      throw new Error(
        `${adapter.id}: getSession returned ${detail.ref}, expected ${first.ref}`,
      );
    }

    const messages = zMessagePage.parse(
      await guard(`${adapter.id}: getMessages`, () =>
        adapter.getMessages(first.ref, { limit: 5 }, signal),
      ),
    );
    for (const message of messages.data) {
      if (message.sessionRef !== first.ref) {
        throw new Error(
          `${adapter.id}: message ${message.id} belongs to ${message.sessionRef}, expected ${first.ref}`,
        );
      }
    }

    const one = zMessagePage.parse(
      await guard(`${adapter.id}: getMessages(limit 1)`, () =>
        adapter.getMessages(first.ref, { limit: 1 }, signal),
      ),
    );
    if (one.cursor.next) {
      const second = zMessagePage.parse(
        await guard(`${adapter.id}: getMessages(cursor)`, () =>
          adapter.getMessages(
            first.ref,
            { limit: 1, cursor: one.cursor.next ?? undefined },
            signal,
          ),
        ),
      );
      if (second.data.length === 0) {
        throw new Error(
          `${adapter.id}: cursor ${one.cursor.next} returned an empty page`,
        );
      }
      if (second.data[0]?.id === one.data[0]?.id) {
        throw new Error(
          `${adapter.id}: cursor ${one.cursor.next} repeated ${one.data[0]?.id}`,
        );
      }
    }
  }

  let cancelled = false;
  try {
    await adapter.listSessions({ limit: 1 }, AbortSignal.abort());
  } catch {
    cancelled = true;
  }
  if (!cancelled) {
    throw new Error(`${adapter.id}: listSessions ignored an aborted signal`);
  }

  if (options.authError) {
    const authError = options.authError;
    const authHealth = await guard(`${adapter.id}: auth health`, () =>
      authError.health(signal),
    );
    if (authHealth.status !== "auth-error") {
      throw new Error(
        `${adapter.id}: rejected credentials reported ${authHealth.status}, expected auth-error`,
      );
    }
    let code: string | undefined;
    try {
      await authError.listSessions({ limit: 1 }, signal);
    } catch (error) {
      code = error instanceof ProviderError ? error.code : undefined;
    }
    if (code !== "provider_auth_error") {
      throw new Error(
        `${adapter.id}: rejected credentials mapped to ${code ?? "a non-provider error"}, expected provider_auth_error`,
      );
    }
  }
}

const GATED_METHODS: Array<
  [keyof ProviderCapabilities, keyof ProviderAdapter]
> = [
  ["interrupt", "interrupt"],
  ["compact", "compactSession"],
  ["branches", "listBranches"],
  ["fork", "forkSession"],
  ["retry", "retryMessage"],
  ["undo", "undoLastTurn"],
  ["redo", "redoLastTurn"],
  ["branchEdit", "editMessage"],
  ["move", "moveSession"],
  ["restoreFiles", "restoreHistoryFiles"],
  ["shells", "listShells"],
  ["options", "getOptions"],
  ["markRead", "markRead"],
  ["rename", "renameSession"],
];

async function guard<T>(label: string, run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof Error) {
      error.message = `${label}: ${error.message}`;
    }
    throw error;
  }
}
