import { describe, expect, it } from "vitest";
import { shellLinksFromText } from "./shells";

describe("shellLinksFromText", () => {
  it("finds URLs and ports in command and output text", () => {
    const links = shellLinksFromText(
      "pnpm dev\n\n  Local:   http://localhost:5173/\n  Network: http://192.0.2.10:5173/\nListening on port 3000\n",
    );

    expect(links.urls).toEqual([
      "http://localhost:5173/",
      "http://192.0.2.10:5173/",
    ]);
    expect(links.ports).toEqual([3000, 5173]);
  });

  it("does not treat a literal backslash escape as part of a URL", () => {
    const links = shellLinksFromText(
      "printf 'run http://localhost:4321/\\nListening on port 4321\\n'",
    );

    expect(links.urls).toEqual(["http://localhost:4321/"]);
    expect(links.ports).toEqual([4321]);
  });

  it("deduplicates a bare localhost mention already covered by a URL", () => {
    const links = shellLinksFromText(
      "Local: http://localhost:5173/ then localhost:5173 again",
    );

    expect(links.urls).toEqual(["http://localhost:5173/"]);
    expect(links.ports).toEqual([5173]);
  });
});
