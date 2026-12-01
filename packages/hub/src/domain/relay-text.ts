import type { Session } from "@amoshydra/oktoso-contracts";

export interface RelayCommand {
  targetRef: string;
  body: string;
}

export type RelaySession = Pick<
  Session,
  "ref" | "title" | "project" | "providerID"
>;

function oneLine(value: string): string {
  return value.replace(/\s+/g, " ").trim();
}

/** `/relay provider:ses_… <multi-line body>` — the ref never contains spaces. */
export function parseRelayCommand(text: string): RelayCommand | undefined {
  const match = /^\s*\/relay\s+(\S+)\s+([\s\S]+)$/i.exec(text);
  if (!match?.[1]) return undefined;
  const body = (match[2] ?? "").trim();
  if (!body) return undefined;
  return { targetRef: match[1], body };
}

function escapeClosingTag(value: string, tag: string): string {
  return value.replace(new RegExp(`</${tag}>`, "gi"), `<\\/${tag}>`);
}

/**
 * The expansion is top-framed so the source agent knows it is drafting for a
 * peer before it reads a potentially huge multi-line request. The user's body
 * is wrapped separately so pasted Markdown cannot collide with the rules.
 */
export function relayRequestPrompt(
  source: RelaySession,
  target: RelaySession,
  body: string,
): string {
  const sourceName = oneLine(source.title) || source.ref;
  const targetName = oneLine(target.title) || target.ref;
  const targetMeta = [target.project, target.providerID]
    .filter((value): value is string => Boolean(value))
    .join(" · ");
  const request = escapeClosingTag(body, "user-relay-request");
  return [
    "[Oktoso Hub — Draft a Peer Relay]",
    `Source session: ${JSON.stringify(sourceName)} (${source.ref})`,
    `Target session: ${JSON.stringify(targetName)} (${target.ref})${targetMeta ? ` · ${targetMeta}` : ""}`,
    "",
    "Rules:",
    "1. Do NOT perform the target session's task yourself.",
    '2. The target session cannot see this session\'s transcript. Pull the relevant facts, IDs, paths, or findings from this session so the message is self-contained.',
    "3. The owner must approve the relay before it is sent. Do not claim the owner already approved it.",
    "4. No tool call is needed. If you want to send this relay, include this block in your response and the hub will create an approval card automatically.",
    "5. If this relay is informational and needs no answer, add reply=\"none\" to the opening tag so the target does not answer it.",
    "",
    `<oktoso-relay to="${target.ref}">`,
    "Ask: <the question or action in 1–3 sentences>",
    "Evidence: <exact facts, IDs, or log lines from this session>",
    "Reply with: <the facts or format you need back>",
    "Do not: <side effects or edits to avoid>",
    "</oktoso-relay>",
    "",
    "The user's relay request follows.",
    "",
    "<user-relay-request>",
    request,
    "</user-relay-request>",
  ].join("\n");
}

export interface RelayProposal {
  targetRef: string;
  message: string;
  /** False when the sender marked the relay as needing no answer. */
  expectsReply?: boolean;
}

const PROPOSAL_BLOCK =
  /<oktoso-relay\b[^>]*\bto\s*=\s*["']([^"']+)["'][^>]*>([\s\S]*?)<\/oktoso-relay>/i;
const PROPOSAL_LINE = /^\s*(?:>\s*)?(?:Relay-To|Handoff-To):\s*`?(\S+?)`?\s*$/i;

function trimBlock(value: string): string {
  return value.replace(/^\s+|\s+$/g, "").slice(0, 8_000);
}

/** Extract a `<oktoso-relay to="…">…</oktoso-relay>` proposal. */
export function extractRelayProposal(text: string): RelayProposal | undefined {
  if (!/oktoso-relay|Relay-To:/i.test(text)) return undefined;
  const block = PROPOSAL_BLOCK.exec(text);
  if (block?.[1]) {
    const message = trimBlock(block[2] ?? "");
    if (message) {
      const opening = /<oktoso-relay\b[^>]*>/i.exec(text)?.[0] ?? "";
      const expectsReply = /\breply\s*=\s*["'](?:none|no|false)["']/i.test(
        opening,
      )
        ? false
        : undefined;
      return {
        targetRef: block[1],
        message,
        ...(expectsReply === false ? { expectsReply: false } : {}),
      };
    }
  }
  // A compact fallback for agents that cannot emit a multi-line XML block.
  const lines = text.replace(/\r\n/g, "\n").split("\n");
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const match = PROPOSAL_LINE.exec(lines[index] ?? "");
    if (!match?.[1]) continue;
    const message = trimBlock(lines.slice(index + 1).join("\n"));
    if (message) return { targetRef: match[1], message };
  }
  return undefined;
}
