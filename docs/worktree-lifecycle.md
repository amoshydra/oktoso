# Worktree lifecycle and session workspaces

Status: **proposal**. No production change. Implementation must update
`docs/ui-ia.md`, `docs/visual-audit.md`, and the prototype in the same change.

Prototype: [`prototypes/worktree-lifecycle.html`](prototypes/worktree-lifecycle.html)
(the Phase 1 missing-workspace state).

A session can outlive the checkout it ran in. The hub keeps the transcript, but
the provider's working directory may be gone. This document records how other
agents handle that moment and defines the lifecycle and UX Oktoso should ship.

## Problem

A worktree is temporary; a session is not. Today the hub removes a worktree and
leaves every session that referenced it pointing at a missing directory. The
transcript still loads through the hub, but the provider refuses to run the
session, and the app gives no explanation or recovery path.

The cleanup itself is fine. The missing step is an explicit lifecycle: what a
session becomes when its checkout is completed, archived, or lost, and what the
user can do next.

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
6. After removal, sessions become `archived`: no unread mark, no attention item,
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
   - **Recreate workspace** (Phase 3): recreate the checkout from the recorded
     branch, or from the recorded commit when the branch is gone. Warn that
     uncommitted files are gone.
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
- Reusing a preserved checkout for a later session is a Phase 3 feature. It must
  show the real branch and git status, and the new session must still belong to
  the original project.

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
  the directory is gone. The hub can still read messages. Add a `workspace`
  probe to the adapter and map location failures to `missing`.
- **Roots comparison** is the safe fallback for worktrees: a session directory
  that is not a project canonical root, sandbox, or registered worktree is
  missing. Validate the subdirectory case before relying on it; a session may
  legitimately live below a root.
- **Moving** is already supported by `capabilities.move` and the provider move
  endpoint. It is the minimum recovery path and needs no new provider behavior.
- **Archived** sessions can stay readable even when the provider cannot open
  them, because the hub serves the transcript from its own read path.

## Phase 1 implementation plan

Goal: make a missing workspace visible and recoverable with the tools that
already exist. No archive state, no sweep, no automatic cleanup.

Non-goals: archiving, restoring, retention caps, bulk actions.

### Contracts

- `packages/contracts/src/sessions.ts`
  - Add `zSessionWorkspace = z.enum(["attached", "missing"])` and an optional
    `workspace` field on `zSession`. Omitted means `attached` for providers that
    cannot answer.
  - Keep `zSessionStatus` unchanged. Workspace is not a run status.
- `packages/providers/src/types.ts`
  - Add `workspace?: boolean` to `ProviderCapabilities`.
  - Add `workspaceStatus?(ref, signal): Promise<"attached" | "missing">`.

### OpenCode adapter

- `packages/providers/src/opencode/adapter.ts`
  - Implement `workspaceStatus` using the session's directory and the project
    roots already collected by `fileRoots` / `projectRoots`. A directory outside
    every known root is `missing`; a directory inside a root is `attached`.
  - Map a provider location failure from a send or file call to `missing` as a
    fallback, with the original message in details.
  - Probe only on a single-session read. Do not call the probe from the
    adapter's internal mapping helpers, and do not add one provider call per
    session in the list path.
- Tests:
  - missing worktree directory -> `missing`;
  - project root and a subdirectory -> `attached`;
  - provider error mapping -> `missing`;
  - list path makes no extra probe.

### Hub

- `packages/hub/src/services/session-service.ts`
  - In `get(ref)`, call `workspaceStatus` when the capability exists and set the
    optional field on the returned session.
  - Do not cache a stale `missing`; re-probe on each session read.
- `packages/hub/src/http/routes/sessions.ts`
  - `GET /api/v1/sessions/:ref` returns the optional field. No new route.
- Tests: contract round-trip and a provider that cannot answer (field omitted).

### Web

- `apps/web/src/app/App.tsx` / `TranscriptViews.tsx`
  - Add a chat banner for `session.workspace === "missing"`.
  - Disable send and show the composer placeholder. Keep the draft.
  - Primary action opens a **Move dialog**: the current missing directory, the
    recommended destination (parent session for a subagent, otherwise the
    project's main checkout), a searchable combobox of project roots and recent
    directories, free-text absolute paths, inline validation, and the existing
    provider move call.
  - Details: `Working context` shows a `Missing` badge beside the directory.
    Its move action opens the same dialog; do not ship two move experiences.
- The banner stays non-modal. The dialog opens only on an explicit Move, not on
  session open, so the transcript never blocks reading.
- `apps/web/src/styles.css`
  - Banner uses the warning surface and the 4.5:1 text floor. No new token.
- Tests:
  - e2e: missing session shows the transcript, the banner, a disabled composer,
    and the move action; a successful move clears the banner.
  - dialog: the recommended destination is preselected; the combobox filters by
    title and path, supports arrow keys and Enter, accepts a free-text absolute
    path, and rejects a relative path or the missing directory.
  - accessibility: banner announced once, composer described by it, move target
    is reachable by keyboard, and the dialog returns focus to its trigger.
  - responsive: 1440, 1024, 390, 320. No horizontal overflow.

### Documentation

- Update `docs/ui-ia.md` (chat state + details), `docs/visual-audit.md`
  (measurements), and this document's status when Phase 1 ships.
- Prototype: add one missing-workspace chat state with mock data.

### Rollout

- The field is optional and additive; old clients ignore it.
- No migration: the state is derived per read.
- Ship behind no flag.

## Later phases

- **Phase 2 — archive**: `archived` state, archived metadata, read-only chat,
  Restore placeholder, session-list badge, removal preflight, workspace list.
- **Phase 3 — restore and sweep**: recreate from branch or commit, relink moved
  checkouts, reuse preserved checkouts, optional retention cap, bulk cleanup
  after review.

## Open questions

- Does OpenCode expose an authoritative location check, or is roots comparison
  plus error mapping the best available probe?
- Should `workspace` be stored at archive time, or always derived plus archive
  metadata? Phase 1 derives; Phase 2 stores only the archive record.
- A session whose directory is a legitimate subdirectory of a root must not be
  marked missing. Validate before shipping the roots comparison.
- File previews and attachments from a missing workspace need an explicit empty
  state, not a provider error.
- Providers without `move`: the only Phase 1 action is archive/delete, which
  arrives in Phase 2. Phase 1 shows the banner without a primary action for
  those providers.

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
