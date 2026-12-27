# Oktoso G2

The Even G2 client for Oktoso: a glanceable attention and reply surface for the
sessions your agents are running.

The hub owns provider credentials, indexing, attention, and event fan-out. The G2
app is a thin client served by the hub at `/apps/even-g2/`; it never talks to a
provider directly.

**Inbox**

![Oktoso G2 inbox](docs/glass-inbox.png)

**Answer**

![Oktoso G2 answer screen](docs/glass-answer.png)

**Symbols**

![Oktoso G2 symbol legend](docs/glass-symbols.png)

Screenshot capture and framing are documented in
[`docs/screenshot-procedure.md`](docs/screenshot-procedure.md).

## Phone bridge

The webview at `/apps/even-g2/` is the phone companion, not the glasses
framebuffer. The bridge paints the G2 containers; this page handles setup,
longer replies, and phone-side question forms.

- One header status (`Connected`, `Not connected`, or an error) and one product
  title. The app version is a quiet pill beside it. When launched from the
  Plugin Loader, a quiet **Back to loader** button sits in the header.
- Unpaired: a single **Connect this phone** card. The pairing link or code is
  the primary path; a hub token is a disclosure underneath.
- Connected: the pairing form collapses to a compact `Connected · <host>` row
  with **Pair another**. The phone keyboard becomes the main fallback.
- Pending attention forms and pending relays share the phone-side **Needs you**
  list. The highest-priority form opens automatically and every pending form
  stays in the list, so a second form or a cancelled form is one phone tap away.
  Drafts are keyed by the attention item, glass navigation never hides them, and
  **Cancel** puts the form back in the list. Submitting is phone-local. A pending
  relay row opens a review panel with From/To, the full message, optional Why and
  Evidence, and **Send relay**, **Cancel relay**, and **Close**; Send and Cancel
  call the handoff routes, while Close only returns to the list, and the count
  includes both forms and relays.
- The phone question card is data-driven: a pending question for the current
  session is answerable from the phone even while the glasses are on Home or any
  other screen. Its choices, free text, and forms do not move the glasses unless
  the glasses were already in that answer flow. The card appears only while the
  phone is replying to the glasses' current session.
- The phone has its own reply target: **Follow glasses** or any recent root
  session. Picking a session enables the composer without opening anything on the
  glasses, and sending stays on the phone. The picker follows the glasses again
  when **Follow glasses** is selected.
- The phone keyboard is disabled until a reply target is chosen. **Follow
  glasses** or a recent session enables it, so it does not leave an empty enabled
  composer, and it is named for screen readers.
- A **Session filter** disclosure lists the provider-scoped sections found in
  the loaded recent root sessions with their counts and a show checkbox.
  Unchecking a section hides it from Recent and the phone reply picker on this
  device and persists locally; **Show all sections** resets it. Blocking Inbox
  items, an already-open chat, and a current or pinned reply target stay
  visible.
- A **Glasses control** panel below the phone keyboard shows a fixed 2:1
  mirror of the 576×288 screen, with its list and current selection. Tap a row
  to open it; swipe up or down; double-tap to go back. Up / Down / Select / Back
  remain for precision. Every list is an app-owned marker list: the SDK's native
  list selection is host-owned, so the glasses render text rows with a `›`
  marker. Image overlays from the chat mirror as locked images in the right
  half, and the full-screen image viewer mirrors all four tiles with a fit-width
  toggle; loading and unavailable states show their label. The body holds six lines and stays fixed while the marker moves; it
  shifts one row only when the marker crosses the top or bottom edge. Marker
  moves update the body in place. The visible body does not capture input: a
  one-line capture container owns the gestures, so the firmware never scrolls
  the text.
  Every list has one source. The renderer builds the rows once and hands the
  same array to the preview and the host page; the preview stores the page
  summary, never the joined rows, and a marker move re-renders from those
  stored rows. A transform that exists only in the paint call (row prefixes,
  clamping, filtering) is therefore applied at the source, so it cannot
  disappear on the next swipe.
  Expand opens the same panel full-screen; Close or Escape returns. The preview
  keeps the app's 54-column wrapped lines and clips instead of reflowing, so
  content changes never resize it. Actions pulse the phone where supported. The
  four controls are 44px targets.
