import { describe, expect, it } from "vitest";
import { cookieName, parseOptions } from "../../scripts/ui-review";

describe("ui:review options", () => {
  it("captures one route at the documented matrix by default", () => {
    const options = parseOptions([]);
    expect(options.routes).toEqual(["/"]);
    expect(options.widths).toEqual([1440, 1024, 390, 320]);
    expect(options.themes).toEqual(["dark", "light"]);
  });

  it("repeats --route and parses the lists", () => {
    const options = parseOptions([
      "--route",
      "/sessions",
      "--route",
      "/inbox",
      "--widths",
      "1440,390",
      "--themes",
      "dark",
    ]);
    expect(options.routes).toEqual(["/sessions", "/inbox"]);
    expect(options.widths).toEqual([1440, 390]);
    expect(options.themes).toEqual(["dark"]);
  });

  it("drops the trailing slash from a base so routes concatenate", () => {
    expect(parseOptions(["--base", "http://127.0.0.1:9090/"]).base).toBe(
      "http://127.0.0.1:9090",
    );
  });

  it("refuses an unknown flag instead of ignoring it", () => {
    expect(() => parseOptions(["--depth", "2"])).toThrow(/Unknown option/);
  });

  it("names the cookie after the hub port, matching the hub", () => {
    expect(cookieName("http://127.0.0.1:8787")).toBe("oktoso_session_8787");
    expect(cookieName("https://hub.example.com")).toBe("oktoso_session");
  });
});
