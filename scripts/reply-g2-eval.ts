/**
 * G2-weighted reply eval: generate the real suggestions for frozen proposal
 * moments and score only the first three chips — the ones the glasses show.
 * A chip that fits 54 characters is one-tap; a longer one opens REVIEW.
 *
 *   pnpm exec tsx scripts/reply-g2-eval.ts
 *
 * Fixtures: scripts/fixtures/reply-proposals.json (sanitised).
 * Report: REPLY_G2_OUT (default /tmp/opencode/reply-check/g2.md).
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname } from "node:path";
import type {
  AssistantConfig,
  Message,
  MessagePage,
  Session,
} from "@amoshydra/oktoso-contracts";
import type { Logger } from "../packages/hub/src/lib/logger";
import { createSecretBox } from "../packages/hub/src/lib/secret-box";
import type { AssistantSettingsService } from "../packages/hub/src/services/assistant-settings";
import { ReplyService } from "../packages/hub/src/services/reply-service";
import type { SessionService } from "../packages/hub/src/services/session-service";

interface Fixture {
  name: string;
  title: string;
  note: string;
  expect?: { primary?: string[]; alternatives?: string[] };
  messages: Message[];
}

const TRIALS = Math.max(1, Number(process.env.REPLY_G2_TRIALS ?? 3));
const OUT =
  process.env.REPLY_G2_OUT ?? "/tmp/opencode/reply-check/g2.md";
const ROLE_ORDER = ["answer", "opposite", "ask", "next", "verify", "extend"];
const ONE_TAP_CHARS = 54;
const HARD_CHARS = 160;
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

const logger: Logger = {
  debug: () => undefined,
  info: () => undefined,
  warn: (message, fields) =>
    process.stderr.write(`[hub warn] ${message} ${JSON.stringify(fields ?? {})}\n`),
  error: (message, fields) =>
    process.stderr.write(`[hub error] ${message} ${JSON.stringify(fields ?? {})}\n`),
  child: () => logger,
};

const STOP = new Set([
  "the",
  "and",
  "for",
  "with",
  "that",
  "this",
  "from",
  "into",
  "about",
  "your",
  "have",
  "will",
  "should",
  "would",
  "change",
  "make",
  "test",
  "tests",
  "code",
  "file",
  "files",
]);

const META =
  /\b(safest fix|got it|thanks|that'?s all|no changes? made|nothing else|done for now)\b/i;
const CLOSER =
  /^(?:done|that'?s all(?: for now)?|nothing else(?: for now)?|done for now|no changes? (?:made|needed))[.!]*$/i;

function tokens(text: string): Set<string> {
  return new Set(
    text
      .toLowerCase()
      .replace(/[^a-z0-9._/-]+/g, " ")
      .split(/\s+/)
      .filter((word) => word.length >= 4 && !STOP.has(word)),
  );
}

function routeOf(context: string): string {
  const rows = context.split("\n");
  const line =
    rows.find((row) => row.startsWith("  recommendation_action:")) ??
    rows.find((row) => row.startsWith("  recommendation:"));
  if (!line) return "";
  return line
    .replace(/^  recommendation(?:_action)?:\s*/, "")
    .replace(/[:\s]+$/, "")
    .trim();
}

function matchesAny(text: string, keywords: string[]): string[] {
  const lower = text.toLowerCase();
  return keywords.filter((keyword) => lower.includes(keyword.toLowerCase()));
}

function settingsFor(reply: AssistantConfig["reply"]): AssistantSettingsService {
  return {
    config: () => ({
      agent: {
        enabled: false,
        baseUrl: "",
        model: "",
        timeoutMs: 90_000,
        maxContextMessages: 20,
        allowWrite: false,
      },
      reply,
      transcription: {
        enabled: false,
        baseUrl: "",
        model: "",
        timeoutMs: 1_000,
      },
    }),
  } as unknown as AssistantSettingsService;
}

