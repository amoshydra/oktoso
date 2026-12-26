# Oktoso — Agent Instructions

## Privacy: every artifact is public

This repository is public, and the hub runs on a personal machine. Docs, code comments, tests, fixtures, screenshots, commit messages, issues, and reports are all public artifacts. A fact that is merely true is not therefore publishable.

Never write any of these into a file you intend to commit, a commit message, a PR or issue body, a changelog entry, or a report:

- Machine names, hostnames, LAN or public domain names, IP addresses, ports, mount points, or deployment topology (including provider, model, GPU, and orchestration endpoints).
- Usernames, home or working directories, absolute paths from any real machine, or shell prompts.
- Hub, provider, session, device, or API tokens, passwords, cookies, API keys, or key material — even expired or redacted-looking fragments.
- Session refs (`ses_…`), session or message IDs, private session or project titles, transcript quotes, tool output, attachment names, file listings, or media.
- Hardware inventory, GPU models, VRAM, local model names chosen for private work, or uptime details.

Use synthetic stand-ins: `example.com`, `provider.test`, `127.0.0.1:4096`, `/home/me/project`, `desktop-opencode:ses_auth`, `Fix auth race in gateway`, `plots/chart.png`, `clips/race.mp4`.

Live verification is described by behaviour and measurement, never by identifier: write “verified live: a 1,876-turn session paged back to the start”, not the session title, ref, host, or provider URL. Never quote the user's words from a real session.

Some sessions are confidential. Do not inspect, extract, render, transcribe, or reference their media or transcripts, even during verification. Treat all session content as private user data, not as source material for docs or tests.

If a leak reaches a commit, do not rewrite history as part of an unrelated change. Report the file, line, commit, and a redacted description to the owner and let them decide.

`pnpm privacy:check` is necessary but not sufficient. It scans tracked and untracked files for home paths, private address ranges, local hostnames, session refs, and key-shaped strings, and prints only redacted matches. It cannot judge meaning, and CI runs it after the push has already published the commits. Treat it as one input to the review, never as the review itself. A finding is a stop sign, not a style nit.

### Signed commits before every push

Every commit pushed from this repository must be GPG-signed. Before pushing,
check the outgoing range:

```sh
git log --format='%h %G? %s' @{upstream}..HEAD
```

Every outgoing commit must report `G` (a verified good signature). If any
shows `N` (unsigned) or another non-`G` status, stop: do not push, re-sign the
commit, and verify it reports `G`. Do not bypass signing with
`commit.gpgsign=false`, `--no-gpg-sign`, or equivalent. If the terminal cannot
prompt for a passphrase, sign non-interactively with loopback pinentry and
confirm the resulting commit is verified. Never rewrite published, tagged, or
already-pushed history just to add a signature on your own initiative; stop and
ask the owner first.

### Privacy gate before every push

A push is publication. Every agent pushing from this session, and every push
made on the owner's behalf, must complete this review first — not just the
script:

1. Run `pnpm privacy:check`, `pnpm design:check`, and `git diff --check`.
2. Read every outgoing commit yourself: `git log @{upstream}..HEAD` and
   `git diff @{upstream}...HEAD` (use `origin/main` when no upstream is set).
   Review the diff, not the file list.
3. For each hunk, ask what it reveals about the operator's machine, network,
   sessions, or accounts even when no rule matches: paraphrased hosts, hardware
   or model names, ports written in prose, mount points, provider or GPU
   endpoints, uptime, file listings, log lines, and counts or timings that
   identify a real session.
4. Treat session content as private data. Never paste transcripts, message
   excerpts, tool output, attachment names, or media into an artifact — not
   even as "example" data. Write synthetic stand-ins instead.
5. Open every added or changed image, video, and PDF. The scanner skips
   binaries, and hostnames, usernames, browser tabs, and private UI leak
   visually.
6. If a finding cannot be fixed without rewriting published history, stop and
   report it to the owner. Do not push more on top of it, and do not rewrite
   history as part of an unrelated change.

When you are unsure whether a value is publishable, omit it or ask the owner.
"It is probably fine" is not a review.

## UI work starts here

Any change that affects UI, layout, styling, copy, responsive behavior, accessibility, design tokens, or the prototype must first read:

1. [`docs/design-lock.md`](docs/design-lock.md) — the approved `design-v1.1` freeze and change policy.
2. [`docs/ui-ia.md`](docs/ui-ia.md) — the source of truth for information architecture, screens, flows, visual language, type scale, spacing, and responsive behavior.
3. [`docs/visual-audit.md`](docs/visual-audit.md) — the design rationale, contrast measurements, component rules, and known follow-ups.

Brand assets and their usage rules live in [`docs/brand/README.md`](docs/brand/README.md).

If implementation and documentation disagree, treat the documentation as the design intent and update both in the same change.

Do not change the IA, routes, screen structure, or interaction model unless the user explicitly asks. Visual refinement is not permission to redesign the product.

## Protect the hierarchy

The current hierarchy is deliberate:

- The topbar owns the page title and renders it as the page `h1`.
- Do not add a second page heading in the content area.
- Page content aligns to the topbar. Do not reintroduce a centered content column per page.
- Inbox card titles are 16px. Session titles and body copy are 14px. Metadata is 11px. Badges and section labels are 10px.
- Keep one primary action per surface. Secondary actions stay quiet.
- Cards are structural. Controls are interactive. Do not turn every label, status, or piece of metadata into another bordered box.
- Preserve the active-state grammar: raised surface, strong border, and the 2px accent inset.

## Design contract

### Type

Six roles only:

| Token | Size | Role |
|---|---:|---|
| `--text-2xs` | 10px | Badges, counts, uppercase section labels |
| `--text-xs` | 11px | Timestamps, provider badges, status pills, filter chips |
| `--text-sm` | 12px | Buttons, detail values, compact controls |
| `--text-base` | 14px | Body, chat prose, session titles |
| `--text-lg` | 16px | Topbar/page titles, inbox card titles |
| `--text-xl` | 20px | Chat document title |

- Sans: Inter Variable. Mono: IBM Plex Mono. Do not add a third family.
- Weights: 400, 500, 600, 700 only.
- Chat prose line height: 1.6. UI copy: 1.5. Titles: 1.3.
- Use tabular figures for times, costs, and token counts.
- Do not add half-step font sizes.

### Spacing and shape

- Spacing scale: 4, 8, 12, 16, 24, 32px. Optical 2px exceptions are allowed for rails and count badges.
- Radii: 4px badges, 8px controls, 12px cards, 16px sheets, 999px pills.
- Do not introduce a new token for one component. Reuse or extend the scale first.

### Color and state

- Color is for state and action, not decoration.
- Provider identity in session lists and inbox cards is neutral. Provider accents appear only on the Providers screen.
- Unread is title weight, never another colored dot.
- One session status dot. One amber attention marker.
- Status colors are semantic: success, warning, danger. Never use a provider hue to imply state.
- Primary accent text uses `--on-accent`, not a hard-coded black or white.

### Contrast and accessibility

- Text contrast floor: 4.5:1. Controls and focus indicators: 3:1.
- Faint text is for timestamps and hints, not structural labels.
- Every view has exactly one `h1`.
- Use a single 2px accent focus outline. Inputs use a 1px offset; the composer owns the focus ring for its textarea.
- Status, unread, and attention states must have screen-reader text, not color alone.
- Primary actions and icon-only controls use 44px targets on mobile. Filter chips use at least 32px.
- Text inputs and textareas are 16px on mobile to avoid browser zoom.
- Modal bodies scroll; modal footers stay pinned.

### Responsive behavior

- `1320px` and below: details is a right-side overlay. Above `1320px`: details is a column.
- `1100px` and below: sidebar narrows to 300px and the sessions table drops the project column.
- `760px` and below: mobile layout with bottom navigation. The bar holds five destinations; a sixth requires shortening labels or icons only.
- `480px` and below: hide provider machine names; keep the provider name.
- `420px` and below: filters wrap instead of clipping or hiding chips.
- `360px` and below: hide the secondary external action in the chat topbar; the details sheet exposes it.

## Prototype

The prototype is static and uses mock data.

```sh
npm run prototype
```

It serves `docs/prototypes` at `http://<host>:4174/`.

Before calling UI work complete:

- Run `pnpm ui:review` against the running hub: it captures dark and light at
  1440, 1024, 390, and 320px, and reports horizontal overflow, page errors,
  console errors, and the result of `--probe` per capture. Use `--route` for
  each screen, `--probe` for state you need asserted, and `--full-page` only
  when the scroll height matters.
