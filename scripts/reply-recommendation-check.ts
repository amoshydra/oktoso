/**
 * 2x2 for `recommendation_action`: does the context block, the prompt rule,
 * or both change the failure answer from a meta line to a route?
 *
 *   REPLY_API_KEY=... pnpm exec tsx scripts/reply-recommendation-check.ts
 *
 * Reads the frozen fixtures in `scripts/fixtures/reply-failures.json`
 * (sanitised real transcripts). Writes a report to
 * `REPLY_RECOMMENDATION_OUT` (default /tmp/opencode/reply-check/recommendation.md).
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
import type { AssistantSettingsService } from "../packages/hub/src/services/assistant-settings";
import { ReplyService } from "../packages/hub/src/services/reply-service";
import type { SessionService } from "../packages/hub/src/services/session-service";

interface Fixture {
  name: string;
  note: string;
  title: string;
  messages: Message[];
}

const TRIALS = Math.max(1, Number(process.env.REPLY_RECOMMENDATION_TRIALS ?? 3));
const OUT =
  process.env.REPLY_RECOMMENDATION_OUT ??
  "/tmp/opencode/reply-check/recommendation.md";

const logger: Logger = {
  debug: () => undefined,
  info: () => undefined,
  warn: (message, fields) =>
    process.stderr.write(`[hub warn] ${message} ${JSON.stringify(fields ?? {})}\n`),
  error: (message, fields) =>
    process.stderr.write(`[hub error] ${message} ${JSON.stringify(fields ?? {})}\n`),
  child: () => logger,
};

const CELLS = [
  { id: "A", block: false, rule: false },
  { id: "B", block: false, rule: true },
  { id: "C", block: true, rule: false },
  { id: "D", block: true, rule: true },
] as const;

const META =
  /\b(safest fix|got it|thanks|that'?s all|no changes? made|nothing else|done for now)\b/i;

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
  // Prefer the imperative action; the recommendation can be a path or a label.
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
  if (!answer.trim() || META.test(answer)) return false;
  const route = tokens(routeOf(context));
  if (route.size === 0) return false;
  const answerTokens = tokens(answer);
  let overlap = 0;
  for (const word of route) if (answerTokens.has(word)) overlap += 1;
  return overlap >= 2;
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
  const key = process.env.REPLY_API_KEY;
  return {
    ...state.settings.reply,
    ...(process.env.REPLY_BASE_URL ? { baseUrl: process.env.REPLY_BASE_URL } : {}),
    ...(process.env.REPLY_MODEL ? { model: process.env.REPLY_MODEL } : {}),
    ...(key ? { apiKey: key } : {}),
    timeoutMs: 120_000,
  };
}

async function main() {
  const fixtures = (
    JSON.parse(
      await readFile(new URL("./fixtures/reply-failures.json", import.meta.url), "utf8"),
    ) as { fixtures: Fixture[] }
  ).fixtures;
  const reply = await replyConfig();
  const rows: string[] = [];
  const examples: Record<string, string[]> = {};

  for (const cell of CELLS) {
    let routes = 0;
    let total = 0;
    let chips = 0;
    examples[cell.id] = [];
    for (let trial = 0; trial < TRIALS; trial += 1) {
      for (const fixture of fixtures) {
        const ref = `desktop-opencode:${fixture.name}`;
        const service = new ReplyService(
          settingsFor(reply),
          sessionsFor(fixture),
          logger,
          {
            recommendationAction: cell.block,
            failureActionRule: cell.rule,
          },
        );
        let audit = await service.audit(ref, "reply", "web");
        for (let retry = 0; retry < 2 && !audit.raw.trim(); retry += 1) {
          await new Promise((resolve) => setTimeout(resolve, 2_000));
          audit = await service.audit(ref, "reply", "web");
        }
        const answer =
          audit.options.find(
            (option) => option.source === "model" && option.role === "answer",
          )?.text ?? "";
        total += 1;
        chips += audit.options.filter((option) => option.source === "model").length;
        if (isRoute(answer, audit.context)) {
          routes += 1;
          if (examples[cell.id]!.length < 3) {
            examples[cell.id]!.push(`${fixture.name}: ${answer}`);
          }
        }
      }
    }
    const pct = total > 0 ? Math.round((routes / total) * 100) : 0;
    rows.push(
      `| ${cell.id} | ${cell.block ? "on" : "off"} | ${cell.rule ? "on" : "off"} | ${routes}/${total} | ${pct}% | ${(chips / Math.max(1, total)).toFixed(1)} |`,
    );
    process.stdout.write(`cell ${cell.id}: ${routes}/${total} route answers (${pct}%)\n`);
  }

  const report = [
    "# recommendation_action 2x2",
    "",
    `Model: \`${reply.model}\` · trials: ${TRIALS} · fixtures: ${fixtures.length}`,
    "",
    "| cell | block | prompt rule | route answers | rate | chips |",
    "|---|---|---|---:|---:|---:|",
    ...rows,
    "",
    "A: no block, old rule · B: no block, new rule · C: block, old rule · D: block, new rule",
    "",
    "## Examples",
    "",
    ...Object.entries(examples).flatMap(([cell, items]) => [
      `### ${cell}`,
      ...(items.length ? items.map((item) => `- ${item}`) : ["- (none)"]),
      "",
    ]),
  ].join("\n");

  await mkdir(dirname(OUT), { recursive: true });
  await writeFile(OUT, report);
  process.stdout.write(`wrote ${OUT}\n`);
}

await main();
