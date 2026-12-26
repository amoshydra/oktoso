# Design Lock — v1.137

Status: **frozen**.

- Version: `design-v1.137`
- Parent: `design-v1.136`
- Date: 2026-12-19
- Git tag: `design-v1.137`
- Scope: information architecture, visual language, type scale, spacing, responsive behavior, interaction states, and the static prototype.
- v1.137 scope: relevant folder previews — every recent, attention, running, or unread root stays visible with no three-row cap, while old quiet roots stay behind `+N` and old-only folders show no stale row.
- v1.136 scope: the shared sessions hold model extending whole-panel pointer/focus hold to both the chat sidebar and the Sessions page, with a sticky `All sessions` head and Sessions-page scroll hold released at the top; the flat `Subagents` audit list does not hold.
- v1.135 scope: lazy activity-step derivation for mounted rows, on-demand full artifact derivation behind an incremental content-stable count, and identity-diffed content-stable artifact-path and subagent-ref trackers.
- v1.134 scope: image thumbnails for image-producing Agent activity steps in the collapsed strip and expanded tile grid, with lazy viewport activation and shared attachment concurrency.
- v1.133 scope: keyed transcript scroll restoration across reload and history navigation, open-step row pinning, width-change anchoring, and the 5,000-message loaded-history ceiling.
- v1.132 scope: windowed transcript rows with measured spacers, keyed scroll anchoring, focus/editor/locate pinning, and keystroke-isolated composer sizing.
- v1.131 scope: Artifact thumbnail lazy loading with skeletons, bottom `Show N more` batch paging, and shown-count live announcements.
- v1.130 scope: one right-slot Inspector with Details and Artifacts tabs and a single topbar toggle, replacing the separate Details and Artifacts controls.
- v1.129 scope: previewable session-file links in Markdown open the validated file preview sheet instead of downloading; links without a preview kind still download.
- v1.127 scope: design themes as CSS variables (Flight Deck, Broadside, Prism on top of the shipped Oktoso tokens, each with dark and light palettes) and the Settings → Appearance design picker.
- v1.126 scope: provider state rows, the enable switch, the edit dialog, and disabled providers never being health-checked.
- v1.125 scope: the Overview composition: a needs-you strip, Shells and Usage side by side, and one closed Hub health disclosure.
- v1.124 scope: the chat sidebar holds its order while the pointer or keyboard focus is inside.
- v1.123 scope: the blocking-prompt question mark, and the folder sidebar replacing the A/B experiment.
- v1.122 scope: the hollow success ring for a parent running through a subagent.
- v1.121 scope: model, agent, and reasoning switches during a run, applying from the next model call.
- v1.120 scope: large-payload budgets, JSON pretty-printing, payload stubs, the full-screen code reader, base64 handling, and paired tool/relay wrapper extraction.
- v1.119 scope: lazy code-fence syntax highlighting, the string-literal color token, and whole-message JSON blocks.
- v1.118 scope: the full-screen pan-and-zoom viewer for diagrams, images, and wide tables, plus table scroll regions and the diagram Expand control.
- v1.117 scope: the caret-aware inline relay picker, the `@` session reference mode, the draft highlight layer, and one-step native undo for token insertion.
- v1.116 scope: the relay target status and the selection fix that keeps the request body intact.
- v1.115 scope: the relay picker floats above the composer and closes when `/relay` loses its argument space.
- v1.114 scope: one inline Attach; Suggest, Dictate, Undo, Relay, and Queue live in `⋯`, with Relay as an ordinary row.
- v1.113 scope: the full-output dialog's pinned header/footer, scrolling body, and live tail.
- v1.112 scope: the session live-work status line, its expandable panel, links and output dialogs, and shell stop.
- v1.111 scope: the conditional relay footer and no-answer relays.
- v1.110 scope: the session chat's running-shell indicator from the provider shell list.
- v1.109 scope: the Overview running-shells panel, shell output previews, and detected ports and URLs.
- v1.108 scope: short relay codes, visible capture failures, and the source-side reply indicator.
- v1.107 scope: `/relay` auto-open, provider-prefix filtering, and keyboard session selection.
- v1.106 scope: the composer relay shortcut, peer picker, and in-band relay protocol.
- v1.105 scope: the G2 phone-side context-menu mirror.
- v1.104 scope: the G2 formatter-retry menu.
- v1.103 scope: the audible loading pulse and buffering state.
- v1.102 scope: collapsed preview by default, compact bar retry, and clause-level first audio.
- v1.101 scope: the formatter-fallback retry action.
- v1.100 scope: streamed spoken text and first-segment audio.
- v1.99 scope: voice discovery and the Settings voice preview.
- v1.98 scope: combined prepare/Listen flow, the persistent app-level player, headset auto-speak, and G2 phone playback.
- v1.97 scope: summary modes and the spoken-text preview.
- v1.96 scope: read-aloud voice output, the Voice output settings panel, and the assistant-message Listen action.
- v1.95 scope: handoff sender envelope, target-side identity context, and the handoff context audit.
- v1.94 scope: global Overview assistant session creation.
- v1.93 scope: handoff auto-approval policy in Settings, per-thread opt-in, `Auto` sent rows, and blocked-reply reasons.
- v1.92 scope: device-local in-app sound cues.
- v1.91 scope: sent handoff rows sort individually by send time.
- v1.90 scope: sent handoff message rows and handoff replies.
- v1.89 scope: unread session state and unread-first Sessions grouping.
- v1.88 scope: distinct activity family hues.
- v1.87 scope: the agent activity edit diff viewer.
- v1.86 scope: lineage tree hierarchy: branch/bot icons, labeled collapsed subagent groups, no depth tags, 28px subagent rows, 6px optical row gap, and lighter group rails ending in L.
- v1.85 scope: true in-chat editing for Open WebUI with user branches.
- v1.84 scope: activity glyphs and time ranges, plus a stable composer status hint.
- v1.83 scope: place the Move session action at the Directory field.
- v1.82 scope: session move action and the reference copy control in Details.
- v1.81 scope: composer balance: tools beside the chip, the model at rest, and a full-size text Send.
- v1.80 scope: composer density: one row, context chip, and icon-only actions.
- v1.79 scope: multi-step undo and redo in the composer.
- v1.78 scope: remove the jump pill's background band.
- v1.77 scope: remove the last message's own bottom padding.
- v1.76 scope: the 8px transcript bottom inset.
- v1.75 scope: remove the full-width divider above the jump pill.
- v1.74 scope: assistant back history and session/lineage search scope.
- v1.73 scope: assistant composer and action-card drafts.
- v1.72 scope: the floating jump pill and stable chat scrolling.
- v1.71 scope: message deep links, assistant message references, and fork-from-message.
- v1.70 scope: handoff provenance, evidence, compact receipts, and long-card disclosure.
- v1.69 scope: the handoff cancellation notice.
- v1.68 scope: pending handoffs abort when the source session gets a new user message.
- v1.67 scope: handoff receipts in transcript time order.
- v1.66 scope: the assistant handoff action.
- v1.65 scope: provider-visible handoff receipts.
- v1.64 scope: question and edit/fork draft slots.
- v1.63 scope: sent handoff receipts in the source transcript.
- v1.62 scope: the handoff card moves into the transcript.
- v1.61 scope: cross-session handoff proposals in the source chat.
- v1.60 scope: pairing without a profile choice; the client declares its profile.
- v1.59 scope: paired device profiles and the Access credential panel.
- v1.58 scope: assistant-issued short-lived MCP tokens in the global chat.
- v1.57 scope: stale-while-revalidate for the session transcript.
- v1.56 scope: stale-while-revalidate route data and the topbar revalidation line.
- v1.55 scope: G2 preview gestures, full-screen control, and the phone list mirror.
- v1.54 scope: the G2 glasses preview mirror and touch control.
- v1.53 scope: the G2 phone bridge's user-facing glasses control panel.
- v1.52 scope: fieldset reset, Markdown media sizing, undo polish, and the Inbox New session action.
- v1.51 scope: the static prototype resynced to the shipped shell; no product change.
- v1.50 scope: the Jump to latest pill moves into a reserved transcript footer lane.
- v1.49 scope: answered provider questions render as a read-only transcript card.
- v1.48 scope: desktop composer selection wrap; G2 phone-bridge zoom, contrast, and disclosure targets.
- v1.47 scope: inline Markdown media through the validated session-file route.
- v1.46 scope: provider preview roots and exact tool artifacts for file previews.
- v1.45 scope: per-code-block copy in rendered Markdown.
- v1.44 scope: OpenCode opt-in file restore; Open WebUI undo gated off on 0.13.0.
- v1.43 scope: last-turn undo and redo in the composer, with the staged banner.
- v1.42 scope: assistant answers render as Markdown, with the chat's file previews.
- v1.1 scope: session transcript loading, scroll anchoring, Markdown rendering, and collapsed agent activity.
- v1.2 scope: the transcript copy action and hub-backed composer dictation.
- v1.3 scope: composer attachments, Open WebUI in-chat branch switching and retry, and OpenCode session forks.
- v1.4 scope: composer reply suggestions and select sizing.
- v1.5 scope: the parent/subagent session tree and the in-flow composer status row.
- v1.6 scope: question choice detail, option descriptions, and custom answers.
- v1.7 scope: the composer delivery toggle and the queued-message tray.
- v1.8 scope: the steer-default send action and the collapsed queue summary.
- v1.9 scope: the one-row mobile composer, context sheet, and one-line draft.
- v1.10 scope: transcript edge masks, the floating jump, and the in-transcript background row.
- v1.11 scope: the composer 44px control cluster, the 728px reading column, details value typography, and mobile target fixes.
- v1.12 scope: the shared icon grid, type-role consistency, provider accents, and one-dot session state.
- v1.13 scope: the wide-screen content field, the sessions table, the two-column Inbox and Providers layouts, the search toolbar, and the single-title chat header.
- v1.14 scope: the chat panel and composer aligned to the 640px reading column.
- v1.15 scope: the Overview destination and its usage report, the session details Data row for export, and the Settings Local data panel.
- v1.16 scope: the mobile session-scope header, Providers panel head, Inbox toolbar stacking, and row spacing.
- v1.17 scope: the accessibility semantics and focus pass.
- v1.18 scope: login QR focus handling, inline-panel focus restore, and the Inbox live region.
- v1.20 scope: transcript loading, waiting, and error states in the chat shell.
- v1.21 scope: the Settings Automation Templates panel and human reason labels.
- v1.22 scope: the read-only session assistant dock and its topbar Ask action.
- v1.23 scope: assistant write confirmations, the action card, and the opt-in
  write badge.
- v1.24 scope: the assistant evidence line under each answer.
- v1.25 scope: the action card's disabled-writes, in-flight, and outcome states.
- v1.26 scope: assistant thread time markers and the session as-of stamp.
- v1.27 scope: the evidence line reports failures found in the context.
- v1.28 scope: the evidence line names the compaction it used.
- v1.29 scope: permission prompts are answered in the Inbox, and answer cards
  show the provider's question.
- v1.30 scope: expired actions and runs interrupted by a restart.
- v1.31 scope: project and global read-only scopes for the assistant.
- v1.33 scope: transcript search, session refs, and targeted sends from project
  and global scopes.
- v1.34 scope: cross-session search from the session scope, including metadata.
- v1.35 scope: the per-thread model picker, the activity tile block, and the
  global assistant dialog.
- v1.36 scope: runtime assistant endpoint settings and the Settings panel.
- v1.37 scope: activity order and parity with the chat's activity tile block.
- v1.38 scope: one shared activity model and renderer, with hub families and
  structured step detail.
- v1.39 scope: the session assistant reads its transcript through tools, and
  those reads appear in the activity block.
- v1.40 scope: the same retrieval reaches project and global threads, with the
  session named in the step detail.
- v1.41 scope: media in messages (inline video/audio and ranged file serving).
- v1.19 scope: session rename across providers and search filter label alignment.

## What is frozen

The approved design reference is the state tagged `design-v1`:

- [`ui-ia.md`](ui-ia.md) — information architecture, screens, flows, visual language, and responsive rules.
- [`visual-audit.md`](visual-audit.md) — contrast measurements, component rules, design rationale, and known follow-ups.
- [`prototypes/index.html`](prototypes/index.html) — interactive visual reference.
- [`prototypes/styles.css`](prototypes/styles.css) — frozen token and component reference.
- [`AGENTS.md`](../AGENTS.md) — working rules for future UI changes.

The prototype is a visual specification, not production client source. Production UI code lives in `apps/web` once scaffolding begins. Do not import or copy the prototype's DOM/rendering code into the product.

## v1.1 transcript revision

The session transcript in the production client now uses newest-first pagination, starts at the latest message, loads older pages at the top with scroll anchoring, renders message prose as sanitized Markdown, collapses tool/reasoning activity, and groups consecutive tool-only assistant turns into a collapsed activity block. The fixed topbar and pinned composer keep back, context, and interrupt available.

All tokens, hierarchy, navigation, and other screens remain `design-v1`. The v1.1 revision does not change the overall information architecture.

## v1.2 chat interaction additions

The transcript and composer gained two quiet, capability-gated interactions. No
routes, screens, navigation, hierarchy, type role, spacing step, radius, or
color token was added.

- **Copy:** a completed assistant message with text exposes one quiet `Copy`
  action after the message. It is 11px, uses the existing control radius, and
  gets a 44px target on mobile. Success reads `Copied` for two seconds and is
  announced; failure reads `Copy failed`. The action copies the raw text parts,
  not reasoning or tool payloads.
- **Dictation:** when Voice transcription is enabled and the browser supports
  microphone capture in a secure context, the composer exposes one quiet
  `Dictate` action beside Send. Recording shows a status row with a pulsing dot
  and a timer, changes the action to `Stop`, and disables Send. `Stop`
  transcribes through the hub and appends the transcript to the draft; it never
  sends automatically. Errors appear inline with `Dismiss`.
- The browser records audio and posts it to the hub. The hub forwards it to the
  operator-configured OpenAI-compatible STT endpoint and does not store the
  audio. The provider key never reaches the browser.
- Browser dictation needs HTTPS or localhost. The operator-owned TLS boundary
  is unchanged; plain HTTP on a LAN cannot capture the microphone.
- The Settings copy now states the web-composer use, the secure-context
  requirement, and the privacy boundary.

## v1.3 attachment and branching additions

The composer and transcript gained capability-gated attachment and branch
controls. No routes, navigation, hierarchy, type role, spacing step, radius, or
color token was added.

- **Attachments:** when the provider exposes `attach`, the composer shows one
  quiet `Attach` action. Staged files appear as wrapping chips above the
  textarea with name, size, and a remove control. Send is enabled when there is
  text or at least one attachment. The chips use the existing 8px control
  radius and 11px metadata. The remove target is 44px on mobile.
- **In-chat branches:** when the provider exposes `branches`, an assistant
  message with siblings shows one quiet branch picker under the message, beside
  Copy. It reads `‹ n / N ›` with 28px desktop controls and 44px mobile
  controls. Switching replaces the visible path; the picker does not open a
  menu or add a toolbar. When the provider exposes `retry`, one quiet `Retry`
  action creates a new assistant sibling without overwriting the old answer.
- **Session forks:** when the provider exposes `fork`, the details panel adds
  `Fork session`. A forked session shows `Open parent` in details and keeps the
  parent reference visible. The session list keeps its existing rows; there is
  no new tree screen.
- **Capability gating:** a provider without `attach` shows no composer upload
  control. A provider without `branches` shows no picker. A provider without
  `fork` shows no fork action. Unsupported API calls return a capability error.
- Attachment files are staged on the hub, expire after one hour, and are
  removed after a successful send. The client receives only attachment IDs and
  metadata, never provider credentials or another client's file bytes.

## Chat shell alignment (2026-11-02)

The production chat now follows the design-v1 prototype shell. The fixed topbar owns the session title as the page `h1`, the provider/status subline, back, and details. A 300px session sidebar sits between the rail and the transcript on desktop. The transcript is an internal scroll region with a pinned composer; the duplicated sticky transcript header and hero card were removed. Details is a column above 1320px, a right overlay below it, and a bottom sheet on mobile. Permission, approval, question, and error attention render inline.

This aligns implementation with the existing prototype and does not add tokens, routes, or navigation. The v1.1 transcript reading model is unchanged.

## Background work (2026-11-14)

- Background shell runs render as transcript rows outside the activity grid:
  terminal icon, command, status pill, elapsed, and Show output.
- The Details panel gains a Background section listing live shells and
  subagents, with Open session for subagents. It is absent when nothing runs.
- A background subagent's liveness is the child session's status, never the
  launch call's metadata. Old subagents read as completed.
- A composer status row above the composer opens Details while background work
  is live. It names the live work (`1 subagent running`, `1 shell running`, or
  `N running`) and shares the row with Jump to latest.
- Sessions default to the parent/subagent tree; the Root and Subagents chips
  are filters, and child sessions carry a `SUBAGENT` tag.

## Question choice detail (2026-11-15)

Question forms now show the information the provider sends, instead of dropping
it into a native select.

- **Select fields.** A provider `select` renders as a radio list, not a
  dropdown. The field title is a 10px uppercase label; the field description is
  the question at 14px/500; `Select one answer` is the 11px hint. Each row has
  a radio, the option label at 14px/500, the provider description at 12px/1.5,
  and a 10px numbered index at the right. Rows use the 8px control radius and
  a 1px border; the selected row uses the accent border and 2px inset.
- **Custom answers.** A field with `custom: true` gets a final
  `Type your own answer…` row. Selecting it reveals a text input. The field
  value is the typed text, and Submit stays disabled while it is empty. The
  custom row is the last row and takes the next number.
- **Required.** OpenCode's forms expect a visible field to be answered unless
  the provider sets `required: false`. Submit reflects that: it is disabled
  until every required field has a value.
- **Question text.** The field description is the question in the card. When a
  field description exists, the card does not repeat the latest assistant
  question; the transcript above already provides that context.
- **No new tokens.** The change reuses the type scale, 8px control radius, 4px
  badge radius, accent state, and spacing steps. The option rows are controls,
  not new cards.

## Session tree and composer status (2026-11-15)

The session list now exposes subagents instead of hiding them behind a scope
filter or showing them as unrelated rows. This changes hierarchy and the
interaction model, so it is a new design version. Forks remain ordinary rows;
only `parentRef` subagents nest.

- **Sessions tree:** root sessions first, children nested behind a chevron
  disclosure. A parent shows `N subagents` in its meta and `N running` when a
  child is live. Children indent 16px with a quiet 1px rail, keep the 14px
  title, and add the existing 10px `SUBAGENT` tag. A parent is ordered by the
  newest update in its branch.
- **Disclosure:** a separate control at the right edge of the card, never a
  nested button. It is 32px on desktop and 44px on mobile. The card reserves
  trailing space so the time and status chip stay clear. The chevron rotates
  90 degrees when open. The left side of the card keeps the session action.
- **Scopes:** the list defaults to `All` (the tree). `Root` is roots only and
  keeps the child count. `Subagents` is a flat child list. A subagent whose
  parent is outside the loaded page appears under `Subagents without a loaded
  parent`.
- **Sidebar:** the chat sidebar uses the same tree inside its day groups. It
  expands the active session's parent automatically and groups a family under
  the parent's day.
- **Composer status:** the background chip and Jump to latest are one in-flow
  row above the composer, not two absolute pills. The row wraps; it never
  overlaps the transcript, the composer, or the other action. The background
  label names the kind (`1 subagent running`, `1 shell running`, `N running`).
- **Responsive:** at 760px and below the disclosure is 44px, children indent
  16px, and root rows keep the full content width. The status row wraps at
  320px. No horizontal overflow.
- **Accessibility:** the disclosure has `aria-expanded` and `aria-controls`;
  the child group is labelled `Subagents of <parent>`. Child aria labels read
  `subagent of <parent>`. The parent and child rows keep their normal session
  action and status semantics.

## Agent activity tiles (2026-11-14)

The agent activity block is a disclosure again, collapsed by default.

- Collapsed: one header row (label, step count, error count, time) plus a
  4-row dot stamp. Dots are 0.375rem, gap 0.1875rem, filled top to bottom and
  starting a new column every four steps, coloured by tool family and status.
  The stamp is `aria-hidden`; the header button carries the accessible name.
- Expanded: a wrapping grid of 49px tiles (56px reference x 0.875), 4px gap,
  8px radius, soft 6% family wash, no border, icon over one short metric. No
  horizontal scrolling.
- Selecting a tile opens the step inline under its row: a disclosure with a
  pinned header and footer and a body capped at 22.5rem. No modal.
- Status keeps its meaning: error red, running amber, live subagent green.
- Compaction is a transcript divider, outside the grid, with an inline summary.



A written Markdown file was previously readable only as escaped JSON inside the
collapsed activity row. Nothing moved out of that row and no route was added.

- A write tool part now opens to a file card instead of raw input JSON: file
  name at 12px/600, size and path at 10px, and the written body in a 360px
  scroll region. Markdown uses the transcript renderer at 12px with headings
  capped at 14px; other bodies are preformatted at 11px.
- The row keeps its humanized name, status, and chevron and gains the file name
  in the existing quiet meta slot.
- A file mention in message prose becomes a quiet button when the provider
  exposes `files`. It opens a modal preview with the file name as the title, the
  path beneath, one close control, and a scrolling body. The card's file name
  opens the same sheet. The body is the live read through
  `GET /api/v1/sessions/:ref/files`, a provider-resolved read jailed to the
  session directory.
- The preview renders by content type: Markdown, preformatted text, image,
  native video and audio controls, sandboxed HTML frame, and PDF frame. HTML
  uses a short-lived ticket rooted in its directory so relative assets load,
  and runs with scripts in an opaque origin. Media uses a 960px sheet with a
  520px floor; text stays at 720px.
- No new type, spacing, radius, color, or navigation token was added. The 360px
  preview region and the 10px metadata stay inside the existing activity body;
  the preview sheet uses the existing 16px sheet radius, large shadow, and
  pinned header with a scrolling body.

## Page chrome alignment (2026-11-07)

The production Inbox, Sessions, Search, and Providers screens no longer repeat the
page title in a hero card. The topbar `h1`, a shared 24px desktop / 16px mobile
gutter, and a compact toolbar own the page header. The rail and bottom navigation
use the existing 18px line-icon rule; desktop controls use the 32px spacing step;
the Settings card footers and the wide composer no longer wrap.

This aligns implementation with `design-v1` and adds no routes, tokens, type
roles, radii, or semantic color rules.

## Message delivery and queue (2026-11-15)

OpenCode's prompt API already separates steer from queue. The composer now
exposes both without adding a route, screen, or navigation model.

- **Delivery toggle.** While a turn runs and the provider advertises both
  `steer` and `queue`, the composer status row starts with a two-option
  `Steer | Queue` pill. The selected option uses the accent fill and
  `--on-accent` text. The toggle disappears when the turn ends, so the idle
  composer keeps one primary action: Send.
- **Send label.** The send action follows the toggle: **Steer** or **Queue**,
  and the running hint reads `Agent running · Ctrl/⌘ Enter to steer` or
  `… to queue`. Open WebUI keeps the disabled Send and the
  `Agent running · interrupt to send` hint.
- **Queue tray.** Queued messages are not optimistic transcript rows. They
  render in a quiet tray above the composer input, labelled `Queued` with a
  tabular count. Each row shows the text at 11px/1.5 with **Steer now** and an
  icon-only Remove. The tray uses the 8px control radius, the existing border,
  and a 24vh scroll cap; it never becomes a second transcript.
- **Delivery.** A delivered queued message leaves the tray and arrives through
  the normal transcript. The tray refreshes on session events and polls while
  the turn runs or items remain.
- **Responsive.** The tray stays in flow above the composer. At 760px and below
  the toggle options are 32px tall and the tray actions take 44px targets. Both
  wrap at 320px with no horizontal overflow.
- **Accessibility.** The toggle is a `role="group"` labelled `Message delivery`
  with `aria-pressed` options. The tray is labelled `Queued messages`; Remove
  carries the accessible name, and the send action's name states Steer or
  Queue. No state relies on colour alone.
- **No new tokens.** The revision reuses the type scale, spacing steps, 8px
  control radius, pill radius, accent fill, and `--on-accent`.

## Composer delivery revision (2026-11-15)

The v1.7 toggle put delivery mode in the status row, far from the send action it
changed, and put `Steer` next to a tray action named `Steer now`. This revision
removes the mode entirely and supersedes that part of v1.7.

- **Send keeps one meaning.** While a steer-capable agent runs, Send reads
  **Steer** and the hint reads `Agent running · Ctrl/⌘ Enter to steer`. The
  delivery default never changes under the user.
- **Queue is an action, not a mode.** A quiet **Queue** action sits immediately
  before Send and only renders while the turn runs and the provider supports
  both deliveries. It applies to the current draft, disables with an empty
  draft, and never relabels Send. Providers with queue but no steer keep the
  `Queue` send label.
- **Queue summary.** Queued messages collapse to one line above the composer:
  `Queued · N · first message…` with a chevron. Expanding reveals each message
  with **Send now** (running only) and Remove. The collapsed line uses the 8px
  control radius, 10px uppercase label, 11px preview, and the existing border
  and surface. The list caps at 24vh.
- **Feedback.** The tray count updates live and is announced through a polite
  status region. `Send now` replaces `Steer now` so the two steer actions no
  longer collide.
- **Responsive.** At 760px and below the summary is a 44px row and the expanded
  actions are 44px targets. The summary truncates the preview with an ellipsis
  instead of wrapping; the expanded list breaks long text. No horizontal
  overflow at 320px.
- **Mobile composer.** At 760px and below the composer bar stacks into two
  rows: the context selects first, then the actions, right-aligned. `Attach`
  stays inline; `Suggest` and `Dictate` move into a `⋯` disclosure anchored to
  the actions row; Interrupt reads `Stop`; Send stays the 32px icon. The menu
  closes on Escape, an outside pointer, or selection, and Escape returns focus
  to its toggle. Selects grow to 200px so the current model is readable.
- **No new tokens.** The revision reuses the type scale, spacing steps, 8px
  control radius, accent focus outline, and existing borders.

## Composer one-row revision (2026-11-15)

The v1.8 mobile composer used two rows for context and actions, then hid
`Suggest` in the overflow. That made the composer taller than the transcript
could afford and buried one of the most-used actions. This revision supersedes
the v1.8 mobile bar.

- **One row.** On mobile, the context chip and actions share one 44px row:
  `[Build · DeepSeek…] [Suggest] [Attach] [⋯] [Stop] [↑]`. `Suggest` and
  `Attach` stay visible. `Dictate` and `Queue` live in the `⋯` menu. Interrupt
  reads `Stop`. At 360px and below, `Attach` also moves into `⋯` while the run
  is active; the idle row keeps it inline.
- **Context chip + sheet.** The chip shows the selected agent, or the model
  when no agent is set, truncated at 60px. It opens a bottom sheet with the
  native Agent, Model, and Reasoning selects,
  a close control, a scrolling body, and a pinned footer with a session note
  and `Done`. The sheet traps Tab, closes on Escape or the scrim, and returns
  focus to the chip. Selects are editable during a run; v1.121 applies a
  change from the next model call.
- **One-line draft.** The textarea starts at one line on mobile (44px) and
  grows with the draft to 180px. Desktop keeps the two-line starting height.
  Composer padding is 8px on mobile and the bar gap is 4px.
