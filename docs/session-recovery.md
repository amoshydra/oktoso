# Session recovery

What happens when a turn fails, and how a user gets the session moving again.

## Three failure points

| Failure | What the user sees | Where the text lives | Correct recovery |
|---|---|---|---|
| **Send rejected** — the hub or network refuses the POST | An optimistic user message marked **Not sent**, with Retry and Discard | The local message; the draft is re-saved | **Retry** resends the same idempotency key. Change the model first if the failure was a quota. |
| **Turn failed before output** — the provider accepts the prompt, then returns an error before any assistant text or tool call | An assistant error card with the provider message | The user message and the failed assistant message | **Retry turn** opens a review and replays the user message on the chosen model. **Continue** appends a continuation turn. |
| **Turn failed mid-run** — the error arrives after text or tools | The partial activity plus an assistant error card | The user message, partial assistant messages, and any file changes | **Continue** sends a new "continue from where you left off" turn and keeps the partial work. It is the primary action in the retry review. |

A quota/rate-limit error that arrives immediately is the second case. The user
message did send; only the assistant turn failed.

## Retry review

Turn retry never fires on the first click. Every retry entry — the assistant
error card, the inline error attention card, the quiet `Regenerate` action on a
completed answer, and the G2 `Turn failed` screen — opens a review first.

The web review is an inline panel inside the card or below the message; the
transcript and error stay visible. It shows:

- **Prompt** — the user message that will be resent, clamped to two lines with
  `Show full prompt` when long, and its attachment names.
- **Model** — `On <model>` with the model picker when the provider exposes
  options. When the failed attempt used a different model, `Failed on <old>`
  is shown. The confirm action reads `Retry on <model>` or
  `Regenerate on <model>`. Changing the model here applies the session
  selection before the retry runs, so a quota failure can move to another
  model without leaving the review.
- **History effect** — capability-aware:
  - Preserves history (Open WebUI): `Adds a new answer. The current answer
    stays in the branch history.` The confirm action is primary.
  - Rewrites history (OpenCode): `Replaces the failed attempt. Your message
    and this error are removed, then resent.` The confirm action uses the
    danger tone.
  - Mid-run failure with partial output on a rewriting provider: `Removes the
    partial output from this turn.` **Continue** becomes the primary action and
    notes `Continue keeps the partial work.`
  - Blocked retry (changed files, attachments, an older turn): the provider's
    blocking message and file list appear before confirming; Retry is disabled,
    and **Edit & fork** is offered where the provider supports it.

`Cancel` is focused first and Escape closes the review, returning focus to the
trigger. While a retry is in flight the buttons disable and the confirm reads
`Retrying…`; the error card and review stay mounted. A hub or provider refusal
renders inline in the review and leaves the failed turn intact. Only success
refreshes the transcript.

On G2, `Turn failed` lists `Retry…` and `Back`; it never retries directly.
Choosing `Retry…` opens `RETRY TURN` with `On <model>` and
`Removes failed turn` or `Keeps old answer`. Available actions are `Cancel`
first and `Retry`; a blocked or unreadable preview offers `Cancel` only.

## Actions

- **Retry turn** — re-run the failed turn from its user message after the
  review is confirmed. The user message is not duplicated. The current model
  (or the model chosen in the review) is used.
- **Regenerate** — the same review on a completed assistant reply. Providers
  with branches add a sibling and keep the old answer; rewriting providers warn
  that the current answer is removed.
- **Continue** — send `Continue from where you left off.` as a new user turn.
  Works on every provider with `send`, keeps the failed turn visible, and does
  not restore files. It stays the safe primary path for mid-run failures and
  blocked retries.
- **Switch model** — the review carries the same model picker as the composer,
  or the composer selector changes the session model for the next turn.
- **Edit & fork / Fork** — the non-destructive fallback when a provider cannot
  retry in place, or when retry is blocked by attachments/files.

## Provider behavior

| Provider | Retry | Preview | How it works | Notes |
|---|---|---|---|---|
| **OpenCode** | `retry: true` | `preservesHistory: false`; blocks changed files, attachments, and older turns with the reason and file list | `POST /revert/stage` at the turn's user message, inspect `files`, `POST /revert/commit`, then `POST /prompt` with the same text | The current session model is used at prompt time. A turn that changed files is refused in the review; attachments are refused for v1; only the latest turn can be retried. |
| **Open WebUI** | `retry: true` | `preservesHistory: true` and the resolved model | Create a new assistant sibling under the same user message, switch the active leaf, run the completion, wait for it | The old answer stays reachable in the branch picker. |
| **Providers without retry** | `retry: false` | Not applicable | No Retry turn or Regenerate action | Continue and Edit & fork remain available. |

`GET /api/v1/sessions/:ref/retry/preview?messageId=…` is the read-only check the
review uses. It never stages a revert, creates a sibling, or starts a run.
OpenCode reads the turn diff to report changed files before the owner confirms;
Open WebUI resolves the target and model.

OpenCode's revert is the same primitive as the TUI `/undo`: the selected user
message and everything after it are hidden, files changed by the affected
assistant steps are restored, and sending the next prompt commits the revert.
Redo clears it. The hub stages and commits the revert without a separate redo
step because the prompt follows immediately.

## Why not automatic fallback

An automatic fallback can silently spend a paid model, replay a failed turn
twice, or restore files the user wanted to keep. OpenCode plugins that do this
exist, but they make assumptions the hub cannot: whether the quota is per-model,
whether a mid-run failure should replay or continue, and which fallback is
safe to charge. The hub keeps the choice explicit: review the prompt, model,
and history effect, then confirm Retry or choose Continue.

## Prior art

- **OpenCode `/undo`** stages a revert at the latest user message, copies its
  text back to the composer, and restores files; sending a new prompt commits
  it. `/redo` clears the staged revert.
- **OpenCode model fallback plugins** replay the latest user message for a
  fresh-send failure and send a continue message when the failed run had
  already made progress.
- **Claude Code** retries transient failures with backoff, uses `/rewind` to
  restore the conversation and code, and `/model` to switch. Account-wide
  limits surface their own reset time and do not recover by switching models;
  per-model capacity does.
- **Cursor** retries or recommends another model family, and restores a
  checkpoint when the turn changed files.
- **ChatGPT / Copilot Chat** offer Regenerate/Retry on the failed answer and a
  model picker; the failed user message is reused rather than duplicated.

## Implementation

- `apps/web/src/app/RetryReview.tsx`: shared review hook and inline panel
  (prompt, model picker, history effect, blocked files, actions).
- `apps/web/src/app/TranscriptViews.tsx`: error card and completed-message
  review triggers; `Regenerate` replaces the old one-click `Retry`.
- `apps/web/src/app/InboxView.tsx`: the inline error attention card uses the
  same review panel.
- `apps/web/src/app/App.tsx`: retry/model actions, error prompt lookup, and
  inline panel wiring.
- `apps/even-realities-g2/src/main.ts`: `Retry…` opens the `RETRY TURN` confirm
  screen; confirm retries, Cancel/Back return to the failure screen.
- `packages/providers/src/opencode/adapter.ts`: `retryPreview` and `retryPlan`
  share validation with `retryMessage`.
- `packages/providers/src/openwebui/adapter.ts`: `retryPreview` reports the
  preserving sibling flow and resolved model.
- `packages/hub/src/services/session-service.ts` and
  `packages/hub/src/http/routes/sessions.ts`: read-only `GET /retry/preview`;
  fills the session model when the adapter leaves it implicit.
- The hub does not know a quota's scope. It surfaces the provider message and
  leaves the model choice to the user in the review.
