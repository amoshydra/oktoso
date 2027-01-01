# Oktoso Design

Oktoso is the product name. The architecture does not depend on it.

## 1. Purpose

Oktoso gives one place to work with sessions from several AI systems. You open it, see which sessions need you, browse the rest, start a new chat, and reply. It works the same from a browser, a phone, a desktop app, Even G2 glasses, or a VR client.

The hub is the product. The clients are views over one HTTP API.

## 2. Goals

- Aggregate sessions from OpenCode V2, Open WebUI, Hermes, and later providers.
- Show a single attention inbox for approvals, questions, unread replies, and failures.
- Browse sessions by provider, project, status, and recency.
- Read a session, create one, and reply without leaving the hub.
- Share read state, drafts, and attention state across devices.
- Run on a phone with Termux, a Raspberry Pi, a desktop, a NAS, or a VPS.
- Leave networking to the operator. The hub binds a host and port, then connects to configured provider URLs.
- Keep provider credentials on the hub. Clients never hold provider secrets.
- Keep the provider layer replaceable. A Rust port must be possible without changing clients.

## 3. Non-goals

- Running agent CLIs or ACP servers inside the hub.
- Managing VPNs, tunnels, DNS, TLS certificates, or port forwarding.
- Replacing OpenCode, Open WebUI, or Hermes as an agent runtime.
- Multi-user identity in the first release. The first release is single-owner with an owner token and paired device sessions.
- Full-text message search in the first release. The API reserves room for it.
- File and image attachments in the first release.
- A native mobile app in the first release. The web client is a PWA.
- A native VR app in the first release. The VR client is WebXR.

## 4. Principles

1. **Hub-first.** Provider access, normalization, credentials, attention, and event fan-out live in the hub.
2. **Thin clients.** A client renders data and sends user actions. It does not call providers directly or own session logic.
3. **Provider APIs are canonical.** The hub reads and writes through each provider's API. It indexes and caches for speed, but it does not become the source of truth for session history.
4. **Capabilities over assumptions.** Providers declare what they support. The UI hides actions that a provider cannot perform.
5. **No ACP requirement.** The first release speaks REST and SSE to providers. ACP is an optional future adapter for agents with no stable HTTP API.
6. **No networking assumptions.** Provider URLs, bind address, CORS, and TLS are configuration. The hub does not create tunnels or VPNs.
7. **Portable runtime.** Node.js 24+, pure JavaScript dependencies, no native modules, no platform-specific process handling.
8. **Attention is a first-class object.** A session can need approval, an answer, a read, or a retry. The hub models those states once.
9. **Plain JSON over the wire.** The API contract is language-neutral so a Rust server can replace the TypeScript server later.
10. **Measure before rewriting.** The hub is I/O-bound. Fix blocking calls, pagination, caching, and rendering before changing languages.

## 5. System context

```text
Web / mobile / desktop        Even G2 glasses        VR / WebXR
          │                          │                  │
          └──────────────┬───────────┴──────────────────┘
                         │  HTTPS + SSE / WebSocket
                         ▼
                 ┌───────────────┐
                 │   Oktoso   │
                 │  Node/TS      │
                 │               │
                 │  providers    │
                 │  sessions     │
                 │  attention    │
                 │  events       │
                 │  read state   │
                 └───────┬───────┘
                         │  REST + SSE, configured URLs
        ┌────────────────┼──────────────────┬─────────────────┐
        ▼                ▼                  ▼                 ▼
   OpenCode V2      Open WebUI           Hermes          Future
   desktop/laptop   server/cloud         Raspberry Pi     providers
```

The hub is the only service clients need. Operators decide how clients and providers reach it: WireGuard, Tailscale, LAN, SSH tunnel, reverse proxy, or the public internet.

## 6. Domain model

### Provider

```ts
interface Provider {
  id: string                 // "desktop-opencode", "rpi-hermes", "openwebui"
  type: "opencode" | "openwebui" | "hermes" | string
  name: string
  baseUrl: string
  enabled: boolean
  status: "online" | "offline" | "auth-error" | "unknown"
  capabilities: ProviderCapabilities
  lastCheckedAt?: number
  version?: string
}
```

Provider IDs are stable configuration keys. They appear in session references, so changing one breaks saved links.

### Provider capabilities

```ts
interface ProviderCapabilities {
  list: boolean
  read: boolean
  send: boolean
  steer: boolean
  queue: boolean
  create: boolean
  stream: boolean
  interrupt: boolean
  compact: boolean          // queue a manual context compaction
  permissions: boolean
  forms: boolean
  attachments: boolean
  attach: boolean
  files: boolean
  branches: boolean
  fork: boolean
  retry: boolean
  undo: boolean
  redo: boolean
  branchEdit: boolean
  move: boolean
  restoreFiles: boolean
  shells: boolean
  search: boolean
  options: boolean
  directory: boolean       // accepts a working directory on create
  markRead: boolean
  rename: boolean
  workspace?: boolean
}
```

### Session

```ts
interface Session {
  ref: string                // "desktop-opencode:ses_123"
  providerID: string
  nativeID: string
  title: string
  origin?: string             // provider surface that owns it (api_server, telegram, cron)
  readOnly?: boolean          // another surface owns it; the hub cannot write
  project?: string
  directory?: string
  parentRef?: string          // subagent parent
  forkRef?: string            // session this one was forked from
  agent?: string
  model?: string
  status: "running" | "idle" | "error" | "offline"
  unread: boolean
  updatedAt: number
  createdAt: number
  cost?: number
  tokens?: TokenUsage
  attention?: AttentionSummary
  nativeUrl?: string         // optional link into the provider UI
}
```

Session references are `providerID:nativeID`. Clients treat them as opaque strings and URL-encode them.

A session's checkout can be completed, archived, or disappear before the session does. Phases 1 and 2 shipped in [worktree-lifecycle.md](worktree-lifecycle.md): `Session.workspace` reports `attached`, `missing`, or `archived`; a missing checkout is read-only until moved; and a missing session can be archived, unarchived, or restored by moving it. Phase 3 — live-worktree removal, restore from a branch or commit, relink, reuse, and the sweep — is deliberately deferred. Worktree removal is operator-owned; the hub never runs git against a provider checkout.

### Message

```ts
interface Message {
  id: string
  sessionRef: string
  role: "user" | "assistant" | "system" | "tool"
  parts: MessagePart[]
  createdAt: number
  completedAt?: number
  streaming?: boolean
  metadata?: Record<string, unknown>
}

type MessagePart =
  | { type: "text"; text: string }
  | { type: "reasoning"; text: string }
  | { type: "tool"; id: string; name: string; status: string; input?: unknown; output?: unknown }
  | { type: "file"; name: string; mimeType?: string; url?: string }
  | { type: "unknown"; raw: unknown }
```

### Attention

```ts
interface Attention {
  id: string                // "desktop-opencode:permission:per_123"
  sessionRef: string
  type: "permission" | "question" | "approval" | "unread" | "error"
  priority: "blocking" | "high" | "normal"
  title: string
  summary: string
  createdAt: number
  actions: AttentionAction[]
  payload?: unknown
}

interface AttentionAction {
  id: string                // "approve_once", "deny", "answer", "mark_read", "retry"
  label: string
  style?: "primary" | "danger" | "default"
}
```

### Event

```ts
interface HubEvent {
  seq: number
  type:
    | "session.created"
    | "session.updated"
    | "session.deleted"
    | "shell.created"
    | "shell.updated"
    | "shell.deleted"
    | "message.created"
    | "message.updated"
    | "message.delta"
    | "attention.created"
    | "attention.updated"
    | "attention.resolved"
    | "provider.status"
    | "error"
  sessionRef?: string
  attentionID?: string
  shellRef?: string
  data: unknown
  at: number
}
```

