# Glass UX

The glasses are a glanceable **attention and reply surface**. The phone owns setup,
long forms, search, and session management.

## Screen map

The app is served by the hub at `/apps/even-g2/`; the hub API is same-origin at `/api`. A paired browser skips setup; otherwise pair the phone browser with the hub terminal QR or enter the owner or session token.

```text
Home
├─ Inbox            attention items
├─ Unsent           failed sends, when present
├─ Retry / Pair     inline failure, when present
├─ Recent           five most recent root sessions
├─ Current          last opened session, when available
├─ Symbols          glyph legend
└─ Settings         data refresh, reload, connection, version

Inbox
├─ Attention        permission / form / error / unread / approval / relay detail
└─ More             additional items beyond the glass cap

Attention / Relay
├─ Provider action  approve / deny / mark read / retry / dismiss / relay send
├─ Read relay…      full relay message, From/To, Why, Evidence (7-line reader)
└─ Open chat        read the source transcript

Chat
├─ Answer           pending question: choices + Speak answer / Suggested / Read question…
├─ Batch            two or more questions: Answer N questions, then review
├─ Suggested        model answers for the open question; tap to send
├─ Reply            answer / opposite (`Alt`) / next (`Next`) / verify
│                   (`Check`) / extend (`More`) / ask, plus canned
└─ Voice            listen / transcribe / Send, hidden without hub STT

Failure (any screen)
└─ Auth / offline / provider / timeout   Retry or Pair this phone, Back
```

The phone surface owns pairing, attention forms, the multi-question batch form,
the keyboard, and its own reply target. A **Reply to** picker follows the glasses
by default or pins any recent root session; picking one enables the composer
without opening anything on the glass, and sending does not move the glass. The
question card is shown only while the target is the glasses' current session.
Opening a field-bearing attention item surfaces its form on the phone
automatically, so the glass lists no `Answer on glass` / `Answer on phone` row.
The phone accepts a pairing QR, a pairing link, a raw pairing code, or a token.

Back always follows where you came from:

- chat → inbox, recent, or home
- session → chat or More
- answer → chat
- answer more / type / confirm → answer
- sent → chat
- reply / choices → chat or More, depending on where reply was opened
- response / question reader → its detail or answer screen
- attention → inbox
- inbox / recent → home
- symbols → home
- settings → home
- unsent → home
- failure → the screen that started the action
- home → the Plugin Loader when the app was opened from it, otherwise the Even
  Hub system exit confirmation (`shutDownPageContainer(1)`)

The Even G2 Plugin Loader opens the app in the same host plugin session with a
top-level navigation and `?even_loader=1`. In that mode the first page paint
uses `rebuildPageContainer` to replace the loader's containers, the phone
header shows **Back to loader**, and double-tap Back on Home calls
`history.back()` to return to the loader list. A normal Even Hub launch keeps
the standard exit dialog. Foreground re-entry clears the paint cache and
repaints (recreating the page if the host discarded it).

## Interaction grammar

| Input | Action |
|---|---|
| Tap / R1 tap | open, select, reply, or run a session action |
| Double tap | back; at Home returns to the Plugin Loader or opens the system exit dialog |
| Scroll / swipe | move selection or chat line |

There is no long-press event. Do not hide required actions behind gestures the SDK
does not expose.

## Chat viewport

- Six visible lines.
- Chat opens at the start of the latest readable message. The hub's
  `glass-transcript` projection pages back past activity-only rows (up to 2,000
  raw messages), returns compact display messages, and drops older tool-only
  payloads so a long agent turn still reaches the readable transcript without
  the client scanning raw pages.
- Streaming updates never chase the last line. The reader keeps their line.
- A new message jumps to its start only when the reader is already at the bottom.
  Otherwise the position is preserved and the footer shows `New below`.
- Scrolling to the bottom clears the unseen-message marker.
- Slow swipes move one line.
- Several rapid swipes accelerate within a 500 ms window: `1, 1, 2, 2, 4, 8` lines.
- Newlines and paragraph breaks are preserved. Multiple spaces within a line are
  collapsed.
