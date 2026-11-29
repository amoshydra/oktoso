import { describe, expect, it } from "vitest";
import { createSpeechStreamSegmenter } from "./stream";

const FIRST =
  "The migration is approved and Maya owns the change, while Devon owns rollback and the incident bridge stays open. ";

describe("createSpeechStreamSegmenter", () => {
  it("emits the first sentence before the formatter sends more text", () => {
    const segmenter = createSpeechStreamSegmenter({ firstChunkChars: 350 });
    const emitted = segmenter.push(FIRST);
    expect(emitted).toHaveLength(1);
    expect(emitted[0]).toContain("Maya owns the change");
    expect(emitted[0]!.length).toBeLessThanOrEqual(350);
    expect(segmenter.segments).toEqual(emitted);
  });

  it("waits for a complete sentence before emitting the first segment", () => {
    const segmenter = createSpeechStreamSegmenter({ firstChunkChars: 350 });
    expect(segmenter.push("The migration is approved. ")).toEqual([]);
    const emitted = segmenter.push(
      "Maya owns the change and Devon owns rollback. ",
    );
    expect(emitted).toHaveLength(1);
    expect(emitted[0]).toContain("The migration is approved.");
    expect(emitted[0]).toContain("Devon owns rollback.");
  });

  it("cuts a long first sentence at a clause boundary", () => {
    const segmenter = createSpeechStreamSegmenter({
      firstChunkChars: 120,
      chunkChars: 900,
    });
    const long =
      "The migration is approved, Maya owns the change, and Devon owns rollback, while the incident bridge stays open until Singapore finishes, and the canary limit is eighteen percent of traffic. ";
    const emitted = segmenter.push(long);
    expect(emitted).toHaveLength(1);
    expect(emitted[0]!.length).toBeLessThanOrEqual(120);
    expect(emitted[0]!.endsWith(",")).toBe(true);
    expect(emitted[0]).toContain("Devon owns rollback,");
    expect(segmenter.flush().join(" ")).toContain("canary limit");
  });

  it("packs later sentences up to the chunk target", () => {
    const segmenter = createSpeechStreamSegmenter({
      firstChunkChars: 350,
      chunkChars: 220,
    });
    segmenter.push(FIRST);
    const later = Array.from(
      { length: 6 },
      (_, index) => `Sentence ${index + 1} keeps the same level of detail. `,
    ).join("");
    const emitted = segmenter.push(later);
    expect(emitted.length).toBeGreaterThan(0);
    expect(emitted.every((segment) => segment.length <= 220)).toBe(true);
    expect(segmenter.segments.every((segment) => segment.length <= 220)).toBe(
      true,
    );
  });

  it("starts a long unpunctuated sentence at the cap, then flushes the tail", () => {
    const segmenter = createSpeechStreamSegmenter({ firstChunkChars: 120 });
    const long =
      "The migration is approved, Maya owns the change, and Devon owns rollback, while the incident bridge stays open until Singapore finishes, and the canary limit is eighteen percent of traffic";
    const first = segmenter.push(long);
    expect(first).toHaveLength(1);
    expect(first[0]!.length).toBeLessThanOrEqual(120);
    expect(first[0]!.endsWith(",")).toBe(true);
    const tail = segmenter.flush();
    expect(tail.join(" ")).toContain("canary limit");
    expect(segmenter.text).toContain("canary limit");
  });

  it("emits a first clause before sentence punctuation arrives", () => {
    const segmenter = createSpeechStreamSegmenter({ firstChunkChars: 120 });
    expect(segmenter.push("The migration is approved, ")).toEqual([]);
    const emitted = segmenter.push("Maya owns the change, ");
    expect(emitted).toHaveLength(1);
    expect(emitted[0]).toContain("The migration is approved");
    expect(emitted[0]).toContain("Maya owns the change");
    expect(emitted[0]!.endsWith(",")).toBe(true);
  });

  it("flushes the trailing text", () => {
    const segmenter = createSpeechStreamSegmenter({ firstChunkChars: 350 });
    segmenter.push("A final sentence without punctuation");
    const tail = segmenter.flush();
    expect(tail).toEqual(["A final sentence without punctuation"]);
    expect(segmenter.text).toContain("A final sentence without punctuation");
  });

  it("hard-caps the streamed text at 8,000 characters", () => {
    const segmenter = createSpeechStreamSegmenter({
      firstChunkChars: 350,
      chunkChars: 900,
      maxChars: 8_000,
    });
    const sentence = "This sentence is repeated to reach the hard cap. ";
    let emitted: string[] = [];
    for (let index = 0; index < 400; index += 1) {
      emitted = emitted.concat(segmenter.push(sentence));
    }
    emitted = emitted.concat(segmenter.flush());
    expect(segmenter.truncated).toBe(true);
    expect(segmenter.text.length).toBeLessThanOrEqual(8_000);
    expect(emitted.length).toBeGreaterThan(0);
  });

  it("removes Markdown markers before emitting", () => {
    const segmenter = createSpeechStreamSegmenter({ firstChunkChars: 350 });
    const emitted = segmenter.push(
      "## The result\n\n**The migration is approved** and `pnpm test` passes. ",
    );
    expect(emitted).toHaveLength(1);
    expect(emitted[0]).not.toContain("##");
    expect(emitted[0]).not.toContain("**");
    expect(emitted[0]).not.toContain("`");
  });
});
