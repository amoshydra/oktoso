/**
 * Failure-alternative check: does the opposite become a different repair
 * route instead of "leave it and report" or a verification?
 *
 *   pnpm exec tsx scripts/reply-failure-alt-check.ts
 *
 * Reads scripts/fixtures/reply-failures.json; writes REPLY_FAILURE_ALT_OUT
 * (default /tmp/opencode/reply-check/failure-alt.md).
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
  note: string;
  title: string;
  messages: Message[];
}

const OUT =
  process.env.REPLY_FAILURE_ALT_OUT ??
  "/tmp/opencode/reply-check/failure-alt.md";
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

const CHECK = /^(?:verify|check|confirm|rerun|re-run|test|inspect|read)\b/i;
const META_REPORT = /^(?:report|summari[sz]e|describe|explain|state|note)\b/i;
const DECLINE =
  /^(?:leave|keep|do nothing|don'?t|do not|skip|report|accept|ignore)\b/i;
const REPAIR =
  /\b(?:change|fix|update|make|give|delete|add|remove|rename|filter|set|use|replace|rewrite|patch|apply|revert|implement)\b/i;
const ROUTE_VERB =
  /^(?:change|make|give|delete|use|remove|add|fix|rename|update|set|replace|write|filter|handle|validate|round|strip|trim|split|join|encode|decode|parse|sort|order|install|pin|revert|commit|merge|apply|restore|reset|move|copy|create|implement|switch)\b/i;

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
    .split(/[—–:;]/)[0]!
    .trim();
}

function isRoute(answer: string, context: string): boolean {
  if (!answer.trim() || CHECK.test(answer) || META_REPORT.test(answer)) {
    return false;
  }
  if (!ROUTE_VERB.test(answer)) return false;
  const route = tokens(routeOf(context));
  if (route.size === 0) return false;
  const answerTokens = tokens(answer);
  for (const word of route) if (answerTokens.has(word)) return true;
  return false;
}

function alternateRoutes(context: string): string[] {
  const rows = context.split("\n");
  const start = rows.findIndex((row) => row.startsWith("  alternate_routes:"));
  if (start < 0) return [];
  const result: string[] = [];
  for (let index = start + 1; index < rows.length; index += 1) {
    const row = rows[index]!;
    if (!row.startsWith("    - ")) break;
    result.push(row.slice(6).trim());
  }
  return result;
}

function isRepair(text: string): boolean {
  if (!text.trim() || CHECK.test(text) || META_REPORT.test(text)) return false;
  return !DECLINE.test(text) || REPAIR.test(text);
}

function jaccard(left: string, right: string): number {
  const a = tokens(left);
  const b = tokens(right);
  if (a.size === 0 && b.size === 0) return 0;
  const intersection = [...a].filter((token) => b.has(token)).length;
  const union = new Set([...a, ...b]).size;
  return union === 0 ? 0 : intersection / union;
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
  ) as { settings: { reply: AssistantConfig["reply"] } };
  const rawKey = state.settings.reply.apiKey ?? "";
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
    ...state.settings.reply,
    ...(process.env.REPLY_BASE_URL ? { baseUrl: process.env.REPLY_BASE_URL } : {}),
    ...(process.env.REPLY_MODEL ? { model: process.env.REPLY_MODEL } : {}),
    apiKey: process.env.REPLY_API_KEY ?? apiKey,
    timeoutMs: 120_000,
  };
}

const fixtures = (
  JSON.parse(
    await readFile(
      new URL("./fixtures/reply-failures.json", import.meta.url),
      "utf8",
    ),
  ) as { fixtures: Fixture[] }
).fixtures;
const reply = await replyConfig();

const lines: string[] = [
  "# Failure alternatives",
  "",
  `Model: \`${reply.model}\` · fixtures: ${fixtures.length}`,
  "",
  "| fixture | answer | route | opposite | alt repair | alt distinct | alternate_routes |",
  "|---|---|---|---|---|---|---|",
];
let answerRoutes = 0;
let altPresent = 0;
let altRepairs = 0;
let altDistinct = 0;
let valid = 0;

for (const [index, fixture] of fixtures.entries()) {
  if (index > 0) await sleep(5_000);
  let service = new ReplyService(
    settingsFor(reply),
    sessionsFor(fixture),
    logger,
    { recommendationAction: true, failureActionRule: true },
  );
  let audit = await service.audit(
    `desktop-opencode:${fixture.name}`,
    "reply",
    "web",
  );
  for (
    let retry = 0;
    retry < 3 &&
    audit.options.filter((option) => option.source === "model").length === 0;
    retry += 1
  ) {
    await sleep(10_000);
    service = new ReplyService(
      settingsFor(reply),
      sessionsFor(fixture),
      logger,
      { recommendationAction: true, failureActionRule: true },
    );
    audit = await service.audit(
      `desktop-opencode:${fixture.name}`,
      "reply",
      "web",
    );
  }
  const model = audit.options.filter((option) => option.source === "model");
  if (model.length === 0) {
    lines.push(`| ${fixture.name} | generation failed (429?) | — | — | — | — |`);
    continue;
  }
  valid += 1;
  const answer =
    model.find((option) => option.role === "answer")?.text ?? "";
  const opposite =
    model.find((option) => option.role === "opposite")?.text ?? "";
  const alternates = alternateRoutes(audit.context);
  const route = isRoute(answer, audit.context);
  const repair = isRepair(opposite);
  const distinct = Boolean(opposite) && jaccard(answer, opposite) < 0.5;
  if (route) answerRoutes += 1;
  if (opposite) altPresent += 1;
  if (repair) altRepairs += 1;
  if (distinct) altDistinct += 1;
  lines.push(
    `| ${fixture.name} | ${answer.slice(0, 120) || "(empty)"} | ${route ? "yes" : "no"} | ${opposite || "(empty)"} | ${repair ? "yes" : "no"} | ${distinct ? "yes" : "no"} | ${alternates.join("; ") || "(none)"} |`,
  );
}

lines.push(
  "",
  "## Aggregate",
  "",
  `- Valid fixtures: **${valid}/${fixtures.length}**.`,
  `- Answer is a route: **${answerRoutes}/${valid}**.`,
  `- Opposite present: **${altPresent}/${valid}**.`,
  `- Opposite is a repair: **${altRepairs}/${valid}**.`,
  `- Opposite is distinct from the answer: **${altDistinct}/${valid}**.`,
  "",
);

await mkdir(dirname(OUT), { recursive: true });
await writeFile(OUT, lines.join("\n"));
process.stdout.write(`wrote ${OUT}\n`);
