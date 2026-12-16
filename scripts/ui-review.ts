/**
 * Capture a live view in both themes at the documented widths, in one command.
 *
 * Reviewing a UI change used to mean writing a throwaway Playwright script per
 * look, then opening the PNGs: four model turns and four image reads for one
 * check. This does the whole pass with one command and answers the questions
 * that matter in text — console errors, page errors, horizontal overflow at
 * narrow widths, and an optional assertion against the rendered DOM.
 *
 * It drives the running hub, so it sees the real app and real data. Point it at
 * a dev hub with `--base`; the owner token comes from `--token`,
 * `OKTOSO_TOKEN`, or the config file the hub already reads.
 *
 * Run with `pnpm ui:review [options]`. Screenshots land in
 * `<out>/<route>-<theme>-<width>.png` for the cases where a picture is still
 * the only way to judge spacing or contrast.
 */
import { mkdir, readFile } from "node:fs/promises";
import { homedir, tmpdir } from "node:os";
import { join, resolve } from "node:path";
import type { Browser, Page } from "playwright";
import { launchBrandBrowser, settle } from "./brand/common";

const DEFAULT_BASE = "http://127.0.0.1:8787";
const DEFAULT_WIDTHS = [1440, 1024, 390, 320];
const DEFAULT_THEMES = ["dark", "light"] as const;

interface Options {
  base: string;
  routes: string[];
  widths: number[];
  themes: string[];
  designs: string[];
  out: string;
  token?: string;
  config?: string;
  probe?: string;
  wait?: string;
  failFast: boolean;
  fullPage: boolean;
}

interface Capture {
  route: string;
  theme: string;
  design: string;
  width: number;
  file: string;
  overflow: number;
  consoleErrors: string[];
  pageErrors: string[];
  probe?: unknown;
}

function usage(): string {
  return [
    "Usage: pnpm ui:review [options]",
    "",
    "  --base <url>          Hub origin (default http://127.0.0.1:8787)",
    "  --route <path>        Route to capture; repeatable (default /)",
    "  --widths <list>       Comma-separated widths (default 1440,1024,390,320)",
    "  --themes <list>       Comma-separated color schemes (default dark,light)",
    "  --designs <list>      Comma-separated design themes (default oktoso)",
    "  --out <dir>           Screenshot directory (default <tmp>/oktoso-ui-review)",
    "  --token <token>       Owner token (default OKTOSO_TOKEN or the hub config)",
    "  --config <path>       Hub config holding the owner token",
    "  --probe <js>          Expression evaluated per capture; JSON is printed",
    "  --wait <selector>     Wait for a selector before capturing",
    "  --full-page           Capture the whole scroll height, not the viewport",
    "  --fail-fast           Stop at the first failing capture",
    "",
  ].join("\n");
}

export function parseOptions(argv: string[]): Options {
  const options: Options = {
    base: process.env.OKTOSO_BASE ?? DEFAULT_BASE,
    routes: [],
    widths: DEFAULT_WIDTHS,
    themes: [...DEFAULT_THEMES],
    designs: ["oktoso"],
    out: join(tmpdir(), "oktoso-ui-review"),
    token: process.env.OKTOSO_TOKEN,
    failFast: false,
    fullPage: false,
  };
  for (let index = 0; index < argv.length; index += 1) {
    const flag = argv[index]!;
    const value = argv[index + 1];
    const take = (): string => {
      if (!value) throw new Error(`${flag} needs a value.\n\n${usage()}`);
      index += 1;
      return value;
    };
    switch (flag) {
      case "--base":
        options.base = take().replace(/\/$/, "");
        break;
      case "--route":
        options.routes.push(take());
        break;
      case "--widths":
        options.widths = take()
          .split(",")
          .map((width) => Number.parseInt(width.trim(), 10))
          .filter((width) => Number.isFinite(width) && width > 0);
        break;
      case "--themes":
        options.themes = take()
          .split(",")
          .map((theme) => theme.trim())
          .filter(Boolean);
        break;
      case "--designs":
        options.designs = take()
          .split(",")
          .map((design) => design.trim())
          .filter(Boolean);
        break;
      case "--out":
        options.out = resolve(take());
        break;
      case "--token":
        options.token = take();
        break;
      case "--config":
        options.config = take();
        break;
      case "--probe":
        options.probe = take();
        break;
      case "--wait":
        options.wait = take();
        break;
      case "--full-page":
        options.fullPage = true;
        break;
      case "--fail-fast":
        options.failFast = true;
        break;
      case "--help":
      case "-h":
        console.log(usage());
        process.exit(0);
      default:
        throw new Error(`Unknown option ${flag}.\n\n${usage()}`);
    }
  }
  if (options.routes.length === 0) options.routes.push("/");
  if (options.widths.length === 0) throw new Error("--widths needs a number.");
  return options;
}

/** The hub stores its owner credential in the config the app already reads. */
async function ownerToken(options: Options): Promise<string> {
  if (options.token) return options.token;
  const path =
    options.config ??
    join(
      process.env.XDG_CONFIG_HOME ?? join(homedir(), ".config"),
      "oktoso",
      "hub.config.json",
    );
  let raw: string;
  try {
    raw = await readFile(path, "utf8");
  } catch {
    throw new Error(
      `No owner token. Pass --token, set OKTOSO_TOKEN, or point --config at a hub config (tried ${path}).`,
    );
  }
  const parsed = JSON.parse(raw) as { token?: unknown };
  if (typeof parsed.token !== "string" || !parsed.token) {
    throw new Error(`${path} has no string "token".`);
  }
  return parsed.token;
}

