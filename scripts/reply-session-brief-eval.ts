/**
 * Session-brief A/B: replay prefixes from approved sessions and compare the
 * current prompt with the session-brief prompt. Only aggregate counts are
 * printed; the transcript text stays in memory and no report is written.
 *
 *   REPLY_BRIEF_REFS="ref1 ref2 ref3" \
 *   pnpm exec tsx scripts/reply-session-brief-eval.ts
 *
 * Labels are S1, S2, ... in input order. Never print a session ref or title.
 */
import { readFile } from "node:fs/promises";
import { homedir } from "node:os";
import type {
  AssistantConfig,
  Message,
  MessagePage,
  Session,
} from "@amoshydra/oktoso-contracts";
import type { Logger } from "../packages/hub/src/lib/logger";
import { createSecretBox } from "../packages/hub/src/lib/secret-box";
import type { AssistantSettingsService } from "../packages/hub/src/services/assistant-settings";
import {
  ReplyService,
  type ReplyFeatures,
} from "../packages/hub/src/services/reply-service";
import type { SessionService } from "../packages/hub/src/services/session-service";

const REFS = (process.env.REPLY_BRIEF_REFS ?? "").split(/[\s,]+/).filter(Boolean);
if (REFS.length === 0) throw new Error("REPLY_BRIEF_REFS is required");
const TRIALS = Math.max(1, Number(process.env.REPLY_BRIEF_TRIALS ?? 1));
const MAX = Math.max(1, Number(process.env.REPLY_BRIEF_MAX ?? 20));
const LIMIT = Math.max(10, Number(process.env.REPLY_BRIEF_LIMIT ?? 200));
const DELAY_MS = Math.max(0, Number(process.env.REPLY_BRIEF_DELAY_MS ?? 4_000));
const RETRIES = Math.max(0, Number(process.env.REPLY_BRIEF_RETRIES ?? 2));
const ROLE_ORDER = ["answer", "opposite", "ask", "next", "verify", "extend"];

const VARIANTS: Array<{ name: string; features: ReplyFeatures }> = [
  { name: "baseline", features: {} },
  { name: "brief", features: { sessionBrief: true } },
];

const STOP = new Set([
  "the", "and", "for", "with", "that", "this", "from", "into", "about",
  "your", "have", "will", "should", "would", "can", "could", "what", "how",
  "why", "does", "did", "you", "are", "was", "were", "there", "then", "than",
  "them", "they", "just", "like", "need", "want", "make", "test", "code",
  "file", "files",
]);

const QUESTION_STOP = new Set([
  ...STOP, "when", "where", "which", "who", "doing", "is", "me", "my", "it",
  "to", "of", "in", "on", "a", "an", "do", "not", "but", "ok", "okay",
  "use", "using", "these", "those", "has", "had", "our", "we", "i", "if",
  "so", "or", "at", "by", "be", "been", "being",
]);

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

let lastCall = 0;
async function throttle(): Promise<void> {
  const wait = DELAY_MS - (Date.now() - lastCall);
  if (wait > 0) await sleep(wait);
  lastCall = Date.now();
}

const logger: Logger = {
  debug: () => undefined,
  info: () => undefined,
  warn: (message, fields) =>
    process.stderr.write(`[hub warn] ${message} ${JSON.stringify(fields ?? {})}\n`),
  error: (message, fields) =>
    process.stderr.write(`[hub error] ${message} ${JSON.stringify(fields ?? {})}\n`),
  child: () => logger,
};

function textOf(message: Message | undefined): string {
  if (!message) return "";
  return (message.parts ?? [])
    .filter(
      (part): part is Extract<NonNullable<Message["parts"][number]>, { type: "text" }> =>
        part.type === "text",
    )
    .map((part) => part.text)
    .join("\n")
    .trim();
}

