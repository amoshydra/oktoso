import { afterEach, describe, expect, it, vi } from "vitest";
import {
  readScrollAnchor,
  writeScrollAnchor,
} from "./scroll-store";

function memoryStorage(): Storage {
  const values = new Map<string, string>();
  return {
    get length() {
      return values.size;
    },
    clear: () => values.clear(),
    getItem: (key) => values.get(key) ?? null,
    key: (index) => [...values.keys()][index] ?? null,
    removeItem: (key) => {
      values.delete(key);
    },
    setItem: (key, value) => {
      values.set(key, String(value));
    },
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("scroll-store anchors", () => {
  it("round-trips a keyed anchor per history entry", () => {
    vi.stubGlobal("sessionStorage", memoryStorage());
    writeScrollAnchor("entry-a", "transcript", {
      key: "msg_42",
      delta: -12.5,
    });
    writeScrollAnchor("entry-b", "transcript", {
      key: "msg_99",
      delta: 4,
    });
    expect(readScrollAnchor("entry-a", "transcript")).toEqual({
      key: "msg_42",
      delta: -12.5,
    });
    expect(readScrollAnchor("entry-b", "transcript")).toEqual({
      key: "msg_99",
      delta: 4,
    });
    expect(readScrollAnchor("entry-a", "content")).toBeUndefined();
  });

  it("rejects malformed or incomplete stored anchors", () => {
    const storage = memoryStorage();
    vi.stubGlobal("sessionStorage", storage);
    storage.setItem("oktoso:scroll:entry:transcript:anchor", "{not json");
    expect(readScrollAnchor("entry", "transcript")).toBeUndefined();
    storage.setItem(
      "oktoso:scroll:entry:transcript:anchor",
      JSON.stringify({ key: "msg_1" }),
    );
    expect(readScrollAnchor("entry", "transcript")).toBeUndefined();
    storage.setItem(
      "oktoso:scroll:entry:transcript:anchor",
      JSON.stringify({ key: "", delta: 10 }),
    );
    expect(readScrollAnchor("entry", "transcript")).toBeUndefined();
    storage.setItem(
      "oktoso:scroll:entry:transcript:anchor",
      JSON.stringify({ key: "msg_1", delta: "bad" }),
    );
    expect(readScrollAnchor("entry", "transcript")).toBeUndefined();
  });

  it("degrades when session storage is unavailable", () => {
    vi.stubGlobal("sessionStorage", {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
    });
    expect(readScrollAnchor("entry", "transcript")).toBeUndefined();
    expect(() =>
      writeScrollAnchor("entry", "transcript", { key: "msg_1", delta: 0 }),
    ).not.toThrow();
  });
});
