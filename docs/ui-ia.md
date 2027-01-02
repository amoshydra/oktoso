# Oktoso UI and Information Architecture

> Status: frozen in [`design-v1`](design-lock.md) on 2026-10-26, with the `design-v1.1` session transcript revision on 2026-10-27, the chat shell alignment on 2026-11-02, the wide-field layout revision in `design-v1.13` on 2026-11-15, the reading-column alignment in `design-v1.14`, the mobile collision fixes in `design-v1.16`, the accessibility pass in `design-v1.17`, the accessibility follow-ups in `design-v1.18`, and session rename plus search label alignment in `design-v1.19`. Changes to this document follow the design lock policy.

This document defines what the hub looks like, how it is organized, and how the same information architecture adapts to desktop, mobile, glasses, and VR.

The interactive prototype lives in `docs/prototypes/index.html`.

## 1. Design brief

The hub answers three questions quickly:

1. What needs me now?
2. What was I working on?
3. How do I reply without switching tools?

The interface should feel like a workbench, not a marketing dashboard. Dense enough to scan many sessions, calm enough to read long agent replies, and fast enough to use from a phone or glasses.

### Primary users

- A developer running agents on a desktop, laptop, Raspberry Pi, and phone.
- A person who checks in from mobile and wants to approve or answer without opening each provider.
- A glasses or VR user who needs a glanceable inbox and short replies.

### Jobs

- Triage approvals and questions.
- Find a session by provider, project, or recency.
- Read a reply and send a follow-up.
- Start a new session with the right provider, project, agent, and model.
- Move between devices without losing read state or drafts.
- See when a provider is offline or needs authentication.

## 2. Information architecture

```text
Oktoso
├─ Overview
│  ├─ Shells
│  ├─ Ports & URLs
│  ├─ Usage
│  ├─ Runtime status
│  └─ Event stream
├─ Inbox
│  ├─ Needs approval
│  ├─ Needs an answer
│  ├─ Unread replies
│  └─ Errors
├─ Sessions
│  ├─ All sessions
│  ├─ By provider
│  ├─ By project
│  ├─ Active
│  └─ Archived
├─ Session
│  ├─ Transcript
│  ├─ Composer
│  ├─ Attention card
│  ├─ Inspector
│  │  ├─ Details
│  │  └─ Artifacts
│  └─ Actions
├─ New session
│  ├─ Provider
│  ├─ Project
│  ├─ Agent
│  ├─ Model
│  └─ First prompt
├─ Search
│  ├─ Scope (Sessions, Messages)
│  ├─ Sessions
│  ├─ Messages
│  └─ Filters
├─ Providers
│  ├─ Connection
│  ├─ Health
│  ├─ Capabilities
│  └─ Models
└─ Settings
   ├─ Appearance
   ├─ Notifications
   ├─ Shortcuts
   ├─ Devices and tokens
   └─ About
```

The global navigation has six destinations: Overview, Inbox, Sessions, Search, Providers, Settings. Overview is the default route. A session is a contextual route opened from Inbox or Sessions, not a global destination.

### History behavior

Every screen, session, overlay, and filter change that represents navigation is addressable by URL and participates in browser history.

- Rail and bottom-nav changes, session opens, session switches, new-session, provider add/edit, details on overlay widths, inbox filters, and search filter chips push a history entry.
- Search text is reflected in the URL with a short debounce and `replaceState`, so one search does not create one entry per keystroke.
- Back and forward restore the visible route, selected session, details state, shareable filters, and inner scroll positions for the content column and transcript.
- Back from a chat returns to where it was opened, including Inbox or Search. The topbar back action uses the same history behavior and falls back to Sessions when the chat was opened directly.
- Closing an overlay opened from the app steps back to the state that opened it. Closing an overlay opened from a deep link replaces the URL instead of leaving a trapped history entry.
- Local modal dialogs that are not URL-addressed (the media viewer, payload reader, local file preview, artifact snapshot, live-work dialogs, move/archive dialogs, model/agent sheet, and QR scanner) push a same-URL history sentinel while open. Back closes the topmost dialog without leaving the screen, nested dialogs unwind one layer per Back, and closing with a control removes the sentinel so the next Back leaves the screen. Route-backed overlays (Inspector, `?preview=`, new session, provider editor, assistant) keep their existing URL or history-state entry.
- Direct deep links restore the same screen after authentication. Signed-out links redirect through `/login?next=…`, and only same-origin app paths are accepted. Session refs stay opaque and URL-encoded.

## 3. Navigation model

### Desktop

- **Left rail:** global destinations with icons and labels. Labels stay on one line and ellipsize inside the 64px rail; hover exposes the full name. Provider health sits at the bottom.
- **Session sidebar:** search, filters, provider groups, project groups, session rows. This is the main browsing surface.
- **Main area:** inbox, session list, chat, provider settings, or search results.
- **Right Inspector:** one right-slot panel with **Details** and **Artifacts** tabs, opened from a single topbar **Inspector** control. Details carries session metadata, provider link, model, agent, cost, tokens, lineage, lifecycle, and actions; Artifacts carries images and files from loaded activity.

### Tablet

- Left rail stays.
- Session sidebar and main area share the screen.
- The Inspector opens in a sheet from the right; Details and Artifacts switch as tabs inside it.

### Mobile

- Bottom navigation: Overview, Inbox, Sessions, Search, Settings. The bar holds five items; a sixth requires shortening every label or moving to icons only.
- Sessions is the home list.
- Chat opens as a full-screen route.
- The Inspector (Details and Artifacts tabs) and filters open as bottom sheets.
- New session is a page-level action on Sessions and Inbox; it opens the inline panel.
- Providers live inside Settings on mobile.

### Glasses

- One focus at a time. No global navigation tree.
- Inbox, item detail, chat, and reply are sequential screens.
- Double tap goes back. Long press opens the contextual menu.
- The phone handles setup, long text, and complex forms.

### VR

- Spatial panels: Inbox on the left, Sessions in the center, Chat on the right, Details above or behind.
- A wrist or controller menu switches panels.
- The same routes and data as the web client.

## 4. Desktop layout

```text
┌──────┬──────────────────────┬──────────────────────────────────┬──────────────────┐
│ Nav  │ Sessions             │ Chat                             │ Details          │
│      │                      │                                  │                  │
│ Inbox│ Search…              │ Fix auth race in gateway         │ Provider         │
│ 3    │ [All] [OpenCode] …   │ OpenCode · build · running       │ desktop-opencode │
│      │                      │                                  │ Project          │
│ Sess │ Today                │ You                              │ oktoso        │
│      │ ● Fix auth race      │ Fix the auth race                │ Directory        │
│ Srch │   OpenCode · 2m      │                                  │ /home/me/...     │
│      │ ○ Q4 planning        │ Agent                            │ Model            │
│ Prov │   Open WebUI · 18m    │ The race comes from two          │ claude-sonnet    │
│      │ ! Pi deployment      │ writers sharing the refresh      │ Agent            │
│ Set  │   Hermes · 1h        │ token. One rotates it while      │ build            │
│      │                      │ the other reads it.              │ Cost             │
│      │ Earlier              │                                  │ $0.42            │
│      │ ...                  │ [Permission] Run shell           │ Tokens           │
│      │                      │ git push origin main             │ 142k             │
│      │                      │ [Allow once] [Always] [Deny]     │                  │
│      │                      │                                  │ Open in OpenCode │
│      │                      │ You                              │ Copy session ref │
│      │                      │ Continue with the failing test.  │ Interrupt        │
│      │                      │                                  │                  │
│      │                      │ ┌──────────────────────────────┐ │                  │
│      │                      │ │ Reply…                    ↑ │ │                  │
│      │                      │ │ / @ #                        │ │                  │
│      │                      │ └──────────────────────────────┘ │                  │
└──────┴──────────────────────┴──────────────────────────────────┴──────────────────┘
```

### Layout rules

- Left rail width: 64 px collapsed, 200 px expanded. Default 64 px.
- Session sidebar: 300 to 360 px, resizable.
- Inspector panel: 340 px column at 1320 px and above, 360 px right drawer at 761–1319 px, bottom sheet capped at 86dvh at 760 px and below; collapsible.
- Main area minimum width: about 400 px.
- The topbar and page content share one horizontal gutter: 24 px on desktop and 16 px on mobile. The topbar owns the page title; product pages do not repeat it in a hero card or in the transcript. It has no connection-status pill; connection state lives in the sidebar dot and the Overview connection bar.
- List pages use a 1320px content field. Sessions and search results become a table at 1100px and above: status dot, title, provider, project and agent, then time. Inbox and Providers use two columns at wide widths; below their breakpoints they collapse to one.
- Where a screen has page-level actions, they sit with a compact page lead in a toolbar above the first panel, not in a separate card.
- At widths of 1320 px and above the Inspector is a 340px column beside the transcript; below 1320 px it becomes a right-side overlay behind the topbar toggle, and at 760 px and below a bottom sheet. Details and Artifacts are tabs inside that one panel.
- At widths below 761 px, use the mobile layout: single column, bottom navigation, and full-screen chat.
- At 761–1100 px, the session sidebar narrows to 300 px and session rows return to the two-line title-and-facts layout.

## 5. Overview

- Overview is the default route and the only hub-wide report. It answers "does anything need me, what is running, what has this cost, and is the hub healthy?" in that order.
- **Needs you** opens the page when anything is waiting: one line with the count (`6 need you`), a blocking-first breakdown (`1 approval · 1 question · 2 unread · 2 errors`), and `Open Inbox →`. It is a read-only summary: no item rows, no approve, deny, or answer controls, and the Inbox owns those actions. A 2px amber inset is the only marker. The strip is absent when nothing waits; the page never spends a row saying "nothing needs you".
- **Shells** comes first: a panel listing running provider shells across every agent. Each row shows the command in mono, a green running pill, elapsed time as a clock (`4m 12s`, never `4.7 m`), the provider name, the owning session title, and the working directory. Three quiet actions follow: `Show output`, `Copy` (the command), and `Stop` for a running shell. The session title opens the session and is a 44px target on touch. The panel is always present; its empty state is `No running shells.` The list refreshes from `shell.*` hub events, ticks its elapsed time every second while a shell runs, and polls every five seconds. A provider that does not answer is named in a partial-list note, not by an endpoint or error body.
- **Ports & URLs** sits under the shell list when at least one shell mentions a link. URLs are clickable chips; a bare port is a quiet chip that is not turned into a guessed URL. Detection is heuristic: a URL or `localhost:PORT` in the command or captured output, or an explicit `port N`. The hub caps the output preview and says when it is showing only the latest bytes.
- **Usage** follows: a panel with a `Group by` chip row (Provider, Project, Model, Day) and a table of group, sessions, tokens, cost. Counts, tokens, and cost are right-aligned with tabular figures; an unreported figure is an em dash, never `0` or `$0.00`. The last row is `Reported total`, and a note states how many sessions did not report each figure.
- At 1320px and above Shells and Usage sit side by side (roughly 0.92fr and 1.08fr) so live work and cost share the width. Below 1320px they stack, and at 1100px and below the usage table becomes stacked rows: label and count, then `4.2M tokens · $12.40`.
- Day grouping follows each session's last update, never per-message usage; the note says so.
- The panel head states how many sessions were counted, so a bounded client-side walk never claims to be the whole history. When the walk reaches its cap the head says `the 1,000 most recent sessions` and the note says older sessions are not counted.
- **Hub health** is one closed disclosure at the bottom, not a row of status cards. Its summary answers "is the hub healthy?" without opening: providers online, uptime, and version, in muted text that turns amber with a dot when any provider is not online. Expanded, it holds the provider health rows, `Manage providers` and `Recheck`, and the runtime counters (version, uptime, event sequence, subscribers, replay buffer, storage, node). Provider editing, the raw event stream, and the duplicate runtime cards are gone from this screen.
- **Connection** is one compact status bar below Hub health: a semantic dot, `Hub connection`, the state (`Live`, `Connecting`, `Reconnecting`, or `Offline`), a short detail line, and a quiet `N queued` chip when sends wait. The topbar carries no connection pill. On desktop the rail footer shows only a dot badge with `role="img"` and a `Hub connection: <state>` accessible name and tooltip; on mobile the Overview connection bar carries the readable state because the rail is hidden.
- There is no hero. The page title is the only 16px heading and the browser owns the `h1`.
- States: no sessions, no reported usage (dashes plus the count note), loading, revalidating cached usage, and an inline error inside a panel. A failed refresh keeps the last report and says so. A failed health check leaves the disclosure usable and names the failure as partial, never as an endpoint or error body.

## 6. Inbox

The inbox is the default screen when something needs attention. It groups items by what the user must do.

```text
┌────────────────────────────────────────────────────────────────────┐
│ Inbox                                           3 need you         │
│ [All] [Approvals] [Questions] [Unread] [Errors]                    │
├────────────────────────────────────────────────────────────────────┤
│ BLOCKING                                                           │
│ ┌────────────────────────────────────────────────────────────────┐ │
│ │ PERMISSION · OpenCode · desktop-opencode         2m            │ │
│ │ Fix auth race in gateway                                       │ │
│ │ Run shell: git push origin main                                │ │
│ │ [Allow once] [Always allow] [Deny]                 Open        │ │
│ └────────────────────────────────────────────────────────────────┘ │
│ ┌────────────────────────────────────────────────────────────────┐ │
│ │ QUESTION · Hermes · rpi-hermes                   14m           │ │
│ │ Pi deployment notes                                            │ │
│ │ Which model should the gateway use?                            │ │
│ │ ( ) Hermes 3 70B   ( ) Hermes 3 8B   ( ) Custom                │ │
│ │ [Answer]                                           Open        │ │
│ └────────────────────────────────────────────────────────────────┘ │
│ UNREAD                                                             │
│ ┌────────────────────────────────────────────────────────────────┐ │
│ │ REPLY · Open WebUI · openwebui                   18m           │ │
│ │ Q4 planning                                                    │ │
│ │ “I pulled the launch risks into three buckets…”     [Mark read]│ │
│ └────────────────────────────────────────────────────────────────┘ │
└────────────────────────────────────────────────────────────────────┘
```

### Inbox rules

- Blocking items always come first.
- At 420px and below the filter chips take the full toolbar width and wrap; Refresh and New session move to their own right-aligned row under them. Above that, the tabs and actions share one row.
- New session is a page-level action in the Inbox toolbar; it opens the inline panel on Sessions. The same action sits in the Sessions toolbar.
- Filter chips expose `aria-pressed` for the active filter. Their accessible name includes the count (`Approvals, 2 items`), so the count is never a visual-only cue.
- At 1200px and above, cards form a two-column grid inside each group. Each card keeps its own height (`align-items: start`); a blocking card is no wider than any other card and is distinguished by its amber edge, not by spanning the grid.
- Each card shows type, provider, session title, age, a one-line summary, and actions.
- A card opens the session when the user clicks the title or the Open action.
- Approval actions complete in place. A successful action removes the card with a short transition and updates the badge.
- Pending relay proposals are blocking approval cards in the same Inbox list and count as provider approvals. Each maps to `Relay to <target>` with `Send relay` and `Cancel`; its detail shows From, Why, and Evidence. `Send relay` calls the handoff approve route and requires a sent result; `Cancel` cancels the proposal. Overview Needs you counts them with approvals, and the Sessions rail previews them with the same read-only rows.
- Complex forms show an "Open form" action. The form page uses the provider's field schema.
- Empty state: "Nothing needs you. Browse sessions or start a new chat."
- The inbox refreshes through SSE. A manual refresh is available but not required.
- The last successful items and approvals stay cached per screen. Returning to the Inbox renders them immediately while the background refresh runs; a cached empty list reads `Checking for requests…`, not the settled empty copy.

## 7. Sessions

The sessions view is the full browsing surface.
- The first page is cached in local storage after a successful load. When the hub is unreachable, the list renders that page and shows a quiet `Offline · showing the last synced list from <time>` line with Retry instead of an empty error. A cold load with no cache keeps the normal error state.
- The screen also keeps its last loaded page in memory. Returning from another route renders that page immediately and refreshes it in the background; a cached empty page reads `Checking for sessions…` until the refresh settles.
- Live session events settle before either list reorders. The Sessions page and the chat sidebar wait 1.2s of quiet after the last session event, with an 8s maximum wait so a continuous run is not starved. A burst produces one refresh; the sidebar animates that settled reorder once, and the Sessions page reorders without animating. Manual Refresh and navigation stay immediate.

```text
┌──────────────────────┬────────────────────────────────────────────┐
│ Sessions             │ All sessions                               │
│ Search…              │                                            │
│ [All] [OpenCode] …   │ Provider  All ▾   Status  Any ▾   Sort  New│
│                      │                                            │
│ PINNED               │ ┌────────────────────────────────────────┐ │
│ ★ Fix auth race      │ │ ● Fix auth race in gateway             │ │
│                      │ │ OpenCode · oktoso · build · 2m      │ │
│ TODAY                │ │ Needs approval · Run shell             │ │
│ ● Fix auth race      │ └────────────────────────────────────────┘ │
│ ○ Q4 planning        │ ┌────────────────────────────────────────┐ │
│ ! Pi deployment      │ │ ○ Q4 planning                          │ │
│                      │ │ Open WebUI · Product · 18m             │ │
│ EARLIER              │ │ “I pulled the launch risks…”           │ │
│ ...                  │ └────────────────────────────────────────┘ │
└──────────────────────┴────────────────────────────────────────────┘
```

