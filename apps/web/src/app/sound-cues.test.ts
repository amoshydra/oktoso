import { describe, expect, it } from "vitest";
import type { Attention } from "@amoshydra/oktoso-contracts";
import { newAttentionCue, normalizeSoundCueSettings } from "./sound-cues";

function item(
  id: string,
  type: Attention["type"],
  priority: Attention["priority"],
): Pick<Attention, "id" | "type" | "priority"> {
  return { id, type, priority };
}

describe("normalizeSoundCueSettings", () => {
  it("uses the defaults for missing or malformed values", () => {
    expect(normalizeSoundCueSettings(undefined)).toEqual({
      enabled: true,
      volume: 0.6,
      cues: {
        attention: true,
        complete: true,
        error: true,
        sent: false,
      },
    });
  });

  it("clamps the volume and keeps partial cue overrides", () => {
    expect(
      normalizeSoundCueSettings({
        enabled: false,
        volume: 2,
        cues: { attention: false, sent: true },
      }),
    ).toEqual({
      enabled: false,
      volume: 1,
      cues: {
        attention: false,
        complete: true,
        error: true,
        sent: true,
      },
    });
    expect(normalizeSoundCueSettings({ volume: -3 }).volume).toBe(0);
  });
});

describe("newAttentionCue", () => {
  it("classifies a blocking item from an empty baseline", () => {
    const result = newAttentionCue(
      new Set(),
      [item("permission-1", "permission", "blocking")],
      [],
    );
    expect(result.cue).toBe("attention");
    expect(result.seen).toEqual(new Set(["permission-1"]));
  });

  it("does not re-cue an existing item", () => {
    const result = newAttentionCue(
      new Set(["permission-1"]),
      [item("permission-1", "permission", "blocking")],
      [],
    );
    expect(result.cue).toBeUndefined();
  });

  it("cues a new blocking item as attention", () => {
    const result = newAttentionCue(
      new Set(["old"]),
      [item("old", "unread", "normal"), item("question-1", "question", "blocking")],
      [],
    );
    expect(result.cue).toBe("attention");
    expect(result.seen).toEqual(new Set(["old", "question-1"]));
  });

  it("cues a new error before a new unread item", () => {
    const result = newAttentionCue(
      new Set(["old"]),
      [
        item("old", "unread", "normal"),
        item("failed", "error", "high"),
        item("unread", "unread", "normal"),
      ],
      [],
    );
    expect(result.cue).toBe("error");
  });

  it("cues a new unread item as complete", () => {
    const result = newAttentionCue(
      new Set(["old"]),
      [item("old", "unread", "normal"), item("fresh", "unread", "normal")],
      [],
    );
    expect(result.cue).toBe("complete");
  });

  it("treats a new automation approval as attention", () => {
    const result = newAttentionCue(new Set(), [item("old", "unread", "normal")], [
      "approval-1",
    ]);
    expect(result.cue).toBe("attention");
    expect(result.seen).toContain("approval:approval-1");
  });

  it("drops resolved ids from the next snapshot", () => {
    const result = newAttentionCue(
      new Set(["old", "resolved"]),
      [item("old", "unread", "normal")],
      [],
    );
    expect(result.seen).toEqual(new Set(["old"]));
    expect(result.cue).toBeUndefined();
  });
});