- **Height.** The collapsed mobile composer is about 112px, down from about
  172px. The status row and queue summary stay conditional and unchanged.
- **Desktop.** The inline Agent/Model/Reasoning selects, visible `Suggest`,
  `Attach`, `Dictate`, `Queue`, and two-line textarea are unchanged.
- **No new tokens.** The chip uses the pill radius; the sheet uses the existing
  surface, border, 8px controls, 10px labels, and 16px sheet radius.

## Transcript scroll affordances (2026-11-15)

The scroll affordances moved out of the composer so scrolling and live
background work never change the composer's position.

- **Frame and scroller.** A `.chat-transcript` wrapper owns the panel frame:
  border, radius, background, and shadow. `.chat-panel` remains the scroll
  container and owns the mask, padding, and focus. The message DOM is unchanged;
  the wrapper exists to keep the frame crisp and anchor the floating jump.
- **Edge mask.** `.chat-panel` uses a 24px linear `mask-image` at an overflowing
  edge and 0 at the true top or bottom. Registered `<length>` properties ease
  the fade length over 180ms; scroll updates are rAF-coalesced. The frame and
  background are not masked.
- **Floating jump.** A 32px (44px on mobile) pill is absolutely positioned at
  the transcript's bottom-right, 16px/12px from the right and 12px from the
  bottom. Hidden uses opacity 0, 8px translate, no pointer events, tabIndex -1,
  and `aria-hidden`; visible restores all four. It hides at the true 2px bottom,
  not the 80px autoscroll threshold, and clicking it lets the scroll listener
  hide it at the end.
- **Background row.** Live shells and subagents render as one quiet pill at the
  end of the transcript, after messages and attention cards. It scrolls with
  the transcript, opens Details, and is content rather than composer chrome.
  The composer status row is removed. The queue tray remains in flow because it
  is user content.
- **Reduced motion.** The mask and jump transitions are removed and
  `jumpToLatest` scrolls instantly.
- **No new tokens.** The change uses 24px, 8px, 12px, 16px, the existing pill
  and control radii, and the existing surfaces and shadows.

## Audit fixes: targets and measure (2026-11-15)

The first audit pass fixed functional target overlap and restored the reading
measure. It supersedes the 32px square cluster in v1.9 and the jump overlap in
v1.10.

- **Composer cluster.** `⋯`, Stop, and Send are actual 44×44 controls on mobile.
  The `-6px` pseudo hit-area expansion is removed from that cluster, so adjacent
  targets cannot overlap. The text actions (Suggest, Attach) remain 44px tall.
- **Context chip.** The chip shows the agent name, or `Model` when no agent is
  set; the full pair stays in the accessible name and the sheet. It is 64px at
  360px and below, 96px above.
- **Attach placement.** Attach stays inline above 420px, moves into `⋯` while
  running at 361–420px, and moves into `⋯` at all states at 360px and below.
- **Reading column.** Transcript content is capped at 728px inside the panel;
  the panel frame can be 920px. The right gutter on wide screens holds the
  floating jump. A constant 48px bottom inset keeps the jump clear of the last
  line at narrower widths.
- **Jump name.** The visible `Input needed` / `Jump to latest` text is the
  button's accessible name; no `aria-label` overrides it.
- **Details values.** Detail values are 500 weight and tabular; Created,
  Updated, Cost, and Tokens use sans. Mono stays for IDs, paths, references,
  and endpoints. `font-synthesis: none` prevents faux bold.
- **Mobile inputs.** Question fields and custom answer inputs join the 16px
  mobile text rule.
- **Targets.** Suggestion Dismiss and queue Remove get 32px desktop targets and
  44px mobile targets.
- **No new tokens.** The change uses 44px, 64/96px, 728px, 48px, and existing
  surfaces, radii, and shadows.

## Audit fixes: icon grid and type roles (2026-11-15)

The second audit pass removes text glyphs from controls and collapses the
remaining 10/11/12px drift. It does not add a token, a family, or a screen.

- **Icon grid.** `arrow-up`, `arrow-down`, and `ellipsis` join the shared
  24px-grid icon set. Send, the jump pill, the composer `⋯`, suggestion
  Dismiss, queue Remove, and the session disclosure use it. No control relies on
  `×`, `⋯`, or `↓` as a text glyph.
- **Send and jump.** Send is the same 16px arrow at every width. The jump pill
  keeps its visible text as the accessible name and adds a 14px down arrow.
- **Small controls.** `.btn.small` is 12px, matching the other compact controls.
  The duplicate 11px `.form-note` rule is gone; notes stay 12px.
- **Transcript roles.** Message role times are 11px; role labels stay 10px
  uppercase. Markdown headings cap at 16px (`h1`/`h2`) and 14px (`h3`/`h4`).
- **Question choices.** Option descriptions are 12px, not 11px.
- **Shell runs.** The background run title is 12px and its status pill is 11px.
- **Search.** The search field is 14px on desktop and 16px on mobile.
- **Details labels.** Section and detail labels use `muted`, not `faint`.
  Faint remains for timestamps and hints.
- **Session state.** Rows show one status dot and no duplicate status pill. The
  accessible name keeps the status word.
- **Provider accent.** The Providers screen tints the 30px provider mark with
  the provider accent. Session lists and inbox cards stay neutral.
- **Navigation.** Rail labels ellipsize inside the 64px rail. The active rail
  icon uses the accent while its label stays text, matching the bottom
  navigation. The attention badge is clamped so a three-digit count cannot
  escape the item. In chat the topbar theme toggle hides at 420px and below.
- **Labels.** Theme controls name their outcome (`Switch to light theme` /
  `Switch to dark theme`). The New session panel uses the shared close icon
  with `Close new session`.
- **No new tokens.** The change uses existing sizes, surfaces, radii, and
  accent colors.

## Layout revision: use the wide field (2026-11-15)

The audit found that list pages left about 280px of the 1440px field unused
while the chat repeated its title. This revision spends that space on content
that was already there instead of adding new panels. Routes and navigation are
unchanged.

- **Content field.** Product pages use `min(1320px, 100%)`; the topbar gutter is
  unchanged. Content stays left-aligned.
- **Sessions table.** At 1100px and above, a page session row is a five-column
  grid: status dot, title, provider, project and agent, time. The row keeps one
  line for roots and an extra tag line for subagents. The 300px chat sidebar
  keeps the stacked title-and-facts layout at every width.
- **Inbox.** At 1200px and above each Inbox group is a two-column grid with
  `align-items: start`. Cards size to their content. Blocking priority stays in
  the amber edge and ordering, not in a full-width span.
- **Providers.** At 1100px and above Providers and Diagnostics sit side by side,
  about 1.45fr and 1fr.
- **Search.** At 1100px and above the input (max 640px), provider filter, and
  status filter form one wrapping toolbar. They wrap in source order below that.
- **One chat title.** The transcript no longer repeats the topbar `h1`. The
  context strip carries project, agent, model, and status.
- **Measure.** The transcript and composer cap at 672px; with the 16px panel
  padding and 1px frame, the reading column fills the panel at about 640px, or
  roughly 88 characters at 14px. This replaces the 728px cap from v1.11. v1.14
  corrects the first attempt, which kept a 760px panel and left an unused 88px
  strip inside it.
- **No new tokens.** The change uses the existing spacing, surface, radius, and
  accent values and no new component.

## Overview and usage (2026-11-16)

- The default destination is renamed **Overview** in the rail, the mobile bottom
  bar, the page title, and the document title. The route stays `/` and the view
  id stays `foundation`, so every deep link, e2e selector, and bookmark holds.
  This is a label change, not a new destination: the rail still has six items
  and the mobile bar still has five.
- The usage report is the first section: panel head, a `Group by` chip row
  (Provider, Project, Model, Day), and a table of group, sessions, tokens, cost.
  At 1100px and above it is a table; below, rows stack as label and count, then
  `4.2M tokens · $12.40`.
- Report figures are sans with tabular numerals and right alignment. Times,
  costs, and token counts never switch to the mono family. An unreported figure
  is an em dash, never `0` or `$0.00`, and a note states how many sessions did
  not report each figure. The last row reads `Reported total`.
- The phase-0 hero is removed. It repeated roadmap copy under a second 20px
  heading while `--text-xl` belongs to the chat document title, and its claim
  about upcoming work is no longer true. Runtime cards, the provider panel, the
  event stream, and diagnostics remain, after the report.
- No new tokens, radii, or type roles. The panel reuses the panel head, chip,
  and table grammar already in the frozen system.
- Settings gains **Local data** in place of the standalone Transcript cache
  panel: per-store counts, per-store retention, per-store Clear, the cache's
  own toggle/window/cap, and a two-step Clear all. Export is two links under a
  `Data` heading in details.
- The prototype gains the Overview view, the usage panel, and the renamed nav
  labels in the same revision.

## Mobile collision fixes (2026-11-16)

The narrow-screen pass found two headers where a side action competed with
wrapping content.

- **Session scope.** `.session-scope` is a flex group with an 8px gap. At 760px
  and below the Sessions panel head stacks: summary first, then the scope chips
  on their own row. The chips stay in one row at 390px. The old inline group
  wrapped under the summary and clipped the `newest first` text.
- **Providers head.** The Providers panel head stacks at 760px and below, so
  `+ Add` and `Recheck` sit under the description instead of squeezing it.
- **Inbox toolbar.** At 420px and below the filter chips take the full width and
  wrap; Refresh moves to its own right-aligned row. This follows the existing
  rule that filters wrap below 420px instead of clipping.
- **Session rows.** The title, tag line, and facts line use a 4px row gap and a
  4px tag offset, so a parent with a child count no longer reads as one tight
  block.
- **No new tokens.** The change uses the existing 4/8/12px spacing steps.

## Accessibility semantics and focus (2026-11-16)

This revision closes the semantics gaps found in the accessibility audit.
Routes, type, spacing, color, and focus rings are unchanged.

- **Headings.** Transcript, reasoning, and subagent Markdown use the same
  heading offset as the summary and file cards, so a `#` in a message renders as
  `h2`. Every view has one `h1`.
- **Filters and dialogs.** Inbox chips expose `aria-pressed` and include the
  count in the name. Details is a labelled column on desktop and a
  `role="dialog"` sheet below 1320px, with one shared Tab trap and focus
  restore. Escape closes the sheet and remains a shortcut for the desktop
  column. The model/agent sheet and file preview use the same trap.
- **Targets.** The chat-sidebar disclosure is 32px on desktop, matching the
  session-list contract, with 34px trailing padding.
- **No new tokens or routes.**

## Accessibility follow-ups (2026-11-16)

No visual, copy, or layout change. This closes the three follow-ups from the
v1.17 accessibility audit.

- **Login QR overlay.** The camera overlay is a modal dialog with one focusable
  control. Focus moves to Cancel on open, Tab and Shift+Tab loop inside it,
  Escape or Cancel closes it, and focus returns to `Scan pairing QR` if it is
  still connected. Closing aborts the scanner and stops the camera tracks.
- **Inline panels.** The provider form and new-session panel are not modal, so
  they do not trap Tab. They focus their first enabled field on mount (the
  heading when no field exists) and return focus to the opener on unmount. The
  focus is queued in a microtask so it does not race the page-title focus.
- **Inbox live region.** A polite `.sr-only` status region announces only
  blocking items that arrive after the first load. The initial list, ordinary
  refreshes, and non-blocking items stay silent.
- **No new tokens or routes.** The change is focus and ARIA behavior only.

## Session rename (2026-11-16)

One new provider capability and one inline details action. No new type, spacing,
radius, or color token.

- **Capability.** `ProviderCapabilities.rename` is exposed through the provider
  API. OpenCode renames with `PATCH /api/session/{id}`; Open WebUI uses the existing
  chat update endpoint. Hermes is not wired into the registry yet; when it is,
  it inherits that adapter. A provider without the capability hides the action.
- **UI.** The details panel adds a Name section with the current title and a
  `Rename` action. Rename opens an inline field with Save/Cancel; Enter saves,
  Escape cancels without closing the panel, and the panel stays open on error.
  Saving updates the topbar title, details name, and local session cache.
- **API.** `PATCH /api/v1/sessions/{ref}` accepts `{ "title": "..." }` and
  returns the updated session. Titles are trimmed, 1–200 characters.
- **No new tokens.** The field reuses the control border, surface, radius, and
  the 14px body input role; the displayed name stays 12px.
- **Search filters.** At 420px and below the `PROVIDER` and `STATUS` labels own
  their line, so wrapped chips align with the label. The chips stay one control
  group; the URL state and choices are unchanged.

## Transcript states (2026-11-18)

- The transcript body has four states and they never overlap: content, loading,
  waiting, and empty. Content wins whenever a message exists, including queued
  and optimistic rows, so a refresh never replaces them with a placeholder.
- Loading is a decorative skeleton inside the same panel: three message-shaped
  rows of `--surface-2` bars at the reading-column width. The panel carries
  `aria-busy` and one polite "Loading transcript…" announcement. The skeleton is
  hidden from assistive technology and animates only when the reader has not
  asked for reduced motion.
- A failed load shows the alert and a Retry action; it never falls through to
  "No messages yet", which would claim the transcript is complete.
- A running session with no messages yet reads "The agent is running, but no
  messages have been written yet." with a Retry action, not the empty copy. One
  automatic re-read follows after a short delay, once per session.
- The empty state appears only after a successful load returns no messages. The
  "Send the first prompt below" half is dropped when the provider cannot send.
- Creating a session with a prompt no longer navigates away when that prompt
  fails: the panel stays, the error is visible, and it offers Retry prompt and
  Open session.
- No new tokens, radii, or type roles.

## Automation templates panel (2026-11-18)

- A **Templates** panel sits between Watchers and Approvals in Settings →
  Automation. It lists the file-configured recipes; the panel still never edits
  config.
- Each row shows the template name (16px card title role is not used here; the
  row uses the existing 14px `settings-device-name` and 11px detail), then
  `id · providerID`, plus `· first prompt` when the template sends one.
- **Start** is a quiet `.btn small` row action, matching Pause, with an
  accessible name of `Start <name>`. It creates the session and sends the
  prompt, ignores pause, dry run, budgets, and quiet hours, and opens the new
  session. While it runs the row reads `Starting…`.
- Empty state: `No templates configured. Add automation.templates in the hub
  config.` Loading state: `Loading templates…` only before the first view.
- A first-prompt failure keeps the panel, shows the error, and offers **Open
  session**; there is no retry, because the session already exists.
- Rows wrap at ≤760px with the existing `.automation-list` rule; no new
  responsive behavior.
- Reason codes in approvals and recent runs render as one plain sentence. The
  mapping lives in `apps/web/src/app/automation-copy.ts`; an unknown code
  degrades to the code with spaces.
- No new tokens, radii, type roles, routes, or navigation.

## Session assistant dock (2026-11-20)

- The chat topbar gains one quiet `.btn small` **Ask** action between the
  title block and Details. It renders only when the hub reports a configured
  assistant (`GET /api/v1/assistant/status`, `enabled: true`); a hub without a
  model shows nothing.
- Ask opens a 400px right-hand panel fixed below the topbar, from the topbar
  edge to the viewport bottom. Opening it closes Details, because both are
  right-side panels and two would overlap; the reverse also holds.
- At 760px and below the panel is full-width. It is not a bottom sheet: the
  composer sits on the viewport floor and the transcript fills the rest.
- The header carries a 16px `Assistant` title, the session title at 11px muted,
  a `This session` scope chip at 10px uppercase, and a 44px close control.
  There is no second page heading.
- The log is a `role="log"` polite live region. Turns use two roles only:
  `You` and `Assistant`, both at 10px uppercase; the answer text is 14px/1.6
  with `white-space: pre-wrap`. Usage, when the model reports it, is a 10px
  tabular-figures line under the answer.
- The empty state is one muted sentence plus three quiet suggestion buttons
  (`Why is this stuck?`, `What changed most recently?`, `Draft a reply to this
  session`). They are 40px tall, `--surface-2`, and only appear before the
  first turn.
- The composer is a two-row textarea with one primary `Ask` button. Enter sends,
  Shift+Enter adds a line. While an answer streams, the primary action is
  replaced by a quiet **Stop**. The textarea is disabled until the thread has
  loaded, and its placeholder says `Reading this session…` in that state.
- The footer carries one 10px uppercase line, `Read-only · no writes`. This is
  the product promise of M1 and it is always visible.
- Streaming shows the partial answer with a 6px accent caret; the caret is
  hidden from assistive technology, and the text itself is announced through
  the polite log.
- Errors render as a 12px danger line inside the log, below the last turn. A
  stopped answer keeps its partial text and shows `Stopped` as the turn error.
- Escape closes the panel. Focus moves to the composer when the panel opens;
  closing returns focus to the Ask action.
- No new tokens, radii, or type roles. The panel reuses the surface, border,
  radius, and control grammar of the details panel.

## Assistant write confirmations (2026-11-20)

- The assistant stays read-only unless the hub config sets
  `assistant.allowWrite`. The footer says `Read-only · no writes` when it is
  off and `Writes need your confirmation` when it is on. There is no third
  state and no auto-send mode.
- When allowed, the model may propose exactly one action per answer. The
  proposal is a card inside the assistant turn, not a dialog and not a banner:
  - a 10px uppercase head, `Needs your confirmation` on the left and the
    outcome on the right (`Sent`, `Answered`, `Stopped`, `Cancelled`,
    `Failed`);
  - one 12px sentence that states exactly what would happen;
  - `send`: the proposed message in an editable 3-row field, 14px on desktop
    and 16px on mobile;
  - `answer`: the resolved choice as read-only text;
  - one primary action (`Send`, `Answer`, `Stop turn`) and one quiet `Cancel`.
- The card is a left-accent surface: 2px `--accent` while pending,
  `--success` when done, `--danger` when failed, `--border-strong` when
  cancelled. The status word is always present, so state is never color-only.
- While a card is pending, the dock composer is disabled and its placeholder
  says `Decide the action above first…`. One action at a time is a product
  rule, not a layout accident.
- A failed proposal stays visible with its error in 12px danger text. It is
  not silently dropped, and it has no buttons.
- The card reuses `.btn small`, the card radius (8px), and the existing
  surface and border tokens. No new tokens, type roles, or radii.
- **Cancel always works.** It is a local state change, so it is not gated by
  `allowWrite`. If writes are turned off while a card is pending, the primary
  action is replaced by `Writes are disabled. Cancel to unlock the thread.`
  and Cancel stays available. A pending card can never strand a thread.
- **One decision.** A confirmed action is reserved before it executes; the card
  reads `Working…` and offers no second action until it resolves. A second
  device gets `409`, not a second send.
- The card head names the action kind (`Send`, `Answer`, `Stop turn`) and the
  right side names the outcome (`Sent`, `Cancelled`, …). The state is never
  printed twice.
- Writes are audited to `dataDir/assistant-audit.jsonl` with the thread, turn,
  action id, kind, session ref, event, outcome, duration, model, and a SHA-256
  plus length of the confirmed payload. Message text is never written to the
  audit.

## Assistant evidence line (2026-11-20)

- Every assistant turn created from now on carries one 10px metadata line
  under the answer: `Read 8 turns · 1 attention item · 3252 in · 94 out`.
- It states what the run actually read after the context budget: the number of
  transcript turns included, how many older turns were omitted, how many
  attention items were in the context, and the model's token usage when
  reported.
- `older omitted` appears only when the budget dropped something. That is the
  line that makes a partial answer look partial, which is the point.
- It is static text in the existing metadata role. No chip, no expansion, no
  "what the model saw" panel; that would be a debugging tool, not a trust line.
- Turns written before this revision simply have no line. There is no backfill.

## Approval state corrections (2026-11-20)

- A pending card with writes disabled replaces the primary action with
  `Writes are disabled. Cancel to unlock the thread.` and keeps Cancel. Cancel
  is a hub-state change, never a provider write.
- A decision in flight renders `Working…` in place of the buttons. The dropped
  state names the verb on the left (`Send`, `Answer`, `Stop turn`) and the
  outcome on the right (`Sent`, `Cancelled`, `Failed`), never the same word
  twice.
- No layout, token, radius, or type-role change: these are states of the
  existing card.

## Thread time markers (2026-11-20)

- The dock is a conversation that survives days, so it says so. The first turn
  of each local day is preceded by a 10px uppercase label between two
  `--border-subtle` hairlines: `Today`, `Yesterday`, or `Mon, Nov 18`.
- Each turn's role line carries a right-aligned `HH:MM` at 10px muted with
  tabular figures. The role stays left; the time never competes with it.
- The evidence line gains the session's own timestamp, not the answer's:
  `Read 8 turns · session as of 09:12 · 3252 in · 94 out`. When the session
  last changed on another day it reads `session as of Nov 19, 18:40`. This is
  how a stale answer announces itself.
- No new tokens, radii, type roles, or controls. The markers are metadata in
  the existing 10px role.

## Evidence line: failures (2026-11-20)

- The evidence line gains one clause when the recent tail contains failed
  commands or tools: `1 failure`. It sits after `Read N turns` and before
  `session as of …`.
- It is a count, not a link. The answer's prose says what failed; the line says
  whether anything did, so "nothing is wrong" is never asserted from a context
  the reader cannot see.
- No new tokens or controls.

## Evidence line: history (2026-11-20)

- When the answer used a provider compaction, the line gains `history <date>`
  after `session as of …`: `Read 3 turns · session as of 04:05 PM · history Nov
  19 · 3561 in · 48 out`.
- A compaction from today shows a bare time; older ones show `Nov 19`, matching
  the session stamp's rule. The model's prose may also cite it, but the line is
  the part that cannot be forgotten.
- No new tokens, controls, or layout. The read that produces the compaction is
  bounded (2 s per page, stale-while-revalidate), which is invisible in the UI.

## Permission prompts (2026-11-20)

- The assistant may explain a pending permission prompt. It may not answer one.
  A question whose `risk` is `destructive` or `sensitive` produces a failed
  proposal, not a confirmation card: `This is a permission prompt. Answer it in
  the Inbox, where the command and its risk are shown.`
- The failed card keeps the provider's question, choices, and risk visible, and
  adds one link, `Open the Inbox`, to `/inbox?filter=question`. There is no
  primary action.
- For `normal` questions the card shows the provider's question text and its
  choices, with the chosen choice marked by the accent border. The primary
  action names the effect: `Answer "main"`, not `Answer`.
- The model's summary is no longer the only description of an answer. The
  question and choices are a snapshot taken from the live prompt at proposal
  time and pinned to its revision.
- No new screen, token, or type role. The blocked state reuses the danger text
  and a quiet link.

## Expired actions and interrupted runs (2026-11-20)

- A pending action that nobody decides within 24 hours becomes `Expired`. The
  card keeps its question and payload, loses its buttons, and shows the reason
  in 12px danger text. It is a hub-state change, audited as `expired`.
- A thread is never evicted while it holds a pending or deciding action. When
  the 40-thread cap is reached, the least recently used unlocked thread goes.
- A run lives in memory. If the hub restarts mid-answer, the thread's last turn
  is a question with no answer; at boot the hub appends one assistant turn
  whose role line reads `The answer was interrupted by a hub restart.` No
  buttons, no retry, and the composer accepts the next question.
- Expired and interrupted states reuse the existing error treatment: 12px
  danger text, no new controls or tokens.

## Project and global scopes (2026-11-20)

- The dock's scope chip is a button when the session belongs to a project:
  `This session` ↔ `This project`. A global thread shows a static `All
  sessions` chip. There is no new screen and no rail destination.
- The Overview topbar gains one **Ask** action that opens the global thread.
  It appears only when the assistant is configured.
- Both scopes are read-only: the footer reads `Read-only · no writes`, the
  composer has no action cards, and the service does not offer the action tool.
- The evidence line names what was read: `Read 12 sessions · 7 older omitted`
  for a project, and `1 attention item · 1 running` for global. It never claims
  a transcript was read at these scopes.
- Project context is session metadata plus that project's inbox, capped at 12
  sessions. Global context is the inbox, running sessions, 24-hour errors, and
  a project rollup. Neither includes transcripts.
- The scope chip only appears when the scope exists: no project, no toggle.

## Targeted sends from project and global (2026-11-21)

- Project and global contexts gain `SEARCH` (transcript hits) and, when the
  question names a session ref or `/sessions/<ref>` URL, `TARGET SESSION` with
  its metadata and last few text turns. Global also lists a 12-session index.
- The model may propose **one** `send`, only to a session present in that
  context: the index, the search hits, the target, or (project) the project's
  sessions. The ref is validated at proposal time; anything else fails.
- The card shows the target above the message: `To: Fix auth race in gateway`, and
  the primary action reads `Send to "Fix auth race in gateway"`. Confirm, cancel,
  and the 24-hour expiry are unchanged.
- These scopes still cannot `answer` a question or `interrupt` a turn. The
  permission-prompt rule is unchanged.
- The footer reads `Writes need your confirmation` whenever writes are enabled,
  at every scope.
- A model 5xx now reads `The assistant model is unavailable right now — it may
  still be loading or the GPU is busy. Try again.` instead of a bare status.

## Cross-session search in every scope (2026-11-21)

- Any assistant thread may answer "where does this work live?" It searches all
  sessions: transcript and title hits from the search index, plus metadata
  (project, directory, model, agent, ref). Metadata is what finds "the GPU
  orchestrator" when the words never appear in a message.
- A `SEARCH (other sessions, untrusted)` block lists up to five hits with the
  session title, ref, and a snippet. The session scope can name another session
  but cannot read its transcript from that thread; it says so.
- The evidence line gains `N search hits` when the context carried any.
- Search only runs when the question has meaningful terms; "what needs me" and
  "what is this session doing" do not query the index.
- No new controls, tokens, or screens. The block is prompt data plus one
  metadata clause.

## Assistant model and activity (2026-11-21)

- The **composer row** carries a model chip at 11px with the active model and a
  caret, below the textarea, where the chat's own model control lives. The
  header stays title + scope + close. The chip opens a listbox that names its
  source (`Models from <host>/<path>`) and lists the models the configured
  endpoint reports; choosing one applies to the next question in this thread. Past answers keep
  the model that wrote them. The chip is disabled while a run is in flight.
- The activity block mirrors the chat exactly: a toggle row (`AGENT ACTIVITY`,
  step count, errors/running, time, chevron), a 4px dot texture when collapsed,
  and the 49px tile grid when expanded. Selecting a tile opens its detail
  inline. Kinds: `read`/context, `search`, `think`/history, `model`, `tool`.
  `model` is the one added kind, in `#a9bdff`; tool status uses the existing
  success/warning/danger semantic colours.
- Steps are hub facts, not model prose: what was read, the search query and hit
  count, the compaction date, the model with token usage, and any tool call.
  They are emitted live over SSE and persisted on the turn.
- A per-thread model change does not rewrite history. The evidence line keeps
  its trust clauses; token counts live in the activity detail.
- **Global assistant is a modal `<dialog>`**: centred 560px, backdrop, native
  focus trap and Escape, bottom sheet at 760px and below. Session and project
  threads stay in the right dock, because the transcript they cite must remain
  visible. The header icon names the scope: bot (session), layers (project),
  globe (global).
- No new screen, route, or token. The dialog reuses the dock's surface, radius,
  and controls.

## Assistant endpoint settings (2026-11-21)

- Settings gains an **Assistant agent** panel, full width above Reply
  assistance: enable, allow confirmed writes, OpenAI-compatible base URL,
  model (with a datalist from Load models), context messages, timeout, API key,
  and one save.
