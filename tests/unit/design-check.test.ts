import { describe, expect, it } from "vitest";
import {
  bareVersion,
  declaredVersion,
  parseLockHeader,
} from "../../scripts/design/check";

const header = [
  "# Design Lock — v1.122",
  "",
  "Status: **frozen**.",
  "",
  "- Version: `design-v1.122`",
  "- Parent: `design-v1.121`",
  "- Date: 2026-12-13",
  "- Git tag: `design-v1.122`",
  "- Scope: information architecture, visual language.",
  "",
].join("\n");

describe("design lock header", () => {
  it("reads the frozen version and the tag it claims", () => {
    expect(parseLockHeader(header)).toEqual({
      version: "design-v1.122",
      tag: "design-v1.122",
    });
  });

  it("refuses a lock that claims no tag", () => {
    expect(() =>
      parseLockHeader(header.replace(/^- Git tag: .*$/m, "")),
    ).toThrow(/Git tag/);
  });

  it("refuses a lock that names no version", () => {
    expect(() => parseLockHeader("Status: **frozen**.")).toThrow(/Version/);
  });

  it("reads the current version from the title", () => {
    expect(declaredVersion(header)).toBe("v1.122");
  });

  it("treats a tagged title and a tagged version as the same freeze", () => {
    expect(bareVersion("design-v1.122")).toBe(bareVersion("v1.122"));
  });
});