Every event has a monotonic `seq`. Clients reconnect with `GET /api/v1/events?after=<seq>` and receive missed events from a bounded in-memory buffer. A snapshot endpoint covers gaps beyond the buffer.

## 7. Provider model

The hub exposes one normalized interface:

```ts
interface ProviderAdapter {
  id: string
  type: string
  capabilities: ProviderCapabilities

  health(): Promise<ProviderHealth>
  listSessions(query: SessionQuery): Promise<SessionPage>
  getSession(ref: string): Promise<Session>
  getMessages(ref: string, query: MessageQuery): Promise<MessagePage>
  sendMessage(ref: string, input: SendInput): Promise<SendResult>
  createSession(input: CreateSessionInput): Promise<Session>
  interrupt?(ref: string): Promise<void>

  listAttention?(): Promise<Attention[]>
  actOnAttention?(id: string, action: string, payload?: unknown): Promise<void>
  listShells?(query: { directories: string[] }): Promise<Shell[]>
  shellOutput?(id: string, query: { directory?: string; cursor?: number; limit?: number }): Promise<ShellOutput>

  subscribe?(handler: (event: ProviderEvent) => void): Promise<() => void>
}
```

`Shell` is provider-neutral: a hub-qualified `id`, the provider's `nativeID`, the owning `sessionRef` when the provider knows it, command, status, timings, and a bounded output preview with detected `urls` and `ports`. `shellOutput` pages the captured output by absolute byte cursor. Providers that list shells must set `capabilities.shells`.

Adapters translate provider errors into a small error set:

- `provider_offline`
- `provider_auth_error`
- `not_found`
- `conflict`
- `rate_limited`
- `invalid_request`
- `unsupported`
- `internal`

## 8. Provider adapters

### 8.1 OpenCode V2

Connection:

- Base URL, for example `http://192.0.2.2:4096`
- Username `opencode`
- Password configured on the OpenCode server
- HTTP Basic auth

Endpoints:

| Purpose | Endpoint |
|---|---|
| Health | `GET /api/info` |
| List sessions | `GET /api/session?limit=&order=&search=&parentID=&directory=&project=&cursor=` |
| Get session | `GET /api/session/{sessionID}` |
| Messages | `GET /api/session/{sessionID}/message?limit=&order=&cursor=&type=` |
| Prompt | `POST /api/session/{sessionID}/prompt` with `{ "text": "..." }` |
| Create | `POST /api/session` with `{ "title", "location": { "directory" } }` |
| Switch agent | `POST /api/session/{sessionID}/agent` with `{ "agent": "..." }` |
| Switch model | `POST /api/session/{sessionID}/model` with `{ "model": { "id", "providerID", "variant?" } }` |
| Rename | `PATCH /api/session/{sessionID}` with `{ "title": "..." }` |
| Delete | `DELETE /api/session/{sessionID}`; child sessions are removed too |
| List agents | `GET /api/agent` |
| List models | `GET /api/model` |
| Interrupt | `POST /api/session/{sessionID}/interrupt` |
| Compact | `POST /api/session/{sessionID}/compact` with `{}`; queues an inbox compaction |
| Events | `GET /api/event` (SSE) |
| Pending permissions | `GET /api/permission/request` |
| Reply permission | `POST /api/session/{sessionID}/permission/{requestID}/reply` |
| Pending forms | `GET /api/form` |
| Reply form | `POST /api/session/{sessionID}/form/{formID}/reply` |
| Mark viewed | `POST /api/session/{sessionID}/view` |
| Turn diff | `GET /api/session/{sessionID}/diff?from={messageID}` |
| Stage revert | `POST /api/session/{sessionID}/revert/stage` with `{ "messageID", "files": false }` |
| Commit revert | `POST /api/session/{sessionID}/revert/commit` |
| Clear revert | `DELETE /api/session/{sessionID}/revert` |
| Move session | `POST /api/session/{sessionID}/move` with `{ directory }` |
| Read file | `GET /api/fs/read/{path}?location[directory]={session directory}` |
| Find files | `GET /api/fs/find?location[directory]={session directory}&query={query}&type=file&limit={n}` |

Capabilities: `list`, `read`, `send`, `create`, `stream`, `interrupt`, `permissions`, `forms`, `attachments`, `files`, `rename`, `move`. No search across messages.

Mapping notes:

- OpenCode message records include `type` values beyond chat, such as `idle` and `system`. The adapter returns `user` and `assistant` records and drops lifecycle records.
- Assistant records carry a `content` array with `text`, `reasoning`, and tool parts. The adapter maps those to `MessagePart`, including tool `state.metadata` and the part-level `created`/`completed` timings used for tile metrics.
- `shell` records become a single `shell` part (`shellID`, `command`, `status`, `exit`, background flag, output, timings) on a `system` message. Background shells are long-lived and are shown as transcript rows. Some OpenCode versions instead deliver a finished background shell as a `<background-result kind="shell" …>` header injected into the user text; the adapter keeps the surrounding prompt on the user message and emits the result as its own `system` message with a `shell` part, so it renders as the same row. An unterminated header runs to the end of the message, and a command attribute with unescaped quotes is recovered up to the header's closing `">`.
- `compaction` records become a single `compaction` part (`reason`, `status`, `summary`, model, cost, tokens) on a `system` message. A record whose status is still `running` has no summary yet: it is kept with an empty summary and mapped from the live message record, so the transcript can show `Compacting context…` before the summary lands. A `failed` record is also kept: it carries the provider's `error` and a `retryable` flag (false for `compaction.unavailable`, where retrying cannot help). The hub queues a retry through `POST /api/v1/sessions/:ref/compact`; a session that is already running is refused with a conflict. `synthetic` records map to `system` messages with a `synthetic` part and render as compact, expandable transcript rows labelled by their provider description; the hub-owned handoff card remains the canonical handoff record. The hub can queue an outbound synthetic notice for a sent handoff through the provider (`POST /api/session/{id}/synthetic` with `resume:false`); it is delivered on the session's next run and never starts a turn.
- `time.busy` marks the start of the active execution, `time.idle` marks the end of the last completed execution, and `time.updated` is the last activity timestamp. A session is running only when `busy` is set and a newer `idle` is absent; a session with no `busy` is idle. A busy run that has not updated for 30 minutes is treated as idle so a failed form/question tool cannot leave the composer on Steer. `outcome` drives error state, and `viewed` drives unread state. The hub upgrades a parent to running while any `parentRef` descendant is running: a provider can finish the parent's own turn and leave the subagent working, and the family is still active. The upgraded row carries `runningSubagents` (the number of direct running subagents) so clients can draw the hollow family mark instead of the solid own-run dot. Error is not inherited; a failed child does not turn a successful parent into an error, because the parent may have handled the failure and completed.
- Permission requests block the agent. They are blocking attention items.
- Forms can be simple option lists or complex multi-field forms. The hub exposes the field schema so clients can render what they can and defer complex forms to the web client.
- Model refs carry an optional `variant`. The hub exposes model variants as reasoning choices; switching the model or agent updates the provider session through the dedicated endpoints.

### 8.2 Open WebUI

Connection:

- Base URL, for example `https://openwebui.example`
- API key in `Authorization: Bearer <key>`
- API keys inherit the creating user's permissions.

Endpoints:

| Purpose | Endpoint |
|---|---|
| List chats | `GET /api/v1/chats/list?page=&sort_by=&sort_dir=` |
| Read chat | `GET /api/v1/chats/{id}` |
| Create chat | `POST /api/v1/chats/new` |
| Update chat | `POST /api/v1/chats/{id}` |
| Delete chat | `DELETE /api/v1/chats/{id}` |
| Fork | `POST /api/v1/chats/{id}/fork` |
| Models | `GET /api/v1/models` |
| Completion | `POST /api/chat/completions` with `stream: true` |

