import { describe, expect, it } from "vitest";
import { hasOpenStepPanel, updateStepPanelOwners } from "./step-panels";
describe("step panel owners", () => {
  it("tracks two panels independently", () => {
    let owners = updateStepPanelOwners(new Set(), "a", true);
    owners = updateStepPanelOwners(owners, "b", true);
    expect(hasOpenStepPanel(owners)).toBe(true);

    owners = updateStepPanelOwners(owners, "a", false);
    expect(hasOpenStepPanel(owners)).toBe(true);

    owners = updateStepPanelOwners(owners, "b", false);
    expect(hasOpenStepPanel(owners)).toBe(false);
  });

  it("returns the same set when nothing changes", () => {
    const owners = new Set(["a"]);
    expect(updateStepPanelOwners(owners, "a", true)).toBe(owners);
    expect(updateStepPanelOwners(owners, "b", false)).toBe(owners);
  });
});