- The symbol guide stays user-facing. Bridge diagnostics and the reply audit
  live under a collapsed **Developer tools** disclosure. Every disclosure row
  is a 44px target.
- The bridge keeps browser zoom and uses control borders at 3:1 and text at
  4.5:1 or better against the dark surface.

## What it does

- **Pairing** — scan the hub's pairing QR, paste its link or code, or use a hub
  token. The phone surface exchanges the code for a session token.
- **Attention inbox** — provider permissions and forms, errors, unread root
  sessions, pending relay proposals, and automation approvals. Approvals reuse
  the same blocking row and detail screen with Approve / Deny; approval
  decisions call `/api/v1/automation/approvals`. Relays use `▲ Relay to
  <target>` with `Send relay`, `Read relay…`, `Cancel`, and `Open chat`, backed
  by the handoff routes. Child sessions do not add unread noise. Error rows name
  the provider (`! desktop-opencode · …`) so a failure is attributable. All
  blocking items are shown; the Inbox adds a `More` row when the list is capped.
  Tapping an unread or error row opens the chat directly; unread is marked read,
  and an error's `Dismiss failure` is in the chat menu. Permission and approval
  rows keep their action screen. A question row opens the glass `ANSWER` screen
  directly; a provider-native question uses the same answer flow and the hub maps
  the answer onto the provider form. The phone form remains available for complex
  fields, and a late form event reloads the open question so `attentionID`
  attaches without another message event. A blocking item that arrives while
  Home is open opens the Inbox by itself. With nothing active the screen is a
  single top-aligned line — the glyph and title of the session you were last in
  — and one tap resumes it. With no session at all it reads `No session open.`
- **Relay approvals** — pending relay proposals are blocking Inbox rows. The
  detail shows the two-line message summary; `Send relay` approves and sends,
  `Cancel` cancels, `Read relay…` opens the seven-line reader with From/To,
  full message, Why, and Evidence when the summary overflows or metadata exists,
  and `Open chat` opens the source session. The G2 profile includes the
  `handoffs` scope, and `GET /api/v1/snapshot` includes pending relays beside
  attention and automation approvals. `handoff.created` and `handoff.updated`
  refresh the Inbox while it or Home is open. `Settings` → `Refresh data` also
  runs `POST /api/v1/handoffs/scan` before refreshing Inbox. Glass never edits
  relay text.
- **Read-only sessions** — foreign-origin sessions (`origin` not `api_server`)
  are read-only; provider writes from every surface are refused with a 409,
  while hub-owned state stays writable. A read-only source can still send a
  one-way root relay to a writable target (the root defaults to no reply
  expected); replies or receipts back into it are blocked with a clear reason.
  The web read-only bar offers `Scan for relay`, and changed sessions during
  provider refresh emit a `session.sync` update so eventless transcripts and
  handoff capture catch up without a second polling timer.
- **Provider state** — `provider.status` events mark the chat footer
  `Provider offline` or `Provider sign-in needed`; tapping opens the standard
  failure screen with `Retry`.
- **Failed turns** — when the last assistant message carries a provider error,
  the chat footer says `Tap for error`; the screen shows the provider's own
  message with `Retry` / `Back`.
- **Launch routing** — opening from the glasses menu lands on Inbox; opening
  from the phone app resumes the current chat; a reload stays on Home.
- **Plugin Loader** — when opened from the Even G2 Plugin Loader (or its
  shim-injecting proxy), the first paint replaces the loader page with
  `rebuildPageContainer` instead of calling `createStartUpPageContainer` a
  second time in the same host session. Double-tap Back on Home returns to the
  loader, and the phone header shows **Back to loader**. In a normal Even Hub
  launch, Home Back opens the system exit confirmation. Returning to the
  foreground repaints the current screen and recreates the page if the host
  dropped it.