### Session origin and read-only

- `origin` is the provider surface that owns the conversation (`api_server`, `telegram`, `cron`, `oneshot`, ...). It is provenance, never a project. Project/directory stays the working context and still drives previews, moves, and new-session prefill.
- Grouping falls back to the origin label when a session has no project or directory: `Telegram`, `Cron`, `One-shot`, then humanized unknown slugs. `api_server` and a missing origin fall back to `No project`.
- The `Folder - Task` title convention applies only when a project exists. A Telegram title keeps its dashes instead of being split into a fake folder.
- A foreign-origin session is read-only. The transcript opens and refreshes on read, but the composer is replaced by one compact bar: a lock glyph, **Read-only**, the owning origin, and `Reply there to continue.` It is not a disabled textarea and does not keep the empty composer frame. The chat header and details read `<Origin> · read-only`; Retry, Continue, Steer, Interrupt, Queue, and approval actions are not offered. Provider writes from every surface (send, steer, queue, retry, edit, interrupt, compact, options, branches, fork, undo/redo/restore, move, rename, delete, inbox updates, and provider attention actions) are rejected by the hub with a 409 read-only error; hub-owned read marks, archive state, drafts, and local data stay writable. A read-only source can still originate a one-way relay: approving the root card writes only to the writable target, the root defaults to no reply expected, and a reply block toward the read-only source produces a `handoff.capture_failed` notice instead of a sendable card. The read-only bar offers `Scan for relay`, which calls `POST /api/v1/handoffs/scan` for the open session; transcript reconciliation captures a relay block written on another surface. Provider session refresh emits a `session.sync` `session.updated` event for changed rows so handoff capture and open transcripts see eventless foreign-origin changes without a new timer.
- Read-only sessions have no live event stream. The hub does not subscribe to another surface's run.

### Session row

- One status mark: a dot for running, idle, error, or offline, and a 12px question mark for a blocking prompt. The row does not repeat the status as a pill; the accessible name carries the status word. A parent reports running while any subagent descendant runs, even after its own turn has ended. A session running its own turn keeps the solid success dot; a session upgraded by a running subagent uses the same success color as a 1.5px hollow ring on the existing dot, with the same faint halo. The accessible name reads `running in N subagents`. A failed subagent does not turn a successful parent into an error; that failure stays on the child row. A blocking permission, approval, or question replaces the dot with a 12px warning question mark instead of adding a badge; the accessible name names the prompt. A prompt on a descendant does the same on the parent row.
- Provider status is authoritative, with two resilience rules: a forked session with no busy/idle history is idle, and a busy run that has not updated for 30 minutes is treated as idle so the composer does not stay on Steer forever. A provider 404 removes the cached session instead of keeping a zombie header.
- Title, truncated to one line.
- Provider badge with the provider name.
- Project or directory basename.
- Agent and model when available.
- Relative update time, rendered as a `<time>` element whose `dateTime` carries the absolute update time.
- Unread is a read state, not a run status: the title stays 600 weight, the trailing time carries a 5px accent dot and renders in accent (`● 2m`), and the accessible name carries `unread`. The status dot keeps its own color.
- Attention badge when the session is blocked.
- A subagent row is indented under its parent, carries a 10px `SUBAGENT` tag, and keeps the same dot, title, provider, project, and time grammar. Subagents never carry a user-facing unread state; unread belongs to the root task. A parent row shows `N subagents` in its meta, plus `N running` for direct children when non-zero. Provider child unread flags are suppressed at the hub.
- A fork keeps its own root row and carries a 10px `FORK` tag. It is a sibling session, not a subagent, and joins the family through lineage rather than the disclosure tree.
- A parent with subagents has a chevron disclosure at the right edge of the card: 32px on desktop, 44px on mobile. The chevron is a separate control; the rest of the card still opens the parent session. Children indent 16px, with a quiet 1px rail.
- The tree is two levels in practice but supports more. A child that has its own children gets the same disclosure.

### Subagent tree

- The Sessions list defaults to the tree: root sessions first, their subagents nested and collapsed behind the disclosure.
- `All` is the tree. `Root` is a strict roots-only filter that still shows the child count. `Subagents` is a flat list of children for inspection.
- The scope chips are one flex group. At 760px and below they move below the session summary on their own row instead of competing with the count text.
- The header count reads `N sessions · M subagents`; the line ends `unread first, then newest`. A parent is ordered by the newest update in its branch, so a running child lifts its parent.
- The Sessions page's `Subagents` audit list pins an `Unread` group above the rest. The group head reads `UNREAD` with a count and a rule; unread subagents sort newest first, then the rest stays newest first. Folder groups do not pin unread. A subagent never contributes an unread flag to its parent; provider child unread is normalized away, so it cannot create a parent `N unread` cue or an Inbox unread item. The group disappears when empty.
- The chat sidebar groups by folder and shows the row cue without pinning unread. Search keeps relevance order and shows the same cue.
- Subagents whose parent is not in the loaded page appear under `Subagents without a loaded parent`, with the same tag.
- The chat sidebar uses the same tree inside its folder groups. It expands the active session's parent chain automatically and keeps a family under the parent's folder even when a child updates later.

### Filters

- Provider: all, or one configured provider.
- Project: all, or one project.
- Status: any, running, idle, error, offline.
- Attention: any, blocking, unread.
- Sort: newest, oldest, provider, project.

### Grouping

- Default: by folder, using the real workspace or project path. Folder order follows latest activity; a folder with a blocking prompt moves first. Each folder previews every relevant root — activity within the last 24 hours, a root or descendant that needs attention, running work, or an unread root — in the folder's order with no three-row cap. Old quiet roots stay behind the inline `+N`, including folders whose roots are all old quiet, which show no preview rows.
- `Show archived` in the page toolbar includes hub-archived rows; the default list and every other surface omit them.
- Folders start open. A manual collapse lasts for the current list session; it is not a stored preference.

## 8. Session and chat

The session view is the core reading and reply surface.

On desktop, a 300px session sidebar sits between the rail and the transcript. It carries search, provider and status filters, folder groups, the parent/subagent tree, the active row, and an All sessions action. It is hidden at 760px and below, where Sessions remains the home list.

While the pointer or keyboard focus is anywhere inside the chat sidebar, automatic reorders are held. The Sessions page uses the same hold model: its panel holds while the pointer or keyboard focus is inside it, and also while the page is scrolled away from the top, with the `All sessions` head sticky so the count stays visible. The existing count becomes a held fraction such as `2/100` (or `2/12` in the Sessions subtitle): the numerator is accent, the total faint, and a blocking prompt turns the numerator amber. Rows still update their status, question mark, unread cue, titles, and relative times in place while folder order, row order, and preview membership stay fixed. Hover the count for the detail; click or tap it to apply the held order; leaving releases the sidebar after 250ms, and returning to the top releases the Sessions page. New sessions wait for release, deletions apply immediately, and a manual search, filter, scope, role toggle, refresh, or Load more re-snapshots the live order. The count slot and time column are fixed, so the header, titles, and rows do not move. No extra icon or rule is added. The flat `Subagents` audit list does not hold.

The Sessions view and the chat sidebar share one row component. Above 1100px the page list switches it to a table; the 300px sidebar always keeps the stacked title-and-facts layout.

### Header

- The fixed topbar owns the session title as the page `h1`, plus the provider and status subline, back action, and one **Inspector** toggle with a layers icon and the count of images and files in loaded activity (the count is omitted at zero). It also carries the Ask action that opens the read-only assistant dock. It is the only title in the view. Opening Ask closes the Inspector and opening the Inspector closes Ask; the Inspector replaces its previous panel entry rather than stacking columns.
- The transcript opens with a quiet context strip: project, agent, model, and the status chip. It has no document title and no second sticky header.
- Details, open in provider, the reference copy control, interrupt, and mark read live in the Inspector's Details tab and composer.
- Details carries a **Data** row with `Export Markdown` and `Export JSON` links, right-aligned. The format is the choice, so there is no menu; the note says attachment files are listed, not embedded.
- Details carries a **Usage** section: `Cost` and `Tokens` are spend for the whole session, and `Context` is capacity — the prompt tokens of the newest turn (fresh input plus the cached prompt) against the model's declared window, as `619k of 1M · 62%`. Spend and capacity answer different questions and are never merged into one figure. A turn with no reported usage leaves the row out; a window the provider does not publish leaves the used figure alone. The session total is never shown as the context.
- Details gains a **Lineage** section when the session belongs to a family: one nested row per session from the root down, the current row marked with the accent inset. The root row shows `root · project`; fork rows use a 14px branch icon and 12px/500 title; subagent rows use a 12px bot icon and 11px/400 title, no depth. Fork depth is carried by indentation alone. Subagent rows are grouped behind a `SUBAGENTS n` header; groups start collapsed, except the group containing the current session. Expanding reveals the child list inset on a lighter rail that turns right into an L at the last row. Non-current rows are buttons; the current row is a non-interactive row. The section header says how many sessions the tree holds and marks it partial when a cap cut it. A lone session shows no section at all.
- The topbar theme toggle is a 32px icon control with an outcome label (`Switch to light theme` / `Switch to dark theme`). In chat it is hidden at 420px and below so the title keeps its width; the theme control stays available on the other views. It flips the dark/light polarity of the current design theme; the design theme itself is chosen under Settings → Appearance.
- Project, agent, model, and the status chip stay together in the transcript context strip. The provider lives in the topbar subline.

### Transcript

