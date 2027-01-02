# Chat interaction contract

Status: accepted and implemented through sending states, edit-and-fork, and
Open WebUI in-chat editing. This is the contract for chat actions that are not
part of the provider transcript model.

- Date: 2026-11-02
- Design version: `design-v1.85`
- Implemented: copy, dictation, optimistic send with failed-send retry, OpenCode
  and Open WebUI attachments, Open WebUI in-chat branch switching and
  retry-as-a-sibling, OpenCode session forks, OpenCode edit-and-fork, Open WebUI
  user-sibling editing, and OpenCode last-turn undo/redo with opt-in file
  restore.
- Deferred: Open WebUI undo (0.13.0 cannot persist a non-leaf `currentId`) and
  a full session-family tree UI.
- Related: [`design.md`](design.md), [`ui-ia.md`](ui-ia.md),
  [`visual-audit.md`](visual-audit.md)
- Spike evidence: the isolated `spike/assistant-ui` branch (not merged)

## 1. Purpose

Oktoso should support branching, attachments, dictation, action bars, and
generic chat primitives without becoming an Open WebUI clone. The hub stays the
source of truth; clients stay provider-neutral.

This contract separates three things that are easy to conflate:

1. **What the provider actually supports.** Declared as capabilities and
   normalized by the hub.
2. **What the hub can promise across providers.** Uploads, transcription,
   read state, and a canonical branch model.
3. **What the client renders.** The web client only renders the contract; it
   does not reach into a provider API or invent provider-specific behavior.

The implementation is split into capability-gated slices. The transcript copy
action and hub-backed dictation shipped first. OpenCode and Open WebUI
attachments, Open WebUI in-chat branch switching and user-sibling editing,
OpenCode session forks, optimistic send, failed-send retry, and OpenCode
edit-and-fork follow the same contract. Last-turn undo/redo follows it too: the
hub exposes the staged boundary and never lets a client reach the provider's
revert or branch API directly. Session file reading follows it too: the
transcript renders a written file and the provider resolves the path.

## 2. Non-goals

- Mirroring Open WebUI's screen structure, settings, or admin surface.
- Using `@assistant-ui/react-opencode` or any client that bypasses the hub.
- Running an agent or STT model inside the hub.
- Storing audio, attachments, or provider secrets in the browser.
- Presenting an OpenCode session fork as an in-chat sibling branch.
- Auto-sending dictated text. Dictation is an input method, not a send action.

## 3. Canonical concepts

### Turn, message, and activity

A **turn** starts at a user message and ends at the next user message. A turn
can contain several assistant messages because providers stream reasoning and
tool calls as separate records.

**Activity** is the reasoning/tool portion of a turn. The transcript renders one
collapsed activity block per turn when possible. The block is structural; it is
not a provider message.

### Branch

A **branch** is a set of alternative continuations. The contract distinguishes:

| Kind | Meaning | Example |
|---|---|---|
| `in-chat-siblings` | Alternative replies under one message inside a session | Open WebUI |
| `session-fork` | A new session created at a message boundary | OpenCode |
| `none` | The provider does not expose alternatives | Hermes, current normalized transcripts |

A client must never render a `session-fork` as an in-chat sibling. The hub will
expose the kind and the parent/child references; the picker renders only for
`in-chat-siblings`.

Branch operations are capability-gated:

- `branch.read`: list siblings and the active head.
- `branch.switch`: select a sibling and receive the new visible path.
- `branch.retry`: create a new sibling from a parent, not overwrite the answer.
- `branch.edit`: create a new user sibling from an edited message.

### Attachment

An attachment has an explicit lifecycle:

```text
selected -> uploading -> ready -> sending -> sent
                    \-> failed
```

- The hub owns upload storage and provider forwarding.
- The browser never receives a provider credential.
- The hub enforces size, type, count, and same-origin rules.
- The provider capability `attach` decides whether the composer exposes the
  upload control. The `attachments` capability still renders files that already
  exist in the transcript when sending is unavailable.
- OpenCode receives the file bytes inline. Open WebUI uploads each file to
  `POST /api/v1/files/`, then references `{ type: "file", id }` on the user
  message and the completion request. The hub still owns the original bytes.
- Open WebUI folders map to the session `project` label. Nested folders render
  as `Parent / Child`, so the session list, search, details, and chat header
  show the folder path without a new API field.

### Session file

A written file is not a new resource type; it is the provider's own file, read
through the hub.

- The provider capability `files` decides whether a file mention or a written
  file opens the preview. Providers without it still show the transcript body.
- The browser never builds a provider filesystem URL and never holds a provider
  credential. It asks the hub with a provider-relative path.
