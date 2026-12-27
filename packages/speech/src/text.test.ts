import { describe, expect, it, vi } from "vitest";
import { buildSpeechSummaryPrompt } from "./prompt";
import {
  chunkSpeech,
  findRunawayRepetition,
  prepareSpeech,
  stripMarkdownForSpeech,
  trimRunawayRepetition,
} from "./text";

describe("stripMarkdownForSpeech", () => {
  it("removes block code, tables, HTML tags, and emoji while keeping inline content", () => {
    const input = [
      "# Build report",
      "",
      "The **build** is green.",
      "",
      "```ts",
      'const token = "secret";',
      "```",
      "",
      "Run `pnpm test` and open [the log](https://example.com/log).",
      "",
      "See https://example.com/report for details.",
      "",
      "![latency chart](https://example.com/chart.png)",
      "",
      "| Step | Time |",
      "| --- | --- |",
      "| build | 12s |",
      "",
      "🎉 Done.",
    ].join("\n");

    const result = stripMarkdownForSpeech(input);
    expect(result.text).toContain("Build report");
    expect(result.text).toContain("The build is green.");
    expect(result.text).toContain("the log");
    expect(result.text).toContain("latency chart");
    expect(result.text).toContain("Done.");
    expect(result.text).toContain("pnpm test");
    expect(result.text).toContain("https://example.com/report");
    expect(result.text).not.toContain("const token");
    expect(result.text).not.toContain("https://example.com/log");
    expect(result.text).not.toContain("| Step");
    expect(result.codeBlocks).toBe(1);
    expect(result.inlineCode).toBe(1);
    expect(result.tables).toBe(1);
    expect(result.images).toBe(1);
    expect(result.urls).toBe(3);
    expect(result.emoji).toBe(1);
  });

  it("keeps inline code, bare URLs, and HTML text content", () => {
    const result = stripMarkdownForSpeech(
      "Use `<div>` and see <https://example.com/report> in <strong>the notes</strong>.",
    );
    expect(result.text).toBe(
      "Use <div> and see https://example.com/report in the notes.",
    );
    expect(result.inlineCode).toBe(1);
    expect(result.urls).toBe(1);
    expect(result.htmlTags).toBe(2);
  });

  it("removes an unclosed trailing fence", () => {
    const result = stripMarkdownForSpeech("Before.\n\n```sh\nrm -rf /\n");
    expect(result.text).toBe("Before.");
    expect(result.codeBlocks).toBe(1);
  });

  it("keeps a link label and strips HTML tags", () => {
    const result = stripMarkdownForSpeech(
      '<p>Read <a href="https://example.com">the notes</a>.</p>',
    );
    expect(result.text).toBe("Read the notes.");
    expect(result.urls).toBe(0);
    expect(result.htmlTags).toBe(4);
  });
});

describe("chunkSpeech", () => {
  it("packs sentences up to the limit", () => {
    expect(
      chunkSpeech(
        "One sentence is long enough. Two sentence is long enough. Three.",
        40,
      ),
    ).toEqual([
      "One sentence is long enough.",
      "Two sentence is long enough. Three.",
    ]);
  });

  it("splits one oversized word at the limit", () => {
    const word = "a".repeat(100);
    expect(chunkSpeech(word, 40)).toEqual([
      "a".repeat(40),
      "a".repeat(40),
      "a".repeat(20),
    ]);
  });

  it("returns no chunks for empty text", () => {
    expect(chunkSpeech("  \n ", 40)).toEqual([]);
  });
});

describe("prepareSpeech first chunk", () => {
  it("splits the first segment smaller than the rest", async () => {
    const doc = await prepareSpeech(
      "A sentence that is repeated for the test. ".repeat(100),
      { firstChunkChars: 300 },
    );
    expect(doc.segments[0]!.length).toBeLessThanOrEqual(300);
    expect(doc.segments[0]!.length).toBeGreaterThan(150);
    expect(doc.segments[1]!.length).toBeGreaterThan(200);
    expect(doc.segments[0]!.endsWith(".")).toBe(true);
  });
});

