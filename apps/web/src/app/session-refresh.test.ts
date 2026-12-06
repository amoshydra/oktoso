import { describe, expect, it } from "vitest";
import {
  SESSION_MAX_WAIT_MS,
  SESSION_SETTLE_MS,
  nextSettleDelay,
} from "./session-refresh";

describe("nextSettleDelay", () => {
  it("uses the settle window early in a burst", () => {
    expect(
      nextSettleDelay(1000, 1000, SESSION_SETTLE_MS, SESSION_MAX_WAIT_MS),
    ).toBe(SESSION_SETTLE_MS);
  });

  it("shrinks to the remaining max-wait time near the cap", () => {
    expect(nextSettleDelay(8500, 1000, 1200, 8000)).toBe(500);
  });

  it("returns zero once the max wait has elapsed", () => {
    expect(nextSettleDelay(9000, 1000, 1200, 8000)).toBe(0);
  });
});
