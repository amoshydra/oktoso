/**
 * Prefix replay: at each user turn, run the real reply pipeline on the prefix
 * ending just before the next user message, then compare the suggestion chips
 * with the message the user actually sent.
 *
 *   REPLY_PREFIX_REF=desktop-opencode:ses_... \
 *   REPLY_PREFIX_OUT=/home/me/reply-lab/prefix.md \
 *   pnpm exec tsx scripts/reply-prefix-eval.ts
 *
 * The transcript is read from the local hub API; nothing is committed. The
 * target is the user's next message, so this measures recall, not our guess at
 * an "ideal" reply.
 */
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { homedir } from "node:os";
import { dirname } from "node:path";
import type {
  AssistantConfig,
  Message,
  MessagePage,
  MessagePart,
  Session,
} from "@amoshydra/oktoso-contracts";
import type { Logger } from "../packages/hub/src/lib/logger";
import { createSecretBox } from "../packages/hub/src/lib/secret-box";
import type { AssistantSettingsService } from "../packages/hub/src/services/assistant-settings";
import { ReplyService } from "../packages/hub/src/services/reply-service";
import type { SessionService } from "../packages/hub/src/services/session-service";

const REF = process.env.REPLY_PREFIX_REF?.trim();
if (!REF) throw new Error("REPLY_PREFIX_REF is required");
const TRIALS = Math.max(1, Number(process.env.REPLY_PREFIX_TRIALS ?? 3));
const MAX = Math.max(1, Number(process.env.REPLY_PREFIX_MAX ?? 10));
const LIMIT = Math.max(10, Number(process.env.REPLY_PREFIX_LIMIT ?? 200));
const OUT =
  process.env.REPLY_PREFIX_OUT ?? "/tmp/opencode/reply-check/prefix.md";
const ROLE_ORDER = ["answer", "opposite", "next", "verify", "extend", "ask"];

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
  "can",
  "could",
  "what",
  "how",
  "why",
  "does",
  "did",
  "you",
  "are",
  "was",
  "were",
  "there",
  "then",
  "than",
  "them",
  "they",
  "just",
  "like",
  "need",
  "want",
  "make",
  "test",
  "code",
  "file",
  "files",
]);

