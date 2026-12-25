import { describe, expect, it } from "vitest";
import type {
  Attention,
  AutomationApproval,
  Handoff,
} from "@amoshydra/oktoso-contracts";
import {
  approvalAttention,
  attentionPreview,
  attentionTotal,
  isRelayAttention,
  relayAttention,
  relayDetailText,
  relayHandoffID,
} from "./attention-preview";

function attention(overrides: Partial<Attention> = {}): Attention {
  return {
    id: "att_one",
    sessionRef: "provider.test:ses_one",
    type: "permission",
    priority: "blocking",
    title: "Approve a command",
    summary: "A shell command needs a decision",
    createdAt: 10,
    actions: [{ id: "allow", label: "Allow" }],
    ...overrides,
  };
}

function approval(
  overrides: Partial<AutomationApproval> = {},
): AutomationApproval {
  return {
    id: "appr_one",
    watcherID: "watcher",
    attentionID: "att_one",
    sessionRef: "provider.test:ses_one",
    title: "Send the reply",
    summary: "The watcher wants to send a reply",
    action: { kind: "notify" },
    reason: "low_risk",
    status: "pending",
    createdAt: 20,
    expiresAt: 30,
    actionable: true,
    allowShape: false,
    ...overrides,
  };
}

describe("approvalAttention", () => {
  it("maps an approval to a blocking attention item", () => {
    const item = approvalAttention(approval());

    expect(item).toMatchObject({
      id: "appr_one",
      sessionRef: "provider.test:ses_one",
      type: "approval",
      priority: "blocking",
      title: "Send the reply",
    });
    expect(item.actions.map((action) => action.id)).toEqual([
      "approve_once",
      "deny",
    ]);
  });
});

describe("relayAttention", () => {
  it("maps a pending relay to an actionable blocking card", () => {
    const handoff: Handoff = {
      id: "hnd_one",
      sourceRef: "provider.test:ses_one",
      sourceTitle: "Source session",
      targetRef: "provider.test:ses_two",
      targetTitle: "Target session",
      targetProviderID: "provider.test",
      message: "Check the lease.",
      reason: "Needs a check.",
      status: "pending",
      createdAt: 25,
      updatedAt: 25,
    };
    const item = relayAttention(handoff);
    expect(item).toMatchObject({
      id: "relay:hnd_one",
      sessionRef: "provider.test:ses_one",
      type: "approval",
      priority: "blocking",
      title: "Relay to Target session",
      summary: "Check the lease.",
    });
    expect(item.actions.map((action) => action.id)).toEqual([
      "send_relay",
      "cancel_relay",
    ]);
    expect(isRelayAttention(item)).toBe(true);
    expect(relayHandoffID(item)).toBe("hnd_one");
    expect(relayDetailText(item)).toContain("From Source session");
    expect(relayDetailText(item)).toContain("Why: Needs a check.");
    expect(isRelayAttention(approvalAttention(approval()))).toBe(false);
  });

  it("includes relays in the preview and total", () => {
    const handoff: Handoff = {
      id: "hnd_one",
      sourceRef: "provider.test:ses_one",
      sourceTitle: "Source session",
      targetRef: "provider.test:ses_two",
      targetTitle: "Target session",
      targetProviderID: "provider.test",
      message: "Check the lease.",
      status: "pending",
      createdAt: 25,
      updatedAt: 25,
    };
    expect(attentionTotal([], [], [handoff])).toBe(1);
    expect(attentionPreview([], [], 3, [handoff]).map((item) => item.id)).toEqual([
      "relay:hnd_one",
    ]);
  });
});

describe("attentionPreview", () => {
  it("puts blocking work ahead of normal work", () => {
    const preview = attentionPreview(
      [
        attention({ id: "normal", priority: "normal", createdAt: 100 }),
        attention({ id: "blocking", priority: "blocking", createdAt: 10 }),
      ],
      [],
      3,
    );

    expect(preview.map((item) => item.id)).toEqual(["blocking", "normal"]);
  });

  it("orders newest first inside a priority", () => {
    const preview = attentionPreview(
      [
        attention({ id: "old", createdAt: 10 }),
        attention({ id: "new", createdAt: 20 }),
      ],
      [],
      3,
    );

    expect(preview.map((item) => item.id)).toEqual(["new", "old"]);
  });

  it("includes approvals", () => {
    const preview = attentionPreview([], [approval()], 3);

    expect(preview.map((item) => item.type)).toEqual(["approval"]);
  });

  it("caps the preview without changing the total", () => {
    const items = ["a", "b", "c", "d"].map((id) =>
      attention({ id, createdAt: 1 }),
    );

    expect(attentionPreview(items, [], 3)).toHaveLength(3);
    expect(attentionTotal(items, [])).toBe(4);
  });
});
