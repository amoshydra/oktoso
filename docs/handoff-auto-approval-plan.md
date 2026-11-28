# Handoff auto-approval — plan

Status: prototype v2 / design exploration. No production behavior yet.

Prototype: [`docs/prototypes/handoff-auto-approval.html`](prototypes/handoff-auto-approval.html)

The prototype has three focused views: **Settings**, **Source session**, and
**Reply session**. The split is intentional: a settings form and two sides of a
reply should not compete for one primary action.

## Problem

A handoff reply currently needs an owner approval card. That is the right
default, but it makes a simple question/answer loop feel slow. A blanket
auto-approval policy would remove the human check before one agent can instruct
another, which is too risky.

The design should make the safe case fast without turning every agent into an
unreviewed sender.

## Goals

- Keep owner approval as the default.
- Allow an opt-in, bounded automatic reply path for question threads.
- Make the policy understandable without exposing a token bucket.
- Never lose a reply when a limit is hit; fall back to the pending card with a
  clear reason.
- Show why a reply auto-sent or waited.
- Keep the existing handoff card, message row, type scale, spacing, radii, and
  semantic colours.

## Non-goals

- Auto-approving new handoffs or task handoffs.
- Auto-approving attachments, file payloads, or action proposals.
- Multi-party threads or branching.
- A new top-level navigation destination.
- Changing provider permissions or sandboxing.
- Letting the model choose its own rate limits.

## Decisions

1. Settings gains a **Handoffs** panel, next to Assistant and Automation.
2. The default is **Off**. The first switch enables a Conservative preset.
3. Settings apply immediately. There is no Save/Discard pair. A quiet note says
   `Changes apply immediately`; `Pause all` is a separate kill switch.
4. **Off** and **Paused** are different states:
   - Off: automatic replies are disabled; the switch is off.
   - Paused: the switch stays on, but no automatic reply sends until resumed.
5. The per-thread checkbox starts unchecked. It appears on the root handoff
   card before send and remains on the sent row as `N of M auto replies used`
   with Pause/Resume.
6. Auto-approval applies only to text replies in a `question` thread, from the
   original target, with no new target and no attachments.
7. The pair budget is **direction-neutral**: one budget for both directions
   between the same two sessions.
8. Automatic replies use **synthetic/no-turn delivery** by default. `Start a
   turn` is an advanced, warned choice.
9. Replies are approved in the **replying session**. The source session sees
   the approved reply as an incoming message, not as a pending card.
10. The UI does not group or nest threads. Thread state lives on the sent row.
11. A blocked auto-reply becomes the normal pending card. It is never dropped.
12. Rate limits are checked atomically at proposal and again at send.

## Views

### Settings

- Master switch.
- Status chip: `Off`, `On`, or `Paused`.
- Scope: Same project · Trusted projects · All projects.
- Presets: Conservative · Balanced · Custom.
- Policy summary that reflects the current values.
- Advanced limits grouped by:
  - How many replies (per thread, maximum reply size).
  - How often (per pair hour/day, per target hour/day, distinct targets,
    per source day).
  - Delivery (synthetic notice or start a turn).
  - Technical limits (cooldown, token budget, thread TTL).
- Usage with one counter source, reset times, and bars.
- Recent auto-approved rows with Pause.
- `Pause all auto-replies` / `Resume all auto-replies`.
- No primary Save button. The policy is live.

### Source session

- The sent handoff row is an ordinary message row, not a card.
- It carries the target, message, evidence, sent time, and thread control:
  `Auto-approve replies in this thread`, `N of M auto replies used`, Pause.
- The checkbox is disabled when the global policy is off, with
  `Turn on automatic replies in Settings to use this control.`
- An auto-approved incoming reply is a neutral message row with an `Auto` badge
  and `depth N of M`.
- No reply yet shows a short empty line pointing at the Reply view.

### Reply session

- The original handoff instruction arrives as an incoming message from the
  source, with the `Handoff-ID` footer.
- An earlier auto reply is a sent handoff row to the source with `Auto` and
  `depth N of M`.
- A blocked reply is a pending handoff card:
  - `To Orchestrator`
  - exact reply body in an editable textarea
  - reason line (limit, off, paused, thread off, thread paused)
  - `Approve once` primary
  - `Open settings` secondary
  - `Manual approvals do not use the automatic reply budget.`
- After approval, the card becomes a sent row or an incoming message on the
  source side.

## Rate limits

