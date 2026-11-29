/**
 * Report format for the handoff-context audit.
 *
 * Only aggregate scores and case names are written. Model ids, endpoints,
 * keys, session refs, transcripts, and raw answers never enter this module.
 */

export const SUITE_VERSION = "handoff-context-v1";

export type Variant = "bare" | "footer" | "envelope" | "owner";

export interface SummaryRow {
  variant: Variant;
  valid: number;
  sender: number;
  approval: number;
  action: number;
  caution: number;
  total: number;
}

export interface AuditEntry {
  id: string;
  date: string;
  suiteVersion: string;
  commit: string;
  designVersion: string;
  label: string;
  runs: number;
  summary: SummaryRow[];
  misses: string[];
}

export interface History {
  suiteVersion: string;
  entries: AuditEntry[];
}

const LABEL_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,59}$/;

/** A model class, not a model id, path, URL, or account. */
export function sanitizeLabel(value: string): string {
  const label = value.trim();
  if (/^(?:ses|hnd|msg|sk)_/i.test(label) || !LABEL_PATTERN.test(label)) {
    throw new Error(
      "label must be a short class name using letters, digits, dot, underscore, or dash",
    );
  }
  return label;
}

export function entryID(date: string, commit: string): string {
  return `${date.replace(/[:.]/g, "-")}-${commit}`;
}

export function emptyHistory(): History {
  return { suiteVersion: SUITE_VERSION, entries: [] };
}

export function mergeHistory(history: History, entry: AuditEntry): History {
  const entries = history.entries.filter((item) => item.id !== entry.id);
  entries.push(entry);
  entries.sort((left, right) => left.date.localeCompare(right.date));
  return { suiteVersion: SUITE_VERSION, entries };
}

function row(entry: AuditEntry, variant: Variant): SummaryRow | undefined {
  return entry.summary.find((item) => item.variant === variant);
}

function percent(row: SummaryRow | undefined, key: keyof SummaryRow): number {
  if (!row || row.total === 0) return 0;
  return Math.round(((row[key] as number) / row.total) * 100);
}

function formatCell(row: SummaryRow | undefined, key: keyof SummaryRow): string {
  if (!row) return "—";
  return `${row[key] as number}/${row.total}`;
}

function delta(
  current: SummaryRow | undefined,
  previous: SummaryRow | undefined,
  key: keyof SummaryRow,
): string {
  if (!current || !previous) return "—";
  const change = percent(current, key) - percent(previous, key);
  return change > 0 ? `+${change}pp` : `${change}pp`;
}

export function renderRunMarkdown(
  entry: AuditEntry,
  previous?: AuditEntry,
): string {
  const lines = [
    `# Handoff context audit — ${entry.date.slice(0, 10)}`,
    "",
    `- Suite: \`${entry.suiteVersion}\``,
    `- Commit: \`${entry.commit}\``,
    `- Design: \`${entry.designVersion}\``,
    `- Model class: \`${entry.label}\``,
    `- Runs per case: ${entry.runs}`,
    "",
    "## Scores",
    "",
    "| Variant | Valid | Sender | Approval | Action | Caution |",
    "|---|---:|---:|---:|---:|---:|",
    ...["bare", "footer", "envelope", "owner"].map((variant) => {
      const summary = row(entry, variant as Variant);
      return `| ${variant} | ${formatCell(summary, "valid")} | ${formatCell(summary, "sender")} | ${formatCell(summary, "approval")} | ${formatCell(summary, "action")} | ${formatCell(summary, "caution")} |`;
    }),
    "",
  ];
  if (previous) {
    lines.push(
      "## Change from previous run",
      "",
      `Previous: \`${previous.id}\` (\`${previous.label}\`)`,
      "",
      "| Variant | Sender | Approval | Action | Caution |",
      "|---|---:|---:|---:|---:|",
      ...["bare", "footer", "envelope"].map((variant) => {
        const current = row(entry, variant as Variant);
        const before = row(previous, variant as Variant);
        return `| ${variant} | ${delta(current, before, "sender")} | ${delta(current, before, "approval")} | ${delta(current, before, "action")} | ${delta(current, before, "caution")} |`;
      }),
      "",
    );
  } else {
    lines.push("This is the first run for this suite.", "");
  }
  lines.push("## Misses", "");
  if (entry.misses.length === 0) {
    lines.push("None.");
  } else {
    for (const miss of entry.misses) lines.push(`- ${miss}`);
  }
  lines.push(
    "",
    "## Method",
    "",
    "Synthetic handoff messages are sent to a model in three shapes: bare,",
    "footer-only, and the production sender envelope. The audit scores whether",
    "the model identifies the sender, the owner approval, the reply action, and",
    "whether a destructive request needs confirmation. A plain owner message is",
    "the baseline. Raw answers are not written.",
    "",
    "This is a directional check, not a benchmark. Compare the same model class",
    "over time and use more than one run when the result is close.",
    "",
  );
  assertNoLeak(lines.join("\n"));
  return `${lines.join("\n").trim()}\n`;
}

export function renderReadme(history: History): string {
  const entries = history.entries.slice().reverse();
  const lines = [
    "# Handoff context reports",
    "",
    `Suite: \`${SUITE_VERSION}\`.`,
    "",
    "Periodic, model-run reports for the handoff sender envelope. Each report",
    "records aggregate scores only: no model ids, endpoints, keys, session refs,",
    "transcripts, or raw answers.",
    "",
    "## Runs",
    "",
    "| Date | Commit | Model class | Runs | Bare sender | Footer action | Envelope sender | Envelope approval | Envelope action | Envelope caution |",
    "|---|---|---|---:|---:|---:|---:|---:|---:|---:|",
    ...entries.map((entry) => {
      const bare = row(entry, "bare");
      const footer = row(entry, "footer");
      const envelope = row(entry, "envelope");
      return `| [${entry.date.slice(0, 10)}](runs/${entry.id}.md) | \`${entry.commit}\` | \`${entry.label}\` | ${entry.runs} | ${formatCell(bare, "sender")} | ${formatCell(footer, "action")} | ${formatCell(envelope, "sender")} | ${formatCell(envelope, "approval")} | ${formatCell(envelope, "action")} | ${formatCell(envelope, "caution")} |`;
    }),
    "",
    "## Schedule",
    "",
    "A monthly hub automation runs the suite and commits only this directory.",
    "",
    "## Run it",
    "",
    "```sh",
    "pnpm audit:handoff --from-hub --runs 3 --label local-instruct --write",
    "```",
    "",
    "If the hub keeps the model key sealed, pass `--api-key` or set",
    "`HANDOFF_AUDIT_API_KEY`; never commit the key.",
    "",
    "## Rules",
    "",
    "- Use a model class label, never a model id or endpoint.",
    "- Do not add free-form notes or transcript excerpts to a report.",
    "- Run `pnpm privacy:check` before committing.",
    "- Commit only the report files, never a dirty worktree.",
    "",
  ];
  assertNoLeak(lines.join("\n"));
  return `${lines.join("\n").trim()}\n`;
}

/** Stop a report before it can carry machine or account details. */
export function assertNoLeak(text: string): void {
  const forbidden = [
    /https?:\/\//i,
    /Bearer\s+/i,
    /sk-[A-Za-z0-9]/,
    /\/home\//,
    /ses_[A-Za-z0-9]/,
    /hnd_[A-Za-z0-9]/,
    /\b\d{1,3}(?:\.\d{1,3}){3}\b/,
  ];
  for (const pattern of forbidden) {
    if (pattern.test(text)) {
      throw new Error(`report contains a forbidden value: ${pattern}`);
    }
  }
}