function normalize(text: string): string {
  return text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function tokens(text: string): Set<string> {
  return new Set(
    normalize(text)
      .split(/\s+/)
      .filter((word) => word.length >= 4 && !STOP.has(word)),
  );
}

function jaccard(left: Set<string>, right: Set<string>): number {
  if (left.size === 0 && right.size === 0) return 0;
  const intersection = [...left].filter((token) => right.has(token)).length;
  const union = new Set([...left, ...right]).size;
  return union === 0 ? 0 : intersection / union;
}

function questionMatch(actual: string, chip: string): boolean {
  if (!/\?/.test(actual) || !/\?/.test(chip)) return false;
  const words = (text: string) =>
    new Set(
      normalize(text)
        .split(" ")
        .filter((word) => word.length >= 3 && !QUESTION_STOP.has(word)),
    );
  const actualWords = words(actual);
  const chipWords = words(chip);
  if (actualWords.size === 0 || chipWords.size === 0) return false;
  return [...chipWords].some((word) => actualWords.has(word));
}

function matchLevel(
  actual: string,
  chip: string,
): "exact" | "close" | "question" | "none" {
  const a = normalize(actual);
  const c = normalize(chip);
  if (!a || !c) return "none";
  if (a === c) return "exact";
  const at = tokens(a);
  const ct = tokens(c);
  if (ct.size >= 2) {
    let covered = 0;
    for (const token of ct) if (at.has(token)) covered += 1;
    if (covered / ct.size >= 0.6) return "close";
  }
  if (at.size > 0 && ct.size > 0 && jaccard(at, ct) >= 0.45) return "close";
  const shorter = a.length <= c.length ? a : c;
  const longer = a.length <= c.length ? c : a;
  if (shorter.length >= 12 && longer.includes(shorter)) return "close";
  if (questionMatch(actual, chip)) return "question";
  return "none";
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

function sessionsFor(
  messages: Message[],
  status: Session["status"],
): SessionService {
  const ref = "desktop-opencode:prefix";
  const session: Session = {
    ref,
    providerID: "desktop-opencode",
    nativeID: "prefix",
    title: "eval",
    status,
    createdAt: messages[0]?.createdAt ?? 0,
    updatedAt: messages.at(-1)?.createdAt ?? 0,
    unread: false,
  };
  return {
    messages: async (
      _ref: string,
      query?: { order?: "asc" | "desc" },
    ): Promise<MessagePage> => {
      const data = [...messages];
      return {
        data: query?.order === "desc" ? data.reverse() : data,
        cursor: { next: null, previous: null },
      };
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
      // Leave the key as-is; the model reports auth failures.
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

async function hubGet(path: string): Promise<unknown> {
  const config = JSON.parse(
    await readFile(`${homedir()}/.config/oktoso/hub.config.json`, "utf8"),
  ) as { token: string; port?: number };
  const base = `http://127.0.0.1:${config.port ?? 8787}`;
  const response = await fetch(`${base}${path}`, {
    headers: { Authorization: `Bearer ${config.token}` },
  });
  if (!response.ok) {
    throw new Error(`hub ${path} returned ${response.status}`);
  }
  return response.json();
}

interface Aggregate {
  trials: number;
  top1: number;
  top3: number;
  full: number;
  withAsk: number;
  failed: number;
  latencyMs: number;
  contextChars: number;
  questionProne: number;
}

function empty(): Aggregate {
  return {
    trials: 0,
    top1: 0,
    top3: 0,
    full: 0,
    withAsk: 0,
    failed: 0,
    latencyMs: 0,
    contextChars: 0,
    questionProne: 0,
  };
}

function add(target: Aggregate, item: Aggregate): void {
  target.trials += item.trials;
  target.top1 += item.top1;
  target.top3 += item.top3;
  target.full += item.full;
  target.withAsk += item.withAsk;
  target.failed += item.failed;
  target.latencyMs += item.latencyMs;
  target.contextChars += item.contextChars;
  target.questionProne += item.questionProne;
}

function row(label: string, value: Aggregate): string {
  const n = value.trials || 1;
  return [
    label.padEnd(18),
    String(value.trials).padStart(4),
    String(value.top1).padStart(5),
    String(value.top3).padStart(5),
    String(value.full).padStart(5),
    String(value.withAsk).padStart(5),
    String(value.failed).padStart(5),
    String(Math.round(value.latencyMs / n)).padStart(8),
    String(Math.round(value.contextChars / n)).padStart(8),
    String(value.questionProne).padStart(10),
  ].join(" ");
}

interface Comparison {
  pairs: number;
  changed: number;
  added: number;
  removed: number;
  top1Gain: number;
  top1Loss: number;
  top3Gain: number;
  top3Loss: number;
  fullGain: number;
  fullLoss: number;
}

function emptyComparison(): Comparison {
  return {
    pairs: 0,
    changed: 0,
    added: 0,
    removed: 0,
    top1Gain: 0,
    top1Loss: 0,
    top3Gain: 0,
    top3Loss: 0,
    fullGain: 0,
    fullLoss: 0,
  };
}

function addComparison(target: Comparison, item: Comparison): void {
  target.pairs += item.pairs;
  target.changed += item.changed;
  target.added += item.added;
  target.removed += item.removed;
  target.top1Gain += item.top1Gain;
  target.top1Loss += item.top1Loss;
  target.top3Gain += item.top3Gain;
  target.top3Loss += item.top3Loss;
  target.fullGain += item.fullGain;
  target.fullLoss += item.fullLoss;
}

function comparisonRow(label: string, value: Comparison): string {
  return [
    label.padEnd(18),
    String(value.pairs).padStart(4),
    String(value.changed).padStart(7),
    String(value.added).padStart(5),
    String(value.removed).padStart(7),
    String(value.top1Gain).padStart(6),
    String(value.top1Loss).padStart(6),
    String(value.top3Gain).padStart(6),
    String(value.top3Loss).padStart(6),
    String(value.fullGain).padStart(6),
    String(value.fullLoss).padStart(6),
  ].join(" ");
}

const reply = await replyConfig();
const overall = new Map(VARIANTS.map((variant) => [variant.name, empty()]));
const overallDiff = emptyComparison();

process.stdout.write(
  `${"variant".padEnd(18)} ${"n".padStart(4)} ${"top1".padStart(5)} ${"top3".padStart(5)} ${"full".padStart(5)} ${"ask".padStart(5)} ${"fail".padStart(5)} ${"ms".padStart(8)} ${"ctx".padStart(8)} ${"q-prone".padStart(10)}\n`,
);

for (const [sessionIndex, ref] of REFS.entries()) {
  const label = `S${sessionIndex + 1}`;
  const encoded = encodeURIComponent(ref);
  const page = (await hubGet(
    `/api/v1/sessions/${encoded}/messages?limit=${LIMIT}&order=asc`,
  )) as MessagePage;
  const session = (await hubGet(`/api/v1/sessions/${encoded}`)) as {
    status?: Session["status"];
  };
  const messages = page.data;
  const status = session.status ?? "idle";
  const users = messages
    .map((message, index) => ({ index, text: textOf(message), role: message.role }))
    .filter((item) => item.role === "user" && item.text);
  const maxPrefix = Math.min(MAX, users.length - 1);

  const sessionTotals = new Map(VARIANTS.map((variant) => [variant.name, empty()]));
  const sessionDiff = emptyComparison();

  for (let k = 1; k <= maxPrefix; k += 1) {
    const target = users[k]!;
    const prefix = messages.slice(0, target.index);

    for (let trial = 1; trial <= TRIALS; trial += 1) {
      const runs = new Map<
        string,
        { top1: boolean; top3: boolean; full: boolean; ask: string }
      >();

      for (const variant of VARIANTS) {
        let audit;
        let elapsed = 0;
        for (let attempt = 0; attempt <= RETRIES; attempt += 1) {
          await throttle();
          const service = new ReplyService(
            settingsFor(reply),
            sessionsFor(prefix, status),
            logger,
            variant.features,
          );
          const started = Date.now();
          try {
            const next = await service.audit(
              "desktop-opencode:prefix",
              "reply",
              "g2",
            );
            const model = next.options.filter(
              (option) => option.source === "model" && option.role,
            );
            if (model.length > 0) {
              audit = next;
              elapsed = Date.now() - started;
              break;
            }
          } catch {
            // Retry below; the model may be warming up or rate-limited.
          }
          if (attempt < RETRIES) await sleep(5_000);
        }
        const result = sessionTotals.get(variant.name)!;
        if (!audit) {
          result.failed += 1;
          continue;
        }
        const model = audit.options
          .filter((option) => option.source === "model" && option.role)
          .sort(
            (left, right) =>
              ROLE_ORDER.indexOf(left.role ?? "") -
              ROLE_ORDER.indexOf(right.role ?? ""),
          );
        const top = model.slice(0, 3);
        if (top.length === 0) {
          result.failed += 1;
          continue;
        }
        const ask = model.find((option) => option.role === "ask")?.text ?? "";
        const top1 = matchLevel(target.text, top[0]!.text) !== "none";
        const top3 = top.some(
          (option) => matchLevel(target.text, option.text) !== "none",
        );
        const full = model.some(
          (option) => matchLevel(target.text, option.text) !== "none",
        );
        result.trials += 1;
        result.latencyMs += elapsed;
        result.contextChars += audit.context.length + audit.systemPrompt.length;
        if (audit.context.includes("style: question-prone")) {
          result.questionProne += 1;
        }
        if (ask) result.withAsk += 1;
        if (top1) result.top1 += 1;
        if (top3) result.top3 += 1;
        if (full) result.full += 1;
        runs.set(variant.name, { top1, top3, full, ask: normalize(ask) });
      }

      const baseline = runs.get("baseline");
      const brief = runs.get("brief");
      if (baseline && brief) {
        sessionDiff.pairs += 1;
        if (baseline.ask !== brief.ask) sessionDiff.changed += 1;
        if (!baseline.ask && brief.ask) sessionDiff.added += 1;
        if (baseline.ask && !brief.ask) sessionDiff.removed += 1;
        if (!baseline.top1 && brief.top1) sessionDiff.top1Gain += 1;
        if (baseline.top1 && !brief.top1) sessionDiff.top1Loss += 1;
        if (!baseline.top3 && brief.top3) sessionDiff.top3Gain += 1;
        if (baseline.top3 && !brief.top3) sessionDiff.top3Loss += 1;
        if (!baseline.full && brief.full) sessionDiff.fullGain += 1;
        if (baseline.full && !brief.full) sessionDiff.fullLoss += 1;
      }
    }
  }

  for (const variant of VARIANTS) {
    const value = sessionTotals.get(variant.name)!;
    add(overall.get(variant.name)!, value);
    process.stdout.write(`${row(`${label} ${variant.name}`, value)}\n`);
  }
  addComparison(overallDiff, sessionDiff);
  process.stdout.write(`${comparisonRow(`${label} brief-baseline`, sessionDiff)}\n`);
}

process.stdout.write("\n");
for (const variant of VARIANTS) {
  process.stdout.write(`${row(`overall ${variant.name}`, overall.get(variant.name)!)}\n`);
}

process.stdout.write("\n");
process.stdout.write(
  `${"comparison".padEnd(18)} ${"pairs".padStart(4)} ${"changed".padStart(7)} ${"ask+".padStart(5)} ${"ask-".padStart(7)} ${"t1+".padStart(6)} ${"t1-".padStart(6)} ${"t3+".padStart(6)} ${"t3-".padStart(6)} ${"full+".padStart(6)} ${"full-".padStart(6)}\n`,
);
process.stdout.write(`${comparisonRow("overall", overallDiff)}\n`);