- Image parts, Markdown images, and images inside tool outputs become `IMAGE`
  transcript lines; each image line shows its message number and file basename
  (`IMAGE · M8 · shot.png`). Message headers carry the same `M<n>` marker
  (`ASSISTANT · M8`), and picker rows show message number, role, filename, and
  time. When an image line is inside the visible six-line window, an image
  renders in the right-half 288×288 overlay (two stacked 288×144 tiles). At the
  live bottom, only an image line that is the newest rendered content shows, so
  the overlay never covers newer text; while scrolled up, scroll progress maps
  across the transcript's image sequence and shows the closest visible image
  line, so every image can appear as the reader scrolls, including several
  images in one assistant message. The transcript text stays full width
  underneath; the phone preview mirrors the image or its loading/unavailable
  status. Scrolling the image line out removes the overlay.
- Photos are secondary: the chat and reply menus offer `View image` or
  `View images (n)` when the transcript has renderable images, and the phone
  keyboard adds the same button. One image opens the full-screen 2×2 viewer
  directly; several open an `IMAGES` picker first, newest first. The viewer fits
  the whole image by default. Single tap (or the menu's `Fit width`) toggles
  width-fit when the scaled image is taller than 288 px; swipes pan down and up
  in 144 px steps from top to bottom with one shared toned plane. Double tap
  returns to the picker or originating screen, and the phone preview mirrors the
  four tiles plus a fit-width toggle.
- The footer is one line. The 42 px footer container fits one line at G2 type
  size, so it prioritizes `? Answer` or `Tap reply`, then the line range,
  readable-message range, compact agent activity, non-live connection state,
  failure, `New below`, and the swipe/back hint. The hint is dropped whole when
  the line is full; it is never cut mid-word. The action affordance and position
  stay first.
- The header reports `project · session title` so the glass shows which home the session belongs to.
- Tapping the body opens `ANSWER` when a question is pending; otherwise it opens
  `REPLY`, including for a running or finished turn. The reply list carries the
  canned actions and is prefetched; the phone card owns typing. There is no
  glass `Phone keyboard` row.
- The glasses request `surface=g2`. The hub uses the optional Even G2 reply
  config (edited in the Even G2 webview) for that surface and falls back to the
  web reply config when no split is configured. The hub caps model suggestions at 8 words and 46 characters
  so every label fits the 54-character row, and the reply page puts the
  expected answer first.

## Question reply

When a provider-native `question` tool call is still running, or a provider
question form is pending in attention, the chat footer adds `? Answer`. Tapping
the chat opens `ANSWER` instead of the reply menu. Provider-native questions use
the same answer screen; the Inbox form remains the formal alternative for
complex fields. Assistant prose that happens to end in a question is not parsed
and does not create a pending question.

- One event-capturing container owns input. The footer is a hint, never a
  button. The G2 page builder accepts only one capture container, and a text tap
  has no container identity; do not reintroduce footer buttons or split capture
  zones. On a marker list, a one-line capture container owns the gestures and
  the visible body does not capture, because the firmware natively scrolls a
  capturing text container that overflows.
- The marker list contains the agent's choices, then `Speak answer` and
  `Suggested answers` when configured, plus `Read question…` when the text
  wraps. Typing is not a glass row; the phone card and composer own it. Up to
  six rows are visible; the window shifts one row only when the marker crosses
  its edge.
- A choice sends on tap. Destructive choices open `CONFIRM` with `Send` /
  `Cancel`.
- The phone question card shows the full question and choice buttons above the
  existing composer; `Type a different answer…` focuses that composer without
  moving the glasses.
- `SENT` shows the exact text sent; tap it to return to chat.
- Every answer carries the question ID, message ID, and revision. The hub returns
  `409` if the question changed or was already answered. The glasses show
  `ANSWER · changed` with `Review` / `Read chat`; the old choice list is never
  sent silently. `Review` reloads the question.
- Every send carries an idempotency key, including answers, canned replies,
  numbered choices, and phone messages. Retries reuse the key; changed text
  gets a new key.
- A send shows `Sending…` immediately and times out after 30 seconds. A timeout
  or failure keeps the draft and key for Retry; it is never silently dropped.
- The hub derives the question from the transcript at
  `GET /api/v1/sessions/:ref/question`. No provider-side question API is needed.
- Multiple questions are returned together. The glass header reads
  `ANSWER · 2 questions`; the list starts with `Answer 2 questions`, then one
  question per screen with its choices and `Back`, then `REVIEW · 2 answers`.
  The phone batch card is already on the phone surface and shows every question
  with its own choices and text field, then sends one numbered message. The hub
  validates all question IDs against the shared revision and rejects a partial
  batch with `question_incomplete`.
- Provider-native question forms still use the attention inbox.

## Read state

Unread is provider-owned, not derived from message counts:

- OpenCode: unread when `viewed` is missing or `viewed < idle`.
- Open WebUI: unread when `last_read_at < updated_at`.

The hub also stores a read marker per session (`readAt`, `updatedAt`). A provider
session is treated as read when its `updatedAt` is not newer than the marker. This
keeps web and glass consistent and covers providers without a reliable provider
mark-read API.

Opening a chat marks the session read. New provider activity after the marker makes
it unread again.

## Inbox policy

Attention contains:

1. provider permissions and forms;
2. error sessions;
3. unread sessions updated within 24 hours, newest first, capped at 10;
4. pending cross-session relay proposals waiting for the owner;
5. minus acknowledged items.

The glass shows **every blocking item** (permissions, questions, approvals,
relays, errors) and fills the remaining initial slots with unread sessions. If more items
exist, the Inbox header reads `ATTENTION <shown>/<total>` and a `More · n` row
expands the list. The home screen shows the total count. Unread sessions are
still capped by the attention policy; blocking items are never hidden behind the
cap.

Tapping an unread or error row opens the chat directly; unread is marked read,
and an error is dismissed from the chat menu (`Dismiss failure`) rather than a
chooser. A question row opens the glass `ANSWER` screen directly; a provider
question in chat sends through the hub's form mapping. Permission, approval, and
relay rows keep their action screen, where approving, denying, or deciding
happens.

### Relay approval

A pending cross-session relay proposal is a blocking `▲ Relay to <target>`
Inbox row. The detail body shows the plain-text message summary (two lines).
The action list is `Send relay`, `Read relay…` when the summary overflows or a
Why/Evidence exists, `Cancel`, and `Open chat`. `Send relay` sends through
`POST /api/v1/handoffs/:id/approve`; `Cancel` calls the cancel route. The row
disappears after the decision and a failed send uses the standard failure screen
with Retry and Back. `Read relay…` opens the shared seven-line scrollable reader
with `RELAY · <target>` as the header and the From/To line, full message, Why,
and Evidence in the body; Back returns to the relay detail. The glass is
read-only for the relay text: editing and composing remain on the web owner
surface. The G2 profile includes the `handoffs` scope, and the boot snapshot
carries pending relays alongside attention and automation approvals so the
flow needs no extra boot request. A read-only (foreign-origin) source can
still approve a root relay one-way: the hub writes only to the writable target
and defaults the root to no reply expected. Replies toward a read-only source
publish a capture-failure reason and never become sendable cards; synthetic
receipts and automatic replies are skipped for it. Settings → `Refresh data`
runs `POST /api/v1/handoffs/scan` before refreshing Inbox, capturing missed
proposals from changed or eventless transcripts.

### Subagents

Sessions with `parentRef` are child sessions. They are implementation detail for
the parent task and do not create `UNREAD` or `ERROR` attention items by default.
The phone's Recent list requests `scope=root`, so it shows primary sessions only.

Provider-native permissions and questions from child sessions are still shown,
because they can block the parent task. They carry `parentRef`, and the glass
prefixes the row with `›`. This matters for OpenCode: child permission prompts
are not reliably propagated to the parent UI, and a dropped prompt can leave the
parent's turn busy indefinitely. The hub's global permission/form poll is the
fallback path for those child prompts. A plain-text question from a child is not
a blocking form; it returns to the parent as task output and is not surfaced as a
separate question marker.

## Session filter

Recent sessions and the phone reply-target picker use provider-scoped sections,
matching the web folder grouping shape: the project or directory leaf first,
then the origin label when there is no workspace (`Cron`, `Telegram`,
`One-shot`, then humanized unknown origins), then `No project`. The section key
is `<providerID>:<section>`.

The phone's **Session filter** disclosure lists every section in the loaded
recent window with its provider, session count, and a show checkbox. Unchecking
a section hides it from Recent and the phone reply picker on this device and
persists in local storage; the disclosure summary reads
`Session filter · N hidden` while active, and **Show all sections** clears the
preference. Hidden sections never hide blocking Inbox attention, an already-open
chat, or the phone's current or pinned reply target. When hidden sessions fill a
fetched page, the app keeps paging until a visible page is loaded or the hub
cursor runs out. The Recent header adds `· N hidden` while any section is
hidden.

## Question discovery

The home, recent, and inbox surfaces mark pending questions without creating a
new attention type:

- A question inbox row opens the glass `ANSWER` screen directly; the glass
  answer flow works as usual and the hub maps the answer onto the provider form.
  The attention detail, if reached, also leads with `Answer in chat`. The phone
  form remains available for complex fields.
- `GET /api/v1/questions?ref=…` returns compact summaries for up to ten recent
  sessions. The hub caches summaries briefly and reports provider failures
  separately, so an outage never looks like an answered question.
- The home current row reads `Current · ? <session>`.
- A recent-session row uses `?` for a pending question and `●` for unread.
- An unread inbox row becomes `? <session>`, its detail shows the question text,
  and its chat action reads `Answer in chat`.
- Opening the chat loads the full prompt and clears the marker when the question
  is gone. Answering from any client removes the marker on the next refresh.

## Glyphs

The G2 font was checked in the simulator. These single-cell glyphs render:

| Glyph | Meaning |
|---|---|
| `●` | unread |
| `?` | question |
| `■` | permission |
| `▲` | approval (automation approval or relay) |
| `!` | error |
| `▶` | running |
| `▼` | offline |
| `◇` | idle |
| `◆` | generic attention |
| `›` | selected row / subagent child |

`⚿`, `✓`, `↳`, `✕`, `✖`, and `✔` do not render and must not be used. The row
prefix is `glyph + space` for a primary session and `› + glyph` for a child.

The legend is always discoverable:

- Home has a `Symbols` row. It opens a `SYMBOLS` list with every glyph and its
  meaning, including the `›?` and `›■` child examples.
- The phone surface has a collapsible **Symbol guide** below the glasses preview.
- The legend is read-only; swipe to see all rows and double-tap Back to leave.

## Settings

Home has a `Settings` row. The header is `SETTINGS`. The list contains only
actions:

- `Refresh data` — refetch attention, unread sessions, and pending-question
  summaries. The result appears in the footer as `Refreshed just now.` or
  `Refresh failed · <state>`.
- `Reload app` — reloads the entire webview immediately with a cache-busting
  query so a newly deployed build is loaded without touching the phone. The
  current screen and chat position are lost. The same action is available from
  the contextual menu on every screen.

The body shows `Connection · Live | Polling | Reconnecting | Offline | Pair`,
`v<app version>`, the last data refresh time, and `Hidden sections · N` when a
phone section filter is active. The version also appears in the Home header as
`OKTOSO · v<app version>`. Settings does not change pairing; pairing stays on
the phone.

The phone pairing panel collapses to a compact `Connected · <hub>` row after a
successful connection. `Pair another` expands it again.

## Text policy

- No Markdown rendering on the glass. Strip formatting that cannot render and keep
  paragraph breaks.
- Keep tool/reasoning noise out of chat; show a compact activity summary instead.
  Provider `tool` rows and Hermes tool output stay out of the glass chat; the
  footer activity summary counts Hermes tool rows too. Synthetic notices render
  as one clamped 52-character line (`RELAY · …`, `SHELL · …`, `SUBAGENT · …`,
  `FORK · …`, `SESSION · …`, or `NOTICE · …`), never their body text. Images
  inside tool or system rows still become `IMAGE` transcript lines. Stored chat
  state keeps only compact tool markers, image parts, and compact synthetic
  summaries so large Hermes outputs do not stay in G2 memory.
- Truncate titles and action labels rather than wrapping controls.
- Use one blank line between paragraphs, not between every message.

## Reliability

- SSE is the primary update path. The four-second polling loop runs only while
  SSE is disconnected.
- The home footer reports `Live`, `Polling`, or `Reconnecting`, so the reader
  knows whether updates are pushed or polled. The phone connection pill reports
  the same state. Chat shows a non-live state in its first footer line.
- The last opened session is persisted locally and restored as the Home
  `Current` row after a reload.
- Loading screens advertise `Please wait · Back ×2`; Back still follows the
  normal origin chain.
- Reconnect and resync must preserve the reader's line unless new content is being
  followed intentionally.
- Auth, offline, provider failure, and timeout have distinct states:
  - `SESSION EXPIRED` → `Pair this phone`, `Back`
  - `HUB OFFLINE` → `Retry`, `Back`
  - `AGENT OFFLINE` → `Retry`, `Back`
  - `TIMEOUT` → `Retry`, `Back`
- A failed listen action uses the failure screen. A failed background refresh
  keeps the current list and appends a `Retry · <state>` row.
- Failed sends are kept locally and surface as an `UNSENT · n` row on Home.
  The `UNSENT` screen shows the target session and first lines of the oldest
  pending message. `Retry send` reuses the original idempotency key;
  `Discard` removes the entry. The queue survives a webview reload, is capped
  at ten entries, and expires after 30 days.
- Back must always work, including on failure screens.
- Recent sessions and chat open immediately show a loading panel; provider calls
  may take longer than the first frame. The list refresh is cached for 30 seconds
  on the hub, but a cold refresh waits for every provider.

## Testing

Browser preview controls drive `Up`, `Down`, `Select`, and `Back` through the same
handlers as hardware. Hardware validation remains authoritative for:

- scroll cadence and acceleration feel;
- tap/double-tap reliability;
- screen refresh latency;
- reconnect after backgrounding;
- long-session reading position;
- no-op frames while idle.

## Attention forms and relays

Forms are answered on the phone surface. The phone keeps every pending form in a
**Needs you** list and opens the highest-priority one; a second form or a
cancelled form is one phone tap away. Pending relay proposals join the same
list as their own rows and open a relay review panel rather than replacing the
active form. The panel shows From/To, the full message, optional Why and
Evidence, and Send relay, Cancel relay, and Close. Send and Cancel call the
handoff routes; Close only hides the panel and keeps the relay pending. The
list count includes forms and relays. The glass lists no `Answer on glass` or
`Answer on phone` row, and glass navigation never hides the phone form. A draft
is keyed by the attention item, so it survives Back, opening a chat, and
background refreshes. Cancel returns the form to the list; a submit is
phone-local and does not move the glasses. The phone form supports every field
type, validates required fields, and submits through the existing
`actOnAttention(..., "answer", { fields })` path. Forms are never submitted
automatically. Successful submission removes the attention item and refreshes the
inbox.

Frame signatures, scroll acceleration, and container-level layout snapshots now
have unit coverage. The layout tests pin the 576×288 bounds, footer position, list
item mapping, and the single event-capturing container. Hardware input, latency,
reconnect behavior, and long-session reading position still use the scripted
checklist in [`g2-hardware-validation.md`](g2-hardware-validation.md). Run
`pnpm build:single-port && pnpm hardware:check` before the hardware session.

## Planned order

1. Voice capture and STT if the SDK exposes microphone input.
2. Hardware acceptance for model-assisted reply suggestions and choices
   (implemented; the reply menu and `Find choices` are wired).
3. Frame snapshot tests against recorded hardware frames.
4. Hardware acceptance using the scripted checklist.
