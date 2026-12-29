import { describe, expect, it, vi } from "vitest";
import { MemoryStateStore } from "@amoshydra/oktoso-storage";
import { DraftService } from "./draft-service";

describe("DraftService", () => {
  it("saves and deletes drafts without full-state rewrites", async () => {
    const store = new MemoryStateStore();
    const fullUpdates = vi.spyOn(store, "update");
    const draftUpdates = vi.spyOn(store, "updateDrafts");
    const service = new DraftService(store, { now: () => 100 });

    const saved = await service.save("a:1", "hello");
    expect(saved).toEqual({ sessionRef: "a:1", text: "hello", updatedAt: 100 });
    expect(service.get("a:1")).toEqual(saved);
    expect(fullUpdates).not.toHaveBeenCalled();
    expect(draftUpdates).toHaveBeenCalledTimes(1);

    // Client retries and repeated renders with the same text are no-ops.
    await service.save("a:1", "hello");
    expect(draftUpdates).toHaveBeenCalledTimes(1);

    await service.delete("a:1");
    expect(service.get("a:1")).toBeNull();
    expect(draftUpdates).toHaveBeenCalledTimes(2);
    expect(fullUpdates).not.toHaveBeenCalled();

    await service.delete("missing");
    expect(draftUpdates).toHaveBeenCalledTimes(2);
  });
});
