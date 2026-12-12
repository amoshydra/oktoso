import type {
  HighlighterCore,
  LanguageRegistration,
  ThemeRegistration,
} from "shiki/core";

/**
 * Syntax highlighting stays deliberately small: three token classes, loaded
 * lazily, applied to the sanitized text of a fenced code block.
 *
 * Shiki is asked for tokens, never HTML. The sentinel theme below only tags
 * keywords, strings, and comments; every other token is body text. That keeps
 * the rendered code on the app palette instead of importing a theme's own
 * colors, and it lets light/dark switch in CSS without re-tokenizing.
 */

type TokenKind = "keyword" | "string" | "comment";

export type SyntaxRun = {
  text: string;
  kind: TokenKind | null;
};

const KEYWORD = "#0000FF";
const STRING = "#00FF00";
const COMMENT = "#808080";

const THEME_NAME = "oktoso-syntax";

const THEME: ThemeRegistration = {
  name: THEME_NAME,
  type: "dark",
  colors: {},
  tokenColors: [
    {
      // Deliberately not bare "keyword": that prefix also matches
      // keyword.operator, which would paint every `=` and `:` accent.
      scope: ["keyword.control", "storage.type", "storage.modifier"],
      settings: { foreground: KEYWORD },
    },
    {
      scope: ["string", "string.quoted", "string.template"],
      settings: { foreground: STRING },
    },
    {
      scope: ["comment", "punctuation.definition.comment"],
      settings: { foreground: COMMENT, fontStyle: "italic" },
    },
    { settings: { foreground: "#FFFFFF" } },
  ],
};

const loaders: Record<string, () => Promise<LanguageRegistration[]>> = {
  typescript: async () =>
    (await import("shiki/langs/typescript.mjs")).default,
  tsx: async () => (await import("shiki/langs/tsx.mjs")).default,
  javascript: async () =>
    (await import("shiki/langs/javascript.mjs")).default,
  jsx: async () => (await import("shiki/langs/jsx.mjs")).default,
  json: async () => (await import("shiki/langs/json.mjs")).default,
  jsonc: async () => (await import("shiki/langs/jsonc.mjs")).default,
  bash: async () => (await import("shiki/langs/bash.mjs")).default,
  python: async () => (await import("shiki/langs/python.mjs")).default,
  css: async () => (await import("shiki/langs/css.mjs")).default,
  html: async () => (await import("shiki/langs/html.mjs")).default,
  diff: async () => (await import("shiki/langs/diff.mjs")).default,
  yaml: async () => (await import("shiki/langs/yaml.mjs")).default,
  sql: async () => (await import("shiki/langs/sql.mjs")).default,
  go: async () => (await import("shiki/langs/go.mjs")).default,
  rust: async () => (await import("shiki/langs/rust.mjs")).default,
};

const aliases: Record<string, string> = {
  ts: "typescript",
  typescript: "typescript",
  tsx: "tsx",
  js: "javascript",
  javascript: "javascript",
  jsx: "jsx",
  mjs: "javascript",
  cjs: "javascript",
  json: "json",
  jsonc: "jsonc",
  sh: "bash",
  shell: "bash",
  bash: "bash",
  zsh: "bash",
  py: "python",
  python: "python",
  css: "css",
  html: "html",
  xml: "html",
  svg: "html",
  diff: "diff",
  patch: "diff",
  yml: "yaml",
  yaml: "yaml",
  sql: "sql",
  go: "go",
  rust: "rust",
};

const MAX_HIGHLIGHT_LENGTH = 64_000;
const CACHE_LIMIT = 30;

let highlighterPromise: Promise<HighlighterCore> | null = null;
const loadingLanguages = new Map<string, Promise<void>>();
const loadedLanguages = new Set<string>();
const runCache = new Map<string, SyntaxRun[]>();

function languageID(language: string): string | null {
  return aliases[language.trim().toLowerCase()] ?? null;
}

