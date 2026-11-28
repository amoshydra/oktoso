import { describe, expect, it } from "vitest";
import { diffLines } from "./line-diff";

describe("diffLines", () => {
  it("keeps unchanged text as context", () => {
    const diff = diffLines("alpha\nbeta", "alpha\nbeta");
    expect(diff.adds).toBe(0);
    expect(diff.removes).toBe(0);
    expect(diff.lines.map((line) => line.kind)).toEqual([
      "context",
      "context",
    ]);
  });

  it("marks a replaced line as removed then added", () => {
    const diff = diffLines("alpha\nbeta", "alpha\ngamma");
    expect(diff.adds).toBe(1);
    expect(diff.removes).toBe(1);
    expect(diff.lines).toEqual([
      { kind: "context", text: "alpha", oldLine: 1, newLine: 1 },
      { kind: "remove", text: "beta", oldLine: 2 },
      { kind: "add", text: "gamma", newLine: 2 },
    ]);
  });

  it("keeps a common prefix and suffix around an insertion", () => {
    const diff = diffLines(
      "one\ntwo\nthree\nfour",
      "one\ntwo\ninserted\nthree\nfour",
    );
    expect(diff.adds).toBe(1);
    expect(diff.removes).toBe(0);
    expect(diff.lines.map((line) => `${line.kind}:${line.text}`)).toEqual([
      "context:one",
      "context:two",
      "add:inserted",
      "context:three",
      "context:four",
    ]);
    expect(diff.lines.at(-1)).toMatchObject({ oldLine: 4, newLine: 5 });
  });

  it("removes a line and keeps the following line numbers aligned", () => {
    const diff = diffLines("one\ntwo\nthree", "one\nthree");
    expect(diff.removes).toBe(1);
    expect(diff.adds).toBe(0);
    expect(diff.lines).toEqual([
      { kind: "context", text: "one", oldLine: 1, newLine: 1 },
      { kind: "remove", text: "two", oldLine: 2 },
      { kind: "context", text: "three", oldLine: 3, newLine: 2 },
    ]);
  });

  it("handles empty sides and trailing newlines", () => {
    expect(diffLines("", "new\n").lines).toEqual([
      { kind: "add", text: "new", newLine: 1 },
    ]);
    expect(diffLines("old\n", "").lines).toEqual([
      { kind: "remove", text: "old", oldLine: 1 },
    ]);
  });

  it("normalizes CRLF without changing the content", () => {
    const diff = diffLines("one\r\ntwo", "one\ntwo");
    expect(diff.adds).toBe(0);
    expect(diff.removes).toBe(0);
    expect(diff.lines.map((line) => line.text)).toEqual(["one", "two"]);
  });
});