Capabilities: `list`, `read`, `send`, `create`, `stream`, `rename`, `delete`, `branches`, `retry`, `branchEdit`. No permissions or forms in the first release.

Mapping notes:

- An Open WebUI chat is a JSON document with a message tree: `history.currentId`, `history.messages`, `parentId`, `childrenIds`.
- The canonical session is the Open WebUI chat. The adapter resolves the current branch into a linear message list and keeps branch metadata on the side.
- The hub stores the provider's native chat ID. It does not reconstruct the tree from message text.
- For replies, use stateless `POST /api/chat/completions` without `chat_id`, consume the SSE chunks, then write the resulting messages back with `POST /api/v1/chats/{id}`. This keeps streaming under hub control. The adapter parses `choices[0].delta.content` into live assistant `message.created`/`message.updated` events while the stream runs; `waitForCompletion` remains the completion barrier and the final provider message replaces the live text.
- Native Socket.IO integration is a later improvement for exact UI behavior.
- Open WebUI has no blocking approval model. Attention comes from unread state, streaming state, and errors.
- The list and detail endpoints expose disjoint fields: the list has `active` and `last_read_at`, the detail has the current branch and model. One derivation (`openwebui/status.ts`) owns the status rules, and a failure seen in detail stays visible on the list row until a later detail read contradicts it. A run that has not updated the chat for 30 minutes is treated as stuck, so the composer cannot stay in Steer forever.

### 8.3 Hermes

Connection options:

1. **API server** (`hermes gateway`) with `API_SERVER_KEY`, HTTP + SSE.
2. **TUI gateway** WebSocket for existing sessions, history, branching, approvals, and steering.
3. **ACP** only if a future deployment needs it. ACP is not part of the first release.

Endpoints and methods:

| Purpose | Surface |
|---|---|
| Health | `GET /v1/capabilities` |
| List sessions | `GET /api/sessions` |
| Messages | `GET /api/sessions/{id}/messages` |
| Delete session | `DELETE /api/sessions/{id}` |
| Create / prompt | `POST /api/sessions`, `POST /v1/runs` + `GET /v1/runs/{id}/events` |
| Runs | `GET /v1/runs/{id}`, `POST /v1/runs/{id}/approval`, `/steer`, `/stop` |
| Existing sessions | TUI gateway `session.list`, `session.history`, `session.resume`, `prompt.submit` |

Capabilities: `list`, `read`, `send`, `create`, `stream`, `interrupt`, `steer`,
`permissions`, `forms`, `options`, `delete`. Hermes approvals map to the
provider-neutral `permissions` flag and clarify prompts map to `forms`; there
is no separate `approvals` or `questions` capability. Clarify prompts are read
from the run's `pending_controls`.

Mapping notes:

- The Hermes API server creates its own sessions. It refuses to bind sessions owned by the CLI, TUI, desktop, ACP, or messaging surfaces.
- Use the TUI gateway when the hub must attach to existing Hermes sessions. Use the API server for new sessions and stateless runs.
- Approvals are blocking attention items. Clarify prompts surface through `pending_controls` on the run detail, not the session chat stream; the WS event bus also exposes `clarify.request` / `clarify.settled`.
- Hermes keeps sessions in `~/.hermes/state.db`. The hub does not read that database directly. It uses the APIs.
- There is no run-list endpoint: `GET /v1/runs` returns 405. Approvals and clarify prompts are read from `pending_controls` on `GET /v1/runs/{id}` for admission-backed runs, and approvals also arrive live as `approval.request`. Because nothing can enumerate runs, the hub persists a small run index (run id, session ref, timestamps) and verifies it against `GET /v1/runs/{id}` after a restart. Without that, a run blocked on an approval disappears from attention.
- A pending clarify alone leaves the run at `status: "running"`; `waiting_for_approval` is set only when a control has `kind: "approval"`. Detect prompts from the control kind, never from status.

Adapter implementation (API server slice, verified against 0.23.2):

- Health: `GET /v1/capabilities` (bearer required on every route).
- Sessions: `GET /api/sessions` returns `{ object: "list", data: [...], has_more }`; `GET /api/sessions/{id}` and `POST /api/sessions` wrap the row as `{ object: "hermes.session", session: {...} }`. Timestamps are epoch seconds as floats. There is no status or project field; status is derived from `end_reason` and the runs the adapter started.
- Transcript: `GET /api/sessions/{id}/messages?limit&offset&order=oldest|latest`. Message ids are integers, and `role: "session_meta"` rows are filtered out. `latest` selects the newest window but returns it chronologically, so the adapter reverses a page for a `desc` hub query.
- Prompt: `POST /v1/runs` with `{ "input", "session_id" }` returns a run id immediately, then `GET /v1/runs/{id}/events` streams the run. A `message` field is rejected with `Missing 'input' field`. The body also accepts `model` and `provider`; the adapter sends the session's selected model with every run because the persisted session model lock is only read by the session-chat path, not `/v1/runs`. The adapter reads that stream in the background and resolves the send as soon as the run is accepted, like OpenCode's prompt.
- Model options: `GET /api/model/options` lists authenticated providers and their curated models plus the current `provider`/`model`. The adapter exposes those as `provider/model` options, qualified so a model id that itself contains a slash stays unambiguous. `POST /api/sessions/{id}/model` persists a per-session browser model lock with `{ "provider", "model" }`; a selection applies to the next run, not to a run that is already steering.
- Run control: `POST /v1/runs/{id}/approval` with the canonical identity `{ "request_id", "execution_generation", "choice" }`, or `{ "choice", "request_id"? }` on a legacy owner; `/steer` with `{ "message" }`; `/stop` yields a `cancelled` run.
- Run events carry the name as `event` inside the JSON payload, not as an SSE `event:` line, and the sequence as both `id:` and `seq`. Event names: `run.started`, `message.started`, `assistant.delta`, `assistant.commentary`, `tool.started|completed|failed`, `tool.progress`, `approval.request`, `assistant.completed`, `run.completed|failed|cancelled`, `error`, and the terminal `done`. Some API-server builds stream a run-scoped `message.delta` (`run_id`, `delta`, `seq`) with no message id and no `assistant.completed`; the adapter synthesizes a stable live id for that run and projects the stored row on `run.completed`.
- `approval.request` carries `run_id`, `request_id`, `choices`, and the redacted tool details. The attention id is `approval:<run>:<prompt>`; actions are the advertised choices, so a smart-denied prompt shows only `once` and `deny`.
- A dropped run stream resumes with `Last-Event-ID` (or `?last_seq=`), dedupes frames by `id`/`seq`, tolerates id-less comment and `replay.truncated` frames, and stops after a reconnect yields nothing new. A `replay.truncated` frame triggers a transcript refresh.
- `pending_controls` is the canonical prompt projection for admission-backed runs and is populated only while the session is live. Approvals and clarify prompts share one envelope; `prompt_id` is the request id echoed back.
- Live message ids and stored transcript ids are not guaranteed to be the same. The adapter emits one envelope shape for both, and on `assistant.completed` it re-reads the newest transcript page, emits the stored parts and timestamp under the live id, and remembers that mapping so a refetch does not look like a second message. Reasoning stays fetched-only because the live event set carries none.
- Clarify prompts map to a question attention (`clarify:<run>:<prompt>`) and are answered with `POST /v1/runs/{id}/clarify` and exactly `{ request_id, execution_generation, answer }`. The endpoint is strict and only resolves admission-backed runs; `run_clarify` is not listed in `/v1/capabilities`, so the adapter does not gate on capabilities.
- Shapes are pinned by the fake Hermes server and the adapter tests. The TUI gateway remains.