const QUESTION_STOP = new Set([
  ...STOP,
  "what",
  "why",
  "how",
  "when",
  "where",
  "which",
  "who",
  "will",
  "would",
  "should",
  "could",
  "can",
  "does",
  "did",
  "doing",
  "is",
  "are",
  "was",
  "were",
  "you",
  "me",
  "my",
  "it",
  "to",
  "of",
  "in",
  "on",
  "a",
  "an",
  "do",
  "not",
  "but",
  "ok",
  "okay",
  "just",
  "like",
  "need",
  "want",
  "use",
  "using",
  "this",
  "that",
  "these",
  "those",
  "there",
  "then",
  "than",
  "them",
  "they",
  "have",
  "has",
  "had",
  "your",
  "our",
  "we",
  "i",
  "the",
  "and",
  "for",
  "with",
  "from",
  "about",
  "if",
  "so",
  "or",
  "at",
  "by",
  "be",
  "been",
  "being",
]);

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function textOf(message: Message | undefined): string {
  if (!message) return "";
  return (message.parts ?? [])
    .filter(
      (part): part is Extract<MessagePart, { type: "text" }> =>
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

/**
 * "Exact" is a normalized match; "close" means the chip's content is mostly
 * present in the actual message (the chip is short, the reply is often long),
 * or the two share most of their content. A miss is not proof the chip was bad;
 * the table keeps the actual reply next to the chip for the human label.
 */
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
  title: string,
  status: Session["status"],
): SessionService {
  const ref = "desktop-opencode:prefix";
  const session: Session = {
    ref,
    providerID: "desktop-opencode",
    nativeID: "prefix",
    title,
    status,
    createdAt: messages[0]?.createdAt ?? 0,
    updatedAt: messages.at(-1)?.createdAt ?? 0,
    unread: false,
  };
  return {
    messages: async (_ref: string, query?: { order?: "asc" | "desc" }) => {
      const data = [...messages];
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

const encoded = encodeURIComponent(REF);
const page = (await hubGet(
  `/api/v1/sessions/${encoded}/messages?limit=${LIMIT}&order=asc`,
)) as MessagePage;
const session = (await hubGet(`/api/v1/sessions/${encoded}`)) as {
  title?: string;
  status?: Session["status"];
};
const messages = page.data;
const title = session.title ?? "prefix eval";
const status = session.status ?? "idle";
const reply = await replyConfig();

const users = messages
  .map((message, index) => ({ index, text: textOf(message) }))
  .filter((item) => messages[item.index]?.role === "user" && item.text);

const maxPrefix = Math.min(MAX, users.length - 1);
const lines: string[] = [
  "# Prefix replay",
  "",
  `Session: ${title} · messages: ${messages.length} · user turns: ${users.length} · prefixes: ${maxPrefix} · trials: ${TRIALS}`,
  "",
  "The target is the user message that actually came next. `close` is a token check; `question` means both sides ask a question and share a key word; neither is a human label. The actual reply is shown beside the chips.",
  "",
];

let totalTrials = 0;
let top1Hits = 0;
let top3Hits = 0;
let fullHits = 0;
let strictTop1 = 0;
let strictTop3 = 0;
let strictFull = 0;
const strictMatch = (match: string) => match === "exact" || match === "close";

for (let k = 1; k <= maxPrefix; k += 1) {
  const target = users[k]!;
  const prefix = messages.slice(0, target.index);
  const actual = target.text;
  lines.push(
    `## Prefix ${k} (${k} user message${k === 1 ? "" : "s"} → target ${k + 1})`,
    "",
    `Messages in prefix: ${prefix.length}`,
    `Actual: ${actual.slice(0, 500)}`,
    "",
  );

  let bestTop1 = false;
  let bestTop3 = false;
  let bestFull = false;

  for (let trial = 1; trial <= TRIALS; trial += 1) {
    if (trial > 1) await sleep(5_000);
    let service = new ReplyService(
      settingsFor(reply),
      sessionsFor(prefix, title, status),
      logger,
    );
    let audit = await service.audit("desktop-opencode:prefix", "reply", "g2");
    for (
      let retry = 0;
      retry < 3 &&
      audit.options.filter((option) => option.source === "model").length === 0;
      retry += 1
    ) {
      await sleep(10_000);
      service = new ReplyService(
        settingsFor(reply),
        sessionsFor(prefix, title, status),
        logger,
      );
      audit = await service.audit("desktop-opencode:prefix", "reply", "g2");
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
      lines.push(`### Trial ${trial}`, "", "Generation failed (429?).", "");
      continue;
    }
    const topMatches = top.map((option) => ({
      role: option.role ?? "-",
      text: option.text,
      match: matchLevel(actual, option.text),
    }));
    const first = topMatches[0]!;
    const top3 = topMatches.some((item) => item.match !== "none");
    const full = model.some(
      (option) => matchLevel(actual, option.text) !== "none",
    );
    const top3Strict = topMatches.some((item) => strictMatch(item.match));
    const fullStrict = model.some((option) =>
      strictMatch(matchLevel(actual, option.text)),
    );
    totalTrials += 1;
    if (first.match !== "none") top1Hits += 1;
    if (top3) top3Hits += 1;
    if (full) fullHits += 1;
    if (strictMatch(first.match)) strictTop1 += 1;
    if (top3Strict) strictTop3 += 1;
    if (fullStrict) strictFull += 1;
    bestTop1 ||= first.match !== "none";
    bestTop3 ||= top3;
    bestFull ||= full;
    lines.push(
      `### Trial ${trial}`,
      "",
      `Moment: \`${audit.moment.state}/${audit.moment.kind}\``,
      "",
      "| # | role | chip | match |",
      "|---|---|---|---|",
      ...topMatches.map(
        (item, index) =>
          `| ${index + 1} | ${item.role} | ${item.text} | ${item.match} |`,
      ),
      "",
      `Top-1: ${first.match}; top-3: ${top3 ? "hit" : "miss"}; full set: ${full ? "hit" : "miss"}.`,
      `Strict: top-1 ${strictMatch(first.match) ? "hit" : "miss"}; top-3 ${top3Strict ? "hit" : "miss"}; full ${fullStrict ? "hit" : "miss"}.`,
      "",
    );
  }

  lines.push(
    `Prefix ${k} best: top-1 ${bestTop1 ? "hit" : "miss"}; top-3 ${bestTop3 ? "hit" : "miss"}; full ${bestFull ? "hit" : "miss"}.`,
    "",
  );
}

lines.push(
  "## Aggregate",
  "",
  `- Trials: **${totalTrials}**.`,
  `- Top-1 strict: **${strictTop1}/${totalTrials}**; with question intent: **${top1Hits}/${totalTrials}**.`,
  `- Top-3 strict: **${strictTop3}/${totalTrials}**; with question intent: **${top3Hits}/${totalTrials}**.`,
  `- Full-set strict: **${strictFull}/${totalTrials}**; with question intent: **${fullHits}/${totalTrials}**.`,
  "",
  "## Context growth",
  "",
  "| prefix | user messages | prefix messages | top-3 best | full best |",
  "|---|---:|---:|---|---|",
  ...Array.from({ length: maxPrefix }, (_, index) => {
    const k = index + 1;
    const target = users[k]!;
    return `| ${k} | ${k} | ${target.index} | — | — |`;
  }),
  "",
  "The `—` cells are intentional: the per-prefix best is in its section above. A miss is a lower bound; the actual reply is the ground truth.",
  "",
);

await mkdir(dirname(OUT), { recursive: true });
await writeFile(OUT, lines.join("\n"));
process.stdout.write(`wrote ${OUT}\n`);
