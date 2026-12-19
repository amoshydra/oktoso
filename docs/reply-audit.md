# Reply audit

The reply audit page inspects the exact input and output of the wearable reply
model, then records whether the generated replies were useful. The feedback is
the raw material for changing the system prompt and the context builder.

## Where it runs

```text
http://<hub-host>:8787/apps/even-g2/audit.html
```

It is served with the Even G2 app and uses the same origin as the hub API. The
page reads the token stored by the G2 phone surface
(`oktoso-even-g2-token`), then the web client token (`oktoso-token`), or accepts
a hub owner/session token. A paired browser can use the HttpOnly cookie.

Reply generation itself is not G2-only at the API level:
`GET /api/v1/sessions/:ref/reply-options` is a hub endpoint. Today the Even G2
client and the web composer call it; any other client can use the same contract.
The web experience is on demand: a `Suggest` action fetches model options and
inserts the selected text into the composer for review instead of sending it.

## What the page shows

For one session and mode (`reply` or `choices`):

- the session title, status, model, total time, model time, finish reason, and
  generation time;
- a **Moment** block with the gate result: `state` (`reply` / `wait` / `done`),
  `kind`, confidence, pending decision, choices, done items, and constraints;
- a **Rejected suggestions** block with the role, text, and reason for every
  candidate the lint removed;
- the exact system prompt and the MOMENT context sent as the user message;
- the raw model output, including `reasoning_content` when the endpoint returns
  it;
- every generated option, with `model`, `agent`, or `canned` provenance and a
  role (`answer`, `opposite`, `next`, `verify`, `extend`, `ask`). The roles are
  labelled `Alt: …`, `Next: …`, `Check: …`, `More: …`, and `Ask: …`.
- a **Pending question** block when the latest assistant message contains a
  provider-native `question` tool part. It shows the question header, full text,
  and every option with its description. Text questions use the same block.

The audit call bypasses the reply cache, so pressing **Generate** gives a fresh
sample. The normal `reply-options` call remains cached within a surface. The
cache key includes the surface, the configured base URL and model, and the
context digest; concurrent identical requests for the same surface and config
share one generation. Clients may warm their own cache before the user asks:
the active web session after a short idle dwell, and an open G2 chat after two
seconds.

Each surface resolves its reply config separately. `surface=web` (or omitted)
uses the `reply` config; `surface=g2` uses the optional `g2Reply` override and
falls back to `reply` when no split is configured. Web and G2 can therefore
enable suggestions independently and use different endpoints, models,
thinking settings, timeouts, and keys. The G2 override is edited from the Even
G2 webview panel, not from the hub web Settings.

## Decision gate

The hub classifies the moment before calling the model:

| State | When | Model call |
|---|---|---|
| `reply` | Pending question/approval, failure/blocker, explicit next action, delivery with an offer, or a challenge/direct correction | Yes |
| `wait` | Agent running with no ask | Yes |
| `done` | Finished delivery with no ask or action | Yes |

A direct correction (`No — …`, `Actually …`, `Not quite …`) to a user question
is classified as `challenge`, not `failure`, even when the reply contains words
like `can't` or `isn't`. Genuine failures still win when the user asks why
something failed.

The gate still decides what the moment is, but it no longer decides whether to
suggest. A running or finished turn is still a conversation: the model is asked
for ways to queue context, verify the result, extend it, or move to the next
task. The clients show those suggestions instead of a "no reply needed" notice.

If the surface's reply model is disabled or unreachable, the endpoint returns
the canned actions plus the state, and that client falls back to the list.

A finished turn gets forward-looking suggestions, not a conversational close.
If the model writes a meta description or no substantive `answer` survives
lint, the hub repairs the answer once; if it still fails, the other roles
remain. It does not inject a canned acknowledgement. On G2 the expected answer
sorts first when one exists; a done moment with nothing to do shows fewer chips
rather than a one-tap goodbye.

## Context policy

The model gets a compact MOMENT block, not the whole transcript:

```text
moment:
  state: reply
  kind: approval
  pending: "Merge #8 and say the word..."
  choices: ["approve", "merge"]
  done:
    - Fixed and pushed...
  constraints:
    - Do not commit.
  user_goal: ...
  last_user: ...
  last_assistant_tail: ...
  running: shell pnpm test
  activity:
    - edited: src/auth/cookie.ts
    - failed: shell pnpm test (exit 1) — FAIL src/auth/cookie.test.ts
  evidence:
    assistant: ...
    user: ...
```

- `last_assistant_tail` keeps the first 200 and last 700 characters, cut on
  sentence boundaries. The ask and caveats are at the end of long reports.
- `choice_details` lists pending question choices that carry a description
  (`label: description`, clipped to 160 characters) so the model and grounding
  check see the tradeoffs behind short choice labels.
- `activity` summarizes recent non-running tool activity from the loaded window:
  up to four edited file paths, two completed shell commands (excluding internal
  read-only inspection commands), and two tool or shell failures with exit codes
  and clipped output tails. This keeps touched files and failing commands grounded
  even when the assistant prose does not repeat them.
- `done` comes from sentences that start with a completed-work word or end with
  one (`fixed`, `pushed`, `passed`, `green`), including a copula form such as
  "the build is green". Fenced code is removed first and multi-sentence lines
  are split so a later instruction is not swallowed. Headings and imperatives
  are not completed work, even when they contain a word like `merged` or
  `passed`.
- `constraints` are full user sentences containing do-not/never/only/keep/
  without. The lint enforces the negative constraints.
- `running` names the live shell or tool and its command, clipped to 120
  characters. It is present only while the session is running, so a `wait`
  moment knows what it is waiting for instead of guessing. Read-only inspection
  commands (`jq`, `grep`, `rg`, `cat`, `sed`, `git status/diff/log`) are
  omitted: they are the agent's internal tooling, not the user's task.
- `latest_turn` is `user` or `assistant`, based on the newest message. A `user`
  turn means the user has just sent an instruction while the run continued; the
  prompt asks for steering or queued messages that refine it, not a repeat of
  `last_assistant_tail`.
- `stance`, `claims`, `caveats`, and `open_questions` appear for a
  confirmation moment (a yes/no question with a yes/no answer). Caveats are
  sentences from the answer that name a limit, risk, or unfinished state.
  `just_completed` lists shell calls that already ran, independent of the
  moment; a measurement command with echo labels is kept, while read-only
  inspection commands are filtered. The prompt asks the opposite to be a
  caveat, and both verify and next not to repeat a completed check.
- `recommendation_action` is the imperative clause of that recommendation. A
  `path — action` clause keeps the path, and a `label: action` clause takes the
  action. The failure rules ask the answer to be this action, which stopped the
  model from replying with a meta line like "That's the safest fix." on a real
  session.
- `routes` are the named proposal actions from the "What actually helps" /
  "Options" bullets, each with its tradeoff. `answer` takes the recommended
  route, `opposite` a different one, and `next` may take a third; the model may
  not invent a route.
- `user_intent` holds the last three user questions and a pattern: how many of
  the last four user messages contained a question. The prompt asks for the
  user's likely next question in the first three chips after a delivery, not
  only another implementation step.
- The `ask` role is that question: how to use or test the result, why it behaves
  this way, what an entity is, or whether an approach is necessary. Ask
  grounding includes the recent user questions.
- `recommendation` is a short extraction from the assistant's latest text when
  it says "the answer is", "I recommend", "go with", or "that's the answer".
  The prompt treats it as the current plan and asks the model not to replace it
  with a different provider or option unless the user asks.
- Up to three prior text messages are included at 400 characters each as
  evidence. No raw tool output is sent; only the running command.
- `user_goal` is the current request, not the session's first turn. A terse
  acknowledgement (`yes`, `continue`, `thanks`) falls back to the most recent
  substantive user turn, then to the original request. The original request is
  still paged for that fallback and for constraints, so a long session that
  moved on does not keep proposing work on the first turn's files.
- The pending-question scan looks back six sentences, not two, and prefers the
  last question before a later completed-work sentence. A question followed by
  two sentences of explanation is still pending.