- **Device state** — the host reports wearing, charging, and battery. When the
  glasses are in the case or off the face, polling pauses (the event stream
  keeps data fresh); painting never does, so a reload or a wake is never
  swallowed by a wear-sensor reading. Battery and charging show in Settings.
- **Answer row grammar** — numbered rows (`1 Yes`) are answers; unnumbered rows
  are actions (`Speak answer`, `Suggested answers`, `Read question…`). The
  selected row carries the single `›` marker; the host renders every row with the
  same chrome. Typing is never a glass row: the phone card owns free text.
- **One-tap answers** — tapping a numbered choice sends it immediately, and a
  suggested answer sends directly too. Destructive choices keep the `CONFIRM`
  screen with `Send` / `Cancel`. `› Read question…` (shown on `ANSWER` when the
  question wraps past two lines) opens a seven-line scrollable read-only reader
  (`Swipe read · Back ×2 · 1-7/N`) where taps never send; `Back` returns. Long
  reply suggestions in `REPLY` still open `REVIEW` first so their text can be
  read before sending.
- **Chat** — six-line viewport, compact prioritized footer with line/message
  position, agent activity, stream state, and `? Answer` / `Tap reply`; SSE
  updates, read markers, and incremental message streaming. Hermes tool
  output text stays out of the glass chat and its tool rows feed the compact
  activity count; synthetic notices render as one clamped summary line
  (`RELAY · …`, `SHELL · …`, `SUBAGENT · …`, `FORK · …`, `SESSION · …`, or
  `NOTICE · …`) without their body. Readable `user` and `assistant` prose is
  wrapped. Opening a chat uses the hub's compact `glass-transcript` projection:
  it pages back past activity-only rows (up to 2,000 raw messages), drops older
  tool-only payloads and reasoning text, and returns the latest readable rows
  plus the newest assistant activity/error carrier, so the chat still opens
  with the latest readable message instead of an empty transcript and the
  client no longer scans raw pages. Image references in
  file parts, Markdown, and tool outputs become `IMAGE` transcript lines and a
  right-half image overlay (two stacked 288×144 tiles): static images download
  in full, hub `/api/v1/media/…` references come through the authenticated
  client, and animated/video stickers use a still thumbnail when available.
  Scrolling the image line out of the six-line window clears the overlay; at the
  live bottom an image followed by newer text does not overlay the text, and
  while scrolled up scroll progress selects the closest visible image line so
  multiple images in one assistant message each appear as the reader scrolls.
  Headers and image lines carry `M<n>`, and picker rows show message number,
  role, file basename, and time. The phone preview mirrors loading, ready, and
  unavailable states. The chat and
  reply menus offer `View image` or `View images (n)` (also in the phone
  keyboard): one image opens a full-screen 2×2 viewer fitted whole, several open
  an `IMAGES` picker first. Tap or the menu toggles fit width when the width-fit
  image is taller than the panel; swipes pan in 144 px steps. Double tap returns
  to the picker or origin. The pending
  question is re-read when a `question` tool call appears or the turn stops, so
  the footer cannot keep saying `Tap reply` after the agent asked something.
- **Replies** — canned and model-assisted reply options, numbered choices, voice,
  and typing on the phone card. The hub classifies the moment first: it skips
  the model while the agent is running with no ask, or after a finished turn
  with no ask or action, and the glass opens `REPLY` with the canned utilities
  and `Stop`, never a phone-handoff row. When it does generate, it returns an
  answer, an opposite labelled `Alt:`, and an ask labelled `Ask:`, grounded in a
  compact MOMENT block with pending, done, and constraint state.