### 8.4 Undo and redo

Undo removes the latest user turn from the conversation and keeps it available
for redo. It is conversation-only by default. OpenCode can also apply the
turn's file changes on request, through `POST /history/restore-files`. The
prompt returns to the composer so the reader can rewrite it.

| Provider | Undo | Redo | Files |
|---|---|---|---|
| OpenCode | Stage a revert at the user message with `files: false` | Clear the staged revert with `DELETE /revert` | Read-only preview from `diff?from=`; opt-in re-stage with `files: true` |
| Open WebUI | Not available in v1: the capability is `false` | — | — |

- OpenCode keeps the staged revert on the session (`Session.Info.revert`).
  Sending a new prompt commits it, which hides the reverted messages.
- `files: false` does not populate `Session.Revert.files`; the adapter reads
  the turn's `FileDiff.Info` list from
  `GET /api/session/{sessionID}/diff?from={messageID}` instead. That endpoint
  is read-only and works without applying anything.
- `files: true` applies the file changes and reports them in
  `Session.Revert.files`. The client only sends it after the reader confirms
  that current edits to those paths may be overwritten. `DELETE /revert`
  restores the conversation and the files to how they were when the turn was
  undone.
- Open WebUI 0.13.0 repairs any non-leaf `history.currentId` to the last
  descendant on every read, so branch-only undo cannot persist. The adapter
  advertises `undo: false` and the web client hides the control. The
  `mode: "branch"` contract stays reserved for a future native path; the hub
  does not delete Open WebUI messages.
- Both providers refuse undo while a turn is running.
- `canUndo` requires a user turn. While a turn is staged it means an earlier
  user turn exists, so undo can step again; `canRedo` stays true while staged
  and clears when redo passes the last turn. The message list is the stack:
  the provider stores only the current boundary.

### 8.5 Future providers

The adapter interface covers future providers without changing clients:

- Claude Code through its SDK or a small HTTP bridge.
- Codex through its app server or SDK.
- Other chat systems through OpenAI-compatible APIs.
- ACP agents through an optional adapter, if a stable HTTP transport appears.

## 9. Hub API

The contract is generated from `packages/contracts` and written to `docs/openapi.yaml`. The generated file is the field-name and shape contract for clients and the future Rust port. Run `pnpm openapi:generate`; CI checks for drift with `pnpm openapi:check`.

Base path: `/api/v1`.

Auth: owner or session `Authorization: Bearer <token>` on every API route except `/api/v1/health`, `POST /api/v1/auth/connect`, and `/api/v1/auth/signout`. A paired browser uses the `oktoso_session_<port>` HttpOnly cookie instead of a header. The human `/pair/<code>` page is outside `/api/v1` and is public.

### Routes

```text
GET    /api/v1/health
POST   /api/v1/auth/pair
POST   /api/v1/auth/connect
POST   /api/v1/auth/refresh
POST   /api/v1/auth/signout
GET    /api/v1/auth/check
GET    /pair/:code
POST   /pair/:code
GET    /api/v1/providers
POST   /api/v1/providers/:id/check
GET    /api/v1/sessions?provider=&status=&q=&cursor=&limit=&includeArchived=
GET    /api/v1/sessions/:ref
PATCH  /api/v1/sessions/:ref
DELETE /api/v1/sessions/:ref
GET    /api/v1/sessions/:ref/messages?cursor=&limit=&order=
GET    /api/v1/sessions/:ref/glass-transcript?cursor=
GET    /api/v1/sessions/:ref/question
POST   /api/v1/sessions/:ref/messages
GET    /api/v1/sessions/:ref/inbox
PATCH  /api/v1/sessions/:ref/inbox/:id
DELETE /api/v1/sessions/:ref/inbox/:id
POST   /api/v1/sessions
POST   /api/v1/sessions/:ref/selection
POST   /api/v1/sessions/:ref/move
POST   /api/v1/sessions/:ref/edit
POST   /api/v1/sessions/:ref/interrupt
POST   /api/v1/sessions/:ref/compact
GET    /api/v1/sessions/:ref/history
POST   /api/v1/sessions/:ref/history/undo
POST   /api/v1/sessions/:ref/history/redo
POST   /api/v1/sessions/:ref/history/restore-files
GET    /api/v1/sessions/:ref/draft
PUT    /api/v1/sessions/:ref/draft
DELETE /api/v1/sessions/:ref/draft
GET    /api/v1/attention
POST   /api/v1/attention/:id/actions/:action
GET    /api/v1/shells?provider=&status=
GET    /api/v1/shells/:id/output?cursor=&limit=&sessionRef=
GET    /api/v1/attachments?provider=&url=
GET    /api/v1/sessions/:ref/files?path=
GET    /api/v1/sessions/:ref/files/roots
GET    /api/v1/sessions/:ref/files/resolve?path=&limit=
GET    /api/v1/events?after=
GET    /api/v1/search?q=&scope=&provider=&status=&cursor=
GET    /api/v1/sessions/:ref/lineage
```

`GET /api/v1/sessions/:ref/files` reads a file the session may preview. The
allowed scope is the union of:

- the project canonical directory, its sandboxes, and its saved worktrees from
  OpenCode (`GET /api/project`, `GET /api/worktree?projectID=`),
- validated lineage session roots,
- operator-configured `files.previewRoots`,
- exact absolute paths named by `write`, `edit`, or `read` tool parts.

An absolute path under a root is accepted and resolved against that root. A
path outside every root is accepted only when it exactly matches a recorded
tool artifact; its parent directory becomes the `location[directory]` for that
one read. Everything else returns `400`. Relative paths remain anchored to the
session directory. The provider still resolves the path with its own
credentials, so the hub never reads the provider's disk and the browser never
learns the provider address. A symlink path inside an allowed root resolves
through the provider to its target; OpenCode retries a root-scoped miss with
the same absolute path at the host root so symlink targets outside the project
root can load when the provider can read them. Providers that do not expose
files return `501`. Images, text (Markdown, text, JSON, HTML), and the common
media types render inline with a sandbox CSP; unknown types download.

`GET /api/v1/sessions/:ref/files/roots` returns the provider-side preview roots
for the session so the client can decide which mentions are clickable. It is
derived from provider metadata and the host-only config; it is not a
client-editable list.

`GET /api/v1/sessions/:ref/files/resolve?path=&limit=&filter=` resolves a short
relative file mention before the preview opens. Exact recorded artifact paths
and exact provider-relative paths win; a unique basename or trailing-path match
resolves directly; multiple matches return sorted candidates with source and
operation metadata for the picker, with optional case-insensitive path filter
before truncation. OpenCode adds untracked files through
`GET /api/fs/find?location[directory]=…&query=…&type=file` with a 15-second
adapter cache and in-flight dedupe; recorded write/edit/read artifacts supply
operation/timestamp context and are fetched lazily only when search is
unavailable, empty, or ambiguous (30-second TTL invalidated by tool-bearing
reads). Absolute mentions and traversal return `not_found`; the client caches
resolved mentions for 30 seconds and falls back to the raw relative path only
when resolution finds nothing. Inline Markdown images, video, and audio use the
same client resolver. File mentions, previewable Markdown session-file links,
and picker candidates expose `fileViewHref(ref, path)` as their anchor href
(`/file?session=<ref>&path=<path>`), so native modifier-click and context menu
open the resolver (or the picker for an unresolved short mention) in a new tab
as a standalone shell-free page that redirects to the fresh
`/preview/<ticket>/<file>` URL for the resolved file, while plain clicks keep
the in-place sheet flow. The chat route's `?preview=<path>` link remains
supported.

