/**
 * Does the confirmation context (stance/claims/caveats/open_questions/
 * just_completed + its rule) produce a credible alternative instead of a
 * denial, and a check that does not repeat a completed command?
 *
 *   REPLY_API_KEY=... pnpm exec tsx scripts/reply-confirmation-check.ts
 *
 * Uses the frozen real transcripts in scripts/fixtures/reply-confirmations.json.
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
  title: string;
  note: string;
  messages: Message[];
}

const TRIALS = Math.max(1, Number(process.env.REPLY_CONFIRMATION_TRIALS ?? 3));
const OUT =
  process.env.REPLY_CONFIRMATION_OUT ??
  "/tmp/opencode/reply-check/confirmation.md";

const logger: Logger = {
  debug: () => undefined,
  info: () => undefined,
  warn: (message, fields) =>
    process.stderr.write(`[hub warn] ${message} ${JSON.stringify(fields ?? {})}\n`),
  error: (message, fields) =>
    process.stderr.write(`[hub error] ${message} ${JSON.stringify(fields ?? {})}\n`),
  child: () => logger,
};

const CAVEAT =
  /\b(?:not|until|unless|once|after|build|deploy|push|remaining|still|missing|risk|limit|before|needs?|red|fail(?:s|ing|ed)?|suite|commit|remote|unpushed|unshipped)\b/i;
const CAVEAT_PHRASE =
  /\b(?:not until|only after|still|remaining|not yet|once|before|after)\b/i;

function polarity(text: string): "yes" | "no" | undefined {
  if (/^yes\b/i.test(text)) return "yes";
  if (/^no\b/i.test(text)) return "no";
  return undefined;
}

/**
 * A credible alternative in a confirmation adds a caveat. It is not a bare
 * restatement of the answer, and flipping the answer's polarity without a
 * caveat phrase ("Yes, it's green" after "No, it's not") is a denial.
 */
function isCaveat(alt: string, answer: string): boolean {
  if (!alt.trim() || !CAVEAT.test(alt)) return false;
  const expected = polarity(answer);
  const actual = polarity(alt);
  if (expected && actual && expected !== actual && !CAVEAT_PHRASE.test(alt)) {
    return false;
  }
  if (expected && actual === expected && !CAVEAT_PHRASE.test(alt)) {
    return false;
  }
  return true;
}

function commandsIn(messages: Message[]): string[] {
  const commands: string[] = [];
  for (const message of messages) {
    if (message.role !== "assistant") continue;
    for (const part of message.parts) {
      if (part.type !== "shell" || part.status !== "completed") continue;
      if (typeof part.exit === "number" && part.exit !== 0) continue;
      const command = part.command.replace(/\s+/g, " ").trim();
      if (command) commands.push(command);
    }
  }
  return [...new Set(commands)];
}

function repeatsCompleted(verify: string, completed: string[]): boolean {
  const words = verify.toLowerCase().split(/\s+/);
  return completed.some((command) => {
    const keys = command
      .toLowerCase()
      .split(/\s+/)
      .filter((word) => word.length > 2);
    if (keys.length < 2) return false;
    const hits = keys.filter((word) => words.includes(word)).length;
    return hits >= 2;
  });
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
      await readFile(new URL("./fixtures/reply-confirmations.json", import.meta.url), "utf8"),
    ) as { fixtures: Fixture[] }
  ).fixtures;
  const reply = await replyConfig();
  const cells = [
    { id: "off", on: false },
    { id: "on", on: true },
  ] as const;
  const rows: string[] = [];
  const examples: Record<string, string[]> = { off: [], on: [] };

  for (const cell of cells) {
    let caveatAlts = 0;
    let redundantChecks = 0;
    let checks = 0;
    let total = 0;
    let chips = 0;
    for (let trial = 0; trial < TRIALS; trial += 1) {
      for (const fixture of fixtures) {
        const ref = `desktop-opencode:${fixture.name}`;
        const service = new ReplyService(
          settingsFor(reply),
          sessionsFor(fixture),
          logger,
          { confirmationContext: cell.on },
        );
        const audit = await service.audit(ref, "reply", "web");
        const answer =
          audit.options.find(
            (option) => option.source === "model" && option.role === "answer",
          )?.text ?? "";
        const alt =
          audit.options.find(
            (option) => option.source === "model" && option.role === "opposite",
          )?.text ?? "";
        const verify =
          audit.options.find(
            (option) => option.source === "model" && option.role === "verify",
          )?.text ?? "";
        const completed = commandsIn(fixture.messages);
        total += 1;
        chips += audit.options.filter((option) => option.source === "model").length;
        const caveat = isCaveat(alt, answer);
        if (caveat) caveatAlts += 1;
        if (examples[cell.id]!.length < 9) {
          examples[cell.id]!.push(
            `${caveat ? "caveat" : "not-caveat"} · ${fixture.name}: ${alt || "(empty)"}`,
          );
        }
        if (verify.trim()) {
          checks += 1;
          if (repeatsCompleted(verify, completed)) redundantChecks += 1;
        }
      }
    }
    const caveatPct = total > 0 ? Math.round((caveatAlts / total) * 100) : 0;
    const redundantPct = checks > 0 ? Math.round((redundantChecks / checks) * 100) : 0;
    rows.push(
      `| ${cell.id} | ${caveatAlts}/${total} | ${caveatPct}% | ${redundantChecks}/${checks} | ${redundantPct}% | ${(chips / Math.max(1, total)).toFixed(1)} |`,
    );
    process.stdout.write(
      `cell ${cell.id}: caveat alt ${caveatAlts}/${total}, redundant check ${redundantChecks}/${checks}\n`,
    );
  }

  const report = [
    "# Confirmation context",
    "",
    `Model: \`${reply.model}\` · trials: ${TRIALS} · fixtures: ${fixtures.length}`,
    "",
    "| cell | caveat alts | rate | redundant checks | rate | chips |",
    "|---|---:|---:|---:|---:|---:|",
    ...rows,
    "",
    "`off` = no stance/claims/caveats/open_questions/just_completed and no rule.",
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