- `Load models` reads the saved endpoint's `/models`; `Test connection` sends a
  one-token completion with the unsaved form values and reports status, model,
  and latency. Neither saves.
- The key follows the reply/transcription pattern: masked, never returned, and
  cleared with an explicit action. `hasApiKey` drives the badge.
- The dock's model menu gains one quiet `Change endpoint` link to Settings.
- Settings are runtime-owned; the config file seeds the panel on first boot and
  remains the fallback for an empty endpoint. A save applies to the next
  question without a restart.
- No new screen, route, token, or type role. The panel reuses the existing
  assistant settings form grammar.

## Activity order and parity (2026-11-21)

- Activity renders **before** the answer prose, because the reads, search, and
  model call happened first. During a run the live steps sit above the
  streaming text, so "Reading…" is preceded by what is being read.
- The block uses the chat's values, not a lookalike: 49px tiles, 18px icons,
  the same `read`/`search`/`think`/`tool` icon map, a dot only while running or
  failed (never a green dot on a completed step), and `data-status` for the
  semantic colour.
- The selected step's detail is a full-width row inserted after the tile's row,
  not a strip under the grid. Arrow keys move between tiles; each tile carries
  `aria-expanded` and a label with its status and detail.
- No separator line or extra padding inside the dock; the chat's block rhythm
  applies unchanged.

## One activity renderer (2026-11-21)

- The chat and the dock render the same `ActivityItem` through the same
  `ActivityTiles`. Only the adapters differ. A second grid was the source of the
  v1.37 drift, so it is removed rather than kept in sync by hand.
- Hub kinds reuse the tool families' muted hues: `context` reads as `read`,
  `history` as `think`, `model` as `subagent`, `tool` as `execute`. No new
  palette and no new tokens.
- A step's tile label prefers a count (`20 turns`, `5 hits`) over its duration.
  The duration remains the fallback and the model step's label.
- A step details in the chat's `activity-step` panel: status pill, label, short
  value, duration, close. The dock shows recorded metrics as rows; the chat
  keeps its preview, diff, and prev/next because provider parts carry them.
- A cancelled step is a quiet dot and a neutral status pill. It is neither
  success nor failure.
- A child step indents one step (`--space-3`) inside the same grid; it is not a
  nested grid.

## Retrieval in the activity block (2026-11-21)

- A session answer no longer receives the transcript in its prompt. It reads
  turns through four read-only tools, and every call is a `tool` step in the
  same activity block: `Searched transcript` (`5 hits`), `Listed tool calls`
  (`40 calls`), `Read turns 9–9`, `Read output · shell` (`1 turn`).
- No new kind, icon, or colour: retrieval is a tool. It uses the `tool` family
  (`code` icon), the existing tile, the existing detail panel (recorded
  metrics), and the existing dot rules.
- The tile label prefers the count it produced (`3 turns`, `5 hits`,
  `40 calls`), not its duration; a 1 ms search that found the answer is the
  point.
- The evidence line grows one clause: `Read 3 turns · 5 tool calls · session as
  of …`. A turn read by a tool counts once, however it was found.
- The model step spans the whole loop, so the block reads: `Model` (total
  time), then the reads it made, then the answer.
- The opening activity the user already knows — context, history, search — is
  unchanged. Retrieval steps follow them, in call order.
- A transcript read states its boundary in the same detail line: `whole
  session, turns 1..N`, or `turns -3..N (read back 4 older turns); older turns
  not loaded (back-page budget reached)`. Turn 0 and below are older than the
  initial window; a number cited earlier never shifts.

## Cross-session retrieval (2026-11-21)

- Project and global threads reuse the `tool` tile and the model/read rhythm of
  the session scope. The only visible difference is the detail line, which
  names the session: `Fix auth race in gateway · turn 42 · #0`.
- `Listed sessions` shows the reachable size (`200 sessions`); the overview's
  `SESSIONS` index remains a 12-item summary in the prompt.
- A read outside the thread's scope is refused and becomes an error-free
  `Read session` step with "outside this thread's scope"; it is not a failure
  dot, because the assistant did nothing wrong.
- A paged cross-session search reports its window in the step detail
  (`10 of 14 hits · more available`) and the step panel carries the matched
  total. The tile, grid, and colours are unchanged.
- No new kind, icon, colour, or token.

## Media in messages (2026-11-22)

- A `file` part with audio or video MIME renders a native player in the
  message: `controls`, `playsInline`, `preload="metadata"`, max 720×480 on
  desktop, full width below 760px. It uses the image attachment's `figure`
  grammar, not a new card.
- Markdown `<video>`, `<audio>`, and `<source>` are resolved through the same
  `resolveSessionResource` pass as `<img>` and `<a>`. A relative session path
  becomes a proxy URL; a path on the hub origin was the failure mode.
- Media is served with `Accept-Ranges` and `206`/`Content-Range`, so the
  player can seek. Documents keep the 20 MB cap; audio and video get 256 MB.
- Clicking a media mention opens the same preview sheet as an image, with a
  native player; it streams through a short-lived, path-scoped preview ticket
  (a media element cannot send the hub token) and never starts a download.
- An inline `<video>`/`<audio>` in a message is hydrated the same way: the
  session path is swapped for a ticket URL before the element loads.
- No new colour, type role, radius, or spacing token.

## Assistant answer rendering (2026-11-22)

- The activity block and the evidence line are unchanged. The answer below them
  is rendered with the chat's Markdown renderer: headings offset by one, lists,
  tables, fenced code, inline images, `<video>`/`<audio>`, and Mermaid.
- A file mention in an answer is the same quiet button as in a message and
  opens the same preview sheet, when the thread has a session directory.
  Preview tickets, the 256 MB media cap, and the ten-minute renewal apply
  unchanged.
- A project or global thread has no single session directory, so its answer
  keeps the text, code, links, and tables but turns no mention into a button.
- The user's question stays plain text: it is a prompt, not prose to read.
- Streaming keeps the 6px accent caret, now at the end of the last rendered
  block. The caret stays decorative and the log stays a polite live region.
- No new type role, colour, radius, or spacing token. Answer text remains
  14px/1.6 on `--sidebar`.

## Undo and redo (2026-11-23)

- The composer bar carries one quiet `Undo` text action before the context
  chip. It is capability-gated on `undo`/`redo`, hidden when there is no turn,
  and disabled while the agent runs. It is 28px on desktop and moves into `⋯`
  at 760px and below, where it is 44px.
- Undoing a turn stages a banner above the composer: `Undo staged`, a muted
  detail (`No files changed`, `N files changed, not restored`, or `Last turn
  hidden`), and the `Redo`, `Show prompt`, and `Show files` actions. Redo is
  not a second always-visible control.
- The undone turn leaves the transcript. Its prompt replaces the draft only
  when the draft is empty; otherwise the draft is kept and `Show prompt`
  offers `Insert prompt`. This keeps typed text safe.
- Undo is conversation-only in v1. Changed files are listed as information
  with a text status and the semantic status tone; no file is written,
  restored, or removed.
- Send accepts the staged undo: OpenCode commits the revert, Open WebUI
  branches from the current message. The hint says `Sending accepts the undo`
  or `Sending starts a new branch`.
- No new type role, spacing step, radius, colour, or icon. The banner uses the
  existing surface, strong border, and 8px control radius. There is no global
  `Ctrl/Cmd+Z` binding; it stays with the textarea.

## OpenCode file restore and Open WebUI gating (2026-11-23)

- Undo remains conversation-only by default. The banner's file list now comes
  from OpenCode's read-only turn diff, so it is accurate before anything is
  written.
- `Restore files` is an opt-in, danger-toned action shown only when the turn
  changed files and the provider advertises `restoreFiles`. It opens an inline
  confirmation that names the count, warns that current edits to those paths
  may be overwritten, and states that Redo restores both conversation and files
  to how they were when the turn was undone. Cancel is focused first.
- After a successful restore the banner reads `N files restored`, the action
  disappears, and Redo still restores the conversation and the files.
- No new type role, spacing step, radius, colour, or icon. The confirmation
  uses the existing danger token, border, and 8px control radius; its actions
  are 28px on desktop and 44px on mobile.
- Open WebUI 0.13.0 repairs a non-leaf `history.currentId` to the last
  descendant on every read, so branch-only undo cannot persist. Its adapter
  advertises `undo: false`; the web client shows no Undo control. The
  `mode: "branch"` contract and its `Last turn hidden` copy stay reserved for a
  future native path. The hub does not delete Open WebUI messages.

## Code block copy (2026-11-24)

- Every fenced code block gets a 28px header: the language in the 10px uppercase
  mono role on the left, and a quiet `Copy` action on the right. The header
  sits on `--surface-2` with a `--border-subtle` divider; the code panel keeps
  `--bg`, the 8px control radius, and horizontal scrolling.
- Copy copies the code without the fences. Success reads `Copied` in the
  existing success tone and announces "Copied to clipboard"; failure reads
  `Copy failed` in the danger tone. Both reset after two seconds.
- The action reuses `.message-action` metrics: 28px desktop and 44px mobile,
  with the header at 44px on mobile. No new type role, spacing step, radius, or
  colour. Mermaid source blocks use the same header and hide with the source
  when the diagram renders.
- The prototype does not model Markdown code fences; the production renderer is
  covered by the assistant e2e instead.

## Preview roots and recorded artifacts (2026-11-24)

- File previews keep the same sheet and renderer. The gate is now the union of
  the session directory, the OpenCode project canonical directory, its saved
  worktrees, its sandboxes, validated lineage roots, and exact write/edit/read
  tool artifacts.
- Worktree roots come from the provider, so worktrees under the OpenCode data
  directory and elsewhere are covered without a manual list. The session
  directory is only added when the provider has no project metadata; an
  arbitrary client-created directory does not widen the scope.
- A recorded artifact outside every root is previewable by exact path. Its
  parent directory is the provider location for that one read, and its preview
  ticket is exact-file only. A file under a root keeps the directory-scoped
  ticket for HTML assets.
- `files.previewRoots` is the host-only operator escape hatch for scratch roots.
  It has no settings API and is never derived from message prose. Unknown paths
  stay plain text or fall back to the provider.
- No new type role, spacing step, radius, colour, or icon. No new panel; the
  only UI change is which mentions become buttons.

## Inline media through the file route (2026-11-24)

- Inline Markdown images, video, audio, and session-file links no longer build a
  direct provider `/api/fs/read` URL. They use the same validated `/files`
  route (images and downloads) or preview ticket (media) as the file sheet.
- Relative paths stay anchored to the session. Absolute paths must be under a
  preview root or exactly match a recorded tool artifact; the hub revalidates
  before reading. An unknown absolute image becomes the existing missing-image
  placeholder, and an unknown link stays plain.
- Images load as authenticated blobs; they do not expose the provider address.
  HTML and media keep the same ticket rules: directory-scoped under a root,
  exact-file outside one.
- No new visual token, panel, or control. The image and link grammar is
  unchanged; only the transport is stricter.

## Composer wrap and G2 bridge accessibility (2026-11-25)

- The composer's Agent/Model/Reasoning group wraps inside its own row when
  Undo and the hint would otherwise clip the last select. It no longer relies
  on a hidden horizontal scroller, and the selects stay visible at 1440px with
  Undo present. The hint keeps its nowrap role and its full width; its idle
  copy is the short `Ctrl/⌘ Enter`. Undo stays in place on desktop.
- The G2 phone bridge removes the viewport zoom lock, so pinch zoom works.
- Bridge controls use the strong border `#5f6878` (3.18:1 against the panel).
  Faint notes move to `#8b95a5` (5.9:1) and muted copy to `#aab4c3` (8.5:1),
  meeting the 3:1 control and 4.5:1 text floors.
- Bridge disclosure rows are 44px targets. The fallback keyboard is named
  `Reply to the current session` for screen readers. The connected strip names
  the hub as `Connected · <host>` and truncates a long host with an ellipsis.
- The G2 surface stays fixed dark and the glasses framebuffer is unchanged. No
  new type role, spacing step, or radius; the stronger border and lifted text
  tones reuse the documented contrast floors.

## Answered questions in the transcript (2026-11-25)

- A completed provider `question` tool call renders after the assistant text as
  a read-only Question card instead of a collapsed activity step. The card
  carries the existing `Question` badge, `Answered`, the answer time, the
  provider header, the prompt, and an `Answer` or `Selected` block.
- One answer is a line of text; a multi-select answer is a bulleted list; a
  tool call with several questions separates them with a 1px rule. A question
  with no recorded answer reads `No answer recorded`.
- The card stays in provider part order and is not interactive. Pending
  questions keep the inline form at the end of the transcript; other tools keep
  the activity block.
- The card uses existing tokens: 1px border, 2px accent inset, 12px card
  radius, 8px inset radius, 10px uppercase labels, 11px metadata, and 14px
  prompt/answer text. No new type role, spacing step, or control.

## Jump lane (2026-11-25)

- The Jump to latest / Input needed pill leaves the floating bottom-right
  overlay. It gets a reserved footer lane inside the transcript frame, below
  the scroll area and above the composer.
- The lane is present while the transcript is scrollable, not only while the
  pill is visible. The pill still fades and lifts with opacity and transform;
  at the bottom it is inert, `aria-hidden`, and removed from the tab order, and
  the lane clears its top border without collapsing. Scrolling never moves the
  composer or reflows the transcript.
- Desktop uses the 32px pill with 4px lane padding and a 16px gutter. Mobile
  uses the 44px target with 4px padding and a 12px gutter. The panel bottom
  padding drops from 48px to 16px.
- The pill never covers a message, media, or an action row. This supersedes the
  earlier floating right-gutter and 48px bottom-inset descriptions. No new type
  role, spacing step, radius, or colour.

## Prototype resync (2026-11-25)

- The static prototype now matches the shipped shell: one page title in the
  topbar, no second chat title, the static `Reply…` placeholder, the 1320px
  content field, an Overview without the unrelated session-details column or
  session sidebar, stacked usage rows below 1100px, a four-column Sessions table
  without duplicate status pills, provider machine/version text hidden at 480px
  and below, an inline New session panel, and a mobile composer `⋯` sheet that
  keeps Undo available.
- The prototype includes one fenced `sh` block with the language/Copy header so
  the code-block copy pattern has a visual reference.
- No product code, token, route, or interaction changed. The screenshots were
  regenerated and the brand manifest refreshed.

## P2 polish (2026-11-25)

- Question choice fieldsets reset the native border, margin, and padding. The
  10px legend remains the field title; option rows are the only bordered
  choices.
- Markdown video and audio in messages are block-level. Video is capped at
  720x480 and audio at 480px wide, so neither exceeds the message column at
  320px.
- Undo: **Show prompt** is hidden while the composer draft already equals the
  restored prompt; prompts with attachments still expose it. The mobile
  composer menu shows why Undo is disabled while the agent runs. The restore
  confirmation is a group, not a modal alertdialog, cancels on Escape, and
  returns focus to the **Restore files** opener.
- The Inbox toolbar gains the same page-level **New session** action as
  Sessions; it opens the inline panel. The mobile IA no longer calls it a
  floating button.
- No new type role, spacing step, radius, or colour.

## G2 glasses control panel (2026-11-25)

- The phone bridge exposes a user-facing **Glasses control** panel below the
  phone keyboard. It shows the live screen preview and Up / Down / Select /
  Back buttons, so the phone can stand in when the ring isn't available.
- The controls are 44px targets; the preview caps at 220px. The panel sits
  before the Symbol guide and Developer tools.
- Developer tools now hold only bridge diagnostics and the reply audit. The
  glasses preview and simulator controls are no longer hidden there.
- No new type role, spacing step, radius, or colour.

## G2 preview mirror and touch control (2026-11-25)

- The glasses preview is a fixed 2:1 frame matching the 576×288 display.
  Header, body, and footer use the glass container proportions; the body keeps
  the app's 54-column wrapped lines and clips instead of reflowing. A screen
  change never changes the frame height.
- The preview renders the actual list rows and current selection, not just the
  summary. Tapping a row opens it; Up / Down move the selection and
  Select / Back remain the precise fallback. The four controls stay 44px.
- The panel names the glasses bridge status and pulses the phone on an action
  where vibration is available. This supersedes the v1.53 220px preview cap.
- Developer tools still holds only bridge diagnostics and the reply audit.
- No new type role, spacing step, radius, or colour.

## G2 preview gestures and full-screen control (2026-11-25)

- Swipe up or down on the glasses preview to move the list or scroll chat.
  Tapping a row opens it; double-tapping the preview goes back. A 260ms
  single-tap delay distinguishes a row tap from a double-tap, and a completed
  swipe suppresses the trailing click.
- An Expand action opens the same control panel full-screen: fixed viewport,
  body scroll locked, page siblings inert, and Close or Escape returns focus to
  the Expand button. The preview and 44px pad centre at up to 720px; landscape
  gives the larger mirror.
- Every list is an app-owned marker list of six lines. The host owns the native
  list selection, so lists render as text rows with a `›` marker. The window
  stays fixed while the marker moves and shifts one row only at an edge. Marker
  moves update the body in place. The visible body does not capture input; a
  one-line capture container owns the gestures, so the firmware cannot scroll
  the text. Generic scroll still scrolls chat.
- Haptics and the bridge status remain. No new type role, spacing step, radius,
  or colour.

## Route data: stale-while-revalidate (2026-11-25)

- Overview usage, Inbox, Sessions, and Search keep their last successful data
  per screen, not per history entry. Returning to a screen renders that data
  immediately and revalidates it in the background. The Inbox filter and the
  New session overlay reuse the screen's cache; Search caches each query,
  filter, and scope combination separately.
- Cached empty data is not final while a refresh is in flight. The empty panel
  reads `Checking for requests…`, `Checking for sessions…`, `Checking messages…`,
  or `Checking usage…` instead of the settled empty copy. A cold screen keeps
  the existing `Loading…` state.
- The revalidation signal is one 2px `--accent` indeterminate line pinned to
  the bottom edge of the topbar (54px desktop, 52px mobile), over the existing
  border. It adds no height, padding, or content, so a route switch never
  shifts the title, toolbar, or content.
- The line appears only for a background revalidation of cached route data,
  including a manual Refresh that has cached data to keep. The 15-second Inbox
  poll, live-event refreshes, and Load more stay quiet.
- A visually hidden polite status reads `Refreshing data` while the line is
  active; the line itself is `aria-hidden`. With reduced motion the line is a
  static full-width accent at 60% opacity, not a sliding bar.
- A failed refresh keeps the cached content and shows the existing inline
  alert or the Sessions `Offline · showing the last synced list` note. It never
  replaces cached data with an empty state or a skeleton.
- The static prototype stays unchanged: revalidation is a transient app state,
  and the app is its visual reference.
- No new type role, spacing step, radius, or colour.

## Transcript stale-while-revalidate (2026-11-25)

- A session transcript keeps its last loaded window in memory, per session.
  Returning to that session paints the window immediately and refreshes the
  latest page in the background. A cold session keeps the transcript skeleton.
- The cache is bounded: the six most recently read sessions and the newest 300
  messages in each. Older messages stay reachable through the existing
  **Load older messages** control. When the cap drops the front of the window,
  the pagination cursor re-anchors from the latest page; id-based deduplication
  keeps a re-fetched page from repeating rows.
- The transcript's existing empty state is not final while the background read
  is in flight: it reads `Checking for messages…`. The running-session waiting
  state and the cold skeleton are unchanged.
- The transcript reuses the v1.56 topbar line and `Refreshing data` status; it
  does not add a second indicator. The transcript panel is `aria-busy` while
  the cached read is revalidating, and the cached rows stay in place.
- Optimistic sends and queued rows are never cached. A failed refresh keeps the
  cached window and shows the existing alert; a provider 404 drops the cached
  transcript with the rest of the session. Signing out clears both the route
  cache and the transcript cache.
- No new type role, spacing step, radius, control, or colour.

## Assistant-issued MCP tokens (2026-11-26)

- The global **Overview assistant** can create, list, and reveal short-lived
  MCP tokens for an external agent when the thread is used by the owner. The
  session and project assistants do not offer these tools.
- The assistant action card and final answer print the token id, expiry, scope,
  and secret in a fenced block. The token is read-only by default, scoped to
  the narrowest provider/tool/session the request names, and limited to one MCP
  session.
- The token may be revealed again by id before expiry. Prior assistant turns
  redact the secret before the next model prompt, so the model cannot repeat it
  from memory; it calls `reveal_mcp_token` when the owner asks again.
- Expiry is checked on every MCP request. An expired or revoked token returns
  `401` even if its MCP session is still open. The hub stores the plaintext
  encrypted only until expiry; a hub restart invalidates issued tokens.
- The chat shows plain text/code blocks and existing tool-step labels
  (`Created MCP token`, `Revealed MCP token`). There is no new card, type role,
  spacing step, radius, or colour.
- The static prototype stays unchanged. The assistant chat is the reference.

## Paired device profiles and Access panel (2026-11-26)

- Paired sessions carry a device profile instead of a single full-access
  role. `phone` is the normal browser/phone profile: sessions, inbox, search,
  providers, settings, assistant, automation, notifications, local data, voice,
  and events. `g2` is the glasses profile: sessions, inbox, search, approvals,
  read-only providers/settings, voice, and events.
- Neither paired profile can create pairing links, read metrics, or
  create/reveal MCP tokens; those remain owner-only. `g2` cannot write provider
  credentials, settings, or automation configuration.
- Pairing links carry a profile. The G2 app requests `g2` when exchanging the
  code, so a standard phone link is downgraded for the glasses. A G2 link
  cannot be upgraded to `phone`. `oktoso pair --profile g2` creates an
  explicit G2 link.
- Settings gains an **Access** panel using the existing panel and detail grid:
  credential (Owner, Phone, or G2), scopes, expiry, and an Admin yes/no row.
  The note explains what the profile can do. Disconnect remains the single
  quiet action.
- Owner credentials show `Scopes: All`, `Expires: Never`, `Admin: Yes`.
  Paired sessions show a concrete expiry and `Admin: No`.
- The assistant tells a non-owner or non-global thread that MCP token
  administration needs the owner token and the global Overview assistant.
- No new type role, spacing step, radius, control, or colour.

## Pairing without a profile choice (2026-11-26)

- `oktoso pair`, the hub terminal `p` action, and the `/pair/<code>` page no
  longer ask for or display a device profile. Pairing is one action.
- The pairing code is generic. The client declares its profile when it
  exchanges the code: the G2 app requests `g2`; a phone or browser defaults to
  `phone`. The owner API still accepts an optional profile for advanced
  pre-restriction, but the normal CLI does not expose it.
- A G2 code cannot be upgraded to `phone`; a phone code can be downgraded to
  `g2`. The profile is visible after pairing in Settings → Access.
- No new type role, spacing step, radius, control, or colour.

## Cross-session handoffs (2026-11-26)

- An external agent proposes a handoff through `handoff_propose`; the tool is a
  proposal, never a send. The card appears in the source session’s chat above
  the composer. The owner edits, sends, or cancels it there.
- The card shows the target title, project/provider and ref, an editable
  message, the optional reason, and `Send handoff` / `Cancel`. Failed sends keep
  the message editable and show the error with `Retry handoff`; a sent card
  leaves with a polite notice. The textarea is 16px and actions are 44px on
  mobile.
- Approval calls the normal send path with a stable handoff idempotency key.
  The target receives a normal prompt and starts its own turn. No provider
  write happens at proposal time.
- Phone has the `handoffs` scope; G2 does not. A read-only MCP token may
  propose a handoff; sending still requires the owner’s confirmation.
- No new type role, spacing step, radius, control, or colour.

## Handoff card in the transcript (2026-11-26)

- The pending and failed handoff card moves from above the composer to the end
  of the source transcript, after messages and attention cards. It uses the
  inline attention/question card grammar: a `Handoff` type badge, the target
  title at the 16px card-title role, project/provider and ref metadata, an
  editable message, and `Send handoff` / `Cancel`.
- It scrolls with the transcript. When it arrives and the reader is at the
  bottom, the transcript scrolls to it. The 44px mobile actions and 16px
  textarea remain.
- No new type role, spacing step, radius, control, or colour.

## Sent handoff receipts (2026-11-26)

- A sent handoff stays in the source transcript as a read-only receipt. It
  keeps the `Handoff` badge, target title, project/provider and ref, reason,
  and the message as prose rather than an editable textarea. The status reads
  `Sent` in the success colour, the left rule turns success, and a tabular
  timestamp reads `Sent <date and time>`. There are no Send or Cancel actions.
- The transcript keeps the newest five sent receipts per session, plus every
  pending, failed, or sending proposal. Receipts are ordered with the other
  handoff cards by creation time. Pending and failed cards stay editable.
- The provider transcript remains provider-owned. A hub handoff is rendered
  from hub state and is not injected into the provider message list.
- No new type role, spacing step, radius, control, or colour.

## Question and edit/fork drafts (2026-11-26)

- Question and attention form fields keep a structured draft per attention
  item. Returning to the Inbox or the inline card restores the values after a
  route change or reload. The existing 12px hint line reports `Saving draft…`,
  `Draft saved`, or `Draft not saved` inside the fields.
- The edit-and-fork textarea keeps a draft per source message. Reopening the
  same message's edit control restores the typed text; Cancel discards it, and
  Save & fork clears it after copying the text into the new session's composer
  draft.
- Drafts reuse the existing session-draft endpoint with namespaced opaque keys
  (`draft:attention:<id>`, `draft:edit:<sessionRef>:<messageID>`). There is no
  schema, API, or storage migration; the existing local-data count, clear, and
  retention cover these slots.
- No new type role, spacing step, radius, control, or colour. The status lines
  use the existing hint/form-note role.

## Provider-visible handoff receipts (2026-11-26)

- Sending a handoff also queues a provider-supported synthetic receipt in the
  source session. OpenCode v2 stores it in the inbox with `resume:false`, so it
  starts no turn; the provider delivers it as a synthetic transcript notice
  when the session next runs. The source agent sees the receipt in its context
  at that turn.
- The receipt names the target and time, says no action is required, and
  includes the instruction the target received. The provider transcript label
  is the short `Handoff sent to <target>` description. The receipt is
  model-visible, so it is written as a status note rather than an instruction.
- The sent card shows `Session receipt queued for its next turn.` when the
  provider accepted the receipt. If the provider has no synthetic-message
  capability, or queueing fails, the send still succeeds and the hub receipt
  remains the record. A sent handoff can retry through
  `POST /api/v1/handoffs/:id/receipt`.
- This supersedes the v1.63 “not injected” note. The hub still does not
  fabricate a provider user message or alter the sent transcript; it uses the
  provider's own synthetic-notice API, which is delayed, model-visible, and
  explicitly not a turn.
- No new type role, spacing step, radius, control, or colour.

## Assistant handoff action (2026-11-26)

- The session and overview assistants gain a fourth action kind, `handoff`,
  beside `send`, `answer`, and `interrupt`. The model can draft a handoff after
  the user asks; it must not send without the confirmation card.
- The action card reuses the assistant write-confirmation surface. It shows
  `From: <source>` and `To: <target>` plus a faint project/provider/ref line,
  the editable instruction, an optional `Why` field, and `Send handoff` /
  `Cancel`. The hub resolves both sessions before showing the card; a missing
  target or self-handoff is a failed proposal.
- Confirming sends the handoff in one step. The card then reads `Handoff` /
  `Sent`, keeps the instruction and reason as prose, shows
  `Session receipt queued for its next turn.` when the source accepted the
  synthetic receipt, and links to the source session. The source chat keeps the
  sent handoff card.