function sessionsFor(fixture: Fixture): SessionService {
  const ref = `desktop-opencode:${fixture.name}`;
  const session: Session = {
    ref,
    providerID: "desktop-opencode",
    nativeID: fixture.name,
    title: fixture.title,
    status: "idle",
    createdAt: fixture.messages[0]?.createdAt ?? 0,
    updatedAt: fixture.messages.at(-1)?.createdAt ?? 0,
    unread: false,
  };
  return {
    messages: async (_ref: string, query?: { order?: "asc" | "desc" }) => {
      const data = [...fixture.messages];
      return {
        data: query?.order === "desc" ? data.reverse() : data,
        cursor: { next: null, previous: null },
      } satisfies MessagePage;
    },
    cachedSession: () => session,
  } as unknown as SessionService;
}

async function replyConfig(): Promise<AssistantConfig["reply"]> {
  const state = JSON.parse(
    await readFile(`${homedir()}/.local/state/oktoso/state.json`, "utf8"),
  ) as {
    settings: {
      reply: AssistantConfig["reply"];
      g2Reply?: AssistantConfig["reply"];
    };
  };
  const reply = state.settings.g2Reply ?? state.settings.reply;
  const rawKey = reply.apiKey ?? "";
  let apiKey = rawKey;
  if (rawKey) {
    try {
      const hub = JSON.parse(
        await readFile(`${homedir()}/.config/oktoso/hub.config.json`, "utf8"),
      ) as { token?: string };
      if (hub.token) {
        const box = createSecretBox(hub.token);
        if (box.isSealed(rawKey)) apiKey = box.open(rawKey) ?? "";
      }
    } catch {
      // Leave the key as-is; the model will report the auth failure.
    }
  }
  return {
    ...reply,
    ...(process.env.REPLY_BASE_URL ? { baseUrl: process.env.REPLY_BASE_URL } : {}),
    ...(process.env.REPLY_MODEL ? { model: process.env.REPLY_MODEL } : {}),
    apiKey: process.env.REPLY_API_KEY ?? apiKey,
    timeoutMs: 120_000,
  };
}

const fixtures = (
  JSON.parse(
    await readFile(
      new URL("./fixtures/reply-proposals.json", import.meta.url),
      "utf8",
    ),
  ) as { fixtures: Fixture[] }
).fixtures;
const reply = await replyConfig();

const lines: string[] = [
  "# G2-weighted reply eval",
  "",
  `Model: \`${reply.model}\` · trials: ${TRIALS} · fixtures: ${fixtures.length}`,
  "",
  `Bar: the first three chips the glasses show. **${ONE_TAP_CHARS} characters or fewer is one-tap**; longer opens REVIEW (hard cap ${HARD_CHARS}).`,
  "",
];

let totalTop = 0;
let totalSend = 0;
let totalTap = 0;
let validTrials = 0;
let primaryTrials = 0;
let altTrials = 0;
let fullPrimaryTrials = 0;
let fullAltTrials = 0;
const topRoles: Record<string, number> = {};