- **Contextual menu** — tap then long press: every screen carries `Reload app`
  so a newly deployed build can be loaded without going to Settings. On the chat
  it also holds `Stop agent`, `Scroll to the bottom`, `Dismiss failure` when the
  open session has an error attention item, and `Read from here` when the hub has
  a speech endpoint. Stop opens a confirmation screen and is idempotent: the
  provider answers `{"interrupted":false}` when nothing is running, so the menu
  never depends on guessing the turn state. Read from here selects the assistant
  reply at the bottom of the visible 6-line window, then reads every newer
  assistant reply in order. The phone's audio element plays it; while playing the
  menu becomes `Stop reading` on every screen, with `Reload app` still last.
  When no completed assistant reply is visible, the chat footer and phone status
  both report `No assistant reply in view.` for a few seconds instead of failing
  silently. Reply and voice keep their own first-class entry points, so the menu
  does not repeat them.
- **Questions** — yes/no, explicit choices, free-form answers, destructive
  confirmation, stale-question protection, and idempotent retries on every
  send. A provider choice that only means "Other" is not shown; type the answer
  on the phone. The answer screen also offers `Speak answer` when transcription
  is configured, 2–3 `Suggested answers` from the Even G2 reply model (or the web
  reply model when G2 inherits it), and
  `Read question…` whenever the rendered summary is clipped (including the `Q`
  prefix and context). Moving the marker onto `Suggested answers` starts the
  fetch; the result is cached per question revision, so a click is immediate and
  moving away and back does not fetch again. Provider-native `question` tool
  calls use the same chat answer flow; the Inbox form remains the formal
  alternative. If the form is pending, the hub maps a chat or voice answer to
  the form fields and submits the provider form reply instead of queueing a
  prompt that would leave the question open.
- **Batch answers** — a multi-question turn opens `ANSWER` with `› Answer N
  questions`. The glass path answers one question per screen
  (`ANSWER · Q1/N`), then `REVIEW · N answers`, and `Send all` sends the same
  one numbered message with per-question metadata. Each question keeps
  `Speak answer` / `Back`; the phone batch card is already on the phone surface
  and owns the text fields.
- **Question discovery** — Home, Recent, and Inbox mark pending questions before
  the chat is opened, including provider-native questions.
- **Current session** — the last opened session is stored locally and restored
  as the Home `Current` row after a reload.
- **Failure states** — auth expired, hub offline, agent offline, timeout, rate
  limit, not found, and server errors have distinct retry or pairing actions.
- **Unsent sends** — a send that times out or fails stays in a local queue and
  appears as `Unsent` on Home. Retry reuses the original idempotency key;
  discard removes it.
- **Symbols** — compact single-cell glyphs replace status words. A persistent
  legend lives on Home → Symbols and on the phone.
- **Settings** — action list with `Refresh data` and `Reload app` (reload happens
  immediately), plus connection, version, last refresh, and glasses battery in
  the body.
  App version appears beside the `OKTOSO` header. A successful phone pairing
  collapses the pairing form to a compact connected row.

Voice replies use the glasses microphone (16 kHz, signed 16-bit little-endian,
mono) and the hub's configured transcription endpoint. The voice action is
hidden when transcription is disabled or missing a base URL or model. The phone
remains the keyboard for long or free-form answers.

The phone bridge page has a collapsed **Reply suggestions** panel for the
Even G2 reply override: use separate settings or inherit the hub's web reply
settings, enable suggestions, endpoint, model, timeout, thinking toggle, masked
key, Load models, and Save. It writes only the Even G2 override through the
G2-profile reply scope. Disabled fields stay hidden until enabled.

**Voice reply is the first row of the first reply page**, and it is offered
while the suggestions are still loading. Opening the reply screen and tapping
once starts the recording; no paging or scrolling is involved. Later pages show
their full set of suggestions without repeating the shortcut. On the answer
screen voice sits after the choices, because a stray first tap must never open
the microphone; a free-form question has no choice under the first tap, so it
may lead with `Speak answer`. Back and Cancel return to the screen that opened
the microphone.

