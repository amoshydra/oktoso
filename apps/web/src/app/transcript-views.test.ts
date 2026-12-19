import { describe, expect, it } from "vitest";
import type { Message, MessagePart } from "@amoshydra/oktoso-contracts";
import { activityStepsFor, groupTranscript } from "./TranscriptViews";

function activityMessage(
  id: string,
  output: MessagePart,
): Message {
  return {
    id,
    sessionRef: "provider.test:ses_demo",
    role: "assistant",
    createdAt: 1_700_000_000_000,
    parts: [output],
  };
}

describe("groupTranscript", () => {
  it("defers activity step derivation until the row is mounted", () => {
    let outputReads = 0;
    const toolPart = {
      type: "tool" as const,
      id: "call_1",
      name: "read",
      status: "completed" as const,
      input: { path: "src/a.ts" },
    } as Extract<MessagePart, { type: "tool" }>;
    Object.defineProperty(toolPart, "output", {
      enumerable: true,
      get() {
        outputReads += 1;
        return "one\ntwo";
      },
    });

    const items = groupTranscript([activityMessage("m1", toolPart)]);
    const item = items.find((entry) => entry.kind === "activity");
    expect(item?.kind).toBe("activity");
    if (!item || item.kind !== "activity") throw new Error("missing activity");
    expect("steps" in item).toBe(false);
    expect(outputReads).toBe(0);

    const steps = activityStepsFor(item);
    expect(steps.map((step) => step.kind)).toEqual(["read"]);
    expect(outputReads).toBeGreaterThan(0);
    expect(activityStepsFor(item)).toBe(steps);
  });
});