describe("prepareSpeech", () => {
  it("uses the summarizer for long replies and strips its output", async () => {
    const raw = `${"A".repeat(2_000)}\n\n\`\`\`sh\npnpm test\n\`\`\`\n\nThe build passed.`;
    const summarize = vi.fn(async () => "**Summary** with `code`.");

    const doc = await prepareSpeech(raw, { summarize });
    expect(summarize).toHaveBeenCalledTimes(1);
    expect(doc.notes.summaryRequested).toBe(true);
    expect(doc.notes.summaryUsed).toBe(true);
    expect(doc.text).toBe("Summary with code.");
    expect(doc.segments).toEqual(["Summary with code."]);
  });

  it("keeps a detailed spoken version instead of compressing it", async () => {
    const raw = "A detailed reply. ".repeat(150);
    const detailed = Array.from(
      { length: 40 },
      (_, index) =>
        `Detail ${index + 1} keeps the number ${index + 1}, the date 2026-11-29, and the next action.`,
    ).join(" ");
    const doc = await prepareSpeech(raw, {
      summarize: async () => detailed,
    });
    expect(doc.notes.summaryUsed).toBe(true);
    expect(doc.text).toBe(detailed);
    expect(doc.text.length).toBeGreaterThan(1_000);
  });

  it("summarizes a short code-only reply", async () => {
    const summarize = vi.fn(async () => "The tests passed.");
    const doc = await prepareSpeech("```sh\npnpm test\n```", { summarize });
    expect(summarize).toHaveBeenCalledTimes(1);
    expect(doc.notes.summaryUsed).toBe(true);
    expect(doc.text).toBe("The tests passed.");
  });

  it("falls back to the stripped reply when summarization fails", async () => {
    const raw = `${"A".repeat(2_100)}\n\nThe build passed.`;
    const doc = await prepareSpeech(raw, {
      summarize: async () => {
        throw new Error("no model");
      },
    });
    expect(doc.notes.summaryRequested).toBe(true);
    expect(doc.notes.summaryFailed).toBe(true);
    expect(doc.text).toContain("The build passed.");
  });

  it("returns no speech for a code-only reply without a summarizer", async () => {
    const doc = await prepareSpeech("```sh\npnpm test\n```");
    expect(doc.text).toBe("");
    expect(doc.segments).toEqual([]);
    expect(doc.notes.codeBlocks).toBe(1);
  });

  it("truncates at a sentence boundary and marks the note", async () => {
    const raw = `${"A".repeat(150)}. ${"B".repeat(150)}.`;
    const doc = await prepareSpeech(raw, { maxChars: 200 });
    expect(doc.notes.truncated).toBe(true);
    expect(doc.text).toHaveLength(151);
    expect(doc.text.endsWith(".")).toBe(true);
  });

  it("runs custom stages and keeps going after a failing stage", async () => {
    const doc = await prepareSpeech("The API is ready.", {
      stages: [
        {
          id: "broken",
          apply: () => {
            throw new Error("no");
          },
        },
        {
          id: "say-api",
          apply: (text) => text.replace("API", "A P I"),
        },
      ],
    });
    expect(doc.text).toBe("The A P I is ready.");
    expect(doc.notes.stageFailures).toBe(1);
  });

  it("keeps mixed-language Chinese sentences whole", async () => {
    const doc = await prepareSpeech("请运行 npm install 命令。");
    expect(doc.text).toBe("请运行 npm install 命令。");
    expect(doc.segments).toEqual(["请运行 npm install 命令。"]);
  });

  it("splits Chinese replies at Chinese sentence punctuation", async () => {
    const doc = await prepareSpeech(
      "第一句话已经完成。第二句话也已经完成！第三句话好了吗？",
      { firstChunkChars: 120, chunkChars: 20 },
    );
    expect(doc.segments.every((segment) => segment.endsWith("。") ||
      segment.endsWith("！") || segment.endsWith("？"))).toBe(true);
    expect(doc.segments.join("")).toContain("第一句话已经完成。");
  });

  it("returns an empty document for whitespace", async () => {
    const doc = await prepareSpeech("   ");
    expect(doc.text).toBe("");
    expect(doc.segments).toEqual([]);
    expect(doc.notes.spokenChars).toBe(0);
  });
});

describe("buildSpeechSummaryPrompt", () => {
  it("names the reply and the listening constraints", () => {
    const prompt = buildSpeechSummaryPrompt({
      rawText: "The build passed.",
      strippedText: "The build passed.",
      codeBlocks: 0,
      inlineCode: 0,
      tables: 0,
      images: 0,
      urls: 0,
      maxChars: 200,
    });
    expect(prompt).toContain("Preserve every factual detail");
    expect(prompt).toContain("Do not shorten, compress, or omit");
    expect(prompt).toContain("must not exceed 200 characters");
    expect(prompt).toContain("ceiling, not a target");
    expect(prompt).toContain("language and writing system");
    expect(prompt).toContain("Chinese characters");
    expect(prompt).toContain("mixes languages");
    expect(prompt).toContain("Language reminder: Keep the reply's original language");
    expect(prompt).not.toContain("two to four short sentences");
    expect(prompt).toContain("Full reply:\nThe build passed.");
  });

  it("adds a Chinese character-preservation reminder next to the reply", () => {
    const prompt = buildSpeechSummaryPrompt({
      rawText: "The release passed all checks. 请运行 npm install 命令。",
      strippedText: "The release passed all checks. 请运行 npm install 命令。",
      codeBlocks: 0,
      inlineCode: 0,
      tables: 0,
      images: 0,
      urls: 0,
      maxChars: 200,
    });
    expect(prompt).toContain(
      "Language reminder: The reply contains Chinese text. Keep every Chinese character and phrase in its original Chinese wording and script; do not translate or romanize it, even inside English or other-language sentences.",
    );
  });

  it("sends the full reply, including block code, to the summarizer", () => {
    const prompt = buildSpeechSummaryPrompt({
      rawText: "```sh\nrm -rf /\n```\n\nThe build passed.",
      strippedText: "The build passed.",
      codeBlocks: 1,
      inlineCode: 0,
      tables: 0,
      images: 0,
      urls: 0,
      maxChars: 900,
    });
    expect(prompt).toContain("The build passed.");
    expect(prompt).toContain("rm -rf");
    expect(prompt).toContain("Full reply");
  });
});

describe("runaway formatter repetition", () => {
  it("trims a looping spoken punctuation tail", () => {
    const looping =
      "The deployment status is green and the next line is " +
      Array(200).fill("curly brace").join(" ");
    expect(findRunawayRepetition(looping)).toBeDefined();
    const trimmed = trimRunawayRepetition(looping);
    expect(trimmed).toContain("The deployment status is green and the next line is");
    expect((trimmed.match(/curly brace/gi) ?? []).length).toBe(2);
  });

  it("leaves a short repeated phrase alone", () => {
    const text = "Use curly brace curly brace for an empty object.";
    expect(findRunawayRepetition(text)).toBeUndefined();
    expect(trimRunawayRepetition(text)).toBe(text);
  });

  it("trims a single-word loop", () => {
    expect(trimRunawayRepetition("Wait no no no no no no no")).toBe(
      "Wait no",
    );
  });
});