- The transcript is its own scroll region inside the chat shell. The composer stays pinned below it; the page itself does not scroll.
- The transcript panel and composer are capped at 672px. With the 16px transcript padding and 1px frame, the reading column fills the panel at about 640px, roughly 88 characters of Inter prose at 14px. The jump floats at the bottom-right of the transcript frame; it hides at the true bottom, so the newest line keeps the transcript's 8px bottom inset. The final message drops its own bottom padding, so its action row sits 8px above the frame rather than 24px.
- Top-level transcript rows are windowed inside a `.chat-timeline` wrapper. Only rows intersecting the viewport plus a 600px overscan mount, along with any row pinned by keyboard focus, an active inline editor, open Activity step, or a deep-link/locate target. Unmounted ranges are replaced by height-measured spacers; measured row heights are cached by item key and invalidated when the panel width changes. Prepending older pages, correcting estimates, and changing the panel width preserve the keyed row anchor; the viewport follows the bottom only while the reader was already there. Focus-pinned, editor-pinned, open-step, or locate-pinned rows outside the window mount as separate segments with spacers, so bounded mounting never drops focus, an open step, or a jump target. Back, forward, and reload restore the saved keyed row anchor (falling back to the saved pixel offset when the row is not in the loaded window). Grouping indexes row kinds, dates, and message ids for the whole loaded transcript, but activity steps and image previews are derived only when an activity row mounts; mixed message step runs reuse a per-parts cache.
- On open, fetch the newest message page first (200 by default), render it oldest-to-newest, and start at the latest message. Never fetch the oldest page first. New pages and streaming updates follow the bottom only when the reader is within 80px of it; scrolling further up keeps the reading position. Growing the composer while at the bottom keeps the transcript pinned to the bottom. Single-line keystrokes do not re-render the transcript or trigger its layout; the chat textarea uses `field-sizing: content` with a JS fallback only where unsupported.
- If that session has a cached transcript window, paint it immediately and refresh the newest page in the background. The topbar line marks the refresh; the cached rows stay in place and the panel is `aria-busy` until the refresh settles. A cached empty transcript reads `Checking for messages…`, not the empty state.
- While a cold page loads, the transcript body shows a skeleton, not the empty state; the panel is `aria-busy` and announces "Loading transcript…" once. The empty state appears only after a successful load returns no messages. A failed load shows the alert and Retry; a failed background refresh keeps the cached window.
- A running session whose first message is not readable yet reads "The agent is running, but no messages have been written yet." with Retry, and the client re-reads once after a short delay.
- A "Load older messages" control sits at the top. Scrolling near the top loads the next older page automatically and preserves the reading position with a keyed row anchor. Older pages are prepended in ascending display order. Loaded history is capped at 5,000 messages per view across prepends, lookups, refreshes, and live upserts; older-page fetches request only the remaining allowance. At the cap the control reads `Earlier messages aren't loaded in this view. Reload the session to reset the loaded history.`, the focus bar hides its `Load older` action, and older pages stop loading. Opening a message deep link from search can load up to its 20-page lookup limit while the cap permits.
- Opening a message deep link (`?message=<id>`, from search or an assistant reference) loads older pages until the message is in the window, mounts the target row even when it starts outside the virtualized window, scrolls it into view, and highlights the message or its activity group. A focus bar sits below the scroll region, above the floating jump pill, with `Focused message · <date and time>`, `Fork from here` when the provider supports fork, `Load older` when the message is not in the loaded window, and Dismiss. Forking before that message creates a new session and opens it. `Show in chat` from Artifacts uses the same target mount; its step panel remains pinned by focus while focused.
- A **Jump to latest** pill floats at the bottom-right of the transcript frame, above the composer, when the transcript scrolls. It reads "Input needed" when blocking attention is waiting below, and that visible text is its accessible name. It fades and lifts in with opacity and transform. The pill is absolutely positioned, so it does not take layout height and has no background band or divider. At the bottom the pill is removed from the tab order, made inert, and hidden from assistive technology.
- Date separators (`Today · Dec 29, 2026`, `Yesterday · Dec 28, 2026`, or `Nov 18, 2025`) group messages by day and always include the explicit calendar date. Every message role line shows the local calendar date and time (for example `Dec 29, 2026, 2:32 AM`), not seconds, so the date stays clear at any scroll position even when the day separator is above the viewport. Date separators use `<time>` elements.
- User messages use a subtle shaded block. Assistant messages use the page background with a role label. The labels are `You` and `Agent`.
- Message text renders sanitized Markdown: paragraphs, lists, links, inline code, fenced code, blockquotes, and tables. A table sits in a focusable horizontal scroll region; when it overflows, a `Scroll to see all columns` hint and an `Expand` action appear. Markdown headings shift down one level (`#` renders as `h2`) so a message or preview never competes with the page title and the view keeps exactly one `h1`. The heading rules cap at 16px for `h1`/`h2` and 14px for `h3`/`h4`. Links open safely in a new tab; a previewable link to a session file opens the file preview sheet.
- Raw HTML in message text is never rendered. Inline tags are shown literally; block-level markup (tool output, an HTML document, an unclosed wrapper) becomes an inset output block: a 10px caption, a 1px inset surface, escaped monospace text with a 200px scroll, and Copy. A code fence the model wrote keeps the bordered code-block chrome and language header, so intentional code and detected output stay distinguishable. Paired wrappers (`untrusted_tool_result`, `tool_call`, `oktoso-relay`, `oktoso-relay-reply`, `user-relay-request`) are extracted from the raw message before Markdown, so a blank line, a list, or a code span inside the envelope cannot split the block; the prose around it still renders. The caption names the envelope: `Relay reply`, `Relay request`, `Module`, `Cell`, or `Tool output`, followed by `· xml|html`. The title-prefix rule does not apply to markup.
- Media inside a tool-output block may appear as a strip above the code. Only paths that resolve through the session file route are shown; no remote auto-load, autoplay, loop, or event attributes. A missing file reads `Media unavailable`; `http(s)` sources stay textual references. The media strip has a Hide media control.
- Every text message offers **View source**, which swaps that message to a raw source block (monospace, 320px scroll) and back with **View rendered**. It is per message, never a global mode; Copy still copies the raw text. Regenerate, Listen, View source, and Copy sit in the same action row.
- Relative Markdown links and image sources resolve against the provider base URL. For OpenCode, project-relative file references resolve through the provider filesystem read endpoint with the session directory, so `docs/spec.md` and `docs/concepts/plot.png` open the actual project files rather than a provider-root URL. Absolute links stay absolute; `mailto:` and `tel:` links stay local; unsupported schemes and unsafe data images are removed.
- Provider-hosted images and files load through the hub attachment proxy, which uses the provider credentials and enforces same-origin, size, redirect, and content-type rules. The browser receives a blob URL for private resources, so prompts and provider tokens stay out of image URLs. File links use the same proxy and download the attachment.
- File parts use the same URL resolution. Image attachments render inline with a caption; other files keep their name, MIME type, and Open action.
- Agent activity is collapsed by default, like any disclosure. The collapsed block is one header row — label, step count, errors, time — plus a preview stamp of colour-coded 4px squares — 3px apart, no radius, 50% opacity — that flows horizontally and wraps naturally at the block width, so the preview stays one row until the steps outgrow it. A tool step that returned an image replaces its square with an 18×11px 16:10 thumbnail of the first returned image; the stamp remains silent for screen readers and the header carries the count and error text. Expanded, that step is a 4.5rem image tile with the 16:10 thumbnail, filename in its accessible label and composed title, its normal metric, and a `×N` badge for the count of distinct images collected from that tool output (up to six). The accessible label also states `N images` when more than one was collected. Thumbnails use the same lazy near-viewport activation and four-at-a-time attachment queue as the Artifacts panel, with a pulsing image-icon skeleton until decode/load and reduced-motion fallbacks; a failed image keeps the tile usable with the static image glyph.
- Expanding is explicit (header click or keyboard). It reveals a wrapping grid of thumb-size tiles, one per step (tool call or reasoning block). A tile is 49px wide at the default size, 4px apart, 8px radius, with a soft 6% wash of its tool family: icon on top, at most one short metric below. The grid never scrolls sideways and the block header reports steps, errors, and the time. When the group’s timestamps span more than a minute, the time is a range of the first and last clock times; a same-day range reads `07:13 AM – 07:18 AM`, a cross-midnight range carries both dates, and a same-minute group shows one time.
- Tile families carry distinct muted hues: reasoning purple, read cyan, search teal, write indigo, edit green, shell gray, execute amber, fetch blue, subagent pink, image olive. Reasoning tiles use a brain glyph; read tool steps and the assistant's `Read session` context step use an eye. Status overrides the family: error is red, running is amber, and a running subagent is green because a live child is healthy rather than a warning. Success, warning, and danger keep their semantic meaning.
- Metrics are abbreviated to about eight characters and every one comes from the provider payload: reasoning characters, shell exit or duration, execute call count, write bytes, edit line delta, read lines, search hits or files, subagent `launched`. The exact figure stays in the tooltip and in the step panel. A running step's duration fallback ticks every second while visible (background shell rows do the same); hidden tabs skip ticks and catch up on return, and completed values stay fixed.
- Interactive states are explicit: the header and tiles lighten on hover, press with a stronger wash or inset shadow, and keep the single 2px accent `:focus-visible` outline. Dots are decorative and never focusable.
- Selecting a tile opens that step inline, on its own line directly under the tile row. It is a disclosure, never a modal: status, step name, subtitle, time, one close control, a scrolling body capped at 22.5rem, and Previous / Next. Escape closes it, arrow keys move between tiles, and focus stays on the grid.
- The step body renders by kind: reasoning as sanitized Markdown with images, shell as Command plus Output with the exit code in the label, execute as Code plus Output, write as a file card with a rendered body, edit as a unified line diff with a file header, old/new line numbers, and added/removed line washes, read as File plus any embedded images plus Content, search as Query plus Result, fetch as Request plus Response, subagent as agent, task, prompt, child session, and Open session. Long diff lines scroll horizontally instead of wrapping. Other tools fall back to Input and Output JSON.
- An image read renders from the image bytes the tool returned, not a disk read. That is why a tool read of `/tmp/...` still shows the image even when no preview root covers it: the tool output carries the bytes. Opening the same path through the file preview requires it to sit under a preview root or be an exact write/edit/read artifact.
- Inline Markdown images, video, and audio use the same validated session-file route. A relative path is anchored to the session; an absolute path must be under a preview root or a recorded artifact. A link to a previewable session file opens the same file preview sheet as a file mention; Ctrl/Alt/Shift-click, middle-click, or the browser context menu opens its shell-free standalone file-view deep link (`/file?session=<ref>&path=<path>`) in a new tab or window. A link without a preview kind downloads through that route, and an unknown absolute path keeps the missing-image/link fallback.
- Diagrams, images, and wide tables share one full-screen viewer. A diagram's `Expand` action, a message image, an image attachment, or a wide table's `Expand` action opens it. It is a native modal `<dialog>` opened with `showModal()`, so the page behind it is inert and does not scroll. The pinned bar carries the title, a tabular zoom percentage, Zoom out, Zoom in, Fit to screen, and Close. Drag or the arrow keys pan; pinch, the wheel, double-tap, or the buttons zoom; when the viewer is opened from the Artifacts gallery, Left/Right switch between the adjacent artifact images instead of panning, and the hint says so. When an image is opened inside an agent activity step, Left/Right and the Previous/Next buttons traverse every image in that open activity group instead of panning; the hint states `← → switch images`, boundary buttons are omitted, and a single image keeps arrow-key panning. Escape or Back closes it and focus returns to the opener. Controls are 36px on desktop and 44px on mobile. Diagrams and images open fitted so their whole shape is visible; tables open at 100% so their first columns are readable on a phone. The viewer reuses the page, surface, border, accent, and shadow grammar; it adds no route.
- A subagent tile only says `launched`. Its panel links to the child session, which opens through the existing session route.
- A file mention in message prose is a controllable code span when the provider exposes `files`: `<code>` turns into a quiet anchor with a dashed underline and a standalone resolver link (`/file?session=<ref>&path=<path>`). A plain click opens the file preview in place; Ctrl/Alt/Shift-click, middle-click, or the browser context menu opens the link in a new tab or window as a shell-free resolver page (no rail, topbar, transcript, composer, or Inspector) that redirects the tab to a fresh `/preview/<ticket>/<file>` URL for the resolved file. The text around it is unchanged and other code spans stay plain.
- A short file mention such as `plan.md`, `src/status.ts`, or `status.ts` resolves through the hub before the preview opens. Exact relative paths and exact recorded artifacts win; a unique basename or trailing-path match opens directly; otherwise a native modal candidate picker inside the file preview lists matching files with basename, directory path, and source context (`Edited in this session`, `Read in this session`, or `Found in project`). Rows are 44px mobile links to each candidate's direct standalone resolver link (`/file?...path=<candidate>`); a plain click selects in the open sheet, while modifier/middle-click or the context menu opens that candidate in a new tab. A new shell-free tab opened from an unresolved mention runs the same resolver and shows the picker first; choosing a candidate (or resolving a unique mention) redirects the tab to the fresh `/preview/<ticket>/<file>` URL. The list sorts session-directory matches, recorded artifacts, recent operations, shorter paths, then lexical order, caps at 20 candidates with a truncation note, and adds a 16px path filter when there are more than eight. When truncated, the filter also queries the resolver for the full sorted match set; typing keeps the picker open and preserves the filter. Inline Markdown images, video, and audio resolve short relative sources through the same resolver (unique matches only; ambiguous media keeps its unavailable fallback). Escape, Back, or the backdrop closes the sheet and returns focus to the mention.
- The preview scope is provider-derived: the session directory, the project canonical directory, saved worktrees (including ones under the OpenCode data directory), sandboxes, validated lineage roots, and exact paths the agent wrote, edited, or read. A mention outside all of those stays plain text or offers the provider fallback. The operator can add scratch roots such as `/tmp/opencode` through the host-only `files.previewRoots` config; message prose never creates a root.
- A generated HTML artifact outside every root opens in an exact-file ticket: the document and recorded artifacts in the same directory load, but unrecorded siblings are refused. A file under a root keeps the existing directory-scoped ticket, so its relative assets load.
- The file preview is a native modal `<dialog>` sheet: the file name as the sheet title, the path beneath it, one close control, and a scrolling body. Render mode follows the content type, with the extension as fallback: Markdown as Markdown, other text and code as preformatted text, images as images, video and audio with controls, HTML in a sandboxed frame (`allow-scripts`, no `allow-same-origin`), PDF in a frame. Escape, Back, and a backdrop click close it; a local preview and a viewer opened from it unwind one layer per Back. The page behind it is inert for pointer, focus, and screen-reader virtual cursor. A missing, escaping, oversized, or unsupported file shows a short inline error instead of a broken view.
- The HTML preview frame allows same-origin scripts and modules, workers, styles, and fetch from the ticket while keeping external scripts blocked. Root-relative `/assets/…` URLs in HTML tags and CSS `url()`/`@import` are rewritten under the preview ticket, and a ticket for an exact artifact outside the preview roots also allows the recorded artifacts in that same directory. Ticket assets carry a CORS grant for the opaque sandbox so module scripts and fetch work; the HTML document itself does not.
- HTML is served to the frame through a ten-minute ticket rooted in its own directory, so relative maps, styles, and scripts load and the frame runs its own JavaScript in an opaque origin. The frame cannot read the hub token or call the hub API. A transcript video or audio file part whose URL is a session path uses the same ticket, so the element streams with `Range` requests instead of a 100 MB blob, and the player renews an expired ticket at the same position. Every other kind reads the live file through the session file endpoint.
- Preview caps are per kind: 1 MB for text and Markdown, 20 MB for images and PDF, 1 GB for media. HTML and transcript media stream through the ticket instead of a blob, so the cap applies to the file the hub serves rather than to browser memory. The sheet is 720px for text and 960px for media; below 760px it is a bottom sheet with a 520px floor so a small image never collapses the surface.
- A `?preview=<path>` query on a session URL opens the sheet directly, for a generated file the transcript does not mention; closing the sheet removes the query. A shell-free `/file?session=<ref>&path=<path>` route is the stable new-tab resolver: it shows only a filename/path header and loading, error, or the unresolved-mention picker (no app shell), then redirects the tab to the freshly minted `/preview/<ticket>/<file>` URL for the resolved file. The preview ticket is short-lived (ten minutes) and in-memory; the stable `/file` link survives reloads and hub restarts. The card's file name opens the same sheet. There is no download action, no file browser, and no diff.
- Consecutive assistant turns containing only reasoning/tool activity collapse into one "Agent activity" block with the tile grid. A message that mixes text and tools keeps the provider's part order: reasoning and tools first, then the text they produced, with the action row (Copy, branches, regenerate) at the end. The answer is therefore the last thing in the message, and Copy still belongs to the message rather than the steps.
- Live work in the session chat is a persistent status line above the composer, not a transcript row or a floating pill. It is scoped to the open session and appears only while that session has running shells or subagents. The 32px line (44px on mobile) shows a status dot, the selected command or subagent title, elapsed time, `+N` when more is running, and a chevron. When several items are live it shows one at a time with `Next · n/N`; the line never moves the composer.
- Opening the line expands a compact panel inside the 672px composer measure. The panel has a `Shell` or `Subagent` head, `Serving` links when the command mentions URLs, the full command in mono with Copy, a bounded output preview or scrollable task text, and Full output / Open chat / Stop / Next. The line stays below the panel and toggles it. The panel closes itself when the last item stops.
- Links are text links, never chips: two are previewed inline, then `Serving · N links` opens a native modal dialog listing every URL at full length. A long URL ellipsizes inline but wraps in the dialog. Escape or Back closes the dialog back to the live-work panel. Bare ports stay quiet text, and no link is treated as primary. The command Copy action is identical for every shell and reports success or failure in a polite live region.
- **Full output** opens a native modal dialog that pages the retained output through the hub, with Copy output and a note when only the first part is retained. The header and the Copy output footer stay pinned while the output body scrolls. While the shell is running, the dialog tails new bytes every three seconds, starts at the latest line, and follows the bottom until the reader scrolls up; scrolling back to the bottom resumes following. **Stop** terminates a shell through the provider; a subagent Stop asks for confirmation in a native modal dialog before interrupting the child session. Escape or Back closes the top dialog and returns to the live-work panel. Long shell output and subagent task text scroll inside a body capped at 170px desktop and 150px mobile, with an 18px bottom fade while more remains. Long commands and task text wrap instead of truncating.
- Running shells still come from the provider shell list as well as transcript shell rows, so a command started by a tool without a shell part still appears. The chat refreshes that list every five seconds while a shell is live and every fifteen seconds otherwise.
- The transcript content fades at an overflowing edge with a 24px `mask-image` linear gradient, and returns to a hard edge at the true top and bottom. The panel frame stays crisp; only the scrolling content is masked. The fade length is a registered `<length>` property so it eases, and scroll updates are coalesced with requestAnimationFrame.
- Background shell runs are their own transcript rows: terminal icon, `Background shell`, the command in mono, status (`running`, `exit 0`, `exit N`), elapsed, and Show output. They are separate from the activity grid because they outlive the turn that started them.
- A provider compaction is a quiet transcript row. While the provider reports it running it reads `Compacting context…` with `reason · in progress` and no summary yet; when the summary lands the same row becomes `Context compacted` with reason, input tokens, summary size, and a Show summary disclosure. The running state is announced politely (`aria-live="polite"`). A failed compaction reads `Compaction failed` with the provider's message and a quiet **Retry** action; retrying while the session is running shows the hub's conflict line. When the provider says there is nothing to compact (`compaction.unavailable`), the row reads `Nothing to compact` with no Retry. Failures are announced politely, and the row keeps its border-top/bottom grammar. The Details footer's `Compact context` action queues the same route on demand, so a manual compaction renders this row too.
- Details has no live-work section; the status line is the only in-session surface for running shells and subagents. Overview keeps the cross-agent **Shells** panel and its Open session links. The session chat lists only its own work, and Open chat opens a running subagent's child rather than listing peer sessions.
- A subagent's liveness comes from its child session's current status, never from the launch tool's metadata, which keeps the launch-time value forever. Old subagents therefore read as completed, not running.
- A subagent whose child session is still running stays green even after its launch tool call completed; the green follows the child status, not the tool status.
- Compaction is a divider in the transcript, above or between messages and outside every tile grid: `Context compacted · auto · 853,721 tokens in · 6.7k ch summary` with Show summary expanding the sanitized summary Markdown inline.
- An audio or video attachment renders as a player in the message, not a
  download chip: native controls, `preload="metadata"`, width capped to the
  transcript. A Markdown `<video>` or `<audio>` with a session-relative path is
  resolved to a short-lived preview ticket, so it plays instead of asking the
  hub origin for an HTML page. Clicking a media mention opens the same preview
  sheet used for images, with a native player, instead of downloading. Media is
  served with byte ranges, so seeking works.