async function getHighlighter(): Promise<HighlighterCore> {
  if (!highlighterPromise) {
    highlighterPromise = (async () => {
      const [{ createHighlighterCore }, { createJavaScriptRegexEngine }] =
        await Promise.all([
          import("shiki/core"),
          import("shiki/engine/javascript"),
        ]);
      return createHighlighterCore({
        langs: [],
        themes: [THEME],
        engine: createJavaScriptRegexEngine(),
      });
    })();
  }
  return highlighterPromise;
}

async function ensureLanguage(id: string): Promise<void> {
  if (loadedLanguages.has(id)) return;
  const pending = loadingLanguages.get(id);
  if (pending) return pending;
  const load = (async () => {
    const grammar = await loaders[id]();
    const highlighter = await getHighlighter();
    await highlighter.loadLanguage(grammar);
    loadedLanguages.add(id);
  })();
  loadingLanguages.set(id, load);
  try {
    await load;
  } finally {
    loadingLanguages.delete(id);
  }
}

function kindFor(color: string | undefined): TokenKind | null {
  switch (color?.toUpperCase()) {
    case KEYWORD:
      return "keyword";
    case STRING:
      return "string";
    case COMMENT:
      return "comment";
    default:
      return null;
  }
}

function remember(key: string, runs: SyntaxRun[]): void {
  runCache.set(key, runs);
  if (runCache.size <= CACHE_LIMIT) return;
  const oldest = runCache.keys().next().value;
  if (oldest !== undefined) runCache.delete(oldest);
}

/**
 * Tokenize a code block into three ranked runs. Returns null for an unknown
 * language, oversized input, or a token stream that does not reproduce the
 * source exactly; callers then leave the plain text alone.
 */
export async function tokenize(
  code: string,
  language: string,
): Promise<SyntaxRun[] | null> {
  const id = languageID(language);
  if (!id || code.length === 0 || code.length > MAX_HIGHLIGHT_LENGTH) {
    return null;
  }
  const cacheKey = `${id}\u0000${code}`;
  const cached = runCache.get(cacheKey);
  if (cached) return cached;

  const highlighter = await getHighlighter();
  await ensureLanguage(id);
  const result = await highlighter.codeToTokens(code, {
    lang: id,
    theme: THEME_NAME,
  });

  const runs: SyntaxRun[] = [];
  result.tokens.forEach((line, index) => {
    if (index > 0) runs.push({ text: "\n", kind: null });
    for (const token of line) {
      if (!token.content) continue;
      runs.push({ text: token.content, kind: kindFor(token.color) });
    }
  });

  if (runs.map((run) => run.text).join("") !== code) return null;
  remember(cacheKey, runs);
  return runs;
}

/** Build spans from the token list. No highlighter HTML enters the DOM. */
export function applySyntaxRuns(code: HTMLElement, runs: SyntaxRun[]): void {
  const fragment = document.createDocumentFragment();
  for (const run of runs) {
    if (!run.kind) {
      fragment.append(run.text);
      continue;
    }
    const span = document.createElement("span");
    span.className = `tok-${run.kind === "keyword" ? "k" : run.kind === "string" ? "s" : "c"}`;
    span.textContent = run.text;
    fragment.append(span);
  }
  code.replaceChildren(fragment);
}

/**
 * Highlight every code fence under a rendered message. Tool-output blocks are
 * deliberately excluded: evidence stays raw.
 */
export async function highlightCodeBlocks(
  root: HTMLElement,
  cancelled: () => boolean = () => false,
): Promise<void> {
  const codes = Array.from(
    root.querySelectorAll<HTMLElement>(".code-block pre > code"),
  );
  await Promise.all(
    codes.map(async (code) => {
      if (cancelled() || !code.isConnected || code.childElementCount > 0) {
        return;
      }
      const language = Array.from(code.classList)
        .find((name) => name.startsWith("language-"))
        ?.slice("language-".length);
      if (!language || language === "mermaid" || language === "mmd") return;
      const runs = await tokenize(code.textContent ?? "", language);
      if (!runs || cancelled() || !code.isConnected) return;
      applySyntaxRuns(code, runs);
    }),
  );
}
