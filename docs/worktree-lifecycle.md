# Worktree lifecycle and session workspaces

Status: **Phase 1 shipped** (workspace state, banner, and Move dialog) and
**Phase 2 shipped** (hub-owned archive, preflight, restore, and unarchive).
**Phase 3 is deliberately deferred.** Live-worktree removal, branch/commit
restore, relink, preserved reuse, and the sweep are out of scope; worktree
removal is operator-owned. See [Operator workflow](#operator-workflow) and
[Deferred Phase 3](#deferred-phase-3).

Prototype: [`prototypes/worktree-lifecycle.html`](prototypes/worktree-lifecycle.html)
(the Phase 1 missing-workspace state).

A session can outlive the checkout it ran in. The hub keeps the transcript, but
the provider's working directory may be gone. This document records how other
agents handle that moment and defines the lifecycle and UX Oktoso should ship.

## Problem

A worktree is temporary; a session is not. Removing a worktree used to leave
every session that referenced it pointing at a missing directory. The transcript
still loaded through the hub, but the provider refused to run the session, and
the app gave no explanation or recovery path.

Phase 1 now reports the missing checkout, keeps the transcript readable, and
offers a Move dialog. The remaining lifecycle work is what a session becomes
when its checkout is completed, archived, or reused, and how cleanup is
reviewed across workspaces.

## What other agents do

| Tool | Completed or removed worktree | Lesson |
| --- | --- | --- |
| Claude Code | Clean, unnamed session worktrees are removed on exit. Named or dirty worktrees prompt to keep or remove. The worktree is locked while an agent runs. Non-interactive runs are never auto-cleaned. | Prompt at the boundary. Never lose commits or untracked files silently. |
| Cursor | `/delete-worktree` removes a checkout; a periodic cap cleans the oldest. Chat archive and folder deletion are separate, and archiving an agent deleting its worktree immediately is a reported complaint. | Session archive and disk cleanup must be separate actions. |
| Conductor | One workspace per task, then diff, PR, merge, and an explicit **Archive workspace**. Archiving preserves git state, including uncommitted files. | "Archive after merge" is the happy path. |
| Command Code | Leaving a worktree is an explicit `keep` or `remove`. Removal refuses the current or dirty worktree and needs an explicit discard flag. Transcripts stay keyed to their directory. | Fail closed. Keep vs remove is a user choice. |
| Codex | Managed worktrees are capped and snapshotted before cleanup; CLI cleanup is manual. Users ask to archive a session while keeping the worktree for reuse. | Completion is not disposal. Keep a restore handle. |
| VS Code / Copilot | Cleanup commits changes, keeps branches and session history, and schedules folder removal. An archived session opens read-only with a Restore action that recreates the worktree from the persisted branch. | Read-only archive plus Restore is the clearest model. |
| OpenCode V2 (the provider) | A missing directory produces "Session location unavailable" and only offers a move. An open issue asks for automatic relinking to the project worktree. | The provider dead-ends. The hub can do better. |
| Happy / Goodboy | Archive removes the checkout but keeps branches and PR state. Restore recreates worktrees for open PRs; when it cannot, it explains why and leaves a Reopen action. | Restore can fail. Say why and keep the record. |

Sources are listed at the end.

## Principles

1. **Archive is not delete.** The transcript is independent of the checkout.
2. **Separate the two lifecycles.** A session can be archived while its branch
   still exists. A branch can be deleted while the transcript stays.
3. **Preflight every removal.** Show merge state, dirty and untracked files,
   unpushed commits, locks, and every session in the worktree.
4. **Do not auto-remove work that has sessions.** Suggest cleanup; never sweep
   unmerged or dirty worktrees.
5. **A missing workspace is recoverable state, not a provider error.** Keep the
   transcript readable and offer a way forward.
6. **Preserve restore metadata.** Branch, head commit, PR, and last directory
   belong to the session record, not the folder.

## State model

Keep the provider's `running` / `idle` / `error` / `offline` status. Add a
derived workspace state beside it:

| State | Meaning | Chat | Send |
| --- | --- | --- | --- |
| `attached` | Directory exists and resolves through the provider. | Normal | Allowed |
| `merged` | Branch is merged, checkout still attached. | Normal plus a quiet "Ready to archive" suggestion | Allowed |
| `archived` | Checkout intentionally removed; transcript kept. | Read-only banner with Restore | Blocked until restored |
| `missing` | Directory disappeared without Oktoso removing it. | Read-only banner with Move and Recreate | Blocked until resolved |
| `moved` | The checkout moved; a registered worktree exists at a new path. | Banner with Relink | Blocked until relinked |

`merged` is derived from the base branch, not stored. `archived` stores
`archivedAt`, `lastDirectory`, `branch`, `headCommit`, and `pullRequest` when
known. `missing` and `moved` are detected on read. `attached` is the only state
that allows a new turn.

## Flows

### 1. Completion and archive

Triggered from a session card when its branch is merged and the session is idle,
or from the workspace list.

1. The card shows a quiet `Ready to archive` suggestion. Nothing is removed
   automatically.
2. Opening it preflights the checkout:
   - branch and merge state;
   - dirty and untracked file count;
   - commits not on the base branch;
   - running sessions;
   - other sessions bound to the same checkout;
   - worktree lock.
3. The user chooses:
   - **Archive workspace** (default): remove the checkout, keep the branch and
     every transcript.
   - **Remove and delete merged branch**: explicit, only when nothing else uses
     the branch.
   - **Keep for later**: no change.
4. A running session blocks removal. Offer Stop and archive instead.
5. Dirty files or unpushed commits require an explicit "discard changes" choice.
   Never pass force by default.
6. After removal, sessions become `archived`: no unread mark, no row attention,
   still searchable and exportable. The banner is *"Workspace archived. The
   transcript is safe."* with **Restore**.

### 2. Missing workspace

Detected when a session is opened, or when a send/file action fails with a
provider location error.

1. The transcript renders normally; the composer is disabled with the
   placeholder *"Move this session to continue."*
2. A banner above the transcript says:
   **Workspace unavailable** — *"This session's working directory is gone. The
   transcript is safe. Move the session to another directory, or recreate the
   worktree from its branch."*
3. Actions:
   - **Move session** (primary): open a Move dialog with the current missing
     directory, a recommended destination, and a searchable directory
     combobox. Recommend the parent session's directory for a subagent and the
     project's main checkout otherwise. Submit through the existing provider
     move capability; moving preserves the transcript.
   - **Recreate workspace** (deferred): recreate the checkout from the
     recorded branch, or from the recorded commit when the branch is gone.
     Warn that uncommitted files are gone.
   - **Archive** (Phase 2): keep the transcript and stop offering send.
   - **Delete session** (separate destructive action).
4. Reading, search, copy, and export stay available. Send stays blocked until
   the session is attached again.
5. If a checkout is registered at a new path, offer **Relink** (`git worktree
   repair`) instead of creating a second checkout.

### 3. Restore and reuse

- Restore recreates the checkout from the recorded branch, or from the remote
  branch when the local one is gone. If only a commit is known, create a new
  branch from it and say so.
- If the branch was deleted and no commit was recorded, restore is not possible.
  The banner says why and keeps **Move session** and **Delete session**.
- Restoring a session must not silently change its working directory. A move or
  a recreated path is a user-visible event; the chat confirms it.
- Reusing a preserved checkout for a later session is a deferred feature. It
  must show the real branch and git status, and the new session must still
  belong to the original project.

### 4. Workspace sweep

A workspace screen or a section in Overview lists checkouts with:

- branch and merge state;
- owning sessions, including running ones;
- dirty and untracked files, unpushed commits;
- last activity and disk size;
- lock state.

Cleanup is a review step with checkboxes. The sweep can suggest clean, merged,
session-free checkouts, but removal stays explicit. A retention cap is optional
and must never delete unmerged or dirty worktrees.

Missing directories are **pruned**, not "removed". Moved directories are
**repaired**, not recreated.

## Copy and state grammar

| Surface | Copy |
| --- | --- |
| Chat banner, missing | **Workspace unavailable** · "This session's working directory is gone. The transcript is safe. Move the session to another directory, or recreate the worktree from its branch." |
| Chat banner, archived | **Workspace archived** · "The transcript is safe. Restore the workspace to continue." |
| Composer, blocked | Placeholder "Move this session to continue." |
| Details, working context | `Directory` with a `Missing` badge and the move action. |
| Session list (Phase 2) | Quiet `Workspace missing` badge, amber, with screen-reader text. |
| Removal dialog | "Remove the worktree for `<branch>`? N sessions will be archived. Transcripts stay. Uncommitted files in the checkout will be lost." |

Missing is amber, not red: it is recoverable. Keep one primary action per
surface. The banner is a polite live region on open, not an interrupting alert;
it becomes an alert only when a send is attempted.

## Provider reality

- **Do not check the hub's filesystem.** Providers can be remote; the hub must
  not assume the directory is local. The check belongs in the adapter.
- **OpenCode V2** resolves the location client-side and fails the session when
  the directory is gone. The hub still reads messages, and the adapter probes
  `GET /api/location` for the authoritative answer. Roots never decide whether
  a checkout is missing; a legitimate subdirectory would fool that comparison.
- **Destination roots are suggestions only.** The project's canonical checkout
  and sandboxes are stable enough to recommend. The worktree registry can retain
  removed checkouts, so it is not used as a move list; other paths stay typeable.
- **Moving** is already supported by `capabilities.move` and the provider move
  endpoint. It is the minimum recovery path and needs no new provider behavior.
- **Archived** sessions can stay readable even when the provider cannot open
  them, because the hub serves the transcript from its own read path.

## Phase 1 (shipped)

- `Session.workspace` reports `{ state: "attached" | "missing", directories? }`.
- OpenCode probes `GET /api/location?location[directory]=…`. A tagged
  `LocationNotFoundError` is `missing`; a provider without the route stays
  unknown, so an older server never makes every session look missing.
- A missing session lists the parent session's directory first for a subagent,
  otherwise the project's canonical checkout, followed by project sandboxes.
  The worktree registry is not used as a destination list because it retains
  removed checkouts; other paths stay typeable.
- The hub enriches only single-session reads; list reads stay cheap.
- The chat shows a non-modal banner above the composer, pauses the composer,
  and opens a Move dialog with the recommended destination and a searchable
  combobox. Details shows `Missing` and opens the same dialog.
- Tests cover the adapter probe, hub enrichment and omission, chat recovery,
  and the 1440/1024/390 responsive and light-theme states.
- Not shipped: archive state, restore, workspace sweep, parent recreation, and
  an explicit empty state for file previews from a missing checkout.

## Phase 1 implementation record

Goal: make a missing workspace visible and recoverable with the tools that
already exist. No archive state, no sweep, no automatic cleanup.

Non-goals: archiving, restoring, retention caps, bulk actions.

### Contracts

- `packages/contracts/src/sessions.ts`
  - Added `zSessionWorkspace` (`state`, optional `directories`) and the optional
    `workspace` field on `zSession`. Omitted means unknown/attached for
    providers that cannot answer.
  - `zSessionStatus` is unchanged. Workspace is not a run status.
- `packages/providers/src/types.ts`
  - Added optional `workspace` to `ProviderCapabilities`.
  - Added `workspaceStatus?(ref, signal): Promise<SessionWorkspace | undefined>`.

### OpenCode adapter

- `packages/providers/src/opencode/adapter.ts`
  - `workspaceStatus` probes `/api/location` with the session directory and
    distinguishes the tagged missing-location error from an absent route.
  - It returns the parent directory first for a subagent, then the canonical
    checkout and project sandboxes from `projectBaseRoots`. The worktree
    registry is not a destination list; it can retain removed checkouts.
  - Probe only on a single-session read. No probe from list reads or the
    adapter's internal mapping helpers.
- Tests: missing checkout with project recommendation, parent recommendation,
  attached checkout, and provider without the probe.

### Hub

- `packages/hub/src/services/session-service.ts`
  - `get(ref)` calls `workspaceStatus` when the capability exists and sets the
    optional field. A probe failure omits the field rather than failing the
    read.
  - The field is re-derived on each session read; the cached session keeps the
    last result.
- `packages/hub/src/http/routes/sessions.ts`
  - `GET /api/v1/sessions/:ref` returns the optional field. No new route.
- Tests: enrichment, probe failure omission, and no probe for providers that
  do not advertise the capability.

### Web

- `apps/web/src/app/App.tsx` / `TranscriptViews.tsx`
  - Added a chat banner for `session.workspace.state === "missing"`.
  - The composer is read-only with `Move this session to continue`; Send is
    disabled. The draft is kept.
  - The primary action opens a **Move dialog**: the current missing directory,
    the recommended destination, a searchable combobox, free-text absolute
    paths, inline validation, and the existing provider move call.
  - Details shows `Missing` beside the directory and opens the same dialog; the
    old inline form remains for an attached session.
- The banner stays non-modal. The dialog opens only on an explicit Move, not on
  session open.
- `apps/web/src/styles.css` uses the warning surface and existing tokens; no
  new token.
- Tests:
  - e2e: missing session shows the transcript, banner, read-only composer, and
    the move action; a successful move clears the banner.
  - e2e: 1440 Details badge, 390 banner/dialog geometry, and light theme.
  - The dialog waits for a late recommendation without overwriting typing,
    filters by title/path, supports arrows and Enter, accepts an absolute path,
    and rejects a relative path or the missing directory.

### Documentation

- Updated `docs/ui-ia.md`, `docs/visual-audit.md`, this document, the prototype,
  and the OpenAPI description.
- Prototype: one missing-workspace chat state with mock data.

### Rollout

- The field is optional and additive; old clients ignore it.
- No migration: the state is derived per read.
- Shipped without a flag.

## Phase 2 archive (shipped)

Archiving is **hub-owned**, because the provider has no archive endpoint and
the hub must not inspect a remote filesystem.

- `Session.workspace.state` adds `archived`, with `archivedAt` and
  `lastDirectory`. The move destinations are kept.
- Hub state stores one record per session under `workspaceArchives`. Only a
  session whose checkout is already `missing` can be archived. A running
  session or an attached checkout is refused with a conflict.
- Archiving clears unread and row attention, and the record is overlaid on session
  reads, search, and lists. Moving the session clears the record; `Unarchive`
  clears it and returns the session to `missing`. If the provider later reports
  the checkout as attached, the next read clears the archive automatically.
- `POST /api/v1/sessions/:ref/archive` archives; `DELETE` unarchives. Moving a
  session is also a restore.
- The chat adds an archive preflight, an archived banner with `Restore
  workspace` and `Unarchive`, and an `Archived` tag in `SessionRow`. The
  transcript stays read-only.
- Not shipped in this slice: removing a live worktree, a cross-project workspace
  list, and restore from a recorded branch or commit. OpenCode's worktree API
  exposes only a directory and strategy, not clean/merged/unpushed state, so a
  trustworthy live-worktree preflight needs a new provider capability.

## Operator workflow

The hub never removes a live worktree. The operator owns that step:

1. Review the checkout outside the hub: worktree list, diff, branch/PR, running
   agents, unpushed commits.
2. Remove it with the provider or plain git after the work is safe:
   - `git worktree remove /home/me/worktrees/task-a`
   - `git worktree prune -v` for a registration whose directory already vanished
   - `git branch -d feature/task-a` only when the branch is merged and unused
3. Open the affected session in the hub. Choose **Move session** when another
   directory is valid, or **Archive** when the checkout is intentionally gone.
   The transcript and the move destinations stay.

Phase 2 archives only after the checkout is already missing; it refuses an
attached checkout. Do not use `--force` unless the work is intentionally
discarded.

## Deferred Phase 3

Phase 3 is **not planned**. It would require a provider worktree capability the
hub does not have:

- list checkouts with branch, HEAD, merged, dirty, unpushed, locked, and running
  state;
- create, remove, and repair a checkout on the provider;
- capture branch/HEAD before removal;
- restore from a branch or commit, relink a moved checkout, reuse a preserved
  checkout, and run a reviewed cleanup sweep.

OpenCode currently exposes only a directory and strategy. Building a cleanup UI
on that would risk deleting dirty or unpushed work, so the hub deliberately
stays out of worktree removal. Revisit only if the provider exposes the
operations, or if the product explicitly takes ownership of provider-side
worktree management.

## Open questions

- File previews and attachments from a missing workspace need an explicit empty
  state, not a provider error.
- Providers without `move`: the banner offers Archive but no primary recovery
  action. Keep the copy honest and the operator workflow explicit.
- A parent session's directory can itself be missing; Phase 1 filters the
  current directory but does not verify every recommendation before offering
  it. Validate on submit and let the provider refuse.
- A successful move does not restore uncommitted files from the removed
  checkout. Keep the warning explicit.

## Sources

- Claude Code worktrees: <https://docs.anthropic.com/en/docs/claude-code/worktrees>
- Cursor worktrees: <https://cursor.com/docs/configuration/worktrees>
- Cursor archive/worktree thread: <https://forum.cursor.com/t/archiving-an-agent-deletes-its-worktree-immediately/167201/7>
- Conductor workspace model: <https://www.conductor.build/compare/superset>
- Command Code worktrees: <https://commandcode.ai/docs/core-concepts/worktrees>
- Codex worktrees: <https://vibeide.dev/blog/codex-worktree>
- Codex archive/keep-worktree request: <https://github.com/openai/codex/issues/26749>
- VS Code agent worktrees: <https://code.visualstudio.com/docs/agents/run/worktrees>
- VS Code archived-session fix: <https://github.com/microsoft/vscode/issues/325215>
- OpenCode missing directory: <https://github.com/anomalyco/opencode/issues/55035>
- OpenCode auto-relink request: <https://github.com/anomalyco/opencode/issues/27822>
- WorktreeWise missing directory: <https://www.worktreewise.com/git-worktree/troubleshooting/missing-worktree-directory>
- GitTree cleanup: <https://gittree.app/en/docs/desktop/workspaces/worktree-cleanup>
- ParallelCode resume: <https://parallelcode.app/blog/resume-agent-session-worktree>
- Happy workspaces: <https://happy.engineering/workspaces>
- Goodboy archived sessions: <https://goodboy-ai.dev/docs/overview>
