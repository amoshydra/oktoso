import { describe, expect, it } from "vitest";
import {
  fileViewHref,
  isInternalNext,
  parseRoute,
  parseRouteHref,
  routeHref,
  sessionPreviewHref,
} from "./router";

describe("parseRoute", () => {
  it("maps the root to the foundation screen", () => {
    expect(parseRoute("/")).toEqual({ name: "foundation" });
    expect(parseRoute("/foundation")).toEqual({ name: "foundation" });
  });

  it("parses the global destinations", () => {
    expect(parseRoute("/inbox")).toEqual({ name: "inbox", filter: "all" });
    expect(parseRoute("/inbox", "?filter=approval")).toEqual({
      name: "inbox",
      filter: "approval",
    });
    expect(parseRoute("/sessions")).toEqual({
      name: "sessions",
      newSession: false,
    });
    expect(parseRoute("/sessions", "?new=1")).toEqual({
      name: "sessions",
      newSession: true,
    });
    expect(parseRoute("/search")).toEqual({
      name: "search",
      query: "",
      provider: "all",
      status: "all",
      scope: "sessions",
    });
    expect(parseRoute("/providers")).toEqual({ name: "providers" });
    expect(parseRoute("/settings")).toEqual({ name: "settings" });
  });

  it("carries a canonical settings section", () => {
    expect(parseRoute("/settings", "?section=assistant")).toEqual({
      name: "settings",
      section: "assistant",
    });
    expect(parseRoute("/settings", "?section=general")).toEqual({
      name: "settings",
    });
    expect(parseRoute("/settings", "?section=bogus")).toEqual({
      name: "settings",
    });
    expect(routeHref({ name: "settings" })).toBe("/settings");
    expect(routeHref({ name: "settings", section: "general" })).toBe("/settings");
    expect(routeHref({ name: "settings", section: "automation" })).toBe(
      "/settings?section=automation",
    );
  });

  it("accepts trailing slashes", () => {
    expect(parseRoute("/sessions/")).toEqual({
      name: "sessions",
      newSession: false,
    });
    expect(parseRoute("/inbox/")).toEqual({ name: "inbox", filter: "all" });
  });

  it("decodes opaque session references as one segment", () => {
    expect(
      parseRoute(
        "/sessions/desktop-opencode%3Ases%2Fa%20b",
        "?inspector=details",
      ),
    ).toEqual({
      name: "chat",
      ref: "desktop-opencode:ses/a b",
      inspector: "details",
    });
  });

  it("carries an HTML preview path on the chat route", () => {
    expect(
      parseRoute(
        "/sessions/openwebui%3Achat_1",
        "?inspector=details&preview=reports%2Freport.html",
      ),
    ).toEqual({
      name: "chat",
      ref: "openwebui:chat_1",
      inspector: "details",
      preview: "reports/report.html",
    });
    expect(
      parseRoute(
        "/sessions/openwebui%3Achat_1",
        "?preview=..%2Fsecret.txt",
      ),
    ).toEqual({
      name: "chat",
      ref: "openwebui:chat_1",
    });
  });

  it("carries the Inspector tab on a chat route and accepts legacy links", () => {
    expect(
      parseRoute(
        "/sessions/desktop-opencode%3Ases_auth",
        "?inspector=artifacts",
      ),
    ).toEqual({
      name: "chat",
      ref: "desktop-opencode:ses_auth",
      inspector: "artifacts",
    });
    expect(
      routeHref({
        name: "chat",
        ref: "desktop-opencode:ses_auth",
        inspector: "artifacts",
      }),
    ).toBe("/sessions/desktop-opencode%3Ases_auth?inspector=artifacts");
    expect(
      routeHref({
        name: "chat",
        ref: "desktop-opencode:ses_auth",
        inspector: "details",
      }),
    ).toBe("/sessions/desktop-opencode%3Ases_auth?inspector=details");
    expect(
      parseRoute("/sessions/desktop-opencode%3Ases_auth", "?inspector=1&tab=artifacts"),
    ).toEqual({
      name: "chat",
      ref: "desktop-opencode:ses_auth",
      inspector: "artifacts",
    });
    expect(
      parseRoute("/sessions/desktop-opencode%3Ases_auth", "?artifacts=1"),
    ).toEqual({
      name: "chat",
      ref: "desktop-opencode:ses_auth",
      inspector: "artifacts",
    });
    expect(
      parseRoute("/sessions/desktop-opencode%3Ases_auth", "?details=1"),
    ).toEqual({
      name: "chat",
      ref: "desktop-opencode:ses_auth",
      inspector: "details",
    });
  });

  it("carries a notification attention deep link", () => {
    expect(
      parseRoute(
        "/sessions/desktop-opencode%3Ases_auth",
        "?attention=att_1&inspector=details",
      ),
    ).toEqual({
      name: "chat",
      ref: "desktop-opencode:ses_auth",
      attention: "att_1",
      inspector: "details",
    });

    expect(
      routeHref({
        name: "chat",
        ref: "desktop-opencode:ses_auth",
        inspector: "details",
        attention: "att_1",
      }),
    ).toBe(
      "/sessions/desktop-opencode%3Ases_auth?inspector=details&attention=att_1",
    );
    expect(
      routeHref({
        name: "chat",
        ref: "desktop-opencode:ses_auth",
        attention: "att_1",
      }),
    ).toBe("/sessions/desktop-opencode%3Ases_auth?attention=att_1");
  });

  it("carries a message deep link", () => {
    expect(
      parseRoute(
        "/sessions/desktop-opencode%3Ases_auth",
        "?message=msg_2167f1db5001WhDT9YJYPDxK0k",
      ),
    ).toEqual({
      name: "chat",
      ref: "desktop-opencode:ses_auth",
      message: "msg_2167f1db5001WhDT9YJYPDxK0k",
    });

    expect(
      routeHref({
        name: "chat",
        ref: "desktop-opencode:ses_auth",
        message: "msg_2167f1db5001WhDT9YJYPDxK0k",
      }),
    ).toBe(
      "/sessions/desktop-opencode%3Ases_auth?message=msg_2167f1db5001WhDT9YJYPDxK0k",
    );
  });

  it("parses search filters and ignores invalid status values", () => {
    expect(
      parseRoute(
        "/search",
        "?q=auth+race&provider=desktop-opencode&status=running",
      ),
    ).toEqual({
      name: "search",
      query: "auth race",
      provider: "desktop-opencode",
      status: "running",
      scope: "sessions",
    });
    expect(parseRoute("/search", "?q=token&scope=messages")).toEqual({
      name: "search",
      query: "token",
      provider: "all",
      status: "all",
      scope: "messages",
    });
    expect(parseRoute("/search", "?scope=bogus")).toMatchObject({
      scope: "sessions",
    });
    expect(parseRoute("/search", "?status=bogus")).toEqual({
      name: "search",
      query: "",
      provider: "all",
      status: "all",
      scope: "sessions",
    });
  });

  it("parses provider editors", () => {
    expect(parseRoute("/providers", "?add=1")).toEqual({
      name: "providers",
      editor: { mode: "add" },
    });
    expect(parseRoute("/providers", "?edit=desktop-opencode")).toEqual({
      name: "providers",
      editor: { mode: "edit", id: "desktop-opencode" },
    });
  });

  it("keeps only internal login destinations", () => {
    expect(parseRoute("/login", "?next=%2Fsessions%2Fabc")).toEqual({
      name: "login",
      next: "/sessions/abc",
    });
    expect(parseRoute("/login", "?next=https%3A%2F%2Fevil.example")).toEqual({
      name: "login",
    });
    expect(parseRoute("/login", "?next=%2Flogin")).toEqual({
      name: "login",
    });
  });

  it("rejects unknown and malformed routes", () => {
    expect(parseRoute("/nope")).toBeNull();
    expect(parseRoute("/sessions/a/b")).toBeNull();
    expect(parseRoute("/settings/extra")).toBeNull();
  });
});