`files.previewRoots` in the hub config is the explicit operator escape hatch for
scratch directories such as `/tmp/opencode`. It stays in the host config file
(no settings API) and is never derived from message prose.

`POST /api/v1/sessions/:ref/move` changes the provider-side working directory
and returns the updated session. OpenCode implements it with
`POST /api/session/{sessionID}/move`; the transcript stays, and the hub clears
the session's file-root and artifact caches so subsequent previews and relative
mentions resolve against the new directory. Providers without `move` return
`501`.

`POST /api/v1/sessions/:ref/edit` edits a user message in the current provider
branch tree. Open WebUI implements it by creating a new user sibling under the
same parent, preserving its attachments, adding an assistant child, moving the
chat's `currentId` there, and regenerating the answer. The old branch remains
reachable through the branch picker. Providers without `branchEdit` return
`501`.

`GET /api/v1/attachments` is a binary, authenticated proxy for provider-hosted
images and files. It is not part of the JSON OpenAPI contract: it requires a
provider ID and an absolute URL on that provider's origin, uses the provider
credentials, follows only same-origin redirects, caps the response at 20 MB, and
serves raster images inline while forcing other content to download.

### Session list

```http
GET /api/v1/sessions?provider=desktop-opencode&status=idle&limit=50
```

```json
{
  "data": [
    {
      "ref": "desktop-opencode:ses_123",
      "providerID": "desktop-opencode",
      "nativeID": "ses_123",
      "title": "Fix auth race in gateway",
      "project": "oktoso",
      "directory": "/home/me/oktoso",
      "agent": "build",
      "model": "anthropic/claude-sonnet",
      "status": "idle",
      "unread": true,
      "updatedAt": 1792900000000,
      "createdAt": 1792890000000,
      "attention": { "type": "permission", "priority": "blocking" }
    }
  ],
  "cursor": { "next": "opaque" }
}
```

### Messages

```http
GET /api/v1/sessions/desktop-opencode%3Ases_123/messages?limit=50&order=asc
```

```json
{
  "data": [
    {
      "id": "msg_1",
      "sessionRef": "desktop-opencode:ses_123",
      "role": "user",
      "parts": [{ "type": "text", "text": "Fix the auth race" }],
      "createdAt": 1792890000000
    },
    {
      "id": "msg_2",
      "sessionRef": "desktop-opencode:ses_123",
      "role": "assistant",
      "parts": [{ "type": "text", "text": "Done." }],
      "createdAt": 1792890004000,
      "completedAt": 1792890010000,
      "usage": {
        "input": 1910,
        "output": 87,
        "reasoning": 20,
        "cacheRead": 575744,
        "cacheWrite": 0,
        "model": "commandcode/deepseek-v4.1-flash"
      }
    }
  ],
  "cursor": { "next": "opaque" }
}
```

`usage` is the provider's own count for that turn, kept rather than folded into the session total. `input` excludes the cached prompt, so a client reading how full the window is adds `input + cacheRead + cacheWrite` and compares it with the model's `limit` from the provider options. A provider that reports no per-turn usage omits the field; the session `tokens` remain spend, never capacity, and no client may render one as the other. `model` is the model that produced the turn, because a session can switch models mid-run.

### Question

```http
GET /api/v1/sessions/desktop-opencode%3Ases_123/question
```

```json
{
  "data": {
    "sessionRef": "desktop-opencode:ses_123",
    "messageId": "msg_42",
    "revision": "msg_42:8f3c1a",
    "askedAt": 1793000000000,
    "generatedAt": 1793000001000,
    "questions": [
      {
        "id": "msg_42:q0",
        "text": "Should I squash the three fix commits into one?",
        "context": "Branch: fix/auth-race",
        "kind": "boolean",
        "choices": [
          { "id": "msg_42:q0:c0", "label": "Yes", "text": "Yes", "kind": "boolean", "source": "explicit" },
          { "id": "msg_42:q0:c1", "label": "No", "text": "No", "kind": "boolean", "source": "explicit" }
        ],
        "allowsFreeText": true,
        "allowsVoice": false,
        "multiSelect": false,
        "risk": "normal",
        "confidence": "high",
        "source": "explicit"
      }
    ]
  }
}
```

`data` is `null` when there is no pending question. A pending question exists
only when the provider itself exposes one: a running `question` tool call in
the transcript, or a provider-native question form in attention. The hub reads
those structured fields directly; assistant prose ending in a question is never
parsed into a prompt. A provider-native form includes its `attentionID` so the
phone can expose the formal form. The glass answer flow renders the provider's
choices and free-form/voice rows, and its answer is mapped onto the provider
form reply instead of queueing a text prompt. Multiple fields map to one
question each for the glass batch flow.

### Send

```http
POST /api/v1/sessions/desktop-opencode%3Ases_123/messages
Idempotency-Key: 01J...
Content-Type: application/json

{
  "text": "Yes",
  "answer": {
    "questionId": "msg_42:q0",
    "messageId": "msg_42",
    "revision": "msg_42:8f3c1a",
    "choiceId": "msg_42:q0:c0",
    "source": "boolean"
  }
}
```

The hub queues the prompt, returns `202 Accepted`, and emits message events. Provider send failures surface as `error` events and a session status update.

When the session has a pending provider-native question form, a send does not
use the provider prompt path: OpenCode queues a prompt sent while its form is
open while its form is open and leaves the form pending. The hub maps the
answer text (an option label or value when it matches, otherwise the text as the
free-form answer) to the form fields and submits the provider form reply action,
then returns the same `202` result. The send is never rejected with a form
conflict; a voice reply behaves like any other free-form answer. An explicit
`delivery: "queue"` keeps the provider prompt path.

`answer` is optional hub-only metadata. When present, the hub compares the
question ID, message ID, and revision with the current pending question. A
changed question returns `409 conflict` with
`details.reason = "question_changed"`; an already answered question returns
`question_resolved`. The metadata is stripped before the provider send.

An `Idempotency-Key` header is optional. The hub caches the `202` result for five
minutes and returns the same result for a retry with the same key. Retries must
reuse the key; a new answer draft gets a new key.

### Create

```http
POST /api/v1/sessions
Content-Type: application/json

{
  "providerID": "desktop-opencode",
  "title": "Investigate auth race",
  "directory": "/home/me/oktoso",
  "agent": "build",
  "model": "anthropic/claude-sonnet",
  "text": "Start by reading the auth middleware."
}
```

The hub creates the session first, then sends `text` as the first user message
through the session send path. It does not take an idempotency key: the session
is new, so there is nothing to deduplicate against. If that send fails, the
session still exists and the error carries `details.ref` so the caller can
recover it, with the provider's error code preserved. Omitting `text` leaves an
empty session.

### Attention

```http
GET /api/v1/attention
```

```json
{
  "data": [
    {
      "id": "desktop-opencode:permission:per_123",
      "sessionRef": "desktop-opencode:ses_123",
      "type": "permission",
      "priority": "blocking",
      "title": "Run shell command",
      "summary": "git push origin main",
      "createdAt": 1792900000000,
      "actions": [
        { "id": "approve_once", "label": "Allow once", "style": "primary" },
        { "id": "approve_always", "label": "Always allow", "style": "default" },
        { "id": "deny", "label": "Deny", "style": "danger" }
      ]
    }
  ]
}
```

### Events

```http
GET /api/v1/events?after=1042
Accept: text/event-stream
```

