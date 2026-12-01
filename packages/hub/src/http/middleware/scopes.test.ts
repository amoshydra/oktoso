import { describe, expect, it } from "vitest";
import { requiredApiScope } from "./scopes";

describe("requiredApiScope", () => {
  it("treats provider shells as session data", () => {
    expect(requiredApiScope("GET", "/api/v1/shells")).toBe("sessions.read");
    expect(
      requiredApiScope(
        "GET",
        "/api/v1/shells/desktop-opencode%3Ash_1/output",
      ),
    ).toBe("sessions.read");
  });

  it("keeps an unknown route admin-only", () => {
    expect(requiredApiScope("GET", "/api/v1/not-a-route")).toBe("admin");
  });
});
