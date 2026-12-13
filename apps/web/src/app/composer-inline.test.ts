import { describe, expect, it } from "vitest";
import type { Session } from "@amoshydra/oktoso-contracts";
import {
  filterSessions,
  inlineSegments,
  knownRefsInText,
  pickerContext,
  referenceToken,
  relayCommand,
  sessionMatches,
} from "./composer-inline";

function makeSession(
  overrides: Partial<Session> & { ref: string; title: string },
): Session {
  return {
    providerID: "desktop-opencode",
    nativeID: "ses_test",
    project: "gateway",
    status: "idle",
    unread: false,
    updatedAt: 1,
    createdAt: 1,
    ...overrides,
  };
}

const current = makeSession({
  ref: "desktop-opencode:ses_auth",
  nativeID: "ses_auth",
  title: "Fix auth race in gateway",
  project: "oktoso",
});
const peer = makeSession({
  ref: "desktop-opencode:ses_index",
  nativeID: "ses_index",
  title: "Refactor session index",
  project: "gateway",
});
const notes = makeSession({
  ref: "termux:ses_notes",
  providerID: "termux",
  nativeID: "ses_notes",
  title: "Draft release notes",
  project: "docs",
});

describe("relayCommand", () => {
  it("matches /relay at the start with an argument space", () => {
    expect(relayCommand("/relay ")).toEqual({
      start: 7,
      end: 7,
      query: "",
      hasBody: false,
    });
    expect(relayCommand("  /relay termux:ses_notes hello")).toEqual({
      start: 9,
      end: 25,
      query: "termux:ses_notes",
      hasBody: true,
    });
  });

  it("requires the argument space and the start of the message", () => {
    expect(relayCommand("/relay")).toBeUndefined();
    expect(relayCommand("/relayme ")).toBeUndefined();
    expect(relayCommand("hey /relay desktop-opencode:ses_index")).toBeUndefined();
    expect(relayCommand("```\n/relay desktop-opencode:ses_index\n```")).toBeUndefined();
  });

  it("keeps the body after the target token", () => {
    const command = relayCommand("/relay termux:ses_notes\nline two");
    expect(command?.hasBody).toBe(true);
    expect(command?.end).toBe("/relay termux:ses_notes".length);
  });
});

describe("referenceToken", () => {
  const draft = "hey, check session @auth looks wrong";

  it("matches the token that contains the caret", () => {
    const at = draft.indexOf("@auth");
    expect(referenceToken(draft, at + 1)).toMatchObject({
      start: at,
      end: at + 5,
      query: "auth",
    });
    expect(referenceToken(draft, at + 5)).toMatchObject({
      start: at,
      end: at + 5,
      query: "auth",
    });
  });

  it("ignores the caret before the @ and outside the token", () => {
    const at = draft.indexOf("@auth");
    expect(referenceToken(draft, at)).toBeUndefined();
    expect(referenceToken(draft, at + 6)).toBeUndefined();
    expect(referenceToken(draft, draft.length)).toBeUndefined();
  });

  it("accepts a token at the start and inside brackets", () => {
    expect(referenceToken("@", 1)).toEqual({ start: 0, end: 1, query: "" });
    expect(referenceToken("(@auth)", 3)).toMatchObject({ query: "auth" });
  });

  it("rejects emails and selects the nearest token", () => {
    expect(referenceToken("mail foo@bar now", 10)).toBeUndefined();
    const two = "look at @one and @two";
    const second = two.lastIndexOf("@two");
    expect(referenceToken(two, second + 4)).toMatchObject({
      start: second,
      query: "two",
    });
  });
});

describe("pickerContext", () => {
  it("prefers the relay command while the caret is in its target", () => {
    const draft = "/relay desktop-opencode:ses_index";
    expect(pickerContext(draft, 10)).toMatchObject({ mode: "relay" });
    expect(pickerContext("/relay termux:ses_notes hello", 30)).toBeUndefined();
    expect(pickerContext("check @auth", 10)).toMatchObject({
      mode: "reference",
    });
  });
});