- The hub jails the path to the session directory, applies the response policy,
  and returns `400`, `404`, or `501` for a bad path, a missing file, or an
  unsupported provider.
- The transcript body is the snapshot the tool reported. The preview reads the
  live file, so an edit after the turn is not hidden.

### Agent activity

Activity is derived from the transcript, not a new endpoint.

- Tool parts carry `metadata` (exit code, signal, match counts, patch stats,
  subagent session id and status) and `startedAt`/`completedAt`. The web client
  turns those into one abbreviated metric per tile; the exact value stays in
  the tooltip and the step panel.
- Reasoning parts become steps with a character count; their body renders as
  sanitized Markdown, images included.
- `compaction` is a message part: `reason`, `status`, `summary`, and optional
  model, cost, and token usage. It renders as a transcript divider with an
  inline summary, never as a tile.
- A `subagent` tool part may carry a child session id. The step panel links to
  it through the existing session route; the tile only says `launched`.
- The block is collapsed by default. Expanding it is a local disclosure; the
  transcript suspends its bottom pin while a step panel is open.

### Question choice fields

- A provider `select` field maps to an ordered option list. Each option keeps
  its `label`, `value`, and optional `description`.
- `custom: true` means the provider accepts a free-form answer in addition to
  the options. The web renders a final `Type your own answer…` radio with a
  text input; the submitted field value is the typed text, not the sentinel.
- OpenCode forms default every visible field to `required: true` unless the
  provider explicitly sends `false`. Submit is disabled until each required
  field has a value, including a non-empty custom answer.
- The field `description` is the question shown in the card. The card does not
  repeat the latest assistant question when a field description exists.

### Session list tree

- `parentRef` is the only grouping signal for the Sessions tree. A root has no
  `parentRef`; a child nests under the parent with the matching `ref`. A fork
  keeps its own root row and joins the family through `forkRef` in lineage.
- The Sessions list defaults to the tree. `All` shows roots with children
  collapsed behind a disclosure; `Root` is roots only and keeps the child
  count; `Subagents` is a flat child list.
- The disclosure is a separate control at the card's right edge, with
  `aria-expanded` and `aria-controls`. The card itself still opens the session.
- A parent is ordered by the newest update in its branch. A child whose parent
  is outside the loaded page is shown under `Subagents without a loaded
  parent`, never dropped.
- The chat sidebar uses the same tree inside its day groups and expands the
  active session's parent. No new API or route is required.

### Background work

- A provider `shell` message maps to a `shell` part: `id`, `command`, `status`,
  `background`, `exit`, `output`, and timings. It renders as a transcript row,
  not a tile.
- A subagent's liveness comes from its child session's current status. The
  launch tool's `metadata.status` is a launch-time snapshot and must not drive
  the tile or the live status line.
- Live work in the session chat is scoped to that session and appears as a
  persistent status line above the composer: a status dot, the selected
  command or subagent title, elapsed time, a `+N` count, and a chevron. It is
  absent when nothing runs and never moves the composer.
- Opening the line expands a compact panel inside the composer measure. It
  shows the full command with Copy, up to two serving links plus a
  `Serving · N links` dialog for the rest, a bounded output or task body, and
  Full output / Open chat / Stop / Next. The line stays below the panel.
- The shell body is capped at 170px desktop and 150px mobile and scrolls with
  a bottom fade. Long commands, task text, and URLs wrap; the links dialog
  lists every URL at full length so no link is assumed primary.
- The full-output dialog pins its header and Copy output footer and scrolls
  only the body. While the shell runs it tails new output every three seconds,
  starts at the latest line, and follows the bottom until the reader scrolls
  up. It resumes following when the reader returns to the bottom.
- The old transcript background row and the Details Background section are
  removed. Overview keeps the cross-agent Shells panel with Open session
  links; session chat lists only its own work, and Open chat opens a running
  subagent's child rather than listing peer sessions.
- Jump to latest is a floating pill at the transcript's bottom-right. It fades
  in only when the reader is away from the true bottom and never occupies
  layout. It has no background band or divider. It hides at the true bottom,
  so the newest message keeps its 8px inset above the frame; the last message's
  own bottom padding is removed. The
  transcript content fades at overflowing edges through a 24px mask; the panel
  frame stays crisp.

### Action

An action belongs to a message and is capability-gated:
| Action | Scope | Provider-neutral? |
|---|---|---|
| Copy | Any assistant message with text | Yes |
| Retry turn / Regenerate | Assistant reply with a regenerate path | No; needs provider support, always opens the retry review |
| Edit | User message with a fork or user-sibling path | No; OpenCode uses edit-and-fork, Open WebUI uses an in-chat user sibling |
| Feedback | Assistant reply | Provider-specific; opt-in |

Unavailable actions are hidden or disabled with a reason that is available to
screen readers, not only in a `title` attribute.

