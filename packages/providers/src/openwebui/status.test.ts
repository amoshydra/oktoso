import { describe, expect, it } from "vitest";
import {
  isOpenWebUIUnread,
  openWebUIStatus,
  STALE_OPENWEBUI_RUNNING_MS,
} from "./status";

const now = 1_793_000_000_000;

describe("openWebUIStatus", () => {
  it("lets an error outrank every running signal", () => {
    expect(
      openWebUIStatus({
        last: { role: "assistant", done: false, error: "boom" },
        active: true,
        updatedAt: now,
        now,
      }),
    ).toBe("error");
  });

  it("reports a fresh unfinished branch as running", () => {
    expect(
      openWebUIStatus({
        last: { role: "assistant", done: false },
        updatedAt: now - 1_000,
        now,
      }),
    ).toBe("running");
  });

  it("reports a fresh active summary as running", () => {
    expect(
      openWebUIStatus({ active: true, updatedAt: now - 1_000, now }),
    ).toBe("running");
  });

  it("expires a stuck run so the composer leaves Steer", () => {
    const stale = now - STALE_OPENWEBUI_RUNNING_MS - 1;
    expect(
      openWebUIStatus({
        last: { role: "assistant", done: false },
        updatedAt: stale,
        now,
      }),
    ).toBe("idle");
    expect(openWebUIStatus({ active: true, updatedAt: stale, now })).toBe(
      "idle",
    );
  });

  it("is idle without a run signal", () => {
    expect(
      openWebUIStatus({
        last: { role: "assistant", done: true },
        updatedAt: now,
        now,
      }),
    ).toBe("idle");
    expect(openWebUIStatus({ now })).toBe("idle");
  });
});

describe("isOpenWebUIUnread", () => {
  it("compares the read marker with the revision", () => {
    expect(isOpenWebUIUnread({ last_read_at: 10, updated_at: 20 })).toBe(true);
    expect(isOpenWebUIUnread({ last_read_at: 20, updated_at: 20 })).toBe(false);
    expect(isOpenWebUIUnread({ last_read_at: null, updated_at: 20 })).toBe(true);
  });

  it("treats an unknown summary as read", () => {
    expect(isOpenWebUIUnread(undefined)).toBe(false);
  });
});