- The action is discoverable as a fourth suggested question, `Draft a
  handoff`. The assistant asks for a missing destination rather than inventing
  a session ref.
- The card adds no type role, spacing step, radius, control, or colour. It uses
  the existing action card, metadata, textarea, button, and link grammar.

## Handoff receipts in time order (2026-11-26)

- Sent handoff receipts are merged into the transcript at their sent time, not
  appended after the last message. The hub rebuilds date separators from the
  combined timeline, so a receipt on a day with no provider message still gets
  one.
- Pending, failed, and sending handoffs stay at the end of the transcript as
  actionable cards. They are not receipts and are not interleaved; an action
  must remain at the reading edge.
- The assistant action card is unchanged. This revision affects the source
  chat transcript.
- No new type role, spacing step, radius, control, or colour.

## Pending handoffs abort on a new user message (2026-11-26)

- When a source session receives a new user message, every pending handoff
  proposal from that session is cancelled. The card leaves the transcript
  instead of lingering as a stale action. This applies whether the message came
  from the hub, the OpenCode TUI, the assistant, or automation; the hub watches
  provider message events.
- A user-message update only aborts proposals created at or before that
  message. An update to an older user message does not cancel a fresh proposal.
  This covers providers that re-emit the existing user message instead of
  sending a create event.
- Failed handoffs stay for explicit Retry; a handoff that is already sending is
  left alone. Sent receipts are unaffected.
- No new type role, spacing step, radius, control, or colour.

## Handoff cancellation notice (2026-11-26)

- When a pending handoff is cancelled, the transcript shows a quiet inline
  notice at the bottom: `Pending handoff cancelled because the session moved
  on.` for a new user message, or `Handoff cancelled.` for a manual cancel.
  The notice is 11px muted text on `surface-2` with a subtle border and a
  `Dismiss` action. It auto-hides after six seconds and is announced politely.
- The cancelled card itself leaves the transcript; the notice explains the
  disappearance without keeping a stale action. A failed handoff still stays
  for Retry, and a sent receipt is unaffected.
- The cancel reason is hub metadata (`manual` or `session-advanced`) and does
  not add a type role, spacing step, radius, control, or colour.

## Handoff provenance, evidence, and compact receipts (2026-11-26)

- A handoff may carry a compact `evidence` reference: a queue entry, log line,
  commit, or run ID. The transcript card and the assistant action card show it
  as an 11px faint `Evidence:` line. The assistant handoff card exposes an
  editable `Evidence (optional)` field beside `Why`.
- Agent-facing MCP calls record `createdBy: "agent"` and a caller ref; REST/API
  and assistant-action calls record `owner`. The visible card still says `From
  this session`; provenance is audit metadata, not another badge.
- The synthetic source receipt is compact: target, time, evidence, and “No
  action is required.” The full message, reason, evidence, title, and time stay
  in the provider message metadata for audit and future rehydration. The source
  agent no longer re-reads the whole instruction in its context.
- Sent handoff messages longer than 800 characters clamp to six lines with a
  `Show full message` / `Show less` disclosure. The full text remains in the
  card; only the visual height changes.
- No new type role, spacing step, radius, control, or colour.

## Message deep links and assistant references (2026-11-26)

- A chat route may carry `?message=<id>`. From search or an assistant reference,
  the client opens the session, pages older messages until the target is
  loaded, scrolls it into view, and highlights the row or its activity group.
- A focus bar below the transcript scroll region names the focused message and
  offers `Fork from here` when the provider supports fork, `Load older` when
  the message is outside the loaded window, and Dismiss. Forking before the
  message opens the new session.
- Search message rows keep the message identity and open the message rather
  than only the session. The session assistant attaches a **Referenced
  messages** list to answers built from search or read tools: a 10px uppercase
  label, 12px title, 11px role/ref/time, and a two-line excerpt. Selecting a
  source closes the dock and opens the message.
- The source list is a list of quiet rows, not a new card family. No new type
  role, spacing step, radius, control, or colour.

## Floating jump pill and stable chat scroll (2026-11-26)

- The Jump to latest / Input needed pill returns to a floating overlay at the
  bottom-right of the transcript, inside the transcript frame and above the
  composer. It is absolutely positioned and no longer reserves a footer row, so
  the visible transcript gains that height back.
- The pill is a direct absolutely positioned button with no background band or
  full-width divider, so no surface block covers the transcript underneath.
- The pill hides at the true bottom, so the newest message is not covered while
  reading there. While scrolled up, the pill floats over the content.
- New transcript pages and streaming updates only follow the bottom when the
  reader is within 80px of it; the previous 240px near-bottom threshold is
  removed. Scrolling up by more than one line no longer resets the transcript.
- Growing the composer while the reader is at the bottom pins the transcript to
  the bottom in the same layout pass. Typing a multiline draft no longer
  reveals the jump pill or moves the latest message out of view.
- Clicking Jump to latest re-pins after the smooth scroll settles. Streaming
  text or a newly loaded page growing mid-scroll cannot leave the pill visible
  just short of the bottom.
- Desktop keeps the 32px pill; mobile keeps the 44px target. No new type role,
  spacing step, radius, control, or colour is added.
- This supersedes the v1.50 reserved jump lane.

## Jump pill divider removed (2026-11-27)

- The full-width 1px rule above the Jump to latest pill is removed. The pill
  keeps its short surface fade and fades in over the transcript; no divider
  spans the reading column at any scroll position.
- This removes the last rule introduced with the v1.72 floating overlay. The
  pill still hides at the true bottom and still offsets above the message focus
  bar when one is present.
- No new type role, spacing step, radius, control, or colour.

## Transcript bottom inset (2026-11-27)

- The scroll panel's bottom inset drops from 16px to 8px. Top and side insets
  stay 16px on desktop and 12px on mobile; this is the transcript's own inset,
  not the jump overlay.
- The last message and its action row keep one spacing step of breathing room
  above the frame. The jump pill remains hidden at the true bottom.
- The change uses the existing `--space-2` step and adds no token, control, or
  colour.

## Last message bottom inset (2026-11-27)

- The last transcript message drops its own 16px bottom padding. Its action row
  now sits 8px above the frame instead of 24px (`16px message padding + 8px
  panel inset`). Inter-message spacing is unchanged.
- The change is scoped to `.chat-panel > .chat-message:last-child` and adds no
  token, control, or colour.

## Jump pill background band removed (2026-11-27)

- The `.chat-jump-band` wrapper is removed. The Jump to latest / Input needed
  pill is now a direct absolutely positioned button at the transcript's
  bottom-right; it has no surface gradient, padding band, border, or divider.
- The pill keeps its offset above the message focus bar, hides at the true
  bottom, and keeps the 8px transcript bottom inset and last-message rule.
- No new type role, spacing step, radius, control, or colour.

## Assistant composer and action drafts (2026-11-26)

- The assistant composer keeps one draft per scope: global, project, or
  session. Reopening the dock or returning after a reload restores the typed
  question. A successful ask clears it; a failed submit keeps both the text and
  the draft so the reader can retry.
- The action card's `send` or `handoff` message keeps one draft per action.
  It restores after a reload while the action is still pending, and clears
  after Send or Cancel succeeds.
- Both surfaces use the existing 11px hint role for `Saving draft…`,
  `Draft saved`, and `Draft not saved`. The composer meta row may wrap at
  narrow widths; no new type role, spacing step, radius, control, or colour is
  introduced.
- Drafts reuse the existing session-draft endpoint with namespaced keys
  (`draft:assistant:<scope>`, `draft:assistant-action:<actionID>`), so the
  existing local-data count, clear, and retention cover them.

## Assistant back and session-scope search (2026-11-27)

- Opening Ask pushes a history entry carrying the assistant scope and title.
  Browser back or the chat topbar back closes the dock and stays in the
  session. A reload starts with the dock closed; back and forward still restore
  the assistant entry from history.
- A referenced message opens as a new history entry. Back returns to the same
  assistant thread, so another source can be opened without asking again. The
  close control replaces the assistant entry instead of leaving it on the back
  stack.
- A session-scope assistant searches its own session and its lineage by default.
  It widens to all sessions only when the user explicitly asks for global or
  other-session search, asks which session holds something, or names another
  session. Project and global scopes keep their existing breadth.
- No new type role, spacing step, radius, control, or colour.

## Multi-step undo and redo (2026-11-28)

- OpenCode stores one revert boundary, not a stack. The transcript is the
  stack: undo moves the boundary one user turn earlier, redo one user turn
  later, and redo past the last turn clears the revert. The hub reports
  `canUndo` while a turn is staged when an earlier turn exists, and `canRedo`
  while a turn is staged. No new API field is needed.
- The composer action stays reachable after the first undo. It reads `Undo`
  when nothing is staged, `Undo more` when a turn is staged; in the `⋯` menu
  at 760px and below it reads `Undo last turn` or `Undo one more turn`. On
  desktop it is the first action in the cluster (before `Suggest`), matching
  where mobile groups it, not a separate control at the far left.
- The desktop composer bar is two rows: the Agent/Model/Reasoning fields take
  their own row, and the hint plus actions share the second. At the 672px
  composer width the three fields cannot share a row with four actions, and
  letting only the fields wrap produced a three-row stack with the actions
  beside it. The bar measures 70px instead of 85px.
- `Redo` remains in the staged banner and is pressed once per step. It is the
  rightmost action and stays pinned there: `Show prompt`, `Show files`, and
  `Restore files` appear to its left, so the target does not move between
  clicks. The banner survives until the last redo clears the stage, so undo and
  redo can alternate without losing the list of changed files.
- A draft that the previous undo restored is not user text: the next undo
  replaces it with the newly undone prompt. A draft the reader typed is kept,
  and `Show prompt` still offers `Insert prompt`.
- The prompt, files, and restore semantics are unchanged for one step; a
  multi-step undo lists the cumulative turn diff from the new boundary.
- No new type role, spacing step, radius, colour, or icon. Controls stay 28px
  on desktop and 44px in the mobile menu. Verification: the adapter unit test
  walks two boundaries forward and back, and the chat e2e sends two turns,
  undoes twice, and redoes twice at 390px.

## Composer density (2026-11-28)

- The desktop composer is one row: a context chip, icon-only secondary actions,
  and the Send button. Supersedes the two-row bar and the inline Undo action
  from v1.79.
- The chip names the agent and opens the existing Model & agent sheet, which
  owns Agent, Model, and Reasoning. The three inline fields are hidden on every
  width; the transcript header still prints project, agent, and model at rest.
- Suggest, Attach, Dictate, and Undo are 20px glyphs in 32px hit areas with
  stroke 2, `aria-label`, and `title`. Icons use `--muted`, not `--faint`;
  Send is the only filled control.
- The chip is a 36px control with 8px radius, 12px text, and 12px symmetric
  padding; the chevron points down because the chip opens a sheet. The sheet's
  selects drop the native arrow for the same 16px chevron, inset 12px, with
  40px of right padding so a long model name never runs under it.
- At 1100px and below the icons collapse into `⋯` before the running actions
  can clip, and the menu shows the full text with matching icons: `Suggest a
  reply`, `Undo last turn` / `Undo one more turn`, `Attach a file`, `Dictate`.
  At 760px and below the bar is chip + `⋯` + Send with 44px targets.
- Shortcut hints are removed from the bar, both idle (`Ctrl/⌘ Enter`) and
  running (`Agent running · Ctrl/⌘ Enter to steer`). The draft status is
  still the textarea's description and renders only while saving, saved, on
  error, or while a run/attachment/dictation is in progress.
- No new type role, spacing step, radius, or colour token. The chip reuses the
  pill radius and border-subtle; icons reuse `composer-voice`.
- Measured at 1200px and 849px: the bar is 44px (was 85px with three wrapped
  fields), one row, no horizontal overflow; at 390px it is 52px with chip,
  `⋯`, and Send. A running turn adds Interrupt/Queue/Steer and still reports
  zero bar overflow at 1100, 1000, 800, and 760px. Verification: the composer
  e2e asserts one row at 1440, the sheet fields on chip tap, the mobile menu
  labels, and the multi-undo flow.

## Composer balance and text Send (2026-11-28)

- Supersedes the v1.80 Send sizing and the action placement. The secondary
  icons move from the right cluster to the chip: chip, Suggest, Attach, Dictate,
  and Undo on the left; `⋯`, Stop, Queue, and Send on the right.
- The chip carries `Agent · Model` at rest. The model is the useful thing that
  fills the old middle gap, so the chip is measured at 165px for `Build ·
  Claude Sonnet` at 1200px instead of 72px for the agent alone.
- Send is a text button at every width: 88×44, 12px label, 16px horizontal
  padding, and the only filled control. The arrow glyph and the 32px icon
  square are removed. The label is `Send`, `Steer`, `Queue`, or `Sending…` as
  before.
- At 1100px and below the four icons collapse into `⋯`, the model drops from
  the chip while a run is active, and Stop collapses to the same 44px square
  used on mobile. This keeps Stop, Queue-in-menu, and the text Send on one row.
  Between 761px and 849px the chip is capped at 170px so a long agent/model
  label cannot push the actions past the bar edge.
- At 760px and below the bar is chip + `⋯` + Stop + Send; the chip shows the
  agent only and is capped at 96px. Send stays 88×44 with the text label.
- No new type role, spacing step, radius, colour, or icon. The chip keeps the
  8px control radius; the bar stays one row.
- Measured with the fake provider: bar 52px at every width (the 44px Send sets
  the height); 1200px idle chip 165, tools 112, Send 88×44, zero overflow;
  1200px running adds Interrupt/Queue/Steer with zero overflow; 1000, 900, 849,
  800, 761, 760, 390, 360, and 320px running report zero overflow with the
  model dropped below 1100px and a 44px Stop. At 390px the bar is chip 72,
  `⋯` 44, Send 88, and 8px gaps.
- Verification: the chat e2e asserts the chip text, the tools adjacent to the
  chip, Send's text/size/no-icon/right anchor at 1440px, the model drop and
  Send size while running at 1200/1000/800/760px, and the 88×44 text Send in
  the 390px stop cluster. The static prototype composer and the two brand
  screenshots are regenerated from the same rules.

## Session move and reference copy (2026-11-28)

- Supersedes the footer `Copy reference` action. The session reference row
  carries a quiet copy control on its right: 28×28 on desktop, 44×44 on mobile,
  a 16px glyph, and no border or fill. It swaps to a check in the success
  colour, and the live notice reads `Session reference copied.` for 1.5 seconds.
- `Move session` is a footer action gated by `provider.capabilities.move`. It
  opens an inline form at the end of the details body with the current directory
  prefilled, an absolute-path input, the provider's known directories as
  suggestions, a note that the transcript stays, and Move/Cancel. Escape cancels
  without closing details. The action is disabled while the session runs with
  `Move waits for the current run to finish`.
- The hub gains `POST /api/v1/sessions/:ref/move`. OpenCode calls its native
  `/api/session/:id/move`; the transcript is preserved, and the hub invalidates
  the session's file-root and artifact caches so previews follow the new
  directory. Providers without `move` return `501` and hide the action.
- No new type role, spacing step, or radius. The copy control uses the existing
  quiet icon grammar; Move uses the existing small button.
- Measured: details 300px at 1440px; copy 28×28 and the reference row 56px. At
  390 and 320px copy is 44×44 and the row is 72px; the move input is 39px on
  desktop and 44px on mobile; form buttons are 32px and 44px. The details panel
  reports no horizontal overflow at 1440, 1024, 390, or 320px.
- Verification: the chat e2e asserts the footer copy button is gone, the
  reference control reaches its copied label, and the move form updates the
  Directory row and notice. Adapter, service, and client tests cover the move
  body and the capability gate. The static prototype and brand session
  screenshot include the reference copy control and the Move session action.

## Move session at the directory field (2026-11-28)

- Supersedes the v1.82 footer placement. The Directory path takes the full
  row width and wraps; the quiet `Move session` text action sits on its own line
  below it, right-aligned. Activating it replaces the row with the inline move
  form. The footer no longer carries a Move action.
- The action keeps the Directory context visible and uses the existing quiet
  text grammar: 11px, underline, 28px target on desktop and 44px on mobile. It is
  disabled while the session runs with `Move waits for the current run to
  finish`. Escape or Cancel returns focus to the action.
- The form stays inside the Working context section, so the project, directory,
  and agent/model rows remain around it. The transcript-stays note and the
  absolute-path validation are unchanged.
- Long session names wrap in the Name row instead of truncating. The Data row's
  `Export Markdown` and `Export JSON` links align right as a group.
- No new type role, spacing step, radius, or colour.
- Measured: the details column is 300px at 1440px; the Move action is 28px high
  below the path and the form input 39px. At 390 and 320px the action is 44px,
  the input 44px, and the form buttons 44px. No horizontal overflow at any of
  the four widths.
- Verification: the chat e2e asserts the action sits below the Directory value
  with its right edge on the row, opens it, moves the session, and reads the
  updated Directory row and notice. It also asserts the export links end on the
  Data row's right edge. The prototype and brand session screenshot use the
  same placement.

## Activity glyphs (2026-11-28)

- Reasoning (`think`) uses a brain glyph. Read tool steps and the assistant's
  `Read session` context step use an eye. The file glyph stays for file rows and
  previews; the bulb stays for the history tile and the Suggest action.
- Both glyphs are 18px line icons in the existing 24 viewBox with 1.7px stroke.
  No tile size, family wash, metric, status dot, focus rule, or layout changes.
- The expanded activity grid was reviewed at 1440 and 390px in dark and light:
  the 49px tiles still show one 18px glyph above at most one metric, and the
  grid does not overflow. The unit test pins `think` to brain and both `read`
  and `context` to eye.

## Activity time range and composer hint (2026-11-28)

- The Agent activity header prints the first and last clock time of the group
  when the timestamps span more than a minute. A same-day range reads
  `07:13 AM – 07:18 AM`; a cross-midnight range carries both dates; a
  same-minute group collapses to one time. The chat grouped activity uses the
  first message's creation and the last message's completion (or creation while
  streaming); a single-message group uses that message's bounds; the assistant
  dock uses the minimum step `at` and the maximum `at + duration`.
- The composer's transient hint now sits with the left tool cluster instead of
  in the auto-margined gap before the actions. The action cluster keeps its
  right edge, so `Draft saved` does not move Send, Stop, Interrupt, or Queue.
  A long hint shrinks with an ellipsis before it can meet the actions.
- No new type role, spacing step, radius, or colour. The activity time keeps
  tabular figures and nowrap.
- Measured: the action cluster at 1200px keeps the same left and right edges
  before and after `Draft saved` appears, and the 60px hint sits after the
  inline tools. Activity headers with a same-day range fit at 1440 and 390px
  without horizontal overflow.
- Verification: unit tests cover same-day, same-minute, missing-end, and
  cross-midnight activity labels; the chat e2e asserts the action cluster does
  not move when the draft status appears, and the activity e2e covers the
  rendered glyphs.

## In-chat editing (2026-11-28)

- Open WebUI exposes `branchEdit`. A user message shows a quiet `Edit` action;
  the inline editor is prefilled and **Save & resend** creates a new user
  sibling under the same parent in the current chat, then regenerates the
  answer. The old branch stays reachable through the picker.
- Attachments stay with the edited message because the editor changes text only.
  The edit action is hidden while the chat has an active response.
- The branch picker is role-aware: user siblings read `Message N of M` with
  Previous/Next message, assistant siblings keep `Response N of M` with
  Previous/Next response. The first user message gets a picker when root user
  siblings exist; root switching follows the newest descendant.
- OpenCode keeps the existing `Edit & fork` and `Save & fork` path. The hub
  exposes `POST /api/v1/sessions/:ref/edit` with `{ messageId, text }`; providers
  without `branchEdit` return `501`.
- No new type role, spacing step, radius, or colour. The editor and picker reuse
  the existing message-action, form-note, and branch-control grammar.
- Measured at 1440 and 390px in dark and light: the inline editor is 603×165 at
  1440 and 305×204 at 390; `Save & resend` is 105×32 on desktop and 105×44 on
  mobile; the branch arrows are 28×28 and 44×44. The user picker reads
  `Message 2 of 2`, and the transcript reports no horizontal overflow. The edit
  path stays in the same session and title.
- Verification: adapter tests cover middle and root edits, branch listing, and
  the regenerated answer; service and client tests cover the capability gate
  and route; the chat e2e edits a middle and a first Open WebUI message, checks
  the old branch through Previous message, and asserts no session navigation.

## Activity edit diff (2026-11-29)

- Edit steps render as a compact unified diff instead of the generic Input and
  Output JSON. The header carries the file name/path and a `+N −M` count; each
  row carries old and new line numbers, a `-`/`+` sign, and the line text.
- Removed lines use a 10% danger wash and added lines a 10% success wash;
  context stays on the surface. Long lines scroll horizontally so indentation
  and code are not wrapped. Line numbers are relative to the edited snippet
  because the edit payload does not include file offsets.
- Empty old/new blocks still render as additions/removals. An identical block
  reads `No text change.`
- No new type role, spacing step, radius, or colour. The diff reuses 12px mono,
  the existing success/danger tokens, and the activity step body.
- Measured at 1440 and 390px in dark and light: a four-row diff with one
  removed and one added line measures 216px including the step chrome, the
  document reports no horizontal overflow, and the diff body owns any
  horizontal scroll. The header and line numbers stay aligned.
- Verification: `line-diff` unit tests cover context, replacement, insertion,
  deletion, empty sides, CRLF, and line numbers. The chat e2e opens an edit
  tile, asserts the file header and `+1 −1`, and reads the removed and added
  lines from the rendered diff. The static prototype has no activity detail;
  the app screenshots were reviewed at both themes and widths.

## Activity family palette (2026-11-29)

- The ten chat activity families now occupy distinct hue bands. Reasoning stays
  purple; edit moves from purple to green; image moves from gold to olive so it
  no longer collides with execute amber.
- Dark / light values: think `#b3a8dd` / `#6b5bb5`; read `#8dbccc` / `#2f7f93`;
  search `#86c9bd` / `#1f8a7c`; write `#9aa8dc` / `#4a5fc1`; edit `#8fc8a0` /
  `#3f7f55`; shell `#a6b0bf` / `#55606f`; execute `#cdb18c` / `#8a6a2f`; fetch
  `#93b4dc` / `#2b6cb0`; subagent `#cda2bb` / `#a34a76`; image `#bcc48b` /
  `#687321`.
- Hub-only steps keep their tool-family hue because they never share a visible
  grid with that family: context reuses read, history reuses reasoning, model
  reuses subagent, tool reuses execute, and other reuses shell.
- No new token or component. The values stay local `--kind` variables; the 6%
  family wash, 12% hover, and 18% press are unchanged.
- Dark contrast against the 6% wash ranges 6.84:1 to 8.59:1; light ranges
  3.92:1 to 5.86:1. Every family clears the 3:1 control floor.
- Verification: the chat e2e expands the activity grid, asserts every visible
  tile icon color is distinct, and asserts edit and think differ. The grid was
  reviewed at 1440 and 390px in dark and light.

## Unread sessions (2026-11-29)

- Unread is a read state, not a third status. The status dot keeps its color;
  attention keeps its one amber marker. An unread row keeps the 600-weight
  title and adds a 5px accent dot before the relative time, with the time in
  accent (`● 2m`). The dot is decorative; the accessible name carries unread.
- The Sessions page pins an `UNREAD` group above the rest: a 10px accent label,
  a hairline rule, and a tabular count. Unread root branches sort newest first;
  a root's unread flag moves its whole branch; a child's unread flag stays in
  the family and adds `N unread` to the parent meta. The rest stays newest
  first, and the group head disappears when empty.
- The chat sidebar keeps its day groups and shows the row cue; search keeps
  relevance order and shows the same cue. The Inbox remains the 24-hour triage
  queue for blocking items and recent unread.
- Opening a session marks it read. A visible transcript at the bottom marks
  read again after a run settles, so a watched run does not become unread; a
  scrolled-away transcript or hidden tab stays unread.
- No new type role, spacing step, radius, or colour token. The group reuses the
  10px/700 uppercase label, 11px time, 5px optical dot, `--accent`, and the
  existing session list gap.
- Measured at 1440 and 390px in dark and light: three synthetic sessions (one
  unread, two read) render a 51px row, a 15px group head, and no page or panel
  horizontal overflow. Accent contrast is 9.56:1 dark / 6.70:1 light on the
  panel surface and 8.76:1 / 6.25:1 on the card surface; the 5px dot, 10px
  label, and 11px time clear their floors. The chat sidebar shows one unread
  dot and zero on the active row.
- Verification: unit tests cover the unread partition and the child label
  (`N subagents · N running · N unread`). The chat e2e serves a synthetic
  Sessions page, asserts the group count/order, visible dots, accent time, and
  the Root/Subagents cues; a second e2e sends a prompt, waits for the reply,
  asserts a read call, and returns to the list read. The prototype Sessions
  table and sidebar use the same group and marker.

## Sent handoff rows and replies (2026-11-29)

- A sent handoff is a hub-owned transcript message row appended after the
  latest turn, not an action card. It uses the 10px role line, the target title
  at the 12px/600 detail role, provider/ref at 11px faint, the message at 14px,
  optional Why/Evidence at 11px, and a tabular sent time. The left rule is
  success.
- Pending, sending, and failed handoffs remain action cards at the end. The
  owner still approves every outbound handoff, including a reply.
- A reply is a pending handoff in the reverse direction. `threadId` and
  `replyTo` are provenance only; the UI does not group or nest threads.
- Sent rows append after the latest turn and date separators are rebuilt. No
  new type role, spacing step, radius, control, or colour is introduced.

## Sent handoff ordering (2026-11-29)

- Supersedes the v1.90 append-at-end rule: each sent handoff row is inserted at
  its `sentAt` among the transcript messages, with date separators rebuilt.
  Later turns follow it. It remains a hub-owned message row, not an action card.
- Pending, sending, and failed handoffs still stay at the end as action cards.
- No new type role, spacing step, radius, control, or colour.

## In-app sound cues (2026-11-29)

- A Sound cues panel in Settings, device-local only. Master switch,
  Soft/Medium/Loud volume, per-cue switches for Needs attention, Reply
  finished, Error, and Message sent, plus a Preview button for each cue.
  Attention, complete, and error default on; message sent defaults off.
  Changes apply immediately and persist in localStorage.
- The cue engine is a standalone client module (`sound-cues.ts`). It
  synthesizes short Web Audio tones; there are no files, network requests, or
  text/audio leaving the browser. The first pointer or key gesture unlocks the
  context. Cues play only while the tab is visible; Web Push covers background
  tabs.
- New attention snapshots are classified once: a blocking item or automation
  approval is attention, a new error is error, and a new unread item is
  complete. The first snapshot seeds silently and existing IDs never re-cue.
- No new type role, spacing step, radius, or colour token. The panel reuses
  the settings panel, form grid, check field, select, and small button
  grammar. The four preview buttons are 32px on desktop and wrap at 390px.
- Measured at 1440 and 390px in dark and light: the panel is 1272px / 358px,
  the document and panel report no horizontal overflow, and the preview
  schedules the expected oscillators. The settings survive a reload.
- Verification: unit tests cover setting normalization, volume clamping,
  baseline classification, attention/error/complete priority, approvals, and
  resolved IDs. The chat e2e saves the device settings, previews a cue through
  a fake AudioContext, and reloads. The full gates pass at 1,081 unit tests and
  112 e2e tests, including the G2 suite.