## 4. Activity grouping

The grouping rules are part of the transcript contract:

1. Adjacent activity-only assistant messages in a turn coalesce into one
   activity block.
2. A private activity preamble may fold into the following assistant reply when
   the activity node has exactly one assistant child.
3. An activity node with sibling children is a shared branch parent. It stays on
   its own row; folding it into one sibling would move the branch point.
4. A running turn shows the current activity block and a working state.
5. Pagination must not duplicate or lose activity. A page boundary may leave a
   trailing activity row when the next page starts a new turn; that is
   preferable to inventing a parent.
6. Copy acts on the text parts of the message, never on reasoning or tool
   payloads.

The current production transcript already groups activity-only messages. The
branch-aware fold is future work; it must not change the frozen visual grammar.

## 5. Dictation

### Decision

Dictation uses the hub's existing OpenAI-compatible transcription settings. The
browser records audio, sends it to the hub, and the hub forwards it to the
configured `/audio/transcriptions` endpoint.

This is deliberately not browser Web Speech:

- Web Speech sends audio to the browser vendor and is unavailable in some
  browsers.
- The operator already configures a self-hosted or private STT endpoint.
- The G2 voice path uses the same hub transcription contract with 16 kHz,
  signed 16-bit little-endian mono PCM wrapped as WAV.
- Provider keys stay on the hub.

### Flow

```text
composer mic
  -> getUserMedia({ audio: true })
  -> MediaRecorder
  -> stop
  -> POST /api/v1/transcribe (multipart audio)
  -> hub -> <transcription.baseUrl>/audio/transcriptions
  -> { text }
  -> append to the draft
```

The transcript is inserted into the current draft with a separating space. It
is never sent automatically.

### States

| State | Composer behavior |
|---|---|
| `idle` | Mic action is available when transcription is enabled and capture is supported |
| `starting` | Mic action disabled; status "Starting dictation" |
| `recording` | Mic action becomes "Stop"; status "Recording" with elapsed time |
| `transcribing` | Mic action disabled; status "Transcribing"; send disabled |
| `error` | Inline error with Dismiss; mic action retries |

The textarea stays editable while recording and transcribing. The transcript is
appended to the latest draft, not to a stale capture.

### Availability

Dictation is hidden when any of these is false:

- the hub reports `transcription.enabled`;
- `navigator.mediaDevices.getUserMedia` and `MediaRecorder` exist;
- the page is a secure context (HTTPS or localhost).

The hub does not terminate TLS. An operator serving the web client over plain
HTTP on a LAN cannot use browser microphone capture; this is a browser platform
constraint, not a product toggle. The Settings screen explains the requirement.

### Limits and privacy

- Maximum audio body: 25 MiB.
- Maximum recording: 120 seconds, auto-stopped by the client.
- Accepted types: WebM/Opus, Ogg/Opus, WAV, MP4/M4A, MPEG, FLAC.
- The hub does not persist audio. It streams the body to the configured
  endpoint and logs only metadata and errors.
- The hub enforces its own 25 MiB body limit; the global 1 MiB JSON limit does
  not apply to this route.
- `language` and `prompt` are optional API fields for future clients. The web
  client omits them in this slice.

## 6. Copy

- Available on completed assistant messages that contain at least one text
  part.
- Message text is Markdown, never HTML. Inline tags stay literal; block markup becomes an escaped tool-output block. Media tags render only through the session file route, without autoplay or remote auto-load. **View source** shows the raw message text per message and **View rendered** restores it.
- Copies the raw text parts joined by a blank line. Markdown fences are
  preserved; reasoning and tool payloads are excluded.
- The button is a quiet secondary action. It is 11px, uses the existing control
  radius, and gets a 44px target on mobile.
- Success shows "Copied" for two seconds and announces it with
  `role="status"`. Failure shows "Copy failed" and does not throw.
- Clipboard access falls back to a temporary textarea when the async Clipboard
  API is unavailable (for example on a non-secure origin).

## 7. API additions

### Implemented

`POST /api/v1/transcribe`

- Auth: owner or paired session, same as the rest of `/api/v1`.
- Body: `multipart/form-data`
  - `audio` (required, binary)
  - `language` (optional string)
  - `prompt` (optional string)
- Response: `{ "data": { "text": string, "model": string } }`
- Errors:
  - `400 invalid_request` — missing/empty/unsupported audio
  - `409 transcription_disabled` — transcription is turned off
  - `409 transcription_unavailable` — base URL or model is missing
  - `413 payload_too_large` — over 25 MiB
  - `502 transcription_failed` — upstream error or malformed response
  - `504 transcription_timeout` — upstream timeout

`POST /api/v1/attachments`

