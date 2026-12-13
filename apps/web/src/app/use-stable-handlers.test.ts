import { describe, expect, it } from "vitest";
import { stableHandlers } from "./use-stable-handlers";

interface Example {
  count: (by: number) => number;
  label: () => string;
}

describe("stableHandlers", () => {
  it("forwards to the latest implementation", () => {
    let total = 1;
    let current: Example = {
      count: (by) => (total += by),
      label: () => `total ${total}`,
    };

    const stable = stableHandlers<Example>(["count", "label"], () => current);

    expect(stable.count(2)).toBe(3);

    // A later render replaces the implementation but keeps the stable map.
    current = {
      count: (by) => (total += by * 10),
      label: () => `total ${total}`,
    };

    expect(stable.count(1)).toBe(13);
    expect(stable.label()).toBe("total 13");
  });

  it("keeps one identity for the lifetime of the map", () => {
    const stable = stableHandlers<Example>(["label"], () => ({
      count: () => 0,
      label: () => "first",
    }));
    const second = stableHandlers<Example>(["label"], () => ({
      count: () => 0,
      label: () => "second",
    }));

    expect(stable).not.toBe(second);
    expect(Object.keys(stable)).toEqual(["label"]);
  });
});