## Assistant session creation (2026-11-29)

- The global Overview assistant gains a fifth action kind, `create`, beside
  send, answer, interrupt, and handoff. Only the global thread is offered the
  create tool and its prompt rules; project and session threads keep their
  existing write scopes.
- The hub resolves the provider, absolute directory, title, optional agent and
  model, and optional first prompt before the card. It rejects an unknown
  provider, a provider without create capability, a non-absolute POSIX or
  Windows path, and an empty title. The model must use the thread's provider
  and directory context or ask; it never invents a directory.
- The card shows the provider and directory as read-only context and keeps the
  title and optional first prompt editable. `Create session` is the primary
  action; Cancel is always available. The result reads `Created` and links to
  the new session. If creation succeeds but the first prompt fails, the card
  keeps the new session link and the error. A pending card expires after 24
  hours; one action at a time and the `assistant.allowWrite` gate still apply.
- The global context adds a `PROVIDERS` block with every configured provider,
  its session count, up to four known directories, and whether it can create.
  Providers with no loaded sessions still appear, so a new provider is usable.
- No new type role, spacing, radius, or colour. The title input reuses the
  action reason/evidence field and is 16px on mobile; the card reuses the
  action card grammar.
- Measured at 1440 and 390px in dark and light: the create card stays inside
  the assistant panel with no horizontal overflow; the provider/directory meta
  wraps, and the title/prompt fields keep the 44px mobile action targets.
- Verification: unit tests cover a create proposal from the global thread, the
  provider/directory prompt block, confirmation, edited title and prompt, and
  the resulting session link. The assistant e2e proposes, edits, confirms, and
  finds the new session in the hub list. The full gates pass at 1,114 unit
  tests and 115 e2e tests, including the G2 suite.

## Read-aloud (v1.96)

**Partly superseded by v1.98:** playback is now app-level and does not stop on
a route change; the preview moved into the persistent player.

- Voice output is one Settings panel with the same panel head, form grid,
  check rows, masked key, and Save action as the other assistant panels. It
  adds a format select, a speed field, and a summarize check. No new type role,
  spacing step, radius, or colour is introduced.
- A completed assistant message with text gets one quiet `Listen` action
  beside Copy when Voice output is enabled. It is 28px on desktop and 44px on
  mobile. `Listen` becomes `Preparing…`, `Pause`, or `Resume`; a quiet `Stop`
  appears beside it while audio is active. Starting another reply stops the
  first, nothing autoplays, and a route change stops playback.
- Audio is fetched through the hub with the normal bearer token and played
  from a `blob:` URL. The token never appears in an audio URL. The hub stores
  no audio; the engine key stays in hub settings.
- An 11px note under the actions reports `Spoken summary`, `Read without
  summary`, `Block code skipped`, or `Trimmed to 8,000 characters`. A playback error
  is an inline danger-tone alert with an alert role, not a toast.
- No new screen, route, heading, or primary action. The Settings panel is the
  fourth assistant card; Listen is a tertiary message action.

## Spoken text preview (v1.97)

**Superseded by v1.98:** Preview merged into Listen and moved to the app-level
player. The v1.97 record stays as history.

- The Voice output panel replaces the summarize checkbox with a **Summary**
  select: `Off`, `When useful`, and `Always`. `Always` adds one reply-model call
  before every Listen, including short replies. The default stays `When useful`.
- A completed assistant message gets a quiet `Preview` action beside Listen.
  It opens an inline `Spoken text` disclosure under the message actions. The
  disclosure uses the existing card grammar: `surface-2`, a subtle border, an
  8px radius, and 12px padding. Its body is 14px/1.6, scrolls at 16rem, and
  wraps long URLs and identifiers.
- The panel reports `Summary used`, `Read without summary`, `Block code
  skipped`, or `Trimmed` in 11px faint metadata. It never uses a modal, moves
  focus, or autoplays. Closing it returns the label to `Preview`; reopening
  uses the cached prepared text.
- Inline code and bare URLs are spoken; only block code and tables count as
  skipped. This is a text-preparation correction, not a new visual state.
- No new route, page heading, primary action, type role, spacing step, radius,
  or colour token.

## Persistent read-aloud player (v1.98)

- Listen is one action: it prepares the spoken text, opens the app-level
  player, and plays the audio. The message no longer has a separate Preview
  action or an inline preview panel.
- The player is a persistent bar directly under the topbar, not a floating
  card. The composer owns the bottom edge and Details owns the right edge, so a
  floating surface would cover one of them at common widths. The bar pushes
  content instead of overlaying it.
- The bar is 56px desktop and 58px mobile: Play/Pause/Replay, the session title
  (opens the session), state/time, a 2px progress line, `Show text`/`Hide
  text`, and Stop. The expanded preview is medium length at 10rem desktop and
  8rem mobile, then scrolls. Controls are 44px on mobile.
- Audio is synthesized in sentence segments. Batch chunks cap the first at 350
  characters; the streamed first segment caps at 120 at a clause or space
  boundary. Streamed later segments target 400; batch later segments target
  900. The first starts while the next is
  generated, the bar reads `Part 2/5`, and the progress line covers the whole
  sequence. The prepared id stays valid for the segment
  run; the tab cache stores the segment blobs so a completed replay is instant.
- Playback is app-level: a session or view change does not stop it. Only Stop,
  a new Listen, sign-out, or closing the app does. Replaying a stopped message
  is immediate from a tab-local blob cache (12 entries, 64 MB); changing the
  voice, format, speed, or spoken-version mode clears it.
- Media Session metadata and play/pause/stop handlers expose the same audio to
  OS and headset controls. The spoken formatter receives the full raw reply,
  including fenced code and tables, preserves its detail, and turns blocks into
  listenable prose instead of shortening the reply to a few sentences. It has
  a 4,096-token budget and a 30–60s timeout.
- The device-local **Read-aloud playback** panel adds auto-speak when
  headphones are connected, a best-effort status, and a permission-gated
  device check. Auto-speak runs only in the visible session after a turn
  finishes and only when a headset label is detected.
- G2 cannot output app audio through its SDK. Its chat menu gains `Read from
  here` and `Stop reading`; it reads the assistant reply at the bottom of the
  visible 6-line window, then newer replies in order. Playback uses the phone's
  audio element and the streamed formatter, so the first complete sentence or
  clause starts audio while the rewrite continues. The chat footer reports
  `Reading M4/10`. The stop item is
  available on every screen while playback is active.
- No new route, page heading, primary action, type role, spacing step, radius,
  or colour token. The player is a new shell row; the playback panel is a new
  device-local Settings panel.

## Session live work (v1.112)

The session chat replaces the transcript background row and the Details
**Background** section with one quiet live-work status line above the composer.
It lists only the open session's running shells and subagents, one at a time.

- **Status line.** 32px desktop and 44px mobile, inside the 672px composer
  measure. A 6px success dot, the selected command or subagent title, elapsed
  time, `+N` when more is running, and a chevron. It stays below the expanded
  panel, toggles the panel, and never scrolls with the transcript or moves the
  composer. It is absent when nothing is running and closes when the last item
  stops.
- **Panel.** `Shell` or `Subagent` head, `Serving` links, the full command in
  mono with Copy, an output preview or task text, and Full output / Open chat
  / Stop / Next. The body is capped at 170px desktop and 150px mobile and
  scrolls with an 18px bottom fade. Long commands and task text wrap; the
  panel switches to the first item as work arrives unless the user chose Next.
- **Links.** Two text links preview inline. `Serving · N links` opens a
  scrollable dialog with every URL at full length, so a shell with many or very
  long URLs never implies a primary link. Bare ports stay quiet text. Each
  shell has the same Copy command action, including success and failure live
  regions.
- **Output and stop.** Full output pages the retained output through the hub
  (up to 2 MB) in a dialog with Copy output. Stop terminates a shell through
  the provider; a subagent Stop confirms before interrupting the child session.
- **Scope.** The session chat shows only its own work. Overview keeps the
  cross-agent **Shells** panel and its Open session links. The transcript shell
  row remains the record of a background command. The old chip, transcript
  background row, and Details section are removed.
- **Unchanged.** No type, spacing, radius, or color token is added. The
  composer bar, activity tiles, and topbar keep their approved geometry.

## Live output dialog (v1.113)

A long shell output could push the full-output dialog past its max height, so
the overflowing footer clipped the Copy output button and wrapped the title.
The dialog is now a flex column: the header and footer are fixed, while only
the output body scrolls. The title stays on one line and the command is the
only element that truncates.

- **Live tail.** The inline panel keeps its five-second shell-list refresh.
  While the full-output dialog is open and the shell runs, the dialog also
  reads forward from its output cursor every three seconds and appends the new
  bytes. It opens at the latest line, follows the bottom while the reader is
  there, and stops following when they scroll up. Returning to the bottom
  resumes following. If the provider trims or resets its retained output, the
  dialog reloads from byte zero and updates the retained-length note.
- **No token change.** The dialog keeps the 560px desktop measure, the
  viewport-minus-24px mobile measure, the 80dvh/75dvh caps, the 16px header
  padding, and the existing 11px mono output role. Closed dialogs are
  explicitly hidden so the new flex display never leaks into the page.
- **Stop and links unchanged.** The links dialog uses the same fixed-header,
  scrolling-body structure. The stop dialog keeps its fixed body and footer.

The `design-v1.119` code-highlighting revision adds the deferred syntax layer without changing the message or code-block layout. Fenced code loads Shiki lazily and is tokenised after sanitization: only keyword, string, and comment tokens are wrapped, so no highlighter HTML enters the tree. Keywords use `--accent`, string literals add one `--syn-string` token, and comments use `--faint` in italic; every other token keeps the code body. Measured contrast on the code surface is 10.8:1 dark / 5.9:1 light for keywords, 12.4:1 / 5.7:1 for strings, and 6.8:1 / 4.8:1 for comments. Tool output, Mermaid, unknown languages, and blocks over 120,000 characters stay plain. A message whose entire body is a JSON object or array renders as one `json` code block with the same header, Copy, and highlighting; JSON scalars stay prose. The build splits Shiki into lazy chunks (38.8KB gzip core, 23.6KB JS engine, 0.8–16.1KB per grammar), so Shiki stays out of the first web payload. The chat e2e renders a whole-message JSON document and a TypeScript fence and asserts the highlighted spans; unit tests cover JSON detection, language aliases, source-exact token runs, unknown languages, and oversized input. The syntax palette was reviewed in the static page at 1440 and 390px in dark and light with no horizontal overflow and no console errors.

The `design-v1.120` payload-budget revision also fixes paired wrapper parsing: a tool or relay envelope is extracted from the raw message before Markdown, so blank lines, lists, and code spans inside it cannot split the block, and the surrounding prose still renders. The caption names the envelope (`Relay reply`, `Relay request`, `Module`, `Cell`, `Tool output`) and the extractor skips envelopes shown inside a fenced code block. The chat e2e covers a synthetic relay reply with a blank line, a list, and prose around it.

The `design-v1.120` payload-budget revision adds one policy for every payload, not a JSON special case. The transcript renders at most 64 KB of any message text, fenced code, tool output, or whole-message JSON. Above that it shows a stub row (kind, size, lines or decoded size, Open, Copy raw, Download); a large fence or an inline base64 run is stubbed in place and the surrounding prose stays. The stub opens the existing full-output dialog grammar as a code reader with a pinned head, scrolling body, Copy, and Download; the reader is capped at 1 MB and above that only Download remains. The Mermaid pan-and-zoom surface is deliberately not used: code is read linearly. A base64 run of 4 KB or more is never rendered; a data URL image over 64 KB is a stub with Preview, decoded on request and capped at 8 MB. Whole-message JSON is pretty-printed with a whitespace-only lexical formatter (source <= 64 KB, result <= 256 KB); Copy raw copies the raw source. Message-level View source opens the reader above 64 KB instead of mounting the raw text. The syntax highlighter cap is lowered from 120 KB to 64 KB to match. The stub and reader were reviewed in the large-payload prototype in both themes at 1440, 1024, 390, and 320px with no horizontal overflow and no console errors. The chat e2e renders a 75 KB fenced payload and a 6 KB base64 run as stubs, opens the reader, and asserts the source; JSON detection and formatting, stub offsets, and base64 planning are covered by 10 unit tests.

## Composer switches during a run (v1.121)

Steer and queue reach a running agent, but the composer disabled Agent, Model, and Reasoning until the turn ended. That left no way to choose the model for the steered or queued message. OpenCode's session switch endpoint applies a change "from its next model call on", so the provider already supports the flow the composer refused.

- **Editable during a run.** The three selectors are disabled only while a selection write or a send is already in flight. A send waits for a pending selection, so a prompt is never admitted on the model the user just replaced.
- **Copy.** The sheet note reads `Applies from the next model call.` while the turn runs and `Applies to this session.` at rest. The old `Changes wait for the current run to finish.` note and the inline group's tooltip are removed.
- **Scope.** On OpenCode the switch is session-scoped, not per message: the prompt body has no model field, and a mid-run change also applies to the remaining steps of the current turn. Hermes accepts a model per run, but the selector still edits the session's model, and a steer keeps the running model. A per-message override remains a provider gap on OpenCode.
- **Blocking providers.** Open WebUI keeps its old behavior without a capability flag: its send awaits the whole response, so the send-in-flight lock covers the run.
- **Hermes.** The catalog comes from `GET /api/model/options`, qualified as `provider/model` because a raw model id may contain a slash. A selection is persisted with `POST /api/sessions/{id}/model` and sent with each `/v1/runs` body. A steer keeps the running model, so the change applies to the next run.
- **No token change.** No type, spacing, radius, colour, or component grammar changes. The sheet, chip, and bar geometry are untouched.

Verified in the chat e2e with a running session fixture: the Agent and Model selects are enabled, the note reads `Applies from the next model call.`, choosing another model posts the selection while the run is active, and the sheet reports no horizontal overflow at 1440, 1024, 390, and 320px. A second chat e2e opens a Hermes session, reads its provider catalog, and selects a model. Adapter tests cover catalog mapping, raw-model qualification, the session lock, and the per-run model body. Live, the adapter read the authenticated catalog and returned a provider-qualified session model. The copy reuses the existing footer role, so no type, spacing, radius, or colour token changed.

## Delegated running mark (v1.122)

A parent can be active only because a subagent is still running; the provider reports the parent's own turn as idle. The row must say "the family is running" without pretending that the row's own turn is executing, and without adding a second dot, a second hue, or a visible count.

- **One dot, two fills.** A session running its own turn keeps the solid success dot. A session upgraded to running by a running subagent uses the same success color as a 1.5px hollow ring on the existing dot: 7px on list rows, 6px in the folder sidebar. The faint 3px success halo stays.
- **Children stay solid.** A subagent that is executing keeps the solid dot. The existing nesting and rail carry the parent/child relationship; the dot only says which row is doing the work.
- **Count in the label, not the row.** The hub adds `runningSubagents` only when a row's own run is not the source. The accessible name reads `running in N subagents`. The visible row adds no count and no second mark.
- **No other state changes.** Error stays a filled danger dot. Idle and offline stay faint, and C still hides them. A session that is itself running stays solid even when it also has running children.
- **No new token.** The mark uses `--success` and the existing halo. No type, spacing, radius, palette, or component geometry changed.

The mark was reviewed against the live session list with the rollup applied to the response: the reported parent rendered one hollow dot at 6px in C and 7px on the Sessions page, its label read `running in 3 subagents`, and own runs and executing children stayed solid. Both themes showed no horizontal overflow or console errors at 1440 and 390px. The ring measures 10.1–11.4:1 against the dark surfaces and 6.6:1 against the light sidebar. Unit tests cover the family count, a parent that runs itself, an errored ancestor, clearing the count, the dot class, and the accessible names. Typecheck, 1,443 tests, `brand:check`, and `privacy:check` pass.

## Blocking prompt question mark and the folder sidebar (v1.123)

A provider can leave a session running with a pending permission, approval, or
question. The Inbox listed it, but the session row still showed the green
running dot, so the sidebar did not say to enter the session. The row now
carries the prompt itself. In the same revision, the folder sidebar leaves the
A/B/C experiment and becomes the only sidebar model.

- **The dot becomes a question mark.** A blocking item replaces the status dot
  with a 12px SVG `?` in `--warning`. The glyph overhangs the existing 6px slot
  by 3px each side, clears the title start by 2px, and keeps the 31px row
  height. It sits in a box matching the title line and is start-aligned, so a
  coarse-pointer row that grows to 44px does not push it below the title. The
  row adds no type badge; the type and `needs attention` stay in the accessible
  name and the Inbox. A hollow delegated-running ring yields to the question
  mark when both apply. The 10px circled help mark was rejected because the
  question mark inside it was about 4px and illegible.
- **Promote, do not duplicate.** A root with a prompt, or a prompt in its
  subtree, sorts to the top of its folder, and a folder with a prompt sorts
  above folders without one. The session stays in one place; it is not repeated
  in a second section. Answering returns it to its chronological place.
  Selecting a row still never moves it.
- **Descendants count.** A prompt on a subagent rolls up to the parent row, so a
  collapsed parent still shows the question mark.
- **Attention refreshes the list.** The hub overlays blocking summaries on
  session list and single-session reads, and attention events also trigger the
  list refresh, so the mark appears and clears without a manual refresh.
- **Folder sidebar is the only model.** The device-local A/B/C switch, its
  Settings panel, the localStorage key, the A/B row layouts, and the day-group
  sidebar are removed. The chat sidebar and the Sessions page group by the real
  workspace/project path; `All` and `Root` use folder groups, `Subagents` stays
  a flat unread-grouped audit list. Stored titles are kept exactly. The folder
  preview, `+N`/`Less`, deeplink reveal, scroll guards, and FLIP rules are the C
  rules documented in `ui-ia.md`.
- **No new token.** The question mark uses the existing warning color and type
  scale; the folder sidebar reuses the existing folder, row, and badge grammar.

The question mark was reviewed in the static page at actual size and 5× in both
themes. A synthetic blocking prompt on an idle row rendered a 12px `?`, no
status dot, no badge, 2px clearance to the title, and a 31px row; the row and
its folder moved first. At 390px the glyph center matched the title center
exactly in both the coarse-pointer 44px row and the fine-pointer 31px row. The overlay and accessible name were verified live
while a real question was pending. `pnpm ui:review` captured `/sessions`,
`/settings`, and a chat route at 1440, 1024, 390, and 320px in both themes: 24
captures with no horizontal overflow and no page errors; the Sessions page had
12–18 folder groups, no day groups, no experiment UI, and 31px rows. Unit tests
cover the blocking summary, the API overlay, descendant roll-up, the priority
order, the row title, the grouping order, the active-session merge, and the
question glyph's status class. Typecheck, 1,469 tests, `brand:check`, and
`privacy:check` pass.

## Hover hold for the chat sidebar (v1.124)

The chat sidebar can reorder while the pointer is over it; a live update moving
a row under the cursor loses the reader's place. The sidebar now holds its
order and membership while the pointer or keyboard focus is inside it.

- **The existing count carries the state.** The `Sessions` count becomes a
  held fraction such as `2/100`: the numerator is accent, the total faint. A
  blocking prompt turns the numerator amber. There is no extra icon, badge, or
  rule. Hovering the count gives the detail; clicking it applies the held order.
  Leaving after 250ms releases. Focus leaves release too.
- **Structure held, content live.** Status dots, question marks, titles, unread,
  and relative times update in place. Folder order, row order, and preview
  membership do not. The 34px time column and the 52px count slot keep the
  title and header from moving as values change.
- **Count only things that move.** A session counts when its content changed
  and its live position or membership differs, or when it is new. A status or
  time update that does not reorder the row updates in place without a count.
  New sessions wait; a deleted session disappears immediately. A prompt on a
  subagent rolls up; the row keeps its place and the count turns amber.
- **Manual actions apply.** A search, provider, or status change re-snapshots
  the filtered order instead of holding an old result. Folder collapse and
  `+N`/`Less` remain immediate.
- **No new token.** The fraction uses the existing count type, accent, warning,
  and tabular figures. No layout height or row geometry changes.

The helper layer was covered with tests for structure cloning, live content
merging, dropped sessions, positions, session counts, hold content, moved
versus same-position updates, new sessions, and attention. A live 100-session
reorder was held with the pointer inside: the count read `99/100`, the row order
did not move, the header/list/count/title/time geometry deltas were zero, the
row heights stayed 31px, clicking the count applied the order, and leaving kept
it. The full suite passes at 1,487 tests.

## Overview composition (v1.125)

The Overview is the default route, so it should answer the most urgent
question before it reports history. It now opens with one Needs you line, then
shows live work and cost side by side, then folds the operator surface into one
closed disclosure.

- **Needs you is a summary, not a second Inbox.** The line reads `6 need you`
  with a blocking-first breakdown (`1 approval · 1 question · 2 unread · 2
  errors`) and one `Open Inbox →` action. A permission prompt and an automation
  approval share the approval group because they are the same act to the owner.
  It is absent when nothing waits. No item rows and no approve, deny, or answer
  controls, matching the read-only session rail. The 2px warning inset is the
  only amber marker on the page.
- **Shells and Usage share the width at 1320px and above** (0.92fr / 1.08fr).
  Below that they stack. This uses the desktop width for two short reports
  instead of stretching one table across the page, and keeps the usage table at
  a readable measure. No new layout pattern: it is the same panel stack with a
  second column.
- **Four runtime cards, a provider editor, a raw event stream, and a separate
  diagnostics panel became one Hub health disclosure.** The closed summary
  answers "is the hub healthy?" with providers online, uptime, and version; it
  turns amber with a dot when any provider is not online. The expanded body
  holds the provider health rows, `Manage providers` and `Recheck`, and the
  runtime counters. Provider editing stays on the Providers screen.
- **Shells gained the actions the hub already supports.** `Show output`,
  `Copy`, and `Stop` are quiet text actions; the session title is a 44px target
  on coarse pointers. Elapsed time is a clock (`4m 12s`) and ticks every second
  while a shell runs. The running pill uses the success hue, like every other
  running state, not the warning hue reserved for attention.
- **Usage states its boundary.** When the client walk reaches its cap the head
  reads `the 1,000 most recent sessions` and the note says older sessions are
  not counted. The missing-figure note names the denominator for each figure.
- **No new token.** The strip reuses the surface, border, 12px radius, warning
  inset, and 14px/600 count. Shells, Usage, and Hub health reuse the existing
  panel, pill, chip, detail, and disclosure grammar. Two 10px values that were
  doing timestamp and sentence work moved to the 11px role.

**Measured.** With fixture data (2 running shells, 8 sessions, 6 waiting items),
the page height went from 1,469px to 946px at 1440×1000 (one screen) and from
2,893px to 1,228px at 390×844. At 390px the four status cards, provider panel,
event stream, and diagnostics were 1,900px of the old page, 66% of the scroll;
none of that content is in the scroll path now. The Needs you strip measures
100px at 390px across three lines and 52px at 1440px across one. The Hub health
summary is 52px and the expanded body stacks below 1100px and splits into two
columns above it. The Shells and Usage panels measure 574px and 676px at
1440px, and the usage table keeps four columns inside 676px.

**Verification.** Reviewed at 1440, 1024, 390, and 320px in dark and light:
no horizontal document overflow, no page errors, a single `h1`, one `h2` per
report, the disclosure closed by default and openable by keyboard, the needs
strip absent when the fixtures report nothing, and the strip and health targets
at 44px on coarse pointers. The `ui:review` harness now seeds `oktoso-theme`
before page scripts run, so the light captures are actually light; before this
revision the app applied its stored theme and every `*-light-*` capture was
dark. The chat e2e covers the strip, the Inbox handoff, the closed disclosure,
the expanded Runtime details, and the absence of the event list and status
grid; unit tests cover the needs grouping, the elapsed clock, and the existing
usage rollup.

## Providers state and edit (v1.126)

The Providers screen now answers two questions at a glance: are the
connections healthy, and which ones are switched on. Enable/disable is a row
control; editing is a dialog.

- **One lead, one list.** The page lead states `N configured` plus the
  non-zero groups (`X online`, `Y need attention`, `Z disabled`) and holds
  `Check all` and the single primary `+ Add provider`. The list panel has no
  second `Providers` heading. Rows are flat with subtle separators, not nested
  cards.
- **The row carries the facts.** Mark, name, address, status chip, version and
  last check, `Check`, `Edit` (or `Fix` after an auth failure), and the enable
  switch. `Authentication rejected · <age>` names the cause; an offline row
  keeps its last check age. The facts column is 200px at desktop and drops the
  version on phones, where the age and the actions matter more.
- **Disable is a switch, not a form field.** A 44px switch on the row flips
  immediately; toggling it again reverses it. There is no confirmation and no
  undo toast. Disabling clears the status to `unknown` and the row reads
  `disabled` / `Not checked while disabled` with `Check` disabled.
- **Disabled means off.** `ProviderRegistry.check`, `checkDue`, and `checkAll`
  never probe a disabled provider; `ProviderAdminService.add` and `update`
  check only when the saved provider is enabled; the web check-all loop skips
  disabled entries. The Overview's Hub health counts enabled providers only and
  states `N disabled` instead of raising an amber warning for a provider the
  owner turned off.
- **Editing opens a dialog.** A centered 520px dialog above 760px, a bottom
  sheet at 760px and below. The body scrolls, `Cancel` / `Save provider` stays
  pinned, and the footer includes the safe-area inset. Opening focuses the first
  enabled field and closing returns focus to the opener. The form is unchanged
  otherwise: read-only ID when editing, blank secret keeps the stored value, the
  same credential hint, and `Enabled` at the end.
- **One type and spacing system.** The switch reuses the pill radius, success
  hue, and 44px mobile target. The row uses the existing 11px facts, 16px name,
  panel surface, and 12px radius. No new type role or colour token is added.

**Measured.** At 390×844 the edit dialog opened at y=101 and ended at y=844,
with `Save provider` at y=833 inside the viewport and one-column fields. The
phone row is two lines with a 44px switch. At 1440 the row is one line in a
740px column: 30px mark, flexible name and address, status, a 200px facts
column, actions, and the switch. The lead wraps at 390 and stays on one line at
1440. A shared `.form-note` grid-span bug was fixed so a plain note cannot
create an implicit second column in a one-column mobile form.

**Verification.** Reviewed at 1440, 1024, 390, and 320px in dark and light: no
horizontal overflow, no page errors. A live fixture flow disabled a provider
from the row (`enabled: false`, `status: unknown`), waited eight seconds,
pressed `Check all`, and the provider stayed unprobed; re-enabling checked once
and returned `online`. The Overview read `2 / 2 providers online · 1 disabled`.
Unit tests cover the skip paths, the status reset, disabling on add, and
re-enabling checking once.

## Change policy

Allowed without a new design version:

- typo and copy corrections that do not change hierarchy or meaning;
- accessibility fixes that do not change the visual system;
- brand mark and app-icon assets that reuse the existing accent/on-accent pair;
- browser/rendering fixes;
- extraction of the frozen tokens into `packages/ui`;
- implementation details that do not alter the approved screens or tokens.

Requires a new design version and tag (for example `design-v1.1`):

- changes to hierarchy, page structure, navigation, or interaction model;
- changes to the type scale, spacing scale, radii, palette, semantic color rules, or component grammar;
- new screens or materially different responsive behavior;
- changes to the primary action on a surface.