```text
id: 1043
event: message.updated
data: {"seq":1043,"type":"message.updated","sessionRef":"desktop-opencode:ses_123","data":{"message":{"id":"msg_2","sessionRef":"desktop-opencode:ses_123","role":"assistant","parts":[{"type":"text","text":"The race comes from"}],"createdAt":1792970020000,"streaming":true}}}
```

Message events carry a normalized message snapshot. Providers that only expose deltas are coalesced into snapshots before fan-out.

The buffer keeps a bounded number of events. Clients that fall behind fetch a session snapshot and resume from the latest `seq`.

### Errors

```json
{
  "error": {
    "code": "provider_offline",
    "message": "desktop-opencode is not reachable",
    "details": { "providerID": "desktop-opencode" }
  }
}
```

## 10. Attention model

Attention has four sources:

| Type | Source | Blocking | Actions |
|---|---|---|---|
| `permission` | OpenCode permission request | Yes | allow once, always, deny |
| `approval` | Hermes approval request | Yes | approve, deny, edit |
| `question` | OpenCode form, Hermes clarify | Yes | answer, open on web, cancel |
| `unread` | Session idle with new content since last view | No | mark read, open |
| `error` | Failed run or interrupted session | No | retry, open, dismiss |

Priority order: blocking, high, normal. Within a priority, newest first. The inbox groups by type and collapses sessions with multiple items.

The hub stores read markers and attention acknowledgements. Provider-native read state, such as OpenCode `time_viewed`, is updated when possible.

### Agent activity

Activity is a record, not a log line. One run produces one `RunTrace`
(`packages/hub/src/services/activity.ts`), and the trace is the only thing that
emits steps.

- Builders receive a `StepSink`. They call `begin`, `finish`, or `done`, and
  never hold the array. A new builder cannot forget the cap, and cannot emit
  after the run settles.
- A step is `{ id, kind, label, status, at, durationMs, detail?, title?,
  metrics?, parentId? }`. `metrics` is structured facts for the tile and the
  detail panel; prose never carries numbers a renderer has to parse.
- Status is `running`, `ok`, `error`, or `cancelled`. A stopped run closes its
  in-flight steps as `cancelled`, not `error`.
- The live SSE stream is unbounded. The persisted turn is capped at
  `MAX_ASSISTANT_ACTIVITY_STEPS` (40) by folding the newest steps into one
  summary item, because `zAssistantTurn` re-validates on every store write and
  a tool loop will exceed the cap.
- `parentId` groups a step under another, so a tool call can belong to the
  model turn that produced it. The renderer flattens groups one level and
  promotes an orphan rather than dropping it.

**Session scope reads through tools.** The transcript is not pasted into the
prompt. The opening message carries the facts, the attention list, the
failures/work digest, and a one-line index of recent calls; the turns themselves
are behind four read-only tools:

| Tool | Returns |
|---|---|
| `search_transcript` | Matching turn numbers with a snippet |
| `read_turns` | Full numbered turns (prose, reasoning, tool input/output) |
| `list_tool_calls` | Turn, call index, name, status, short input, failure count |
| `read_tool_output` | One call's recorded output |

The loop is bounded: four rounds, three calls per round, 6 KB per result,
24 KB of results per run, and a final round with the tools removed plus an
instruction to answer. Every call is a `tool` activity step, and the turns it
returned feed the evidence line (`Read 3 turns · 5 tool calls`). Nothing is
re-read: a turn counts once.

Project and global threads use the same loop over many sessions. The tools take
a session ref and are limited to the sessions in that thread's scope:

| Tool | Returns |
|---|---|
| `list_sessions` | title, ref, project, status, last activity (filters: query/status/project) |
| `search_transcript` | one cross-session hit per session, paged by `offset`, optionally narrowed by ref |
| `read_session_turns` | one session's numbered turns |
| `list_tool_calls` | one session's call index and failure count |
| `read_tool_output` | one call's output |

Cross-session search is not cut at the first index page. `search_transcript`
asks the index for a pool of up to 200 sessions, merges the index hits with
metadata matches, and orders them by score, title hit, recency, and ref so the
order is total. It returns 10 rows by default (20 maximum) and accepts
`offset`. The first line states the evidence: `matches 1–10 of 14; more
available — call again with offset 10`, then `matches 11–14 of 14; no more
results` on the next page. The opening SEARCH block lists five hits and its
heading says `showing 5 of 14 matches — more available`, so a partial list is
never presented as complete. A session ranked outside the first page is a
known gap the model can page, not a false absence.

A run reads at most three distinct sessions, and a ref outside the scope is
refused rather than fetched. The per-call and per-run character budgets are
unchanged; paging only changes which rows a call returns, never how much of a
row is kept. The resolved-session tails in the opening use the same part
renderer as the session scope, so reasoning and tool output are present there
too.

The transcript is loaded page by page (the provider caps a page at 200
messages) up to 2,000 messages, 32 MB, or 5 seconds, whichever comes first.
Turns are numbered 1..N from the oldest loaded message. When the window does
not reach the session start, older turns are 0, -1, -2, ..., and prepending an
older page lowers the window's origin instead of renumbering a turn the model
already cited.

An older range or a search the window cannot reach pages back on demand from
the stored cursor. The initial load stays as it was; the run's deep budget is
10 more pages (2,000 messages), 32 MB, and 5 seconds of paging time, and it is
spent only when a tool asks. `read_turns`, `read_tool_output`, and the session
`search_transcript` use it; a search pages older turns when the loaded window
cannot fill the requested page. Every result names the boundary: `whole
session, turns -341..2,000 (session start reached)` or `turns -1,999..2,000
(read back 2,000 older turns); older turns not loaded (back-page budget
reached)`. A search says whether it covered the whole session or only the
newest window. The prompt repeats that an unsearched or unloaded range is a
gap, never a false absence. The cross-session tools load a touched session the
same way, cached for the run, and share the run's deep budget.

The web has one renderer, `ActivityTiles`, and two adapters in
`apps/web/src/app/activity-model.ts`:

| Source | Adapter | Detail panel |
|---|---|---|
| Chat message parts | `itemsFromChatSteps` | Preview, diff, prev/next |
| Assistant hub steps | `itemsFromAssistantSteps` | Recorded metrics |

Both resolve to `ActivityItem`. The chat can show more because provider parts
carry more; the dock shows what the hub actually recorded. The grid, counts,
status rules, keyboard model, and disclosure position are shared, which is what
keeps the two from drifting again.

## 11. Persistence

Use SQLite when Node's `node:sqlite` is available. Fall back to a JSON file for small deployments. The schema is small:

- `providers`: config is loaded from the hub config file, not stored in the database.
  The authenticated owner/session UI writes additions and edits back to that
  file and hot-loads the adapter; credentials are write-only in API responses.
- `read_markers`: session ref, last viewed event or timestamp, updatedAt.
- `session_archives`: session ref and archivedAt. Hub-owned and reversible; it hides the session from lists, attention, shells, and search without touching the provider. Archive/unarchive and delete publish `session.updated`/`session.deleted`, the record is pruned when the provider stops reporting the session, and clearing local data restores every archived session.
- `drafts`: session ref, client device ID, text, updatedAt.
- `attention_state`: attention ID, acknowledgedAt, the acknowledged revision, session ref, snoozedUntil. Hub-owned error/unread ids are stable across revisions; an error acknowledgement lasts while the status is `error`, an unread one until a newer revision, and both are pruned when the condition clears or the session disappears.
- `devices`: optional client device records for sync.
- `event_cursor`: optional per-client cursor.

### Session files and media

The provider owns the filesystem; the hub proxies its file API. Session files
are jailed to the session directory and typed by a safelist, so a provider
cannot make the hub serve an arbitrary MIME type.

