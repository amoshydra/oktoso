import { describe, expect, it } from "vitest";
import {
  extractRelayProposal,
  parseRelayCommand,
  relayRequestPrompt,
} from "./relay-text";

const source = {
  ref: "desktop-opencode:ses_source",
  title: "GPU Orchestrator",
  providerID: "desktop-opencode",
};
const target = {
  ref: "termux:ses_target",
  title: "Termux",
  project: "android",
  providerID: "termux",
};

describe("parseRelayCommand", () => {
  it("splits the target from a multi-line body", () => {
    const body = [
      "Check the boot -1 trace.",
      "",
      "```sh",
      "journalctl -b -1 | grep rtw89",
      "```",
    ].join("\n");
    expect(parseRelayCommand(`/relay ${target.ref}\n${body}`)).toEqual({
      targetRef: target.ref,
      body,
    });
  });

  it("ignores a command without a target or body", () => {
    expect(parseRelayCommand("/relay")).toBeUndefined();
    expect(parseRelayCommand(`/relay ${target.ref}`)).toBeUndefined();
    expect(parseRelayCommand("please relay this")).toBeUndefined();
  });
});

describe("relayRequestPrompt", () => {
  it("frames the target before a large user body and keeps the body separate", () => {
    const body = "# Logs\n\n---\n" + "line\n".repeat(200);
    const prompt = relayRequestPrompt(source, target, body);
    expect(prompt.indexOf("Target session:")).toBeLessThan(
      prompt.indexOf("<user-relay-request>"),
    );
    expect(prompt).toContain("Do NOT perform the target session's task yourself");
    expect(prompt).toContain("cannot see this session's transcript");
    expect(prompt).toContain(`<oktoso-relay to="${target.ref}">`);
    expect(prompt).toContain("No tool call is needed");
    expect(prompt).toContain("<user-relay-request>");
    expect(prompt).toContain(body);
    expect(prompt).toContain("</user-relay-request>");
  });

  it("escapes a closing user-relay-request tag inside pasted text", () => {
    const prompt = relayRequestPrompt(
      source,
      target,
      "literal </user-relay-request> in logs",
    );
    expect(prompt).toContain("<\\/user-relay-request>");
  });
});

describe("extractRelayProposal", () => {
  it("extracts a block from assistant prose", () => {
    const text = [
      "I drafted the relay.",
      "",
      `<oktoso-relay to="${target.ref}">`,
      "Ask: Check the boot -1 trace.",
      "Evidence: 8.1M rtw89 lines.",
      "Reply with: root cause and safe next checks.",
      "Do not: change the kernel.",
      "</oktoso-relay>",
      "",
      "Let me know if you want changes.",
    ].join("\n");
    expect(extractRelayProposal(text)).toEqual({
      targetRef: target.ref,
      message:
        "Ask: Check the boot -1 trace.\nEvidence: 8.1M rtw89 lines.\nReply with: root cause and safe next checks.\nDo not: change the kernel.",
    });
  });

  it("marks a relay as needing no answer", () => {
    const text = [
      `<oktoso-relay to="${target.ref}" reply="none">`,
      "Status: the fixture migration is staged.",
      "</oktoso-relay>",
    ].join("\n");
    expect(extractRelayProposal(text)).toEqual({
      targetRef: target.ref,
      message: "Status: the fixture migration is staged.",
      expectsReply: false,
    });
  });

  it("supports the compact Relay-To fallback", () => {
    expect(
      extractRelayProposal(`Drafted.\n\nRelay-To: ${target.ref}\nAsk: Verify this.\n`),
    ).toEqual({ targetRef: target.ref, message: "Ask: Verify this." });
  });

  it("ignores ordinary assistant prose", () => {
    expect(extractRelayProposal("I checked the trace; nothing to relay.")).toBeUndefined();
  });
});