- Body: `multipart/form-data` with `file`.
- Response: `{ "data": { id, name, mimeType, size, createdAt } }`.
- Limit: 20 MiB, five files per message, images/PDF/JSON/text/Markdown/CSV.
- Files are staged under `<dataDir>/attachments`, expire after one hour, and
  are deleted after a successful send. `DELETE /api/v1/attachments/{id}`
  removes one immediately.
- `SendInput.attachments` carries the staged IDs. The hub reads the bytes,
  checks the provider's `attach` capability, and passes the files to the
  adapter. The HTTP contract never carries provider credentials or raw files
  back to the client.

`GET /api/v1/sessions/{ref}/branches`

- Returns the active path's in-chat branch points:
  `{ messageId, parentId, role, siblingIds, index, count }`.
- `POST /api/v1/sessions/{ref}/branches` with `{ siblingId }` switches the
  active sibling. Open WebUI moves `history.currentId` to the selected
  sibling's deepest descendant.

`GET /api/v1/sessions/{ref}/retry/preview?messageId=…`

- Read-only retry effect and preconditions shown before the owner confirms.
- Returns `{ preservesHistory, model?, blocked? }`: `true` when the previous
  answer stays reachable as a branch sibling (Open WebUI), `false` when the
  provider rewrites the turn (OpenCode). `blocked` carries a message and, for
  changed-file turns, the file list from the provider's read-only diff. The
  hub fills `model` from the session when the adapter leaves it implicit.
- Never stages a revert, creates a sibling, or starts a run.
- Providers without `retry` or `retryPreview` return a capability error.

`POST /api/v1/sessions/{ref}/retry`

- Body: `{ messageId }` of an assistant message.
- The web and G2 clients open a review before calling this route; the route
  itself only accepts the confirmed write.
- Open WebUI creates a new assistant sibling under the same user message,
  switches `history.currentId` to it, and runs the completion from the user
  prompt. The branch picker exposes the old and new answers.
- OpenCode stages a revert at the failed turn's user message, commits it, and
  replays the same text on the current model. It refuses a turn that changed
  files, a turn with attachments, or an older turn; those use Continue or Edit &
  fork instead. The filesystem restore comes from OpenCode's revert snapshot.
- Providers without `retry` return a capability error. The UI hides Retry turn
  and Regenerate; Continue and Edit & fork stay available.

`GET /api/v1/sessions/{ref}/history`

- Returns `{ mode, canUndo, canRedo, staged?, prompt? }` for the latest turn.
- `mode` is `revert` on OpenCode. `branch` stays reserved for a future native
  path; no provider uses it in v1.
- `staged` carries `{ messageId, files, filesRestored? }`. `files` is the
  turn's changed paths (`{ path, status, additions?, deletions? }`) from the
  provider's read-only diff. `filesRestored` is true once the provider applied
  them.
- `prompt` carries the undone turn's `{ text, attachments }` so the client can
  restore the composer draft.
- A provider without `undo` returns a capability error; the UI hides the control.
  Open WebUI advertises `undo: false`.

`POST /api/v1/sessions/{ref}/history/undo`

- Undoes the latest user turn. Conversation only: no file is written.
- OpenCode stages a revert with `files: false` at the user message, then reads
  `/api/session/{id}/diff?from={messageID}` to list the changed files. Sending a
  later prompt commits the stage; redo clears it.
- Returns the same shape as `GET history`. Refused while a turn is running and
  when there is no turn.

`POST /api/v1/sessions/{ref}/history/redo`

- Restores the turn hidden by the last undo.
- OpenCode clears the staged revert. Files return to how they were when the
  turn was undone, so edits made after the undo are overwritten.

`POST /api/v1/sessions/{ref}/history/restore-files`

- Opt-in file restore for a staged undo. The caller has already confirmed that
  current edits to the affected paths may be overwritten.
- OpenCode re-stages the same boundary with `files: true`; the response has
  `staged.filesRestored: true`. Redo then restores both conversation and files.
- Providers without `restoreFiles` return a capability error; the UI hides the
  action.

`POST /api/v1/sessions/{ref}/fork`

- Optional `{ before?: messageId }`.
- Creates a provider-native child session. OpenCode copies the projected
  history before the message and returns a `Session` with `forkRef`, not a
  `parentRef`; the provider keeps fork and subagent edges separate.
- The web details panel exposes `Fork session` and `Open parent`.

`GET /api/v1/sessions/{ref}/lineage`

- Walks `parentRef` (subagent) and `forkRef` (fork) edges to the root, then
  collects descendants from the hub's recent-session cache merged with a fresh
  page walk of the current session's provider.
