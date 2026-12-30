# Provider adapters

An adapter is the only place provider-specific HTTP lives. The hub routes
sessions, messages, attention, and sends through this contract; it never checks
a provider type.

The public entry point is `@amoshydra/oktoso-providers/sdk`. The hub imports the
concrete adapters from `@amoshydra/oktoso-providers`.

## The contract

`ProviderAdapter` requires four methods and one capability object:

| Member | Purpose |
|---|---|
| `health(signal)` | Reachability and version. Return `auth-error` when credentials are rejected. |
| `listSessions(query, signal)` | One page of normalized sessions. |
| `getSession(ref, signal)` | One session by `providerID:nativeID`. |
| `getMessages(ref, query, signal)` | One page of normalized messages. |
| `sendMessage(ref, input, signal)` | Accept a prompt. Resolve when the provider accepted it; stream the rest through events. |
| `createSession(input, signal)` | Create a session. The hub sends the first prompt separately. |
| `capabilities` | What the UI may offer. |

Everything else is optional and gated by a capability flag. A flag is a
promise: if it is `true`, the matching method must exist. The reverse is
allowed — a provider may implement a method the hub does not advertise yet.

| Flag | Method(s) |
|---|---|
| `interrupt` | `interrupt` |
| `branches` | `listBranches`, `switchBranch` |
| `fork` | `forkSession` |
| `retry` | `retryMessage` |
| `undo` / `redo` | `undoLastTurn` / `redoLastTurn` |
| `branchEdit` | `editMessage` |
| `move` | `moveSession` |
| `restoreFiles` | `restoreHistoryFiles` |
| `shells` | `listShells`, `shellOutput`, `removeShell` |
| `options` | `getOptions`, `setSessionOptions` |
| `markRead` | `markRead` |
| `rename` | `renameSession` |
| `delete` | `deleteSession` (removes child sessions too) |
| `directory` | — (gates the new-session working-directory field) |
| `permissions` | `listAttention`, `actOnAttention` |
| `forms` | `actOnAttention` (question fields) |
| `files` | `readFile`, `openFile`, `fileRoots`, optional `findFiles` (short mention resolution) |

`steer`, `queue`, `stream`, `attachments`, `attach`, `files`, `search`, and
`workspace` describe behavior inside existing methods or UI affordances rather
than optional methods of their own.

## Rules the hub relies on

- **Refs are `providerID:nativeID`.** Clients treat them as opaque, but
  `session.ref` must equal `` `${adapter.id}:${session.nativeID}` ``.
- **Normalize timestamps to epoch milliseconds.** Provider-native seconds,
  floats, and ISO strings are the adapter's problem.
- **Never throw raw HTTP errors.** Translate to `ProviderError` with one of:
  `provider_offline`, `provider_auth_error`, `not_found`, `conflict`,
  `rate_limited`, `invalid_request`, `unsupported`, `internal`.
- **Honor the abort signal.** Pass it to every `fetch`; the hub relies on
  cancellation for timeouts and superseded UI requests.
- **Cursors are opaque.** Pass a provider-native cursor through unchanged. If a
  provider has none, use `encodeOffsetCursor` / `decodeOffsetCursor` from the
  SDK.
- **Declare failures, not successes.** `sendMessage` resolves once the provider
  accepted the prompt; a turn that fails later arrives as a message or event.
- **Report origin and read-only.** Set `origin` to the provider's native
  surface label and `readOnly: true` when another surface owns the session.
  The hub still lists and reads those sessions, but it must not offer writes.
- **Do not read provider databases or files.** Everything goes through the
  provider's API.

## The SDK

```ts
import {
  assertProviderConformance,
  checkAdapterShape,
  decodeOffsetCursor,
  emptyCapabilities,
  encodeOffsetCursor,
  isProviderError,
  ProviderError,
  readSse,
  type ProviderAdapter,
  type ProviderEvent,
} from "@amoshydra/oktoso-providers/sdk";
```

