import { describe, expect, it } from "vitest";
import { withReplyFooter } from "./handoff-text";

const handoff = {
  id: "hnd_test",
  sourceRef: "desktop-opencode:ses_source",
  sourceTitle: "GPU  Orchestrator\n",
};

describe("withReplyFooter", () => {
  it("identifies the sender and the owner approval", () => {
    const text = withReplyFooter("Did the lease release?", handoff);
    expect(text).toContain(
      'Cross-session handoff from "GPU Orchestrator" (desktop-opencode:ses_source)',
    );
    expect(text).toContain("another agent, not by your user");
    expect(text).toContain("The owner approved this message");
    expect(text).toContain("normal permissions and safety checks");
    expect(text).toContain("Destructive or irreversible actions");
    expect(text).toContain("Handoff-ID: hnd_test");
    expect(text).toContain("handoffs_inbox");
  });

  it("marks automatic replies as policy-approved, not owner-reviewed", () => {
    const text = withReplyFooter("Yes.", handoff, { automatic: true });
    expect(text).toContain("automatic replies for this thread");
    expect(text).not.toContain("The owner approved this message");
  });

  it("keeps the original message unchanged after the envelope", () => {
    const text = withReplyFooter("Line one.\nLine two.", handoff);
    expect(text).toContain("\n\nLine one.\nLine two.\n\n---");
  });
});