- The page walk covers up to 20 pages (4,000 sessions), so a sibling fork
  older than the newest 200 cached rows still joins the family. `truncated` is
  true when the scan, ancestor depth, or node count cap stops the walk.

`GET /api/v1/sessions/{ref}/files/resolve?path=`

- Resolves a short relative file mention before the preview reads it. Exact
  recorded artifact paths and exact provider-relative paths win; a unique
  basename or trailing-path match resolves directly; multiple matches return
  sorted candidates with source (`artifact` or `search`) and operation metadata
  (`read`, `write`, `edit`), capped by `limit` (default 20, max 50, `truncated`
  when more exist). An optional `filter` applies a case-insensitive path
  substring before ranking/limit and supports narrowing truncated pickers.
  Provider search (`findFiles`, OpenCode `GET /api/fs/find` scoped by
  `location[directory]`) runs first with a short adapter cache and in-flight
  dedupe; recorded tool artifacts are fetched lazily only when the cache is cold
  and search is unavailable, empty, or ambiguous (30-second TTL, invalidated by
  tool-bearing transcript reads). Absolute mentions, traversal, NUL bytes, and
  overlong values return `not_found`; resolution does not trust them as paths.
  The browser caches resolved mentions for 30 seconds keyed by session directory
  and falls back to the raw relative path when resolution returns `not_found`.
  `/metrics` exposes resolution outcomes, provider search outcomes, and artifact
  cache misses.

`GET /api/v1/sessions/{ref}/files?path=`

- Reads a file the session may preview. The scope is the session directory,
  the project canonical directory, its sandboxes and saved worktrees, validated
  lineage roots, operator `files.previewRoots`, and exact write/edit/read tool
  artifact paths.
- A relative path is anchored to the session directory. An absolute path under
  a root is resolved against that root. An absolute path outside every root is
  accepted only when it exactly matches a recorded tool artifact; its parent
  directory becomes the provider location for that read. Anything else returns
  `400 invalid_request`. A missing file returns `404`; providers without `files`
  return `501 not_implemented`.
- Windows paths, NUL bytes, and paths over 1024 characters are rejected. A
  relative path that escapes the session directory is rejected.
- The provider resolves the path with its own credentials. OpenCode uses
  `GET /api/fs/read/{path}?location[directory]={root}`. The hub never reads the
  provider's disk and the browser never learns the provider address. A symlink
  under an allowed root resolves to its target; when OpenCode answers a
  root-scoped read with `404`, the adapter retries the same absolute path with
  `location[directory]=/` so a symlink whose target sits outside the project
  root still loads when the provider can read it. Paths outside all roots and
  artifacts still return `400`.
- Inline Markdown images, video, audio, and session-file links use the same
  `/files` and preview-ticket paths, not a direct provider URL. A path outside
  the roots/artifacts is never requested; the image keeps its missing
  placeholder and the link stays plain. A previewable session-file link opens
  the file preview sheet; a link without a preview kind downloads through the
  route. Previewable links and file mentions are real anchors whose `href` is
  the shell-free standalone resolver deep link (`/file?session=<ref>&path=<path>`).
  A plain click opens the preview in place; Ctrl/Alt/Shift-click, middle-click,
  or the browser context menu follows the href in a new tab or window with no
  app shell. That page shows the picker when the mention is unresolved, then
  redirects to the freshly minted `/preview/<ticket>/<file>` URL for the
  resolved file (ten-minute in-memory ticket). Picker candidates link directly
  to their resolved standalone resolver URL.
- The hub streams the provider body instead of buffering it, and forwards a
  single `bytes=` range. Seeking a video asks the provider for that slice
  rather than downloading the clip again. A provider that answers `206` is
  relayed with its own `Content-Range`; one that ignores the range is sliced on
  the fly, and one that declares no size is served whole. The cap is checked
  against the whole resource (1 GB for media, 20 MB otherwise), not against
  the slice, and a body that stalls is dropped after ten minutes.
- Images, text (Markdown, plain text, JSON, HTML), and media (MP4, WebM, MOV,
  MP3, WAV, OGG, M4A, FLAC) are served inline with a sandbox CSP. Unknown types
  fall back to `application/octet-stream` and download.
- The transcript renders by content type, with the extension as fallback: source
  for text, Markdown as a document, images inline, video and audio with native
  controls, HTML in a frame with `sandbox=""`, and PDF in a frame.
- The transcript uses this for the file preview: a mention in message prose, a
  previewable session-file link, and the file name on a written-file card. A
  session-file link without a preview kind still downloads through the
  validated route.

`GET /api/v1/sessions/{ref}/files/roots`

- Returns the provider-side roots used by the file route. It is derived from
  provider metadata and the host-only config, not client input.
