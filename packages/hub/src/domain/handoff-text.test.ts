import { describe, expect, it } from "vitest";
import { extractInBandReply, withReplyFooter } from "./handoff-text";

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
    expect(text).toContain("Relay-Code: hnd_test");
    expect(text).toContain("Reply only if you need");
    expect(text).toContain("do not send a relay reply");
    expect(text).toContain("<oktoso-relay-reply id=\"hnd_test\">");
    expect(text).toContain("Relay-Reply: <id>");
    expect(text).not.toContain("handoff_reply");
    expect(text).not.toContain("handoffs_inbox");
  });

  it("omits the reply block when the sender expects no answer", () => {
    const text = withReplyFooter("Status: nothing outstanding.", handoff, {
      expectsReply: false,
    });
    expect(text).toContain("No reply is expected for this message");
    expect(text).toContain("Do not send a relay reply");
    expect(text).not.toContain("<oktoso-relay-reply");
    expect(text).not.toContain("Relay-Reply:");
    expect(text).not.toContain("Reply only if you need");
  });

  it("uses a short relay code in the reply block and keeps the full ID", () => {
    const text = withReplyFooter("Yes.", {
      ...handoff,
      id: "hnd_9fe0a960-9bf1-4231-87b0-07f3992cf972",
    });
    expect(text).toContain("Relay-Code: hnd_9fe0a960");
    expect(text).toContain('id="hnd_9fe0a960"');
    expect(text).toContain(
      "Handoff-ID: hnd_9fe0a960-9bf1-4231-87b0-07f3992cf972",
    );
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

describe("extractInBandReply", () => {
  it("extracts a trailing Handoff-Reply block after local transcript prose", () => {
    const text = [
      "I checked the kernel journal over SSH.",
      "",
      "---",
      "Handoff-Reply: hnd_86bd0f06-43cf-445c-8770-78d1f01de08b",
      "Confirmed: boot -1 logged 8.1M rtw89 lines and 51 GiB free RAM.",
      "Safe to disable wlan0.",
    ].join("\n");
    expect(extractInBandReply(text)).toEqual({
      handoffId: "hnd_86bd0f06-43cf-445c-8770-78d1f01de08b",
      message:
        "Confirmed: boot -1 logged 8.1M rtw89 lines and 51 GiB free RAM.\nSafe to disable wlan0.",
    });
  });

  it("unwraps an outer code fence or blockquote while preserving inner code fences", () => {
    const fenced = [
      "Done.",
      "```text",
      "Handoff-Reply: hnd_123",
      "First line.",
      "```",
    ].join("\n");
    expect(extractInBandReply(fenced)).toEqual({
      handoffId: "hnd_123",
      message: "First line.",
    });

    const quoted = [
      "> **Handoff-Reply:** `hnd_456`",
      "> Quoted line 1.",
      "> Quoted line 2.",
    ].join("\n");
    expect(extractInBandReply(quoted)).toEqual({
      handoffId: "hnd_456",
      message: "Quoted line 1.\nQuoted line 2.",
    });

    const innerFence = [
      "Handoff-Reply: hnd_789",
      "Run:",
      "```sh",
      "journalctl -b -1",
      "```",
    ].join("\n");
    expect(extractInBandReply(innerFence)).toEqual({
      handoffId: "hnd_789",
      message: "Run:\n```sh\njournalctl -b -1\n```",
    });
  });

  it("extracts an XML relay-reply block", () => {
    const text = [
      "Verified the trace.",
      "",
      '<oktoso-relay-reply id="hnd_xml">',
      "Confirmed: 8.1M rtw89 lines.",
      "</oktoso-relay-reply>",
    ].join("\n");
    expect(extractInBandReply(text)).toEqual({
      handoffId: "hnd_xml",
      message: "Confirmed: 8.1M rtw89 lines.",
    });
  });

  it("ignores the instruction footer placeholder or empty reply blocks", () => {
    const instruction = withReplyFooter("Did the lease release?", handoff);
    expect(extractInBandReply(instruction)).toBeUndefined();
    expect(extractInBandReply("Handoff-Reply: hnd_test\n   \n")).toBeUndefined();
  });
});