The voice screen owns the whole exchange. It paints first and opens the
microphone second, because rebuilding the page container after `audioControl`
can drop the host capture session. It then reports the outcome on the glasses:
the transcript with **Send**, or the failure as a plain sentence. The phone
composer already holds the transcript, so editing happens there with no glass
handoff. Sizes, frame counts, and timings go to the phone log, not the glass.
A microphone that never delivered
a frame therefore says so on the glasses instead of silently returning to the
chat. One tap on the result sends the reply; Back leaves. For a batch question
the result offers `Send` / `Back` and saves the transcript as that question's
answer, then advances to the next question; it never sends a chat reply. Taps that opened or
closed the previous screen are ignored for a moment so a single gesture never
acts twice. After a send the glasses return to the chat, and the view follows
the message in as soon as the provider echoes it, even when the echo lands a
few seconds after the send.

## Screen map

```text
Home
├─ Inbox            attention items
├─ Unsent           failed sends, when present
├─ Retry / Pair     inline failure, when present
├─ Recent           root sessions, five per page, More loads older
├─ Current          last opened session, when available
├─ Symbols          glyph legend
└─ Settings         data refresh, reload, connection, version

Inbox
├─ Empty            the session to resume, tap to open
├─ Attention        permission / form / error / unread / automation detail
└─ More             additional items beyond the glass cap

Chat
├─ Answer           choices / Speak answer / Suggested answers /
│                   Read question… / Failure
├─ Batch            one question at a time, then review, or the phone form
├─ Review           numbered answers, tap to edit, Send all
├─ Suggested        model answers for the open question, tap to send
├─ Reply            answer / opposite (`Alt`) / ask, plus canned; voice first
├─ Voice            listen / transcribe / Send, hidden without hub STT
├─ Read from here   phone playback from the visible reply, then newer replies
├─ Stop agent       confirmation, from the chat menu
└─ Turn failed      provider error + Retry / Back

Failure
└─ Auth / offline / provider / timeout   Retry or Pair this phone, Back
```

Back always follows where you came from; on Recent it first steps one page
back. On Home it leaves: back to the Plugin Loader when the app was opened
through it, otherwise the Even Hub exit confirmation. A failed background
refresh stays inline as a `Retry · <state>` row instead of taking over the
screen.

## UX rules

- One primary action per screen; secondary actions stay quiet.
- The glass speaks in sentences. Sizes, frame counts, and timings belong in the
  phone log.
- Voice reply is the first row of the first reply page. On the answer screen it
  follows the choices, never leads them.
- Lists scroll with the platform gesture. Recent pages five at a time, and Back
  steps one page back before it leaves.
- The contextual menu holds cross-screen shortcuts such as `Reload app` and
  chat-only shortcuts, not a second copy of the screen's actions. Read from here
  is phone audio because the SDK has no speaker-output API; the chat footer
  reports `Reading M4/10` while it plays.
- An action the user started never fails silently: it ends on a screen with
  `Retry`/`Back`, or on the chat with `Tap retry` in the footer.
- A new screen has to replace a step, not add one: Settings reloads in one tap,
  and an empty Inbox is one line.
- The landing screen comes from the launch source, not from a menu the user has
  to learn.
- The glass keeps painting; only polling pauses in the case or off the face.
  A stale wear reading must never blank a reload.
- Live updates are batched: at most one state rebuild and glass paint per
  600 ms, with a trailing flush, so a streaming turn costs a fraction of the
  BLE writes without reading as laggy. Only the container that changed is
  written (live text changes the body, not the footer). Refresh work is keyed,
  so a burst of events coalesces to one inbox/chat refresh instead of one per
  event.
- Polling is a fallback, not a rhythm: it runs only while the event stream is
  down, starting at 4 s and backing off to 30 s while it stays down; asleep
  glasses poll at 30 s.
- The stream resumes from the last seen event sequence, so reopening the app
  does not replay the hub's whole buffer. It also asks for a 60 s keepalive
  instead of the browser's 15 s, which cuts idle radio wakeups by four.

## Regression harness

`tests/e2e/g2.e2e.ts` drives the hosted app through the same channel the Even
host uses: `rebuildPageContainer` for pages and menus, `evenHubEvent` for taps,
menu selections, and audio frames. It runs against a test hub with fake
providers, so no real session or provider is touched.

```sh
pnpm build:single-port
pnpm test:e2e:g2
```