- OpenCode maps the session `projectID` to `/api/project` and
  `/api/worktree?projectID=`, so project worktrees (including those under the
  OpenCode data directory) are included automatically.
- Lineage sessions contribute their own validated project roots.
- `files.previewRoots` in the hub config adds explicit scratch roots such as
  `/tmp/opencode`. It has no settings API; message prose never creates a root.

`GET /api/v1/sessions?q=`

- With `q`, the hub queries enabled providers in parallel, merges provider
  matches with recent-cache matches, applies the `provider`, `status`, and
  `root` filters, and returns one page.
- Without `q`, the endpoint serves the recent-session cache.
- Provider cursors are opaque and are not merged, so cross-provider search does
  not paginate yet.
- A provider that fails during a search is reported in `warnings`; the other
  providers' results are still returned, and the Search screen names the
  provider whose results may be missing.
- Message-content search remains provider-specific and is not guaranteed.

The existing `GET/PUT /api/v1/settings/assistant` remains the configuration
surface. `reply` is the web reply config; optional `g2Reply` overrides it for
Even G2, and `g2Reply: null` clears the split. The model discovery route accepts
`reply` (web), `reply-g2`, and `transcription`. The Even G2 profile can write
only its own override through `PUT /api/v1/settings/assistant/reply-g2`
(requires the `reply` scope); every other settings write still requires
`settings.write`.

Assistant retrieval (internal to the hub; no public route)

- Project and global threads search with `search_transcript`, which pages the
  session index by `offset` (10 rows by default, 20 maximum) and states
  `matches 11–14 of 14; no more results` or `matches 1–10 of 14; more available
  — call again with offset 10` before the rows.
- The opening SEARCH block lists five hits and its heading says
  `showing 5 of 14 matches — more available`, so a truncated list is never
  rendered as complete.
- Paging does not change the retrieval budgets: 6 KB per result and 24 KB per
  run still bound the conversation, and a run still touches at most three
  distinct sessions.
- A session transcript starts as the newest 2,000 messages (10 pages, 32 MB,
  5 s). A turn or search older than that pages back from the provider cursor
  on demand under the run's deep budget: 10 more pages (2,000 messages),
  32 MB, and 5 s of paging time. Turn numbers stay stable — 1..N from the
  oldest loaded, then 0, -1, ... for older turns — so a turn cited earlier
  keeps its number.
- The boundary is explicit in the tool result and the activity detail: a read
  says `whole session, turns -341..2,000 (session start reached)` or
  `turns -1,999..2,000 (read back 2,000 older turns); older turns not loaded
  (back-page budget reached)`. A search says whether it covered the whole
  session or only the newest window. An unsearched or unloaded range is never
  reported as an absence.

### Later slices

- A session-family tree UI beyond the parent link.
- Attachment forwarding for provider-native file stores that require a
  pre-upload step.

## 8. Accessibility and responsive rules

- Every action has a text or `aria-label` name.
- Copy success, dictation state, attachment failures, and branch errors are
  announced.
- A status is never color-only.
- The mic action, attachment remove control, and branch arrows are 44px on
  mobile; the copy action is 44px on mobile.
- The dictation status row remains visible below 760px, where the composer hint
  is hidden.
- The composer textarea remains 16px on mobile.
- Attachment chips wrap and truncate long names; branch pickers stay on one
  line.
- The existing 2px accent focus outline applies to the new controls.
- No new color, type, spacing, or radius token is introduced.

## 9. Delivery

1. **Done:** interaction contract, copy action, hub transcription route, web
   dictation.
2. **Done:** hub upload route, limits, OpenCode send mapping, composer chips,
   transcript rendering.
3. **Done:** Open WebUI in-chat siblings and OpenCode session forks.
4. **Done:** optimistic send, failed-send retry, and OpenCode edit-and-fork.
5. **Done:** readable file preview for write tools and session file reads.
6. **Done:** true in-chat editing for Open WebUI as a user sibling.
7. **Deferred:** the full session-family tree.
8. **Production migration:** only after grouping and the frozen design hold
   against live provider data.

## 10. Acceptance criteria

**Copy and dictation**

- Copy appears on completed assistant messages with text and copies the raw
  text parts.
- Copy success and failure are announced and do not throw.
- Dictation is hidden when transcription is disabled or unsupported.
- Recording, stopping, transcribing, appending, retrying, and dismissing errors
  work end to end.
- Audio never reaches the browser's provider credentials.
- The hub rejects disabled, unconfigured, oversized, unsupported, failed, and
  timed-out transcriptions with the documented errors.
- The 1 MiB JSON limit does not block the 25 MiB audio route.
- The web client remains usable without microphone support.

**Attachments**

- Uploading a file stages it, renders a chip, and supports removal.
- Sending with text and sending attachment-only both work where `attach` is
  true.