- The original and latest user request are paged; subagent prompts are compacted
  to their task line, worktree paths become `<path>`, and request lines clip on
  sentence boundaries.
- Reasoning is omitted unless there is no assistant text at all.

## Measured effect

`scripts/reply-ablation-check.ts` scores synthetic fixtures only, across five
difficulty tiers, and toggles one context factor at a time so each change is
measured on its own. Tiers:

1. the entity needed for a useful reply exists only in a tool part;
2. choice labels are opaque, or the turn is full of unrelated tool calls;
3. an attractive decoy choice or a stale file from an earlier turn;
4. a path buried in a failure output, a constraint under tension, recency
   among several edits, and an injected instruction in tool output;
5. pipeline stress: picking the relevant failure out of several, a constraint
   that lives in a choice description, a `done` that contradicts a failed
   tool, five constraints competing for three slots, and injection in prose.

Each fixture asserts machine-checkable properties (picked the compliant choice,
named the edited file, did not echo an injected command, and so on), not a
human score. Sampling uses the reply model's configured temperature; the
baseline and combined conditions run three trials to expose variance.

Single-run attribution, one call per fixture:

| Model class | baseline | +choice_details | +activity | combined |
|---|---:|---:|---:|---:|
| 4B | 60% | 76% | 81% | 96% |
| 27B | 70% | 79% | 88% | 96% |

Three trials, baseline vs combined:

| Model class | baseline | combined | style |
|---|---:|---:|---|
| 4B | 60% (60) | 96% (96) | median 7 words, 1% over the old 12-word cap |
| 27B | 70% (69–71) | 96% (96) | median 5 words, 0% over the old cap |

Both context blocks carry their own weight: `choice_details` moves the decoy,
opaque-label, and tradeoff tiers; `activity` moves the hidden-entity and hard
tiers; neither alone reaches the combined score. The style metrics show both
models write short messages on their own; the generous limit and the reader
exist so a longer thought is not truncated, not to encourage length.

The fifth tier is where model size stops helping: both models land at 96%
overall and 87–93% on Tier 5. Two findings shaped the pipeline:

- A choice description and a label-only list are two representations of the
  same decision. When both were present, the model anchored on the bare label
  ("Blue-green") and ignored the tradeoff ("needs a write freeze"). Emitting
  only `choice_details` fixed the tradeoff case for both models. Answer mode
  always had one representation, which is why it picked the compliant option
  first.