/** Mint a phone session so the browser sees what the owner sees. */
async function mintSession(base: string, token: string): Promise<string> {
  const pairResponse = await fetch(`${base}/api/v1/auth/pair`, {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`,
      "content-type": "application/json",
    },
    body: JSON.stringify({ profile: "phone" }),
  });
  if (!pairResponse.ok) {
    throw new Error(`Pairing failed: ${pairResponse.status} ${pairResponse.statusText}`);
  }
  const pair = (await pairResponse.json()) as { code: string };
  const connectResponse = await fetch(`${base}/api/v1/auth/connect`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ code: pair.code, profile: "phone" }),
  });
  if (!connectResponse.ok) {
    throw new Error(
      `Connecting failed: ${connectResponse.status} ${connectResponse.statusText}`,
    );
  }
  const session = (await connectResponse.json()) as { token: string };
  return session.token;
}

export function cookieName(base: string): string {
  const port = new URL(base).port;
  return port ? `oktoso_session_${port}` : "oktoso_session";
}

async function capture(
  browser: Browser,
  options: Options,
  sessionToken: string,
  route: string,
  theme: string,
  design: string,
  width: number,
): Promise<Capture> {
  const context = await browser.newContext({
    viewport: { width, height: width <= 480 ? 844 : 1000 },
    locale: "en-US",
    timezoneId: "UTC",
    colorScheme: theme === "light" ? "light" : "dark",
    reducedMotion: "reduce",
    deviceScaleFactor: 1,
  });
  const url = new URL(options.base);
  await context.addCookies([
    {
      name: cookieName(options.base),
      value: sessionToken,
      domain: url.hostname,
      path: "/",
      httpOnly: true,
      sameSite: "Lax",
    },
  ]);
  // The app resolves its theme from localStorage, not prefers-color-scheme, so
  // colorScheme emulation alone captures the same theme twice. Seed the stored
  // preference before any page script runs; the app applies it on boot.
  await context.addInitScript(
    (value: { theme: string; design: string }) => {
      try {
        window.localStorage.setItem("oktoso-theme", value.theme);
        window.localStorage.setItem("oktoso-design", value.design);
      } catch {
        // Storage can be unavailable; the app then falls back to dark / oktoso.
      }
    },
    {
      theme: theme === "light" ? "light" : "dark",
      design: design || "oktoso",
    },
  );

  const page: Page = await context.newPage();
  const consoleErrors: string[] = [];
  const pageErrors: string[] = [];
  page.on("console", (message) => {
    if (message.type() === "error") consoleErrors.push(message.text());
  });
  page.on("pageerror", (error) => pageErrors.push(error.message));

  const designSuffix = design && design !== "oktoso" ? `-${design}` : "";
  const file = join(
    options.out,
    `${route.replace(/\W+/g, "-").replace(/^-+|-+$/g, "") || "root"}${designSuffix}-${theme}-${width}.png`,
  );
  try {
    await page.goto(`${options.base}${route}`, { waitUntil: "domcontentloaded" });
    if (options.wait) await page.waitForSelector(options.wait, { timeout: 20_000 });
    await settle(page);
    await page.waitForTimeout(400);
    const overflow = await page.evaluate(
      () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
    );
    const probe = options.probe ? await page.evaluate(options.probe) : undefined;
    await page.screenshot({ path: file, fullPage: options.fullPage });
    return { route, theme, design, width, file, overflow, consoleErrors, pageErrors, probe };
  } finally {
    await context.close();
  }
}

function describe(capture: Capture): string[] {
  const design = capture.design && capture.design !== "oktoso" ? ` ${capture.design}` : "";
  const label = `${capture.route}${design} ${capture.theme} ${capture.width}px`;
  const lines = [`${label}: ${capture.file}`];
  if (capture.overflow > 0) lines.push(`  overflow: ${capture.overflow}px past the viewport`);
  for (const message of capture.pageErrors) lines.push(`  page error: ${message}`);
  for (const message of capture.consoleErrors) lines.push(`  console error: ${message}`);
  if (capture.probe !== undefined) lines.push(`  probe: ${JSON.stringify(capture.probe)}`);
  return lines;
}

async function main(): Promise<void> {
  const options = parseOptions(process.argv.slice(2));
  await mkdir(options.out, { recursive: true });
  const token = await ownerToken(options);
  const sessionToken = await mintSession(options.base, token);
  const browser = await launchBrandBrowser();
  const captures: Capture[] = [];
  const failures: string[] = [];
  try {
    for (const route of options.routes) {
      for (const design of options.designs) {
        for (const theme of options.themes) {
          for (const width of options.widths) {
            const result = await capture(
              browser,
              options,
              sessionToken,
              route,
              theme,
              design,
              width,
            );
            captures.push(result);
            if (result.overflow > 0 || result.pageErrors.length > 0) {
              failures.push(`${result.route} ${result.design} ${result.theme} ${result.width}px`);
              if (options.failFast) throw new Error(describe(result).join("\n"));
            }
          }
        }
      }
    }
  } finally {
    await browser.close();
  }

  for (const result of captures) console.log(describe(result).join("\n"));
  if (failures.length > 0) {
    console.error(
      `\n${failures.length} of ${captures.length} captures failed: ${failures.join(", ")}`,
    );
    process.exitCode = 1;
    return;
  }
  console.log(
    `\n${captures.length} captures clean: no overflow, no page errors. Review the PNGs for spacing and contrast.`,
  );
}

main().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : String(error));
  process.exitCode = 1;
});