- Documents and images keep a **20 MB** proxy cap.
- Audio and video get a **1 GB** cap, because a normal 1080p clip is larger
  than an attachment.
- The provider body is streamed, not buffered, and a single `bytes=` range is
  forwarded upstream: a seek asks the provider for that slice instead of
  re-reading the clip. A provider that answers `206` is relayed with its own
  `Content-Range`; one that ignores the range is sliced on the fly; one that
  declares no size is served whole, because a `206` needs a total. The cap is
  checked against the whole resource, not the slice, and a stalled body is
  dropped after ten minutes. A provider without a streaming path falls back to
  a buffered read and a local slice.
- A message `file` part with audio or video MIME renders a player inline, and
  Markdown `<video>`/`<audio>`/`<source>` URLs are resolved through the same
  session-resource pass as `<img>`.
- Media elements cannot send the bearer token, so a session path is exchanged
  for a short-lived, path-scoped preview ticket (the same mechanism HTML
  previews use). The ticket route serves bytes with ranges, and the preview
  sheet uses it for video/audio instead of downloading a blob. A transcript
  file part that maps back to a session path does the same, so the browser
  streams a 100 MB clip and seeks with `Range`; a provider file with no session
  path keeps the authenticated blob. The ticket lasts ten minutes, so the
  player renews it on an element error and resumes where it stopped.

Provider history stays in the provider. The hub caches recent session pages and message pages in memory with a short TTL. The cache is not authoritative.

## 12. Auth and security

Provider API keys for the assistant, reply, and transcription endpoints are
sealed in `state.json` with AES-256-GCM; the wrapping key is derived from the
owner token, so a copied state file alone is useless. Rotating the token makes
those keys undecryptable and they must be re-entered. This is not a defence
against a host compromise: the same operator can read the config file and
derive the key.

The hub has one owner credential and any number of paired device sessions.

### Pairing and sessions

1. On the first start that creates the config, the TUI starts listening and opens a setup panel with the owner token shown once. Pressing `p` issues the first pairing code. In plain and non-TTY modes the hub prints a first-run pairing link instead.
2. In a foreground terminal, `p` and Enter issue a fresh link at any time without stopping the server. Later starts show a one-line reminder. Background and service deployments run the pair command instead.
3. The CLI reads only the host, port, and owner token from the config, authenticates with the owner token, and calls `POST /api/v1/auth/pair`. Provider secrets are not required.
4. The hub returns a 128-bit URL-safe code. It is single-use, expires in five minutes, lives in an in-memory cache capped at 1000 live codes, and is lost on restart.
5. `GET /pair/<code>` serves a confirmation page and does not consume the code. Link previews and chat unfurlers can fetch it safely. If the browser already holds a valid session cookie, the page offers “Open Oktoso” and “Pair again.”
6. `POST /pair/<code>` consumes the code, sets an `HttpOnly; SameSite=Lax` session cookie, and returns `303 /`. Machine clients use `POST /api/v1/auth/connect` with a JSON `{ "code": ... }` body and receive `{ token, expiresAt }`. An expired, reused, or restart-invalidated page tells the operator to press `p` in the hub terminal; if the browser already holds a valid session cookie, it redirects to `/`.
7. A session token is `<expiry>.<HMAC-SHA256(key, expiry)>`, where `key = HMAC-SHA256(ownerToken, "oktoso-session-v1")`. It lasts 30 days, is stateless, and is verified in constant time.
8. A cookie-authenticated session refreshes to a fresh 30-day token when it is within seven days of expiry. The middleware rotates the cookie transparently. Bearer clients call `POST /api/v1/auth/refresh`. Old stateless tokens remain valid until their original expiry.
9. The cookie is named `oktoso_session_<port>` when the Host includes a port and `oktoso_session` otherwise. It uses `Path=/` and sets `Secure` when the request is HTTPS or `X-Forwarded-Proto: https`.
10. Rotating `HUB_TOKEN` invalidates every paired session. Per-device revocation requires stored device tokens, which is deferred to the Devices screen.

When stdout is a TTY and a LAN address exists, the terminal output includes a compact **Scan to pair** QR encoding the LAN `/pair/<code>` link. On supported secure-context browsers, the login screen offers a camera scanner using the Barcode Detection API; otherwise the phone camera app is the fallback.

Sessions have no server-side identity. A continuously used cookie can keep refreshing, and there is no per-device revoke or absolute refresh cap. Rotating `HUB_TOKEN` remains the global revocation mechanism.

The owner token remains the recovery and administration credential. Only the owner token can mint pairing codes. A paired session cannot create another pairing code.

Clients may send a session token as a Bearer header or rely on the cookie. Browser and first-party wearable clients use the cookie and never put the token in JavaScript-readable storage. Cross-origin or packaged clients keep the Bearer fallback.

Cookie-authenticated mutations must come from the hub's own origin: the hub checks `Origin`, falling back to `Sec-Fetch-Site`. This is the CSRF boundary that bearer-only auth did not need.

The pairing confirmation POST is different: it is not cookie-authenticated and the single-use pairing code is the capability. Embedded webviews and QR handoffs may report a foreign or null `Origin`, so the POST logs an origin mismatch but still redeems the code. Viewing the pairing page remains side-effect free.

### Rules

- Provider credentials live in `hub.config.json` or environment variables referenced by the config.
- Config files with secrets must be `0600`.
- The hub binds `127.0.0.1` by default. The operator sets `0.0.0.0` or a VPN address when needed.
- CORS is configurable. The default for a local-only hub is the web client origin. Credentialed CORS uses an explicit origin list, never `*`.
- The hub does not terminate TLS. Use WireGuard, Tailscale Serve, Caddy, nginx, or another proxy.
- The hub does not expose provider credentials to clients.
- Logs redact tokens, passwords, cookies, pairing codes, message bodies, and file contents.
- Approval actions require an authenticated hub request. There is no auto-approve path.
- Rate-limit provider health checks and retries.

### 12.1 Terminal interface

The foreground CLI is a dashboard, not a log stream:

- Header: bind URL, uptime, storage; status: providers, sessions, attention, SSE, event/request/error counts.
- Activity feed: selected domain events and warnings; raw request logs stay out.
- `p` opens a pairing modal with the primary LAN link, QR, and expiry time. `c` copies the link, `t` copies the code only, `o` opens, `p` regenerates, `esc` closes. The panel does not repaint on a timer, so terminal selection survives. After a device pairs, it returns to the dashboard after five seconds.
- On the dashboard and in `?` help, `c` copies the equivalent `npx @amoshydra/oktoso pair` command line (with `--config`/`--url` when non-default); help shows the command so it can be pasted into another terminal. In first-run setup `c` still copies the owner token.
- `l` toggles a bounded in-memory logs view; `j`/`k` scroll. `r` re-checks providers. `o` opens the web UI. `?` shows keys. `Ctrl+C` quits.
- First run opens a setup panel with the owner token once; `p` moves to pairing.
- The TUI uses a small custom ANSI renderer with alternate screen, raw key input, resize handling, and clean terminal restoration. It is not React/Ink and adds no native modules.
- `--plain` keeps the scrollback-friendly output: human output on stdout, JSON logs on stderr.
- `--log-json` writes JSON logs to stdout and disables the TUI for service managers.
- A non-TTY process never starts the TUI. Pairing for a service uses `oktoso pair` from any terminal, which calls the running hub over HTTP. In a foreground TTY (without `--plain`, `--log-json`, or `HUB_TUI=0`) the `pair` command uses the same pairing TUI with `c` link, `t` code, `p` new, `o` open, and `esc`/`Ctrl+C` quit; its initial fetch still errors before drawing when the hub is unreachable.
- A second start against a live hub probes `/api/v1/health` before opening state or the TUI. It prints a status card (version, pid, uptime, web URL, pair/status/stop hints) and exits successfully. `status` performs the same probe; `pair` connects to the running hub; `--host` and `--port` override the bind target. If another process owns the port, the command reports it and suggests another port instead of throwing `EADDRINUSE`. A second instance needs separate state and log directories.