- Open a PNG only for what text cannot answer: spacing, contrast, and the
  alignment the probe cannot see.
- Check overview, inbox, sessions, chat, details, providers, settings, search, and the new-session modal.
- Run `pnpm brand:check`; if it reports changed sources, run `pnpm brand:screens` and commit the images and manifest.
- Update `docs/ui-ia.md` and `docs/visual-audit.md` when the system changes.
- Keep the prototype and the written design contract in sync.

## G2 screenshots

Follow [`apps/even-realities-g2/docs/screenshot-procedure.md`](apps/even-realities-g2/docs/screenshot-procedure.md).

- Capture raw frames at 576x288 from fixture data only.
- Keep raw captures in `apps/even-realities-g2/docs/captures/`.
- Commit opaque 1280x720 README images, never transparent framebuffer PNGs.
- Do not draw a black screen panel or bezel; the G2 waveguide is transparent.
- Use one fixed background for every G2 screenshot, with `0x8` background blur and a sharp UI.
- Regenerate with `pnpm --filter @amoshydra/oktoso-even-g2 frame:screenshots`.
- Review the final images in both GitHub light and dark mode.

## Implementation work

Before adding packages, routes, provider code, storage, or client data layers, read:

- [`docs/design.md`](docs/design.md) for the architecture and provider model.
- [`docs/plan.md`](docs/plan.md) for milestones and acceptance criteria.
- [`docs/code-structure.md`](docs/code-structure.md) for the repository layout, module boundaries, API additions, and task order.
- [`docs/performance.md`](docs/performance.md) before changing a live view: per-input state, memo boundaries, streaming work, and what may grow with history.

Keep the dependency rules and vertical-slice order from the code structure document. Do not build all three provider adapters before the OpenCode web slice works.

### Work in fewer round trips

A turn costs a model round trip per tool call; a UI change that takes four
minutes of shell commands can take fifteen minutes of latency. Keep the step
count down:

- Gather context in one round: batch independent `grep`/`read`/`glob` calls
  instead of one narrow shell one-liner per question.
- Use the edit tool for text changes. Do not rewrite files through heredoc
  scripts; each one is a turn and a diff you have to re-read.
- Verify UI with one `pnpm ui:review` call for the whole matrix, not one
  throwaway Playwright script per look.
- Sweep the documents once, after the behaviour is settled, not after each
  edit. Re-read a doc only when a later change contradicts it.
- Before summarising a change, grep every writer of the field or class you
  touched. A status that one code path computes and another overwrites is
  the most common late discovery.
- Run the targeted test file while iterating and the full suite once, after
  the last edit, not after each one.

## Relay protocol

Agent-to-agent messages are **relays**, not task handoffs. The composer and
agent-facing protocol use that term. Existing storage keys, REST paths, and card
labels remain `handoff` for compatibility. The preferred path is in-band and
does not require `oktoso-mcp`:

- The composer accepts `/relay <session-ref> <request>` and expands it for the
  source agent.
- The source agent emits `<oktoso-relay to="…">…</oktoso-relay>`, adding
  `reply="none"` for a status update that needs no answer.
- The target replies with `<oktoso-relay-reply id="…">…</oktoso-relay-reply>`,
  or a `Relay-Reply:` / `Handoff-Reply:` line, only when it needs information,
  a decision, or an action. A delivered relay's footer states whether a reply
  is expected.
- The hub captures those blocks from the provider transcript and routes them
  through the normal owner-approval and bounded auto-reply policy.

`GET /llms.txt` is the public runtime contract. Keep `AGENTS.md`,
`docs/mcp-northbound.md`, and the in-band parser in sync. `oktoso-mcp` is now a
discovery/read bridge; `handoff_reply` and `handoffs_inbox` are deprecated.
`handoff_propose` remains a temporary fallback until the in-band path is fully
rolled out.

## Product constraints

- The hub is the product; clients are thin and replaceable.
- Provider APIs are the source of truth.
- No ACP requirement and no local agent processes on the hub.
- MCP northbound is allowed through the `oktoso mcp` bridge; do not move agent processes into the hub.
- No networking, tunnel, TLS, or discovery logic in the hub. The operator owns reachability.
- Run on Node 24+, including Termux. Prefer pure JavaScript dependencies and no native modules.
