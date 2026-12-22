import { describe, expect, it } from "vitest";
import {
  LOADER_SESSION_FLAG,
  loaderContext,
  rootBackAction,
} from "./plugin-loader";

describe("plugin loader context", () => {
  it("detects the loader parameter and strips only that parameter", () => {
    const context = loaderContext({
      href: "https://hub.example/apps/even-g2/?reload=1&even_loader=1&tab=home",
    });
    expect(context.viaLoader).toBe(true);
    expect(context.active).toBe(true);
    expect(context.cleanedHref).toBe(
      "https://hub.example/apps/even-g2/?reload=1&tab=home",
    );
  });

  it("remembers a loader launch across a reload", () => {
    const context = loaderContext({
      href: "https://hub.example/apps/even-g2/?reload=123",
      storedFlag: "1",
    });
    expect(context.viaLoader).toBe(true);
    expect(context.active).toBe(true);
    expect(context.cleanedHref).toBeUndefined();
  });

  it("keeps the same flag name as the loader shim", () => {
    expect(LOADER_SESSION_FLAG).toBe("even_loader_opened_from_loader");
  });

  it("treats proxy injection as loader-active without pretending the loader created the page", () => {
    const context = loaderContext({
      href: "https://hub.example/apps/even-g2/",
      proxyFlag: true,
    });
    expect(context.viaLoader).toBe(false);
    expect(context.active).toBe(true);
  });

  it("is inert for a normal Even Hub launch", () => {
    expect(
      loaderContext({ href: "https://hub.example/apps/even-g2/" }),
    ).toEqual({ viaLoader: false, active: false });
  });
});

describe("root back action", () => {
  it("returns to the loader when it is one history entry back", () => {
    expect(rootBackAction({ loaderActive: true, historyLength: 2 })).toBe(
      "loader",
    );
  });

  it("opens the system exit dialog for a normal launch", () => {
    expect(rootBackAction({ loaderActive: false, historyLength: 2 })).toBe(
      "shutdown",
    );
  });

  it("falls back to the exit dialog when there is no entry to go back to", () => {
    expect(rootBackAction({ loaderActive: true, historyLength: 1 })).toBe(
      "shutdown",
    );
  });
});