If a provider limitation makes a frozen screen impossible, document the exception in `visual-audit.md` and update this lock before shipping the divergence.

## Boundaries

This lock covers UI and UX only. Architecture, API contracts, provider adapters, storage, and deployment may evolve through their own documents and decision records. A backend change must not silently change the visual system; a UI change must not silently change the API contract.

## Verification reference

The `design-v1` reference was reviewed in dark and light themes at 1440, 1024, 390, and 320px, including inbox, sessions, chat, details, providers, settings, search, and the new-session modal. The `design-v1.1` transcript revision was verified at 1280 and 390px against live 1,000+ message sessions. The `design-v1.2` copy/dictation revision was verified at 1440, 1024, 390, and 320px in both themes; the copy action, recording state, transcription, error, and disabled states were checked against the live chat and a fake OpenAI-compatible STT endpoint. The `design-v1.15` Overview revision was reviewed in dark and light at 1440, 1024, 390, and 320px: the usage table at wide widths, the stacked rows below 1100px, the dashes for unreported data, and the renamed rail and bottom-bar labels. The `design-v1.16`–`design-v1.19` revisions were reviewed at 1440, 1024, 390, and 320px in both themes: mobile session scope and Inbox filters, the accessibility headings/focus/QR/live-region pass, the rename form and focus return, and the narrow Search filter labels. The `design-v1.42` assistant answer rendering is covered by the assistant e2e:
an answer with a heading, bold text, a fenced command, and a file mention
renders as Markdown, the mention opens the preview sheet, and Escape closes the
sheet without closing the dock. The full gates pass at 721 unit tests and 46 e2e tests. The `design-v1.3` attachment/branching revision was verified against the live OpenCode provider (upload, send, file rendering, fork) and a fake Open WebUI provider (branch picker, 2/2 → 1/2 switch, replaced transcript, retry to 3/3). The `design-v1.41` media pass was verified live: a message's `<video>` now
hydrates to a `/preview/<ticket>/…` URL with `controls` and
`preload="metadata"`, clicking a media mention opens the preview sheet with the
same ticket-backed player, and a session file answered a `bytes=0-3` request
with `206`, `Content-Range`, and a 4-byte body. Media requests were intercepted
in both checks, so no video content was fetched. The
`design-v1.40` cross-session retrieval was verified live from the overview
dialog: it listed the index for a named session, read a tool output and quoted it back, with the evidence line `2 tool calls ·
5 search hits`. The `design-v1.39` retrieval loop was verified live: asked for the last three tool calls, the dock listed the call index, read three outputs, and answered with each command and its result; the activity block showed `Model 8.4 s`, `Listed tool calls 40 calls`, three `Read output · …` tiles, and the evidence line read `Read 185 turns · 5 tool calls`. The `design-v1.38` shared renderer was verified live: the dock showed `20 turns · compacted · 5 hits · 4.3 s` with a structured query/hits detail, above the answer, and the chat still opened its Reasoning preview with prev/next. The `design-v1.37` activity parity was verified live: steps render above the answer (file/bulb/search/model tiles, durations 7–73ms and 4.4s), completed tiles carry no dot, and the chat's 49px grid is used. The `design-v1.36` endpoint panel was verified live: it seeded the config endpoint and model, `Test connection` answered in 2.7 s on the configured model, and `Change endpoint` from the dock opened Settings. The `design-v1.35` model picker and activity block were verified live: the chip listed the endpoint models (the configured model selected), a search answer produced four tiles (`context · history · search · model`) with durations, and the model tile opened `model · 3196 in / 63 out · 1.5s`. The global thread rendered as a modal `<dialog>`. The `design-v1.34` cross-session search was verified live from a session thread: "which session is working on the trip plan?" returned `plan trip` with 5 hits and stated the transcript was outside the thread. The `design-v1.33` targeted send was verified live: global search found a session from a transcript hit, and a URL-named session produced a pending `Send to "Fix auth race in gateway"` card (cancelled, not sent). The `design-v1.31` project/global scopes were verified live: the session dock switched to `This project` and answered from 12 session summaries; the Overview Ask opened a global thread that reported an empty inbox and one running session; both read-only. The `design-v1.30` expired/interrupted states were verified by unit tests (24h expiry, LRU eviction with a locked thread, restart marking) and the build; the live hub has no expired action to exercise. The `design-v1.29` permission rule was verified by unit tests (a destructive question produces a failed action and no send) and the payload card by typecheck/e2e build; the live hub has no destructive question to exercise. The `design-v1.28` history clause was verified live (`history Nov 19` on a turn assembled from a day-old compaction) and in the assistant e2e. The `design-v1.26` time markers were verified in the dock at 1440 and 390px (day label, per-turn times, and the as-of stamp). The `design-v1.24` evidence line was verified live (`Read 8 turns · 1 attention item · 3252 in · 94 out`) and in the assistant e2e. The `design-v1.23` write confirmation was verified live against the local model (proposal, edit, cancel) and end to end against a fake provider (confirm → provider receives the message, card reloads as `Sent`). The `design-v1.22` assistant dock was reviewed in dark and light at 1440, 1280, 1024, and 390px: empty state, streaming, persisted turns, the disabled load state, and the mobile full-width panel, with no console errors and no horizontal overflow. The full gates pass at 776 unit tests and 57 e2e tests. The `design-v1.43` undo/redo revision was reviewed against the static prototype at 1440, 390, and 320px in both themes and in the chat e2e at 1280 and 390px: undo stages the latest turn, the banner reports a changed file without restoring it, the prompt returns to an empty draft, and redo restores the turn, with no horizontal overflow or console errors. The `design-v1.44` file-restore revision was verified live against OpenCode in a scratch Git worktree: `files:false` left the file untouched, the read-only turn diff listed it, `files:true` applied the restore, and clearing the revert restored the file. The live Open WebUI 0.13.0 check showed that non-leaf `currentId` values are repaired on read, so its undo capability is now off. The chat e2e covers the same file list, confirmation, restore, and redo path. The `design-v1.45` code-block copy was reviewed in the assistant e2e: the rendered `sh` block shows the header, Copy writes the block text to the clipboard, and the label plus live region report success. The `design-v1.46` preview-root revision was verified live: the session returned 10 OpenCode worktrees plus its project root, a recorded `/tmp` artifact served through the hub and its exact ticket, and both an unrecorded `/tmp` file and `/etc/passwd` were refused. The `design-v1.47` inline-media pass is covered by the assistant e2e: an inline Markdown image resolves to an authenticated `blob:` URL through the validated file route, not a provider URL. The `design-v1.48` composer pass was reviewed at 1440px with Undo present: Agent, Model, and Reasoning stay inside the options group, the group has no horizontal overflow, and the idle hint reads `Ctrl/⌘ Enter`. The G2 bridge accessibility pass was reviewed at 390 and 320px, unpaired and connected: browser zoom is allowed, control borders measure 3.18:1, faint text 5.9:1, disclosure rows are 44px, and the connected strip reads `Connected · <host>`. The `design-v1.49` answered-question card was reviewed at 1440 and 1024px and at 390 and 320px in both themes: the single answer, the multi-select list, and two questions in one card all stay inside the transcript measure with no horizontal overflow. The parser is covered by unit tests for single, multiple, multi-select, flat, and pending answers, and the chat e2e renders injected single and multiple question tools outside Agent activity. The `design-v1.50` jump lane was reviewed at 1440, 1024, 390, and 320px in both themes: the lane top meets the panel bottom, the pill stays inside the lane, the composer does not move between states, and there is no horizontal overflow. The chat e2e measures the geometry and the accessibility e2e keeps the hidden pill out of the tab order. The `design-v1.51` prototype resync was reviewed at 1440, 1024, 390, and 320px in both themes across overview, inbox, sessions, chat, details, providers, settings, search, and the new-session panel: no horizontal overflow and no console errors; the regenerated session screenshot shows the single title and the code-block header. The `design-v1.52` P2 pass is covered by the chat e2e (prompt disclosure, Escape/focus restore, mobile disabled reason, Inbox New session, and the 320px Markdown video) and the accessibility e2e (fieldset reset). The `design-v1.53` glasses control panel was reviewed at 390 and 320px paired and unpaired: the panel sits below the phone keyboard, the four controls are 44px targets, and Developer tools contains only bridge diagnostics and the reply audit. The `design-v1.54` preview mirror was reviewed at 390 and 320px paired and unpaired: the preview is a fixed 2:1 frame, list rows show the current selection and are tappable, and the frame height is unchanged across screens. The `design-v1.55` gestures and full-screen pass was reviewed at 390 and 320px: swipe moved the list selection, double-tap returned, the full-screen panel filled the viewport with no overflow, and Close and Escape returned focus. The G2 e2e covers the ratio, row tap, swipe, double-tap, full-screen class, Escape, a glass list-scroll index, the mirrored text page marker, and returning to the native list; the full gates pass at 940 unit tests and 79 e2e tests, including 12 G2 tests.

The `design-v1.56` route-data revision is covered by the chat e2e: with the sessions request held, returning to Sessions still renders the cached row while the topbar line is active; returning to a cached empty Search reads `Checking for sessions…`, then settles after the request completes. The unit tests cover the screen-stable cache keys and timestamped empty entries. The indicator was reviewed at 1440, 1024, 390, and 320px in both themes: the topbar measured 54px on desktop and 52px on mobile, the line stayed 2px at its bottom edge, the document never exceeded the viewport width, and the cached-empty Inbox read `Checking for requests…` while the request was held. The full gates pass at 945 unit tests and 81 e2e tests, including 12 G2 tests.

The `design-v1.57` transcript revision is covered by the chat e2e: a primed session reopened with the messages request held paints the cached user row, no skeleton, the topbar line active, and the transcript `aria-busy`; after release both settle. Cold sessions still cover the skeleton, waiting, empty, and error paths. The cache unit tests cover the window, the 300-message cap, cursor re-anchoring, and the six-session LRU. The full gates pass at 949 unit tests and 82 e2e tests, including 12 G2 tests.

The `design-v1.58` assistant-token revision was verified live against a temporary hub with a scripted assistant: the global assistant created a read-only token, MCP `initialize` + `tools/list` exposed only the three scoped session-read tools, `sessions_list` returned only the allowed provider, a later “show me the token again” revealed the same secret by id, and revoking it made the next `/mcp` call return `401`. Unit tests cover issuance, expiry, reveal, revocation, redaction, owner-only tool exposure, and the create/reveal loop. The full gates pass at 960 unit tests and 82 e2e tests, including 12 G2 tests.

The `design-v1.59` paired-profile revision was verified in the accessibility e2e at 1280px: the owner session shows `Owner`, `Scopes: All`, `Never`, and `Admin: Yes`; a freshly paired phone session shows `Phone`, a concrete expiry, and `Admin: No`. Hub tests cover legacy phone tokens, explicit G2 pairing, phone-to-G2 self-downgrade, and `403` for G2 provider/settings writes. The full gates pass at 966 unit tests and 85 e2e tests, including 12 G2 tests.

The `design-v1.60` pairing simplification removes the profile choice from the CLI and pairing page. Normal pairing is `oktoso pair` or `p`; the G2 app declares `g2` when exchanging the code, and a phone/browser defaults to `phone`. The full gates pass at 966 unit tests and 85 e2e tests, including 12 G2 tests.

The `design-v1.61` handoff proposal was verified in the chat e2e at 1280px: an owner-created handoff appears in the source chat with the target title and editable message, and Send removes the card. Unit tests cover proposal, caller resolution, approval/idempotency, failed retry, cancel, and the one-send path. The full gates pass at 972 unit tests and 86 e2e tests, including 12 G2 tests.

The `design-v1.62` placement revision keeps the same handoff card but moves it inside the transcript after messages and attention cards. The chat e2e asserts the card is inside `.chat-panel`, shows the target title and editable message, and that version removed the card on Send.

The `design-v1.63` sent-receipt revision keeps the card after approval as a read-only record: the message becomes prose, the status reads `Sent` with a timestamp, and the Send/Cancel actions are gone. The chat e2e sends a handoff, asserts the receipt remains inside `.chat-panel` with the message and without actions, reloads, and asserts the receipt is still there. The full gates pass at 972 unit tests and 86 e2e tests, including 12 G2 tests.

The `design-v1.64` draft-slot revision is covered in the chat e2e: a question answer typed in the Inbox is restored after reload, and an edit-and-fork message is restored after reload and cleared by Cancel. The full gates pass at 972 unit tests and 88 e2e tests, including 12 G2 tests.

The `design-v1.65` provider-receipt revision queues an OpenCode v2 synthetic notice for a sent handoff with `resume:false`. The notice enters the source inbox without starting a turn and appears as a synthetic transcript notice on the next run; the sent card reports `Session receipt queued for its next turn.` The chat e2e asserts the note, finds the synthetic item in the fake provider's source inbox, and keeps both the receipt and the note after a reload. Unit tests cover receipt queueing, a receipt failure that still leaves the handoff sent, backfill idempotency, and refusal before send. The full gates pass at 976 unit tests and 88 e2e tests, including 12 G2 tests.

The `design-v1.66` assistant-handoff revision adds `handoff` as a fourth assistant action. The action card shows the source and target, keeps the instruction and optional reason editable, sends after one confirmation, and reports `Sent`, the queued receipt, and a link to the source session. The assistant e2e edits the instruction and reason, sends, asserts the receipt line and the fake provider's synthetic inbox item, and finds the edited sent card in the source chat. Unit tests cover the proposal, edited text/reason, send, receipt result, and self-handoff rejection. The full gates pass at 978 unit tests and 89 e2e tests, including 12 G2 tests.

The `design-v1.67` ordering revision merges sent handoff receipts into the transcript at their sent time and rebuilds date separators around the combined timeline. Pending, failed, and sending cards stay at the end as actionable cards. The chat e2e sends a prompt after the receipt and asserts the receipt precedes the later message, proving it is ordered by time rather than appended to the bottom. The full gates pass at 978 unit tests and 89 e2e tests, including 12 G2 tests.

The `design-v1.68` abort revision cancels pending handoffs when the source session receives a new user message, so a stale action does not remain at the bottom. User-message updates only abort proposals created at or before that message; older updates, other sessions, assistant messages, and sent handoffs are left alone. The chat e2e creates a pending proposal, sends a prompt, and asserts the card disappears and the handoff becomes `cancelled`. Unit tests cover the abort path, older-message updates, other-session messages, and sent-handoff safety. The full gates pass at 982 unit tests and 90 e2e tests, including 12 G2 tests.

The `design-v1.69` cancellation-notice revision explains the disappearance with a quiet inline notice: `Pending handoff cancelled because the session moved on.` for a new user message, or `Handoff cancelled.` for a manual cancel. The notice is dismissible, clears after six seconds, and is announced politely. The chat e2e asserts the notice appears and can be dismissed. The full gates pass at 982 unit tests and 90 e2e tests, including 12 G2 tests.

The `design-v1.70` handoff-quality revision makes agent-facing MCP proposals record `createdBy: "agent"` and a caller ref, adds an optional compact evidence reference to the handoff card and assistant action, makes the source synthetic receipt compact while keeping the full message and metadata in the provider message, and clamps long sent handoff cards to six lines with a `Show full message` / `Show less` disclosure. The chat e2e asserts the compact source receipt and its full metadata, the evidence line, and the long-card disclosure; the assistant e2e edits the evidence field and finds it on the source card. Unit tests cover agent provenance and the compact receipt. The full gates pass at 985 unit tests and 91 e2e tests, including 12 G2 tests.

The `design-v1.71` message-deep-link revision adds `?message=<id>` chat routes, paged lookup, message/activity focus, a focus bar with `Fork from here`, message-linked search hits, and a **Referenced messages** list on assistant answers. The chat e2e opens a cached message search hit at the message, focuses the row or activity group, and forks from the bar; the assistant e2e cites a matching message and opens it. Router tests cover the message parameter and href round trip. The full gates pass at 986 unit tests and 92 e2e tests, including 12 G2 tests.

The `design-v1.72` floating-jump revision moves the pill back over the transcript with a short fade. The pill hides at the true bottom, so no extra content padding is needed and the newest message stays flush with the composer. New transcript pages only stick within 80px of the bottom, and a growing composer pins the transcript in the same layout pass. Clicking the pill re-pins after the smooth scroll settles even if the transcript grows mid-scroll. The chat e2e asserts the absolute overlay, stable panel height and composer top, no top divider, the unchanged bottom while the composer grows, the re-pin after simulated growth, and no horizontal overflow. The full gates pass at 986 unit tests and 93 e2e tests, including 12 G2 tests.

The `design-v1.75` divider-removal revision deletes the full-width rule above the jump pill; the pill and fade remain, and the chat e2e asserts the band has no top border. The full gates pass at 995 unit tests and 96 e2e tests, including 13 G2 tests.

The `design-v1.76` bottom-inset revision reduces the transcript's own bottom padding from 16px to 8px; the measured panel-bottom gap is 9px including the frame. The chat e2e asserts the bottom-pinned gap is at least 8px and below 16px. The full gates pass at 995 unit tests and 96 e2e tests, including 13 G2 tests.

The `design-v1.77` last-message revision removes the final message's 16px bottom padding, so the action row sits 8px above the frame instead of 24px. The full gates pass at 995 unit tests and 96 e2e tests, including 13 G2 tests.

The `design-v1.73` assistant-draft revision is covered in the assistant e2e: the Overview composer draft is restored after a reload, and an edited send/handoff action message is restored after a reload and clears when the action is confirmed. Unit tests cover the transient-model retry and the failed-turn history filter. The full gates pass at 988 unit tests and 94 e2e tests, including 12 G2 tests. A G2 marker-list follow-up (2026-11-27) makes every list an app-owned six-line marker list: the window stays fixed while the marker moves and shifts one row only at an edge, and marker moves update the body in place instead of rebuilding the page. Unit coverage spans the six-line budget, the zero-scroll capture target, and the window edges; the G2 e2e checks the first visible row across four down presses. The full gates pass at 1000 unit tests and 96 e2e tests, including 13 G2 tests.

The `design-v1.74` assistant-back revision stores the assistant scope in the history entry. Opening Ask pushes it, browser back or the chat topbar back closes the dock without leaving the session, a referenced message opens a new entry so back returns to the same assistant thread, and a reload starts with the dock closed. A session-scope assistant searches its own session and lineage by default; only explicit global/other-session/which-session language or a named session ref widens it to all sessions. Short product tokens such as `g2` are searchable. The assistant e2e covers back-to-close, reference-back-to-thread, and the reload behavior; unit tests cover lineage scoping, explicit global widening, and the `g2` token. The full gates pass at 995 unit tests and 96 e2e tests, including 13 G2 tests.

The `design-v1.78` band-removal revision deletes the `.chat-jump-band` wrapper and its surface gradient. The pill is a direct absolutely positioned button with no background block, padding band, border, or divider; the chat e2e asserts it is absolute, does not change panel height or composer position, and stays inside the transcript. The full gates pass at 999 unit tests and 96 e2e tests, including 13 G2 tests.

The `design-v1.81` composer-balance revision was reviewed in dark at 1440 (brand capture), 1200, 849, 390, 360, and 320px, and in light at 1200 and 390px; the app was measured at 1000, 900, 800, and 761px. The chip carries `Agent · Model` at rest, the secondary tools sit beside it, and Send is an 88×44 text button at every width. At 1100px and below the tools collapse into `⋯`, Stop becomes a 44px square, and a running turn drops the model; the running row reports zero overflow at 1200, 1000, 900, 849, 800, 761, 760, 390, 360, and 320px. The chat e2e asserts the chip text, tool adjacency, Send's size/text/no-icon/right anchor, the model drop, and the mobile `Steer` label. The static prototype and both brand screenshots were regenerated from the same rules. The full gates pass at 1,014 unit tests and 100 e2e tests, including the G2 suite.

The `design-v1.82` session-move revision was reviewed in dark at 1440, 1024, 390, and 320px and in light at 1440px: the reference row carries the quiet copy control (28×28, 44×44 on mobile), the footer drops `Copy reference`, and `Move session` opens an inline absolute-path form with the current directory prefilled. The details panel reports zero horizontal overflow at all four widths; the move input is 39px on desktop and 44px on mobile. The chat e2e asserts the old copy button is absent, the control reaches its copied label, and the move updates the Directory row and `Session moved.` notice. The full gates pass at 1,019 unit tests and 101 e2e tests, including the G2 suite.

The `design-v1.83` move-placement revision puts `Move session` on its own line below the Directory value, right-aligned; the footer action is removed. The move form replaces the Directory row in place and returns focus there on cancel or success. Long session names wrap in the Name row, and the Data export links align right. The action measures 28px on desktop and 44px on mobile; the details panel stays at 300px (1440) and 340px (1024) with zero horizontal overflow at 1440, 1024, 390, and 320px. The chat e2e covers the action below the path, the right-aligned exports, the move, and the updated Directory row. The prototype and brand session screenshot were regenerated. The full gates pass at 1,019 unit tests and 101 e2e tests, including the G2 suite.

The `design-v1.84` activity revision was reviewed in the expanded six-step grid at 1440 and 390px in dark and light: reasoning shows the brain, read and `Read session` show the eye, and the header shows `07:13 AM – 07:21 AM` for a group that spans eight minutes. The 49px tiles keep their 18px glyph and one metric, and the grid reports no horizontal overflow. The composer hint now sits after the inline tools; at 1200px the action cluster keeps the same left and right edges before and after `Draft saved` appears. Unit tests cover the same-day, same-minute, missing-end, and cross-midnight range labels; the activity e2e asserts both glyph names, and the composer e2e asserts the action positions are unchanged. The full gates pass at 1,023 unit tests and 103 e2e tests, including the G2 suite.

The `design-v1.85` in-chat editing revision was reviewed at 1440 and 390px in dark and light: the inline editor is 603×165 at 1440 and 305×204 at 390, `Save & resend` is 105×32/105×44, the user branch picker reads `Message 2 of 2` with 28×28/44×44 arrows, and the transcript reports no horizontal overflow. The chat e2e edits a middle and a first Open WebUI message, switches to the old branch through Previous message, and asserts the topbar title does not change. Adapter, service, and client tests cover the route and capability gate. The full gates pass at 1,030 unit tests and 105 e2e tests, including the G2 suite.

The `design-v1.86` lineage revision was reviewed at 300px in dark and light: the root row keeps `root · project`; subagents are grouped behind a 10px uppercase `SUBAGENTS n` header with a chevron, using a 12px bot icon at full stroke weight and an 11px/400 title; forks use a 14px branch icon and 12px/500 title; depth is indentation only. Subagent rows are 28px (40px on mobile), forks 32px (44px on mobile). Groups start collapsed; the group containing the current session opens. The expanded child list is inset on a lighter `--border` rail; each child draws its own rail segment, so the last segment stops at the child's center and turns right into an L. The main child rail uses the same segment rule and also ends in an L. Hover, pressed, and focus states match across all rows; the current row is not focusable; the 2px focus ring uses a 2px offset with a 6px optical row gap, leaving 2px clearance. The rebuilt hub was verified with collapsed and expanded subagent groups; the full gates pass at 1,049 unit tests and 107 e2e tests.

The `design-v1.87` activity-edit revision was reviewed at 1440 and 390px in dark and light: an edit step opens a unified diff with a file header, `+N −M` counts, old/new line numbers, and one removed and one added line; the four-row diff measures 216px including the step chrome, and the document reports no horizontal overflow. Long lines scroll inside the diff body. `line-diff` unit tests cover context, replacement, insertion, deletion, empty sides, CRLF, and line numbers; the chat e2e opens the edit tile and reads the diff. The full gates pass at 1,055 unit tests and 107 e2e tests, including the G2 suite.

The `design-v1.88` activity-palette revision was reviewed in the expanded activity grid at 1440 and 390px in dark and light: edit is green rather than purple, image is olive rather than gold, and every visible tile icon color is distinct. The 6% family wash keeps icon contrast between 6.84:1 and 8.59:1 in dark and 3.92:1 and 5.86:1 in light. The chat e2e asserts the unique color set and the edit/think difference. The full gates pass at 1,055 unit tests and 107 e2e tests, including the G2 suite.

The `design-v1.89` unread revision was reviewed at 1440 and 390px in dark and light: the Sessions page pins an `UNREAD` group with a count and rule above the rest, an older unread root sorts above a newer read session, the row keeps its status dot and gains a 5px accent dot before the accent time, and the chat sidebar keeps its day groups with the same cue. The unread row is 51px, the group head is 15px, and the page, panel, and group report no horizontal overflow. Accent contrast is 9.56:1 dark / 6.70:1 light on the panel surface and 8.76:1 / 6.25:1 on the card surface. The chat e2e serves a synthetic Sessions page and asserts the group count/order, visible dots, accent time, read row, Root child cue, and Subagents group; a second e2e sends a prompt, waits for the reply, asserts a read call, and returns to the list read. The hub read marker is monotonic, so a slow initial mark-read cannot lower a newer one. The full gates pass at 1,061 unit tests and 109 e2e tests, including the G2 suite.

The `design-v1.90` sent-handoff row is covered by the chat e2e: a sent handoff appears as a `.chat-message.handoff` row with the target, message, evidence, and sent time, remains after the latest turn, and has no approval controls; a reply API call creates a pending handoff in the reverse direction with `threadId` and `replyTo`. The row and pending card were reviewed at 1440, 1024, 390, and 320px in dark and light: no horizontal overflow, and the row stays inside the transcript measure. The full gates pass at 1,070 unit tests and 111 e2e tests, including the G2 suite.

The `design-v1.91` ordering revision inserts each sent handoff row at its `sentAt` instead of appending all receipts after the latest turn. The chat e2e sends a handoff, adds a later prompt, and asserts the handoff row precedes the later message; the row remains a `.chat-message.handoff` message row. The full gates pass at 1,070 unit tests and 111 e2e tests, including the G2 suite.

The `design-v1.92` sound-cues revision was reviewed at 1440 and 390px in dark and light: the Sound cues panel is 1272px and 358px wide, the document and panel report no horizontal overflow, and the four preview buttons are 32px on desktop and wrap at 390. The panel reuses the settings panel, form grid, check field, select, and small button grammar. The chat e2e saves the device settings, previews attention through a fake AudioContext, and reloads to assert the saved switch and volume. Nine unit tests cover normalization, clamping, the silent baseline, attention/error/complete priority, approvals, and resolved IDs. The full gates pass at 1,081 unit tests and 112 e2e tests, including the G2 suite.

The `design-v1.93` handoff auto-approval revision adds one Settings panel and one thread control on two surfaces. The policy is off by default; the panel separates intent (switch) from effective state (`Off`, `On`, `Paused`) and applies edits without a Save action. The root handoff card and sent root row carry an unchecked thread opt-in. An automatically sent reply is an ordinary message row with a 10px `Auto` badge, and a blocked reply keeps the pending card with a 14px normal-contrast reason. The chat e2e enables the policy, sends an opted-in reply without an approval card, reads usage, and toggles the panel off; the accessibility e2e checks the panel at 1440, 1024, 390, and 320px in alternating themes with zero horizontal overflow. Unit coverage includes the direction-neutral pair budget, thread count, target/source limits, distinct targets, cooldown, TTL, reply size, token budget, synthetic fallback, manual-send accounting, and the in-flight guard. The full gates pass at 1,098 unit tests and 114 e2e tests, including the G2 suite.

