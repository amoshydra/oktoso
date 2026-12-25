import { describe, expect, it } from "vitest";
import type { Handoff } from "@amoshydra/oktoso-contracts";
import {
  isRelayAttention,
  relayAction,
  relayAttention,
  relayHandoffID,
  relayReaderHeader,
  relayReaderText,
} from "./relay-model";
import { attentionActionsFor } from "./attention-model";
import { approvalAttention } from "./approval-model";

function handoff(overrides: Partial<Handoff> = {}): Handoff {
  return {
    id: "hnd_123",
    sourceRef: "desktop-opencode:ses_auth",
    sourceTitle: "Fix auth race in gateway",
    targetRef: "desktop-opencode:ses_index",
    targetTitle: "Refactor session index",
    targetProviderID: "desktop-opencode",
    message: "Did the lease release?",
    status: "pending",
    createdAt: 1_000,
    updatedAt: 1_000,
    ...overrides,
  };
}

describe("G2 relay approvals", () => {
  it("maps a pending relay to a blocking approval item", () => {
    const item = relayAttention(
      handoff({
        message: "Check **the** lease\nand reply with the result.",
        reason: "Needs a lease check.",
        evidence: "lease ae0e52fd",
      }),
    );

    expect(item).toMatchObject({
      id: "relay:hnd_123",
      sessionRef: "desktop-opencode:ses_auth",
      type: "approval",
      priority: "blocking",
      title: "Relay to Refactor session index",
      summary: "Check the lease\nand reply with the result.",
      createdAt: 1_000,
    });
    expect(item.actions.map((action) => action.id)).toEqual([
      "send_relay",
      "read_relay",
      "cancel_relay",
    ]);
    expect(item.payload).toMatchObject({
      relay: true,
      handoffID: "hnd_123",
      targetTitle: "Refactor session index",
      sourceTitle: "Fix auth race in gateway",
      targetRef: "desktop-opencode:ses_index",
      reason: "Needs a lease check.",
      evidence: "lease ae0e52fd",
    });
    expect(attentionActionsFor(item, false)).toEqual([
      { id: "send_relay", label: "Send relay" },
      { id: "read_relay", label: "Read relay…" },
      { id: "cancel_relay", label: "Cancel" },
      { id: "open_chat", label: "Open chat" },
    ]);
  });

  it("omits the reader row when the two-line summary is complete", () => {
    const item = relayAttention(handoff({ message: "Yes." }));
    expect(item.actions.map((action) => action.id)).toEqual([
      "send_relay",
      "cancel_relay",
    ]);
  });

  it("distinguishes a relay from automation approvals", () => {
    const item = relayAttention(handoff());
    expect(isRelayAttention(item)).toBe(true);
    expect(relayHandoffID(item)).toBe("hnd_123");
    const automation = approvalAttention({
      id: "approval_1",
      watcherID: "answer-safe-questions",
      attentionID: "att_1",
      sessionRef: "desktop-opencode:ses_auth",
      title: "Answer the migration question",
      summary: "Proceed?",
      action: { kind: "answer", choice: "first-safe" },
      reason: "not_low_risk",
      status: "pending",
      createdAt: 1,
      expiresAt: 10,
      actionable: true,
      allowShape: true,
      proposed: { text: "Use the existing migration" },
    });
    expect(isRelayAttention(automation)).toBe(false);
    expect(relayHandoffID(automation)).toBeUndefined();
  });

  it("maps relay actions to send, read, and cancel", () => {
    expect(relayAction("send_relay")).toBe("send");
    expect(relayAction("read_relay")).toBe("read");
    expect(relayAction("cancel_relay")).toBe("cancel");
  });

  it("builds the reader header and full review text", () => {
    const item = relayAttention(
      handoff({
        message: `${"Long relay message ".repeat(12)}ENDMARK`,
        reason: "Needs a lease check.",
        evidence: "lease ae0e52fd",
      }),
    );
    expect(relayReaderHeader(item)).toBe("RELAY · Refactor session index");
    const text = relayReaderText(item);
    expect(text).toContain(
      "From Fix auth race in gateway to Refactor session index",
    );
    expect(text).toContain("ENDMARK");
    expect(text).toContain("Why: Needs a lease check.");
    expect(text).toContain("Evidence: lease ae0e52fd");
  });
});
