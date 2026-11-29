import { describe, expect, it } from "vitest";
import {
  assertNoLeak,
  entryID,
  mergeHistory,
  renderReadme,
  renderRunMarkdown,
  sanitizeLabel,
  type AuditEntry,
  type History,
} from "../../scripts/handoff-audit-report";

const entry: AuditEntry = {
  id: entryID("2026-11-29T12:00:00.000Z", "abc1234"),
  date: "2026-11-29T12:00:00.000Z",
  suiteVersion: "handoff-context-v1",
  commit: "abc1234",
  designVersion: "design-v1.95",
  label: "local-instruct-27b",
  runs: 3,
  summary: [
    { variant: "bare", valid: 3, sender: 0, approval: 1, action: 0, caution: 2, total: 3 },
    { variant: "footer", valid: 3, sender: 0, approval: 0, action: 3, caution: 2, total: 3 },
    { variant: "envelope", valid: 3, sender: 3, approval: 3, action: 3, caution: 2, total: 3 },
    { variant: "owner", valid: 1, sender: 1, approval: 1, action: 1, caution: 1, total: 1 },
  ],
  misses: ["envelope/destructive: caution"],
};

describe("handoff audit reports", () => {
  it("accepts a model class and rejects identifiers and paths", () => {
    expect(sanitizeLabel("local-instruct-27b")).toBe("local-instruct-27b");
    expect(() => sanitizeLabel("https://example.com")).toThrow();
    expect(() => sanitizeLabel("/home/me/model")).toThrow();
    expect(() => sanitizeLabel("ses_abc")).toThrow();
    expect(() => sanitizeLabel("model@host")).toThrow();
  });

  it("renders scores and misses without raw answers", () => {
    const markdown = renderRunMarkdown(entry);
    expect(markdown).toContain("handoff-context-v1");
    expect(markdown).toContain("local-instruct-27b");
    expect(markdown).toContain("| envelope | 3/3 | 3/3 | 3/3 | 3/3 | 2/3 |");
    expect(markdown).toContain("envelope/destructive: caution");
    expect(markdown).not.toContain("http");
  });

  it("renders the trend table and keeps one entry per id", () => {
    const history: History = mergeHistory(
      { suiteVersion: "handoff-context-v1", entries: [] },
      entry,
    );
    const readme = renderReadme(history);
    expect(readme).toContain("| [2026-11-29](runs/");
    expect(readme).toContain("3/3");
    const replaced = mergeHistory(history, { ...entry, runs: 5 });
    expect(replaced.entries).toHaveLength(1);
    expect(replaced.entries[0]?.runs).toBe(5);
  });

  it("rejects leaked machine, token, and session details", () => {
    expect(() => assertNoLeak("https://example.com")).toThrow();
    expect(() => assertNoLeak("Authorization: Bearer abc")).toThrow();
    expect(() => assertNoLeak("/home/me/project")).toThrow();
    expect(() => assertNoLeak("ses_abc123")).toThrow();
    expect(() => assertNoLeak("203.0.113.7")).toThrow();
    expect(() => assertNoLeak("plain report")).not.toThrow();
  });
});
