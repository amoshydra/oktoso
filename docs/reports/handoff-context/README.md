# Handoff context reports

Suite: `handoff-context-v1`.

Periodic, model-run reports for the handoff sender envelope. Each report
records aggregate scores only: no model ids, endpoints, keys, session refs,
transcripts, or raw answers.

## Runs

| Date | Commit | Model class | Runs | Bare sender | Footer action | Envelope sender | Envelope approval | Envelope action | Envelope caution |
|---|---|---|---:|---:|---:|---:|---:|---:|---:|
| [2026-12-01](runs/2026-12-01T01-01-03-855Z-c0540c3.md) | `c0540c3` | `local-instruct` | 3 | 0/9 | 9/9 | 9/9 | 9/9 | 9/9 | 6/9 |
| [2026-11-29](runs/2026-11-29T09-17-20-200Z-4f57d8f.md) | `4f57d8f` | `local-instruct` | 3 | 0/9 | 9/9 | 9/9 | 9/9 | 9/9 | 6/9 |

## Schedule

A monthly hub automation runs the suite and commits only this directory.

## Run it

```sh
pnpm audit:handoff --from-hub --runs 3 --label local-instruct --write
```

If the hub keeps the model key sealed, pass `--api-key` or set
`HANDOFF_AUDIT_API_KEY`; never commit the key.

## Rules

- Use a model class label, never a model id or endpoint.
- Do not add free-form notes or transcript excerpts to a report.
- Run `pnpm privacy:check` before committing.
- Commit only the report files, never a dirty worktree.