- A completed assistant message with text exposes one quiet `Copy` action after the message. It copies the raw text parts, including Markdown fences, and never includes reasoning or tool payloads. Success reads `Copied` for two seconds; failure reads `Copy failed`. Both are announced to screen readers.
- When Voice output is enabled in Settings, a completed assistant message shows one quiet `Listen` action beside Copy. Pressing it streams the spoken text and starts audio on the first complete sentence while the formatter is still writing; there is no separate Preview action. The message action reads `Preparing…`, `Pause`, `Resume`, `Replay`, or `Retry` only for the message that owns the current playback.
- A persistent **read-aloud player** sits directly under the topbar and is part of the app shell, not the session route. It survives session and view changes, so switching sessions does not stop the audio. It is 56px on desktop and 58px on mobile. The bar has Play/Pause/Replay, the session title (which opens the session), elapsed/duration, a 2px progress line, `Show text`/`Hide text`, and Stop. While a progressive MediaSource stream is still open its total duration is unknown, so the bar shows elapsed time alone instead of a fake `0:00` total; the total appears once the stream closes. Non-streaming engines synthesize in sentence segments: the streamed first segment is capped at 120 characters at a clause or space boundary, batch chunks keep the 350 cap, streamed later segments target 400, batch later segments target 900, and the first plays as soon as a complete sentence or clause is available, without waiting for sentence-ending punctuation. The spoken text still streams from the formatter into the preview, and for non-streaming engines the part count grows as segments arrive; the bar reads `Part 2/5` and the progress line covers the whole sequence. Streaming engines (Qwen MP3, or Kokoro MP3 with its default native streaming provider) use rolling native windows: the first formatter segment opens a progressive MediaSource stream immediately, later segments prefetch as native windows, and no `Part` label appears while the progress line follows the active window; a whole-reply stream is used when no formatter rewrite is needed, and Kokoro's chunked fallback uses sentence parts. If the engine rejects Kokoro voice tags, the player falls back to script-split parts, each synthesized with its native voice. The preview is collapsed by default; `Show text` expands it and remembers the preference. The expanded preview is medium length: 10rem desktop and 8rem mobile, then scrolls. It reports `Reformatted for speech`, `Read without reformatting`, `Block code skipped`, or `Trimmed`. When the formatter fell back, the collapsed bar shows a quiet `Retry` action and the expanded meta adds `Retry formatting`; either clears the tab cache, sends `refresh: true`, and asks the formatter again. Media Session metadata and play/pause/stop handlers are set for OS and headset controls. Audio is fetched through the hub with the bearer token; complete segments play from a short-lived blob URL, and streamed engine responses append chunks to a MediaSource audio element before the completed stream is cached as a blob. The hub token never appears in an audio URL. Replaying a message after all chunks finish is immediate from a tab-local chunk cache; voice/spoken-version setting changes and sign-out clear it.
- On mobile the player controls are 44px targets, the title truncates, and the preview wraps rather than scrolling sideways. At 320px the title truncates before the controls and no horizontal overflow appears.
- When the provider exposes in-chat branches, an assistant message with siblings shows one quiet branch picker beside Copy. It reads `‹ n / N ›`, uses 28px controls on desktop and 44px on mobile, and switches the visible path in place. The picker is absent for providers without branch support.
- When the provider exposes `retry`, a completed assistant reply shows one quiet `Regenerate` action beside Copy. It opens an inline review instead of starting work: the two-line prompt preview with `Show full prompt`, `On <model>` with the model picker when options exist, and the history effect. Providers with branches (Open WebUI) say `Adds a new answer. The current answer stays in the branch history.` and keep the confirm primary; rewriting providers (OpenCode) warn `Replaces the current answer. It is removed from the transcript, then regenerated.` in the danger tone and block changed-file turns with the file list and a disabled confirm. The action is absent when the provider does not support retry; a retry in flight reads `Retrying…`.
- When the provider exposes `branchEdit`, a user message shows one quiet `Edit` action. The inline editor is prefilled; **Save & resend** creates a new user sibling in the same chat, regenerates the answer, and keeps the old branch reachable through the picker. Attachments stay with the message. The action is hidden while a response is active. Providers with session forks but no branch editing keep **Edit & fork** and **Save & fork**.
- The branch picker is role-aware: user siblings read `Message N of M` with Previous/Next message, assistant siblings read `Response N of M` with Previous/Next response. The first user message also gets a picker when root user siblings exist.
- A notification deep link (`?attention=<id>`) scrolls the matching inline card into view and outlines it with the 2px accent. The card is the action surface; no separate sheet opens.
- Permission and approval requests render inline at the end of the transcript as blocking cards with actions. Provider-native question requests render inline as form cards. Select and multiselect fields share one choice layout, not a native dropdown: the field title is a 10px uppercase label, its description is the question at 14px/500 above the choices, and the hint reads `Select one answer` or `Select one or more answers`. Each option row shows a radio or checkbox, the label at 14px/500, the provider description at 12px/1.5, and a 10px numbered index; the selected row uses the accent border and 2px inset. When the provider allows a custom answer, the last row is `Type your own answer…` with an inline text input; a multiselect keeps the custom text alongside selected options. On mobile, the question fields and custom answer input use 16px text so iOS does not zoom on focus. Submit stays disabled until every required field has a value. The card uses the field description instead of repeating the latest assistant question when one exists; a form with no field description falls back to the provider form description. Resolving a request removes it and reloads the session attention. Assistant prose is never converted into a question card; cards come only from provider `question` tools and provider question forms.
- Once a provider question is answered, its `question` tool call renders as a read-only **Question** card in the transcript: a 10px `QUESTION` badge, `Answered` and the answer time, the provider's short header, the prompt at 14px/500, and the chosen answer under an `Answer` or `Selected` label. A multi-select answer is a bulleted list; multiple questions are separated by a rule. The card stays where the tool call occurred and does not return to the inline attention area. Pending questions keep the inline form.
- Error attention renders as an inline red-tinted card with the provider message and its available actions: Dismiss, plus **Retry turn** and **Continue** when the provider supports them. Retry turn opens the same inline review panel inside the card, backed by the read-only `GET /retry/preview` check; the provider message keeps the reset time for a quota error and the card does not add its own advice. The message error block remains as the fallback when there is no attention item, with the same two actions and the same review.
- The assistant error card carries **Retry turn** and **Continue** when the provider allows them. Retry turn opens the inline review: prompt clamped to two lines with `Show full prompt`, `On <model>` with the model picker, `Failed on <old>` when the failed attempt used another model, the history effect, and `Retry on <model>` as the confirm. Cancel is focused first; Escape closes the review and returns focus to the trigger. The confirm uses the danger tone when it rewrites history (OpenCode) and primary when it adds a sibling (Open WebUI). Mid-run partial output on a rewriting provider reads `Removes the partial output from this turn.`; Continue becomes primary and `Continue keeps the partial work.` is shown. A blocked retry (changed files, attachments, older turn) lists the files, disables Retry, and offers **Edit & fork**. Failures render inline in the review without removing the failed turn, and only a successful retry refreshes the transcript. Retry is hidden for providers without `retry`; Continue is hidden without `send`.
- Streaming text appends into the current assistant message. The transcript stays anchored near the bottom only when the reader is already there.
- Code blocks use a monospace font with horizontal scrolling. Each fenced block carries a quiet header: the language in 10px uppercase mono on the left, and a `Copy` action on the right. Copy copies the code without the fences, reads `Copied` for two seconds, and announces success or failure; the header is 22px on desktop and 44px on mobile. Fenced code is highlighted lazily with a restrained palette: keywords use the accent, string literals one dedicated green token, comments use the faint role in italic, and every other token keeps the code body. The highlighter tokenises to spans after sanitization and never injects HTML. Tool output, Mermaid, unknown languages, and blocks over 64 KB stay plain. Message-level Copy still includes the fences.
- A message whose entire body, outer whitespace aside, is a JSON object or array is pretty-printed for display with a whitespace-only lexical formatter, so key order, duplicate keys, escapes, and numeric spelling survive. It renders as one `json` code block; **Copy raw** still copies the source and message-level **View source** stays raw. Formatting applies only when the source is at most 64 KB and the result at most 256 KB. JSON scalars such as `42`, `true`, or a quoted sentence stay prose.
- Large payloads share one inline budget. A message over 64 KB, a fenced block over 64 KB, or a base64 run over 4 KB never becomes a transcript text node. A whole message becomes a stub row with kind, size, line count, and **Open / Copy raw / Download**; a large fence or an inline base64 run is replaced by that stub while surrounding prose stays. The stub opens the existing full-output dialog grammar as a native modal code/text reader (pinned head, scrolling body, Copy, Download), capped at 1 MB; Escape or Back closes it without leaving the chat; above 1 MB only **Download** is offered. A data URL image over 64 KB is a stub with **Preview**, which decodes on request and only up to 8 MB. Whole-message JSON over 64 KB is a stub, not a formatted block. Message-level **View source** opens the reader for a message over 64 KB instead of mounting the raw text inline.
- A fenced `mermaid` or `mmd` block renders as a diagram in place of the source. The diagram sits in a bordered `surface-2` panel with 12px padding, 8px radius, and 12px vertical margin; nodes use `surface-3` and the panel follows the active theme. The source stays visible while the diagram loads and when Mermaid rejects it. The diagram is scaled to fit the message column, capped at 56vh or 560px, so the whole shape is visible instead of a cropped natural-size slice. A quiet `Expand` action below the panel opens the full-screen viewer, and clicking the diagram opens it too; the viewer supplies pinch, wheel, button, and keyboard zoom plus drag panning. Mermaid loads lazily only when a diagram is present.

### Composer

