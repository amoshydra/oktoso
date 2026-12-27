import { describe, expect, it } from "vitest";
import type { Session } from "@amoshydra/oktoso-contracts";
import {
  HIDDEN_SECTIONS_KEY,
  collectSessionSections,
  filterVisibleSessions,
  isSessionVisible,
  loadHiddenSections,
  originLabel,
  saveHiddenSections,
  sessionSection,
  sessionSectionDisplay,
  type SectionStorage,
} from "./session-filter";

function session(overrides: Partial<Session> = {}): Session {
  return {
    ref: "desktop-opencode:ses_one",
    providerID: "desktop-opencode",
    nativeID: "ses_one",
    title: "Fix auth race",
    project: "agent-hub",
    status: "idle",
    unread: false,
    updatedAt: 10,
    createdAt: 1,
    ...overrides,
  };
}

function memoryStorage(): SectionStorage & { values: Map<string, string> } {
  const values = new Map<string, string>();
  return {
    values,
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => {
      values.set(key, value);
    },
    removeItem: (key) => {
      values.delete(key);
    },
  };
}

describe("G2 session sections", () => {
  it("groups by project, directory leaf, or origin fallback", () => {
    expect(sessionSection(session())).toEqual({
      key: "desktop-opencode:agent-hub",
      providerID: "desktop-opencode",
      path: "agent-hub",
    });
    expect(
      sessionSection(
        session({
          project: undefined,
          directory: "/home/me/repos/",
        }),
      ),
    ).toMatchObject({ path: "repos" });
    expect(
      sessionSection(
        session({
          providerID: "scheduled-provider",
          project: undefined,
          directory: undefined,
          origin: "cron",
        }),
      ),
    ).toEqual({
      key: "scheduled-provider:Cron",
      providerID: "scheduled-provider",
      path: "Cron",
    });
    expect(
      sessionSection(
        session({
          providerID: "openwebui",
          project: "Team / Research",
        }),
      ),
    ).toMatchObject({ path: "Team / Research" });
  });

  it("humanizes origins and treats the hub surface as no project", () => {
    expect(originLabel("telegram")).toBe("Telegram");
    expect(originLabel("cron")).toBe("Cron");
    expect(originLabel("oneshot")).toBe("One-shot");
    expect(originLabel("voice_chat")).toBe("Voice Chat");
    expect(originLabel("api_server")).toBeUndefined();
    expect(originLabel(undefined)).toBeUndefined();
    expect(
      sessionSection(
        session({
          project: undefined,
          directory: undefined,
          origin: "api_server",
        }),
      ).path,
    ).toBe("No project");
  });

  it("hides only the matching provider-scoped section", () => {
    const hidden = new Set(["scheduled-provider:Cron"]);
    const cron = session({
      ref: "scheduled-provider:1",
      providerID: "scheduled-provider",
      project: undefined,
      origin: "cron",
    });
    const telegram = session({
      ref: "scheduled-provider:2",
      providerID: "scheduled-provider",
      project: undefined,
      origin: "telegram",
    });
    const otherCron = session({
      ref: "other-provider:3",
      providerID: "other-provider",
      project: undefined,
      origin: "cron",
    });

    expect(isSessionVisible(cron, hidden)).toBe(false);
    expect(isSessionVisible(telegram, hidden)).toBe(true);
    expect(isSessionVisible(otherCron, hidden)).toBe(true);
    expect(filterVisibleSessions([cron, telegram, otherCron], hidden)).toEqual([
      telegram,
      otherCron,
    ]);
    expect(filterVisibleSessions([cron], new Set())).toEqual([cron]);
  });

  it("summarizes sections with counts, order, and hidden state", () => {
    const rows = [
      session({ ref: "a:1", providerID: "a", project: "one", updatedAt: 10 }),
      session({ ref: "a:2", providerID: "a", project: "one", updatedAt: 40 }),
      session({
        ref: "b:3",
        providerID: "b",
        project: undefined,
        directory: undefined,
        origin: "cron",
        updatedAt: 30,
      }),
    ];

    const sections = collectSessionSections(rows, new Set(["b:Cron"]));

    expect(sections.map((section) => section.key)).toEqual(["a:one", "b:Cron"]);
    expect(sections[0]).toMatchObject({ count: 2, latestAt: 40, hidden: false });
    expect(sections[1]).toMatchObject({ count: 1, latestAt: 30, hidden: true });
    expect(
      sessionSectionDisplay(sections[1]!, "Scheduler"),
    ).toBe("Cron · Scheduler");
    expect(sessionSectionDisplay(sections[1]!)).toBe("Cron · b");
  });

  it("loads, validates, saves, and bounds hidden section preferences", () => {
    const storage = memoryStorage();
    expect(loadHiddenSections(storage)).toEqual(new Set());

    storage.setItem(HIDDEN_SECTIONS_KEY, "{not json");
    expect(loadHiddenSections(storage)).toEqual(new Set());
    storage.setItem(HIDDEN_SECTIONS_KEY, JSON.stringify({ hidden: ["a:b"] }));
    expect(loadHiddenSections(storage)).toEqual(new Set());

    storage.setItem(
      HIDDEN_SECTIONS_KEY,
      JSON.stringify(["  a:one  ", 42, "", null, "b:Cron"]),
    );
    expect(loadHiddenSections(storage)).toEqual(new Set(["a:one", "b:Cron"]));

    saveHiddenSections(new Set(["b:Cron", "a:one"]), storage);
    expect(loadHiddenSections(storage)).toEqual(new Set(["b:Cron", "a:one"]));
    expect(() => loadHiddenSections(undefined)).not.toThrow();
    expect(() => saveHiddenSections(new Set(["a:one"]), undefined)).not.toThrow();
  });
});