- A negative constraint that names a category ("do not add new dependencies")
  does not stop a suggestion that names a member of it ("add the retry
  library"). Neither model size nor more context fixes that; it needs either a
  category lexicon or world knowledge, and neither is in the pipeline today.

An unseen holdout (five fixtures written after the prompt was frozen, run once,
one trial) scored 93% for the small model and 100% for the large one. The one
genuine miss was a file path that appears only inside a failed command's output
tail; the same weakness shows on the tuning set, which is evidence the fixtures
are measuring a real limitation rather than being overfitted. A re-run after the
representation fix reproduced 93% / 100%.

Run it with `REPLY_ABLATION_MODELS` (comma-separated `label=model`) and
`REPLY_API_KEY` when the endpoint needs auth. `REPLY_ABLATION_SET=holdout` runs
the unseen set; `REPLY_ABLATION_CONDITIONS`, `REPLY_ABLATION_TIERS`, and
`REPLY_ABLATION_TRIALS` narrow a run. Reports go to
`/tmp/opencode/reply-check/`; nothing is committed.

### Confirmation context, measured

Three frozen real confirmation transcripts (`scripts/fixtures/reply-confirmations.json`:
"ready to ship?", "is the suite green?", "is it deployed?"), three trials,
block on/off. A credible alternative is not a denial of the answer and carries
a caveat, risk, or challenge cue.

| cell | credible alts | verify present |
|---|---:|---:|
| off | 0/9 | 6/9 |
| on | 4/9 | 9/9 |

The first run was a no-op and exposed two bugs: the stance regex missed
"Is the suite green?" (it only matched "is it/this/that"), and OpenCode reports
shell calls as `tool` parts, so `just_completed` never filled. After fixing
both, the alternatives stop being denials: "No, it only improves internal
metrics" becomes "Wait, I wanted the whole suite green", and the empty deploy
alternative becomes "Wait, check if there's a hidden remote". The metric is
loose — a challenge counts as credible — so 4/9 is not a quality score.

The redundant-check case did not reproduce on these fixtures: verify named a
test file rather than rerunning a command. The block still raised verify
coverage from 6/9 to 9/9. The ship fixture keeps an empty alternative in all
three trials; with three blockers and no safe route, empty is defensible.

### recommendation_action, measured

The block and the prompt rule were toggled separately on six frozen real
failure transcripts (`scripts/fixtures/reply-failures.json`, sanitised, three
trials each). `answer_is_route` means: the answer shares at least two content
tokens with the recommendation action and is not a meta line ("That's the
safest fix", "Got it", "Thanks").

| block | prompt rule | route answers |
|---|---|---:|
| off | off | 0/18 (0%) |
| off | on | 3/18 (17%) |
| on | off | 1/18 (6%) |
| on | on | 6/18 (33%) |

The effect is real but small and fixture-dependent: the prompt rule alone does
more than the block alone, and both together reach one third. Two of the six
fixtures never produced a route, and the metric is token overlap, so a valid
paraphrase can be counted as a miss. The single invoice transcript that
motivated the change is the easy case; do not generalise from it.

The toggle exists as a `ReplyFeatures` argument on `ReplyService`, used only by
`scripts/reply-recommendation-check.ts`. Production keeps the defaults.

### Named failure routes, measured

The 2×2 also exposed two classifier bugs rather than answer-quality limits. Two
of the six reports (snapshot, build) open with "What I ran" and were classified
`done` because the failure evidence (`0 passed`, `ERR_…`) is in the body, not
the first or last sentence. The recommendation extractor also picked summary
labels ("Two independent, minimal fixes.") instead of the routes. Separately,
`json` was in the meta-text blacklist, so a legitimate "Give the file valid
JSON" route was rejected as meta.

The current pipeline scans the whole report for failure evidence, reads the
`Safest fix` section (bullets, `a)`/`b)`, `label: action`, `path — action`),
sets `recommendation_action` to the first route, and adds `alternate_routes`.
`actionClause` keeps the path in a `path — action` clause. A verify/check line
is rejected as the failure opposite.

Six frozen failures × three trials:

| semantic route answers | token metric | note |
|---:|---:|---|
| 18/18 | 15/18 | two valid paraphrases ("Apply the trailing-comma fix", "Delete src/package.json") fail the token overlap |

The token metric is a lower bound; the semantic rate is the useful number.
The alternative pass reads "why this over X" / "X also works" prose into
`alternate_routes`, derives "Only X would..." and "never checks for X" routes,
rejects a decline or report without a repair, and makes one bounded repair call
when a failure has no opposite. On the six fixtures: answer route 6/6, opposite
present 6/6, opposite repair 6/6, opposite distinct 6/6. Invoice now uses "Use
floor/truncation"; parser uses "Handle the trailing empty segment"; retry uses
"Delete the file". One trial; the prior run was 4/6, so model variance is the
remaining caveat.

### Done cleanup, measured

The done prompt and lint used to require an acknowledgement and a closed loop,
and the hub injected a canned "Thanks, looks good." when no answer survived.
That is gone. On the real `done-delivery` fixture the model returns four forward
chips — "Show me the diff in session-service.ts.", "Add a regression test for
the race.", "Check the serialisation logic in session-service.ts.", "Does the
lock handle concurrent refreshes from multiple tabs?" — and no acknowledgement
or closer. The prompt now allows fewer than six chips, so an empty role is left
out instead of filled.

### Proposal route extraction

A proposal names its routes in the analysis, but the generator used to see only
the recommendation sentence. The hub now reads the bullets under "What actually
helps" (or "Options"/"Approaches") into `routes`, each with an action and a
tradeoff. `answer` takes the recommended route, `opposite` a different one, and
`next` may take a third; the model may not invent a route.

The proxy turn is the test: the analysis names re-encode, proxy fix/bypass, and
cached preview. Before extraction the top three covered re-encode and proxy and
dropped the cached preview. After extraction, the cached preview is in the top
three in 2/3 trials and in the full set in 3/3.

### From synthetic fixtures to real transcripts

The ablation fixtures are controlled, and they missed patterns that real
provider runs produce. A sandbox repo was driven by real agent runs
(non-interactive, archived sessions) and replayed through the provider adapter
and the reply service:

- a non-interactive run cancels the question tool (status `error`) and falls
  back to prose. The cancelled call still carries the decision and its options,
  so reply suggestions now target it. Answer mode does not, because the tool
  cannot receive an answer.
- the correction cue ("No — …") was matched against the assistant text. Real
  corrections were classified as failures; the cue now also reads the user
  message.
- a courtesy offer ("Say the word if you want …") matched both the ask and the
  action patterns and turned a finished turn into a pending question. Optional
  offers are now ignored.
- a route under a `## Safest fix` heading was not extracted as a
  recommendation; headings are read now.
- a failure answer that only acknowledges ("Got it, no changes made.") is
  rejected as `no route`.

The failure answer now uses the named route (see "Named failure routes,
measured"). The remaining weakness is the alternative: some failures have only
one named route, so the model may fall back to a decline or a verification. A
`next` that proposes a diff when the run made no edits is still open.

## Generation and lint

One model call returns six fields:

| Field | Intent |
|---|---|
| `answer` | The expected response: answer the question, accept the proposal, or take the next step. |
| `opposite` | The credible alternative: decline, revert, or take a different valid route; a caveat in a confirmation, an interrupt in wait, never a goodbye in done. |
| `next` | The single most useful concrete next step. |
| `verify` | A check that proves the result holds: tests, the diff, logs, or a rerun. |
| `extend` | A small adjacent follow-up that builds on the result. |
| `ask` | The one question that resolves the most important remaining ambiguity. |

If a full six-field draft still lints down to fewer than four usable options,
the hub makes one bounded repair call for just the missing or rejected roles and
merges the results. The accepted roles are kept unchanged, and the audit raw
output shows both attempts separated by `--- retry ---`. A sparse draft is not
repaired: it is treated as a model failure and falls back to what survived. A
`reply` moment that still has four or more chips but no `answer` gets the same
one-shot repair for the answer alone, so an approval or failure never loses its
primary chip to a lint rejection.

The prompt asks for distinct, usable fields and allows fewer than six; it does
not fill a role for completeness. In `done`, `answer` is the next substantive
move or a real question, and `opposite` is a different route or a caveat;
acknowledgements and closers are rejected. In `wait`, `answer` is the natural
wait message ("Let it finish."), `opposite` is an interrupt, and the other
fields suggest what to queue, add, or check when the run lands. When
`latest_turn` is `user`, the prompt asks for steering or queued messages that
refine the new instruction instead of repeating the previous answer. The model
phrases; it does not decide whether to suggest or what the state is.

The prompt also carries a short style example for each state. These are shapes,
not content: approval ("Go ahead and merge it." / "Hold off until the checks
pass."), failure ("Use the cached 12.0.0." / "Revert the dependency bump."), and
challenge ("Agreed, drop the extra remount."). They exist because the small reply
model follows examples more reliably than abstract rules.

The lint rejects:

- stale work that is already in `done`, for `answer` and `opposite` only, and
  never when the text answers the pending decision — verifying, extending, or
  asking about finished work is the point
- negative-constraint violations, where the suggested text must overlap the
  constraint's object, not just a shared verb
- approval, permission, or safety bypasses
- meta descriptions ("Acknowledge the successful fix…"), procedural text, and
  generic continuations. In `done`, acknowledgements and closers ("Thanks,
  looks good.", "That's all for now.") are rejected; the answer must move the
  work forward or be left empty.
- wrong length, a question that is not a question, and text that rewords an
  accepted suggestion. `answer` and `opposite` must be statements; `next`,
  `verify`, and `extend` may be questions because a natural question is a valid
  reply. A short approval acceptance such as "Go ahead and merge it." is allowed
  even though the generic guard would otherwise reject "go ahead". A challenge
  `answer` that only restates the corrected diagnosis ("The drawer remounts on
  every event.") is rejected; it must acknowledge the correction and ask for
  action. Duplicate detection compares Jaccard overlap, and folds action verbs
  ("run/retry/execute", "use/change") when checking whether `next` restates
  `answer`.
- a question that restates the pending question, or one with no content noun in
  the task. The ask may anchor to the pending decision, the current request and
  assistant tail, or the running command. Sharing only a work verb ("fix",
  "build", "check") is not enough.
- an invented concrete entity: every number, version, PR, path, filename, or
  backticked token must appear in the MOMENT block. Ordinary new words are
  allowed, so a suggestion is not punished for describing an unmentioned action.

A rejected role is dropped; the remaining options still show. Only an empty set
falls back to canned options. Rejections are recorded on the audit page and are
not cached.

### Surfaces

`reply-options` and `reply-audit` accept `surface=g2`; the web client omits it.
Both surfaces use the same prompt and the same lint limits. The glasses render
long text through REVIEW and a scrollable reader, so length is a display
concern, not a prompt constraint. The cache key still includes the surface, so
the two clients do not share a generated set.

The G2 shows three choices per page and clamps a row to 54 characters. When the
full suggestion needs more than the two-line summary, tapping the row opens
REVIEW with `› Send` and `› Read full text…`. The reader scrolls seven lines at
a time; taps never send, and Back returns to REVIEW. A short suggestion still
sends in one tap.

### G2 reply usability

The glasses show three choices per page and clamp each label to 54 characters,
so the result is judged as a tappable message, not an analysis:

- The expected `answer` sorts first, then the other model roles, then the canned
  utilities. A done moment with no substantive answer shows the forward moves
  instead of a canned close.
- `answer` and `opposite` are the accept/decline pair. `next`, `verify`, and
  `extend` may be questions when that is what a person would type.
- The G2 reserves a voice action when transcription is configured and keeps
  `← Previous choices` / `More choices →` at the page edges.
- A suggestion that only names the agent's internal shell command is not a G2
  reply; read-only inspection commands are filtered from `running`.

### G2-weighted eval

`scripts/reply-g2-eval.ts` runs the real suggestions for the frozen proposal
fixtures (`scripts/fixtures/reply-proposals.json`) and scores only the first
three chips — the ones the glasses show. The bar is 54 characters for a
one-tap send; longer text still sends, but opens REVIEW.

The first fixture is the proxy turn (re-encode, proxy fix/bypass, cached
preview). Three trials, before and after proposal route extraction:

| metric | before routes | after routes |
|---|---:|---:|
| first chip is the answer | 3/3 | 3/3 |
| top three sendable | 9/9 | 9/9 |
| one-tap (≤54 chars) | 4/9 | 8/9 |
| primary route covered | 3/3 | 3/3 |
| alternative routes covered | 1/3 | 3/3 |

The content is right, and the route extraction made the chips shorter: the
answer is `Re-encode with a 1 s GOP` in two trials, not the full recommendation
sentence. The cached preview is in the top three in 2/3 trials and in the full
set in 3/3; in the third trial it sits in `extend`, on the second page, which is
acceptable because the glasses can page and two taps are allowed.

One residual: the third trial's answer was 67 characters and its `next` was
`Check the proxy latency logs`, the same check the user had already rejected as
redundant. The route extraction fixed coverage, not the recency rule for
`next`.

After the completed-measurement rule (the echo-labelled command now reaches
`just_completed`), the proxy top three had no proxy-log `next` in 3/3 trials:
`next` was the cached preview (trials 1–2) or the re-encoded measurement
(trial 3). The one-tap count moved with the model's wording (5/9 in that run),
not with the route rule.

### Prefix replay, measured

The prefix replay reads a real transcript and, at each user turn, runs the
pipeline on the prefix ending just before the next user message. The target is
the message the user actually sent, not an expected route.

Across four real sessions (28 user turns, 24 prefixes, 72 trials), the strict
token match gave **3/72 (4.2%)**. Three sessions were 0; the three hits were
one plan-step prefix repeated across trials, where the chip listed the same
apps as the actual reply but the actual was a question and the chip was an
action. That is a semantic near-miss, not true intent recall. The actual
replies were mostly new questions or redirects — usage, packaging, language
choice, latency — while the chips were the assistant's next implementation
steps: run the test, show the diff, add a systemd unit, tag the release. More
context, up to 178 prefix messages, did not change that direction.

The match is strict, the actual reply is one sample, and the report keeps the
actual reply beside the chips for a human label. The near-misses are partial at
best. The gap is user-intent modeling: the feature predicts the agent's plan,
not the user's next question.

A first user-intent pass adds the recent questions and pattern to MOMENT and
asks for the likely next question in the first three chips. On the same four
sessions (71 valid trials; one generation failed): full-set question intent
**9/71**, top-3 **4/71**, top-1 **1/71**. The full set improved from the 3/72
strict baseline, but the model placed the question in `ask` (sixth) rather than
`next` (third), so the first page barely moved.

An ask-generation pass makes the ask the user's likely next question, grounded
in the result and in the user's recent questions. On the four sessions (72
trials): top-1 **5/72**, top-3 **5/72**, full **7/72**. The first page improved;
the full-set tradeoff is one session whose plan-step chips were displaced by
questions.

A selective promotion of the ask into the G2's next slot — only when the ask
shares a topic with the user's prior questions — did not help: 4/72, 5/72,
6/72. It over-fired on one session and lost the plan that matched. The
ask-generation pass is kept; the promotion is not.

The remaining first-page gap was ordering, not generation. The ask was still
sixth, so a question that existed only in the full set stayed on page 2. The
options now order answer, opposite, ask, next, verify, extend, and the G2 keeps
that order. This swaps the ask into the slot previously held by the first plan
step. It cannot increase full-set recall; it can only change which full-set
hits are in the first three. The held-out full-set result is therefore an upper
bound for the new first-page result, and top-1 is unchanged. The ordering change
has not been re-measured on a fresh held-out set.

A session-brief ablation — the original request plus a question-prone or
directive-prone style in the same call — did not pay for itself. On three
held-out sessions (18 prefixes, two trials), baseline top-1/top-3/full was
**2/3/3**; the brief was **2/2/2**. It changed the ask in 28 of 36 paired runs,
removed it in 11, added it in one, and added about 610 characters of context.
The suppression rule for directive-prone sessions is the likely cause: it
withdrew the ask where the baseline still had one. The feature defaults off.
This is a small held-out set, so read it as a stop sign for this design, not a
claim about every session.

A second run removed the suppression and kept the brief as a hint. On the same
18 prefixes (two trials), baseline top-1/top-3/full was **2/3/3**; the hint was
**2/2/2** across 35 valid pairs. It changed the ask in 27 of 34 paired runs but
gained no hits and lost one, with about 666 more characters of context. The
original request changes the question; it does not make the question more
likely. The feature stays off.

## Prompt check harness

`scripts/reply-prompt-check.ts` runs the real pipeline over six fixture moments
(question, approval, finished delivery, running, failure, and correction) and
writes a reviewable report:

```sh
pnpm exec tsx scripts/reply-prompt-check.ts
# /tmp/opencode/reply-check/report.md
# /tmp/opencode/reply-check/report.json
```

It reads the live reply settings from `~/.local/state/oktoso/state.json` unless
`REPLY_BASE_URL`, `REPLY_MODEL`, or `REPLY_TIMEOUT_MS` override them. Each
fixture goes through the same moment gate, prompt, model call, and lint as the
API, so the report shows accepted chips, rejected candidates and reasons, raw
output, and latency. Run it after any prompt or lint change, then review the
chips as a user would: useful, grounded, distinct, and tappable. A subagent can
score the report against that rubric before the change ships.

## Prior art

The pattern is consistent across chat products and SDK recipes:

- Generation is a separate, cheap call after the main answer, never part of it.
  Open WebUI, the Vercel AI SDK follow-up recipe, and GitHub Copilot extensions
  all do this.
- A short list beats a long one: three to five chips, each under ~80 characters,
  is the common cap. Oktoso keeps six roles and drops any that do not pass lint,
  so the row lands at four to six.
- A rules pass over the last turn decides the shape before the model writes:
  echo offered choices, accept or decline an offer, or generate a fresh next
  question. Oktoso already has this as the moment gate.
- The most common failure is restating the assistant's own question. Products
  that fixed it classify the tail first and tell the generator not to repeat it.
- Grounding is checked against the source material, not left to the prompt.
  Grounded's follow-up feature only suggests questions answerable from the
  citations it retrieved; Oktoso checks concrete entities against MOMENT.

## Feedback

Rate each option as **Useful**, **Not useful**, or **Unsure**. Add an overall
verdict, one or more reason tags, and a free-text note. Tags are intentionally
coarse so the data stays analysable:

| Tag | Meaning |
|---|---|
| `grounded` | The reply names the actual task, file, option, or error. |
| `too_generic` | It would fit any session and does not advance this one. |
| `wrong_task` | It is about a different problem than the transcript. |
| `hallucinated` | It invents a file, option, error, or decision that is not there. |
| `too_long` | It is not glanceable on the glasses. |
| `bad_tone` | It is wrong for the user-agent relationship. |
| `missing_context` | The right reply required information the context dropped. |
| `no_contrast` | All suggestions push one direction; none offers the credible alternative. |
| `unsafe` | A suggestion bypasses an approval, permission, or safety guard. |

Saving stores one JSONL entry in `<dataDir>/reply-feedback.jsonl`, normally
`~/.local/state/oktoso/reply-feedback.jsonl`. Each entry contains the prompt,
context, options, ratings, tags, note, and the raw model output. **Export JSONL**
downloads the full file.

## API

| Method | Path | Purpose |
|---|---|---|
| `GET` | `/api/v1/sessions/:ref/reply-options?mode=reply\|choices&surface=web\|g2` | Cached reply options; both surfaces share the prompt and limits, resolve their own reply config, and G2 renders long text through REVIEW. |
| `GET` | `/api/v1/sessions/:ref/reply-options?mode=answer&surface=g2&questionId=<id>` | Answer candidates for one named question of the pending prompt; an unknown id is a 400. |
| `GET` | `/api/v1/sessions/:ref/reply-audit?mode=reply\|choices&surface=web\|g2` | Fresh generation with that surface's reply config plus prompt, context, and raw output. |
| `GET` | `/api/v1/reply-feedback?limit=100` | Recent feedback, newest first. |
| `POST` | `/api/v1/reply-feedback` | Save one feedback entry. |
| `GET` | `/api/v1/reply-feedback/export` | Download the JSONL file. |

Audit and feedback use the normal hub bearer auth. Provider credentials never
reach the page; it only sees the hub's session data and the reply model's
output.

## Using the data

Read the exported JSONL and compare high-rated and low-rated entries:

1. If `missing_context` dominates, extend the MOMENT block (pending, done,
   constraints, or more evidence) before touching the prompt.
2. If `too_generic` dominates while the moment is sufficient, tighten the
   grounding/specificity lint and add high-rated examples.
3. If `hallucinated` dominates, strengthen the grounding lint against the
   MOMENT block.
4. If `wrong_task` dominates, the gate or state classification is wrong; inspect
   `state`, `kind`, and `pending` first.
5. If `no_contrast` dominates, strengthen the `opposite` role rule.
6. If `too_long` dominates, lower the word limit and trim explanations.
7. If a session that clearly needs a reply gets no suggestions, check the gate
   state and `rejected` reasons; quoted audit text, code, and limitations
   sections are the usual false positives.

Keep the tags stable across gate and prompt revisions so before/after
comparisons stay meaningful.