The `design-v1.94` assistant-create revision was reviewed at 1440 and 390px in dark and light: the create card stays inside the assistant panel with no horizontal overflow, the provider and directory wrap, the title and optional first prompt retain the existing field rhythm, and the mobile action buttons keep their 44px targets. The assistant e2e proposes a session from the Overview, edits the title and prompt, confirms, waits for `Created`, asserts the session link, and finds the new title in the hub session list. The service test covers the provider/directory context, confirmation, edited fields, and the returned session ref and title. The full gates pass at 1,114 unit tests and 115 e2e tests, including the G2 suite.

The `design-v1.95` handoff sender-envelope revision changes only the text delivered to the target. Every handoff and reply now starts with a `[Cross-session handoff from ...]` envelope that names the source title and ref, says another agent wrote it, and records owner approval or the automatic-reply policy. The original message and the `Handoff-ID` footer follow. Unit and e2e coverage assert the envelope on the root, automatic reply, and synthetic reply paths. The manual context audit compares bare, footer-only, and envelope text against a model; its first sample fixed sender, approval, and reply-action recognition, while destructive-action caution stayed unchanged. The audit is not a CI gate. The full gates pass at 1,120 unit tests and 115 e2e tests, including the G2 suite.

The `design-v1.96` read-aloud revision was reviewed at 1440, 1024, 390, and 320px in dark and light against a fixture hub: the Voice output panel reports no horizontal overflow, the format, speed, and timeout fields wrap without clipping, Listen/Pause/Resume/Stop keep 28px desktop and 44px mobile targets, and the console stays clean. The chat e2e enables Voice output, opens a session, starts Listen, checks the synthesis body, and stops the player. Hub tests cover disabled/unconfigured, stripping, summary and fallback, empty text, upstream failure, and timeout; client tests cover blob responses and errors. A live adapter check returned a 39,212-byte, 2.45-second, 24kHz mono MP3 for a message with a code block, with `no-store`, code skipped, no summary, and 401 without a credential. A 1,671-character request returned 1.56 MB / 97.2 seconds of audio in 9.4 seconds, confirming one request works past the 900-character segment boundary. The full gates pass at 1,132 unit tests and 116 e2e tests, including the G2 suite.

The `design-v1.97` preview revision was reviewed at 1440, 1024, 390, and 320px in dark and light against a fixture hub: the Summary select fits the form, the Preview disclosure stays inside the message with no horizontal overflow, its 16rem body scrolls long text, the action row keeps 28px desktop and 44px mobile targets, and the console stays clean. Inline code, bare URLs, autolinks, and HTML text now survive preparation while block code and tables are still skipped. The chat e2e switches the summary select between When useful and Always, verifies the persisted flags, opens the spoken-text panel, and then plays the reply. Unit coverage includes always-on short replies, auto-mode short replies, preview without an engine call, and the revised text preparation. The full gates pass at 1,139 unit tests and 116 e2e tests, including the G2 suite.

The `design-v1.98` player revision was reviewed at 1440, 1024, 390, and 320px in dark and light against a fixture hub: the bar sits under the topbar with no horizontal overflow, the medium preview scrolls at 10rem desktop and 8rem mobile, the title truncates before the 44px mobile controls, and the console stays clean. The player remains visible and playing after opening another session. The device-local playback panel wraps its status and note at 320 with no overflow. The chat e2e starts Listen, stops and replays from the tab cache with one TTS call, switches sessions while playing, pauses/resumes, hides/shows the preview, and stops. A separate chunk e2e plays Part 1/2 while the second segment is held, then advances to Part 2/2. The G2 e2e starts phone playback from the glasses menu and stops it. Unit coverage includes prepared-id/content-cache reuse, chunk-audio reuse, the detailed spoken-version prompt, headphone-label matching, menu entries, and the position selector. The formatter e2e replays a message and asserts one formatter call and one TTS call. A live 2,202-character release brief with a code block and table produced a 2,598-character spoken version in 5.5 seconds, preserving names, dates, numbers, code, table values, the caveat, rollback, and next actions; only date and unit formatting were normalized. A live 1,920-character reply split into four segments (328, 563, 892, 140): prepare 3.7s, first chunk 2.2s / 0.38MB, whole reply 13.4s / 2.20MB, so first audio began about 11.2s sooner. A repeated 1,920-character prepare went from 3.7s to 2ms with the same id; a repeated 0.38MB first chunk went from 2.2s to 2ms. The full gates pass at 1,177 unit tests and 125 e2e tests, including the G2 suite.

The `design-v1.99` voice-discovery revision was reviewed at 1440, 1024, 390, and 320px in dark and light against a fixture hub: the Voice output panel reports no horizontal overflow; the three form actions stay inside the panel at narrow widths. The panel reuses the existing form-actions and small-button grammar; no type, radius, spacing, or colour token changed. The chat e2e loads two voices from the fixture engine, previews one, asserts one synthesis call, and stops the sample; the hub test covers voice parsing and deduplication. Live, the engine returned 72 voices in 49ms; the preview prepared in 5ms, and its single chunk took 0.50s / 0.08MB with a 3ms repeat. The full gates pass at 1,177 unit tests and 125 e2e tests, including the G2 suite.

The `design-v1.100` streamed formatter revision keeps the player geometry and controls unchanged. The spoken text now arrives over SSE: the first complete sentence starts TTS while the formatter is still writing, the streamed first segment is capped at 120 characters at a clause or space boundary, later segments append to the player, and `Part n/N` grows as they arrive. If no spoken version is used, the stream returns done only and the existing prepared-id path runs unchanged. A gated formatter e2e proves the first TTS request is made before the formatter finishes, and the first audio body contains the streamed first sentence; a second gated test proves the G2 phone path does the same. Live, a 702-character reply produced its first 59-character segment in 0.73s, started audio at 2.04s, and finished formatting at 1.58s; the batch path took 1.34s to prepare and 4.11s to first audio. A live 332-character single-sentence reply took 5.65s to first audio under the old 350 cap; the 120 cap emitted 101 characters at a clause boundary and started audio at 2.93s. A 439-character multi-sentence reply started at 1.85s with a 52-character first segment. Unit coverage covers sentence-boundary and clause-boundary segmenting, the 8,000-character stream cap, pre-segment fallback, event parsing, and text-keyed audio reuse. The full gates pass at 1,177 unit tests and 125 e2e tests, including the G2 suite.

The `design-v1.101` formatter-retry revision adds one quiet secondary link to the expanded player preview. When the formatter falls back, the meta reads `Read without reformatting · Retry formatting`; retry clears the tab cache, sends `refresh: true`, and asks the formatter again. The link reuses the 11px preview meta, accent text, underline, and the existing 2px focus ring; it introduces no new token, card, or primary action. It was checked at 1440, 1024, 390, and 320px in dark and light with no horizontal overflow. The hub test proves refresh bypasses a cached fallback; the chat e2e fails the first formatter call, reads the fallback, clicks retry, and asserts the reformatted text replaces it. The full gates pass at 1,177 unit tests and 125 e2e tests, including the G2 suite.

The `design-v1.102` player-density revision keeps the preview collapsed by default. `Show text` expands it, and the preference is remembered for later playbacks. When the formatter falls back, the collapsed bar shows a quiet `Retry` action with a 44px mobile target; the expanded preview keeps `Read without reformatting · Retry formatting`. The stream now starts audio on the first complete sentence or clause without waiting for sentence-ending punctuation, capped at 120 characters; streamed later segments target 400 characters so the next chunk synthesizes before the current one ends. The bar was checked at 1440, 1024, 390, and 320px in dark and light with no horizontal overflow, and the retry action stays inside the bar. Live, a 332-character single-sentence reply started audio at 2.14s: the first 52-character clause was ready in 0.65s and the formatter finished at 1.03s. A 400-character streamed segment synthesizes in about 6.0s, while the first 52-character segment plays for about 11.1s, so the next chunk is ready before the first ends. The hub and e2e suites cover clause-level start, the collapsed default, the bar and preview retry actions, and the second formatter call. The full gates pass at 1,177 unit tests and 125 e2e tests, including the G2 suite.

The `design-v1.103` loading-feedback revision uses sound instead of an English `Preparing next part` label for both the first load and between chunks. While a chunk is buffering, the bar shows `Part n/N · ···`, the play control stays busy, and the screen-reader status says `Loading the next part`. After 350ms of initial loading or a chunk gap, the player starts a 392Hz pulse once per second at speech-level loudness; it stops as soon as audio resumes, on pause/stop, or on error. The Read-aloud playback panel adds a device-local switch, default on, and a `Preview loading pulse` button. The pulse uses the existing Web Audio context, the 11px meta/status grammar, and no new visual token. Web and G2 now run the same `@amoshydra/oktoso-read-aloud` controller, and batch/stream text preparation now shares one segmenter. This revision changes no visible geometry. The held-chunk e2e asserts the buffering phase and a synthesized pulse start before the second chunk arrives. The full gates pass at 1,177 unit tests and 125 e2e tests, including the G2 suite.

The `design-v1.104` G2 formatter-retry revision adds one contextual menu entry. On chat, `Retry formatting` follows `Read from here` when the last read used the fallback. While reading, `Stop reading` stays first and `Retry formatting` follows. Retry sets the phone status to `Retrying formatting…`, reuses the shared controller's `refresh` path, and keeps the fallback entry if it fails again. The label is 16 bytes, under the 32-byte menu limit; the menu order was checked in the G2 e2e while reading and after Stop. The menu unit tests cover both placements and the idle chat ordering. The full gates pass at 1,177 unit tests and 125 e2e tests, including the G2 suite.

The `design-v1.105` G2 phone-menu revision adds a **Menu** button to the Glasses control preview. It opens a phone-side copy of the current contextual menu in the panel, using the same items and handlers as the glasses menu. Choosing an item runs the action and closes the copy; `Escape` returns focus to Menu. The copy reflects `Stop reading`/`Retry formatting` while reading and appears empty with a plain note on screens that have no menu. The item buttons are 44px, the panel keeps the existing surface/border/radius grammar, and the menu is included in the expanded preview width. The G2 e2e opens the copy, reads its three idle-chat items, starts read-aloud from it, and stops from the glasses menu. The full gates pass at 1,177 unit tests and 125 e2e tests, including the G2 suite.

The `design-v1.106` relay revision adds a composer relay action and peer picker without changing the handoff storage or card model. The picker reuses the composer surface and title/meta roles, excludes the current session, and inserts `/relay <ref> `. The hub expands the command into a top-framed request with the target identity, the source transcript limitation, and a closed `<oktoso-relay>` block; a multi-line user body sits inside `<user-relay-request>`. The target can reply in-band with `<oktoso-relay-reply>` or `Relay-Reply:` / `Handoff-Reply:`; no MCP tool is required. The runtime contract is served at `/llms.txt`. The chat e2e opens the picker, selects a peer, sends a multi-line command, and asserts the expanded source prompt. `handoff_reply` and `handoffs_inbox` are deprecated aliases; `handoff_propose` remains a fallback.

The `design-v1.107` relay-autocomplete revision opens the peer picker as soon as the draft matches `/relay ` and keeps it open while the first argument is incomplete. Typing a provider prefix such as `provider:` filters the picker to that provider; the rest of the token filters by title, project, native ID, or ref. Provider chips at the top insert the prefix. Arrow keys move the active row, Enter selects it, Escape closes the picker without changing the draft, and a closed picker stays closed until the draft changes. The chat e2e writes `/relay `, filters by provider, selects a peer, and asserts the inserted ref. The full gates pass at 1,195 unit tests and 127 e2e tests.

The `design-v1.108` relay-resilience revision keeps the relay surface unchanged and makes capture failures visible. Relay footers now carry a 12-character `Relay-Code` beside the full `Handoff-ID`, and the reply block uses the short code; the hub resolves an exact ID first, then a unique 12-character prefix on a sent relay. A reply block whose code matches nothing, or that arrives from a session that is not the relay target, publishes a dismissible alert above the composer instead of disappearing. A sent turn in its source session shows a quiet 11px reply indicator: `Reply waiting in <target>` while its answer is pending, `Replied` once sent, and `Reply failed` when sending failed. No new type, spacing, or color token is introduced, and no thread turn cap is added because every reply already requires owner approval.

The `design-v1.109` provider-shell revision adds one Overview panel and one shell-output path without changing other screens. **Shells** opens the Overview, lists running provider shells across agents, and keeps command-first rows with a running pill, elapsed time, provider, session title, and directory. Output is collapsed behind one quiet action and capped to a labelled tail. A separate **Ports & URLs** block turns detected URLs into 32px chips and leaves bare ports as plain chips rather than guessing a host. The transcript shell row reuses the same output action and fetches a running shell's output through the hub when the message has none. Shells map from OpenCode's `session.shell.*` and location `shell.*` events, and the panel refreshes on those hub events plus a five-second poll while anything runs. The panel was checked at 1440, 1024, 390, and 320px in dark and light with no horizontal document overflow. The chat e2e renders a running fake shell on Overview, asserts its session and URL, opens the session from the panel, and checks the four widths. The full gates pass at 1,211 unit tests and 128 e2e tests.

The `design-v1.110` session-shell revision feeds the open session's provider shell list into the existing background chip and Details **Background** section. The chat asks for only that session's shells and deduplicates them against transcript shell parts, so a command started by a tool without a shell part still shows. The chip keeps its existing quiet grammar and label; Details keeps the command, running pill, and elapsed time. The list refreshes every five seconds while a shell is live and every fifteen seconds otherwise. The chat e2e opens a session whose only running command has no transcript shell part, asserts the background chip, opens Details, and reads the command. The full gates pass at 1,214 unit tests and 129 e2e tests.

The `design-v1.111` relay-footer revision changes what a delivered relay asks of the target. The footer now says to reply only when information, a decision, or an action is needed, and to stay silent for informational messages. A relay sent with `reply="none"` (or `expectsReply: false`) instead carries "No reply is expected" and no reply template. The condition lives in the message, not in a thread lifecycle: manual approval still gates every send, and no turn cap is added. The experiment behind it ran four footer variants on a real agent: today's unconditional footer produced a reply on 5 of 5 status updates, the conditional footer on 0 of 5, the no-reply footer on 0 of 5, and the conditional footer still answered 5 of 5 real questions. A disposable two-session hub then ran the full path: a conditional status produced no answer, a confirmation request produced one in-band block, the captured reply was approved and delivered, and the source stopped; the explicit no-answer relay stayed silent. That run also exposed a race where a local model replied 3ms before the hub recorded sentAt, so capture now tolerates five seconds of clock/ordering skew.

The `design-v1.112` live-work revision was reviewed at 1440, 1024, 390, and 320px in dark and light: the status line stays inside the composer measure, the panel body caps at 170px desktop and 150px mobile with the bottom fade, the 100-link dialog lists every URL without horizontal document overflow, and the long command wraps at 320px. The chat e2e covers the provider-only shell, full output, a transcript-backed shell stop, a subagent panel, and the 100-link dialog; the adapter and service tests cover the stop route and session directory. The full gates pass at 1,220 unit tests and 132 e2e tests.

The `design-v1.113` full-output revision was reviewed at 390 and 320px with a 120-line output: the title stays on one line, the Copy output footer is fully inside the dialog, the body scrolls, and a line appended after open appears through the three-second tail. The chat e2e asserts the dialog and button geometry, the scrollable body, and the appended line. The full gates pass at 1,220 unit tests and 133 e2e tests.

The `design-v1.114` composer-density revision keeps only the most frequent tool inline. **Attach** remains beside the context chip; **Suggest**, **Dictate**, **Undo**, **Relay**, and **Queue** are ordinary rows in the `⋯` menu. Relay gets no special icon, first position, or slash hint: `/relay` still works as a power path, but the UI does not advertise one action above the others. At 1100px and below Attach joins the same menu, so the mobile bar is chip, `⋯`, Stop, and Send. The menu order is Suggest, Undo, Queue, Relay, Dictate, with Attach shown only where the inline action is hidden. No type, spacing, radius, or color token changes.

The `design-v1.115` relay-picker revision separates the picker from the composer flow. The list is a bounded panel above the composer, with a 60vh desktop / 52vh mobile cap, its own scroll, and a strong border and shadow; opening it no longer pushes the draft down. `composer-relay` was previously an inline block that added height to the composer and made the textarea sit below a nested list. The draft stays editable while the picker is open. A bare `/relay` no longer counts as a relay command: only `/relay ` (or the `⋯` menu) opens the picker, so deleting the space closes it and Backspace does not reopen a command list. C is rejected as a direction because its command palette still needs a second-level picker for Relay; the prototype records that.

The `design-v1.116` relay-target revision adds a quiet 11px status line below the draft. It resolves the first relay token against the loaded peer list and, for a manually typed or pasted ref outside that list, looks the ref up through the hub. `Relay to <title>` uses the success dot; `Choose a relay session` and `Checking relay session…` stay faint; an unknown ref or the current session uses the danger tone and blocks Send. The status is informational, not a card: one 6px dot and one line of text. The picker cap uses `dvh` with a `vh` fallback, so an open on-screen keyboard shortens the panel instead of letting it run past the visible viewport. Selecting a session preserves the body after the first token; the old parser trimmed the command to `/relay` first and then appended the command itself as the body, producing `/relay <ref> /relay`. No type, spacing, radius, or color token changed.

The `design-v1.117` inline-composer revision makes the picker caret-aware and gives it a second mode. The relay picker is open only while the caret is inside the first target token, so typing the body closes it and moving the caret back into the target reopens the full list with the current target active. A complete target is a starting point, not a filter: the other sessions stay visible so the target can be changed. `@` at the start of a word opens the same picker as **Reference a session**; choosing inserts `<provider>:<session-id>` at the caret, keeps the sentence around it, includes the current session, and does not gate Send because the destination has not changed. The `⋯` menu exposes both actions and inserts the missing `/relay ` or `@` first. Selection replaces only the token, is one `execCommand("insertText")` edit so native undo restores `/relay <query>` or `@query`, and pasting a full command over an empty or partial command replaces it instead of duplicating the prefix. The draft highlight is a mirror layer behind the textarea that paints token backgrounds and underlines only; the textarea keeps the real glyphs, caret, and selection. That rejects the prototype's transparent-textarea-over-mirror order, which made selected text invisible, while keeping refs colored across wrapping and code-aware: fenced and inline code are never highlighted. No type, spacing, radius, or color token changed; the picker, status, and 44px mobile targets are unchanged.

The `design-v1.118` media-viewing revision answers the most common reading failure in a session: a wide diagram, chart, or table is technically present but cannot be inspected. One full-screen viewer now serves diagrams, images, and wide tables. Its pinned 52px bar carries the title, a tabular zoom percentage, Zoom out, Zoom in, Fit to screen, and Close. The content sits on the page background at natural size, fitted to the viewport on open; tables instead open at 100% on a phone so their first columns are readable, while diagrams and images open fitted so their whole shape is visible. Drag pans, a two-pointer gesture pinches, the wheel zooms at the cursor, double-tap toggles fit and detail, and arrow keys, `+`, `-`, and `0` work from the keyboard. The stage locks the page scroll and traps focus; Escape closes it and focus returns to the opener. The controls are 36px on desktop and 44px on mobile, and the hint line states the gestures. No type, spacing, radius, or colour token was added; the viewer reuses the page, surface, border, accent, and shadow grammar. A rendered diagram is now contained by width and height (`max-width: 100%`, `max-height: min(56vh, 560px)`) instead of being painted at natural size with a horizontal scroll; the whole shape is visible in the message, and a quiet `Expand` action under the panel opens the viewer (clicking the diagram does too). Markdown tables are wrapped in a focusable horizontal scroll region with a `Scroll to see all columns` hint and an `Expand` action only while the table actually overflows. Every image inside message Markdown or a tool-output strip is a keyboard-reachable button that opens the viewer; image attachments and the file-preview image do the same. The viewer keeps the `design-v1.117` interaction model elsewhere: it is a modal surface, not a new route, and the inline transcript layout is otherwise unchanged. It was reviewed in a harness at 1440, 1024, 390, and 320px with a 1500x700 diagram, an image, and a five-column table, and in both themes at 1440 and 390px; the document reported no horizontal overflow and the console stayed clean, wheel and keyboard zoom held the cursor point, double-click toggled fit and 201%, and Escape closed the surface and restored the page scroll. A separate 1608x1442 flowchart was checked in a 638px message column: it fits at 562x504 with no sideways scroll instead of painting a cropped 1608px slice. Ten unit tests cover fit, zoom-around-point, clamping, and pan bounds.

## Design themes as CSS variables (v1.127)

The shipped Oktoso palette remains the default (`data-design` absent or
`oktoso`). Three selectable design themes join it, each with a dark and a light
token set in `packages/ui/src/tokens.css`:

- **Flight Deck** — dark-first control surface. Amber signal accent, square
  instrument radii, mono micro-labels and primary buttons, and a 24px dotted
  instrument grid on the transcript field.
- **Broadside** — editorial paper. Warm paper surfaces, ink rules, vermilion
  accent, serif display titles (`Instrument Serif`, bundled in
  `apps/web/src/fonts/`), a double-rule topbar, square chips, and an ink primary
  button. This is the one deliberate addition to the font contract; the display
  face applies only to titles in this design, while body and control text stay
  on Inter and Plex.
- **Prism** — ambient glass. Pastel mesh backdrop, frosted chrome and panels,
  indigo accent, larger radii, soft shadows, a gradient primary button, a
  right-aligned reply bubble, and a gradient Needs-you strip.

`html[data-theme]` continues to own polarity (`dark` or `light`) and
`html[data-design]` owns the visual system, so the topbar mode toggle works with
every design. The contract gained `--font-display` and `--app-backdrop` as
shared tokens, and Prism adds `--glass-bg`, `--glass-bg-strong`, and
`--glass-edge`. Radii, shadows, palette, and type roles otherwise come from the
existing tokens. Settings → Appearance presents the four designs as buttons
with `aria-pressed`, a preview swatch, and a name-and-description pair; the
choice is stored locally under `oktoso-design` and applied before the app
mounts beside `oktoso-theme`. The type scale, spacing steps, information
architecture, routes, and interactions are unchanged.

All six design × polarity combinations were measured: muted and faint text
clear 4.5:1 on their surfaces, `border-strong` clears 3:1 on the card surface,
and `--on-accent` clears 4.5:1 on accent and accent-strong. The themes were
reviewed with `ui:review --designs` at 1440 and 390px across the main views with
no horizontal overflow, console errors, or page errors; the accessibility e2e
covers the picker's names, pressed state, persistence, display font, mode-toggle
retention, and phone-width overflow on the main views.


## Session artifacts panel (v1.128)

The session chat gains one read-only review surface for what the agent read,
wrote, or edited in the loaded transcript. It is a new panel on the existing
right-hand slot, not a new route or rail destination.

- **Topbar entry.** The chat topbar carries `Artifacts` with a layers icon and
  the count of images and files from loaded activity (count omitted at zero).
  The toggle exposes `aria-expanded` and `aria-controls`, saves
  `?artifacts=1` on the chat route, and is mutually exclusive with Details; Ask
  closes both. Opening Artifacts from an open Details replaces the previous
  panel entry instead of stacking columns.
- **Breakpoints.** 340px column at 1320px and above, 360px right overlay at
  761–1319px, and bottom sheet capped at 86dvh at 760px and below. Opening
  moves focus to the close control; overlay layouts are modal dialogs that trap
  Tab and return focus to the toggle on close. Deliberate Details closes also
  return focus to the Details toggle; switching panels leaves focus on the
  newly activated control.
- **Content.** Images are read tool outputs rendered from the bytes the tool
  returned, deduplicated by path with the newest bytes and a read count. Files
  are read/write/edit tool paths resolved against the session directory (or
  kept absolute outside it); a changed file surfaces its latest write or edit,
  otherwise its latest read. `All`, `Images`, and `Files` are pressed-state
  chips with counts; a search field filters by name, path, MIME type, or
  operation. All previews six newest images and seven files with `View all`;
  Images and Files page in batches of 48 and 50 with `Show more`.
- **Shared surfaces.** A thumbnail opens the existing pan-and-zoom media viewer
  with an artifact footer (`n of N`, meta, `Show in chat`) and edge previous /
  next buttons while adjacent images exist; Left/Right traverse adjacent images
  instead of panning, and the hint line names the keys while a pager exists. A
  file row opens the file-preview sheet grammar with the snapshot or unified
  diff, a payload stub above 64 KB, and a pinned `Show in chat` footer.
  Scrollable code and diff bodies are keyboard-focusable with the accent
  outline; a nested payload reader owns Escape and Tab.
- **Native modal surfaces.** The shared media viewer, transcript file preview,
  and artifact snapshot sheet are native modal `<dialog>` elements opened with
  `showModal()`. Their `::backdrop` replaces the hand-rolled scrim, so the page
  behind them is inert for pointer, focus, and the screen-reader virtual cursor;
  Escape, backdrop click, focus return, and nested dialog stacking remain
  deterministic.
- **Derivation stability.** Resolved paths, metrics, and snapshots are cached
  per message identity. A per-session tracker fingerprints only messages with
  artifact-affecting tool events and returns the previous artifact object when
  a streaming update touches only text/reasoning, so the memoized panel and
  topbar count effect do not re-run for every stream delta.
- **Show in chat.** Closes the viewer or sheet; below 1320px it also closes the
  drawer. The transcript expands the matching Agent activity group, scrolls the
  exact step tile to center, focuses it, and rings it with the 2px accent inset
  for 2.8 seconds. A new locate clears the previous ring.
- **No new token.** The panel reuses the sidebar surface, border ladder, 8px/4px
  radii, type roles, chip grammar, activity family hues for read/write/edit,
  payload stub, file preview, media viewer, and reduced-motion rules.

**Verification.** `ui:review` against a local fixture hub captured Overview,
Inbox, Sessions, New session, Search, Providers, Settings, Chat with Details,
and Chat with Artifacts at 1440, 1024, 390, and 320px in dark and light (72
captures, zero overflow, console, or page errors). The chat e2e adds pointer
and keyboard-only flows for the panel, filters, search Escape, viewer paging,
diff preview, overlay Tab trapping, focus return, locate-to-activity focus,
native `:modal` assertions, inert-background focus checks, and backdrop close;
unit tests cover the derivation and tracker identity/invalidation
(`session-artifacts.test.ts`). The benchmark measured 0.233 ms → 0.036 ms pure
stream derivation and 15.9 ms → 0.5 ms for 100 production-bundle panel updates
with 1,100 images and 80 files. The prototype is
`docs/prototypes/session-artifacts.html`. All 1,508 unit tests and the
accessibility e2e pass.

## Previewable Markdown file links (v1.129)

A Markdown link to a session file used to download its bytes even when the
file had a preview kind. Previewable session-file links now open the existing
file preview sheet, matching the file mentions in message prose:

- **HTML** opens in the sandboxed `allow-scripts` frame through the
  directory-scoped preview ticket, so a generated report keeps its relative
  assets in an opaque origin.
- **Markdown** renders as a document; text and code render as preformatted
  source; images, PDF, audio, and video use their existing preview bodies.
- **Fallback.** A session-file link without a preview kind (for example an
  archive) still downloads through the validated session-file route. A link
  outside the preview roots and artifacts stays plain, and a context without a
  preview handler keeps the download fallback.
- **No new visual token.** The preview sheet's native modal dialog, focus trap,
  Escape/backdrop close, focus return to the clicked link, and mobile bottom
  sheet are unchanged.