Structured logs in TUI mode go to the platform log directory:

- Linux/Termux: `$XDG_STATE_HOME/oktoso/logs/hub.log` (usually `~/.local/state/oktoso/logs/`)
- macOS: `~/Library/Logs/Oktoso/hub.log`
- Windows: `%LOCALAPPDATA%\Oktoso\Logs\hub.log`

Only `hub.log` (current run) and `hub.log.prev` (previous run) are kept. A run rotates at 25 MiB, replacing the previous file when it is long enough. `HUB_LOG_DIR`, `HUB_LOG_MAX_BYTES`, `--log-file`, `--log-dir`, and `--no-log-file` override the defaults. Files use `0600`; directories use `0700`. Info and above are persisted by default; `--verbose` adds debug.

## 13. Deployment and portability

The hub is a single Node process:

```sh
node dist/hub.js --config ./hub.config.json
```

Supported targets:

- Termux on Android
- Linux, including Raspberry Pi
- macOS
- Docker
- A VPS

No native modules. Bundle to `dist/hub.js` on a build machine and copy it to the target. The target needs Node 24+ only.

Termux notes:

- Install Node with `pkg install nodejs-lts`.
- Use `termux-wake-lock` and `termux-services` or `tmux`.
- Use `Termux:Boot` to start after reboot.
- Android may still kill the process. The hub re-fetches provider state on restart.
- The hub does not need a database server.

Configuration:

```json
{
  "host": "127.0.0.1",
  "port": 8787,
  "token": "hub-owner-token",
  "cors": ["http://localhost:5175"],
  "providers": [
    {
      "id": "desktop-opencode",
      "type": "opencode",
      "baseUrl": "http://192.0.2.2:4096",
      "password": "${OPENCODE_PASSWORD}"
    },
    {
      "id": "openwebui",
      "type": "openwebui",
      "baseUrl": "https://openwebui.example",
      "apiKey": "${OPENWEBUI_API_KEY}"
    }
  ]
}
```

Environment substitution keeps secrets out of the file. The operator manages WireGuard, DNS, TLS, and reachability.

The file is created at the platform config path (`$XDG_CONFIG_HOME/oktoso/hub.config.json`, `~/Library/Application Support/Oktoso/hub.config.json`, `%LOCALAPPDATA%\Oktoso\hub.config.json`) with mode `0600`, not in the working directory. `--config` and `HUB_CONFIG` override the path, and a legacy `./hub.config.json` is used only when the platform config is absent. The hub refuses to start when the file is accessible to another account.

## 14. Performance

The old `er-hello` bridge had clear bottlenecks:

- `execSync` SQLite queries blocked the Node event loop.
- Full message history was fetched every two seconds.
- Glasses screens were rebuilt in full on every update.

The new hub avoids those:

- Use HTTP APIs, not a local SQLite CLI.
- Paginate messages and cache recent pages.
- Use SSE for live updates, with a snapshot on reconnect.
- Debounce provider event bursts before fan-out.
- Keep provider calls concurrent with bounded parallelism.
- Serve small JSON payloads.
- Let clients render incrementally. The glasses client uses partial text updates, not full page rebuilds.

Targets for the first release:

- Session list responds in under 300 ms on a LAN with warm cache.
- First message page responds in under 500 ms.
- SSE event latency under 200 ms on a LAN.
- Hub memory under 150 MB with three providers and ten clients.

Measure before optimizing. A Rust rewrite does not fix a blocking query or a full-page render.

## 15. Rust port path

The API contract is the boundary. Clients speak JSON over HTTP and SSE, so a Rust server can replace the TypeScript server without client changes.

Port these modules:

- Provider adapters (OpenCode, Open WebUI, Hermes)
- Domain models and normalization
- HTTP server, SSE, auth, CORS
- Session cache and attention engine
- Persistence

Keep these modules:

- Web client
- Glasses client
- VR client
- Client SDK, if the API contract stays stable

Design rules that make the port cheap:

- Define the API in OpenAPI or JSON Schema, not in TypeScript alone.
- Keep provider adapters behind the `ProviderAdapter` interface.
- Keep domain logic independent of Hono or `node:http`.
- Use plain JSON values. No `Date`, `Map`, `Set`, or class instances in responses.
- Use a standard SQLite schema or JSON storage.
- Add black-box contract tests that run against either server.
- Keep the web app static and server-agnostic.

Estimate: a 2k to 4k line TypeScript hub becomes a 3k to 6k line Rust hub. The work is weeks, not months, and the clients do not change.

## 16. Risks and open questions

- **Hermes existing sessions:** the API server refuses to bind sessions owned by other surfaces. The TUI gateway is required for those. Validate against the operator's Hermes version.
- **Open WebUI branches:** the message tree must map to a canonical linear view without losing branch metadata. Validate against the operator's instance.
- **Open WebUI streaming:** stateless completion plus hub-side persistence is the first approach. Socket.IO integration is later.
- **Provider rate limits:** polling and health checks need backoff.
- **Token storage:** the owner token comes from an environment variable or a config file with `0600`. Paired sessions are stateless and expire after 30 days; per-device revocation is later. A keyring is later.
- **Multi-user:** the first release has one owner token plus paired device sessions. Per-user identity and leases are later.
- **Attachments:** later. The canonical message model reserves a file part.
- **Search:** the hub searches its local index through `/api/v1/search` and
  ranks sessions and messages. With transcript caching enabled, a bounded
  background backfill also indexes recent listed sessions text-only, without
  storing their full transcripts or indexing reasoning and tool payloads.
  Message scope can opt into a bounded on-demand deep scan of recent sessions
  through providers without persisting them, returning a partial-coverage
  marker. One cursor-less page (limit up to 200) avoids an unstable offset over
  live-scored rows.
- **Android process death:** the hub must recover from restarts and provider disconnects.
- **Glasses/VR:** clients share the API, but their input models differ. Design them after the web client works.

## 17. Architecture decisions

| ID | Decision | Reason |
|---|---|---|
| ADR-001 | Hub-first, thin clients | One place for credentials, normalization, attention, and sync |
| ADR-002 | REST + SSE, no ACP requirement | OpenCode, Open WebUI, and Hermes expose HTTP APIs |
| ADR-003 | Provider APIs are canonical | Avoids stale copies and provider-specific storage coupling |
| ADR-004 | TypeScript/Node first | Fast iteration, shared types with web/glasses/VR clients, easy Termux install |
| ADR-005 | No networking logic in the hub | Operators manage WireGuard, TLS, DNS, and reachability |
| ADR-006 | Attention as a first-class object | Approvals and questions are the reason to open the hub |
| ADR-007 | Plain JSON contract | Keeps a Rust port and other clients possible |
| ADR-008 | SQLite or JSON persistence | Portable, no database server, no native modules |
| ADR-009 | No local ACP or agent processes | The hub aggregates HTTP APIs; agents stay on their hosts |
| ADR-010 | Web client is the reference client | Proves the API is medium-agnostic before glasses/VR work |
| ADR-011 | Owner token plus stateless paired sessions | Five-minute pairing links avoid copying the owner token; HMAC sessions add no server state; rotating the owner token revokes all |
| ADR-012 | Chat interactions are hub contracts, not client features | Branching, attachments, dictation, and action capabilities need provider-neutral contracts; see [`interaction-contract.md`](interaction-contract.md) |
