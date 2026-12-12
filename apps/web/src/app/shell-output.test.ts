import { describe, expect, it } from "vitest";
import { selectShellOutput } from "./shell-output";

describe("selectShellOutput", () => {
  it("uses the live output when nothing was fetched", () => {
    expect(selectShellOutput("live", undefined)).toBe("live");
    expect(selectShellOutput(undefined, undefined)).toBe("");
  });

  it("prefers a fetched copy while the live output is unchanged", () => {
    expect(
      selectShellOutput("live", { output: "fetched", liveOutput: "live" }),
    ).toBe("fetched");
  });

  it("follows newer live output after a fetch", () => {
    expect(
      selectShellOutput("newer", { output: "fetched", liveOutput: "older" }),
    ).toBe("newer");
  });

  it("does not resurrect a fetched copy after the live output disappears", () => {
    expect(
      selectShellOutput(undefined, { output: "fetched", liveOutput: "older" }),
    ).toBe("");
  });
});