describe("sessionMatches", () => {
  const sessions = [current, peer, notes];

  it("filters by title, project, provider, or ref", () => {
    expect(
      sessions.filter((item) => sessionMatches(item, "session index")),
    ).toEqual([peer]);
    expect(sessions.filter((item) => sessionMatches(item, "termux"))).toEqual([
      notes,
    ]);
    expect(
      sessions.filter((item) => sessionMatches(item, "desktop-opencode:index")),
    ).toEqual([peer]);
    expect(sessionMatches(peer, "desktop-opencode:")).toBe(true);
    expect(sessionMatches(notes, "desktop-opencode:")).toBe(false);
  });

  it("relay excludes the current session but reference includes it", () => {
    expect(
      filterSessions(sessions, "", "relay", current.ref).map((item) => item.ref),
    ).toEqual([peer.ref, notes.ref]);
    expect(
      filterSessions(sessions, "", "reference", current.ref).map(
        (item) => item.ref,
      ),
    ).toEqual([current.ref, peer.ref, notes.ref]);
  });
});

describe("inlineSegments", () => {
  it("marks the relay target and leaves the command text plain", () => {
    const draft = "/relay desktop-opencode:ses_index ship it";
    expect(
      inlineSegments(draft, {
        relay: { start: 7, end: 33, state: "valid" },
        refs: [peer.ref],
      }),
    ).toEqual([
      { text: "/relay ", kind: "text" },
      { text: "desktop-opencode:ses_index", kind: "relay-valid" },
      { text: " ship it", kind: "text" },
    ]);
  });

  it("underlines known refs in prose but not in code", () => {
    const draft =
      "check desktop-opencode:ses_index\n`desktop-opencode:ses_index`\n```\ntermux:ses_notes\n```";
    expect(
      inlineSegments(draft, { refs: [peer.ref, notes.ref] }),
    ).toEqual([
      { text: "check ", kind: "text" },
      { text: "desktop-opencode:ses_index", kind: "reference" },
      { text: "\n`desktop-opencode:ses_index`\n```\ntermux:ses_notes\n```", kind: "text" },
    ]);
  });

  it("requires token boundaries and prefers the longest ref", () => {
    expect(knownRefsInText("xdesktop-opencode:ses_index", [peer.ref])).toEqual(
      [],
    );
    expect(
      knownRefsInText("desktop-opencode:ses_index,", [peer.ref]).map(
        (item) => item.ref,
      ),
    ).toEqual([peer.ref]);
    expect(
      knownRefsInText("termux:ses_notes", ["termux:ses_note", notes.ref]).map(
        (item) => item.ref,
      ),
    ).toEqual([notes.ref]);
  });

  it("does not double-mark a relay target that is also a known ref", () => {
    const draft = "/relay termux:ses_notes hello";
    expect(
      inlineSegments(draft, {
        relay: { start: 7, end: 23, state: "pending" },
        refs: [notes.ref],
      }),
    ).toEqual([
      { text: "/relay ", kind: "text" },
      { text: "termux:ses_notes", kind: "relay-pending" },
      { text: " hello", kind: "text" },
    ]);
  });

  it("reuses one refs array across calls without stale match state", () => {
    const refs = [peer.ref, notes.ref];
    const first = knownRefsInText(
      `${peer.ref} and ${notes.ref}`,
      refs,
    );
    // A global RegExp keeps `lastIndex`; the second call must start over.
    const second = knownRefsInText(
      `${peer.ref} and ${notes.ref}`,
      refs,
    );
    expect(second).toEqual(first);
    expect(second.map((item) => item.ref)).toEqual([peer.ref, notes.ref]);
    expect(
      knownRefsInText(`${notes.ref} then ${peer.ref}`, refs).map(
        (item) => item.ref,
      ),
    ).toEqual([notes.ref, peer.ref]);
  });
});
