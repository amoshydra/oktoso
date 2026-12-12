import { describe, expect, it } from "vitest";
import { tokenize } from "./highlight";

describe("syntax highlighting", () => {
  it("returns ranked runs that reproduce the source exactly", async () => {
    const code = 'const name = "index.json"; // missing file is fine';
    const runs = await tokenize(code, "ts");

    expect(runs).not.toBeNull();
    expect(runs?.map((run) => run.text).join("")).toBe(code);
    expect(
      runs?.some((run) => run.kind === "keyword" && run.text.includes("const")),
    ).toBe(true);
    expect(runs?.some((run) => run.kind === "string")).toBe(true);
    expect(
      runs?.some((run) => run.kind === "comment" && run.text.includes("missing")),
    ).toBe(true);
  });

  it("normalizes aliases and ignores unknown languages", async () => {
    expect(await tokenize("const x = 1;", "typescript")).not.toBeNull();
    expect(await tokenize("const x = 1;", "brainfuck")).toBeNull();
  });

  it("skips oversized input", async () => {
    expect(await tokenize("x".repeat(120_001), "ts")).toBeNull();
  });
});
