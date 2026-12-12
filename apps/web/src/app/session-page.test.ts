import { describe, expect, it } from "vitest";
import type { Session } from "@amoshydra/oktoso-contracts";
import { mergeSessionPage } from "./session-page";

function session(ref: string, updatedAt = 1): Session {
  return {
    ref,
    providerID: "desktop-opencode",
    nativeID: ref.split(":")[1] ?? ref,
    title: `Session ${ref}`,
    status: "idle",
    unread: false,
    updatedAt,
    createdAt: updatedAt,
  };
}

describe("mergeSessionPage", () => {
  it("keeps rows from deeper pages and the deeper cursor", () => {
    const current = {
      sessions: [session("p:ses_1"), session("p:ses_2"), session("p:ses_3")],
      cursor: "page-2",
    };
    const page = {
      sessions: [session("p:ses_1"), session("p:ses_2")],
      cursor: "page-2-from-page-1",
    };

    const merged = mergeSessionPage(current, page);

    expect(merged.sessions.map((row) => row.ref)).toEqual([
      "p:ses_1",
      "p:ses_2",
      "p:ses_3",
    ]);
    expect(merged.cursor).toBe("page-2");
  });

  it("lets the refreshed page win for a ref it still lists", () => {
    const current = {
      sessions: [session("p:ses_1", 10), session("p:ses_2", 5)],
      cursor: "page-2",
    };
    const refreshed = session("p:ses_2", 20);
    const page = {
      sessions: [session("p:ses_1", 10), refreshed],
      cursor: "page-2-from-page-1",
    };

    const merged = mergeSessionPage(current, page);

    expect(merged.sessions).toHaveLength(2);
    expect(merged.sessions[1]).toBe(refreshed);
  });

  it("does not collapse a fully loaded list back to page 1", () => {
    const current = {
      sessions: [session("p:ses_1"), session("p:ses_2"), session("p:ses_3")],
      cursor: null,
    };
    const page = {
      sessions: [session("p:ses_1")],
      cursor: "page-1",
    };

    const merged = mergeSessionPage(current, page);

    expect(merged.sessions).toHaveLength(3);
    expect(merged.cursor).toBeNull();
  });

  it("adopts the page cursor while the list is still one page long", () => {
    const current = {
      sessions: [session("p:ses_1"), session("p:ses_2")],
      cursor: null,
    };
    const page = {
      sessions: [
        session("p:ses_1"),
        session("p:ses_2"),
        session("p:ses_3"),
      ],
      cursor: "page-2",
    };

    const merged = mergeSessionPage(current, page);

    expect(merged.sessions.map((row) => row.ref)).toEqual([
      "p:ses_1",
      "p:ses_2",
      "p:ses_3",
    ]);
    expect(merged.cursor).toBe("page-2");
  });

  it("starts from a fresh page when nothing is loaded", () => {
    const page = {
      sessions: [session("p:ses_1")],
      cursor: "page-2",
    };

    expect(mergeSessionPage({ sessions: [], cursor: null }, page)).toEqual(page);
  });

  it("treats a complete page as authoritative", () => {
    const current = {
      sessions: [session("p:ses_1"), session("p:ses_2")],
      cursor: null,
    };
    const page = {
      sessions: [session("p:ses_1")],
      cursor: null,
    };

    expect(mergeSessionPage(current, page)).toEqual(page);
  });
});
