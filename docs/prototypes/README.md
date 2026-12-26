# Oktoso UI prototype

Static prototype for the Oktoso web client. It uses mock providers and sessions. No backend is required.

## Run

From the repository root:

```sh
python3 -m http.server 4174 --bind 0.0.0.0 --directory docs/prototypes
```

Open <http://127.0.0.1:4174>.

## What to try

- Switch between Inbox, Sessions, Search, Providers, and Settings.
- See running shells, their output preview, and detected ports and URLs in Overview.
- Open a session from the inbox or session list.
- Approve or deny the OpenCode permission card.
- Answer the Hermes question.
- Send a message in the chat composer.
- Create a new session with the plus button.
- Toggle the theme with the sun/moon button.
- Resize the browser to a phone width to see the mobile navigation.
- On mobile, open a session and tap the details icon.
- Open **Artifacts** in a session to glance at the images and files the agent read, wrote, or edited. It is a right sidebar above 1320px, a right drawer at 761–1320px, and a bottom sheet below 760px. Try the theme toggle, filters, image viewer, and file diff; each preview links back to its step in Agent activity.
- Open **Session work review** to try the proposed Inspector tabs, the current full session Details panel, loaded-transcript scope, unified image viewer, occurrence history, and Open step round trip.

## Design concepts (UI revamp)

Three full visual concepts over the same mock data and frozen IA, each with
Chat, Inbox, and Overview screens. Switch concept and screen from the floating
bar, or deep-link with `?screen=inbox`. Add `&clean=1` to hide the bar for
screenshots.

- [Flight Deck](revamp/v2/flight-deck.html) — a control surface. Dark,
  instrument-like, with a live fleet ticker, an amber signal accent, a
  run-monitor column with a timeline and telemetry, and a stamped activity
  ledger in the transcript.
- [Broadside](revamp/v2/broadside.html) — an editorial broadside. Warm paper,
  ink rules instead of cards, Instrument Serif display titles, vermilion
  accents, a masthead and numbered index rail, and a marginalia column beside
  the transcript.
- [Prism](revamp/v2/prism.html) — an ambient glass workspace. Cool pastel
  mesh background, frosted panels, soft depth and 20px radii, indigo accent,
  chat bubbles, and a gradient hero tile on the overview.

The earlier token-swap pass is kept for reference at
[Design directions](revamp/index.html) (**A · Ink**, **B · Paper**,
**C · Studio**; `?dir=paper&screen=inbox&theme=dark`).

These are exploratory proposals; they do not change the frozen prototype or the
product.

## Demo pages

- [Synthetic notices](synthetic-notice.html) — compact transcript notice vs
  agent-activity tile vs queued inbox notice for generic provider synthetic
  messages from any producer.
- [Markup in messages](markup-rendering.html) — side-by-side “today” vs
  “proposed” rendering for tool-result XML, full HTML documents, unclosed
  tags, inline HTML, escaped entities, Markdown, and already-fenced code.
- [Session markup](session-markup-chat.html) — the proposed rendering inside a
  real conversation layout, with the per-message **View source** toggle.
- [Tool output variants](markup-variants.html) — four treatments for detected
  markup, using the app's actual chat CSS and message classes. Switcher at the
  top; the code fence stays bordered in every variant.
- [Compact text blocks](compact-tool-output.html) — independent output and
  code-block compactness iterations (C1–C4 × K1–K3), defaulting to the
  shipped tight surface and slim code header.
- [Contained result blocks](compact-contained.html) — the corrected set where
  every output keeps a border/surface even when collapsed, and code keeps its
  border but drops the filled top bar.
- [Syntax highlighting](syntax-highlighting.html) — off, restrained, and
  contrast token palettes for code fences and optional tool output, with live
  per-token contrast ratios in both themes.
- [Large payloads](large-payloads.html) — the inline budgets and the stub /
  full-screen reader grammar for whole-message JSON, code, tool output,
  data URLs, and raw base64. Includes the JSON formatted/raw comparison.
- [Result blocks](polish-oc-kd.html) — one anatomy for tool output and code:
  a language header with Copy, a clamped raw preview that always includes the
  first line, and a full-width footer that owns the only expand control. The
  surface tone carries provenance; no category labels. Includes a forced
  header/footer state reference.
- [Compact chat ideas](compact-ideas.html) — a wider brainstorm of output and
  code treatments, kept for reference.
- [Background work redesign](background-work.html) — compare an inline
  workbench, a split inspector, and action-first cards for running shells and
  subagents. The page includes the intent model and self-audit.
- [Session chat live work options](session-chat-lite.html) — opens on the
  refined A2 status line, with the A1 transcript card and A3 topbar peek kept
  for comparison. Each starts collapsed.
- [Session chat live work dock](session-chat-work.html) — the earlier, busier
  chat pass with tabs and a pinned footer, kept for comparison.
- [New session from Details](new-session-from-details.html) — the Details
  quiet **New session** action beside **Move session** in Working context. It
  opens a fresh-chat dialog prefilled with this session's provider, project,
  agent, and model; **Fork session** stays separate in the footer and copies the
  conversation. Includes the shared-checkout note and the mobile sheet.
- [Session artifacts](session-artifacts.html) — a session-level review surface
  for what the agent touched: image reads as a thumbnail grid and read, written,
  and edited files as a compact list with operation badges. It is a right
  sidebar on wide screens, a right drawer on tablets, and a bottom sheet on
  phones. Filters and search cover the whole list; a thumbnail opens the image
  viewer, a file row opens a code or unified-diff sheet, and **Show in chat**
  expands and highlights the matching step in Agent activity. Append
  `?panel=1` or `?filter=files` to deep-link the open drawer or a filter.
  Synthetic data only.