| Guard | Conservative |
|---|---:|
| Automatic replies per thread | 2 |
| Pair hour / day | 6 / 20 |
| Target inbound hour / day | 6 / 20 |
| Distinct targets per source hour | 3 |
| Source outbound day | 40 |
| Cooldown per thread | 30 s |
| Maximum reply size | 2,000 chars |
| Token budget per thread | 50k |
| Thread TTL | 24 h |
| Delivery | Synthetic notice |

A pair is both directions between the same two sessions. A ping-pong thread
therefore consumes one pair budget, not two.

Depth is the number of replies in the thread. In a two-party thread it matches
the per-thread automatic reply count, so the UI exposes `Automatic replies per
thread`, not a separate depth field.

## Counter semantics

- Counters are sliding hour/day windows.
- Manual approvals do not consume the automatic budget.
- `Approve once` must not increment the automatic counters.
- A limit hit creates the normal pending reply card. It is not an error.
- The UI shows one counter source: pair, target, distinct targets, source day,
  reset time.
- Pair is direction-neutral; Recent lists the two directions for audit but they
  share the pair budget.

## Reason catalogue

Every blocked reply gets one plain sentence and, where relevant, a reset time:

- `Automatic replies are off.`
- `All automatic replies are paused.`
- `This thread is not set to auto-approve.`
- `This thread is paused.`
- `Thread limit reached: 2 of 2 automatic replies.`
- `Limit reached: this pair has used 6 of 6 automatic replies this hour.`
- `Limit reached: this session has received 6 of 6 automatic replies this hour.`
- `Daily limit reached: this pair has used 20 of 20 automatic replies today.`
- `Source daily limit reached: this session has used 40 of 40 automatic replies today.`
- `Distinct target limit reached: this source has replied to 3 targets this hour.`
- `Cooldown: wait 20 s before this thread can auto-reply again.`
- `Token budget reached for this thread.`
- `This handoff thread expired after 24 h.`
- `Another automatic reply is already running. This one will wait.`
- `This provider cannot deliver a synthetic reply; approve once to send it as a turn.`

## Accessibility and responsive rules

- One `h1` per page; each view has one `h2`.
- 10px uppercase section labels; 11px metadata; 12px detail values; 14px body.
- 44px targets on mobile for tabs, checkboxes, radios, links, buttons, and the
  switch hit area.
- Text inputs and textareas are 16px on mobile.
- Warning state uses border/background plus text; the blocked text is `--text`,
  not warning-coloured 11px text.
- Checkbox and radio rows are 44px; inputs remain 18/16px visually.
- Every Pause control has a unique accessible name.
- Tabs use arrow-key navigation.
- Progress bars are decorative; the numeric values are text.
- Reading measure is capped at 728px.

## Data and API

- `Handoff` has `threadId` and `replyTo`.
- `handoff_reply` keeps an explicit `handoffId`.
- `handoffs_inbox` is the recovery path for messages without a footer.
- The hub returns `autoApproval` metadata with allowed, reason, counters, and
  reset time for audit and UI copy.
- Rate counters live in hub state, not the browser.
- Auto-approved messages carry an audit flag and policy snapshot; the provider
  message is normal text.
- Manual approval never increments automatic counters.

## Implementation phases

1. **Prototype v2** — three views, live policy, consistent counters.
2. **Policy service** — direction-neutral pair budget, target/source limits,
   thread count, cooldown, token budget, TTL, atomic evaluation.
3. **Settings UI** — switch/off/paused, presets, grouped limits, usage, recent.
4. **Session UI** — sent-row thread control, auto rows, reply pending card,
   reason catalogue, manual approval.
5. **MCP** — auto behavior for `handoff_reply`; explicit ID; inbox fallback.
6. **E2E** — off state, auto reply, thread limit, pair limit, target inbound,
   distinct-target fan-out, pause/resume, manual approval, retry/idempotency,
   missing synthetic delivery.

## Review checklist

- Dark and light.
- 1440, 1024, 390, and 320px.
- No horizontal overflow.
- One primary action per visible decision.
- Off and Paused are visually and verbally distinct.
- Blocked reply direction is unambiguous.
- Every counter has a matching limit and reset time.
- Manual approval leaves automatic counters alone.
- Focus and screen-reader names for tabs, switch, checkbox, radios, Pause.
- Advanced limits understandable without a token-bucket explanation.
- The source and reply views do not imply a thread container.

## Open questions

- Should `Start a turn` ever be exposed outside an advanced, per-project opt-in?
- Should the thread control appear before send on the root card, on the sent
  row, or both? The prototype shows the sent row; the production card should
  show it before send and carry the same state after send.
- Do trusted project pairs belong in this panel or project settings?
- Should the owner see per-target and per-source counters, or only the current
  blocked reason?
- Should auto-approved replies use synthetic delivery by default, or only when
  the source provider supports it?