- The composer is pinned below the transcript and above the mobile bottom navigation and safe area.
- **Relay:** typing `/relay ` opens the peer-session picker while the caret is inside the target token; a bare `/relay` (no trailing space) closes it, deleting the space closes it, and typing the request body closes it because the caret has left the token. Moving the caret back into the target reopens the picker with the full list and the current target active, so a typed ref can be replaced without retyping the command; typing filters again. The `⋯` composer menu opens the same picker at every width; if the draft has no command yet, the action inserts `/relay ` first. Relay is not an inline icon; it is an ordinary `⋯` row like the other occasional tools, with no special hint or position. The picker floats above the composer as a bounded, scrollable panel, so it does not push the draft down and the draft stays editable while it is open. Choosing a target replaces only the target token, keeps any request body and suffix, and never duplicates the leading `/relay`. A relay status line below the draft names the resolved target (`Relay to <title>`), asks for a session while the target is incomplete, and reports an unknown or current-session target in the danger tone; the same check runs for a manually typed or pasted ref, including a lookup for sessions outside the loaded list. Send is blocked for an unknown or current-session target. Rows show the session title and `project · provider`; the current session is excluded. Typing a provider prefix such as `provider:` filters the list to that provider and the remaining token searches title, project, native ID, or ref; provider chips replace the token with the prefix. Arrow keys move the active row, Enter selects it, and Escape closes the picker without changing the draft; Escape stays closed until the caret or the text changes. Choosing one inserts `/relay <session-ref> ` into the draft, and any text already in the draft becomes the request body. The insertion is one native undo step, and undo restores the token that was replaced. Pasting a full `/relay …` command over an empty or partial relay command replaces it instead of producing `/relay /relay …`; pasting into a body stays native. `/relay <session-ref> <multi-line request>` can also be typed directly. The hub expands it into a top-framed peer-relay request before the provider sees it. An incomplete `/relay` command is rejected inline with `Use /relay <session> <message>.`. The picker rows are 36px on desktop and 44px on mobile; the picker scrolls above the composer. Carrying the target in a To field, chip, or status line was rejected: a native To field was the strongest alternative for typed and pasted refs, but it adds a second target surface and splits undo history, while the inline token keeps one native textarea and one undo step.
- **Reference:** `@` at the start of a word, or `⋯` → **Reference a session**, opens the same picker in reference mode. Search by session title, project, provider, native ID, or ref; the current session is included because mentioning yourself is harmless, and a token that is already an exact ref reopens the full list with that row active. Choosing replaces only the `@query` token with `<provider>:<session-id>` and keeps the surrounding sentence; the message still goes to the current session, so there is no relay status and no Send gate. A reference is a navigation shortcut inside the draft, not a destination change. The insertion is one native undo step and restores `@query`. `@` inside an email address or a word does not open the picker. The menu action inserts `@` at the caret when the draft has no reference token.
- **Draft tokens:** known session refs outside fenced and inline code get a dotted accent underline in the draft; the active relay target gets a state tint and underline (neutral pending, success valid, danger invalid, with a wavy underline for an unknown or current-session target). The highlight is a layer behind the textarea that paints only backgrounds and underlines; the textarea keeps the real text, caret, and selection, so selection stays readable and no glyph is duplicated. The layer follows wrapping, scrolling, resizing, and the 16px mobile input size.
- Multiline text area with send on `Ctrl/Cmd+Enter`, an explicit label, and the draft status as its description. The idle shortcut is not printed in the bar; saving, saved, error, and in-progress states are. On desktop it starts at two lines; on mobile it starts at one line and grows with the draft up to 180px.
- The composer bar is one row: a context chip that opens the Model & agent sheet, one icon-only Attach action beside the chip, a `⋯` menu for Suggest, Dictate, Undo, Relay, and Queue, and a right-aligned Send. The transient draft status sits with the left controls, not in the pre-action gap, so `Draft saved` never moves the Send/Stop cluster. The chip names the agent and, above 760px, the model (`Agent · Model`). The chip is the only inline selector; the sheet owns Agent, Model, and Reasoning. At 1100px and below Attach collapses into `⋯`, Stop becomes a 44px square, and a running turn drops the model from the chip; the menu actions show their full text with icons, and at 760px and below the menu targets are 44px. It undoes the latest turn and returns that prompt to the draft. With a turn already staged it reads `Undo more` and steps one turn earlier; the `⋯` menu at 760px and below reads `Undo last turn` or `Undo one more turn`. It is absent when no earlier turn exists and disabled while the agent runs, with `Undo waits for the current run to finish`. Redo is not a second always-visible button; it lives in the staged banner, is the rightmost action there, and is pressed once per step. Open WebUI advertises `undo: false` in v1, so its composer has no Undo.
- While a turn is undone, a banner above the composer reads `Undo staged` and then `No files changed`, `N files changed, not restored`, or `N files restored`. The file list comes from the provider's read-only turn diff, so it is available before anything is written. `Show files` lists `path` and a text status (`added`, `modified`, `deleted`). The undone turn leaves the transcript, and its prompt is inserted when the draft is empty; otherwise the draft is kept and `Show prompt` exposes the undone text with `Insert prompt`.
- When the turn changed files and the provider exposes `restoreFiles`, the banner offers `Restore files`. It opens an inline confirmation naming the count and warning that current edits to those paths may be overwritten and that Redo restores the conversation and files to how they were when the turn was undone. Cancel is focused first; the confirm action uses the danger tone. After it succeeds the banner reads `N files restored` and the action disappears.
- Sending while staged accepts the undo. On OpenCode the send commits the staged revert and the new turn continues from the boundary. The composer hint reads `Sending accepts the undo`. `Sending starts a new branch` remains reserved for a provider that implements the branch mode; none does in v1.
- Undo, redo, and file-restore failures are an inline alert above the composer, never a toast.
- The banner and the undo control are quiet text actions: 28px on desktop, 44px on mobile. `Undo` lives in `⋯` at every width, while `Redo` stays in the banner. The banner and confirmation controls wrap before they clip at 360px.
- Undo is not bound to `Ctrl/Cmd+Z`; that key stays with textarea undo. v1 is buttons only.
- **Missing workspace:** when the provider reports that the session's working directory no longer resolves (`Session.workspace.state === "missing"`), the transcript stays readable, searchable, copyable, and exportable, but the composer is read-only and Send is disabled. A persistent amber banner above the composer reads `Workspace unavailable` and `This session's working directory is gone. The transcript is safe; sending is paused.` with one primary `Move session`. The banner is a polite status, not an alert. Details shows the directory with a `Missing` badge and the same action.
- **Move dialog:** `Move session` opens a native modal `<dialog>` with the current directory and `Missing`, a recommended destination first (the parent session's directory for a subagent, otherwise the project's main checkout), a searchable destination combobox, free-text absolute paths, and inline validation. The transcript stays; uncommitted files from the removed checkout are not restored. Confirming moves the session through the provider and clears the banner; focus returns to the trigger. Escape or Back closes the dialog and leaves the session in place. The list starts closed; a recommendation that lands after the session opens fills the field only if the user has not typed. On mobile the dialog is a bottom sheet with 44px controls and a 16px input.
- **Archive:** a missing session can be archived from the banner after a native modal preflight dialog. The preflight names the missing directory, says that no checkout is removed by the hub, and explains that the transcript stays read-only. Escape or Back closes it without archiving and leaves the session in place. Archiving clears unread and row attention, adds a quiet `Archived` tag to session rows, and changes the banner to `Workspace archived`. `Restore workspace` opens the same Move dialog; `Unarchive` returns the session to the missing state. Only a missing checkout can be archived in this phase; a running session and an attached checkout are refused. The hub never removes a live worktree; the operator does that outside the hub and then archives or moves the session.
- Attachments are staged on the hub. When the provider exposes `attach`, one quiet `Attach` action opens a file picker. Pasting a file or image into the composer (`Ctrl/⌘+V`) stages it through the same path; when the clipboard contains files, the paste is treated as an attachment, not text. Preflight checks the allowed type, 20 MB size cap, and five-file limit before queuing; rejected files stay in the existing inline alert. Up to five staged rows remain visible together, including failed rows until Retry or Remove. Providers without `attach` show no upload action, while their existing file parts still render.
- Staged files appear immediately as wrapping rows above the textarea: a 40px preview (local image thumbnail, file-type glyph for PDF, or text/file glyph), name, size or content snippet, status, and remove/cancel. Text-like files show the first compact line from a bounded 4 KB read; images use a local object URL without waiting for the hub. Uploads run one at a time in selection order. Each row shows `Waiting`, `Uploading 34% · 1.2 MB of 3.5 MB` with a 3px progress bar, or the failed reason with `Retry`; progress bars expose `role="progressbar"` with a 0–100 value and the composer hint shows the active percentage. Removing a queued or active upload cancels it locally; removing a completed upload deletes the staged hub file. Send is enabled when there is text or at least one uploaded attachment and no upload is queued or in flight.
- The transcript bounds image attachments to a compact preview so a phone screenshot cannot flood the message: at most 320px wide and 220px tall on desktop, and 180px tall on mobile, with the natural aspect retained. A bounded `Loading image…` skeleton reserves the image slot while the blob arrives; clicking the preview opens the full-screen viewer. The optimistic user message keeps the local image thumbnail until the provider echo replaces it; the object URL is revoked when the staged row, optimistic message, or discarded send no longer references it.
- The hub stores staged files under its data directory, expires them after one hour, and deletes them after a successful send. The web client receives only attachment IDs and metadata, never provider credentials.
- Agent, model, and reasoning selectors when the provider exposes options. Reasoning is the provider’s model variant; a model with no variants shows no reasoning selector. Changing a selector updates the session and refreshes the document header and details. A change applies from the provider’s next model call. On OpenCode that can be the rest of the running turn, a steered message, or a queued one; Hermes applies it to its next run.
- The model selector groups models by their upstream provider with native `optgroup` sections. Provider and model order follow the provider response; a catalog with one group or no provider metadata renders a flat list. The native select remains the control so keyboard typeahead, mobile pickers, and screen-reader semantics stay intact.
- The selectors stay editable while the agent runs, because steer and queue need to choose a model for the next call. A mid-run change applies from that next model call. They are disabled only while the change is saving or a send is in flight, and a failed change restores the previous values with an inline error.
- On mobile, the composer bar stays one row: a compact context chip opens a bottom sheet with the native agent, model, and reasoning selects. The chip shows the agent name, or `Model` when no agent is set; the model is hidden below 760px, and the sheet carries the full value, with the chip's accessible name including both. The chip is capped at 96px on mobile. `⋯` and Stop are 44px squares; Send is an 88×44 text button. `Relay`, `Suggest`, `Undo`, `Attach`, `Dictate`, and `Queue` live in `⋯`. Text entry fields remain 16px to avoid browser zoom.
- The mobile context sheet is a native modal `<dialog>` bottom sheet with a title, close control, scrolling body, and a pinned footer with a note and `Done`. It traps Tab, closes on Escape, the backdrop, or Back, and returns focus to the chip. The selects are the same native controls as desktop; they stay editable during a run, with the note `Applies from the next model call.`
- Slash commands later.
- Dictation is a quiet composer action when Voice transcription is enabled in the hub and the browser supports microphone capture in a secure context. The browser records audio, posts it to the hub, and the hub forwards it to the configured OpenAI-compatible STT endpoint. The transcript is appended to the draft and is never sent automatically.
- While recording, the composer shows a status row with a pulsing dot and an elapsed timer, changes the dictation action to `Stop`, and disables Send. Stopping shows `Transcribing…` until the text arrives. Errors appear inline with `Dismiss`.
- Dictation needs HTTPS or localhost. The hub does not terminate TLS; an operator serving the web client over plain HTTP on a LAN cannot use microphone capture. The Settings panel states this and notes that the hub does not store audio and never sends the endpoint key to the browser.
- Wearable clients can show short reply options from deterministic steering, a configured 4B model, or extracted agent choices.
- Reply suggestions resolve per surface: the web composer uses the `reply` config, while `surface=g2` uses the optional `g2Reply` override and falls back to `reply` when unset. Each surface has its own enable switch, endpoint, model, thinking toggle, timeout, and key, so glasses suggestions can stay on while web suggestions are off. The Even G2 config applies only to the G2 webview surface; web suggestions stay on the web `reply` config, and speech formatting always uses its own dedicated rewrite endpoint and model.
- Drafts persist per session on the hub and follow the session across clients and reloads.
- When the browser is offline, the composer shows `Offline · sends will be queued.` A send becomes a queued optimistic row (`Queued. Sends when the hub is reachable.` with Discard), persists across a reload, and replays in order when the hub returns. The topbar shows `N queued` until the queue drains. A terminal 4xx still shows `Not sent.` with Retry.
- Drafts autosave shortly after typing and clear after a successful send.
- Form drafts use the same hub store with namespaced keys: question/attention fields per attention item, and the edit-and-fork textarea per source message. They restore after a route change or reload; answering, Cancel, or Save & fork clears the relevant slot. The tiny status line reads `Saving draft…`, `Draft saved`, or `Draft not saved`.
- While the agent is running, an interrupt button sits beside send in the composer bar. The same action is available in the details panel.
- When `session.readOnly` is true the composer form is not rendered. Its slot holds the compact read-only bar, so there is no textarea, Send, Steer, Queue, Interrupt, attachment, or draft surface. The ownership sentence names the provider surface.
- On OpenCode, Send becomes **Steer** while the agent runs; the buttons carry the state and the bar does not print a shortcut hint. The message lands at the next safe step boundary, running tools finish first, and it stays in the transcript. While it waits in the provider inbox it renders as its user row in the transcript with a `Steer pending. Waits for the current step to finish.` status line, so a merely accepted steer never looks already sent; the optimistic row after POST acceptance uses the same status until the provider transcript echoes the message and reconciles it. Reloads and other clients keep seeing the pending row from the inbox; delivery replaces the same provider message id without a duplicate. Promoting a queued item with Send now uses the same pending state. Queued sends remain in the composer summary instead.
- While OpenCode runs and the provider supports both deliveries, one quiet **Queue** action sits beside Send on desktop and in the `⋯` menu on mobile. It applies to the current draft and queues it for the next idle boundary; it never changes what Send does, so there is no delivery mode to check. The action is absent when the provider cannot steer.
- Queued messages render as a one-line summary above the composer: `Queued · N · first message…`, with a chevron that expands the list. `Send now`, shown only while the turn is running, promotes an item to steer delivery. The cross returns the queued message's text to the composer and removes it from the provider inbox; it replaces any current draft as one native edit step, so browser undo (`Ctrl/⌘+Z`) brings back the replaced draft. A delivered item leaves the summary and arrives through the transcript. The count is announced when it changes.
- A pending cross-session handoff appears at the end of the transcript as one action card per proposal, in the same card grammar as an inline question: a `Handoff` type badge, target title, project/provider and ref, editable message, reason, `Send handoff`, and `Cancel`. The agent proposes; the owner reviews and sends. Failed cards keep the message editable and show the error with `Retry handoff`; sending disables both actions. The thread control lives only on the sent root row, never on the pending proposal card; it reads `Auto-send replies in this thread` and starts unchecked. When automatic replies are Off or Paused globally, the checkbox is disabled and its note says why, with an `Open automatic reply settings` action that opens Settings → Automation; a thread already opted in reads that it is opted in but automatic replies are off or paused. When the global policy is On, the checkbox is editable and the note states that the global limits still apply. A pending proposal is aborted when the source session receives a new user message, and its card leaves the transcript; a failed proposal stays for explicit Retry. A quiet `Pending handoff cancelled because the session moved on.` notice appears at the bottom with a Dismiss action and clears itself after six seconds.
- A sent handoff is a hub-owned transcript message row inserted at its sent time, so later turns follow it. It uses the normal message role line with a `Handoff` label, the target title, project/provider and ref, message prose, optional Why/Evidence, and a tabular sent time; the left rule is success. It is not an action card and has no Send/Cancel. Pending, sending, and failed proposals stay at the end as actionable cards. Date separators are rebuilt around sent rows, so each row sorts individually with the messages around it. When the source provider supports synthetic notices, the row also reads `Session receipt queued for its next turn.` The receipt enters the provider inbox without starting a turn and becomes a provider-visible synthetic notice on the next run. Provider synthetic messages render as compact, collapsible divider rows with a fixed source title (`Relay notice`, `Shell notice`, `Subagent notice`, `Fork notice`, `Session notice`, or `Synthetic notice`), optional status, a one-line ellipsis description, and `Show message`; the expanded body shows any truncated description and bounded-scroll full content. Synthetic inbox items that have not been delivered yet also appear as pending rows with a `Queued · next run` status until the provider delivers them. The hub handoff card remains the canonical handoff record. The transcript keeps the newest five sent rows plus every open proposal. It scrolls to a new row when the user is at the bottom. A sent turn in its source session shows an 11px faint reply indicator when it has a reply: `Reply waiting in <target>` while the reply is pending, `Replied automatically` when the latest reply was sent under the automatic policy, `Replied` after a manual approval, and `Reply failed` when sending failed. While a reply waits, a blocked automatic attempt also shows its one-sentence reason on the source row: off, paused, thread not opted in, cooldown, thread/pair/target/source limit, token budget, expiry, or a provider that cannot take a synthetic notice. The reason is the same one the pending reply card shows in the replying session, so the source session explains the block without opening the other chat. Buttons are 44px on mobile and the textarea is 16px there.
- A reply to a sent handoff creates a handoff from the original target back to the source. When the owner has enabled automatic replies in Settings and opted this thread in, a text reply inside the limits is sent without a pending card and the sent row carries an `Auto` badge. Otherwise the reply is a pending card in the replying session with a one-sentence reason on the card: off, paused, thread not opted in, cooldown, thread/pair/target/source limit, token budget, expiry, or a provider that cannot take a synthetic notice. The target receives the message with an in-band `[Cross-session handoff from ...]` envelope naming the source session, stating that another agent wrote it, and recording whether the owner approved it or enabled automatic replies. The `Relay-Code` and `Handoff-ID` footer follows the original message; a reply may use either, and a 12-character code resolves when exactly one sent relay matches it. If a reply block names an unknown code, or comes from a session that is not the relay target, a dismissible `role="alert"` notice appears above the composer instead of the block disappearing. Manual `Send handoff` never sets `autoApprovedAt`, so it does not consume the automatic budget, and it clears the reason. The `threadId` and `replyTo` provenance only; the UI does not group or nest threads. The Even G2 glass app shows pending relays as blocking Inbox rows (`▲ Relay to <target>`) with `Send relay`, `Read relay…`, `Cancel`, and `Open chat`; the seven-line reader shows From/To, the full message, Why, and Evidence. Glass never edits the text, and the G2 profile now includes the `handoffs` scope. The main web Inbox shows the same pending relays as blocking relay cards with `Send relay` and `Cancel`, and the G2 phone companion lists them in **Needs you** beside answerable forms, opening a relay review panel with Send relay, Cancel relay, and Close. A read-only source is allowed for a one-way root relay because approval writes only to the writable target and defaults `expectsReply: false`; a reply toward a read-only source is refused with a capture-failure reason, and synthetic receipts and automatic replies are skipped for it. Proposals and at-most-once replies missed by eventless providers are reconciled from the recent transcript on `session.sync` updates and on the manual scan route, with bounded persisted fingerprints so cancelled or restarted scans do not mint duplicates.
- A handoff can carry an optional compact `Evidence` reference (queue entry, log line, commit, or run ID), shown as an 11px faint line on the card or sent row. Agent-facing MCP proposals are recorded as `agent`-authored; REST/API and assistant-action proposals are `owner`-authored. The source synthetic receipt is compact: target, time, evidence, and “No action is required.” The full message and metadata stay in the hub and the provider message metadata.
- Sent handoff messages longer than 800 characters clamp to six lines with a `Show full message` / `Show less` disclosure. The full text remains available; only the visual height changes.
- Open WebUI has no queue or steer path: Send is disabled while a response is active, and the Interrupt action sits beside it. No Queue action or queue summary renders.
- Hermes exposes steer and interrupt while a run is active: Send becomes **Steer**, the stop control posts to the run's stop endpoint, and no Queue action renders. Approvals arrive as blocking cards in the transcript and the inbox; clarify prompts render as form cards when the run exposes pending controls.
- `Suggest` is a quiet composer action when the web reply model is configured. It fetches on demand and shows four to six model suggestions as wrapping chips above the textarea, labelled `Suggested`. Each chip carries a role tag where it helps: `Alt`, `Next`, `Check`, `More`, or `Ask`; the primary answer has none. The order is answer, alternative, ask, then the plan steps, so the likely question stays on the first three-chip page. Selecting a chip inserts the text into the draft (append when a draft already exists) and focuses the composer. It never sends. The hub still classifies the moment, but `wait` and `done` also get suggestions: a running or finished turn is still a conversation, so the row never shows a `No reply needed` notice. Loading reads `Reading session…`; a failed or empty result reads `No grounded suggestions. Try again or check the reply model.` with `Retry`. The row is dismissible. No chips render until the user asks; the visible idle session may warm the hub cache in the background.
- Mobile suggestion chips and their dismiss/retry controls use 44px targets; chips wrap above the textarea without horizontal overflow.
- The web warms its reply cache for the visible, idle session after a one-second dwell; the G2 warms its own cache two seconds after an idle chat is open. Prefetch never renders chips, is skipped while the turn runs or the tab is hidden, and fails silently. A manual Suggest still shows its own loading state if the context changed. The two surfaces never share a cache entry when their reply configs differ.
- Selects use content sizing (`field-sizing: content`) so the agent, model, and reasoning controls fit their current value. Full-width form selects keep their width.

### Details panel

Details is a tab inside the shared right-slot Inspector. The Inspector auto-opens on Details at 1320px and above, remembers the last active tab across toggles, mounts a tab on first activation, and keeps it mounted while the Inspector is open so switching tabs preserves filter, search, paging, inline forms, and scroll.

- Above 1320px, the Inspector is a 340px column beside the transcript.
- Between 761px and 1319px, the Inspector opens as a right-side overlay with a native dialog backdrop.
- At 760px and below, the Inspector opens as a bottom sheet capped at 86dvh with a pinned footer on Details.
- Provider, base URL label, project, directory, branch when available.
- Native session ID and reference. The reference has a quiet copy icon control on its right; the footer no longer carries a separate `Copy reference` button. The icon becomes a check and the live notice reads `Session reference copied.` for 1.5 seconds; a failure reads `Could not copy the session reference.`
- Parent session reference and an `Open parent` action when the session is a fork.
- Session name with a `Rename` action when the provider exposes the `rename` capability. Long names wrap in the details panel instead of truncating. The inline field saves on Enter, cancels on Escape without closing the panel, updates the topbar title and details name, and is disabled while saving. OpenCode uses `PATCH /api/session/{id}`; Open WebUI uses the chat update endpoint. Hermes has no rename endpoint in the API-server slice, so it hides the action. A provider without the capability hides the action.
- `Delete…` in a `Danger` section when the provider exposes the `delete` capability and the session is not read-only. It reveals an inline confirmation naming the child-session cascade; confirming calls `DELETE /api/v1/sessions/:ref`, clears the local session and transcript caches, and leaves the chat. The action is hidden for read-only sessions, and a provider refusal stays inline.
- `Archive` / `Unarchive` in a `Lifecycle` section. Archiving is hub-owned: the session disappears from lists, attention, shells, and search while the provider session and transcript stay intact. Archived rows carry an `Archived` tag when `Show archived` is on. The action is disabled while it saves; a failure stays inline.
- `Fork session` when the provider exposes session forks. The action opens the new child session and keeps the parent reference visible.
- `Move session` is a quiet text action below the Directory value, right-aligned, when the provider exposes the `move` capability. The path takes the full row width and wraps before the action. Activating it replaces the row with an inline move form: the current directory prefilled, an absolute-path input, and suggestions from the provider's known directories. The transcript stays; future turns and file previews use the new directory. The action is disabled while the session runs, with `Move waits for the current run to finish`. Escape cancels without closing details and returns focus to the action. On success the project, directory, and file preview roots refresh in place; a failure stays inline.
- `New session` is a quiet text action beside `Move session` in Working context, shown when the provider exposes the `create` capability. It opens the New session dialog prefilled with this session's provider, project directory when it resolves, agent, and model — each only when that provider exposes it; the title and first prompt stay empty. The dialog starts with `Starting from` context, says that a fresh chat keeps history and lineage with the current session, and notes that both chats share the checkout until a worktree is created outside the hub. There is no topbar action. `Fork session` stays in the footer and is the action that copies the conversation. Escape or Back closes the dialog and returns to the parent screen; creating opens the new chat and leaves the current run untouched; the action is hidden when no provider can create.
- Agent, model, status, created, updated. Detail values are 12px/500; IDs, paths, references, and endpoints use mono. Times, costs, and token counts use sans with tabular figures.
- Cost and tokens when available.
- Parent session when the session is a subagent.
- "Open in provider" link.
- `Compact context` in the footer when the provider exposes the `compact` capability. It queues a manual compaction through `POST /api/v1/sessions/:ref/compact`, reads `Compacting…` while the request runs, and shows `Compaction queued.` in the footer notice. It is disabled while the session runs, with `Compact waits for the current run to finish`; a provider refusal stays inline in the footer. The transcript then shows the same live compaction row the provider would emit for an automatic compaction.
- Interrupt and mark read.
- Provider-specific actions.
- The Inspector is a native `<dialog>`: above 1320px it is an open non-modal column in the grid, and below 1320px it is opened with `showModal()` as a focused overlay with a native backdrop. The overlay traps Tab within the Inspector, re-enters the panel if focus escapes it, skips controls in the hidden tabpanel, closes on Escape, backdrop click, or Back by returning to the prior chat history entry, and returns focus to the Inspector toggle. Below 1320px it exposes `role="dialog"` and `aria-modal="true"` and moves focus to `Close inspector` on open; above 1320px it is a labelled column opened without moving focus, and Escape still closes it as a shortcut. Escape cancels an open Rename or Move form before closing the panel. ArrowLeft/Right/Home/End move between the Details and Artifacts tabs with focus.

### Artifacts panel

The Artifacts panel is a read-only glance at what the agent read, wrote, or edited in the loaded transcript. It is derived entirely from loaded messages, with no new provider endpoint.

- **Entry and surface.** Artifacts is a tab beside Details inside the shared Inspector. The topbar has one `Inspector` button (layers icon plus the artifact count when nonzero) exposing `aria-expanded` and `aria-controls`; opening it saves `?inspector=details` or `?inspector=artifacts` on the chat URL, and legacy `?details=1` and `?artifacts=1` links still resolve to the matching tab. The Inspector title is `Inspector`, its subtitle follows the active tab (`Session details` or `Images and files from agent activity`), and it has one close control and a two-tab bar (`Details`, `Artifacts n`). Its placement follows the breakpoints above: 340px column at 1320px and above, 360px right dialog at 761–1319px, and bottom sheet capped at 86dvh at 760px and below. Opening Ask closes the Inspector.
- **Derivation and scope.** Each tool part contributes zero or more artifacts from the real provider payload. A `read` tool output that contains image content (data URL, base64 source, or image URL) contributes an image artifact from the bytes the tool returned, not a disk fetch; the same path read again updates the newest bytes and increments its count without adding a duplicate thumbnail. Non-image `read`, `write`, and `edit` tool parts contribute a file artifact keyed by absolute path (resolved against the session directory when relative). A file with any write or edit is shown as changed using its latest change (`Edited` or `Wrote`); otherwise it uses its latest `Read`. Operations earlier in the loaded window are summarized in the row count but the newest operation drives the preview. Only the loaded transcript window is included; the panel says `Loading activity…` while the transcript is still arriving and shows an empty state only when loaded activity has nothing to show. Resolved paths, file metrics, and snapshots are cached per message identity; a per-session tracker returns the previous artifact object when a streaming update touches only non-tool messages, so the memoized panel does not re-render until a tool event, message membership, or the session directory changes. The topbar and tab counts use a cheap per-message artifact-identity count diffed incrementally across prepends and updates; full artifact derivation waits until the Artifacts tab is mounted. Artifact-path and subagent-ref arrays are content-stable and updated by message-identity diff so unchanged stream updates do not churn the transcript resource context.
- **Controls.** A wrapping chip row reads `All`, `Images`, and `Files` with counts, each a toggle button with `aria-pressed`; the row is a labelled group. Below it a search field filters by filename, display path, MIME type, or operation label. The filter chips are 32px targets on mobile; the search field is 32px on desktop and 44px on mobile with 16px text. Changing a filter or query resets paging. A polite live region announces the shown and matching counts (for example `Showing 48 of 141 images`) and updates when a batch expands; the empty `No matches` state offers `Clear search`.
- **Images section.** Section heading `Images n` and a three-column thumbnail grid at every width. Each thumbnail is a 16:10 button with the image bytes, a one-line filename, a title with the relative path, and an accessible name including its read age. The All tab previews the six newest images with a header `View all n`; the Images tab pages in batches of 48 with a bottom `Show N more` button beneath the grid, where N is the next batch (the final partial batch included). An offscreen thumbnail stays a skeleton placeholder with `aria-busy` and receives its image bytes only when it comes within 160px of the visible panel; recorded attachment fetches run at most four at a time. The skeleton uses a pulsing image glyph (disabled under reduced motion), the image fades in on load, and a failed image shows `Unavailable`. A thumbnail is disabled while its source is resolving.
- **Files section.** Section heading `Files n` with `n changed · n read` on the right. Each row is one button: a 30px kind-tinted icon tile (eye for read, file-plus for written, pencil for edited), the filename, a mono `folder · metric` line, and a right-side operation label (`Read`, `Wrote`, `Edited`) with relative age. Root files show `root`. The All tab previews seven files with a header `View all n`; the Files tab pages in batches of 50 with the same bottom `Show N more` button. Read metrics use line counts, write metrics use byte sizes, and edit metrics use `+N −M` line deltas.
- **Image viewing.** A thumbnail opens the shared full-screen viewer (the same pan-and-zoom surface as message images and diagrams) with an artifact footer below the stage: `n of N`, `Read · mime · age ago` plus a read count when repeated, and `Show in chat`. Previous and next buttons sit at the stage edges only while an adjacent image exists; Left/Right also switch between adjacent images instead of panning, a boundary key does nothing, and the hint line states `← → switch images` while a pager exists. The viewer bar, zoom, fit, pan, and Escape behavior are unchanged. Closing returns focus to the thumbnail.
- **File snapshot preview.** A file row opens the existing native modal sheet grammar with the filename, operation label, display path, a scrolling body, and a footer reading `Operation · metric · age ago` with `Show in chat`. An edit renders the shared unified line diff (file header, `+N −M`, old/new line numbers, add/remove washes). A read or write renders its recorded snapshot text as preformatted text with lazy token coloring for known languages. A snapshot over 64 KB is not mounted inline: it shows a payload stub with `Open`, which uses the existing full-output reader (capped at 1 MB). Escape, Back, the backdrop, and the close control close the sheet; Tab stays inside it, focus returns to the file row, Back unwinds a nested payload reader first, and the Inspector stays open underneath until the next Back.
- **Show in chat.** Activating `Show in chat` in the viewer or snapshot sheet closes that layer. Below 1320px it also closes the Artifacts drawer; above 1320px the column stays open. The transcript expands the Agent activity group that contains the artifact's step (the exact message and tool part), scrolls the matching tile to the center of the transcript, focuses it, and rings it with the 2px accent inset for about 2.8 seconds. Repeating the action re-targets the same tile. Focus never lands behind the closed panel.
- **Keyboard and accessibility.** Tab switching is a roving `tablist` (ArrowLeft/Right/Home/End) inside the Inspector; visited tabpanels stay mounted and the inactive one is `hidden`, so its controls are skipped. On overlay layouts focus moves to `Close inspector` when the panel opens, wraps through visible controls only, closes on Escape, the backdrop, or Back, and returns focus to the Inspector toggle; on desktop the column opens without taking focus and Escape closes it back to the toggle. Escape in the search field clears the query before any close shortcut. Every tile, file row, filter chip, section action, Show more button, viewer control, and footer action is a native button; focus rings use the single 2px accent outline; scrollable code and diff regions are focusable with a visible focus outline. Every modal surface is a native `<dialog>` opened with `showModal()`: the media viewer, transcript file preview, artifact snapshot, payload reader, live-work dialogs, move/archive dialogs, model/agent sheet, QR scanner, new-session dialog, provider editor, and global assistant. Their backdrop makes the rest of the page inert for pointers, focus, and the screen-reader virtual cursor, and closes them when clicked where the surface is dismissible. Escape and close requests close them, focus returns to the opener, and nested dialogs (a viewer over a preview sheet, or a payload reader over a snapshot) own Escape, Tab, and Back while open. `prefers-reduced-motion` disables thumbnail transitions, skeleton pulse, and smooth scrolling.

### Assistant dock

- The chat topbar carries an **Ask** action next to Inspector when the hub has an
  assistant model configured. It is the only entry point to the assistant in
  M1; there is no rail destination and no sidebar entry.
- Ask opens one hub-owned thread for the session. The thread is read-only: the
  hub reads the session, attention, the pending question, a tool digest, and
  the transcript tail, then answers. It never sends, answers, approves, or
  interrupts.
- The panel is 400px on the right below the topbar and full-width at 760px and
  below. Opening it closes the Inspector; Escape closes it and returns focus to Ask.
- Reopening a session returns to the same thread, including after a reload. One
  thread per session scope is the M1 model; there is no thread list and no new
  button.
- Opening Ask pushes a history entry. Browser back or the chat topbar back
  closes the dock and stays in the session; a reload starts with it closed.
  Back and forward restore the assistant entry. Selecting a referenced message
  opens a new entry, so back returns to the same assistant thread and another
  source can be opened without asking again. The close control replaces the
  assistant entry instead of leaving it on the back stack.
- The composer offers four suggested questions before the first turn. While a
  run streams, the primary action becomes **Stop**. The footer always reads
  `Read-only · no writes`.
- The composer keeps a draft per scope (global, project, or session). Reopening
  the dock or returning after a reload restores it; a successful ask clears it,
  and a failed submit keeps the text so the reader can retry. The footer's meta
  row reports `Saving draft…`, `Draft saved`, or `Draft not saved` in the
  existing 11px hint role.
- The editable message on a `send` or `handoff` action card is also a draft,
  keyed by the action. It restores after a reload while the action is pending and clears
  after Send or Cancel succeeds.
- The hub reports what it read and which model answered as **agent activity**,
  directly above the answer; the action card is the only write surface.
- The answer renders like a chat message, through the same Markdown renderer:
  headings offset by one, lists, tables, fenced code, inline media through a
  preview ticket, and Mermaid. A file mention is the chat's quiet preview
  link, and a previewable session-file link opens the same sheet, when the
  thread has a session directory. Both expose the session `?preview=` deep
  link for modifier-click and context-menu open-in-new-tab.
  Project and global threads have no single directory, so they keep the text,
  code, and links without file targets. The question stays plain text.
- **Writes (M2).** When `assistant.allowWrite` is on, the model may propose one
  action: send a message, answer a **normal** pending question, stop the
  running turn, draft a cross-session handoff, or create a session from the
  global Overview thread. It may not answer a permission prompt
  (`destructive` or `sensitive`); that card is a failed proposal with a link to
  the Inbox, where the command and risk are shown. The proposal renders as an
  **action card** inside the answer: what would happen, the editable fields
  (`send`/`handoff` message, or `create` title and first prompt), one primary
  action, and Cancel. Nothing is sent until that primary action is pressed, and
  the card records the outcome (`Sent`, `Answered`, `Stopped`, `Created`,
  `Cancelled`, `Failed`).
- A **handoff action card** names the source and destination sessions, shows
  the destination project/provider/ref metadata, and keeps the instruction and
  optional `Why` and `Evidence` fields editable. The hub resolves both sessions
  before the card is shown; a missing target or a self-handoff is a failed
  proposal with the reason. `Send handoff` confirms and sends in one step, then
  the card reads `Sent`, adds `Session receipt queued for its next turn.` when
  the source provider accepted the synthetic receipt, and links to the source
  session. The source chat keeps the sent handoff card. One action at a time
  still applies.
- A **create-session action card** is global-only. The hub resolves the
  provider and absolute directory before the card is shown; the title and
  optional first prompt are editable. `Create session` creates it in one step,
  then the card reads `Created` and links to the new session. If the session is
  created but its first prompt fails, the card keeps the error and the new
  session link. The model must use a provider and directory from the thread's
  `PROVIDERS` context; it asks when the owner has not named one.
- A pending action expires after 24 hours: the card reads `Expired`, keeps its
  payload, and loses its buttons. A thread is never evicted while an action is
  pending.
- If the hub restarts mid-answer, the thread shows one assistant turn reading
  `The answer was interrupted by a hub restart.` and accepts the next question.
- While an action is pending the composer is disabled with
  `Decide the action above first…`. One action at a time.
- Cancel is always available, even when writes are disabled; the primary
  action is then replaced by `Writes are disabled. Cancel to unlock the
  thread.` While a decision is in flight the card reads `Working…`.
- The thread shows when it happened: a day label (`Today`, `Yesterday`, or a
  date) before the first turn of each day, and a 10px time on every role line.
- Every answer carries one 10px evidence line: turns read, older turns omitted
  when the context budget dropped any, failures found in the session history,
  attention items in the context, the session's last-activity time (`session as
  of …`), the provider compaction the answer read when one exists (`history
  Nov 19`, with a bare time only when it is from today), and token usage. It is
  how a partial or stale answer announces itself.
- Every answer with work behind it carries the chat's **Agent activity** block
  above the answer, and above the live text while it streams. Tiles are the
  `context`, `history`, `search`, `model`, and `tool` families; a tile's label
  prefers a recorded count (`20 turns`, `5 hits`) over its duration. Selecting
  one opens the chat's step panel after that tile's row, with the recorded
  metrics as rows. A stopped run's in-flight step reads `cancelled`, not
  `error`. Arrow keys move between tiles; Escape closes the panel.
- The session scope does not paste the transcript. It reads turns on demand
  through four read-only tools — search, read turns, list tool calls, read one
  output — and each call is a `tool` tile with its result count (`5 hits`,
  `3 turns`, `40 calls`). The evidence line names both: `Read 3 turns · 5 tool
  calls`. The tools page the session back to 2,000 messages (200 per provider
  page, 32 MB, 5 s); if a cap stops the scan, the answer says the oldest turns
  are not loaded instead of guessing.
- **Project and global** threads get the session-scoped version of the same
  idea: list sessions, search inside them, read a chosen session's turns, and
  open its tool output. Every read names its session; a run reads at most three.
  The tile detail carries the session title, so a global answer shows which
  session each read came from.
- The footer reads `Read-only · no writes` when writes are off and
  `Writes need your confirmation` when they are on. There is no silent write
  mode.
- **Project scope.** When the session belongs to a project, the scope chip
  switches the thread to `This project`. Context is that project's sessions
  (titles, status, last activity, cost, unread), its inbox, and transcript
  search hits. Answers name the session that holds a detail, or say the detail
  is outside the scope.
- **Global scope.** The Overview topbar carries **Ask**, which opens an
  `All sessions` thread as a native modal dialog with a backdrop (bottom sheet at
  760px and below). Session and project threads stay in the dock. Its context is the inbox (the authoritative "needs
  me" list), running sessions, 24-hour errors, a project rollup, a provider and
  directory index, a 12-session index, and transcript search hits. It is the
  only scope that may propose a new session.
- **MCP tokens.** In the global thread, an owner can ask the assistant to
  create, list, or reveal a short-lived MCP token. The assistant prints the
  token id, expiry, scope, and secret in a fenced block. Prior turns redact the
  secret before the next model prompt; asking again calls the reveal tool by
  id. Session and project threads do not offer this. Paired browser or device
  sessions cannot mint or reveal tokens; sign in with the owner token to use
  the flow.
- **Finding across sessions.** A session thread searches its own session and
  its lineage by default. It widens to all sessions only when the question
  explicitly asks for global, other-session, or which-session search, or names
  another session. Project and global threads keep their existing breadth.
  Search and read results also attach **Referenced messages** under the answer:
  a quiet list of title, time, role, and a two-line excerpt. Selecting one
  closes the dock and opens the session at that message, where the transcript
  focus bar offers `Fork from here`.
- **Finding and prompting.** A session ref or `/sessions/<ref>` URL in the
  question attaches that session's metadata and last turns. From project or
  global, the assistant may propose one message to a session present in that
  context; the card shows `To: <session>` and `Send to "<session>"`. It still
  cannot answer questions or interrupt from these scopes.
- The G2 and VR surfaces are unchanged. The glasses are a consumer of
  conclusions (M5), not a chat client.

## 9. New session

```text
┌──────────────────────────────────────────────────────┐
│ New session                                      ×    │
│                                                      │
│ Provider   [desktop-opencode ▾]                       │
│ Project    [/home/me/oktoso ▾]                     │
│ Agent      [build ▾]                                  │
│ Model      [claude-sonnet ▾]                          │
│                                                      │
│ First prompt                                          │
│ ┌──────────────────────────────────────────────────┐ │
│ │ Read the auth middleware and fix the race.       │ │
│ └──────────────────────────────────────────────────┘ │
│                                                      │
│ [Cancel]                                  [Create]   │
└──────────────────────────────────────────────────────┘
```

- Provider comes first. It determines which of the Project, Agent, and Model fields appear.
- Project directory appears only when the provider advertises `directory`; Agent and Model appear only when it exposes creation options. A provider with neither shows a quiet note instead of empty selects: "This provider manages its own model and working directory." Hermes and Open WebUI create chats without a working directory, so they hide Project.
- Switching providers clears the previous provider's directory, agent, and model. A stale OpenCode path must never appear under Hermes.
- Options load asynchronously with a skeleton state. A provider that does not expose them never requests them.
- Create is disabled until the provider is online and required fields are valid.
- On prompt success, the client opens the session and shows the prompt in the transcript. On prompt failure it keeps the panel open with the error and offers Retry prompt and Open session; it never navigates into an empty chat.
- The panel is inline, not modal: Tab is not trapped. Opening it focuses the first field (the provider select); closing it, with Cancel or the close control, returns focus to **New session**.

## 10. Providers

```text
┌────────────────────────────────────────────────────────────────────┐
│ 4 configured · 2 online · 1 error · 1 disabled      [Check all] [+ Add] │
├────────────────────────────────────────────────────────────────────┤
│ [OC] desktop-opencode          ● online   v2.0.22 · 12s ago   Check  Edit  (on) │
│      http://192.0.2.2:4096                                        │
│ [OW] openwebui                  ● online   v0.6.1 · 40s ago    Check  Edit  (on) │
│      https://openwebui.example                                     │
│ [OC] laptop-opencode            ● auth error  Authentication rejected · 2m ago  Check  Fix  (on) │
│      http://192.0.2.3:4096                                         │
│ [H]  rpi-hermes                 ○ disabled  Not checked while disabled  Edit  (off) │
│      http://192.0.2.4:8642                                         │
└────────────────────────────────────────────────────────────────────┘
```

- The page lead states `N configured`, then the non-zero groups: `X online`, `Y need attention`, `Z disabled`. `Check all` is the quiet action; `+ Add provider` is the only primary action.
- Each row shows the provider mark, name, address, status, version and last check, `Check`, `Edit` (or `Fix` after an auth failure), and the enable switch. The panel itself has no second `Providers` heading.
- **Disabled is a first-class state.** A disabled provider is never health-checked: not on save, not by the background loop, and not by `Check all`. It shows a neutral `disabled` chip, `Not checked while disabled`, a disabled `Check`, and the switch off. It is excluded from the online count on this screen and on the Overview's Hub health. Toggling the switch re-enables it and runs exactly one check; the row reads `checking` until that result lands.
- **Failure names the cause.** An auth failure shows a danger chip, `Authentication rejected · <age>`, and `Fix`, which opens the same edit sheet. An offline provider keeps the last check age. `Check` updates the row and its check age.
- The switch is a 44px target on touch and flips immediately; toggling it again reverses the change. There is no confirmation and no undo toast. Disabling hides that provider's sessions and stops health checks; the control lives on the row so the effect is visible in place.
- Add and edit open a native modal dialog: a centered sheet on desktop and a bottom sheet at 760px and below. The body scrolls and the `Cancel` / `Save provider` footer stays pinned, so the form can never open below the fold. Opening focuses the first enabled field and closing with Cancel, Escape, Back, or the backdrop closes the dialog and returns to Providers with focus restored to the control that opened it.
- The form carries provider ID (read-only when editing), type, name, base URL, authentication, username, password or token, and enabled. The credential field is blank when editing and keeps the stored secret if left blank; it has a reveal control. The credential hint is the same one-line muted note: OpenCode points at `opencode service get password`, Open WebUI at **Settings → Account → API keys**. The stored value never renders.
- Saving writes the provider to `hub.config.json`, hot-loads the adapter without a restart, invalidates provider caches, and runs a health check only when the provider is enabled.
- Empty state: `No providers configured. Add OpenCode, Open WebUI, or Hermes.` Capability chips are no longer shown here; a provider's capabilities still decide which session actions are available.

## 11. Search

- Search is a rail destination on desktop and a bottom-navigation destination on mobile. The search field is 14px on desktop and 16px on mobile.
- At 420px and below the `PROVIDER` and `STATUS` labels own their line, so wrapped chips align with the label instead of starting under its right edge.
- At 1100px and above the search input, provider filter, and status filter share one toolbar row; the input can grow to 640px. Below that they wrap in source order.
- A `Scope` control selects **Sessions** or **Messages**; the choice lives in the URL (`?scope=messages`) so the back stack restores it.
- Sessions searches titles, projects, directories, and agents through the hub session cache. Provider and status filters mirror the Sessions view; results show title, provider, project or directory, status, the unread marker, and attention cues.
- Messages searches the local search index through `GET /api/v1/search`. Provider and status filters apply. The index contains message text from cached transcripts and, while transcript caching is enabled, a bounded background text-only backfill of listed sessions; reasoning and tool payloads are never indexed. Results show the session title, provider, project, role, and the matching excerpt with the query highlighted in `<mark>`. Opening a message hit adds `?message=<id>` to the session URL, scrolls that message into view, and shows the focus bar with `Fork from here`.
- Message search needs transcript caching enabled because it owns the privacy opt-in for local message text: when it is off, the view says so and points at Settings → Local data. While the index catches up, the summary says so and an empty result explains it.
- A `Deep search` toggle appears beside the scope chips in Messages scope. When active, the hub also scans a bounded set of recent sessions on demand through providers, returning partial results without persisting their transcripts; the summary reports how many sessions were scanned and marks incomplete scans as `partial`. The results badge reads `Deep search` instead of `Search index`, and a deep miss says the sessions searched contained no match rather than pointing back to the cache setting.
- Both scopes keep the query, provider, and status in the URL. Typing replaces the history entry; changing a filter or the scope adds one.
- Returning to a search route renders its last successful result set from the screen cache while the same query refreshes in the background. Cached empty results read `Checking for sessions…` or `Checking messages…` until the refresh settles.
- Keyboard: `Cmd/Ctrl+K` opens search from any signed-in screen, Tab moves through filters and results, and Escape clears the query.

## 12. Settings

### Sections and grouping

- Settings is split into five in-page sections behind a sticky toolbar: `General`, `Assistant`, `Notifications`, `Automation`, and `Data`, plus a global settings search. The strip uses the existing chip surface and `role="tablist"` with `role="tab"` / `role="tabpanel"`; left/right arrows, Home, and End move selection. On mobile the chips wrap and use 44px targets.
- **Search.** The toolbar search matches panel titles, descriptions, labels, and current panel text across all sections. Results list the section and panel, e.g. `Data · Local data`; Enter opens the first result. Selecting a result switches to that section, scrolls the panel into view, briefly outlines it, and focuses its heading. Clear or Escape resets the query and results; leaving Settings clears both.
- **Progressive disclosure.** Disabled features hide their configuration instead of showing dead fields: the Assistant endpoint panels show only the enable control (and Save) until enabled; Notifications hides push, devices, and routing details until notifications are on; Sound cues hides volume, cues, and previews while off; Handoffs hides policy fields, usage, and history while off; Automation hides watchers, templates, approvals, shapes, and runs while the hub config disables it; Local data hides cache retention/max fields while the cache is off; Read-aloud playback appears only when Voice output is enabled. The Even G2 reply config is not in the hub web Settings at all; it lives in the Even G2 webview.
- `General` is the default and canonical `/settings` URL. Other sections use `?section=assistant`, `?section=notifications`, `?section=automation`, or `?section=data`; switching sections uses a replace navigation, scrolls the content area to the top, and keeps inactive tab panels mounted but `hidden` so unsaved edits survive a tab switch. The assistant dock's `Change endpoint` link opens `?section=assistant` directly.
- `General`: Appearance, Providers link, Access, About. `Assistant`: Assistant agent, Reply assistance, Voice transcription, Voice output, and Read-aloud playback when Voice output is on. `Notifications`: Notifications device controls, Routing, Devices, Sound cues. `Automation`: Handoffs, then Automation with Watchers, Templates, Approvals, Allowed shapes, and Recent runs when enabled. `Data`: Local data and Diagnostics.
- **Save feedback.** Panels with an explicit `Save` show a footer state where the action lives: `Unsaved changes` after any edit, `Saving…` during the request, the saved message or the action error on completion, and never a section-bottom notice the user has to scroll to find. Auto-save panels say `Changes apply immediately` or `Changes save automatically in this browser` and show `Saved` feedback in the same footer or row. Local retention rows, notification routing, local cache, device revoke, automation actions, and handoff policy each report next to the control that changed.


- **Access** is a panel in the `General` section: credential (`Owner`, `Phone`, or `G2`), scopes, expiry, and an Admin yes/no row, with the existing Disconnect action. The note names what the profile can do. Owner shows `Scopes: All`, `Expires: Never`, `Admin: Yes`; paired sessions show a concrete expiry and `Admin: No`.
- Pairing links are generic. The app declares its profile when exchanging the code: the G2 app requests `g2`, while a phone/browser defaults to `phone`. You do not choose a profile while pairing. A G2 link cannot be upgraded to `phone`. G2 cannot edit providers, general settings, or automation configuration; it can update only its own reply-suggestion override through the dedicated reply-scoped route. It can read pending relays and approve or cancel them through the `handoffs` scope; the Even G2 client presents them as blocking Inbox rows with a summary, `Read relay…` reader, `Send relay`, `Cancel`, and `Open chat`. The boot snapshot includes pending relays beside attention and automation approvals.
- **Assistant agent** is the first panel in the `Assistant` section: enable, allow confirmed
  writes, base URL, model, context messages, timeout, and a masked API key.
  Model is a select menu auto-loaded from the endpoint and refreshed by
  `Load models`; `Test connection` checks the unsaved values; `Save` persists.
  The config file seeds it on first boot.
- **Reply assistance** follows. It uses the same form as the other endpoint
  panels: enable, thinking toggle, base URL, model, timeout, masked API key,
  `Load models`, and `Save`, and controls only the web/laptop composer. The
  Even G2 override is configured inside the Even G2 webview's own Reply
  suggestions panel and is never shown in the hub web Settings. **Voice
  transcription** is next. **Voice output** follows:
  enable, TTS base URL, model, voice, format, speed,
  timeout, optional masked API key, and a `Spoken version` select with `Off`,
  `When useful`, and `Always`. Capability-gated voice controls appear only when
  the hub reports them: engines with style-instruction support add a `Voice
  instruction` textarea, engines that report voice metadata add gender-labelled
  options in the native Voice select, and Kokoro adds a `Kokoro provider`
  select (native streaming or chunked fallback) plus `Chinese voice` and
  `Japanese voice` select menus with `Automatic — <voice>` defaults.
  The main Voice field is a select menu loaded from the engine (no editable
  combo box), refreshed by `Load voices`. When the spoken version is not off,
  the panel always shows the dedicated rewrite fields: rewrite thinking
  toggle, base URL, model select menu with `Load models`, timeout, and masked
  API key. Spoken formatting never inherits Reply assistance or its Even G2
  override, so rewriting can stay on while reply suggestions are off. The copy
  explains that block code and tables are skipped, inline code and URLs are
  kept, web transcription has an optional language hint, the dedicated formatter supplies spoken versions when it is available
  (otherwise the cleaned text is read), and the hub never stores the audio or
  exposes the engine key to the browser. `Load
  voices` sits beside the Voice select menu and refreshes its options; Kokoro
  also shows `Chinese voice` and `Japanese voice` select menus with automatic
  or explicit native voices. A `Voice preview` group holds an editable, device-local `Preview
  text` field pre-filled with `The release passed 12 checks. 请运行 npm install
  命令，然后重启 API 服务，可以吗？` and its `Reset`; Qwen also gets the
  capability-gated `Voice instruction` field with `Reset` (blank means the
  built-in preset voice). `Preview voice` saves the panel, including a
  just-edited instruction, and plays the preview text in the page. The loading
  pulse plays after 350ms while preparing and stops when audio starts.
  `Rewrite model` carries its own inline `Load models` action, so the panel
  footer holds only Save feedback and Save. Save persists the hub settings.
- **Handoffs** sits first in the `Automation` section. It is off by default. The panel shows
  `Off`/`On`/`Paused`, a master switch, scope (Same project or All projects),
  Conservative/Balanced/Custom presets, automatic replies per thread, maximum
  reply size, hourly pair/target/distinct-target limits, the source-day limit,
  and delivery. Advanced limits hold the pair day, target day, cooldown, thread
  token budget, and thread TTL. Usage reads the global automatic count for the
  hour and day plus recent automatic rows. The panel note states that each
  thread must also be opted in from its handoff row. `Pause automatic replies` is a
  separate kill switch and is disabled while the policy is off. Changes apply
  immediately; there is no Save button, and the footer shows `Saving…` /
  `Handoff policy saved.` beside the actions. Synthetic delivery is the default;
  it applies only to status-only threads (`expectsReply: false`). Threads that
  expect an answer always start a visible turn, even when synthetic is selected.
  Choosing `Start a turn` adds a warning that a turn can run tools and change
  files.

- Appearance is in `General`: mode (dark/light), design theme (Oktoso, Flight Deck, Broadside, Prism), density, message width. The mode button and the design-theme options store their choice locally in the browser (`oktoso-theme`, `oktoso-design`); each design theme carries its own dark and light palette, so the mode toggle keeps working with any design selected. The mode control is the only control that changes polarity; the design picker names the visual system and shows the active option with `aria-pressed`.
- Notifications and Routing are in `Notifications`: per-device Web Push with enable, test, and disable; a permission badge; per-type routing (Immediate, Digest, Off) for permission, approval, question, unread, and error; a digest window; quiet hours with an IANA time zone; and a device list with per-device revoke. Channel credentials stay on the hub; a device only sees its label, device ID, and last-seen time.
- Sound cues are in `Notifications`: a device-local master switch, Soft/Medium/Loud volume, per-cue toggles for Needs attention, Reply finished, Error, and Message sent, and a Preview button for each cue. Changes save automatically in this browser, show `Saved on this device.`, and persist in localStorage. Needs attention, Reply finished, and Error default on; Message sent defaults off. The tones are synthesized with Web Audio, so there are no audio files or network requests. Cues play only while the tab is visible; Web Push covers background tabs. The first pointer or key gesture unlocks the audio engine, and the first attention snapshot is a silent baseline.
- Read-aloud playback is in `Assistant`: a device-local panel with **Auto-speak new replies when headphones are connected**, **Play a loading pulse while audio is being prepared**, a headphone status line, and **Check for headphones**. `Preview loading pulse` plays it on demand. The loading pulse is one 392Hz tone per second at speech level after a 350ms gap, covering both the first load and between parts; the player shows `Part n/N · ···` instead of an English loading label and stops the pulse when audio resumes. The check asks for microphone permission only to expose device labels, then closes the microphone immediately. Auto-speak is best-effort, runs only in the visible session after a turn finishes, and is disabled when the browser cannot list audio devices. Changes save automatically in this browser and show `Saved in this browser.` The note states that iOS Safari may not expose output names and that the system audio route still decides where audio plays.
- **Folder sidebar.** The chat sidebar and the Sessions page group by the real workspace or project path, with sentence-case collapsible folder labels. A leading `Folder - ` prefix is never turned into a parent folder and the stored title is kept exactly. All folders start open; each shows every root that matters to the user — activity within the last 24 hours, a blocking prompt on the root or a descendant, running work, or unread — with recent roots never capped at three. Old quiet roots stay behind `+N`; a folder with only old quiet roots shows no stale context row. A blocking prompt is the one exception to chronological order: its root is promoted to the top of its folder and its folder is promoted above folders without a prompt, so the row stays visible. Selecting a row only highlights it; it never reorders the folder or moves the list scroll. A deeplink opens the folder and reveals the hidden root or subagent without changing the order. It never moves the sidebar scroll: the user scrolls to the active row. This applies to collapsed folders, `+N`, collapsed subagents, filters, and lower-folder targets alike. The list does not move the scroll position. Live reorders keep the scroll position fixed, and the chat sidebar and Sessions page share the same hold model: the sidebar holds while the pointer or keyboard focus is anywhere inside the panel, and the Sessions page holds while the pointer or keyboard focus is inside its panel or the page is scrolled away from the top, with a sticky `All sessions` head; returning to the top releases the scroll hold, leaving releases after 250ms, and tapping the held fraction sorts immediately. The flat `Subagents` audit list does not hold. An open folder puts its hidden count in an inline `+N` control in the header; the control becomes `Less` when expanded, and the root count appears only while the folder is collapsed. Folders do not collapse automatically; manual collapse still works. Hovering a folder label reveals a header tint and a 2px left guide spanning the visible children; hovering a child only highlights that row. Reorder motion is a 240ms ease-out (`cubic-bezier(0.2, 0.8, 0.2, 1)`), and list input is locked for the transition with `aria-busy`, released on animation end. Subagents stay nested behind their parent instead of becoming top-level rows and never carry unread. Folder rows use normal weight, hide idle status dots, and do not surface fork or subagent tags; lineage stays in Details. The folder header always names the provider beside the path; rows do not repeat it because a folder is provider-scoped. Nothing is hidden when the provider and folder share a word; `opencode · OpenCode` is intentional. The Sessions page uses the same model: folder headers and folder-activity ordering replace the unread-first list, each folder previews its relevant roots with the same inline `+N`/`Less` control, and `Root` scopes the folder list to roots only; `Subagents` stays a flat audit list with unread grouping. Search and the provider/status filters still apply to the chat sidebar.
- Automation is in `Automation`: pause all, per-watcher pause, pending approvals with Approve and Deny, and the most recent runs with their decision. An approval with a proposed answer offers **Always allow** behind a second confirmation; remembered shapes are listed below with uses and Revoke. **Pause all** and a per-watcher pause abort an action already in flight, not just new work. Watchers and budgets stay file-configured; the panel never edits config. Action success and failure messages stay in the panel that owns the action.
- Templates: a panel between Watchers and Approvals in `Automation` lists the configured `automation.templates` with the id, provider, and whether a first prompt is attached. **Start** creates the session and sends the prompt, ignoring pause, dry run, budgets, and quiet hours, and opens the new session. Start is a quiet row action (32px) with an accessible name that includes the template; while it runs the row reads `Starting…`. An empty panel names `automation.templates` and the hub config. If the session is created but the first prompt fails, the panel keeps the error and offers **Open session**, because the error is not retryable.
- Reason codes (`not_low_risk`, `form_unmapped`, `budget`, `quiet_hours`) render as one plain sentence in approvals and recent runs, in Settings and in the Inbox. The raw code stays on the run record, not on the screen.
- Pending automation approvals also appear in the Inbox under an `Automation` group, using the same approval card. They count toward the Inbox badge. Approve executes the stored plan; Deny records the decision.
- Shortcuts: command palette, new session, search, send.
- Devices and tokens: pair a browser or wearable with a five-minute link, rotate the owner token, and revoke all paired sessions. Per-device revocation is later.
- Local data is in `Data`: one panel for everything the hub keeps on its own disk. The
  transcript cache keeps its enable toggle, keep-for days, maximum session
  count, size readout, Save, and Clear. Reply feedback, drafts, and read markers
  each show a count and a Clear action. Retention is per store — cache 7 days,
  markers and feedback 30, drafts **Never** — because a draft is unsent work
  while the cache is derived data. **Clear all local data** asks for a second
  click. The cache block shows `Unsaved changes` / `Transcript cache saved.` beside its Save action; retention and per-store Clear actions report in their own row. The note states that providers own the conversations, that the cache is opt-in and text-only, and that while it is on the hub also builds a bounded text-only search index for listed sessions; turning it off or clearing it deletes both.
- Assistant scope summary: web reply assistance, voice transcription, voice output, and read-aloud playback. The Even G2 override is configured in the Even G2 webview panel and states the web/G2 split and inheritance; the voice sections explain that web dictation needs HTTPS or localhost, that audio goes through the hub, that the hub stores no audio, and that the STT and TTS keys stay on the hub. Voice output also states that block code and tables are skipped, inline code and URLs are kept, spoken versions can be off, useful-only, or always on, and the dedicated spoken rewrite endpoint and key are configured separately from Reply assistance.
- About is in `General`: hub version, provider versions, build info. Diagnostics is in `Data`.

## 13. States

Every screen needs these states:

- **Loading:** skeletons for lists and the transcript. Do not block the whole app. The transcript skeleton is decorative, `aria-hidden`, and paired with one polite announcement; it never replaces optimistic or queued rows.
- **Revalidating:** cached route data stays in place. A 2px accent line at the bottom of the topbar marks the background refresh, and a cached empty panel reads `Checking for …` until the request settles. A cold screen uses **Loading**, not the line.
- **Empty:** a clear next action.
- **Offline provider:** amber status chip, cached data labeled "last synced", retry action.
- **Auth error:** red status chip with a direct path to provider settings.
- **Error:** inline error card with code and retry.
- **Streaming:** append text, keep scroll position unless the user is at the bottom.
- **Disconnected hub:** persistent banner with reconnect and last sync time.
- **No attention:** calm empty inbox with a link to sessions.
- **No usage:** the Overview report renders em dashes and states how many sessions reported nothing.
- **Partial usage:** the report keeps the rows it has and the note names the sessions that did not report cost or tokens.
- **Signed out:** three concrete pairing steps first — run `oktoso pair` (or type `p` in the hub terminal), open the printed link in this browser, and click **Pair this device** — followed by a divider and one **Token or pairing code** form. The field accepts a token, a `/pair/<code>` link, or a 22-character pairing code; links and codes open the pairing page, tokens connect directly. A secondary **Scan pairing QR** action appears only when the browser is a secure context and exposes the Barcode Detection API. The camera overlay has one cancel action and an inline camera error. It is a native modal `<dialog>`: focus moves to Cancel on open, Tab stays inside it, Escape, Back, or Cancel closes it and stops the camera without leaving the login screen, and focus returns to **Scan pairing QR**.
- **Pairing page:** server-rendered confirmation outside the app shell. It shows the hub origin, expiry time, and one primary **Pair this device** action. An already-paired browser gets **Open Oktoso** plus a secondary **Pair again** action. An expired page points to `p` in the hub terminal. It uses the same self-hosted Inter and IBM Plex Mono stacks as the app so it does not depend on the web build or an external CDN.

## 14. Visual language

### Tone

Quiet, precise, and work-focused. The interface should disappear behind the conversation. Avoid decorative gradients, oversized headings, and card-heavy dashboards.

The brand mark is one accent tile with a dark octagonal hub and a centered node. It appears at 36px in the rail and 40px on the signed-out and pairing surfaces. It is the only logo in the shell; do not repeat it in page content or use it as a decorative icon. The same geometry supplies the favicon and app icons; those are fixed dark-theme artwork.

### Color

The visual system uses a layered neutral palette. Borders and surface shifts carry structure. Color is reserved for state and action.

| Token | Dark | Light | Use |
|---|---|---|---|
| `bg` | `#08090b` | `#eef1f5` | Canvas |
| `rail` | `#0d0f13` | `#f7f9fc` | Nav rail and top bar |
| `sidebar` | `#111419` | `#ffffff` | Sidebar and details |
| `surface` | `#16191f` | `#ffffff` | Cards |
| `surface-2` | `#1d2129` | `#f5f7fa` | Inputs, chips, raised rows |
| `surface-3` | `#272c36` | `#e8edf4` | Active and pressed |
| `border-subtle` | `#2a2f38` | `#d6dce5` | Internal dividers |
| `border` | `#3f4652` | `#c3cbd6` | Card edges |
| `border-strong` | `#5f6878` | `#808a99` | Inputs, buttons, active rows |
| `text` | `#f4f6f9` | `#111318` | Primary text |
| `muted` | `#b5bcc8` | `#4f5764` | Secondary text |
| `faint` | `#8f97a5` | `#626b78` | Timestamps and hints |
| `accent` | `#a9bdff` | `#3550c8` | Primary actions and focus |
| `on-accent` | `#07080b` | `#ffffff` | Text and icons on accent fills |
| `success` | `#63e39a` | `#0b6b3a` | Running and approved |
| `warning` | `#ffd166` | `#8a5200` | Needs attention |
| `danger` | `#ff9292` | `#b91c1c` | Deny, error, destructive |