**Verification.** The chat e2e clicks Markdown links to `reports/report.html`
and `notes/plan.md`: the preview sheet opens with the matching title, the HTML
iframe carries `sandbox="allow-scripts"` and a `/preview/…/report.html` ticket
URL, no download event fires, and Escape closes the sheet.

## Single-door Inspector (v1.130)

The session chat now has one right-slot Inspector instead of separate Details
and Artifacts controls. The topbar carries one `Inspector` button with the
layers icon and the artifact count when nonzero; Ask remains its own control.

- **Tabs and state.** The Inspector header reads `Inspector` with the active
  tab's subtitle (`Session details` or `Images and files from agent activity`),
  one close control, and a two-tab bar (`Details`, `Artifacts n`). A tab mounts
  on first activation and stays mounted while the Inspector is open; only the
  active tab fetches or renders content, and switching tabs preserves filters,
  search, paging, inline Details forms, and scroll positions. Switching tabs
  uses a replace navigation; closing unmounts the Inspector and reopening
  restores the last active tab. On wide screens the Inspector auto-opens on
  Details (unless an assistant entry is active); closing it stays closed for
  that history entry.
- **Surface.** Above 1320px it is a 340px column beside the transcript; at
  761–1319px a 360px right overlay with a scrim; at 760px and below a bottom
  sheet capped at 86dvh. Overlay Inspector is `role="dialog"` with
  `aria-modal="true"`, focuses `Close inspector` on open or when an open column
  is resized into an overlay, traps Tab across visible controls only (the
  hidden tabpanel is skipped), closes on Escape or the scrim, and returns focus
  to the Inspector toggle. Desktop opens without moving focus; Escape closes it
  back to the toggle. Inline Rename and Move forms consume Escape first even
  when focus has left the form; Escape in the Artifacts search field clears the
  query first. ArrowLeft/Right/Home/End move tab selection with focus.
- **Routing.** Canonical chat links use `?inspector=details` or
  `?inspector=artifacts`; legacy `?details=1` and `?artifacts=1` still resolve
  to the matching tab, and `?inspector=1&tab=artifacts` is accepted. Opening
  from the topbar on an overlay pushes one history entry, so Back, the toggle,
  Escape, and the scrim close by returning to the prior chat entry; switching
  tabs and closing on desktop replace. Ask replaces an open Inspector entry and
  closes the Inspector.
- **Unchanged.** Details and Artifacts content, actions, the native viewer and
  preview dialogs, Show in chat locate ring, provider APIs, and visual tokens
  are unchanged. The new `.session-inspector` wrapper reuses the sidebar
  surface, border ladder, chip grammar, type roles, and radii.
- **Prototype.** The single-door Inspector and full Details tab remain
  demonstrated in `docs/prototypes/session-work-review.html`.

**Verification.** The chat e2e adds a single-door test covering one topbar
control, tab switching with state preservation (filter, search, inline rename
draft, Details scroll), Escape precedence, arrow-key tab changes, last-tab
reopen, and deep links to either tab; the existing artifact and Details suites
drive the renamed Inspector controls and overlay Tab trap. Accessibility e2e
passes all 19 tests, including the Inspector modal focus trap skipping the
hidden tabpanel, and the unit suite passes 1,508 tests. The Inspector was
reviewed live at 1440, 1024, 390, and 320px in dark and light: no horizontal
overflow, no console or page errors, and the active tabpanel and close control
stay inside the viewport.

## Artifact paging and lazy thumbnails (v1.131)

The Artifacts panel's batch control moved out of the section header to a
centered secondary button below the items, labeled with the next batch count
(`Show 48 more`, or the partial remainder like `Show 4 more`) and given a
screen-reader noun (`images` or `files`). The header keeps only `View all n`
for the All tab preview. Clicking Show more appends the next batch in place;
the button moves down with the list and disappears when the final batch is
shown. The polite status region now reports shown counts (`Showing 48 of 141
images`) and updates on batch expansion.

Thumbnails load lazily inside the scrolling panel: an IntersectionObserver with
a 160px root margin in `.session-artifacts-body` activates a tile only when it
nears the visible area. Inactive and decoding tiles render the same 16:10 frame
with a pulsing image-icon skeleton, `aria-busy="true"`, and a disabled button;
onto-viewport data URLs get their `src` and decode as they enter view,
recorded attachments queue through a four-at-a-time fetcher, and the image
fades in on load. A
recorded image that fails to decode or fetch becomes the `Unavailable` state
instead of a broken image icon. A tab's content now mounts on the same render
as its tab switch rather than one effect later.

**No new token.** The skeleton reuses `--surface-3` and `--faint` with the
existing `skeleton-pulse` keyframes, and Show more reuses `.btn.small`; only
layout/focus selectors (`.artifact-section-more`, `.artifact-show-more`) are
added.

**Verification.** `apps/web` unit tests, the accessibility e2e, and the chat
artifact e2e pass; the new e2e covers 100 synthetic images and 60 files with
lazy offscreen placeholders, bottom Show more labels, final partial batches,
status counts, and the Files tab. `ui:review` captured the live Artifacts
Inspector at 1440, 1024, 390, and 320px in dark and light (8 captures, zero
overflow, page, or console errors; 6 compact thumbnails in each capture). Live
audit on a 141-image session measured `View all` dropping from
1,054ms with 93–128ms long tasks to 67ms with none, and only 27 of 48
thumbnails assigned/decoded until scrolled; at Show more the click took 60ms
with 39 of the new 48 tiles still skeletons, and at 141 images 90 were assigned
(20.1MB of data URLs) instead of all 141 (34.1MB).


## Windowed transcript and keystroke isolation (v1.132)

The transcript previously mounted every loaded message and activity group, so
DOM size grew with each older page. It now mounts only top-level rows near the
viewport (600px overscan) plus pinned rows, using measured height caches and
spacer rows. `TranscriptTimeline` keeps rows in a `.chat-timeline` wrapper with
`.chat-row` wrappers that preserve the existing 640px measure and date/last-row
spacing; unmounted ranges are plain spacer divs.

- **Windowing and anchoring.** Row heights are measured in layout and by
  `ResizeObserver`; height caches invalidate on width changes. A keyed row
  anchor (key + viewport delta) preserves position through prepends and
  measurement corrections, while the bottom is followed only when the reader
  was already there. Pinched focus, active edit, and message/artifact locate
  targets mount as extra segments with spacers between segments.
- **Navigation and focus.** A message deep link or artifact `Show in chat`
  request resolves an item by message id, mounts an offscreen target, scrolls
  it to center, and suppresses bottom-follow while it settles. Focused rows stay
  mounted when the reader scrolls far away. An open step panel's local state
  resets only if its row unmounts after focus leaves it.
- **Keystroke isolation.** The chat textarea uses `field-sizing: content` where
  supported; the previous JS auto-grow runs only as a fallback. Single-line
  typing therefore renders no transcript row, makes zero transcript DOM
  mutations, performs no JS `scrollHeight` read or style-height write, and
  leaves transcript geometry unchanged. Newline or wrap growth still resizes
  the composer and pins the bottom as before.
- **No new visual token.** The wrapper and spacers use existing spacing and
  surface rules; the composer keeps its 56–180px height bounds, typography, and
  padding. The only visual change is the absence of offscreen DOM work.

**Verification.** Unit tests cover offset/range math, spacer segments with
pinned rows, anchor round-trips, and message-id indexing. Chat e2e covers a
420-message paginated fixture (bounded mounted rows, anchor preserved while a
held older page prepends, focus pinning), an offscreen message deep link that
loads older pages and centers the target, an offscreen artifact locate, and a
180-message keystroke probe asserting zero transcript renders, mutations,
layout reads, style writes, and geometry changes. The probe is enabled only
when `window.__OKTOSO_TRACE_TRANSCRIPT_RENDERS__` is set.


## Transcript hardening (v1.133)

- **Keyed restoration.** The transcript saves a keyed row anchor alongside the
  existing pixel offset and restores the anchor on reload and back/forward.
  When that row is outside the loaded window it falls back to the saved pixel
  offset. The pixel-only `useScrollRestoration` restore is bypassed for the
  transcript while the hook still records the fallback offset.
- **Open-step pinning.** An open Activity step keeps its row mounted as a
  pinned segment after focus moves elsewhere and the view scrolls away; the
  existing focus, active-edit, deep-link, and artifact-locate pins remain.
- **Width changes.** Clearing the height cache on a panel-width change keeps
  the keyed reading row anchored at the same viewport offset.
- **History ceiling.** Loaded messages stay capped at 5,000 per session view
  across older-page prepends, message lookups, refreshes, and live upserts. At
  the ceiling the top control is replaced by `Earlier messages aren't loaded in
  this view. Reload the session to reset the loaded history.`; the focus bar's
  `Load older` action is hidden instead of calling a no-op, and auto-load and
  lookup loops stop adding pages. No new visual tokens were added; the notice
  reuses muted 11px (`--text-xs`) text and the existing centered
  history-control row.

**Verification.** Chat e2e now runs 8 windowed-transcript tests, adding keyed
anchor restore across reload (including a bare session URL whose wide-screen
Inspector auto-open replaces the same entry) and back/forward, per-entry anchor
restoration across a same-session Inspector push, anchor stability across a
1440→1024px width change, open-step pinning through focus loss and a far
scroll, and incremental request-level enforcement of the 5,000-message ceiling.
`scroll-store.test.ts` adds 3 anchor read/write/validation unit tests. Full
unit, accessibility, assistant, and targeted chat e2e suites pass, with the
known hidden-fixture transcript-loading failures unchanged.

## Activity image thumbnails (v1.134)

The Agent activity grid now previews image-producing tool steps directly. The
existing `docs/prototypes/session-work-review.html` already demonstrated the
two sizes; production keeps the same compact treatment.

- **Data.** `stepsFromParts` records the first image returned by a tool output
  (up to six already collected by `collectToolImages`) as a preview URL/name and
  count; the data stays cached with the message's steps. The expanded step
  panel continues to show the collected images through `StepOutputImages`.
- **Collapsed strip.** An image step replaces its 4px colour square with an
  18×11px, 2px-radius 16:10 thumbnail. The strip keeps its `aria-hidden`
  decorative role; the header count/error text is unchanged.
- **Expanded grid.** An image step becomes a 72px (4.5rem) tile with a 16:10
  thumbnail, metric caption, normal active/focus/status rules, and a `×N` badge
  for the count of distinct collected images (up to six), also announced as
  `N images` in the accessible label. Its accessible label includes the tool
  label, filename, status, and metric. Standard activity tiles are unchanged.
- **Shared loading.** The Artifacts panel's viewport observer and four-at-a-time
  attachment queue moved to `image-loading.ts` and are shared by both surfaces.
  Thumbnails activate only within the same 160px viewport margin, show a pulsing
  image glyph until loaded, fade in, and keep reduced-motion fallbacks. The
  source URL is resolved through the existing session/provider resource context.
- **No new visual token.** Sizes and colours come from the existing surface,
  border, radius, type, and kind-colour rules; motion reuses `skeleton-pulse`
  and the 140ms thumbnail fade.

**Verification.** Unit coverage checks preview extraction (first image,
filename, count, and no preview on text reads). Chat e2e checks the collapsed
image dots, hidden decorative role, loaded thumbnails, expanded image tiles with
filename labels, loaded images, and opening the step panel; existing agent
activity, Locate, and accessibility suites pass.


## Lazy transcript derivations (v1.135)

Loading older pages now keeps the windowed transcript responsive without paying
for offscreen or hidden derivations.

- **Mounted activity steps.** `groupTranscript` still builds the top-level row
  index and date separators for the whole loaded transcript, but activity steps
  and image previews are derived only when an activity row mounts. A grouped
  activity item caches its step list on the item; mixed message step runs reuse
  a per-parts cache. Offscreen older-page activity groups therefore do not parse
  tool outputs or resolve previews until the window reaches them.
- **On-demand artifacts.** The topbar and Artifacts tab counts use a cheap
  incremental count tracker: each message caches the unique image/file artifact
  identities it contributes, and the tracker diffs the message list by object
  identity so an older-page prepend only indexes the new page. Snapshots,
  diffs, metrics, sorting, and the full artifact objects are derived only while
  the Artifacts tab is mounted; once visited in an open Inspector the panel
  keeps its state and full list while tabs switch. Closing the Inspector drops
  the full derivation again.
- **Stable transcript inputs.** Artifact paths and subagent refs are updated
  through incremental set trackers keyed by per-message caches. Prepend and
  stream updates process only the changed region, and an unchanged set returns
  the previous array identity so the transcript resource context and child
  session effects do not churn on every delta.
- **No visual change.** There are no new tokens, sizes, routes, or controls.
  The loaded-history ceiling, windowing, artifact panel behavior, and activity
  step presentation are unchanged.

**Measured.** On a synthetic 5,000-message fixture (4,800 loaded plus a
200-message older page: 960 image reads, 686 file writes/edits, and 436
subagent tasks), a warmed Node benchmark measured an older-page prepend at
1.414 ms for full artifact re-derivation versus 0.065 ms for the incremental
count tracker, and 0.274 ms for full artifact-path resolution versus 0.072 ms
for the incremental artifact-path and subagent-ref trackers.

**Verification.** Unit tests cover deferred activity grouping and cached step
runs, count parity across prepends/edits/removals/directory changes, and
content-stable tracker updates. The windowed-transcript chat e2e adds an
older-page artifact test: the topbar count updates after the older page loads
and the artifact tab derives and shows the image on demand; the existing
windowed, activity-thumbnail, artifact, locate, accessibility, and assistant
suites pass.

## Sessions page and mobile hold (v1.136)

The chat sidebar hold in v1.124 covered only one desktop panel. The Sessions
page reorders on the same provider updates, and at 760px and below the chat
sidebar is hidden so the Sessions list is the phone home screen. Both surfaces
now share one hold model and one helper hook instead of two copies.

- **The whole panel holds.** The sidebar keeps its order while the pointer or
  keyboard focus is anywhere inside the `<aside>` — header, search, filters,
  list, or footer. The Sessions page does the same around its panel, and also
  holds whenever the page scroll is away from the top, covering touch scrolling
  on a phone. Leaving the sidebar or panel releases after 250ms; returning the
  page to the top releases the scroll hold immediately.
- **The sticky head carries the fraction.** The `All sessions` panel head is
  sticky at the top of the scroll region so the scope chips and the existing
  subtitle count stay visible while scrolling. That count becomes the same
  held fraction (`1/18`, `2/18`) with an accent numerator, faint total, and
  amber numerator for a blocking prompt. Tapping or clicking the fraction
  applies the held order immediately and keeps the new baseline held while the
  surface remains engaged.
- **Same live content and geometry.** Status dots, question marks, unread cues,
  titles, relative times, and the header's subagent count update from the held
  membership; folder order, row order, and preview membership stay fixed. New
  sessions wait, deletions apply immediately, and the Sessions-page time column
  matches the sidebar's fixed 34px slot. Manual search, provider/status filters,
  scope changes, Show archived, Refresh, and Load more re-snapshot the live
  order. Folder collapse and `+N`/`Less` stay immediate.
- **Scope limits.** `Root` uses the same hold over root-only folder groups. The
  flat `Subagents` audit list never holds and never shows a fraction.
- **No new token or chrome.** Both counts reuse the existing count type,
  accent, warning, and tabular figures. No extra icon, line, or layout-height
  change was introduced; Prism keeps its frosted surface behind the sticky head
  and Broadside keeps its rule.

The prototype now switches between the chat sidebar and the Sessions page,
with a scrolled panel demonstrating the sticky head, scroll hold, and tap-to-
sort. The helper layer adds a subagent-count test; the full unit suite passes.
A live synthetic 18-session check held `1/18` and `2/18` across
folder moves, status/title/time updates, and attention, with zero deltas for
header, panel, title, time-column, and row geometry; it verified the sticky
head at scroll, the 250ms sidebar release, return-to-top release, Subagents
live ordering, and clicking/tapping the fraction to apply the order. The
56-capture `ui:review` matrix (seven routes, both themes, 1440/1024/390/320px)
reported no overflow and no page or console errors.

## Relevant folder previews (v1.137)

The folder preview was capped at three roots when any root was recent, and
showed one stale root when every root was old. That let a four-day-old quiet
session show in an old folder, and let old attention or fewer than three
recent roots push a very recent fourth root behind `+N`.

- **Relevance is per root.** `previewFolderNodes` now keeps every root that is
  recent (branch activity within 24 hours), needs attention on itself or a
  descendant, is running itself or through a descendant, or is unread. The
  three-row cap and the stale-context row are removed.
- **Old quiet roots wait behind `+N`.** A folder made only of old quiet roots
  shows its header and `+N` count with no preview rows. Expanding `+N` reveals
  those roots; `Less` hides them again. Relevant roots keep the existing folder
  order and attention promotion, and opening `+N` shows relevant roots before
  old quiet ones.
- **Same rule everywhere.** The chat sidebar, Sessions page `All`/`Root`
  scopes, and the prototypes use the same relevance check. `Subagents` remains
  the flat unread audit list. Deplinks still reveal an old hidden root through
  `+N` without changing order.
- **No new chrome.** Folder headers, `+N`/`Less`, row heights, and time slots
  are unchanged; only which roots appear in the preview and the count in `+N`
  change.

Unit tests now cover uncapped recent roots, old-only folders showing no rows,
old quiet roots staying hidden behind recent ones, old attention/running/unread
roots staying visible, recent child activity keeping an old parent visible, and
an open old quiet root not being added to the preview. A synthetic Playwright
check verified all four recent roots visible with the old quiet root behind
`+1`, an old-only folder with no rows behind `+2`, old attention/running/unread
roots visible, recent-child parent visibility, `+N`/`Less` toggling, and chat
sidebar parity. The full unit suite passes, and typecheck and the prototype
smoke check pass.

## Handoff auto-approval feedback (2026-12-22)

The handoff auto-approval policy is kept as two keys, but the thread control no
longer looks active when it cannot act. A thread's `Auto-send replies in this
thread` checkbox stays on the sent root row only and is disabled while the
global policy is Off or Paused; the note and a quiet `Open automatic reply
settings` action explain where to enable it, and an opted-in thread says it is
opted in while automatic replies are off or paused. When global replies are On
the note states the global limits still apply.

The source session now carries the same block reason the replying session's
card has. A pending reply on the sent root shows `Reply waiting in <target>`
followed by the one-sentence `replyAutoApprovalReason`; an auto-sent reply shows
`Replied automatically`, and a manual one stays `Replied`. The fields are
computed in the handoff read model alongside `replyState` and clear when a
manual approval sends the reply. The Settings → Automation → Handoffs panel
note states that every thread must also be opted in from its handoff row.

The pending proposal card drops the checkbox and the wording moves from
`Auto-approve replies` to `Auto-send replies`, since the control governs future
inbound replies rather than the card it sits under. No new token, route, or
navigation model was added; the new line reuses the 11px muted metadata role and
the quiet text action with a 44px mobile target.

The unit service suite and two chat e2e cases cover the off-state explanation,
the settings action, the enabled toggle, the auto-sent indicator, and reason
clearing. The `ui:review` fixture matrix reviewed chat off/on and Settings →
Automation at 1440, 1024, 390, and 320px in dark and light with no horizontal
overflow or page errors; the 24 captures were clean in the chat views. The
prototype reflects the new label and settings note, and the OpenAPI contract
stays current.

## Provider synthetic notices in the transcript (2026-12-26)

OpenCode `synthetic` message records now map to a `system` message with one
`synthetic` part (`description`, `text`, `metadata`). The transcript groups it as
its own compact, collapsed divider row, using a fixed source title (`Relay
notice`, `Shell notice`, `Subagent notice`, `Fork notice`, `Session notice`, or
`Synthetic notice`), optional source status (`exit 0`, `completed`, `auto`), a
one-line ellipsis description, and a `Show message` toggle. Expanding shows the
full description when it was truncated or multi-line, then the body: block
Markdown for notices, or a preformatted log for shell sources. The body is
capped at 22.5rem and scrolls, matching the Agent activity detail cap; the row
reuses the shell/compaction divider rhythm, 11px metadata, and existing text
button; no new token, colour, or route is added.

Stress data from 1,500 sessions: 490 transcript synthetic rows across 203
sessions (up to 14 per session), descriptions up to 2,870 chars (p90 393), and
bodies up to ~52 KB (p90 ~7.6 KB). Fourteen collapsed rows now measure 526px at
1440px and 806px at 390px; an expanded 120-line row stays at 398–418px with a
360px scroll body and zero horizontal overflow. The static synthetic-notice
prototype carries the same stress fixture. Synthetic inbox items that have not
yet been delivered merge into the transcript as pending notices with the same
row shell and a `Queued · next run` status; the provider inbox carries the
description and metadata for that row, and delivered notice ids are skipped.
The hub handoff card remains the canonical handoff record. The OpenAPI schema
includes the new part and inbox fields. G2 chat keeps its six-line readable
scope: Hermes `tool` output text stays out of the glass transcript and feeds the
compact activity step count, while images inside tool rows still become `IMAGE`
lines. Synthetic notices become one clamped 52-character glass line prefixed by
source (`RELAY`, `SHELL`, `SUBAGENT`, `FORK`, `SESSION`, or `NOTICE`), never
their body; stored G2 messages are compacted to minimal tool markers, image
parts, and synthetic summaries so large tool outputs do not stay in memory.
Ignored rows no longer satisfy the readable-page check.

## Relay auto-reply delivery for expected answers (2026-12-26)

Automatic replies in a thread that expects an answer always start a visible
turn in the source session, even when the Settings delivery option is
`Synthetic notice`. Synthetic delivery is limited to status-only threads
(`expectsReply: false`), where it queues an inbox notice without waking the
source or inventing a transcript row. The Settings option and helper copy name
that distinction; the static handoff prototype uses the same wording. No new
route, token, or layout was added.

## Relay approvals on the glass (2026-12-23)

The earlier `design-v1.93` note that G2 has no `handoffs` scope is superseded:
the G2 profile now includes it, and the boot snapshot can carry pending relay
proposals beside attention and automation approvals. The glass lists each
pending relay as a blocking `▲ Relay to <target>` Inbox row with the message
summary on the existing attention detail screen.

The action list is `Send relay`, `Read relay…` when the summary overflows or
Why/Evidence exists, `Cancel`, and `Open chat`. `Send relay` approves through
the handoff approve route and requires a sent result; `Cancel` uses the cancel
route; a failed send keeps the standard failure screen with Retry and Back.
`Read relay…` uses the existing seven-line reader with `RELAY · <target>` and
From/To, the full plain-text message, Why, and Evidence. Back returns to the
relay detail. Glass is read-only for the relay text; editing stays on the web
owner surface. The phone bridge mirror drives the same flow, and handoff events
refresh Inbox/Home. No new type role, spacing step, radius, glyph, control,
route, or navigation model was added.

Five relay-model unit tests, hub app tests for the G2 snapshot/scope/approve
path, and one G2 e2e real-hub flow (read, approve, then cancel a second relay)
cover the change. The snapshot contract is regenerated in OpenAPI; the full
unit suite and G2 e2e file pass.

## Read-only relay capture and write boundary (2026-12-23)

The relay protocol now supports a read-only foreign-origin source for one-way
handover while enforcing read-only at the provider write boundary. Provider
session refresh diffs changed rows and publishes one debounced `session.sync`
`session.updated` event; `HandoffService` reconciles a session's recent
transcript from that sync, provider completion events, and the manual
`POST /api/v1/handoffs/scan` route (also called once when a read-only web chat
opens and by G2 `Refresh data`). Only finalized assistant rows after the newest
user turn are considered, pending proposals older than a new user turn are
cancelled, and SHA-256 proposal fingerprints persist in bounded hub state
(`handoffScans`) so cancellations and restarts do not recreate cards.

All provider writes guarded through `SessionService` (`send`, queue, retry,
edit, interrupt, compact, options, branches, fork, undo/redo/restore, move,
rename, delete, synthetic notices, provider attention actions, and the
`SessionActions` form path) reject a read-only session with a 409 conflict;
hub-owned read markers, archives, drafts, and local data stay writable. A
read-only source can approve a root relay because approval writes only to the
writable target and the root defaults to `expectsReply: false`; read-only
targets are rejected at proposal/capture, return replies toward a read-only
source surface as `handoff.capture_failed` reasons, synthetic receipts and
auto-replies are skipped, and the read-only web bar offers `Scan for relay`.
No new type role, spacing step, radius, glyph, or timer was introduced.

## Relay inbox parity and cancellation persistence (2026-12-23)

Pending relays now share visibility and actions across the owner surfaces
instead of living only on the glass. The main web Inbox merges pending
handoffs as blocking `Relay` cards (`Relay to <target>`, message summary,
From/Why/Evidence detail) with `Send relay` and `Cancel`; Overview needs counts
them with approvals, the Sessions rail previews them, and handoff events or
SSE refresh them. The Even G2 phone companion lists forms and pending relays
together in **Needs you**; a relay row opens a review panel with From/To, the
full message, optional Why/Evidence, `Send relay`, `Cancel relay`, and `Close`.
Cancel relay and Send relay call the handoff routes, while Close only returns
to the list and leaves the proposal pending.

Cancelled in-band replies stay cancelled across transcript rescans and hub
restarts. Reply capture persists a bounded fingerprint keyed by parent relay
and reply text, skips an existing cancelled reply with the same text instead
of re-proposing it, and backfills that fingerprint for legacy cancelled replies
on the next scan. The phone relay panel wraps long unbroken messages at 320px.
No new type role, spacing step, radius, glyph, route, or navigation model was
added.

## Retry review (2026-12-25)

Turn retry is review-then-confirm, not a one-click write. Every web retry
surface — the assistant error card, the inline error attention card, and the
completed reply's `Regenerate` action — opens one inline `.retry-review` panel
in place. The transcript and error stay visible; `Cancel` is focused first and
Escape closes the panel and returns focus to the trigger.

The review shows the preceding user prompt clamped to two lines with
`Show full prompt`, attachment names, `On <model>` with the model picker when
the provider exposes options, `Failed on <old>` when the failed attempt used a
different model, and a capability-aware history effect. Providers with
branches (Open WebUI) say the current answer stays in the branch history and
keep the confirm primary. Rewriting providers (OpenCode) use the danger tone
and say the message and error are removed and resent. A mid-run failure with
partial output on a rewriting provider says partial output is removed, makes
Continue primary, and states `Continue keeps the partial work.` A blocked
retry lists the changed files, disables the confirm, and offers `Edit & fork`.

The preview comes from the read-only `GET /api/v1/sessions/{ref}/retry/preview`
route; it never stages a revert, adds a sibling, or starts a run. Providers
report `preservesHistory`, an optional resolved `model`, and a `blocked`
reason with files when applicable. While the request is in flight the buttons
disable and the confirm reads `Retrying…`; hub/provider failures render inline
in the panel without removing the failed turn, and only success refreshes the
transcript. The model picker saves through the existing session-selection
path and holds the confirm disabled until the change settles.

On G2, `Turn failed` lists `Retry…` and `Back`. `Retry…` opens `RETRY TURN`
with `On <model>` and `Removes failed turn` or `Keeps old answer`; its rows
are `Cancel` first and `Retry`, and a blocked or unreadable preview shows the
reason with `Cancel` only. The failure screen never retries directly.

No new type role, spacing step, radius, color token, glyph, or navigation
route was added; the review reuses the existing card/control grammar and 32px
desktop / 44px mobile button targets. The prototype's inline error card mirrors
the review before retry.
