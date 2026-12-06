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

The first chat pass used a persistent dock with a header, item tabs, a scrolling
body, and a pinned action footer. It was too busy. The lite options keep A's
inline expansion but reduce the permanent chrome to one small indicator.

All three default to the collapsed state. The chat stays clean until the user
asks for the live work.

### A1 · Inline card

The only indicator is a small `3 running` chip at the end of the transcript.
Clicking replaces it with a compact card: command or task, state and elapsed,
live output or recent activity, one primary action, Stop, and Next. There is no
topbar count, no status line, and no dock.

- Strong: least chrome; the live work lives where the conversation ended.
- Weak: the indicator scrolls away when the transcript is long.
- Best for: reading a session without monitoring it.

### A2 · Status line

One 32px line sits above the composer: `● pnpm dev · 1.2 m · +2` with a
chevron. Clicking expands a compact panel above the line; the line stays as the
footer/control. It is always visible, even when the transcript is scrolled.

The current iteration makes the line and panel one unit:

- Closed, it is only the top-bordered line. No card, no background.
- Open, the unit gets the card border/surface, and the panel grows upward from
  the line. The line remains the collapse control.
- The panel head is one row: `Shell` or `Subagent`, plus the agent name for a
  subagent. Copy is not in the head.
- Every shell has a `Command` row with the full command and a visible `Copy`
  action. Long commands wrap inside the row; the body scrolls rather than
  clipping the text. The copy action is in the same place whether or not the
  shell exposes URLs.
- Every shell has a `Full output` action. The compact panel shows a bounded
  output preview; `Full output` opens a scrollable dialog with a `Copy output`
  action. If the provider no longer retains the output, the action should
  report that instead of showing a partial view as complete.
- A session chat only shows the work owned by that session. The session is the
  chat title, so the panel does not link back to it. The cross-session
  `Open session` link belongs on the Overview, where items come from different
  sessions.
- `Serving` shows up to two URLs as quiet text links, plus any port that is not
  already represented by a URL. No URL is assumed to be primary.
- A link label is `host + path`, not a bordered chip. Long labels ellipsize at
  200px desktop / 240px mobile; the full URL is in the title, the accessible
  name, and the link dialog.
- More than two URLs replace the plain label with `Serving · N links`. Clicking
  it opens a scrollable dialog with every URL. A shell with 100 URLs shows two
  previews and `Serving · 100 links`, not a wall of chips.
- The link row scrolls horizontally on narrow screens, so host names are never
  shrunk beyond recognition.
- The body scrolls inside a cap (170px desktop, 150px mobile) and fades at the
  bottom while more remains. The head and actions stay pinned. Long subagent
  tasks and activity lists are not truncated; the user can scroll them, or open
  the full chat.
- `+N` and Next appear only when there is more than one running item.
- No duplicate header, no tabs, and no separate footer.

- Strong: best balance of discoverability and quietness.
- Weak: a permanent row above the composer.
- Best for: a session where a shell or agent is expected to keep running.

### A3 · Topbar peek

Only a small `● 3 live` pill in the topbar. Clicking opens a transient popover
under the topbar with one item: title, state, output or activity, primary
action, Stop, and Next. Clicking outside closes it.

- Strong: quietest chat surface; the indicator never scrolls away.
- Weak: the popover covers transcript content; the count needs a learning
  moment to read as background work rather than unread.
- Best for: occasional monitoring with the chat as the primary surface.

### Lite comparison

| Variant | Permanent chrome | Discoverability | Output room | Multiple items | Mobile |
| --- | --- | --- | --- | --- | --- |
| A1 Inline | None until opened | Medium: can scroll away | Inline, 126px preview | Next | Strong |
| A2 Status | One 32px line | Strong: always visible | Panel above the line | `+N` and Next | Strong |
| A3 Peek | One topbar pill | Strong: always visible | Popover, 380px | Next | Good; overlaps transcript |

Every variant uses the same compact card payload: command/task, state, elapsed,
session link, output/activity, one primary action, Stop, and Next. No tabs, no
duplicate footer, no details.

Prototype: [`prototypes/session-chat-lite.html`](prototypes/session-chat-lite.html)
(`pnpm prototype`, then `/session-chat-lite.html`).

## Self-audit

| Concept | Best at | Fails at | Context | Long output | Mobile | Effort |
| --- | --- | --- | --- | --- | --- | --- |
| A · Inline | Quick status and output checks | Steering, several open items | Strong | Weak | Strong | Low |
| B · Split | Monitoring and acting without losing the list | A single-item glance; width on tablet | Strong | Strong | Good as a drawer | Medium |
| C · Cards | Triage across mixed work | Quiet background state; single item | Medium | Good via peek | Good | Medium-high |

## Chosen direction

**A · Inline workbench**, with **A2 · Status line** as the working chat
placement. The lite prototype now opens on A2.

- Output is visible as soon as the item is expanded. A chunk of output is not a
  second click.
- The row body or chevron opens the work. In the Overview, the session name
  opens the session; in a session chat, there is no session link.
- Each state has one obvious next action. Stop on a subagent requires
  confirmation; Stop on a shell can act directly.
- The default is collapsed. No tabs, no duplicate header, no pinned footer.
- Details stays session metadata and does not list background work.

A2 is the working direction: one persistent line, a compact one-unit
expansion, and a chat that is otherwise unchanged. A1 and A3 remain in the lite
prototype as references, not the direction.

B and C remain in the exploration page as references for a later triage pass.
They are not the chosen direction.

## What not to do

- Do not make the whole row open session Details.
- Do not hide output behind a second click after selection.
- Do not show PID, output file path, provider base URL, or raw refs in the
  primary view.
- Do not assume the first URL is the one the user wants; show every reported
  URL through a preview plus a full link list.
- Do not turn a long URL or a 100-link result into a wall of pills.
- Do not clamp long subagent tasks or activity without a way to read the rest.
- Do not put a one-tap Stop on a subagent without confirmation.
- Do not turn the background chip into another primary action.
- Do not add a third navigation surface for "work".

## Prototype notes

The prototypes are static and use mock data.

[`background-work.html`](prototypes/background-work.html) demonstrates the
intent cards, A's inline expansion, B's split inspector and mobile drawer, C's
grouped cards and peek dialog, and the self-audit.

[`session-chat-lite.html`](prototypes/session-chat-lite.html) now opens on the
refined A2 status line. Every mock item is filtered to the current session, so
the chat cannot show another session's shell. The mock dev shell reports two
URLs and has a long command/full-output mock; a scan shell reports 100 URLs,
including one long path and query, so the preview, count trigger, link dialog,
command row, and full-output dialog can be reviewed directly. The mock subagent
has a long task plus nine activity entries, so the scroll body can be reviewed.
A1 inline card and A3 topbar peek remain in the same page for comparison. Each
starts collapsed.

[`session-chat-work.html`](prototypes/session-chat-work.html) is the earlier,
busier chat pass with a persistent dock, tabs, and a pinned footer. It remains
as a reference, not the recommended direction.

Both pages are checked in dark and light at 1440, 1024, 390, and 320px with no
document horizontal overflow. The prototypes have no production wiring and do
not call a provider.