Provider identity and state are separate systems. In session lists and inbox cards, provider badges use a neutral mark and the provider name. Provider accents appear only on the Providers screen, where the 30px provider mark carries the accent tint and border to identify a connection rather than a state:

- OpenCode: mint `#7ee2b8` dark, `#0b6b3a` light
- Open WebUI: blue `#9cc0ff` dark, `#2f4fb5` light
- Hermes: amber `#ffd166` dark, `#8a5200` light

State color is reserved for status and attention. Unread is a read state, not a third status: a session keeps one dot, attention replaces that dot with a 12px warning question mark, and unread uses a 5px accent dot with accent time in the trailing metadata plus the 600-weight title. Subagents never carry unread; their provider flag is normalized away at the hub. The `Subagents` audit list keeps unread grouping; folder groups do not pin unread.

### Contrast and elevation

- Faint text stays above 4.5:1 on cards and the canvas.
- Interactive controls use `border-strong`, which clears 3:1 on the card surface.
- Card edges use `border`; dividers use `border-subtle`.
- Controls use `surface-2`; active rows use `surface-2` plus an accent inset bar. The active rail icon takes the accent; its label stays `text`.
- Cards use a small shadow. Hovered cards and the composer use a medium shadow. Modals and sheets use a large shadow.
- Focus uses one 2px accent outline. Inputs use a tight offset; the composer owns its own focus ring.
- Status uses a label, a dot, and a tinted pill. Color is never the only cue.
- The topbar owns the page title and renders it as the page `h1`. Pages do not repeat it as a second content heading.