for (const fixture of fixtures) {
  const ref = `desktop-opencode:${fixture.name}`;
  const primary = fixture.expect?.primary ?? [];
  const alternatives = fixture.expect?.alternatives ?? [];
  lines.push(`## ${fixture.name}`, "", fixture.note, "");

  for (let trial = 1; trial <= TRIALS; trial += 1) {
    if (trial > 1) await sleep(2_000);
    let service = new ReplyService(
      settingsFor(reply),
      sessionsFor(fixture),
      logger,
    );
    let audit = await service.audit(ref, "reply", "g2");
    for (
      let retry = 0;
      retry < 3 &&
      audit.options.filter((option) => option.source === "model").length === 0;
      retry += 1
    ) {
      await sleep(2_000);
      service = new ReplyService(
        settingsFor(reply),
        sessionsFor(fixture),
        logger,
      );
      audit = await service.audit(ref, "reply", "g2");
    }
    const route = routeOf(audit.context);
    const model = audit.options
      .filter((option) => option.source === "model" && option.role)
      .sort(
        (left, right) =>
          ROLE_ORDER.indexOf(left.role ?? "") -
          ROLE_ORDER.indexOf(right.role ?? ""),
      );
    if (model.length === 0) {
      lines.push(
        `### Trial ${trial}`,
        "",
        "Generation failed (no model options).",
        "",
      );
      continue;
    }
    validTrials += 1;
    const top = model.slice(0, 3);
    const topTexts = top.map((option) => option.text);
    const primaryHits = primary.filter((keyword) =>
      topTexts.some((text) => matchesAny(text, [keyword]).length > 0),
    );
    const altHits = alternatives.filter((keyword) =>
      topTexts.some((text) => matchesAny(text, [keyword]).length > 0),
    );
    const primaryCovered = primary.length === 0 || primaryHits.length > 0;
    const altCovered = alternatives.length === 0 || altHits.length > 0;
    const allTexts = model.map((option) => option.text);
    const fullPrimaryHits = primary.filter((keyword) =>
      allTexts.some((text) => matchesAny(text, [keyword]).length > 0),
    );
    const fullAltHits = alternatives.filter((keyword) =>
      allTexts.some((text) => matchesAny(text, [keyword]).length > 0),
    );
    const fullPrimaryCovered = primary.length === 0 || fullPrimaryHits.length > 0;
    const fullAltCovered =
      alternatives.length === 0 || fullAltHits.length > 0;

    lines.push(`### Trial ${trial}`, "", `Moment: \`${audit.moment.state}/${audit.moment.kind}\``);
    if (route) lines.push(`Recommendation: ${route.slice(0, 220)}`);
    lines.push(
      "",
      "| # | role | chip | chars | G2 | route |",
      "|---|---|---|---:|---|---|",
    );

    let send = 0;
    let tap = 0;
    for (const [index, option] of top.entries()) {
      const text = option.text;
      const lower = text.toLowerCase();
      const routeHits = matchesAny(lower, [...primary, ...alternatives]);
      const rejects = META.test(text) || CLOSER.test(text) || text.length > HARD_CHARS;
      const g2 = rejects ? "reject" : text.length <= ONE_TAP_CHARS ? "send" : "review";
      if (!rejects && (routeHits.length > 0 || primary.length + alternatives.length === 0)) {
        send += 1;
        if (g2 === "send") tap += 1;
      }
      const routeLabel = rejects
        ? "—"
        : routeHits.length > 0
          ? routeHits.slice(0, 2).join(", ")
          : "—";
      lines.push(
        `| ${index + 1} | ${option.role ?? "-"} | ${text} | ${text.length} | ${g2} | ${routeLabel} |`,
      );
    }

    const full = model
      .map((option) => `${option.role}: ${option.text.slice(0, 120)}`)
      .join(" · ");
    lines.push(
      "",
      `Full set: ${full || "(empty)"}`,
      "",
      `Trial summary: one-tap ${tap}/${top.length}; sendable ${send}/${top.length}; routes top3 primary ${primaryCovered ? "yes" : "no"}, alternatives ${altCovered ? "yes" : "no"}; full set primary ${fullPrimaryCovered ? "yes" : "no"}, alternatives ${fullAltCovered ? "yes" : "no"}.`,
      "",
    );

    totalTop += top.length;
    totalSend += send;
    totalTap += tap;
    if (primaryCovered) primaryTrials += 1;
    if (altCovered) altTrials += 1;
    if (fullPrimaryCovered) fullPrimaryTrials += 1;
    if (fullAltCovered) fullAltTrials += 1;
    const first = top[0]?.role ?? "none";
    topRoles[first] = (topRoles[first] ?? 0) + 1;
  }
}

lines.push(
  "## Aggregate",
  "",
  `- Valid trials: **${validTrials}/${TRIALS}**.`,
  `- One-tap: **${totalTap}/${totalTop}** top-three chips.`,
  `- Sendable (after REVIEW if needed): **${totalSend}/${totalTop}**.`,
  `- Primary route covered: **${primaryTrials}/${validTrials}** valid trials; alternatives **${altTrials}/${validTrials}**.`,
  `- Full set: primary **${fullPrimaryTrials}/${validTrials}**, alternatives **${fullAltTrials}/${validTrials}**.`,
  `- First-chip role: ${Object.entries(topRoles)
    .map(([role, count]) => `${role} ${count}`)
    .join(", ") || "none"}.`,
  "",
  "A first chip longer than 54 characters still sends, but it needs REVIEW first. If one-tap matters on the glasses, shorten the top answer or add a G2-specific summary; the content being right is not the same as being one-tap.",
  "",
);

await mkdir(dirname(OUT), { recursive: true });
await writeFile(OUT, lines.join("\n"));
process.stdout.write(`wrote ${OUT}\n`);