describe("routeHref", () => {
  it("round-trips every route", () => {
    const routes = [
      { name: "foundation" },
      { name: "inbox", filter: "unread" },
      { name: "sessions", newSession: true },
      { name: "sessions", newSession: false },
      { name: "chat", ref: "openwebui:chat_1", inspector: "details" },
      {
        name: "search",
        query: "auth race",
        provider: "openwebui",
        status: "idle",
        scope: "sessions",
      },
      {
        name: "search",
        query: "token rotation",
        provider: "all",
        status: "all",
        scope: "messages",
      },
      { name: "providers" },
      { name: "providers", editor: { mode: "add" } },
      { name: "providers", editor: { mode: "edit", id: "desktop" } },
      { name: "settings" },
      { name: "login", next: "/sessions/abc" },
    ] as const;

    for (const route of routes) {
      const href = routeHref(route);
      expect(parseRouteHref(href)).toEqual(route);
    }
  });

  it("omits default query values", () => {
    expect(
      routeHref({
        name: "search",
        query: "",
        provider: "all",
        status: "all",
        scope: "sessions",
      }),
    ).toBe("/search");
    expect(routeHref({ name: "inbox", filter: "all" })).toBe("/inbox");
    expect(routeHref({ name: "sessions", newSession: false })).toBe("/sessions");
  });

  it("encodes session references", () => {
    expect(
      routeHref({ name: "chat", ref: "desktop-opencode:ses/a b", inspector: "details" }),
    ).toBe("/sessions/desktop-opencode%3Ases%2Fa%20b?inspector=details");
    expect(
      routeHref({
        name: "chat",
        ref: "openwebui:chat_1",
        preview: "reports/report.html",
      }),
    ).toBe(
      "/sessions/openwebui%3Achat_1?preview=reports%2Freport.html",
    );
    expect(sessionPreviewHref("desktop-opencode:ses_auth", "status.ts")).toBe(
      "/sessions/desktop-opencode%3Ases_auth?preview=status.ts",
    );
    expect(
      parseRouteHref("/sessions/openwebui%3Achat_1?preview=reports%2Freport.html"),
    ).toMatchObject({ name: "chat", preview: "reports/report.html" });
  });

  it("routes standalone file views from session and path query params", () => {
    expect(fileViewHref("desktop-opencode:ses_auth", "src/status.ts")).toBe(
      "/file?session=desktop-opencode%3Ases_auth&path=src%2Fstatus.ts",
    );
    expect(
      parseRoute(
        "/file",
        "?session=desktop-opencode%3Ases_auth&path=status.ts",
      ),
    ).toEqual({
      name: "file",
      ref: "desktop-opencode:ses_auth",
      path: "status.ts",
    });
    expect(parseRoute("/file", "?session=x&path=..%2Fsecret")).toBeNull();
    expect(parseRoute("/file", "?path=plan.md")).toBeNull();
    expect(parseRoute("/file/extra", "?session=x&path=plan.md")).toBeNull();
  });
});

describe("isInternalNext", () => {
  it("accepts app paths and rejects external or login loops", () => {
    expect(isInternalNext("/sessions/abc")).toBe(true);
    expect(isInternalNext("/search?q=auth")).toBe(true);
    expect(isInternalNext("https://evil.example")).toBe(false);
    expect(isInternalNext("//evil.example/sessions")).toBe(false);
    expect(isInternalNext("/login")).toBe(false);
    expect(isInternalNext("/login?next=%2Fsessions")).toBe(false);
    expect(isInternalNext("/nope")).toBe(false);
  });
});
