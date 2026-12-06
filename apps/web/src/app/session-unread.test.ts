import { describe, expect, it } from "vitest";
import { isSessionUnread } from "./session-unread";

describe("isSessionUnread", () => {
  it("keeps unread for a root session", () => {
    expect(isSessionUnread({ unread: true })).toBe(true);
  });

  it("never marks a subagent unread", () => {
    expect(
      isSessionUnread({ unread: true, parentRef: "test:ses_parent" }),
    ).toBe(false);
  });

  it("is false for a read root", () => {
    expect(isSessionUnread({ unread: false })).toBe(false);
  });
});
