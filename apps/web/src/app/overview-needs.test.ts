import { describe, expect, it } from "vitest";
import type {
  Attention,
  AutomationApproval,
} from "@amoshydra/oktoso-contracts";
import { summarizeNeeds } from "./overview-needs";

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

function approval(): AutomationApproval {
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
    actionable: false,
    allowShape: false,
  };
}

describe("summarizeNeeds", () => {
  it("is empty when nothing is waiting", () => {
    expect(summarizeNeeds([], [])).toEqual({ total: 0, parts: [] });
  });

  it("groups permissions with approvals", () => {
    const summary = summarizeNeeds(
      [attention(), attention({ id: "att_two", type: "approval" })],
      [approval()],
    );
    expect(summary.total).toBe(3);
    expect(summary.parts).toEqual(["3 approvals"]);
  });

  it("keeps unread and errors in blocking-first order", () => {
    const summary = summarizeNeeds(
      [
        attention({ id: "a", type: "error" }),
        attention({ id: "b", type: "unread" }),
        attention({ id: "c", type: "question" }),
      ],
      [],
    );
    expect(summary.total).toBe(3);
    expect(summary.parts).toEqual([
      "1 question",
      "1 unread",
      "1 error",
    ]);
  });

  it("uses the singular for one approval", () => {
    expect(summarizeNeeds([attention()], []).parts).toEqual(["1 approval"]);
  });

  it("groups pending relays with approvals", () => {
    const handoff = {
      id: "hnd_one",
      sourceRef: "provider.test:ses_one",
      sourceTitle: "Source",
      targetRef: "provider.test:ses_two",
      targetTitle: "Target",
      targetProviderID: "provider.test",
      message: "Check the lease.",
      status: "pending" as const,
      createdAt: 25,
      updatedAt: 25,
    };
    expect(summarizeNeeds([], [], [handoff])).toEqual({
      total: 1,
      parts: ["1 approval"],
    });
  });
});