`readSse` parses `text/event-stream` blocks and handles provider deviations
(`data:`-only frames, multi-line data, comments). Use it instead of a bespoke
parser.

`checkAdapterShape(adapter)` returns a list of capability/method mismatches. It
is cheap enough to run in a unit test.

## Conformance

```ts
import { assertProviderConformance } from "@amoshydra/oktoso-providers/sdk";

await assertProviderConformance({
  adapter,
  // Optional: the same adapter pointed at a target that rejects credentials.
  authError: adapterWithBadCredentials,
});
```

The suite throws on the first violation and checks:

- capability flags match implemented methods;
- `health` is `online` against the fixture (or `auth-error` for `authError`);
- sessions and messages parse against the contract schemas;
- `session.ref` identity and `message.sessionRef` ownership;
- message cursors advance without repeating the previous row;
- an already-aborted signal rejects instead of returning data;
- rejected credentials map to `provider_auth_error`.

It does not test feature behavior. Approvals, branches, undo, steering, and
provider-specific payloads need adapter tests, like the Hermes and OpenCode
suites.

Run it against the shared fake providers in `packages/testing`, not a live
install:

```ts
const server = await createFakeProviderServer({ kind: "hermes", port: 0 });
const adapter = new HermesAdapter({
  id: "conformance-hermes",
  baseUrl: server.url,
  token: "conformance",
});
await assertProviderConformance({ adapter });
```

## Worked example

A minimal adapter for a hypothetical chat service. It has one page of sessions,
a linear transcript, and a blocking send. Everything else is declined by
capability flags.

