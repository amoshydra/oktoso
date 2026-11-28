# Handoff auto-approval — plan

Status: prototype / design exploration. No production behavior yet.

Prototype: [`docs/prototypes/handoff-auto-approval.html`](prototypes/handoff-auto-approval.html)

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
- Make the policy understandable and configurable without exposing a token
  bucket to most users.
- Never lose a reply when a limit is hit; fall back to the existing pending
  card with a clear reason.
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
3. A root handoff card gets one quiet per-thread checkbox:
   `Auto-approve replies in this thread`.
4. Auto-approval applies only to text replies in a `question` thread, from the
   original target, with no new target and no attachments.
5. Automatic replies use **synthetic/no-turn delivery** by default. Normal turn
   delivery is an explicit advanced choice.
6. A blocked auto-reply becomes the normal pending card. It is never dropped.
7. Rate limits are enforced at proposal and again at send, atomically.

## UX flow

### First configuration

1. Settings → Handoffs.
2. The switch reads `Off — every reply waits for you`.
3. The user turns it on.
4. Scope defaults to `Same project`.
5. Preset defaults to `Conservative`.
6. A summary explains: `Text replies in question threads only. Stops after 2
   replies per thread or 6 per hour per pair.`
7. `Save` persists. `Pause all auto-replies` remains available.

No modal or interstitial appears during a handoff.

### Per-thread opt-in

On a pending root handoff card:

```text
[ ] Auto-approve replies in this thread
    Up to 2 replies, then you review.
```

The box is unchecked by default. If the global policy is off, it is disabled
with `Enable in Settings`. If the policy is on, the box inherits the global
scope and can be turned off for this thread.

### Auto-approved reply

The source transcript shows an ordinary message row with a small `Auto` badge:

```text
HANDFF  10:24 AM
To Render worker
Yes — the lease was released cleanly.

Auto-approved · depth 1 of 2
Sent 10:24 AM
```

No approval card appears.

### Limit hit

The reply becomes a pending card. One quiet line explains why:

```text
Auto-approval paused: this pair has used 6 of 6 replies this hour.
```

Primary: `Approve once`. Secondary: `Open handoff settings`.

### Pause

`Pause all auto-replies` in Settings stops future auto-sends. The per-thread
sent row also offers `Pause thread`. In-flight replies finish.

## Settings panel

Visible controls:

- **Auto-approve replies** — Off/On.
- **Scope** — Off · Same project · Trusted projects · All projects.
- **Preset** — Conservative · Balanced · Custom.
- **Usage this hour** — pair, distinct targets, auto replies.
- **Recent auto-approved** — last few rows with `Pause`.
- **Pause all auto-replies**.

Advanced disclosure:

| Limit | Conservative |
|---|---:|
| Max depth | 2 |
| Auto replies per thread | 2 |
| Per pair | 6 / hour · 20 / day |
| Per target inbound | 6 / hour · 20 / day |
| Distinct targets per source | 3 / hour |
| Cooldown per thread | 30 s |
| Maximum reply size | 2,000 chars |
| Token budget per thread | 50k |
| Thread TTL | 24 h |
| Delivery | Synthetic notice |

The panel uses the existing settings panel head, field labels, detail rows,
10px uppercase labels, and 12px values. No new type role, spacing step, radius,
or colour is introduced.

## Rate-limit model

Limits are enforced per thread, pair, source, target, and global concurrency.

- **Depth** counts replies in one thread. Root = 0; the first reply = 1.
- **Per thread** caps automatic replies, not human-approved replies.
- **Per pair** is `sourceRef + targetRef`, sliding hour/day.
- **Per source** bounds outbound automatic replies.
- **Per target** bounds inbound automatic replies, protecting a busy session
  from many senders.
- **Distinct targets** prevents one source from broadcasting.
- **Concurrency** prevents simultaneous expensive turns.
- **Token budget** stops expensive loops that are still within count limits.
- **Thread TTL** stops stale threads from waking up later.

When a limit is hit, the hub returns:

```ts
{
  allowed: false,
  reason: "pair_hour_limit",
  counters: { pairHour: 6, pairHourLimit: 6, resetsAt: 1795... }
}
```

The UI uses the reason for the pending card. The full counters live in Settings.

## Data and API

- `Handoff` already has `threadId` and `replyTo`.
- Add policy evaluation before auto-send; return `autoApproval` metadata on the
  handoff record for UI copy and audit.
- Keep `handoff_reply` explicit: `handoffId` remains required.
- `handoffs_inbox` remains the recovery path for messages without a footer.
- Auto-approved messages carry an `autoApproved` flag and policy snapshot in the
  audit record, never in the provider message body beyond the normal message.
- Settings use the existing hub settings API; rate counters live in hub state,
  not the browser.

## Implementation phases

1. **Prototype** — this static HTML; review flows and copy.
2. **Policy service** — evaluate limits and return a reason; unit tests for
   depth, pair, source, target, concurrency, and token budgets.
3. **Settings UI** — Handoffs panel, presets, advanced limits, usage.
4. **Thread UI** — per-thread checkbox, Auto badge, blocked-reason card.
5. **MCP** — auto behavior for `handoff_reply`; keep explicit ID.
6. **E2E** — auto-approved reply, depth stop, pair limit, target inbound limit,
   pause, and explicit approval fallback.

## Review checklist

- Dark and light.
- 1440, 1024, 390, and 320px.
- No horizontal overflow.
- One `h1`, one primary action per surface.
- Settings labels and helper text are readable at 320px.
- The blocked card is a normal pending card, not an error.
- `Auto` status is not colour-only.
- Toggle and checkbox have 44px mobile targets.
- No console errors.

## Open questions

- Should normal turn delivery ever be allowed without approval, or only as an
  advanced per-project opt-in?
- Should the per-thread checkbox be available before the root is sent, or only
  after it is sent?
- Do trusted pairs belong in this panel or in project settings?
- Should the owner see per-target counters, or only the current blocked reason?
