import { describe, expect, it } from "vitest";
import type { Message } from "@amoshydra/oktoso-contracts";
import type { TranscriptItem } from "./TranscriptViews";
import {
  anchorScrollTop,
  buildTranscriptSegments,
  centerRowScrollTop,
  estimateTranscriptHeight,
  transcriptAnchor,
  transcriptItemKey,
  transcriptItemMessageIds,
  transcriptMessageIndex,
  transcriptOffsets,
  transcriptRowAt,
  visibleTranscriptRange,
} from "./transcript-window";

function message(id: string): Message {
  return {
    id,
    sessionRef: "provider.test:ses_demo",
    role: "assistant",
    createdAt: 1_700_000_000_000,
    parts: [{ type: "text", text: id }],
  };
}

function row(id: string, kind: "message" | "date" = "message"): TranscriptItem {
  if (kind === "date") {
    return { kind: "date", at: 1_700_000_000_000, key: `date:${id}` };
  }
  return { kind: "message", message: message(id) };
}

function activity(id: string, messages: string[]): TranscriptItem {
  return {
    kind: "activity",
    messages: messages.map(message),
    steps: [],
    key: `activity:${id}`,
  };
}

describe("transcript-window", () => {
  it("builds row keys and message ids across item kinds", () => {
    expect(transcriptItemKey(row("m1"))).toBe("m1");
    expect(transcriptItemKey(row("today", "date"))).toBe("date:today");
    const group = activity("a1", ["m2", "m3"]);
    expect(transcriptItemKey(group)).toBe("activity:a1");
    expect(transcriptItemMessageIds(group)).toEqual(["m2", "m3"]);
    expect([...transcriptMessageIndex([row("m1"), group]).entries()]).toEqual([
      ["m1", 0],
      ["m2", 1],
      ["m3", 1],
    ]);
  });

  it("uses estimates for unmeasured rows and measured heights otherwise", () => {
    const date = row("d", "date");
    const msg = row("m1");
    const heights = new Map([["m1", 250]]);
    const offsets = transcriptOffsets([date, msg], ["date:d", "m1"], heights);
    const dateHeight = estimateTranscriptHeight(date);
    expect(offsets).toEqual([0, dateHeight, dateHeight + 250]);
  });

  it("finds the containing row and clamps at the scroll bounds", () => {
    const offsets = [0, 100, 250, 400];
    expect(transcriptRowAt(offsets, -20)).toBe(0);
    expect(transcriptRowAt(offsets, 0)).toBe(0);
    expect(transcriptRowAt(offsets, 99)).toBe(0);
    expect(transcriptRowAt(offsets, 100)).toBe(1);
    expect(transcriptRowAt(offsets, 399)).toBe(2);
    expect(transcriptRowAt(offsets, 900)).toBe(2);
  });

  it("returns visible rows plus overscan", () => {
    const offsets = [0, 100, 200, 300, 400, 500, 600, 700];
    expect(visibleTranscriptRange(offsets, 0, 300, 0)).toEqual({
      start: 0,
      end: 3,
    });
    expect(visibleTranscriptRange(offsets, 200, 200, 100)).toEqual({
      start: 1,
      end: 5,
    });
    expect(visibleTranscriptRange(offsets, 900, 200, 0)).toEqual({
      start: 6,
      end: 7,
    });
  });

  it("renders a contiguous range with top and tail spacers", () => {
    const offsets = [0, 100, 200, 300, 400, 500];
    const segments = buildTranscriptSegments(
      ["a", "b", "c", "d", "e"],
      offsets,
      { start: 2, end: 4 },
    );
    expect(segments).toEqual([
      { kind: "spacer", key: "spacer:-1:2", height: 200 },
      { kind: "row", key: "c", index: 2 },
      { kind: "row", key: "d", index: 3 },
      { kind: "spacer", key: "spacer:tail", height: 100 },
    ]);
  });

  it("mounts a pinned row outside the window as a separate segment", () => {
    const offsets = [0, 100, 200, 300, 400, 500, 600];
    const segments = buildTranscriptSegments(
      ["a", "b", "c", "d", "e", "f"],
      offsets,
      { start: 2, end: 4 },
      new Set(["f", "a"]),
    );
    expect(segments).toMatchObject([
      { kind: "row", key: "a", index: 0 },
      { kind: "spacer", key: "spacer:0:2", height: 100 },
      { kind: "row", key: "c", index: 2 },
      { kind: "row", key: "d", index: 3 },
      { kind: "spacer", key: "spacer:3:5", height: 100 },
      { kind: "row", key: "f", index: 5 },
    ]);
    expect(segments.filter((segment) => segment.kind === "row")).toHaveLength(4);
  });

  it("preserves a keyed anchor delta through prepends and height changes", () => {
    const keys = ["b", "c", "d"];
    const before = [0, 100, 220, 400];
    const anchor = transcriptAnchor(before, keys, 145);
    expect(anchor).toEqual({ key: "c", delta: 45 });

    const afterKeys = ["a", "b", "c", "d"];
    const afterOffsets = [0, 180, 300, 460, 700];
    expect(anchorScrollTop(afterOffsets, afterKeys, anchor!)).toBe(345);
  });

  it("centers a target row using measured offsets", () => {
    const offsets = [0, 100, 300, 500];
    expect(centerRowScrollTop(offsets, 1, 400)).toBe(0);
    expect(centerRowScrollTop(offsets, 2, 200)).toBe(300);
    expect(centerRowScrollTop(offsets, 9, 200)).toBeUndefined();
  });
});