```ts
import type {
  CreateSessionInput,
  Message,
  MessagePage,
  MessagesQuery,
  ProviderCapabilities,
  ProviderHealth,
  SendResult,
  Session,
  SessionListQuery,
  SessionPage,
} from "@amoshydra/oktoso-contracts";
import {
  decodeOffsetCursor,
  encodeOffsetCursor,
  ProviderError,
  readSse,
  type ProviderAdapter,
  type ProviderSendInput,
} from "@amoshydra/oktoso-providers/sdk";

const capabilities: ProviderCapabilities = {
  ...emptyCapabilities,
  list: true,
  read: true,
  send: true,
  create: true,
  stream: true,
};

export class ExampleAdapter implements ProviderAdapter {
  readonly type = "example";
  readonly capabilities = capabilities;

  constructor(
    readonly id: string,
    private readonly baseUrl: string,
    private readonly token: string,
  ) {}

  async health(signal: AbortSignal): Promise<ProviderHealth> {
    const response = await this.fetch("/health", {}, signal);
    if (response.status === 401) {
      return { status: "auth-error" };
    }
    if (!response.ok) return { status: "offline" };
    return { status: "online" };
  }

  async listSessions(
    query: SessionListQuery,
    signal: AbortSignal,
  ): Promise<SessionPage> {
    const offset = decodeOffsetCursor(query.cursor);
    const limit = Math.min(query.limit ?? 50, 100);
    const body = await this.json<{ sessions: RawSession[] }>(
      `/sessions?offset=${offset}&limit=${limit}`,
      signal,
    );
    return {
      data: body.sessions.map((row) => this.toSession(row)),
      cursor: {
        next:
          body.sessions.length === limit ? encodeOffsetCursor(offset + limit) : null,
        previous: offset > 0 ? encodeOffsetCursor(Math.max(0, offset - limit)) : null,
      },
    };
  }

  async getSession(ref: string, signal: AbortSignal): Promise<Session> {
    const row = await this.json<RawSession>(`/sessions/${this.nativeID(ref)}`, signal);
    return this.toSession(row);
  }

  async getMessages(
    ref: string,
    query: MessagesQuery,
    signal: AbortSignal,
  ): Promise<MessagePage> {
    const offset = decodeOffsetCursor(query.cursor);
    const limit = Math.min(query.limit ?? 50, 100);
    const body = await this.json<{ messages: RawMessage[] }>(
      `/sessions/${this.nativeID(ref)}/messages?offset=${offset}&limit=${limit}`,
      signal,
    );
    return {
      data: body.messages.map((row) => this.toMessage(ref, row)),
      cursor: {
        next:
          body.messages.length === limit ? encodeOffsetCursor(offset + limit) : null,
        previous: offset > 0 ? encodeOffsetCursor(Math.max(0, offset - limit)) : null,
      },
    };
  }

  async sendMessage(
    ref: string,
    input: ProviderSendInput,
    signal: AbortSignal,
  ): Promise<SendResult> {
    const response = await this.fetch(
      `/sessions/${this.nativeID(ref)}/messages`,
      {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ text: input.text }),
      },
      signal,
    );
    if (!response.ok) throw this.error(response.status);
    const body = (await response.json()) as { id: string };
    return { accepted: true, messageID: body.id };
  }

  async createSession(
    input: CreateSessionInput,
    signal: AbortSignal,
  ): Promise<Session> {
    const row = await this.json<RawSession>(
      "/sessions",
      signal,
      { method: "POST", body: JSON.stringify({ title: input.title }) },
    );
    return this.toSession(row);
  }

  private toSession(row: RawSession): Session {
    return {
      ref: `${this.id}:${row.id}`,
      providerID: this.id,
      nativeID: row.id,
      title: row.title || "Untitled",
      status: "idle",
      unread: false,
      createdAt: row.created_at * 1000,
      updatedAt: row.updated_at * 1000,
    };
  }

  private toMessage(ref: string, row: RawMessage): Message {
    return {
      id: row.id,
      sessionRef: ref,
      role: row.role,
      parts: [{ type: "text", text: row.text }],
      createdAt: row.created_at * 1000,
      ...(row.done ? { completedAt: row.created_at * 1000 } : {}),
    };
  }

  private nativeID(ref: string): string {
    const index = ref.indexOf(":");
    return index >= 0 ? ref.slice(index + 1) : ref;
  }

  private fetch(
    path: string,
    init: RequestInit,
    signal: AbortSignal,
  ): Promise<Response> {
    return fetch(`${this.baseUrl}${path}`, {
      ...init,
      headers: {
        authorization: `Bearer ${this.token}`,
        ...(init.headers ?? {}),
      },
      signal,
    });
  }

  private async json<T>(
    path: string,
    signal: AbortSignal,
    init: RequestInit = {},
  ): Promise<T> {
    const response = await this.fetch(path, init, signal);
    if (!response.ok) throw this.error(response.status);
    return (await response.json()) as T;
  }

  private error(status: number): ProviderError {
    if (status === 401 || status === 403) {
      return new ProviderError("provider_auth_error", "Credentials rejected", {
        status,
        retryable: false,
      });
    }
    return new ProviderError(
      status >= 500 ? "internal" : "invalid_request",
      `Provider returned HTTP ${status}`,
      { status },
    );
  }
}

interface RawSession {
  id: string;
  title: string;
  created_at: number;
  updated_at: number;
}

interface RawMessage {
  id: string;
  role: "user" | "assistant";
  text: string;
  created_at: number;
  done: boolean;
}
```

The example resolves `sendMessage` when the POST is accepted, so a long answer
streams through `subscribe` or arrives on the next transcript read. It does not
implement approval handling, branches, or file access, and its capability flags
say so.

## Adding the adapter to the hub

1. Implement the class in `packages/providers/src/<type>/adapter.ts`.
2. Export it from `packages/providers/src/index.ts`.
3. Construct it in `packages/hub/src/services/provider-registry.ts` for the
   config type, with the credential kind the provider needs.
4. Add the type to `zProviderTypeInput` and, if the admin form should offer it,
   to the provider form.
5. Add a fake server under `packages/testing` and a conformance test.
6. Document the endpoints and mapping in `docs/design.md` §8.

Do not add provider branches inside the hub or the web client. If the contract
is missing something, extend `ProviderCapabilities` and the suite in the same
change.
