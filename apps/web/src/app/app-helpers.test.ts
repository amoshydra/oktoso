import { describe, expect, it } from "vitest";
import { dateLabel } from "./app-helpers";

function absolute(at: number): string {
  return new Date(at).toLocaleDateString([], {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

describe("dateLabel", () => {
  const now = new Date(2026, 11, 29, 12, 0);

  it("shows the relative day plus the explicit calendar date", () => {
    const today = new Date(2026, 11, 29, 9, 15).getTime();
    const yesterday = new Date(2026, 11, 28, 9, 15).getTime();
    expect(dateLabel(today, now)).toBe(`Today · ${absolute(today)}`);
    expect(dateLabel(yesterday, now)).toBe(
      `Yesterday · ${absolute(yesterday)}`,
    );
  });

  it("always includes the calendar year on older days", () => {
    const older = new Date(2025, 10, 18, 9, 15).getTime();
    const label = dateLabel(older, now);
    expect(label).toBe(absolute(older));
    expect(label).toContain("2025");
    expect(label).not.toContain("·");
  });
});