It covers boot and navigation, the empty Inbox one-liner, the always-on `Stop
agent` menu declaration, stop → confirm → chat, the voice listen → transcribe →
result → send flow, the read-aloud menu with phone playback, and the relay
approval flow (Inbox row → summary → full reader → Send relay / Cancel). It runs with
the rest of the e2e suite (`pnpm test:e2e`) in CI.

Limits: it does not render the OS menu overlay, capture a real microphone, or
play through real glasses or headset hardware; HTML audio is stubbed. Use the
Even simulator or hardware for those; this harness is for screen transitions
and host-contract regressions.

## Symbols

The simulator verified these glyphs. They are single-cell characters, not emoji.

| Glyph | Meaning |
|---|---|
| `●` | Unread |
| `?` | Question |
| `■` | Permission |
| `▲` | Approval (automation or relay) |
| `!` | Error |
| `▶` | Running |
| `▼` | Offline |
| `◇` | Idle |
| `◆` | Generic attention |
| `›` | Selected row / subagent prefix |
| `›?` | Child question |
| `›■` | Child permission |

`⚿`, `✓`, `↳`, `✕`, `✖`, and `✔` are not rendered by the G2 font and must not
be used.

The glass legend is read-only: swipe to scroll, double-tap Back to leave. The phone
surface has a collapsible **Symbol guide** with the same list.

## Pairing

From the hub terminal, press `p` and Enter to create a pairing code.

On the phone surface:

1. Scan the terminal QR, or paste the pairing link/code.
2. Press **Pair this phone**.
3. The app exchanges the code for a session token and stores it locally.

The app requests the `g2` profile when it exchanges the code, so you pair
normally: press `p` in the hub terminal or run `oktoso pair`, then use the
link. The resulting session is restricted to sessions, inbox, approvals,
read-only providers/settings, voice, and events. It cannot edit providers,
settings, or admin credentials. Re-pair an existing G2 once to replace a
legacy phone-profile session.

A browser paired through `/pair/<code>` uses the HttpOnly session cookie instead
and keeps the `phone` profile. A token can be pasted as a fallback when the app
is loaded from another origin. The owner token is never included in the G2
package.

## Input grammar

| Input | Action |
|---|---|
| Ring tap / R1 tap | Open, select, reply, or run a session action |
| Double tap | Back; at Home returns to the Plugin Loader or opens the exit dialog |
| Scroll / swipe | Move selection or chat line |
| Tap then long press | `Reload app` on every screen; on chat also `Stop agent` (with confirmation) and `Scroll to the bottom` |

The OS owns the tap-then-long-press gesture for its menu, so plain long press
only reaches the app when the OS does not claim it. The menu is declared with
each page (`menuObject`) and must be carried forward on every rebuild. Every
screen carries `Reload app`; the chat and reading states add their shortcuts. It
stays a shortcut surface, not a second navigation tree: reply and voice are
already on the surface they belong to.

## Run locally

```sh
pnpm install
pnpm dev            # hub + web on 5175
pnpm dev:even-g2    # G2 app on 5176
pnpm simulate:even-g2
```

The dev G2 app proxies `/api` to the hub. The simulator can also load the hosted
build from the hub:

```sh
pnpm build:single-port
pnpm start:local
```

Then open:

```text
http://<hub-host>:8787/apps/even-g2/
```

## Build and package

```sh
pnpm --filter @amoshydra/oktoso-even-g2 build
```

For the hosted app served by the hub:

```sh
pnpm build:even-g2:hosted
```

For an Even Hub package, provide the hub origin so the generated manifest
whitelist matches the deployment:

```sh
VITE_HUB_URL=https://hub.example.com \
  pnpm --filter @amoshydra/oktoso-even-g2 build
HUB_ORIGIN=https://hub.example.com pnpm pack:even-g2
# or whitelist several origins (public hub plus LAN fallback):
HUB_ORIGINS=https://hub.example.com,http://192.0.2.10:8787 pnpm pack:even-g2
```

