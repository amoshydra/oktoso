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
4. **Do not parse a message on every stream event.** Throttle the parse; do not
   fall back to plain text for the whole turn. Markdown parsing plus sanitising
   is linear in the answer, so the transcript renders from a text value that
   lags the stream by at most one interval (300ms) and uses the final value
   immediately when `streaming` clears. Plain text is wrong here because a turn
   can stay open after its text is complete (a pending question or a running
   tool), which leaves the finished answer unrendered.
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
