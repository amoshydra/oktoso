import { describe, expect, it } from "vitest";
import { createSpeechSegmenter } from "./segmenter";

const TEXT =
  "The migration is approved, Maya owns the change, and Devon owns rollback, while the incident bridge stays open until Singapore finishes, and the canary limit is eighteen percent of traffic. The next action is to post the canary result by nine fifty.";

describe("createSpeechSegmenter", () => {
  it("keeps batch and stream text rules aligned", () => {
    const batch = createSpeechSegmenter({
      mode: "batch",
      firstChunkChars: 350,
      chunkChars: 900,
    });
    const stream = createSpeechSegmenter({
      mode: "stream",
      firstChunkChars: 120,
      chunkChars: 400,
    });
    const batchSegments = [...batch.push(TEXT), ...batch.flush()];
    const streamSegments = [...stream.push(TEXT), ...stream.flush()];

    expect(batchSegments.join(" ")).toBe(streamSegments.join(" "));
    expect(batchSegments[0]!.length).toBeLessThanOrEqual(350);
    expect(streamSegments[0]!.length).toBeLessThanOrEqual(120);
    expect(streamSegments[0]!.endsWith(",")).toBe(true);
    expect(streamSegments.length).toBeGreaterThanOrEqual(batchSegments.length);
  });
});