`HUB_ORIGIN` / `HUB_ORIGINS` must include the scheme and any non-default port.
The pack script writes the origins plus `http://127.0.0.1:8787` to a temporary
`.app.pack.json`, packs `dist`, and removes the temporary manifest.

If the packaged webview origin differs from the hub origin, add that exact
webview origin to the hub's `cors` list (or `HUB_CORS`). The hub allows the
mutating verbs the app uses, including `PATCH`. For remote or satellite links,
put TLS in front of the hub, set `publicUrl`, pass SSE without proxy buffering,
and prefer HTTP/2 on the proxy so the boot snapshot, session reads, and event
stream share one connection. See `docs/wearables.md` for the full network
configuration.

Release-please bumps `app.json` and `package.json` through the root
`release-please-config.json` extra files, so the Even Hub listing stays in sync
with the npm release.

## Subagents and attention

Sessions with `parentRef` are child sessions.

- Child sessions do not create `UNREAD` or `ERROR` attention items.
- Recent requests `scope=root`, so child sessions do not appear there.
- Recent loads 25 root sessions, shows five per page, and follows the hub's
  cursor for older pages. Hidden sections do not take visible slots: when they
  fill a fetched page, the app keeps paging until a visible page is loaded or
  the cursor runs out. `More sessions →` is the last row; Back steps one page
  back before it leaves the screen.
- Child provider-native permissions and questions remain visible with a `›`
  prefix because they can block the parent task.
- A blocking permission/question suppresses a duplicate unread row for the same
  session.

OpenCode is the provider that currently exposes `parentID`. A child permission
prompt is not reliably propagated to the parent UI, and a dropped prompt can
leave the parent turn busy. The hub's global permission/form poll is the fallback.
If OpenCode drops the request before the hub sees it, there is no hub-side
recovery path. Plain-text child questions are task output, not blocking forms, so
they are not surfaced as separate question markers.

Open WebUI exposes no parent/session hierarchy in the current adapter; its
sessions are treated as primary.

## Reply audit

The G2 phone surface links to a reply audit page at:

```text
http://<hub-host>:8787/apps/even-g2/audit.html
```

It shows the exact system prompt, context, raw model output, and generated
options for one session. Rate each option and save the feedback; entries are
appended to `<dataDir>/reply-feedback.jsonl` and can be exported as JSONL for
prompt and context analysis. See [`../../docs/reply-audit.md`](../../docs/reply-audit.md).

## Hardware validation

```sh
pnpm build:single-port
pnpm hardware:check
```

The preflight checks the manifest version, network whitelist, and built assets.
Run the scripted acceptance checklist in
[`../../docs/g2-hardware-validation.md`](../../docs/g2-hardware-validation.md) on
real glasses. The simulator and phone preview drive the same handlers, but real
input timing, scroll feel, reconnect behavior, and long-session reading position
still require hardware.

## Security

- Provider credentials stay on the hub.
- The G2 app stores a session token, never the owner token.
- Pairing codes are single-use and expire after five minutes.
- The hosted app and API share an origin, so a paired browser uses the HttpOnly
  cookie.
- The packaged app only allows the configured hub origin in its network
  whitelist.

## Related docs

- [`../../docs/glass-ux.md`](../../docs/glass-ux.md) — screen map, input grammar,
  glyphs, reliability, and attention policy
- [`../../docs/g2-question-flow.md`](../../docs/g2-question-flow.md) — full
  question-flow design and answer model
- [`../../docs/reply-audit.md`](../../docs/reply-audit.md) — reply model audit and
  feedback loop
- [`../../docs/wearables.md`](../../docs/wearables.md) — Even Hub setup, packaging,
  and device limits
- [`../../docs/g2-hardware-validation.md`](../../docs/g2-hardware-validation.md) —
  scripted hardware acceptance run
- [`docs/screenshot-procedure.md`](docs/screenshot-procedure.md) — capture,
  background generation, and opaque framing procedure
- [`../../docs/design.md`](../../docs/design.md) — hub architecture and provider
  model
