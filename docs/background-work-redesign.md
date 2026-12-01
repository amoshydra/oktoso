# Background work: redesign exploration

Status: **exploration**. No production UI change. Based on the
`design-v1.110` tokens and layout rules.

Prototype: [`prototypes/background-work.html`](prototypes/background-work.html)

## Problem

The current list is readable, but a click does not help the user do anything.
Clicking a shell or subagent routes to the session Details panel, which answers
a different question: it describes the session, not the running work. The user
still has to find the output, the link, or the way to stop or steer the work.

The redesign keeps the quiet list and changes what a click opens.

## What the click is asking

### Shell

1. **Is it still working?** Show the live output tail first.
2. **Is it serving anything?** Surface a detected URL or port as the primary
   action when present.
3. **Can I stop it or reuse it?** Stop and Copy command, without leaving the
   list.
4. **Which session owns it?** A link, not the destination of the whole row.

The command, state, elapsed time, session title, and output tail earn their
place. PID, output file path, provider base URL, and raw refs do not.

### Subagent

1. **What is it doing?** Show the task and the latest activity, not the launch
   metadata.
2. **Can I tell it something?** A message box beside the status is the main
   action.
3. **Can I stop it?** Stop is explicit and confirmed.
4. **Where is its chat?** Open chat is a separate navigation action.

The parent session is context. It is not the destination of the click.

## Click model

- **Row body / chevron:** open the work inspector or inline expansion. Never the
  session Details.
- **Session name:** open the session. This is the only navigation in the row.
- **Row actions:** act immediately. Open link, Copy, Stop, Steer, Open chat.
- **Session Details:** stay session metadata. Remove its Background section once
  the work inspector exists, so there is one meaning for "background work".

## Concepts

### A · Inline workbench

Clicking a row unfolds live output, links, facts, and actions directly beneath
it. The list stays in place. In the session chat, the same expansion opens above
the composer from the background chip instead of opening Details.

- **Strong:** fastest path to output, no context switch, works one-handed.
- **Weak:** long output pushes the list; steering needs a second surface;
  several open rows become noisy.
- **Fit:** high for shells, medium for subagents. Low implementation cost.

### B · Split workbench

The list stays on the left. The selected item opens in a persistent inspector
with output or a reply box and a pinned action row. On narrow screens the
inspector becomes a drawer.

- **Strong:** best for monitoring and acting without losing the list; long
  output gets room; steering lives beside the status.
- **Weak:** costs width; needs an empty state; two layouts to maintain.
- **Fit:** high for both. The recommended desktop form. Medium cost.

### C · Action-first cards

Work is grouped by what the user can do next: Serving, Running, Recently
finished. Each card leads with one action, and the card body opens a peek, not
the session Details.

- **Strong:** makes the next action obvious; a serving shell and a steering
  subagent look different; good when several agents are active.
- **Weak:** more visual weight than the quiet row; grouping can scatter one
  session across cards; overkill for one item.
- **Fit:** high for Overview triage, medium for chat. Medium-high cost.

## A in the session chat

The chat is the second half of A. The chosen layout is a **live work dock
between the transcript and the composer**:

- A persistent `3 running` indicator sits in the topbar. It is always reachable,
  even when the transcript is scrolled away from the background row.
- The in-flow background chip at the end of the transcript remains. Both the
  topbar indicator and the chip open the same dock.
- The dock is 640px wide on desktop, aligned to the transcript and composer. It
  is a card, not a modal: the chat stays interactive and the composer remains
  visible below it.
- The dock header has a state dot, `Live work`, the count, and a collapse
  control. A selector row switches between running shells and subagents.
- The dock body scrolls. The action footer stays pinned.
- A shell shows its command, session, working directory, live output, the
  detected URL, Copy, Open session, and Stop.
- A subagent shows the task, recent activity, `Open chat`, a steer box with
  Send, and Stop.
- Opening the dock keeps the transcript pinned to the bottom. Closing it returns
  focus to the topbar indicator.
- On mobile, the dock is still in flow, capped at 52dvh. The footer stays
  visible, the output/body scrolls, and the composer remains below it.
- Session Details is unchanged and still describes session metadata. It no
  longer lists background work.

Prototype: [`prototypes/session-chat-work.html`](prototypes/session-chat-work.html)
(`pnpm prototype`, then `/session-chat-work.html`).

## Self-audit

| Concept | Best at | Fails at | Context | Long output | Mobile | Effort |
| --- | --- | --- | --- | --- | --- | --- |
| A · Inline | Quick status and output checks | Steering, several open items | Strong | Weak | Strong | Low |
| B · Split | Monitoring and acting without losing the list | A single-item glance; width on tablet | Strong | Strong | Good as a drawer | Medium |
| C · Cards | Triage across mixed work | Quiet background state; single item | Medium | Good via peek | Good | Medium-high |

## Chosen direction

**A · Inline workbench** is the direction. The chat implementation is the live
work dock described above.

- Output is visible as soon as the item is expanded. A chunk of output is not a
  second click.
- The row body or chevron opens the work; the session name opens the session.
- Each state has one obvious next action. Stop on a subagent requires
  confirmation; Stop on a shell can act directly.
- The topbar indicator is persistent; the transcript chip is the in-flow anchor.
- This is one dock, not a new route or a new Details section.

B and C remain in the exploration page as references for a later triage pass.
They are not the chosen direction.

## What not to do

- Do not make the whole row open session Details.
- Do not hide output behind a second click after selection.
- Do not show PID, output file path, provider base URL, or raw refs in the
  primary view.
- Do not put a one-tap Stop on a subagent without confirmation.
- Do not turn the background chip into another primary action.
- Do not add a third navigation surface for "work".

## Prototype notes

The prototypes are static and use mock data.

[`background-work.html`](prototypes/background-work.html) demonstrates the
intent cards, A's inline expansion, B's split inspector and mobile drawer, C's
grouped cards and peek dialog, and the self-audit.

[`session-chat-work.html`](prototypes/session-chat-work.html) is the chosen
direction in context: the persistent topbar indicator, the transcript chip, the
multi-item live work dock, shell output, subagent activity, the steer box, and
the pinned action footer. The composer stays visible throughout.

Both pages are checked in dark and light at 1440, 1024, 390, and 320px with no
document horizontal overflow. The prototypes have no production wiring and do
not call a provider.