The full audit and before/after measurements are in [`visual-audit.md`](visual-audit.md).

### Typography

The type scale has six roles, not a continuum of half-steps:

| Token | Size | Role |
|---|---:|---|
| `text-2xs` | 10px | Badges, counts, uppercase section labels |
| `text-xs` | 11px | Timestamps, provider badges, status pills, filter chips |
| `text-sm` | 12px | Buttons, detail values, compact controls |
| `text-base` | 14px | Body, chat prose, session titles |
| `text-lg` | 16px | Topbar/page titles, inbox card titles |
| `text-xl` | 20px | Chat document title |

- Sans: Inter Variable, self-hosted through Fontsource, 14px base.
- Mono: IBM Plex Mono, self-hosted through Fontsource.
- Weights: 400, 500, 600, 700 only.
- Line height: 1.6 for chat prose, 1.5 for UI copy, 1.3 for titles.
- Numeric metadata uses tabular figures.
- Code and identifiers use IBM Plex Mono.

### Spacing and shape

- Base spacing unit: 4px.
- Scale: 4, 8, 12, 16, 24, 32px. Optical 2px exceptions remain for rails and count badges.
- Radius: 4px for badges, 8px for controls, 12px for cards, 16px for sheets, 999px for pills.
- Borders carry structure. Shadows are minimal and functional.
- Icons: 16 or 18px line icons, 1.7px stroke. The rail and bottom navigation share the same set; lettermarks and text glyphs are not used for navigation or icon-only controls.
- Desktop controls are 32px high. Quiet message actions are 28px. Mobile controls keep a 44px target. The composer `⋯` and Stop controls are actual 44px squares; Send is an 88×44 text button. Neither uses an overlapping pseudo hit area.