- The provider receives the file bytes and the transcript normalizes the file
  part.
- A provider with `attach: false` rejects attachments with a capability error.
- Staged files are deleted after a successful send and expire after an hour.

**Branching**

- Open WebUI branch points show the active sibling index and count under the
  active assistant message.- Switching a branch replaces the visible path and updates the picker.
- Retry/Regenerate opens an inline review showing the prompt, model picker,
  history effect, and any blocking files before the write. Confirming Open
  WebUI retry creates a new assistant sibling, keeps the old answer reachable,
  and updates the picker count; OpenCode confirms a rewrite in the danger tone.
- OpenCode `Fork session` creates a child session and opens it; the child links
  back to the parent.
- A provider without branch/fork/retry support hides or rejects the action.

**Sending states and editing**

- The optimistic user message appears before the POST settles.
- A failed send shows Retry and Discard; Retry uses the same idempotency key.
- An assistant error card shows the provider message and **Retry turn** /
  **Continue** when the provider supports them. Retry turn opens the review
  first; confirming reuses the failed turn's user message on the chosen model.
  Continue appends a new turn and keeps partial work. The card does not add its
  own advice; the provider message carries the reset time.
- A successful send shows one user message after reconciliation.
- Edit & fork opens the new session with the edited text in the draft and does
  not present the fork as an in-chat branch.

**Design**

- Dark/light, 1440/1024/390/320, and the existing screens still pass.
- No horizontal overflow at 390 or 320.

## 11. Sending states and message editing

### Delivery while running

- OpenCode's prompt API accepts `delivery: "steer" | "queue"`. Steer is the
  default: it lands at the next safe step boundary, lets running tools finish,
  and is kept in the transcript. Queue waits for an idle boundary and is not in
  the provider transcript until delivered.
- While a steered prompt is still pending in the provider inbox, the transcript
  renders it as its user row, keyed by the provider message id, with the
  status line `Steer pending. Waits for the current step to finish.`. The local
  optimistic row switches to the same pending status after the POST is
  accepted (when the provider admits a steer request) and only becomes a
  normal sent row when the provider transcript echoes it and reconciliation
  replaces the optimistic copy; reloads and other clients keep seeing the
  pending row from the inbox, and delivery replaces the same provider message
  id without duplication. Inbox polling continues while pending steered rows
  exist even if the cached session status is not running. Promoting a queued
  item with Send now shows the same pending state.
- OpenCode advertises both `steer` and `queue`. Send always means steer while a
  steer-capable turn runs; the buttons carry the state and no shortcut hint is
  printed. Queue is a separate quiet action beside Send: it applies to the
  current draft and never changes what Send does, so there is no mode to
  remember.
- The hub passes `delivery` through to the provider. `SendResult.delivery`
  reports the admitted mode.
- Queued sends are not optimistic transcript rows. They render in a one-line
  composer summary (`Queued · N · first message…`, `GET
  /api/v1/sessions/:ref/inbox`) that expands to the list. Each expanded row
  offers **Send now** (`PATCH …/inbox/:id` with `{ delivery: "steer" }`, only
  while the turn runs) and a cross action (`DELETE …/inbox/:id`,
  `Return queued message to composer`) that removes the provider inbox item
  and inserts its text into the composer, replacing any current draft as one
  native edit step. Browser/system undo (`Ctrl/⌘+Z`) therefore restores the
  draft that was replaced. The delete runs first; if it fails, the draft stays
  untouched and the row reports the error. Restored text is persisted through
  the normal draft path.
- The summary polls while the turn runs or items are queued, and refreshes on
  session events. A delivered item leaves the summary and arrives through the
  normal transcript. The count change is announced to screen readers.
- Open WebUI rejects a send while the current assistant message is not done
  with a conflict. The web disables Send while running and points to Interrupt.
  Open WebUI advertises `steer: false` and `queue: false`.
- Providers without steer/queue semantics keep the plain Send action. A hub-side
  queue would need a durable queued state and is not part of this slice.

### Optimistic send

- A send creates a local user message immediately with a `local:` id and
  metadata containing the send status, text, attachment ids, and idempotency
  key.
- The composer clears, the transcript scrolls to the bottom, and the local
  message renders with `Sending…`.
- The hub send uses a stable idempotency key. Retry reuses the same key, so an
  ambiguous failure cannot double-send; the hub remembers successful sends for
  30 days.
- On success the local state becomes `sent`; on failure it becomes `failed`
  with inline **Retry** and **Discard**. Discard removes the local message and
  deletes its staged attachments.
- Real provider user messages reconcile by role, text, file names, and a
  five-minute timestamp window. The optimistic copy is removed, never shown
  twice.
