import { describe, expect, it } from "vitest";
import type { Attention } from "@amoshydra/oktoso-contracts";
import {
  attentionActionsFor,
  opensChatDirectly,
  sortAttention,
  visibleAttention,
} from "./attention-model";

function item(id: string, priority: Attention["priority"]): Attention {
  return {
    id,
    sessionRef: `provider:${id}`,
    type: priority === "blocking" ? "permission" : "unread",
    priority,
    title: id,
    summary: id,
    createdAt: 1,
    actions: [],
  };
}

describe("G2 attention model", () => {
  it("keeps every blocking item past the five-row page", () => {
    const items = [
      ...Array.from({ length: 7 }, (_, index) =>
        item(`blocking-${index}`, "blocking"),
      ),
      ...Array.from({ length: 4 }, (_, index) => item(`unread-${index}`, "normal")),
    ];
    const visible = visibleAttention(items, false);

    expect(visible.filter((entry) => entry.priority === "blocking")).toHaveLength(7);
    expect(visible).toHaveLength(7);
  });

  it("fills spare page slots with unread rows and caps them", () => {
    const items = [
      item("blocking", "blocking"),
      ...Array.from({ length: 8 }, (_, index) => item(`unread-${index}`, "normal")),
    ];
    const visible = visibleAttention(items, false);

    expect(visible).toHaveLength(5);
    expect(visible[0]?.id).toBe("blocking");
    expect(visible.slice(1).every((entry) => entry.priority === "normal")).toBe(
      true,
    );
  });

  it("returns every item when expanded", () => {
    const items = Array.from({ length: 12 }, (_, index) =>
      item(`unread-${index}`, "normal"),
    );

    expect(visibleAttention(items, true)).toHaveLength(12);
  });

  it("sorts blocking items first without dropping order within a group", () => {
    const sorted = sortAttention([
      item("normal-1", "normal"),
      item("blocking-1", "blocking"),
      item("normal-2", "normal"),
      item("blocking-2", "blocking"),
    ]);

    expect(sorted.map((entry) => entry.id)).toEqual([
      "blocking-1",
      "blocking-2",
      "normal-1",
      "normal-2",
    ]);
  });
});

describe("attentionActionsFor", () => {
  it("keeps the chat action on an unread question summary", () => {
    expect(
      attentionActionsFor(
        {
          ...item("unread", "normal"),
          actions: [{ id: "mark_read", label: "Mark read" }],
        },
        true,
      ),
    ).toEqual([
      { id: "mark_read", label: "Mark read" },
      { id: "open_chat", label: "Answer in chat" },
    ]);
  });

  it("leads a provider-native question form with Answer in chat", () => {
    const actions = attentionActionsFor(
      {
        ...item("form", "blocking"),
        type: "question",
        actions: [
          { id: "answer", label: "Submit answer", style: "primary" },
          { id: "dismiss", label: "Cancel request", style: "danger" },
        ],
        fields: [
          {
            id: "q0",
            label: "Question",
            type: "text",
            required: true,
          },
        ],
      },
      true,
    );

    expect(actions).toEqual([
      { id: "open_chat", label: "Answer in chat" },
      { id: "dismiss", label: "Cancel request" },
    ]);
  });

  it("keeps the open chat row for a non-question form item", () => {
    expect(
      attentionActionsFor(
        {
          ...item("approval", "blocking"),
          type: "approval",
          actions: [{ id: "approve", label: "Approve" }],
        },
        false,
      ),
    ).toEqual([
      { id: "approve", label: "Approve" },
      { id: "open_chat", label: "Open chat" },
    ]);
  });
});

describe("opensChatDirectly", () => {
  it("opens unread and error rows without the action chooser", () => {
    expect(opensChatDirectly(item("unread", "normal"))).toBe(true);
    expect(
      opensChatDirectly({
        ...item("error", "high"),
        type: "error",
      }),
    ).toBe(true);
  });

  it("keeps the action screen for blocking rows", () => {
    expect(opensChatDirectly(item("permission", "blocking"))).toBe(false);
  });
});
