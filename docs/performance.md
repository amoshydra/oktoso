# Performance: live views

Two surfaces take a continuous stream of small updates: the chat composer (one
update per keystroke) and the transcript (one upsert per coalesced provider
event). They fail in the same way: state that changes per update sits above a
large tree, so the price of an update scales with everything that is mounted.

This page is the rules, not a report. Numbers go stale; the shape does not.

## Rules

1. **Keep per-input state next to the input.** Draft text, picker state, and
   token highlighting belong to the composer. A keystroke must not re-render the
   transcript. The chat textarea sizes itself with `field-sizing: content` where
   supported, so a single-line keystroke performs no script layout read or
   height write; the JS auto-grow fallback runs only where the browser lacks
   `field-sizing`.
2. **A memo boundary needs stable props.** Inline arrows defeat `memo` on every
   render. Pass one stable action map whose entries forward to the latest
   closure, and memoise derived objects such as the resource context.
3. **Decoration may lag; content may not.** `useDeferredValue` is for token
   underlays, syntax highlighting, and previews. Never defer the textarea value,
   the caret, or the send button.
4. **Do not parse a message on every stream event.** Throttle every streamed
   Markdown surface (assistant text, reasoning detail, assistant dock); do not
   fall back to plain text for the whole turn. Markdown parsing plus sanitising
   is linear in the answer, so the transcript renders from a text value that
   lags the stream by at most one interval (300ms) and uses the final value
   immediately when `streaming` clears. Render split top-level blocks with
   cached sanitized HTML so completed blocks are not re-parsed as the tail
   grows, and fall back to a full render for payload stubs, wrappers, JSON,
   markup, reference definitions, or HTML blocks. Plain text is wrong here
   because a turn can stay open after its text is complete (a pending question
   or a running tool), which leaves the finished answer unrendered.
5. **Measure layout only when geometry changed.** Reading `scrollHeight` after
   every update forces a reflow of the whole transcript, even for a reader
   scrolled far away.
6. **Derive incrementally and on demand.** Whole-transcript derivations
   (artifact paths, subagent refs) belong in a per-message cache keyed by
   object identity, with identity-diffed trackers so prepending an older page
   only processes the new page and an unchanged set keeps its array identity.
   Activity steps and previews are derived only when an activity row mounts,
   and full artifact details wait for the mounted Artifacts tab while the
   topbar badge uses a cheap incremental count.
7. **Bound what is mounted.** The transcript is windowed: only top-level rows
   within the viewport plus a fixed overscan, and rows pinned by focus, an
   active editor, or a locate target, are mounted. Unmounted ranges sit behind
   measured spacers; a keyed anchor preserves the reading position through
   prepends and height corrections, and the bottom is followed only while the
   reader was already there. Row-height caches invalidate on width changes.
   Saved history entries restore the keyed anchor rather than a raw pixel
   offset (falling back to the saved pixel when the row is outside the loaded
   window). Every transcript-message update trims to a 5,000-message ceiling,
   and older-page fetches request only the remaining allowance, so the in-memory
   message/step/artifact working set stays bounded too.

## Persistence budget

- Provider stream events never rewrite `state.json`. `EventBus` reserves a
  block of future sequence numbers durably before issuing beyond the previous
  mark; crashes skip unused numbers and clients resync instead of reusing old
  sequence numbers.
- Draft typing pauses update only the small `drafts.json` sidecar.
- The transcript-cache index write is debounced. Search-index snapshots use a
  trailing 30-second debounce, and shutdown flushes both.
- Background handoff and search scans read transcripts with
  `recordTranscript: false`, so discovery work does not write cache or search
  files.
- `GET /metrics` exposes `oktoso_state_updates_total`,
  `oktoso_state_write_bytes_total`, `oktoso_state_last_write_bytes`,
  `oktoso_state_draft_updates_total`, and `oktoso_event_seq_durable`.

## Wire budget

Latency on a poor or satellite link is dominated by round trips, not only
bytes. Keep these rules:

- **One boot read.** `GET /api/v1/snapshot` returns auth, health, providers,
  diagnostics, attention, approvals, pending relays, assistant settings, and assistant status
  in one compressed response. The client starts the event stream at the
  snapshot's `health.eventSeq` instead of replaying stale events.
- **Compress text responses.** The hub negotiates Brotli/Gzip for JSON, HTML,
  JS, CSS, SVG, and XML, skips event streams and media, and marks hashed
  `/assets/` files immutable.
- **Deltas, not snapshots, while streaming.** `message.delta` carries appended
  text/output with offsets and small part patches; the final full
  `message.updated` snapshot heals any gap. Appends are idempotent under replay.
- **Incremental reads.** Message refreshes send `after=<last message id>` and
  only ask for `includeLast` when the latest message is still streaming. The
  first page stays small (50 messages) and older pages load on demand.
- **G2 transcript projection.** The G2 opens chats through
  `GET /api/v1/sessions/:ref/glass-transcript`. The hub scans provider pages
  server-side (up to 2,000 raw messages / 5 s, abortable through the request
  signal and provider fetch), skips transcript-cache write-through while
  scanning, projects compact display rows plus the newest assistant
  activity/error carrier, and returns a cursor for older
  projected pages. The G2 currently reads the newest page only; older projected
  pages remain reachable for a future history control. The raw `/messages`
  endpoint stays unchanged for the web and assistant.
- **Session and message reads stay separate for progressive headers**, while
  `GET /api/v1/sessions/:ref/thread` is available for clients that can take
  both in one request.
- **Defer secondary chat reads** (`history`, `branches`, `file roots`,
  `provider options`, `handoffs`, `inbox`, `shells`) until the transcript has
  painted. Do not let them compete with the first message page.
- **Cache across reloads.** The web client keeps the transcript in IndexedDB,
  the SSE cursor in `localStorage`, and the shell in the service worker. Cached
  rows paint first, then the fresh latest page rebases the transcript so cached
  rows edited, removed, or reverted elsewhere disappear; older cached history
  stays ahead of that page. The client keeps the full hub replay window of 500
  events so a reconnect after a hidden tab does not truncate updates, and a
  hub resync rebases the open transcript instead of applying a stale anchor.
- **Exact session sync.** `SessionService.refresh` diffs changed provider rows
  (updated time, status, title, read-only) and emits one debounced
  `session.updated` with `eventType: "session.sync"`. This is the only change
  signal for eventless foreign-origin providers; `HandoffService` debounces a
  single transcript scan per session and manual `POST /api/v1/handoffs/scan`
  reuses it. Capture fingerprints are bounded in hub state rather than kept in
  memory, so rescans do not mint duplicate cards.
- **Bound polling and retries.** Idempotent GETs retry quick transport
  failures; timeouts are reserved for reads that already waited out the full
  window. Hidden tabs skip polls and close the live stream, resuming from the
  saved cursor when visible. The G2 client also pauses its stream and poll
  fallback while the page is hidden and the glasses report being in the
  charging case; it resumes when either becomes active. Both live streams ask
  for a 60-second keepalive; events still arrive immediately. Idle shells do
  not poll.

## PR checklist

- Which state changes per keystroke or per stream event?
- What does that state re-render, and does the cost scale with mounted rows?
- What runs per update: parsing, sorting, scanning, layout reads?
- Does anything grow with history and never shrink?
- Is the expensive work deferrable, cacheable, or skippable when unchanged?

## Measuring

Benchmark the pure derivations against synthetic transcripts before and after a
change, and report what is measured and what is modelled separately. A cost
model with visible assumptions is more useful than a single number, and a
browser profile is the only way to defend an absolute figure.

For a render-path change, a throwaway harness that mounts the real rows inside
the real stylesheet, renders a synthetic transcript, and drives one upsert with
`flushSync` is enough to compare two implementations. Measure a production
build: React in development mode inflates the render half by two to three times.
Include the scroll pin in the measurement, and measure without it too — the
difference is layout, and it is often the larger half.