## 15. Mobile layout

```text
┌──────────────────────────────────┐
│ Oktoso                 ⌕  +   │
│ [All] [OpenCode] [Open WebUI] …  │
├──────────────────────────────────┤
│ ● Fix auth race in gateway       │
│   OpenCode · 2m · needs approval │
│                                  │
│ ○ Q4 planning                    │
│   Open WebUI · 18m               │
│                                  │
│ ! Pi deployment notes            │
│   Hermes · 1h · needs answer     │
│                                  │
├──────────────────────────────────┤
│  Inbox   Sessions   Search  Set  │
└──────────────────────────────────┘
```

Chat on mobile:

```text
┌──────────────────────────────────┐
│ ‹  Fix auth race        ⋯   ⌕    │
│    OpenCode · running            │
├──────────────────────────────────┤
│ You                              │
│ Fix the auth race                │
│                                  │
│ Agent                            │
│ The race comes from two writers  │
│ sharing the refresh token.       │
│                                  │
│ [Permission] Run shell           │
│ [Allow once] [Deny]              │
├──────────────────────────────────┤
│ Reply…                    🎤  ↑  │
└──────────────────────────────────┘
```

- Bottom nav has five destinations: Overview, Inbox, Sessions, Search, Settings. Providers move under Settings.
- Chat is a full-height route with a back button and the session title in the topbar. The bottom navigation remains visible.
- Details open as a bottom sheet with a pinned footer.
- The composer is pinned above the bottom navigation, safe area, and keyboard. The bottom navigation is 54px of content plus the bottom safe-area inset (`height: calc(54px + env(safe-area-inset-bottom))`), and the viewport uses `interactive-widget=resizes-content` so an open keyboard shortens the layout instead of overlapping the navigation.
- Filters wrap below 420px so no chip is clipped or hidden.
- Provider machine names drop below 480px; the provider remains identifiable by name.
- The external chat action drops below 360px; the details sheet still exposes it.
- Form fields use 16px text on mobile to avoid browser zoom.
- Modal content scrolls inside the sheet while the footer actions stay pinned.
- Long press a session row for pin, mark read, copy ref, and open in provider.
- Pull to refresh on the list.

## 16. Glasses adaptation

The glasses show one decision or one short conversation at a time.

### Inbox

```text
ATTENTION 2

> PERMISSION
  OpenCode · auth race
  git push origin main

Tap open   Swipe move
```

- Maximum three rows, one line each.
- The selected row uses `>`.
- Blocking items first.
- Footer: `Tap open  Swipe move  Hold menu`.

### Item

```text
PERMISSION
OpenCode · auth race

Run shell:
git push origin main

Allow once / Always / Deny
```

- Tap cycles the selected action; tap opens the contextual menu.
- Long press opens the menu with actions.
- Double tap returns to the inbox.

### Chat

```text
auth race
————————

The race comes from two
writers sharing the
refresh token. One
rotates it while the
other reads it.

Tap talk  Swipe scroll
```

- Six lines maximum.
- Voice reply: tap to record, tap to stop, review, send.
- The Glasses control panel has a **Menu** button. It opens a phone-side copy of the current glasses contextual menu, with the same items and actions; choosing an item runs it and closes the phone menu. This gives the webview a way to inspect and trigger the menu without the native glasses gesture.
- Read from here: the chat menu offers **Read from here** when the hub has a speech endpoint. It selects the assistant reply at the bottom of the visible 6-line window, then continues through newer assistant replies until stopped. The formatter streams, so the first complete sentence or clause starts phone audio before the full rewrite is ready. The phone plays them; the chat footer reads `Reading M4/10`, and the menu becomes **Stop reading** on every screen. If formatting fell back, the chat menu adds **Retry formatting** below **Read from here**; while reading, **Stop reading** stays first and **Retry formatting** follows. Retry asks the formatter again, shows `Retrying formatting…` on the phone, and keeps the fallback if it fails. If no completed assistant reply is visible, the chat footer and phone status report `No assistant reply in view.` briefly. The glasses SDK has no speaker-output API, so audio uses the phone speaker or a connected headset. There is no autoplay on G2; the action is explicit.
- Quick replies through the contextual menu: Continue, Stop, Retry, Yes, No.
- A turn failure screen lists `Retry…` and `Back`; it never retries from the failure screen itself. Selecting `Retry…` opens `RETRY TURN`, which shows `On <model>` and `Removes failed turn` or `Keeps old answer`; its rows are `Cancel` first and `Retry`, and a blocked or unreadable preview offers `Cancel` only, with the blocking message in the body.
- Phone keyboard fallback for long text.

### Input map

| Input | Action |
|---|---|
| Right temple tap | Primary action: open, approve, send |
| Left temple tap | Back or secondary action |
| R1 ring tap | Approve or primary |
| R1 double tap | Deny or back |
| Double tap | Back |
| Swipe up/down | Navigate or scroll |
| Long press | Contextual menu |

The hub does not care which gesture a client uses. The client maps gestures to the same attention actions.

### Phone bridge

The `/apps/even-g2/` webview is the phone companion, not a second desktop hub.

- One header status (`Connected`, `Not connected`, or an error), one title, and a quiet version pill.
- Unpaired: one **Connect this phone** card. A pairing link or code is primary; a hub token is a disclosure.
- Connected: the pairing form collapses to `Connected · <host>` with **Pair another**. The phone keyboard is the fallback surface.
- The keyboard stays disabled until a reply target is chosen. A **Reply to** picker follows the glasses or pins a recent session; the question card follows the glasses' current session. The composer is named for screen readers.
- A **Glasses control** panel below the phone keyboard shows a fixed 2:1 mirror of the 576×288 screen, its list, and the current selection. Tap a row to open it; swipe up or down; double-tap to go back. Up / Down / Select / Back stay as the 44px fallback. Every list is an app-owned marker list because the SDK's native list selection is host-owned: the glasses show text rows with a `›` marker. The body holds six lines and stays fixed while the marker moves; it shifts one row only when the marker crosses the top or bottom edge. Marker moves update the body in place. The visible body does not capture input; a one-line capture container owns the gestures, so the firmware never scrolls the text. Expand opens the same panel full-screen; Close or Escape returns. The preview keeps the app's 54-column wrapped lines and clips rather than reflowing, so content changes never resize it.
- The symbol guide is user-facing; bridge diagnostics and the reply audit sit under **Developer tools**. Every disclosure row is a 44px target.
- The page keeps browser zoom. Control borders meet 3:1 and body text meets 4.5:1 against the dark surface.

## 17. VR adaptation

```text
        ┌──────────────┐
        │   Details    │
        └──────────────┘
┌──────────────┐  ┌──────────────┐  ┌──────────────────┐
│   Inbox      │  │  Sessions    │  │      Chat        │
│              │  │              │  │                  │
│ Permission   │  │ Fix auth     │  │ Transcript       │
│ Question     │  │ Q4 planning  │  │                  │
│ Unread       │  │ Pi notes     │  │ Composer         │
└──────────────┘  └──────────────┘  └──────────────────┘
```

- Panels are spatial but use the same routes and data.
- A wrist menu switches panel focus.
- Voice is the primary composer. A virtual keyboard is a fallback.
- Attention cards stay large and reachable.
- Start with a 2D web panel in a WebXR browser, then add spatial layout.

## 18. Accessibility

- All actions are reachable by keyboard.
- Focus rings use the accent color and remain visible.
- Modal sheets and dialogs trap Tab, close on Escape, Back, or their backdrop where dismissible, and return focus to the control that opened them. Focus never rests behind a backdrop.
- Inline panels are not modal and do not trap Tab. They move focus to their first field when they open and return it to the opener when they close.
- A polite, visually hidden live region announces only blocking Inbox items that arrive after the first load. The initial list, ordinary refreshes, and non-blocking items stay silent.
- Icon-only controls carry an explicit accessible name. Toggle and filter chips expose `aria-pressed`; navigation destinations and the active session row expose `aria-current`.
- Status is not conveyed by color alone. Pair dots with labels.
- Times use `<time>` elements. Relative labels keep the absolute update time in `dateTime`.
- Approval and deny actions have distinct labels and confirmation where needed.
- Message text uses semantic headings and lists.
- Respect `prefers-reduced-motion`.
- Minimum touch target: 44x44 px on mobile.
- Screen-reader labels for icon-only buttons.
- The glasses UI uses large text and short lines. The VR UI keeps panels at readable angles and distances.

## 19. Content guidelines

- Use provider names as the providers use them: OpenCode, Open WebUI, Hermes.
- Status words: running, idle, error, offline.
- Attention words: Permission, Question, Unread, Error.
- Actions: Allow once, Always allow, Deny, Answer, Mark read, Retry, Open.
- Avoid “AI agent” in every label. Use the session title and provider.
- Show timestamps as relative for recent items and absolute for older ones.
- Error messages name the failing provider and the next action.

## 20. Prototype

Open `docs/prototypes/index.html` through a local server:

```sh
python3 -m http.server 4174 --bind 0.0.0.0 --directory docs/prototypes
```

The prototype includes:

- Desktop and mobile layouts.
- Inbox, sessions, chat, and providers views.
- Mock OpenCode, Open WebUI, and Hermes data.
- Attention actions that update the inbox.
- A session switcher and a working composer mock.
- Light and dark themes through the operating system preference.

The prototype is a design artifact, not production code. It uses the same labels, hierarchy, and states described here.

### Sessions scope

- The Sessions list defaults to the tree. `All` shows roots with nested subagents, `Root` is roots only with child counts, and `Subagents` is a flat child list. Child sessions carry a `SUBAGENT` tag and a chevron disclosure on their parent.
- `All` and `Root` use folder groups with 1–3 chronological previews and inline `+N`/`Less`. Selecting a row only highlights it; a deeplink opens and reveals the target in place. `Root` stays roots-only without nested disclosure; `Subagents` remains a flat list with unread grouping.
- Above 1320px a 320px Session overview rail sits to the right of the list; 1101–1319px uses 280px. The list stays one column. At 1100px and below the rail becomes a compact `Needs you` strip above the panel. The rail is read-only: needs-you rows open the exact attention item in chat, running rows open the session, `Today` summarizes the loaded sessions, and `Open Inbox` is the only handoff to the Inbox. It never repeats approve, deny, or answer controls.
- A collapsed folder header shows a 6px signal when the folder contains attention (amber) or running (green) work; open folders use the row status dots instead, so the same state is not drawn twice. A blocking prompt replaces the row dot with a 12px question mark and promotes the row; it never adds a second badge. The signal stays in the folder toggle's accessible name; unread stays in the row title and dot grammar, not a folder dot.