- [Session work review](session-work-review.html) — a detailed interactive
  proposal for the audit's work-review revisions. Compare **Inspector tabs**
  (Details and Artifacts share one right-slot Inspector; shipped as
  `design-v1.130`) with **Two doors** (the earlier separate Ask, Artifacts, and
  Details topbar controls). The Details tab
  mirrors the current session details panel: inline Rename, Connection with
  reference copy, Working context with Move session / New session, Data
  exports, Lineage tree, State, Usage, Lifecycle archive, Danger delete
  confirmation, and the pinned footer action stack. The Artifacts tab
  states its loaded-transcript scope and offers **Load older activity**;
  repeated paths show `×2` or `Edited ×3`, with occurrence arrows in the unified
  image viewer and an edit-history navigator in the file preview. **Open step**
  expands the exact Agent activity group, opens and focuses the inline step,
  and on overlay layouts closes the Inspector into a **Back to Artifacts** bar
  that restores filter, search, and scroll. Includes the **Audit notes** panel,
  native dialogs, and responsive desktop, drawer, and bottom-sheet layouts.
  Synthetic data only.
- [Missing workspace chat](worktree-lifecycle.html) — the Phase 1 and 2
  workspace lifecycle: the transcript stays readable, a warning banner explains
  the removed checkout, and the composer pauses. **Move session** opens a dialog
  with the project's main checkout recommended and a searchable destination
  combobox; **Archive** opens the preflight and flips the banner to the neutral
  archived state, with **Restore workspace** and **Unarchive**. Use the
  **Missing / Archived** tabs to compare the states; **Reset demo** restores
  the missing state.
- [Composer directions](composer-redesign.html) — compare four inline composer
  structures: the current row with Relay removed, a two-tier toolbar, a
  command-first palette, and an expand-on-focus pill. Includes research notes
  and a tradeoff table. Type `/relay` in any composer to open the interactive
  peer picker; arrow keys, Enter, Escape, and the provider chips work. Switch a
  variant to Busy to see attachments, suggestions, Steer, and Stop, or open C's
  command palette with Show commands.
- [Folder-aware session rows](sidebar-folders.html) — compare the current
  prefixed titles with four sidebar directions that lift repo and worktree
  context into the row: a prefix lift, path-first rows, collapsible folder
  groups, and adaptive clusters inside the existing timeline. Append `?live`
  when the page is served from the hub origin to render the signed-in hub's
  sessions instead of the synthetic sample.
- [C sidebar interaction prototype](sidebar-c-interaction.html) — exercise
  folder hover/focus, collapse and expand, inline `+N`, nested subagents,
  activity-order versus stable-order, and simulated new-session/reorder events
  with synthetic data.
- [C sidebar selection prototype](sidebar-c-selection.html) — compare the
  current active-first preview with strict chronological selection, then test
  deeplinks to an old root, a stale root, and a nested subagent. The proposed
  mode opens and reveals the target without changing the sort order.
- [C sidebar positioned canvas](sidebar-c-positioned.html) — the same compact
  folder list in two layout modes. Flow lays groups out in document order;
  positioned pins each group to a measured canvas and animates coordinates.
  Reorder while scrolled and compare the recorded scroll position, frame range,
  and `scrollHeight` for each action. Both modes held `scrollTop` through a
  reorder; the live jerk came from FLIP transforms growing the scrollable
  overflow, not from flow layout, and is fixed by clipping the group box.
- [Session status family prototype](session-status-family.html) — compare seven
  marks for a parent that is running through a subagent while its own turn is
  idle: the current solid dot, a hollow ring, a nested dot, a split fill, a
  muted fill, a solid dot with a branch glyph, and a solid dot with a running
  count. Shows the C sidebar at actual size with 5× dot enlargements, the error
  and idle grammar, both themes, and the screen-reader names. The hollow ring is
  the chosen production mark.
- [Session attention glyph prototype](session-attention-glyph.html) — replace
  the status dot of a session blocked on a question, permission, or approval
  with a help circle, alert triangle, pause bars, exclamation, or amber dot.
  The 10px glyphs overhang the existing 6px slot by 2px, so the title start and
  the 31px row height stay unchanged.
- [Legible question mark prototype](session-attention-question.html) — compare
  the 10px circled mark, a standalone 12px question mark in the 6px slot, a
  14px mark that crowds the title, and a 14px mark in a 12px column. The 12px
  version keeps the title start and the 31px row height.
- [Hover-hold sidebar](sidebar-hover-hold.html) — a synthetic folder list
  that reorders every 1.4s, shown as both the chat sidebar and the Sessions
  page. The sidebar holds anywhere inside the panel while hovered; the Sessions
  page holds while scrolled away from the top, with a sticky head and the same
  count fraction. A blocking prompt turns the fraction amber. Hover or tap the
  count to sort; leaving the sidebar releases after 250ms and returning to the
  top releases the page. No extra icon or line; the flat Subagents audit list
  does not hold. Folder previews show every recent, attention, running, or
  unread root; old quiet rows sit behind `+N`, including the sample old rows
  that move into the preview after an update.
- [Read-aloud loading cue](tts-loading-cue.html) — hear the quiet 392Hz
  buffering pulse and see the `Part n/N · ···` state. The pulse starts after a
  350ms gap and stops when the next part arrives.

## Scope

The prototype covers the information architecture, visual language, and key flows from `docs/ui-ia.md`. It does not call real provider APIs. Data resets on reload.

## README captures

`?capture=inbox` and `?capture=session` are deterministic capture modes for the
README images. They freeze the clock, force the dark theme, disable animation,
and open the session at the top. `pnpm brand:screens` uses them; see
[`docs/brand/README.md`](../brand/README.md).