- A failed local message is not persisted. Navigating away loses the inline
  retry. The message text is re-saved as the session draft so a reload can
  recover it; attachments are not re-queued.
- A retryable failure (offline, timeout, 5xx) does not become `failed`. The
  message becomes `queued`, is persisted in local storage with its idempotency
  key, attachments, and optimistic id, and replays in order when the browser or
  hub connection returns. The topbar shows the pending count, and a queued row
  offers Discard. The queue drains one item at a time; a terminal 4xx removes
  the item and shows `Not sent.` with Retry.
- An offline auth check keeps the cached shell signed in instead of showing the
  login screen; a 401 still signs out. This is what lets a reload while offline
  reach the transcript and the queue.

### Edit and fork

- Editing is offered for user messages only when the provider exposes session
  forks (OpenCode today).
- The editor is inline and prefilled with the message text. Attachments are not
  carried into the new fork.
- **Save & fork** forks the session before the target message, saves the edited
  text as the new session draft, and opens the fork. The user reviews and sends
  from the draft.
- This is a session fork, not an in-chat sibling. The UI labels it
  **Edit & fork** and never presents it as a branch.

### In-chat editing

- Open WebUI exposes `branchEdit`. Editing a user message creates a new user
  sibling under the same parent in the current chat, followed by a fresh
  assistant child; the chat's `currentId` moves to the new answer.
- The editor is inline and prefilled. **Save & resend** stays in the same
  session and regenerates the answer. Attachments on the edited message stay
  attached because the editor changes text only.
- The old branch stays reachable through the branch picker. User siblings are
  labelled `Message N of M` with Previous/Next message; assistant siblings stay
  `Response N of M`.
- The first user message has no parent node. Its siblings are the root user
  messages; the picker still appears on the first message and switches the root
  path.
- The edit action is hidden while the chat has an active response.

### Acceptance

- The optimistic message appears before the send POST settles.
- A failed send shows Retry; Retry reuses the same idempotency key.
- A successful send leaves exactly one user message after reconciliation.
- Edit & fork opens the new session with the edited text in the draft.
- Editing an Open WebUI user message creates a user sibling in the same chat,
  regenerates its answer, and leaves the previous branch reachable through the
  picker.
- Editing the first user message creates a root sibling and the picker reads
  `Message N of M`.

**Session files**

- A write tool renders the file name, size, and body instead of raw JSON.
- Markdown bodies render as Markdown; other bodies render as preformatted text;
  bodies over 50,000 characters are truncated with a note.
- A mention opens the preview only when the provider exposes `files`; a plain
  mention stays an inline code span otherwise. A previewable Markdown session
  file link opens the same preview sheet instead of downloading; a link to a
  non-previewable session file still downloads.
- Images, video, audio, PDF, and HTML open in the preview; unknown extensions do
  not become buttons.
- HTML gets a ten-minute ticket at `/preview/<ticket>/<path>` so its relative
  assets resolve and its scripts run in a sandboxed, opaque-origin frame. The
  ticket is scoped to the file's directory and cannot reach the hub API.
- A transcript video or audio file part whose URL is a session path plays
  through the same ticket, so the browser streams it with `Range` instead of
  fetching a blob. A part that only has a provider URL keeps the authenticated
  blob. When a ticket expires mid-playback the player mints a fresh one and
  resumes at the previous position; a second failure shows the inline error.
- The hub rejects escaping and absolute paths and never returns provider
  credentials or a provider URL to the browser.
- An image read renders the bytes embedded in the tool result, so the image is
  visible even when the path is outside the session directory. The path preview
  itself remains jailed to the session directory.
- A provider without `files` still renders the transcript body.

## 12. Open questions

- Should the hub persist a short transcript history for audit, or is the
  provider transcript the only record? Current decision: no audio retention and
  no separate transcript storage.
- Should the web client expose a language override? Current decision: no; the
  STT endpoint auto-detects. The G2 voice slice also relies on auto-detection.
- Should dictation auto-stop on silence? Current decision: no; the user stops
  explicitly or the 120-second cap fires.
- Should copy be offered on user messages too? Current decision: assistant
  messages only for the first slice.
- Should Open WebUI uploads use `/api/v1/files/` and pre-process the file before
  attaching, or should the hub wait for a provider-native send path? Current
  decision: upload to `/api/v1/files/` and reference the returned ids; this is
  implemented.
- Which child should an Open WebUI branch select when the target has several
  continuations? Current decision: the most recently timestamped descendant.
- Should the session family tree become a sidebar view or stay a parent link in
  details? Current decision: parent link first.
- Should Open WebUI editing create a user sibling in the current chat, and if so
  how should the branch picker represent user branches? Current decision: yes;
  the picker reads `Message N of M` and root user siblings are included.
