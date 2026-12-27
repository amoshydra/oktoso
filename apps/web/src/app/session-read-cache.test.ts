import { beforeEach, describe, expect, it } from "vitest";
import type { Session } from "@amoshydra/oktoso-contracts";
import {
  readSessionCache,
  readSessionsCache,
  writeSessionCache,
  writeSessionsCache,
} from "./offline-cache";
import { readRouteCache, writeRouteCache } from "./route-cache";
import { markSessionReadInClientCaches } from "./session-read-cache";

class MemoryStorage implements Storage {
  private readonly values = new Map<string, string>();

  get length(): number {
    return this.values.size;
  }

  clear(): void {
    this.values.clear();
  }

  getItem(key: string): string | null {
    return this.values.get(key) ?? null;
  }

  key(index: number): string | null {
    return [...this.values.keys()][index] ?? null;
  }

  removeItem(key: string): void {
    this.values.delete(key);
  }

  setItem(key: string, value: string): void {
    this.values.set(key, value);
  }
}

function session(
  ref: string,
  unread: boolean,
  updatedAt = 1,
): Session {
  return {
    ref,
    providerID: "desktop-opencode",
    nativeID: ref.split(":")[1] ?? ref,
    title: `Session ${ref}`,
    status: "idle",
    unread,
    updatedAt,
    createdAt: updatedAt,
  };
}

describe("markSessionReadInClientCaches", () => {
  beforeEach(() => {
    Object.defineProperty(globalThis, "localStorage", {
      value: new MemoryStorage(),
      configurable: true,
    });
  });

  it("clears the unread flag in the session header, offline page, and route list", () => {
    const target = session("desktop-opencode:ses_deep", true, 10);
    const other = session("desktop-opencode:ses_other", true, 20);
    writeSessionCache(target);
    writeSessionsCache({ sessions: [other, target], cursor: "next" });
    writeRouteCache("/sessions", "sessions-list", {
      sessions: [other, target],
      cursor: "next",
    });

    markSessionReadInClientCaches(target.ref);

    expect(readSessionCache(target.ref)?.unread).toBe(false);
    expect(readSessionsCache()?.sessions.map((row) => [row.ref, row.unread])).toEqual([
      [other.ref, true],
      [target.ref, false],
    ]);
    const route = readRouteCache<{
      sessions: Session[];
      cursor: string | null;
    }>("/sessions", "sessions-list");
    expect(route?.sessions.map((row) => [row.ref, row.unread])).toEqual([
      [other.ref, true],
      [target.ref, false],
    ]);
    expect(route?.cursor).toBe("next");
  });

  it("leaves caches without that session untouched", () => {
    const other = session("desktop-opencode:ses_other", true, 20);
    writeSessionCache(other);
    writeSessionsCache({ sessions: [other], cursor: null });
    writeRouteCache("/sessions", "sessions-list", {
      sessions: [other],
      cursor: null,
    });

    markSessionReadInClientCaches("desktop-opencode:ses_missing");

    expect(readSessionCache(other.ref)?.unread).toBe(true);
    expect(readSessionsCache()?.sessions[0]?.unread).toBe(true);
    expect(
      readRouteCache<{ sessions: Session[] }>("/sessions", "sessions-list")
        ?.sessions[0]?.unread,
    ).toBe(true);
  });
});
